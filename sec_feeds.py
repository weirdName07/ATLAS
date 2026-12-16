"""SEC company statements, filings and extracted highlights."""
import asyncio
import re

from bs4 import BeautifulSoup
from fastapi import APIRouter, HTTPException
from starlette.concurrency import run_in_threadpool

from feed_cache import cached
from finance import COMPANIES
from global_statements import global_statements
from sources import get, valid
from statements import build_statements

router = APIRouter()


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
    if symbol:
        symbol = symbol.upper()
        if not valid(symbol) or symbol.startswith("^") or "=" in symbol:
            raise HTTPException(422,"Enter a company ticker.")
        # Exchange-qualified symbols refer to a particular listing, not a US namesake.
        records = {} if "." in symbol else await statements(symbol)
        if not records.get("rows") and not records.get("quarters"):
            records = await global_statements(symbol)
        return {symbol:records}
    # The offline research comparison still uses its curated US reference set.
    tickers=list(COMPANIES)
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
