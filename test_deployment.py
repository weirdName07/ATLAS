import hashlib
import tempfile
import unittest
from pathlib import Path
from unittest.mock import AsyncMock, patch

from fastapi.testclient import TestClient

from api.public import app as public
from app import app
from chat import result


class DeploymentTests(unittest.TestCase):
    def test_cloud_read_only(self):
        with TestClient(public) as c:
            self.assertEqual(c.get("/api/status").json()["mode"],"public")
            self.assertEqual(c.get("/api/public?endpoint=status").json()["mode"],"public")
            with patch("feeds.chart",AsyncMock(return_value={"price":123})):
                self.assertEqual(c.get("/api/public?endpoint=chart&symbol=MSFT").json()["price"],123)
            for name in ("chats","notes","pair","chat/stream","ticks","companies"):
                self.assertEqual(c.get("/api/"+name).status_code,404)
                self.assertEqual(c.get("/api/public",params={"endpoint":name}).status_code,404)
            self.assertEqual(c.post("/api/chat/stream",json={}).status_code,404)
            self.assertEqual(c.put("/api/notes/MSFT",json={}).status_code,404)

    def setUp(self):
        self.origin="https://atlas-example.vercel.app"
        self.token="a"*64
        self.grant={"origin":self.origin,"digest":hashlib.sha256(self.token.encode()).hexdigest()}
        self.headers={"Origin":self.origin,"Authorization":"Bearer "+self.token}
        self.local={"Origin":"http://127.0.0.1:8765","X-Atlas-Pair":"1"}

    def local_client(self):
        folder = self.enterContext(tempfile.TemporaryDirectory())
        self.addCleanup(setattr,app.state,"folder",app.state.folder)
        app.state.folder=Path(folder)
        return self.enterContext(TestClient(app,base_url=self.local["Origin"]))

    def test_only_local_site_can_approve(self):
        client=self.local_client()
        self.assertEqual(client.get("/api/notes",headers=self.headers).status_code,403)
        self.assertEqual(client.get("/api/notes",headers={"Host":"outside.example"}).status_code,400)
        self.assertEqual(client.post("/api/pair",headers=self.headers,json=self.grant).status_code,403)
        self.assertEqual(client.post("/api/pair",headers={"Origin":self.local["Origin"]},json=self.grant).status_code,403)
        for origin in ("null","https://*.vercel.app","http://foo.com","https://good.example/path"):
            self.assertEqual(client.post("/api/pair",headers=self.local,json={**self.grant,"origin":origin}).status_code,400)
        self.assertEqual(client.get("/connect").headers["x-frame-options"],"DENY")

    @patch("chat.infer",new_callable=AsyncMock)
    def test_bound_origin_token_stream_and_revocation(self,infer):
        client=self.local_client()
        infer.return_value=result("Paired reply")
        self.assertEqual(client.post("/api/pair",headers=self.local,json=self.grant).status_code,200)
        preflight=client.options("/api/chat/stream",headers={"Origin":self.origin,"Access-Control-Request-Method":"POST"})
        self.assertEqual(preflight.headers["access-control-allow-origin"],self.origin)
        for bad in ({"Origin":self.origin},{**self.headers,"Origin":"https://other.vercel.app"},
                    {**self.headers,"Authorization":"Bearer invalid"}):
            self.assertEqual(client.get("/api/chats",headers=bad).status_code,403)
        self.assertEqual(client.put("/api/notes/MSFT",headers=self.headers,json={"body":"test"}).status_code,200)
        self.assertEqual(client.get("/api/notes",headers=self.headers).json()["MSFT"],"test")
        reply=client.post("/api/chat/stream",headers=self.headers,json={"question":"Explain diversification"})
        self.assertIn("Paired reply",reply.text)
        self.assertEqual(reply.headers["access-control-allow-origin"],self.origin)
        self.assertEqual(client.post("/api/disconnect",headers=self.headers).status_code,200)
        self.assertEqual(client.get("/api/notes",headers=self.headers).status_code,403)
