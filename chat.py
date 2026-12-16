"""Online terminal conversations. Only market symbols and filing identifiers go upstream."""
import asyncio
import logging
from chart_context import chart_facts, price_text, requested_period
from conversation_store import router as history_router, save, turns
from inference import OUT, infer, ref, result
from fastapi.responses import StreamingResponse
from catalog import LABELS, GROUPS
import json
import re
import time
from decimal import Decimal

import httpx
import articles
import numpy as np
from fastapi import APIRouter, HTTPException, Request
from pydantic import BaseModel, Field
from rank_bm25 import BM25Plus
from starlette.concurrency import run_in_threadpool

from feeds import WATCH, RANGES, chart, coverage, news, stamp
from sec_feeds import financials, filings, report_text, statements
from sources import TLS, valid
from finance import COMPANIES
from research_core import HOST, MODEL, Query, fact_answer, METRICS, tokens, INJECTION
from gateway import CLOUD
from revenue import ALIASES, LINES, SCOPE

router = APIRouter(prefix="/api")
router.include_router(history_router)
COMPUTE = asyncio.Semaphore(1)


class Ask(BaseModel):
    question: str = Field(min_length=1,max_length=900)
    symbol: str = "MSFT"
    period: str = Field("1d",pattern="^("+"|".join(RANGES)+")$")
    chat: int | None = None
    edit: int | None = Field(None,ge=0)
    story: str | None = Field(None,pattern=r"^[a-f0-9]{64}$")


@router.get("/status")
async def status():
    try:
        async with httpx.AsyncClient(timeout=6,trust_env=False,verify=TLS) as client:
            tags = (await client.get(HOST+"/api/tags")).raise_for_status().json()["models"]
            online = any(m["name"]==MODEL and not m.get("remote_host") for m in tags)
    except (httpx.HTTPError,KeyError,ValueError):
        online = False
    return {"model":MODEL,"online":online}


def symbols(text):
    found = []
    for ticker,name in (WATCH|LABELS).items():
        names = [name,ticker]
        if ticker=="GOOGL":
            names.extend(["Google","YouTube","GOOG"])
        if ticker=="^NSEI":
            names.append("Nifty")
        if ticker in {"GC=F","SI=F","HG=F","BTC-USD","ETH-USD"}:
            names.append({"GC=F":"gold","SI=F":"silver","HG=F":"copper","BTC-USD":"BTC","ETH-USD":"ETH"}[ticker])
        if any(re.search(r"(?<!\w)"+re.escape(n)+r"(?!\w)",text,re.I) for n in names):
            found.append(ticker)
    for s in re.findall(r"\$([A-Za-z][A-Za-z0-9.-]{0,14})\b",text):
        if valid(s.upper()) and s.upper() not in found:
            found.append(s.upper())
    for group in GROUPS.values():
        for s in group:
            if s not in found and re.search(r"(?<!\w)"+re.escape(s)+r"(?!\w)",text):
                found.append(s)
    return found[:5]


def category(text):
    for name in LINES:
        if re.search(r"\b(?:"+ALIASES.get(name,re.escape(name.lower()))+r")\b",text.lower()):
            return name


def table_value(parsed,label,year):
    for table in parsed["tables"]:
        years = re.findall(r"\b20\d\d\b"," ".join(table[:3]))
        if str(year) not in years:
            continue
        for line in table:
            if not line.lower().startswith(label.lower()):
                continue
            amounts = re.findall(r"\b\d{1,3}(?:,\d{3})+\b|\b\d+\b",line[len(label):])
            if len(amounts)==len(years):
                return int(amounts[years.index(str(year))].replace(",","")),line
    return None


def passages(question,paragraphs):
    corpus = [p[:2200] for p in paragraphs if len(p)>40 and not INJECTION.search(p)]
    if not corpus:
        return []
    query = tokens(question)
    scores = BM25Plus(list(map(tokens,corpus)),delta=0).get_scores(query)
    ids = [i for i in np.argsort(-scores)[:24] if scores[i]>0]
    if not ids:
        return []
    if CLOUD.get() is None:
        from retrieval import encoder, available, EMBED, RERANK
        if available(EMBED):
            vectors = []
            for start in range(0,len(ids),6):
                vectors.extend(encoder(EMBED)([corpus[i] for i in ids[start:start+6]]))
            qvec = encoder(EMBED)(["Represent this sentence for searching relevant passages: "+question])[0]
            similarity = np.asarray(vectors) @ qvec / np.linalg.norm(vectors,axis=1).clip(min=1e-8)
            ranks = np.argsort(np.argsort(-similarity))
            fusion = 1/(61+np.arange(len(ids)))+1/(61+ranks)
            ids = [ids[j] for j in np.argsort(-fusion)[:8]]
        if available(RERANK):
            scores = encoder(RERANK)([(question,corpus[i]) for i in ids[:8]])
            ids = [ids[j] for j in np.argsort(-scores) if scores[j]>-6]
    return [corpus[i] for i in ids[:3]]


async def filing_evidence(symbol,text,year,label=None):
    reports = await filings(symbol)
    forms = ["10-Q"] if re.search(r"10-?q|quarter",text,re.I) else ["10-K","20-F"]
    if re.search(r"\b[86]-?k\b",text,re.I):
        forms = ["8-K","6-K"]
    candidates = [f for f in reports.get("items",[]) if f["form"] in forms and f["end"]]
    if year:
        candidates = [f for f in candidates if f["end"].startswith(str(year))]
    if not candidates:
        return [],None
    item = candidates[0]
    data = await report_text(item)
    label_text = f"{symbol} {item['form']} · {item['end']}"
    if data["stale"] or reports["stale"]:
        label_text += " · cached"
    if label:
        year = year or int(item["end"][:4])
        value = table_value(data,label,year) if "tables" in data else None
        if value:
            millions,line = value
            amount = Decimal(millions)/1000
            text = f"Alphabet reported USD {amount:.3f} billion in {label} revenue for FY{year}."
            if label=="Google Search & other":
                text += " "+SCOPE
            return [],result(text,[ref(label_text,item["url"],f"FY{year} · USD millions · {line}")])
    async with COMPUTE:
        matches = await run_in_threadpool(passages,text,data.get("paragraphs",[]))
    return [ref(label_text,item["url"],p) for p in matches],None


async def market_evidence(symbol,period):
    r = await chart(symbol,period)
    if r.get("price") is None or not r.get("points"):
        return None
    prices = [p for _,p in r["points"]]
    change = "unavailable" if r["change"] is None else f"{r['change']:+.2f}%"
    origin = "previous close" if period=="1d" else "first plotted close"
    quote = (f"{r['name']} ({symbol}) · {price_text(r['price'])} {r['currency']} at {stamp(r['timestamp'])}. "
             f"{change} vs {origin}. {r['session']}.")
    if r["stale"]:
        quote = "Cached quote. "+quote
    samples = [prices[i] for i in sorted({round(i*(len(prices)-1)/8) for i in range(9)})]
    trend = " → ".join(map(price_text,samples))
    facts = chart_facts(r,"5d" if r.get("daily") else period)
    record = ref("Yahoo Finance · "+symbol,r["url"],quote+" Quotes may be delayed. "+facts+" Chart samples: "+trend)
    record["quote"] = quote
    record["facts"] = facts
    record["chart"] = dict(r,period=period)
    return record


async def headlines(text,symbol=None):
    data = await news()
    terms = set(tokens(text))
    rows = data.get("items",[])
    if symbol:
        name = WATCH.get(symbol) or LABELS.get(symbol) or ""
        words = {symbol.lower(),name.lower(),symbol.split(".")[0].lower()}
        if symbol.endswith("=F") and name:
            words.add(name.split()[0].lower())
        if symbol=="GOOGL":
            words.add("google")
        if symbol in {"GC=F","SI=F","^TNX","^IRX","^FVX","^TYX"} or symbol.endswith("=X"):
            words.update(["inflation","interest rates","central bank","fed","dollar","treasury yields"])
        if symbol in {"CL=F","BZ=F"}:
            words.update(["oil","crude","opec"])
        match = re.compile(r"(?<!\w)(?:"+"|".join(re.escape(w) for w in words if w)+r")(?!\w)",re.I)
        rows = [row for row in rows if match.search(row["title"])]
    rows = sorted(rows,key=lambda row:-len(terms.intersection(tokens(row["title"]))))
    return [ref(row["publisher"],row["url"],row["title"]+" · "+stamp(row["time"])+
                (" · Publisher preview: "+row["summary"][:420] if row.get("summary") else "")) for row in rows[:8]]


async def risk_evidence(symbol,text):
    """Keep recent reporting and financial context available when the filing body is missing."""
    async def limited(call,default):
        try:
            async with asyncio.timeout(16):
                return await call
        except (TimeoutError,httpx.HTTPError):
            return default

    (passages,_),facts,stories = await asyncio.gather(
        limited(filing_evidence(symbol,text+" risk factors adverse impact",None),([],None)),
        limited(statements(symbol),{}),limited(headlines(text,symbol),[]))
    records = list(passages)
    for row in facts.get("rows",[])[-2:]:
        metrics = [f"{label} USD {row[key]:,}" for key,label in (
            ("revenue","revenue"),("operating","operating income"),("capex","capital expenditure"),
            ("fcf","free cash flow")) if row.get(key) is not None]
        if metrics:
            name = f"{symbol} · SEC Company Facts · FY{row['year']}"
            records.append(ref(name+(" · cached" if facts.get("stale") else ""),row["source"],
                               f"Year ended {row['end']} · "+", ".join(metrics)))
    records.extend(stories[:3])
    return records


async def discuss(q,context):
    item = await articles.resolve(q.story)
    if not item:
        return result("This story is no longer in the feed. Select it again from News Wire.",route="Story unavailable")
    queue = OUT.get()
    if queue:
        await queue.put(("stage","Reading "+item["publisher"]))
    lines = await articles.read_story(item)
    story = {k:item[k] for k in ("id","title","publisher","url","time")}
    source = item["publisher"]+" · "+stamp(item["time"])
    summary = item.get("summary","")
    if not lines and (len(summary)<85 or summary.casefold().strip(". ")==item["title"].casefold().strip(". ")):
        return dict(result("I could only access the headline. It doesn’t give enough evidence to explain the writer’s argument or framing.",
                           [ref(source,item["url"],item["title"])],"Headline only"),story=story)
    kind = "body" if lines else "summary"
    records = [dict(ref(source+(" · Passage "+str(i) if lines else " · RSS preview"),
                        item["url"],paragraph),article=kind)
               for i,paragraph in articles.passages(lines or [summary],q.question)]
    related = [m for m in context if m.get("story",{}).get("id")==q.story]
    if queue:
        await queue.put(("stage","Analyzing article passages" if lines else "Reading publisher preview"))
    answer = await infer(q.question+"\nSelected headline: "+item["title"],related,records)
    if answer.get("evidenceOnly"):
        answer["route"]+=" · "+item["publisher"]
    elif not lines:
        if not OUT.get():
            answer["answer"]="I could only access the publisher’s RSS preview.\n\n"+answer["answer"]
        answer["route"]="Preview only · "+item["publisher"]
    else:
        answer["route"]="Article analysis · "+item["publisher"]
    answer["story"]=story
    return answer


async def respond(q,context):
    text = q.question.strip()
    if q.story and not (re.search(r"\b(?:price chart|chart of|interpret .*chart|stock price)\b",text,re.I)
                        and not re.search(r"\b(article|story|reporting|writer|author)\b",text,re.I)):
        return await discuss(q,context),q.symbol
    previous = context[-1] if context else {}
    chosen = symbols(text)
    if q.symbol not in chosen and re.search(r"(?<!\w)"+re.escape(q.symbol)+r"(?!\w)",text):
        chosen.insert(0,q.symbol)
    requested = requested_period(text)
    follow = bool(context and (requested and not chosen or re.search(
        r"^(and|what about|how about|why|compare that|what if|then)\b|"
        r"\b(it|that|those|they|their|its|previous|this|more detail|elaborate)\b",text,re.I)))
    symbol = next(iter(chosen),previous.get("symbol",q.symbol) if follow else q.symbol)
    if follow and re.fullmatch(r"(?:and|what about|how about)\s+(?:in\s+)?(?:fy\s*)?20\d\d[ ?.]*",text,re.I):
        year = re.search(r"20\d\d",text)[0]
        original = next((m["question"] for m in reversed(context) if not re.match(r"^(?:and|what about|how about)\s+(?:in\s+)?(?:fy\s*)?20\d\d",m["question"],re.I)),previous["question"])
        text = re.sub(r"20\d\d",year,original) if re.search(r"20\d\d",original) else original+" FY"+year
    previous_period = previous.get("period") or requested_period(previous.get("question",""))
    period = requested or (previous_period if follow else None) or q.period
    query = (previous.get("question","")+" "+text) if follow else text
    if follow and chosen and re.fullmatch(r"(?:and|what about|how about)\s+[\w. $-]+[?]?",text,re.I):
        before = previous.get("question","")
        old = previous.get("symbol")
        if old in WATCH and len(chosen)==1:
            replaced = re.sub(r"\b(?:"+re.escape(old)+"|"+re.escape(WATCH[old])+r")\b",chosen[0],before,flags=re.I)
            if replaced!=before:
                text = replaced
    price = bool(re.search(r"\b(quote|prices?|trading|traded|charts?|stocks?|shares?|indices|index|watchlist|gainers|losers|ticker|trending|performance|perform(?:ed)?|returns?|drawdown|rallied|fell|rose|volatility|uptrend|downtrend|trend|global markets)\b",query,re.I))
    events = bool(re.search(r"\b(news|headline[s]?|geopolitic\w*|war|politic\w*|inflation|rates|econom\w*|events|happening|tariffs?|conflict|oil|fed)\b",query,re.I))
    annual = bool(re.search(r"\b(10-?[kq]|[86]-?k|20-f|fy\d*|filings?|sales|revenues?|margin[s]?|earnings|profit|income|annual|capital|expenses?|costs?|risk[s]?|quarter\w*|guidance|investments?|ai|growth|cash|debt|business)\b",query,re.I))
    if requested and (not annual or re.search(r"\b(stock|price|chart|performance|returns?)\b",text,re.I)) and (chosen or not events):
        price = True
    if chosen and not (events or annual):
        price = True
    if follow and previous.get("period") and not (events or annual):
        price = True
    if not chosen and not requested and re.match(r"^(?:what (?:is|are)|define|explain) (?:a |an |the )?(?:stock|bond|market|price|index|interest rate|inflation|revenue|profit|earnings|volatility|drawdown|cash flow)\b",text,re.I) and not re.search(r"\b(of|for|today|latest|current|now|chart)\b",text,re.I):
        price = annual = events = False
    label = category(text)
    years = re.findall(r"\b(?:fy\s*)?(20\d\d)\b",text,re.I)
    year = int(years[-1]) if years else None
    evidence = []
    if re.search(r"\banalyst\s+(sentiment|ratings?|reports?|actions?)\b",text,re.I):
        reports = (await coverage(symbol))["reports"].get("items",[])
        evidence = [dict(ref(r["publisher"],r["url"],r["date"]+" · "+r["title"]),analyst=True) for r in reports[:8]]
        if not evidence:
            return result("No public analyst coverage was available for "+symbol+".",route="No coverage"),symbol
        return await infer(text,context,evidence),symbol
    drivers = bool(re.search(r"\b(driving|drivers?|catalysts?)\b",text,re.I))
    macro_risk = re.search(r"\brisks?\b",text,re.I) and (symbol.startswith("^") or "=" in symbol or symbol.endswith("-USD"))
    # Respect explicit requests for a particular filing or historical period.
    if (not macro_risk and len(chosen)<=1 and not year and not price and
            re.search(r"\brisks?\b",text,re.I) and not re.search(
                r"\b(10-?[kq]|[86]-?k|20-f|filings?|annual report|quarter\w*|sec)\b",text,re.I)):
        records = await risk_evidence(symbol,text)
        if records:
            return await infer(text,context,records),symbol
        return result(f"No recent disclosures or relevant reporting were available for {symbol}.",
                      route="No coverage"),symbol
    if drivers or macro_risk:
        price = events = True
        if macro_risk:
            annual = False
    if annual and not label and any(k in text.lower() for k in METRICS) and (not chosen or set(chosen)<=set(COMPANIES)):
        scope = "" if chosen or re.search("compare|all companies",text,re.I) else symbol
        if not scope or scope in COMPANIES:
            current = await financials()
            data = {t:v for t,v in current.items() if v.get("rows")}
            if set(chosen)<=data.keys() and (scope in data or len(data)==len(COMPANIES)):
                normalized = re.sub(r"\bgoogle\b","Alphabet",text,flags=re.I)
                facts = fact_answer(Query(question=normalized[:700],ticker=scope),data)
                if facts and facts[0]:
                    claims,records = facts
                    refs = [ref(r["ticker"]+" · "+r["name"]+(" · cached" if data[r["ticker"]]["stale"] else ""),
                                r["url"],r["text"]) for r in records]
                    return result("\n".join(c["answer"] for c in claims),refs),symbol
    if price:
        targets = chosen or [symbol]
        if re.search(r"watchlist|global markets|indices|gainers|losers",text,re.I):
            targets = list(WATCH)[:7] if re.search(r"global markets|indices",text,re.I) else list(WATCH)[7:]
        if period not in RANGES:
            return result("That chart interval is unavailable. Choose 1D, 5D, 1M, 3M, 6M, a whole number of years up to 100, or MAX.",route="Chart range"),symbol
        prices = await asyncio.gather(*(market_evidence(t,period) for t in targets))
        evidence.extend(p for p in prices if p)
        # Only a literal quote request can skip reasoning. An incidental "stock"
        # or "price" in a question must never short-circuit the model.
        lookup = re.sub(r"(?<!\w)(?:"+"|".join(re.escape(n) for t in targets for n in (t,WATCH.get(t,t),LABELS.get(t,t)))+r")(?!\w)","",text,flags=re.I)
        if not events and not annual and not requested and re.fullmatch(
                r"(?:\s|[?.,$]|(?:what|is|the|stock|share|current|latest|live|now|right|quote|price|for|of|show|me|please)\b)+",lookup,re.I) and re.search(r"\b(quote|price)\b",text,re.I):
            return result("\n".join(p["quote"] for p in evidence) or "No quote available for that ticker.",evidence,"Market data"),symbol
    if events:
        evidence.extend(await headlines(text,symbol if drivers or macro_risk or chosen else None))
    if annual and not (price and re.search(r"\b(chart|price|stock)\b",text,re.I) and not re.search(r"\b(earnings|revenue|filings?|10-?k)\b",text,re.I)):
        direct = label and len(years)<=1 and re.search(r"revenues?|sales",text,re.I) and not re.search(r"growth|why|compare|change|quarter|margin",text,re.I)
        for t in (chosen or [symbol])[:3]:
            refs,answer = await filing_evidence(t,query if follow and not years else text,year,label if direct and t=="GOOGL" else None)
            if answer:
                return answer,t
            evidence.extend(refs)
    if not evidence and (annual or price or events or chosen):
        return result("No matching online records were available for this request. Try another ticker or period.",route="No coverage"),symbol
    return await infer(text,context,evidence[:12]),symbol


def prepare(request,q):
    if not q.question.strip() or not valid(q.symbol):
        raise HTTPException(422,"Enter a question and valid ticker.")
    folder = request.app.state.folder
    context = turns(folder,q.chat, -1 if q.edit is not None else 4) if q.chat else []
    if q.story and q.story not in articles.STORIES:
        for turn in reversed(context):
            story = turn.get("story")
            if story and story["id"]==q.story:
                articles.remember(story)
                break
    if q.chat is not None and not context:
        raise HTTPException(404,"Conversation not found.")
    if q.edit is not None:
        if q.edit>=len(context):
            raise HTTPException(422,"Unknown turn")
        context = context[:q.edit]
    return folder,context[-4:]


@router.post("/chat")
async def ask(request:Request,q:Ask):
    folder,context = prepare(request,q)
    answer,symbol = await respond(q,context)
    return save(folder,q,answer,symbol)


@router.post("/chat/stream")
async def stream(request:Request,q:Ask):
    folder,context = prepare(request,q)
    return stream_response(q,context,folder=folder)


def stream_response(q,context,*,folder=None,gateway=None):
    async def events():
        queue = asyncio.Queue(maxsize=48)
        async def run():
            token = OUT.set(queue)
            provider = CLOUD.set(gateway)
            try:
                if gateway:
                    async with asyncio.timeout(52):
                        answer,symbol = await respond(q,context)
                else:
                    answer,symbol = await respond(q,context)
                await queue.put(("result",answer,symbol))
            except Exception:
                logging.exception("Assistant request failed")
                await queue.put(("error",))
            finally:
                CLOUD.reset(provider)
                OUT.reset(token)

        def event(**values):
            return "data: "+json.dumps(values)+"\n\n"

        task = asyncio.create_task(run())
        try:
            yield event(stage="Checking records")
            sent = ""
            while True:
                item = await queue.get()
                if item[0]=="delta":
                    sent += item[1]
                    yield event(delta=item[1])
                elif item[0]=="retry":
                    sent = ""
                    yield event(reset=True,stage=item[1])
                elif item[0]=="stage":
                    yield event(stage=item[1])
                elif item[0]=="error":
                    yield event(error="Could not finish this request.")
                    break
                else:
                    _,answer,symbol = item
                    primary = next((r["chart"] for r in answer["refs"] if r.get("chart")),None)
                    if primary:
                        answer["period"] = primary["period"]
                    final = answer["answer"]
                    if answer.get("evidenceOnly"):
                        yield event(stage="Source data only" if answer["refs"] else "AI offline")
                    if not final.startswith(sent):
                        sent = ""
                        yield event(reset=True)
                    # Direct lookups and verified replacements have no live model
                    # tokens. Yield between words so the transport can flush them.
                    pieces = re.findall(r"\S+\s*|\s+",final[len(sent):])
                    delay = min(.021, 1.5/max(1,len(pieces)))
                    for piece in pieces:
                        yield event(delta=piece)
                        await asyncio.sleep(delay)
                    if gateway:
                        turn = dict(question=q.question,symbol=symbol,created=int(time.time()),**answer)
                    else:
                        turn = save(folder,q,answer,symbol)
                    yield event(turn=turn)
                    break
        finally:
            task.cancel()
            await asyncio.gather(task,return_exceptions=True)
    return StreamingResponse(events(),media_type="text/event-stream",headers={
        "Cache-Control":"private, no-store, no-transform", "X-Accel-Buffering":"no"})
