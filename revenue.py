"""Alphabet disaggregated revenue from the FY2023 and FY2025 10-K tables."""
import re
from decimal import Decimal

from finance import COMPANIES


# USD millions, FY2021 through FY2025. Subtotals overlap with individual rows.
LINES = {
    "Google Search & other": (148951,162450,175033,198084,224532),
    "YouTube ads": (28845,29243,31510,36147,40367),
    "Google Network": (31701,32780,31312,30359,29792),
    "Google advertising": (209497,224473,237855,264590,294691),
    "Google subscriptions, platforms, and devices": (28032,29055,34688,40340,48030),
    "Google Services": (237529,253528,272543,304930,342721),
    "Google Cloud": (19206,26280,33088,43229,58705),
    "Other Bets": (753,1068,1527,1648,1537),
}
ALIASES = {
    "Google Search & other": r"google(?:'s)? search(?: (?:and|&) other)?(?: ads?| advertising)?",
    "YouTube ads": r"youtube (?:ads?|advertising)",
    "Google advertising": r"google (?:ads?|advertising)",
}
FILINGS = {
    2023: ("2024-01-31",COMPANIES["GOOGL"]["sources"][0],range(2021,2024)),
    2025: ("2026-02-05",COMPANIES["GOOGL"]["sources"][1],range(2023,2026)),
}
SCOPE = "This category also includes other Google properties such as Gmail, Maps and Play. The table does not isolate Search alone."


def passage(label, year):
    amount = LINES[label][year-2021]
    return f"Alphabet FY{year} {label} revenue was USD {amount:,} million."


def seed_revenue(index):
    for filing,(published,url,years) in FILINGS.items():
        chunks = []
        for label in LINES:
            text = " ".join(passage(label,y) for y in years)
            if label=="Google Search & other":
                text += " "+SCOPE
            chunks.append(("Disaggregated revenues · "+label,text))
        raw = "\n".join(text for _,text in chunks).encode()
        index.add("GOOGL",f"FY{filing} 10-K · Revenue breakdown",raw,published,url,chunks)


def category_answer(q,text):
    text = " ".join(text.split())
    for label,values in LINES.items():
        pattern = ALIASES.get(label,re.escape(label.lower()))
        match = re.search(r"\b(?:"+pattern+r")\b(?:'s)?",text)
        if not match:
            continue
        rest = text[:match.start()]+" "+text[match.end():]
        if not re.search(r"\brevenues?\b",rest):
            return
        years = re.findall(r"\b(?:fy\s*)?(20\d\d)\b",rest)
        rest = re.sub(r"\b(?:fy\s*)?20\d\d\b"," ",rest)
        allowed = set("what is was were the for in of show give me how much did generate report reported annual fiscal year revenue revenues alphabet googl latest total only alone".split())
        if len(years)>1 or set(re.findall(r"\w+",rest))-allowed:
            return
        if q.ticker and q.ticker!="GOOGL":
            return [],[]
        for filing,(published,url,periods) in reversed(FILINGS.items()):
            year = int(years[0]) if years else filing
            if year not in periods or (q.as_of and published>q.as_of.isoformat()):
                continue
            amount = Decimal(values[year-2021])/1000
            answer = f"Alphabet reported USD {amount:.3f} billion in {label} revenue for FY{year}."
            if label=="Google Search & other":
                answer += " "+SCOPE
            source = dict(ticker="GOOGL",name=f"Alphabet FY{filing} Form 10-K",
                          location="Disaggregated revenues · USD millions",published=published,
                          url=url,text=passage(label,year))
            return [dict(answer=answer,refs=[1],quote=source["text"])],[source]
        return [],[]
