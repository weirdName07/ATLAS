import tempfile
import unittest
from pathlib import Path
from fastapi.testclient import TestClient
from app import app
from finance import normalize, open_store, percent, snapshot, TAGS


class FinanceTests(unittest.TestCase):
    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.folder = Path(folder.name)

    def test_seed_idempotent(self):
        open_store(self.folder).close()
        db = open_store(self.folder)
        self.addCleanup(db.close)
        result = snapshot(db)
        self.assertEqual([len(c["rows"]) for c in result.values()], [5]*3)
        ms = result["MSFT"]["rows"]
        self.assertEqual(ms[-1]["revenue"], 281724000000)
        self.assertEqual(ms[-1]["margin"], "45.62")
        self.assertIsNone(ms[0]["growth"])
        self.assertEqual(result["AAPL"]["rows"][2]["growth"], "-2.80")
        self.assertIn("msft-20250630", ms[-1]["source"])

    def test_rounding(self):
        self.assertIsNone(percent(1, 0))
        self.assertEqual(percent(1, 32), "3.13")

    def test_filter_periods_and_conflicts(self):
        obs = dict(start="2024-07-01", end="2025-06-30", form="10-K", fp="FY",
                   accn="000-25-001", filed="2025-07-30", val=100)
        gaap = {tags[0]: {"units": {"USD": [obs, obs, dict(obs, start="2025-04-01", val=1)]}}
                for tags in TAGS.values()}
        payload = {"cik": 789019, "facts": {"us-gaap": gaap}}
        self.assertEqual(normalize("MSFT", payload)[0][2:5], (100,100,100))
        gaap["NetIncomeLoss"]["units"]["USD"].append(dict(obs, val=5))
        self.assertEqual(normalize("MSFT", payload), [])
        with self.assertRaises(ValueError):
            normalize("AAPL", payload)

    def test_api(self):
        original = app.state.folder
        self.addCleanup(setattr, app.state, "folder", original)
        app.state.folder = self.folder
        with TestClient(app) as client:
            self.assertEqual(len(client.get("/api/companies").json()), 3)
            self.assertEqual(client.put("/api/notes/INVALID!", json={"body":"abc"}).status_code, 404)
            client.put("/api/notes/MSFT", json={"body":"abc"})
            self.assertEqual(client.get("/api/notes").json(), {"MSFT":"abc"})
