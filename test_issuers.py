import unittest
from unittest.mock import patch

from fastapi.testclient import TestClient

from api.public import app
from global_statements import build_global


class IssuerReports(unittest.TestCase):
    def setUp(self):
        self.client = self.enterContext(TestClient(app))

    def test_us_company_outside_initial_three(self):
        facts = {"rows":[{"year":2025}]}
        with patch("sec_feeds.statements",return_value=facts) as sec, patch("sec_feeds.global_statements") as other:
            res = self.client.get("/api/statements?symbol=nvda")
            self.assertEqual(res.json(),{"NVDA":facts})
            sec.assert_awaited_once_with("NVDA")
            other.assert_not_awaited()

    def test_exchange_tickers_and_missing_facts(self):
        data = {"rows":[],"quarters":[]}
        with patch("sec_feeds.statements",return_value={"stale":True}) as sec, \
                patch("sec_feeds.global_statements",return_value=data) as other:
            for ticker in ("TCS.NS","7203.T","0700.HK","SAP.DE","JPM"):
                res = self.client.get("/api/statements",params={"symbol":ticker})
                self.assertEqual(res.json(),{ticker:data})
                other.assert_awaited_with(ticker)
            sec.assert_awaited_once_with("JPM")
            for invalid in ("^GSPC","USDINR=X","../test"):
                self.assertEqual(self.client.get("/api/statements",params={"symbol":invalid}).status_code,422)
            self.assertEqual(other.await_count,5)

    def test_periods_units_growth_and_sources(self):
        def series(key, values, unit="INR", length="12M", symbol="TCS.NS"):
            entries = [dict(asOfDate=end,reportedValue={"raw":v},periodType=length,currencyCode=unit)
                       for end,v in values]
            return {"meta":{"type":[key],"symbol":[symbol]},key:entries}
        annual = [("2025-03-31",100),("2026-03-31",120)]
        result = build_global("TCS.NS",[
            series("annualOperatingRevenue",annual),
            series("annualOperatingIncome",[("2026-03-31",30)]),
            series("annualFreeCashFlow",annual,symbol="OTHER"),
            series("annualNetIncome",annual,unit="USD"),
            series("annualEBITDA",annual,length="3M"),
            series("quarterlyTotalRevenue",annual,length="3M"),
            series("quarterlyOperatingRevenue",[("2026-03-31",50)],length="3M"),
        ])
        row = next(r for r in result["rows"] if r["end"]=="2026-03-31" and r["currency"]=="INR")
        self.assertEqual(row["growth"],"20.00")
        self.assertEqual(row["margin"],"25.00")
        self.assertEqual(row["inputs"]["revenue"][0]["tag"],"OperatingRevenue")
        self.assertEqual(row["inputs"]["prior"][0]["end"],"2025-03-31")
        self.assertIn("/TCS.NS/",row["source"])
        for field in ("fcf","net","ebitda"):
            self.assertNotIn(field,row)
        self.assertEqual(result["quarters"][-1]["revenue"],120)
        self.assertEqual(result["quarters"][-1]["inputs"]["revenue"][0]["tag"],"TotalRevenue")
        self.assertNotIn("growth",result["quarters"][0])
