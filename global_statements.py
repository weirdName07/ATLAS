"""Fallback for listings without comparable USD filings in SEC Company Facts."""
import math
import re
import time
from datetime import date
from urllib.parse import quote

import httpx

from feed_cache import cached
from sources import get

FIELDS = {
    "TotalRevenue": "revenue", "OperatingRevenue": "operatingRevenue",
    "GrossProfit": "gross", "OperatingIncome": "operating",
    "NetIncome": "net", "FreeCashFlow": "fcf", "EBITDA": "ebitda",
}
PERIODS = {"annual": ("rows", "12M"), "quarterly": ("quarters", "3M")}
SERIES = {prefix+tag: (group, length, key, tag)
          for prefix,(group,length) in PERIODS.items() for tag,key in FIELDS.items()}


def build_global(symbol, series):
    source = "https://finance.yahoo.com/quote/"+quote(symbol, safe="")+"/financials/"
    periods = {"rows": {}, "quarters": {}}
    for block in series:
        meta = block.get("meta", {})
        if meta.get("symbol") != [symbol]:
            continue
        name = (meta.get("type") or [""])[0]
        if name not in SERIES:
            continue
        group,length,key,tag = SERIES[name]
        for entry in block.get(name) or []:
            if not entry or entry.get("periodType") != length:
                continue
            value = (entry.get("reportedValue") or {}).get("raw")
            currency = entry.get("currencyCode") or ""
            if type(value) not in (int,float) or not math.isfinite(value) or not re.fullmatch("[A-Z]{3}",currency):
                continue
            try:
                end = date.fromisoformat(entry.get("asOfDate",""))
            except (ValueError,TypeError):
                continue
            fields = periods[group].setdefault((end,currency),{})
            fields[key] = dict(tag=tag,value=value,end=end.isoformat(),url=source)

    def rows(group):
        result = []
        for (end,currency),fields in sorted(periods[group].items()):
            # Never mix units, merge different period ends or relabel normalized EBITDA.
            if "revenue" not in fields and "operatingRevenue" in fields:
                fields["revenue"] = fields["operatingRevenue"]
            fields.pop("operatingRevenue",None)
            if not fields:
                continue
            values = {k:v["value"] for k,v in fields.items()}
            inputs = {k:[v] for k,v in fields.items()}
            revenue = values.get("revenue")
            if revenue:
                for k,out in (("operating","margin"),("gross","grossMargin")):
                    if k in values:
                        values[out] = f"{values[k]*100/revenue:.2f}"
            if revenue is not None:
                # Use actual period ends. A calendar quarter is not necessarily the fiscal quarter.
                prior = next((r for r in reversed(result)
                              if r["currency"]==currency and r.get("revenue")
                              and r["inputs"]["revenue"][0]["tag"]==fields["revenue"]["tag"]
                              and 350 <= (end-date.fromisoformat(r["end"])).days <= 380),None)
                if prior:
                    values["prior"] = prior["revenue"]
                    values["growth"] = f"{(revenue-prior['revenue'])*100/prior['revenue']:.2f}"
                    inputs["prior"] = prior["inputs"]["revenue"]
            result.append(dict(end=end.isoformat(),currency=currency,inputs=inputs,
                               source=source,provider="Yahoo Finance",**values))
        return result

    return {group:rows(group) for group in periods}


async def global_statements(symbol):
    async def load():
        ticker = quote(symbol,safe="")
        path = (f"/ws/fundamentals-timeseries/v1/finance/timeseries/{ticker}?symbol={ticker}"
                f"&type={','.join(SERIES)}&period1=1577836800&period2={int(time.time())}")
        try:
            response = await get("https://query2.finance.yahoo.com"+path)
        except httpx.HTTPError:
            response = await get("https://query1.finance.yahoo.com"+path)
        blocks = response.json()["timeseries"]["result"] or []
        return build_global(symbol,blocks)
    return await cached(("global-statements",symbol),3600,load)
