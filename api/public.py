"""Stateless Vercel API. Visitors keep their own workspace in the browser."""
import os
import re

from fastapi import FastAPI, HTTPException, Request
from guardrails import install, rate_limited
from suggestions import Topic, suggest
from pydantic import BaseModel, ConfigDict, Field, field_validator

from chat import Ask, stream_response
from gateway import Gateway

import feeds
import sec_feeds

app = FastAPI(docs_url=None, redoc_url=None, openapi_url=None)
for path, handler in {
    "markets": feeds.markets, "chart": feeds.get_chart, "lookup": feeds.lookup,
    "news": feeds.news, "statements": sec_feeds.financials, "filings": sec_feeds.reports,
    "caps": feeds.caps, "story/{key}": feeds.story, "brief": sec_feeds.brief,
    "coverage": feeds.coverage,
}.items():
    app.add_api_route("/api/"+path, handler, methods=["GET"])


@app.get("/api/status")
def status():
    gateway = Gateway()
    return {"mode":"hosted", "model":gateway.model if gateway.token else None,
            "provider":gateway.provider if gateway.token else None, "online":bool(gateway.token),
            "revision":os.getenv("VERCEL_GIT_COMMIT_SHA","")[:12]}


class PastTurn(BaseModel):
    model_config = ConfigDict(extra="forbid")
    question: str = Field(max_length=900)
    answer: str = Field(max_length=600)
    symbol: str
    period: str | None = None
    story: str | None = Field(None,pattern=r"^[a-f0-9]{64}$")

    @field_validator("symbol")
    @classmethod
    def ticker(cls,value):
        if not feeds.valid(value):
            raise ValueError("Invalid ticker")
        return value


class HostedQuestion(Ask):
    model_config = ConfigDict(extra="forbid")
    chat: None = None
    edit: None = None
    history: list[PastTurn] = Field(default_factory=list,max_length=4)


def limit(request, bucket, count):
    if rate_limited(request.scope["atlas.client"], bucket, count):
        raise HTTPException(429,"Please wait a minute and try again.")


@app.post("/api/suggestions")
async def starters(request: Request, topic: Topic):
    limit(request, "suggestions", 5)
    return {"suggestions": await suggest(topic, Gateway())}


@app.post("/api/chat/stream")
async def assistant(request: Request, q: HostedQuestion):
    if not q.question.strip() or not feeds.valid(q.symbol):
        raise HTTPException(422,"Enter a question and valid ticker.")
    limit(request, "chat", 12)
    context = [dict(question=m.question,answer=m.answer,symbol=m.symbol,story={"id":m.story},
                    period=m.period if m.period in feeds.RANGES else None) for m in q.history]
    return stream_response(q,context,gateway=Gateway())


@app.middleware("http")
async def dispatch(request: Request, call_next):
    # Vercel adapters can provide the original path or the rewritten function path.
    if request.scope["path"] in {"/api/public", "/api/public.py", "/"}:
        endpoint = request.query_params.get("endpoint","")
        if re.fullmatch(r"chat/stream|[a-z]+(?:/[a-f0-9]{64})?",endpoint):
            request.scope["path"] = "/api/"+endpoint
    response = await call_next(request)
    if request.method=="GET" and request.scope["path"]!="/api/status" and response.status_code==200:
        response.headers["Vercel-CDN-Cache-Control"] = "public, s-maxage=30, stale-while-revalidate=30"
    return response


install(app, hosted=True)
