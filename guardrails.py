"""Shared limits for hosted functions and the local desktop API."""
import time
from collections import OrderedDict, deque
from urllib.parse import urlsplit

from fastapi.exceptions import RequestValidationError
from starlette.datastructures import Headers, MutableHeaders
from starlette.responses import JSONResponse

HEADERS = {
    "Content-Security-Policy": "default-src 'self'; base-uri 'none'; object-src 'none'; frame-ancestors 'none'; form-action 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: https:; connect-src 'self' wss://streamer.finance.yahoo.com; font-src 'self'",
    "X-Content-Type-Options": "nosniff",
    "X-Frame-Options": "DENY",
    "Referrer-Policy": "no-referrer",
    "Permissions-Policy": "camera=(), microphone=(), geolocation=(), payment=()",
    "Cross-Origin-Resource-Policy": "same-origin"
}
bursts = OrderedDict()


def rate_limited(client, bucket, limit):
    now = time.monotonic()
    key = (client, bucket)
    calls = bursts.setdefault(key, deque())
    bursts.move_to_end(key)
    if len(bursts) > 2048:
        bursts.popitem(last=False)
    while calls and calls[0] <= now - 60:
        calls.popleft()
    if len(calls) >= limit:
        return True
    calls.append(now)
    return False


async def invalid_request(request, exc):
    # Don't echo private prompts or arbitrary client input in validation errors.
    return JSONResponse({"detail":"Invalid request parameters."}, 422)


def install(app, *, hosted=False):
    app.add_exception_handler(RequestValidationError, invalid_request)
    app.add_middleware(ApiBoundary, hosted=hosted)


class ApiBoundary:
    def __init__(self, app, hosted):
        self.app, self.hosted = app, hosted

    async def __call__(self, scope, receive, send):
        if scope["type"] != "http":
            return await self.app(scope, receive, send)
        headers = Headers(scope=scope)
        method, path = scope["method"], scope["path"]
        api = self.hosted or path.startswith("/api/")

        async def secure(message):
            if message["type"] == "http.response.start":
                out = MutableHeaders(scope=message)
                for name, value in HEADERS.items():
                    if name != "Content-Security-Policy" or api or path in ("/","/index.html"):
                        out[name] = value
                if api:
                    out["Cache-Control"] = "private, no-store, no-transform"
            await send(message)

        async def reject(code, detail):
            await JSONResponse({"detail": detail}, code)(scope, receive, secure)

        if not api:
            return await self.app(scope, receive, secure)
        if len(scope["query_string"]) > 4096:
            return await reject(414, "Query too long.")
        if headers.get("sec-fetch-site") in ("cross-site","same-site"):
            return await reject(403, "Same-origin requests only.")
        origin = headers.get("origin")
        if origin:
            try:
                source = urlsplit(origin)
            except ValueError:
                return await reject(403, "Invalid origin.")
            if (source.scheme not in ("http","https") or source.netloc.lower() != headers.get("host","").lower()
                    or (self.hosted and source.scheme != "https")):
                return await reject(403, "Same-origin requests only.")
        if self.hosted:
            peer = (scope.get("client") or ("unknown",))[0]
            client = (headers.get("x-vercel-forwarded-for") or peer).split(",")[0].strip()[:64]
            scope["atlas.client"] = client
            if rate_limited(client, "api", 180):
                return await reject(429, "Please try again in a minute.")
        if method in ("POST","PUT","PATCH"):
            if headers.get("content-type","").split(";")[0].strip().lower() != "application/json":
                return await reject(415, "Expected JSON.")
            limit = 32768 if self.hosted else 128000
            length = headers.get("content-length","0")
            if len(length)>10 or not length.isdigit() or not length.isascii() or int(length)>limit:
                return await reject(413, "Request too large.")
            # Enforce the same bound for chunked bodies before JSON parsing.
            body = bytearray()
            while True:
                message = await receive()
                if message["type"] == "http.disconnect":
                    return
                if len(body)+len(message.get("body",b"")) > limit:
                    return await reject(413, "Request too large.")
                body.extend(message.get("body",b""))
                if not message.get("more_body"):
                    break
            sent = False

            async def replay():
                nonlocal sent
                if sent:
                    return await receive()
                sent = True
                return {"type":"http.request", "body":bytes(body), "more_body":False}

            return await self.app(scope, replay, secure)
        return await self.app(scope, receive, secure)
