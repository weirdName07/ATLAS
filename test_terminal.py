import tempfile
import unittest
from pathlib import Path
from unittest.mock import AsyncMock,patch

from fastapi.testclient import TestClient

from app import app
from chat import numbers, result, table_value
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
