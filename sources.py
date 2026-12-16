"""Shared outbound policy for the configured quote, news and SEC feeds."""
import asyncio
import os
import re
import ssl

import certifi
import httpx

from catalog import TOPICS

UA = "ATLAS Research/1.0 (local financial dashboard)"
CHANNELS = {k:v for sources in TOPICS.values() for k,v in sources.items()}
SEC_HOSTS = {"www.sec.gov", "data.sec.gov"}
FEED_HOSTS = {"query1.finance.yahoo.com", "query2.finance.yahoo.com", "news.google.com",
              "www.bloomberg.com", "www.bbc.com",
              "feeds.ndtv.com", "www.ndtv.com", "www.upi.com", "arstechnica.com", "www.espn.com"}
FEED_HOSTS.update(httpx.URL(url).host for url in CHANNELS.values())
SEC = asyncio.Lock()
SLOTS = asyncio.Semaphore(6)
TLS = ssl.create_default_context(cafile=certifi.where())


def validate_source(url, sec):
    target = httpx.URL(url)
    if (target.scheme != "https" or target.userinfo or target.port is not None or
            target.host not in (SEC_HOSTS if sec else FEED_HOSTS)):
        raise ValueError("Unexpected feed origin.")
    return target


async def get(url,sec=False):
    headers = {"User-Agent":(os.getenv("SEC_USER_AGENT") or UA) if sec else UA}
    limit = 64_000_000 if sec else 8_000_000
    async with (SEC if sec else SLOTS), httpx.AsyncClient(
            headers=headers,verify=TLS,timeout=18 if sec else 8,trust_env=False) as client:
        for _ in range(4):
            target = validate_source(url,sec)
            if sec:
                await asyncio.sleep(.55)
            async with client.stream("GET",target) as response:
                if response.is_redirect:
                    url = target.join(response.headers["location"])
                    continue
                response.raise_for_status()
                body = bytearray()
                async for chunk in response.aiter_bytes(65536):
                    if len(body)+len(chunk)>limit:
                        raise ValueError("Feed response too large.")
                    body.extend(chunk)
                return httpx.Response(response.status_code,content=bytes(body),request=response.request)
        raise ValueError("Too many redirects.")


def valid(symbol):
    return bool(re.fullmatch(r"\^?[A-Z0-9][A-Z0-9.=~-]{0,18}",symbol))
