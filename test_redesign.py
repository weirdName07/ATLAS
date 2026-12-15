import unittest
from unittest.mock import AsyncMock, patch

from chat import Ask, respond
from feeds import RANGES
from statements import build_statements


class Statements(unittest.TestCase):
    def test_periods_inputs_and_growth(self):
        facts = {}
        def obs(tag, year, quarter, end, amount):
            facts.setdefault(tag, {"units":{"USD":[]}})["units"]["USD"].append(
                dict(form="10-K" if quarter=="FY" else "10-Q", start=f"{year}-01-01",
                     end=f"{year}-{end}", fy=year, fp=quarter, filed=f"{year}-{end}",
                     accn="123-45", val=amount))

        for year, revenue in [(2024,100), (2025,125)]:
            for q,end,val in [("Q1","03-31",20), ("Q2","06-30",50), ("Q3","09-30",75), ("FY","12-31",revenue)]:
                obs("Revenues", year, q, end, val)
        for tag,val in [("CostOfRevenue",50),("OperatingIncomeLoss",25),("NetIncomeLoss",20),
                        ("NetCashProvidedByUsedInOperatingActivities",40),
                        ("PaymentsToAcquirePropertyPlantAndEquipment",15),("IncomeTaxExpenseBenefit",3),
                        ("InterestExpenseNonoperating",1),("Depreciation",4),("AmortizationOfIntangibleAssets",2)]:
            obs(tag,2025,"FY","12-31",val)
        data = build_statements({"cik":1,"facts":{"us-gaap":facts}},1)
        first,last = data["rows"]
        self.assertNotIn("ebitda",first)
        self.assertEqual((last["ebitda"],last["fcf"]),(30,25))
        self.assertEqual((last["margin"],last["grossMargin"],last["growth"]),("20.00","60.00","25.00"))
        quarters = data["quarters"][-4:]
        self.assertEqual([r["revenue"] for r in quarters],[20,30,25,50])
        self.assertEqual(quarters[-1]["growth"],"100.00")
        self.assertEqual([r["value"] for r in quarters[-1]["inputs"]["revenue"]],[125,75])
        self.assertNotIn("fcf",quarters[-1])

    def test_chart_periods(self):
        for period in RANGES:
            self.assertEqual(Ask(question="Explain chart",period=period).period,period)


class Assistant(unittest.IsolatedAsyncioTestCase):
    async def test_drivers_use_relevant_news_and_chart(self):
        news = {"items":[dict(title=t,publisher="wire",url="https://example.org",time=1)
                         for t in ["Fed discusses inflation", "Gold jumps", "Sports recap"]]}
        with patch("chat.news",AsyncMock(return_value=news)), patch("chat.market_evidence",AsyncMock(return_value={"chart":True})), patch("chat.infer",AsyncMock()) as infer:
            _,symbol = await respond(Ask(question="What news could be driving Gold futures (GC=F)?",symbol="GC=F"),[])
            self.assertEqual(symbol,"GC=F")
            rows = infer.await_args.args[2]
            self.assertEqual(len(rows),3)
            self.assertTrue(rows[0]["chart"])
            self.assertNotIn("Sports",str(rows))

    async def test_analyst_coverage(self):
        report = dict(title="Company upgraded",date="Nov",url="https://example.org",publisher="source")
        with patch("chat.coverage",AsyncMock(return_value={"reports":{"items":[report]}})), patch("chat.infer",AsyncMock()) as infer:
            await respond(Ask(question="Summarize analyst sentiment for MSFT"),[])
            self.assertTrue(infer.await_args.args[2][0]["analyst"])
