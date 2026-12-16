"""Bounded feed snapshots. Saved research and chat history never enter this cache."""
import asyncio
import json
import time
from collections import OrderedDict
from weakref import WeakValueDictionary
from xml.etree.ElementTree import ParseError

import httpx

MAX_BYTES = 24 * 1024 * 1024
MAX_ENTRIES = 256
CACHE = OrderedDict()
# Waiters own strong references only while a load is in flight.
LOCKS = WeakValueDictionary()


def prune(now):
    for key, (_, expires, _) in list(CACHE.items()):
        if expires <= now:
            CACHE.pop(key)
    total = sum(len(entry[2]) for entry in CACHE.values())
    while len(CACHE) > MAX_ENTRIES or total > MAX_BYTES:
        total -= len(CACHE.popitem(last=False)[1][2])


async def cached(key, ttl, load):
    async with LOCKS.setdefault(key, asyncio.Lock()):
        now = time.monotonic()
        prune(now)
        last = CACHE.get(key)
        if last and now < last[0]:
            CACHE.move_to_end(key)
            return json.loads(last[2])
        try:
            result = dict(await load(), fetched=int(time.time()), stale=False)
            expires = time.monotonic() + ttl + min(ttl, 900)
        except (httpx.HTTPError, ValueError, IndexError, KeyError, TypeError, ParseError, OverflowError):
            now = time.monotonic()
            ttl = min(ttl, 45)
            # Repeated failures cannot renew a stale snapshot indefinitely.
            if last and last[1] > now:
                result = dict(json.loads(last[2]), stale=True)
                expires = last[1]
            else:
                result, expires = {"stale": True}, now + ttl
        raw = json.dumps(result, ensure_ascii=False, separators=(",", ":")).encode()
        if len(raw) <= MAX_BYTES // 4:
            CACHE[key] = (time.monotonic() + ttl, expires, raw)
            CACHE.move_to_end(key)
            prune(time.monotonic())
        return result
