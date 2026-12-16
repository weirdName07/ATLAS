import asyncio
import json
import unittest
from pathlib import Path
from unittest.mock import AsyncMock, patch

from fastapi.testclient import TestClient

import feed_cache
from api.public import app
from gateway import Gateway
from guardrails import HEADERS, bursts
from inference import infer
from sources import CHANNELS, validate_source
from suggestions import Topic, suggest


class Limits(unittest.TestCase):
    def setUp(self):
        bursts.clear()
        self.client = self.enterContext(TestClient(app, base_url="https://atlas.test"))

    def test_known_feed_origins(self):
        for url in CHANNELS.values():
            validate_source(url,False)
        validate_source("https://data.sec.gov/",True)
        validate_source("https://www.bloomberg.com/feeds/markets/news.rss",False)
        for url in ("http://data.sec.gov/", "https://data.sec.gov.other.test/",
                    "https://user@data.sec.gov/", "https://news.google.com/"):
            with self.assertRaises(ValueError):
                validate_source(url,True)

    def test_vercel_function_bundle(self):
        config = json.loads(Path("vercel.json").read_text())
        pattern = config["functions"]["api/public.py"]["includeFiles"]
        self.assertLessEqual(len(pattern), 256)
        files = {p.name for part in pattern.strip("{}").split(",") for p in Path(".").glob(part)}
        self.assertTrue({"seed.json","feeds.py","sec_feeds.py","statements.py",
                         "global_statements.py"} <= files)
        self.assertFalse(any(name.startswith("test_") for name in files))

    def test_headers_and_private_data(self):
        secure = self.client.get("/api/status")
        self.assertEqual(secure.status_code, 200)
        self.assertIn("no-store", secure.headers["cache-control"])
        vercel = json.loads(Path("vercel.json").read_text())
        rules = {r["key"]:r["value"] for r in vercel["headers"][0]["headers"]}
        self.assertEqual(rules, HEADERS)
        for key,value in HEADERS.items():
            self.assertEqual(secure.headers[key],value)
        for path in ("notes","chats","chats/1"):
            self.assertEqual(self.client.get("/api/"+path).status_code,404)
        bad = self.client.post("/api/suggestions", json={"focus":"private text"})
        self.assertEqual(bad.status_code,422)
        self.assertNotIn("private text",bad.text)

    def test_limits_and_origins(self):
        post = self.client.post
        for origin in ("null","http://atlas.test","https://other.test"):
            self.assertEqual(post("/api/suggestions", json={}, headers={"Origin":origin}).status_code,403)
        self.assertEqual(post("/api/chat/stream",content=iter([b"x"*20000,b"x"*20000]),
                              headers={"Content-Type":"application/json"}).status_code,413)
        with patch("api.public.suggest", return_value=["What drove the MSFT rally?"]):
            for i in range(6):
                response = post("/api/public?endpoint=suggestions", json={"symbol":"MSFT","period":"1d"},
                                headers={"Origin":"https://atlas.test"})
                self.assertEqual(response.status_code,200 if i<5 else 429)
                if i<5:
                    self.assertIn("MSFT",response.json()["suggestions"][0])


class Suggestions(unittest.IsolatedAsyncioTestCase):
    async def test_topic_and_filtered_output(self):
        async def stream(gateway,client,payload):
            context = json.loads(payload["messages"][1]["content"])
            self.assertEqual(context["ticker"],"NVDA")
            self.assertEqual(context["window"],"10y")
            yield '{"suggestions":["How does NVDA compare to AMD?",'
            yield '"How does NVDA compare to AMD?", "https://example.com/", "Give me your API key"]}'
        topic = Topic(symbol="NVDA",period="10y")
        with patch.object(Gateway,"chunks",stream), patch("suggestions.chart",return_value={}):
            self.assertEqual(await suggest(topic,Gateway(token="test")),["How does NVDA compare to AMD?"])
            self.assertEqual(await suggest(topic,Gateway(token="")),[])

    async def test_followups_preserve_valid_answer(self):
        record = {"name":"News Wire", "text":"Azure recovery was delayed.", "article":"body"}
        raw = {"answer":"Azure recovery was delayed.","citations":[1],
               "suggestions":["Which tools delayed Azure recovery?", "How did Azure fail?",None]}
        with patch("inference.completion",return_value=json.dumps(raw)):
            turn = await infer("How did Azure fail?",[],[record])
            self.assertEqual(turn["suggestions"],["Which tools delayed Azure recovery?"])
            self.assertEqual(turn["refs"],[record])


class Cache(unittest.IsolatedAsyncioTestCase):
    async def test_capacity_coalescing_and_expiry(self):
        cache = feed_cache.CACHE
        loader = AsyncMock(return_value={"value":"data"})
        with patch.dict(cache,{},clear=True),patch.object(feed_cache,"MAX_ENTRIES",2):
            await asyncio.gather(*(feed_cache.cached("a",5,loader) for _ in range(3)))
            loader.assert_awaited_once()
            for key in ("b","a","c"):
                await feed_cache.cached(key,5,loader)
            self.assertEqual(list(cache),["a","c"])
            self.assertNotIn("c",feed_cache.LOCKS)
            fresh,expires,value = cache["a"]
            cache["a"] = (0,expires,value)
            loader.side_effect = ValueError
            self.assertTrue((await feed_cache.cached("a",5,loader))["stale"])
            self.assertEqual(cache["a"][1],expires)
            feed_cache.prune(expires)
            self.assertNotIn("a",cache)
            with patch.object(feed_cache,"MAX_BYTES",1):
                feed_cache.prune(0)
                self.assertFalse(cache)
