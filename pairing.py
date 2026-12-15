"""Authorize one browser tab on an explicitly approved HTTPS origin."""
import hashlib
import re
import secrets
import time

from fastapi import HTTPException, Request
from fastapi.responses import HTMLResponse, JSONResponse, Response
from pydantic import BaseModel, Field
from starlette.middleware.trustedhost import TrustedHostMiddleware

from finance import ROOT

PRIVATE = re.compile(r"/api/(?:status|ticks|notes(?:/[^/]+)?|chats(?:/\d+)?|chat/stream|disconnect)")
TTL = 12*3600


class Grant(BaseModel):
    origin: str = Field(max_length=260)
    digest: str = Field(pattern="^[a-f0-9]{64}$")


def approved_origin(value):
    return bool(re.fullmatch(r"https://(?:[a-z0-9][a-z0-9-]*\.)+[a-z]{2,63}",value))


def install(app):
    grants = {}

    @app.get("/connect",include_in_schema=False)
    def connect():
        return HTMLResponse((ROOT/"connect.html").read_text(encoding="utf-8"),headers={
            "Content-Security-Policy":"default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'",
            "Referrer-Policy":"no-referrer","Cache-Control":"no-store","X-Frame-Options":"DENY"})

    @app.post("/api/pair",include_in_schema=False)
    async def pair(grant:Grant,request:Request):
        if request.headers.get("origin")!=str(request.base_url).rstrip("/") or request.headers.get("x-atlas-pair")!="1":
            raise HTTPException(403)
        if not approved_origin(grant.origin):
            raise HTTPException(400,"Invalid site")
        now=time.monotonic()
        for key,(_,expiry) in list(grants.items()):
            if expiry<=now:
                del grants[key]
        if len(grants)>=32:
            raise HTTPException(429,"Too many paired tabs")
        grants[grant.digest]=(grant.origin,now+TTL)
        return {"paired":True}

    @app.post("/api/disconnect",include_in_schema=False)
    async def disconnect(request:Request):
        grants.pop(getattr(request.state,"grant",None),None)
        return {"paired":False}

    @app.middleware("http")
    async def private_access(request:Request,call_next):
        origin = request.headers.get("origin")
        if not request.url.path.startswith("/api/") or origin==str(request.base_url).rstrip("/"):
            return await call_next(request)
        if not origin and request.headers.get("sec-fetch-site")!="cross-site":
            return await call_next(request)
        now = time.monotonic()
        if (not origin or not PRIVATE.fullmatch(request.url.path)
                or not any(site==origin and expiry>now for site,expiry in grants.values())):
            return JSONResponse({"detail":"Local approval required"},403)
        headers = {"Access-Control-Allow-Origin":origin,"Vary":"Origin","Cache-Control":"no-store"}
        if request.method=="OPTIONS":
            headers.update({"Access-Control-Allow-Methods":"GET, PUT, POST",
                            "Access-Control-Allow-Headers":"Authorization, Content-Type",
                            "Access-Control-Allow-Private-Network":"true"})
            return Response(status_code=204,headers=headers)
        bearer = request.headers.get("authorization","")
        digest = hashlib.sha256(bearer[7:].encode()).hexdigest()
        site,expiry = grants.get(digest,("",0))
        if not bearer.startswith("Bearer ") or expiry<=now or not secrets.compare_digest(site,origin):
            return JSONResponse({"detail":"Pair this tab again"},403,headers=headers)
        request.state.grant = digest
        response = await call_next(request)
        response.headers.update(headers)
        return response

    app.add_middleware(TrustedHostMiddleware,allowed_hosts=["127.0.0.1","localhost","testserver"])
