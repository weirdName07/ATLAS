import unittest
from unittest.mock import patch, AsyncMock

import articles
from chat import Ask, respond, result, infer


class ArticleTests(unittest.IsolatedAsyncioTestCase):
    def setUp(self):
        self.item=dict(id="b"*64,url="https://www.bbc.com/story",publisher="BBC",
                       title="Central bank raises rates",time=1700000000,summary="")
        self.scope=patch.dict(articles.STORIES,{self.item["id"]:self.item})
        self.scope.start()
        self.addCleanup(self.scope.stop)

    def test_publisher_boundaries(self):
        for url in ("https://www.bbc.com.fake.example/", "https://127.0.0.1/",
                    "https://www.bbc.com@localhost/","https://www.bbc.com:8765/"):
            with self.assertRaises(ValueError):
                articles.destination(url)
        self.assertEqual(articles.destination("https://www.bbc.com/story").host,"www.bbc.com")

    def test_extraction(self):
        lines = ["The board reviewed borrowing costs and evidence from local traders. "*3,
                 "The increase in financing costs hit smaller businesses hardest. "*3,
                 "However, larger firms paid lower rates because of older contracts. "*3]
        page="<article><nav><p>subscribe</p></nav>"+"".join("<p>"+p+"</p>" for p in lines)+"</article>"
        self.assertEqual(articles.extract(page,"Rates"),[p.strip() for p in lines])
        self.assertFalse(articles.extract(page.replace("</article>","<p>Subscribe to continue</p></article>"),"Rates"))
        self.assertFalse(articles.extract("<h1>Unrelated celebrity interview</h1>"+page,self.item["title"]))

    def test_long_article(self):
        lines = ["Lead "+("a"*900)]+["Background "+("x"*900)]*15+["Conclusion "+("z"*900)]
        lines[5]="However, borrowing costs fell. "+("b"*900)
        blocks=articles.passages(lines,"borrowing costs")
        self.assertEqual(len(blocks),9)
        self.assertIn("Lead",blocks[0][1])
        self.assertIn("Conclusion",blocks[-1][1])
        self.assertIn(6,dict(blocks))

    @patch("chat.infer",new_callable=AsyncMock)
    @patch("articles.read_story",new_callable=AsyncMock)
    async def test_discussion_and_followup(self,read,model):
        read.return_value=["First detail. "*60,"A conflicting view. "*40]
        model.return_value=result("Interpretation")
        q=Ask(question="What about stocks and interest rates?",story=self.item["id"])
        response,_=await respond(q,[{"question":"Unrelated","answer":"Other"}])
        self.assertEqual(model.call_args.args[1],[])
        refs=model.call_args.args[2]
        self.assertEqual(len(refs),2)
        self.assertTrue(all(r["url"]==self.item["url"] for r in refs))
        self.assertEqual(response["story"]["id"],q.story)
        await respond(Ask(question="What else?",story=q.story),[response])
        self.assertEqual(model.call_args.args[1],[response])

    @patch("chat.infer",new_callable=AsyncMock)
    @patch("articles.read_story",new_callable=AsyncMock)
    async def test_restricted(self,read,model):
        read.return_value=[]
        q=Ask(question="Discuss the article",story=self.item["id"])
        response,_=await respond(q,[])
        self.assertEqual(response["route"],"Headline only")
        model.assert_not_awaited()
        self.item["summary"]="The board voted to change policy after reviewing the financial outlook for smaller businesses."
        model.return_value=result("Limited interpretation")
        response,_=await respond(q,[])
        self.assertIn("RSS preview",response["answer"])
        self.assertEqual(model.call_args.args[2][0]["article"],"summary")

    @patch("inference.completion",new_callable=AsyncMock)
    @patch("articles.read_story",new_callable=AsyncMock)
    async def test_gateway_denial_keeps_sources_without_claiming_analysis(self,read,complete):
        from gateway import GatewayDenied
        read.return_value=["The board discussed financing costs and investment plans."]
        complete.side_effect=GatewayDenied({"type":"access_denied"})
        with self.assertLogs(level="WARNING"):
            response,_=await respond(Ask(question="Discuss this",story=self.item["id"]),[])
        self.assertEqual(response["route"],"AI access denied · BBC")
        self.assertEqual(response["refs"][0]["text"],read.return_value[0])
        self.assertEqual(response["story"]["id"],self.item["id"])

    @patch("inference.completion",new_callable=AsyncMock)
    async def test_unsupported_number_retries_once(self,complete):
        complete.side_effect=['{"answer":"Costs rose 78%.","citations":[1]}',
                              '{"answer":"Borrowing costs rose.","citations":[1]}']
        refs=[dict(article="body",name="Report",text="Borrowing costs rose.")]
        answer=await infer("Explain this",[],refs)
        self.assertEqual(answer["answer"],"Borrowing costs rose.")
        self.assertEqual(complete.await_count,2)
