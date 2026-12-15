"""Shared evidence and financial lookups without local indexing dependencies."""
import re
from datetime import date
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field

from revenue import category_answer

HOST = "http://127.0.0.1:11434"
MODEL = "qwen3.5:9b"
METRICS = {"revenue growth":"growth", "revenue":"revenue","operating income":"operating",
           "operating margin":"margin","net income":"net"}

INJECTION = re.compile(r"(ignore|disregard|override).{0,60}(instructions?|prompts?|rules?)|system prompt|<\|im_start\|>", re.I)
STOP = set("a an and are as at be by did do does for from has have how in is it of on or s that the their this to was were what when which why with".split())


def tokens(text):
    return [w for w in re.findall(r"\w+", text.lower()) if w not in STOP]


class Query(BaseModel):
    model_config = ConfigDict(extra="forbid",str_strip_whitespace=True)
    question: str = Field(min_length=2,max_length=700)
    ticker: Literal["","MSFT","AAPL","GOOGL"] = ""
    documents: list[str] = Field(default_factory=list,max_length=100)
    as_of: date | None = None
    mode: Literal["answer","search"] = "answer"


def fact_answer(q, data):
    """Only resolve exact annual metric lookups. Never infer a period from unsupported text."""
    if q.documents or q.mode=="search":
        return
    text = re.sub(r"\brevenues\b","revenue",q.question.lower().replace("’","'"))
    category = category_answer(q,text)
    if category is not None:
        return category
    match = re.search(r"\b("+"|".join(METRICS)+r")\b",text)
    if not match:
        return
    label = match[0]
    key = METRICS[label]
    text = text[:match.start()]+" "+text[match.end():]
    companies = []
    for ticker,company in data.items():
        text,n = re.subn(r"\b(?:"+ticker.lower()+"|"+company["name"].lower()+r")\b('s)?"," ",text)
        if n:
            companies.append(ticker)
    years = re.findall(r"\b(?:fy\s*)?(20\d\d)\b",text)
    text = re.sub(r"\b(?:fy\s*)?20\d\d\b"," ",text)
    if len(years)>1 or set(re.findall(r"\w+",text))-set("what was were is the for and vs versus compare show me tell give in of calculate reported annual fiscal year latest all companies".split()):
        return
    if q.ticker and companies and set(companies)!={q.ticker}:
        return [],[]
    companies = companies or ([q.ticker] if q.ticker else list(data))
    year = int(years[0]) if years else min(data[t]["rows"][-1]["year"] for t in companies)
    sources,claims = [],[]
    for t in companies:
        rows = {r["year"]:r for r in data[t]["rows"]}
        r = rows.get(year)
        if not r or r.get(key) is None or (key=="growth" and year-1 not in rows):
            return [],[]
        inputs = [r,rows[year-1]] if key=="growth" else [r]
        if q.as_of and any(not a["filed"] or a["filed"]>q.as_of.isoformat() for a in inputs):
            return [],[]
        value = f"{r[key]}%" if key in ("growth","margin") else f"USD {r[key]:,}"
        formula = {"growth":"Revenue change ÷ prior revenue × 100", "margin":"Operating income ÷ revenue × 100"}.get(key,"Reported")
        ids = []
        for a in inputs:
            sources.append(dict(ticker=t,name=f"FY{a['year']} income statement",location=a["end"],
                url=a["source"],text=" · ".join(f"{name} USD {a[field]:,}" for field,name in
                    [("revenue","Revenue"),("operating","Operating income"),("net","Net income")] if a.get(field) is not None)))
            ids.append(len(sources))
        claims.append(dict(answer=f"{data[t]['name']} FY{year} {label} was {value}.",refs=ids,quote=formula))
    return claims,sources
