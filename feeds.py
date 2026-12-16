"""Public read-only feeds. No user-provided URLs or chat text leave the process."""
import asyncio
import html
import hashlib
import os
import re
import time
import ssl
import certifi
from datetime import datetime, timezone
from email.utils import parsedate_to_datetime
from urllib.parse import quote, urlparse
from xml.etree import ElementTree

import httpx
from bs4 import BeautifulSoup
from fastapi import APIRouter, HTTPException
from starlette.concurrency import run_in_threadpool

from fastapi.responses import StreamingResponse
from catalog import GROUPS, LABELS, TOPICS
from ticks import events, merge
from finance import COMPANIES
from statements import build_statements

router = APIRouter(prefix="/api")
UA = "ATLAS Research/1.0 (local financial dashboard)"
CHANNELS = {k:v for sources in TOPICS.values() for k,v in sources.items()}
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
CACHE = {}
LOCKS = {}
SEC = asyncio.Lock()
SLOTS = asyncio.Semaphore(6)
TLS = ssl.create_default_context(cafile=certifi.where())


async def cached(key,ttl,load):
    async with LOCKS.setdefault(key,asyncio.Lock()):
        last = CACHE.get(key)
        now = time.time()
        if last and now<last[0]:
            return last[1]
        try:
            result = dict(await load(),fetched=int(time.time()),stale=False)
        except (httpx.HTTPError,ValueError,IndexError,KeyError,TypeError,ElementTree.ParseError,OverflowError):
            result = dict(last[1] if last else {},stale=True)
            ttl = min(ttl,45)
        if len(CACHE)>512:
            CACHE.pop(next(iter(CACHE)))
        CACHE[key] = (time.time()+ttl,result)
        return result


async def get(url,sec=False):
    headers = {"User-Agent":os.getenv("SEC_USER_AGENT") or UA} if sec else {"User-Agent":UA}
    async with httpx.AsyncClient(headers=headers,verify=TLS,follow_redirects=True,timeout=18 if sec else 8) as client:
        if sec:
            async with SEC:
                await asyncio.sleep(.55)
                return (await client.get(url)).raise_for_status()
        async with SLOTS:
            return (await client.get(url)).raise_for_status()


def valid(symbol):
    return bool(re.fullmatch(r"\^?[A-Z0-9][A-Z0-9.=~-]{0,18}",symbol))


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
            if not title or urlparse(link).scheme not in ("https","http"):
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


async def statements(t):
    async def load():
        cik = await cik_for(t)
        if not cik:
            raise ValueError()
        r = await get(f"https://data.sec.gov/api/xbrl/companyfacts/CIK{cik:010d}.json",True)
        records = await run_in_threadpool(build_statements,r.json(),cik)
        if not records["rows"]:
            raise ValueError()
        if t in COMPANIES:
            records["name"]=COMPANIES[t]["name"]
        return records
    return await cached(("facts",t),3600,load)


@router.get("/statements")
async def financials(symbol:str=""):
    tickers=list(COMPANIES)
    if symbol and valid(symbol) and symbol not in tickers:
        tickers.append(symbol)
    return dict(zip(tickers,await asyncio.gather(*(statements(t) for t in tickers))))


async def cik_for(symbol):
    if symbol in COMPANIES:
        return COMPANIES[symbol]["cik"]
    async def load():
        data = (await get("https://www.sec.gov/files/company_tickers.json",True)).json()
        return {"map":{v["ticker"]:v["cik_str"] for v in data.values()}}
    return (await cached("ciks",86400,load)).get("map",{}).get(symbol)


async def filings(symbol):
    if not valid(symbol):
        raise HTTPException(422,"Unknown ticker")
    async def load():
        cik = await cik_for(symbol)
        if not cik:
            raise ValueError()
        data = (await get(f"https://data.sec.gov/submissions/CIK{cik:010d}.json",True)).json()
        recent = data["filings"]["recent"]
        items = []
        for i,form in enumerate(recent["form"]):
            if form not in {"10-K","10-Q","20-F","8-K","6-K"}:
                continue
            acc = recent["accessionNumber"][i].replace("-","")
            doc = recent["primaryDocument"][i]
            if not acc.isdigit() or not re.fullmatch(r"[\w.-]+\.html?",doc):
                continue
            description=recent["primaryDocDescription"][i] or ""
            codes=recent["items"][i] or ""
            default={"10-K":"Annual report","10-Q":"Quarterly report","8-K":"Current report",
                     "6-K":"Foreign issuer update","20-F":"Annual report"}[form]
            title=description if description and description.upper()!=form else default
            items.append(dict(form=form,title=title,codes=codes,date=recent["filingDate"][i],end=recent["reportDate"][i],
                              url=f"https://www.sec.gov/Archives/edgar/data/{cik}/{acc}/{doc}"))
        return dict(items=items,name=data["name"])
    return await cached(("filings",symbol),900,load)


@router.get("/filings")
async def reports(symbol:str):
    return await filings(symbol.upper())


def parse_filing(raw):
    soup = BeautifulSoup(raw,"html.parser")
    for tag in soup.find_all(["script","style","head","ix:header","ix:hidden","noscript"]):
        tag.decompose()
    tables = []
    for table in soup.find_all("table"):
        rows = [" ".join(" ".join(tr.stripped_strings).split()) for tr in table.find_all("tr")]
        if rows:
            tables.append(rows)
        table.decompose()
    text = " ".join(" ".join(soup.stripped_strings).split())
    words = text.split()
    paragraphs = [" ".join(words[i:i+155]) for i in range(0,len(words),135)]
    for table in tables:
        if len(table)>2:
            header = " | ".join(table[:3])[:300]
            paragraphs.extend(header+" | "+" | ".join(table[i:i+10]) for i in range(3,len(table),10))
    return dict(tables=tables,paragraphs=paragraphs)


async def report_text(item):
    async def load():
        r = await get(item["url"],True)
        if len(r.content)>25_000_000:
            raise ValueError()
        parsed = await run_in_threadpool(parse_filing,r.content)
        if not parsed["paragraphs"]:
            raise ValueError()
        return parsed
    return await cached(("text",item["url"]),86400,load)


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
    item=await resolve(key)
    if not item:
        raise HTTPException(404,"Story unavailable")
    return dict(item=item,paragraphs=await read_story(item))


@router.get("/brief")
async def brief(symbol:str,filing:str):
    items=(await filings(symbol)).get("items",[])
    selected=next((x for x in items if x["url"]==filing),None)
    if not selected:
        raise HTTPException(404,"Filing unavailable")
    body=await report_text(selected)
    text=" ".join(body.get("paragraphs",[]))
    lines=re.split(r"(?<=[.!?])\s+",text)
    matches=[line for line in lines if 65<len(line)<490 and re.search(
        r"\b(?:increased|decreased|declined|announced|entered into|appointed|terminated|approved|repurchased|declared|reported)\b",line,re.I)]
    return {"highlights":list(dict.fromkeys(matches))[:6]}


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
