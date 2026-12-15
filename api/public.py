"""Vercel entry point. No model, local databases or user data in this process."""
import os
import re

from fastapi import FastAPI, Request

import feeds

app = FastAPI(docs_url=None, redoc_url=None, openapi_url=None)
for path, handler in {
    "markets": feeds.markets, "chart": feeds.get_chart, "lookup": feeds.lookup,
    "news": feeds.news, "statements": feeds.financials, "filings": feeds.reports,
    "caps": feeds.caps, "story/{key}": feeds.story, "brief": feeds.brief,
    "coverage": feeds.coverage,
}.items():
    app.add_api_route("/api/"+path, handler, methods=["GET"])


@app.get("/api/status")
def status():
    return {"mode":"public", "online":False, "revision":os.getenv("VERCEL_GIT_COMMIT_SHA","")[:12]}


@app.middleware("http")
async def dispatch(request: Request, call_next):
    # Vercel adapters can provide the original path or the rewritten function path.
    if request.scope["path"] in {"/api/public", "/api/public.py", "/"}:
        endpoint = request.query_params.get("endpoint","")
        if re.fullmatch(r"[a-z]+(?:/[a-f0-9]{64})?",endpoint):
            request.scope["path"] = "/api/"+endpoint
    response = await call_next(request)
    if response.status_code == 200 and request.url.path != "/api/status":
        response.headers["Vercel-CDN-Cache-Control"] = "public, s-maxage=30, stale-while-revalidate=30"
    return response
