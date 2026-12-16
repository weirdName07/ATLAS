"""Market and news feeds. The client can select a symbol, never an upstream URL."""
import asyncio
import hashlib
import html
import re
import time
from datetime import datetime, timezone
from email.utils import parsedate_to_datetime
from urllib.parse import quote, urlparse
from xml.etree import ElementTree

import httpx
from fastapi import APIRouter, HTTPException
from fastapi.responses import StreamingResponse

from catalog import GROUPS, LABELS, TOPICS
from feed_cache import cached
from sec_feeds import router as sec_router
from sources import CHANNELS, get, valid
from ticks import events, merge

router = APIRouter(prefix="/api")
router.include_router(sec_router)
TOPIC = {name:topic for topic,sources in TOPICS.items() for name in sources}
WATCH = {
    "^GSPC":"S&P 500","^IXIC":"Nasdaq","^NSEI":"Nifty 50","^FTSE":"FTSE 100",
    "^N225":"Nikkei 225","^HSI":"Hang Seng","^GDAXI":"DAX",
    "MSFT":"Microsoft","GOOGL":"Alphabet","AAPL":"Apple","NVDA":"Nvidia",
    "AMZN":"Amazon","TSLA":"Tesla","META":"Meta","RELIANCE.NS":"Reliance",
    "TCS.NS":"Tata Consultancy","INFY.NS":"Infosys","HDFCBANK.NS":"HDFC Bank",
    "7203.T":"Toyota","0700.HK":"Tencent","SAP.DE":"SAP","SHEL.L":"Shell",
    "BHP.AX":"BHP","RY.TO":"Royal Bank of Canada",
}
RANGES = {"1d":"5m","5d":"30m","1mo":"1d","3mo":"1d","6mo":"1d","1y":"1d","5y":"1wk","max":"1mo"}
RANGES.update({f"{years}y":"1mo" for years in range(2,101) if years!=5})


async def chart(symbol,period="1d"):
    if not valid(symbol) or period not in RANGES:
        raise HTTPException(422,"Use a valid exchange ticker and chart range.")
    # Arbitrary year counts aren't supported by every exchange. Slice the same
    # cached MAX history for chat, the chart and comparisons, without mutating it.
    if period.endswith("y") and RANGES[period]=="1mo":
        full = await chart(symbol,"max")
        if not full.get("points"):
            return full
        last = datetime.fromtimestamp(full["points"][-1][0],timezone.utc).date()
        year = last.year-int(period[:-1])
        try:
            start = last.replace(year=year)
        except ValueError:  # leap day
            start = last.replace(year=year,day=28)
        cutoff = datetime(start.year,start.month,start.day,tzinfo=timezone.utc).timestamp()
        points = [p for p in full["points"] if p[0]>=cutoff]
        base = points[0][1]
        return dict(full,points=points,candles=[c for c in full["candles"] if c[0]>=cutoff],
                    annotations=[e for e in full["annotations"] if e["time"]>=cutoff],
                    change=round((full["price"]/base-1)*100,2) if base else None)
    async def load():
        path = f"/v8/finance/chart/{quote(symbol)}?range={period}&interval={RANGES[period]}&events=div%2Csplits"
        try:
            response = await get("https://query1.finance.yahoo.com"+path)
        except httpx.HTTPError:
            response = await get("https://query2.finance.yahoo.com"+path)
        item = response.json()["chart"]["result"][0]
        daily = period in {"1d","5d"} and not item.get("timestamp")
        if daily:
            path = f"/v8/finance/chart/{quote(symbol)}?range=5d&interval=1d"
            item = (await get("https://query1.finance.yahoo.com"+path)).json()["chart"]["result"][0]
        m = item["meta"]
        quote_data = item["indicators"]["quote"][0]
        closes = quote_data["close"]
        def field(k,i):
            series = quote_data.get(k) or []
            return series[i] if i<len(series) else None
        candles = [[t,field("open",i),field("high",i),field("low",i),c,field("volume",i)]
                   for i,(t,c) in enumerate(zip(item["timestamp"],closes)) if c is not None]
        annotations = []
        for kind,events_ in item.get("events",{}).items():
            for e in events_.values():
                if kind in ("dividends","splits"):
                    label = "Dividend "+str(e.get("amount")) if kind=="dividends" else "Split "+str(e.get("splitRatio"))
                    annotations.append(dict(time=e["date"],label=label))
        points = [[t,round(p,5)] for t,p in zip(item["timestamp"],closes) if p is not None]
        if not points:
            raise ValueError("No trading observations")
        price = m["regularMarketPrice"]
        if daily:
            points = [p for p in points if p[0]//86400!=m["regularMarketTime"]//86400]
            points.append([m["regularMarketTime"],price])
        base = m.get("previousClose") or m["chartPreviousClose"] if period=="1d" else points[0][1]
        if daily and period=="1d":
            base = points[-2][1] if len(points)>1 else None
        hours = m.get("currentTradingPeriod",{}).get("regular",{})
        now=time.time()
        pre=m.get("currentTradingPeriod",{}).get("pre",{})
        session="Closed"
        if hours.get("start",0)<=now<hours.get("end",0):
            session="Open"
        elif pre.get("start",0)<=now<pre.get("end",0):
            session="Pre-market"
        return dict(symbol=symbol,daily=daily,name=WATCH.get(symbol) or LABELS.get(symbol) or m.get("shortName") or symbol,
                    currency="%" if symbol in ("^IRX","^FVX","^TNX","^TYX") else m.get("currency",""),exchange=m.get("exchangeName"),price=price,
                    timestamp=m["regularMarketTime"],session=session,volume=m.get("regularMarketVolume"),kind=m.get("instrumentType"),
                    candles=candles,annotations=annotations,
                    change=round((price/base-1)*100,2) if base else None,points=points,
                    url="https://finance.yahoo.com/quote/"+quote(symbol)+"/")
    return merge(await cached(("price",symbol,period),55 if period=="1d" else 295,load),period)


@router.get("/markets")
async def markets(group:str="US Markets",watch:str=""):
    if group not in GROUPS:
        raise HTTPException(422,"Unknown market")
    selected = list(dict.fromkeys(watch.split(","))) if watch else GROUPS[group]
    if len(selected)>26 or not all(valid(s) for s in selected):
        raise HTTPException(422,"Invalid watchlist")
    symbols = list(dict.fromkeys(list(WATCH)[:7]+selected))
    rows = await asyncio.gather(*(chart(s) for s in symbols))
    return dict(groups=list(GROUPS),selected=selected,tape=list(WATCH)[:7],
                rows=[dict({"symbol":s,"name":WATCH.get(s,LABELS.get(s,s))},**{k:x for k,x in v.items() if k not in ("candles","annotations")}) for s,v in zip(symbols,rows)])


@router.get("/ticks")
async def ticks(symbols:str):
    names = set(symbols.split(","))
    if len(names)>36 or not all(valid(s) for s in names):
        raise HTTPException(422,"Invalid subscription")
    return StreamingResponse(events(names),media_type="text/event-stream",headers={"Cache-Control":"no-store"})


@router.get("/lookup")
async def lookup(q:str):
    term = q.strip()[:64]
    if len(term)<2:
        return []
    async def load():
        path = "/v1/finance/search?q="+quote(term,safe="")+"&quotesCount=18&newsCount=0"
        r = await get("https://query1.finance.yahoo.com"+path)
        return {"matches":[dict(symbol=m["symbol"],name=m.get("shortname") or m.get("longname") or m["symbol"],
                               exchange=m.get("exchange",""),kind=m.get("quoteType",""))
                           for m in r.json()["quotes"] if valid(m.get("symbol",""))]}
    return (await cached(("lookup",term.lower()),900,load)).get("matches",[])


@router.get("/chart")
async def get_chart(symbol:str,period:str="1d"):
    return await chart(symbol.upper(),period)


async def feed(name):
    async def load():
        raw = (await get(CHANNELS[name])).content
        if len(raw)>3000000 or b"<!ENTITY" in raw:
            raise ValueError()
        items = []
        for node in ElementTree.fromstring(raw).findall(".//item")[:40]:
            title = html.unescape(node.findtext("title") or "").strip()
            link = (node.findtext("link") or "").strip()
            if not title or len(link)>4096:
                continue
            parsed = urlparse(link)
            if not parsed.hostname or parsed.username or parsed.scheme not in ("https","http"):
                continue
            try:
                date = node.findtext("pubDate") or ""
                dt = datetime.fromisoformat(date) if date[:4].isdigit() else parsedate_to_datetime(date)
                ts = int(dt.timestamp())
            except (ValueError,TypeError,AttributeError):
                continue
            key = hashlib.sha256(link.encode()).hexdigest()
            description = html.unescape((node.findtext("description") or "")[:8000])
            summary = " ".join(re.sub(r"<[^>]*>", " ", description).split())[:1200]
            items.append(dict(id=key,title=title[:300],url=link,time=ts,publisher=name,
                              topic=TOPIC[name],summary=summary))
        if not items:
            raise ValueError()
        return dict(items=items)
    return await cached(("news",name),115,load)


@router.get("/news")
async def news():
    from articles import remember
    results = await asyncio.gather(*(feed(n) for n in CHANNELS))
    items = {i["url"]:i for r in results for i in r.get("items",[])}
    for item in items.values():
        remember(item)
    return dict(topics=["Markets","India","Regional","Global","Trivial","Sports","Technology"],items=sorted(items.values(),key=lambda i:-i["time"]),
                feeds={n:{"topic":TOPIC[n],"stale":r["stale"],"fetched":r.get("fetched")} for n,r in zip(CHANNELS,results)})


def stamp(ts):
    return datetime.fromtimestamp(ts,timezone.utc).strftime("%Y-%m-%d %H:%M UTC")

@router.get("/caps")
async def caps():
    async def load(screen):
        async def read():
            raw=await get("https://query1.finance.yahoo.com/v1/finance/screener/predefined/saved?scrIds="+screen+"&count=200")
            return dict(values={r["symbol"]:r["marketCap"] for r in raw.json()["finance"]["result"][0]["quotes"]
                                if r.get("marketCap") and r.get("currency")=="USD"})
        return await cached(("caps",screen),1800,read)
    return {k:v for r in await asyncio.gather(load("most_actives"),load("large_cap_gainers"),load("undervalued_large_caps"))
            for k,v in r.get("values",{}).items()}


@router.get("/story/{key}")
async def story(key:str):
    from articles import resolve,read_story
    if not re.fullmatch(r"[a-f0-9]{64}",key):
        raise HTTPException(404,"Story unavailable")
    item=await resolve(key)
    if not item:
        raise HTTPException(404,"Story unavailable")
    return dict(item=item,paragraphs=await read_story(item))


@router.get("/coverage")
async def coverage(symbol:str):
    if not valid(symbol):
        raise HTTPException(422,"Invalid symbol")
    async def load(kind):
        async def read():
            term=(WATCH.get(symbol) or symbol)+" "+("earnings call transcript" if kind=="calls" else "analyst rating price target")
            path="https://news.google.com/rss/search?hl=en-US&gl=US&ceid=US:en&q="+quote(term,safe="")
            raw=(await get(path)).content
            if len(raw)>3000000 or b"<!ENTITY" in raw:
                raise ValueError()
            items=[]
            for node in ElementTree.fromstring(raw).findall(".//item"):
                title=node.findtext("title","")
                link=node.findtext("link","")
                if not link.startswith("https://") or not re.search("earnings|transcript" if kind=="calls" else "rating|target|analyst|upgrade|downgrade",title,re.I):
                    continue
                items.append(dict(title=title,url=link,publisher=node.findtext("source",""),date=node.findtext("pubDate","")[5:16]))
            return {"items":items[:20]}
        return await cached(("coverage",symbol,kind),3600,read)
    return dict(zip(["calls","reports"],await asyncio.gather(load("calls"),load("reports"))))
