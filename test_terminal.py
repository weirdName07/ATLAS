import tempfile
import json
import unittest
from pathlib import Path
from unittest.mock import AsyncMock,patch

from fastapi.testclient import TestClient

from app import app
from chat import table_value
from inference import numbers, result, preview, OUT
from ticks import decode
from feeds import valid


class TerminalTests(unittest.TestCase):
    def setUp(self):
        folder = self.enterContext(tempfile.TemporaryDirectory())
        self.addCleanup(setattr,app.state,"folder",app.state.folder)
        app.state.folder = Path(folder)
        self.client = self.enterContext(TestClient(app))

    def test_public_interface(self):
        self.assertNotIn("/api/research/documents",app.openapi()["paths"])
        self.assertFalse(valid("../secret"))
        self.assertTrue(valid("RELIANCE.NS"))
        self.assertEqual(self.client.get("/api/chart?symbol=ABC!").status_code,422)

    def test_format_and_year(self):
        self.assertEqual(numbers("442.50, 69 % and 12,000"),numbers("442.5 69% 12000"))
        self.assertNotEqual(numbers("69%"),numbers("69"))
        self.assertEqual(table_value({"tables":[["","Year","2024 2025","Google Search & other $ 198,084 $ 224,532"]]},
                                     "Google Search & other",2025)[0],224532)

    def test_tick_and_partial_json(self):
        tick=decode('{"type":"pricing","message":"CghFVVJVU0Q9WBWVYIk/GIC5/Z3PaCoDQ0NZMA44AUUN7ri9ZQBIfrrYAQj1AgBIfrr9Ag3uuL0="}')
        self.assertEqual(tick["symbol"],"EURUSD=X")
        self.assertGreater(tick["price"],0)
        self.assertEqual(preview('{"answer":"Test\\nsecond\\u00'),"Test\nsecond")
        self.assertEqual(preview('{"answer":"done","citations":[1]}'),"done")

    @patch("chat.infer",new_callable=AsyncMock)
    def test_streamed_revisions(self,mock):
        async def answer(text,context,records):
            await OUT.get().put(("delta","The "))
            return result("The answer.")
        mock.side_effect=answer
        def send(q,**opts):
            resp=self.client.post("/api/chat/stream",json=dict(question=q,**opts))
            events=[json.loads(line[6:]) for line in resp.text.splitlines() if line]
            self.assertEqual("".join(e.get("delta","") for e in events),"The answer.")
            return events[-1]["turn"]["chat"]
        a=send("Explain diversification")
        send("Example please",chat=a)
        send("More information",chat=a)
        b=send("Explain briefly",chat=a,edit=1)
        self.assertNotEqual(a,b)
        self.assertEqual(len(mock.call_args.args[1]),1)
        self.assertEqual(len(self.client.get(f"/api/chats/{a}").json()),3)
        self.assertEqual([t["question"] for t in self.client.get(f"/api/chats/{b}").json()],
                         ["Explain diversification","Explain briefly"])
        self.assertEqual(self.client.delete(f"/api/chats/{a}",headers={"Origin":"https://other.test"}).status_code,403)
        self.assertEqual(self.client.delete(f"/api/chats/{a}").status_code,204)
        self.assertEqual(self.client.get(f"/api/chats/{a}").json(),[])
        self.assertEqual([m["id"] for m in self.client.get("/api/chats").json()],[b])
        self.assertEqual(len(self.client.get(f"/api/chats/{b}").json()),2)

    @patch("chat.chart",new_callable=AsyncMock)
    def test_persisted_chart(self,mock):
        mock.return_value=dict(points=[[100,15],[200,21],[300,16]],price=16,name="Nvidia",
             symbol="NVDA",currency="USD",timestamp=300,session="Closed",stale=False,change=-1,url="https://example.org")
        turn=self.client.post("/api/chat",json={"question":"NVDA stock price","period":"5d"}).json()
        saved=self.client.get("/api/chats/"+str(turn["chat"])).json()[0]["refs"][0]["chart"]
        self.assertEqual(saved["period"],"5d")
        self.assertEqual(saved["points"],mock.return_value["points"])

    @patch("chat.filing_evidence",new_callable=AsyncMock)
    def test_conversation(self,mock):
        mock.return_value = ([],result("From EDGAR"))
        first = self.client.post("/api/chat",json={"question":"Google Search revenue FY2025"}).json()
        chat = first["chat"]
        self.assertEqual(first["symbol"],"GOOGL")
        self.client.post("/api/chat",json={"question":"and FY2024?", "chat":chat})
        self.assertEqual(mock.call_args.args[2],2024)
        self.assertEqual(mock.call_args.args[0],"GOOGL")
        second = self.client.post("/api/chat",json={"question":"Google Search revenue FY2023"}).json()
        self.assertNotEqual(second["chat"],chat)
        self.assertEqual(len(self.client.get("/api/chats").json()),2)
        self.assertEqual(len(self.client.get(f"/api/chats/{chat}").json()),2)

    @patch("chat.infer",new_callable=AsyncMock)
    def test_history_context(self,mock):
        mock.return_value = result("A general explanation")
        first = self.client.post("/api/chat",json={"question":"Define diversification"}).json()
        self.client.post("/api/chat",json={"question":"Explain that simply","chat":first["chat"]})
        self.assertEqual(mock.call_args.args[1][0]["answer"],"A general explanation")
