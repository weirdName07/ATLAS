import json
import os
import unittest
from unittest.mock import patch

import httpx
from fastapi.testclient import TestClient

from api.public import app, bursts
from gateway import MODEL, URL


def events(response):
    return [json.loads(line[6:]) for line in response.text.splitlines() if line.startswith("data: ")]


class DeploymentTests(unittest.TestCase):
    def setUp(self):
        bursts.clear()
        self.enterContext(patch.dict(os.environ,{"VERCEL":"1","AI_GATEWAY_API_KEY":"","VERCEL_OIDC_TOKEN":""}))
        self.client=self.enterContext(TestClient(app))

    def test_cloud_has_no_workspace_endpoints(self):
        c=self.client
        self.assertEqual(c.get("/api/status").json()["mode"],"hosted")
        self.assertFalse(c.get("/api/public?endpoint=status").json()["online"])
        for name in ("chats","notes","pair","ticks","companies"):
            self.assertEqual(c.get("/api/"+name).status_code,404)
            self.assertEqual(c.get("/api/public",params={"endpoint":name}).status_code,404)
        self.assertEqual(c.put("/api/notes/MSFT",json={}).status_code,404)
        with patch("feeds.chart",return_value={"price":123}):
            data=c.get("/api/public?endpoint=chart&symbol=MSFT")
            self.assertEqual(data.json()["price"],123)
            self.assertIn("public",data.headers["vercel-cdn-cache-control"])

    @patch("chat.local_chunks",side_effect=AssertionError("Unexpected local model access"))
    @patch("chat.save",side_effect=AssertionError("Unexpected server persistence"))
    def test_hosted_stream_and_context_isolation(self,save,local):
        calls=[]
        def gateway(request):
            self.assertEqual(str(request.url),URL)
            body=json.loads(request.content)
            self.assertEqual(body["model"],MODEL)
            self.assertTrue(body["stream"])
            calls.append((request.headers["authorization"],json.loads(body["messages"][1]["content"])))
            text=""
            for fragment in ['{"answer":"First ', 'reply.","citations":[]}']:
                text+="data: "+json.dumps({"choices":[{"delta":{"content":fragment}}]})+"\n\n"
            return httpx.Response(200,text=text+"data: [DONE]\n\n")
        client=httpx.AsyncClient
        past=[{"question":"Earlier","answer":"Private","symbol":"MSFT"}]
        with patch("chat.httpx.AsyncClient",side_effect=lambda **kw:client(transport=httpx.MockTransport(gateway))):
            for i,route in enumerate(["/api/public?endpoint=chat/stream","/api/chat/stream"]):
                headers={"x-vercel-oidc-token":"deployment"+str(i)}
                self.assertTrue(self.client.get("/api/status",headers=headers).json()["online"])
                response=self.client.post(route,json={"question":"Explain diversification","history":past if not i else []},headers=headers)
                self.assertEqual(response.status_code,200)
                self.assertIn("no-store",response.headers["cache-control"])
                self.assertNotIn("vercel-cdn-cache-control",response.headers)
                self.assertNotIn("deployment",response.text)
                parts=events(response)
                self.assertEqual("".join(p.get("delta","") for p in parts),"First reply.")
                self.assertEqual(parts[-1]["turn"]["route"],MODEL)
        self.assertEqual(calls[0][1]["history"][0]["answer"],"Private")
        self.assertEqual(calls[1][1]["history"],[])
        self.assertEqual([c[0] for c in calls],["Bearer deployment0","Bearer deployment1"])
        local.assert_not_called()
        save.assert_not_called()

    def test_no_identity_and_input_limits(self):
        c=self.client
        body={"question":"Explain diversification"}
        r=c.post("/api/chat/stream",json=body)
        self.assertEqual(events(r)[-1]["turn"]["route"],"Assistant unavailable")
        for bad in ({"history":[{}]*5},{"symbol":"../"},{"chat":42},{"model":"other"},{"question":" "*2}):
            self.assertEqual(c.post("/api/chat/stream",json={**body,**bad}).status_code,422)
        self.assertEqual(c.post("/api/chat/stream",json=body,headers={"Sec-Fetch-Site":"cross-site"}).status_code,403)
        self.assertEqual(c.post("/api/chat/stream",json={"question":"a"*33000}).status_code,413)

    def test_direct_financial_lookup_without_gateway(self):
        row=dict(year=2025,revenue=120,source="https://example.org",end="2025-06-30")
        facts={t:dict(name=t,rows=[row],stale=False) for t in ("MSFT","AAPL","GOOGL")}
        with patch("chat.financials",return_value=facts):
            res=self.client.post("/api/chat/stream",json={"question":"MSFT revenues FY2025"})
        turn=events(res)[-1]["turn"]
        self.assertIn("USD 120",turn["answer"])
        self.assertEqual(turn["route"],"SEC")

    def test_exact_quotes_do_not_require_inference(self):
        quote=dict(points=[[100,15],[200,21]],price=21,name="Nvidia",symbol="NVDA",currency="USD",
                   timestamp=200,session="Closed",change=1,stale=False,url="https://example.org")
        with patch("chat.chart",return_value=quote):
            res=self.client.post("/api/chat/stream",json={"question":"NVDA stock price"})
        self.assertEqual(events(res)[-1]["turn"]["refs"][0]["chart"]["price"],21)
