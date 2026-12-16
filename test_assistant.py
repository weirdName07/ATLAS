import json
import unittest
from datetime import datetime, timezone
from unittest.mock import AsyncMock, patch

from fastapi.testclient import TestClient
from api.public import app
from guardrails import bursts
from chat import Ask, chart_facts, infer, requested_period, respond
import feeds
from feed_cache import CACHE
from gateway import Gateway, MODEL


def ts(y):
    return int(datetime(y,1,1,tzinfo=timezone.utc).timestamp())


def sample():
    return dict(points=[[ts(2016),10],[ts(2018),20],[ts(2020),12],[ts(2026),30]],
                price=30,name="Nvidia",symbol="NVDA",currency="USD",timestamp=ts(2026),
                session="Closed",stale=False,change=200,url="https://example.org")


class Charts(unittest.IsolatedAsyncioTestCase):
    async def test_risks_with_missing_annual_report(self):
        facts={"rows":[dict(year=2026,end="2026-06-30",revenue=123,capex=12,source="https://example.org/sec")]}
        news={"items":[dict(title=title,time=123,publisher="Wire",url="https://example.org/news",
                            summary="Storage operations failed.") for title in ("Microsoft outage","Unrelated event")]}
        with patch("chat.filing_evidence",side_effect=TimeoutError), patch("chat.statements",return_value=facts), \
                patch("chat.news",return_value=news),patch("chat.infer",new_callable=AsyncMock) as model:
            _,symbol=await respond(Ask(question="Explain the risks for MSFT",symbol="NVDA"),[])
            self.assertEqual(symbol,"MSFT")
            records=model.await_args.args[2]
            self.assertEqual(len(records),2)
            self.assertIn("capital expenditure USD 12",records[0]["text"])
            self.assertIn("Storage operations failed",records[1]["text"])

    async def test_explicit_filing_risk_does_not_substitute_current_news(self):
        with patch("chat.filing_evidence",return_value=([],None)),patch("chat.risk_evidence") as other:
            turn,_=await respond(Ask(question="What risks are in the MSFT FY2024 10-K?"),[])
            self.assertEqual(turn["route"],"No coverage")
            other.assert_not_called()

    async def test_arbitrary_window_and_fewer_observations(self):
        rows=sample()["points"]
        reply={"chart":{"result":[dict(timestamp=[t for t,_ in rows],
            meta={"regularMarketPrice":30,"regularMarketTime":ts(2026)},
            indicators={"quote":[{"close":[v for _,v in rows]}]},
            events={"splits":{"old":{"date":ts(2016)},"new":{"date":ts(2020)}}})]}}
        with patch.dict(CACHE,{},clear=True), patch("feeds.get",new_callable=AsyncMock) as get:
            from unittest.mock import Mock
            get.return_value=Mock(json=lambda:reply)
            for p,count in [("8y",3),("10y",4),("30y",4),("max",4)]:
                chart=await feeds.chart("NVDA",p)
                self.assertEqual(len(chart["points"]),count)
                self.assertEqual(len(chart["candles"]),count)
                if p=="8y":
                    self.assertEqual(chart["change"],50)
                    self.assertEqual(len(chart["annotations"]),1)
            get.assert_awaited_once()
        facts=chart_facts(sample(),"30y")
        self.assertIn("2016-01-01 to 2026-01-01",facts)
        self.assertIn("-40.00%",facts)
        self.assertIn("recovered",facts)
        self.assertIn("one plotted",chart_facts(dict(sample(),points=rows[:1]),"max"))

    async def test_explicit_ranges_and_followup(self):
        for text,period in [("past decade","10y"),("12-year chart","12y"),("ten years","10y"),
                            ("full history","max"),("10-year treasury",None),("3 months","3mo")]:
            self.assertEqual(requested_period(text),period)
        with patch("chat.market_evidence",new_callable=AsyncMock) as get, patch("chat.infer",new_callable=AsyncMock) as model:
            get.return_value={"chart":sample()}
            await respond(Ask(question="Analyze NVDA stock over the last 12 years",period="5y"),[])
            get.assert_awaited_once_with("NVDA","12y")
            model.assert_awaited_once()
            past=[dict(question="Analyze NVDA stock",symbol="NVDA",answer="Example",period="12y")]
            await respond(Ask(question="How did it perform?"),past)
            get.assert_awaited_with("NVDA","12y")
            await respond(Ask(question="And over 20 years?"),past)
            get.assert_awaited_with("NVDA","20y")
            await respond(Ask(question="What is a stock?"),past)
            self.assertEqual(model.await_args.args[2],[])

    async def test_unverified_chart_answer_is_retried(self):
        with patch("inference.completion",new_callable=AsyncMock) as complete:
            complete.side_effect=['{"answer":"It fell 90%.","citations":[1]}',
                                  '{"answer":"The price recovered.","citations":[1]}']
            data=[dict(chart=sample(),name="NVDA",text="The price recovered.")]
            answer=await infer("What happened?",[],data)
            self.assertEqual(answer["answer"],"The price recovered.")
            self.assertEqual(complete.await_count,2)


class EndToEnd(unittest.TestCase):
    def setUp(self):
        bursts.clear()
        self.client=self.enterContext(TestClient(app))

    def send(self,**kwargs):
        response=self.client.post("/api/chat/stream",json=kwargs)
        self.assertEqual(response.status_code,200)
        parts=[json.loads(line[6:]) for line in response.text.splitlines() if line.startswith("data: ")]
        turn=parts[-1]["turn"]
        self.assertEqual("".join(p.get("delta","") for p in parts),turn["answer"])
        return turn

    def test_discuss_article_and_change_subject(self):
        story=dict(id="a"*64,title="Lending rates rise",url="https://www.bbc.com/news",publisher="BBC",time=123)
        requests=[]
        async def stream(self,client,payload):
            requests.append(json.loads(payload["messages"][1]["content"]))
            yield '{"answer":"Borrowers '
            yield 'face higher costs.","citations":[1]}'
        with patch("articles.resolve",return_value=story), patch("articles.read_story",return_value=[
            "Unlike major firms, smaller borrowers face higher costs."]), patch.object(Gateway,"chunks",stream), patch("chat.chart",return_value=sample()):
            turn=self.send(question="What is the writer saying?",story=story["id"])
            self.assertIn("smaller borrowers",requests[0]["records"][0]["text"])
            self.assertEqual(turn["route"],"Article analysis · BBC")
            self.send(question="Who benefits?",story=story["id"],history=[dict(question=turn["question"],
                      answer=turn["answer"],symbol="MSFT",story=story["id"])])
            self.assertEqual(requests[1]["history"][0]["answer"],turn["answer"])
            turn=self.send(question="Interpret the NVDA price chart for 10 years",story=story["id"])
            self.assertEqual(turn["route"],MODEL)
            self.assertEqual(turn["refs"][0]["chart"]["period"],"10y")
            self.assertNotIn("story",turn)

    def test_unconfigured_key_only_shows_data(self):
        with patch.dict("os.environ",{"GROQ_API_KEY":""}), patch("chat.chart",return_value=sample()):
            turn=self.send(question="Analyze NVDA stock over 20 years")
            self.assertTrue(turn["evidenceOnly"])
            self.assertIn("drawdown",turn["answer"])
            self.assertEqual(turn["period"],"20y")
