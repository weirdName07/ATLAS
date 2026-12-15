"""Build comparable SEC statement periods using exact USD duration observations."""
from datetime import date
from finance import TAGS,percent

FIELDS = {**TAGS,
    "gross":["GrossProfit"],
    "cost":["CostOfRevenue","CostOfGoodsAndServicesSold"],
    "da":["DepreciationDepletionAndAmortization","DepreciationAndAmortization"],
    "depreciation":["Depreciation"],
    "amortization":["AmortizationOfIntangibleAssets"],
    "tax":["IncomeTaxExpenseBenefit"],
    "interest":["InterestExpenseNonoperating","InterestExpenseNonOperating","InterestExpense"],
    "cashflow":["NetCashProvidedByUsedInOperatingActivities"],
    "capex":["PaymentsToAcquirePropertyPlantAndEquipment"]
}


def build_statements(payload,cik):
    if int(payload["cik"])!=cik:
        raise ValueError("Wrong issuer")
    gaap=payload["facts"]["us-gaap"]
    spans={}
    fiscal={}
    for key,tags in FIELDS.items():
        for priority,tag in enumerate(tags):
            for o in gaap.get(tag,{}).get("units",{}).get("USD",[]):
                if o.get("form") not in ("10-K","10-Q") or not o.get("start") or o["end"]<"2020":
                    continue
                start,end=map(date.fromisoformat,(o["start"],o["end"]))
                duration=(end-start).days+1
                n=round(duration/91.3)
                if n not in (1,2,3,4) or abs(duration-91.3*n)>14:
                    continue
                if key=="revenue" and 0<=(date.fromisoformat(o["filed"])-end).days<180 and o.get("fy") and o.get("fp") in ("Q1","Q2","Q3","FY"):
                    fiscal[end]=(int(o["fy"]),4 if o["fp"]=="FY" else int(o["fp"][-1]))
                row=spans.setdefault((end,n),{})
                rank=(o["filed"],-priority)
                if key not in row or rank>row[key][0]:
                    row[key]=(rank,start,o["val"],o["accn"],tag)

    def source(acc):
        return f"https://www.sec.gov/Archives/edgar/data/{cik}/{acc.replace('-','')}/{acc}-index.htm"

    def make(end,year,q,annual):
        n=4 if annual else 1
        values={}
        inputs={}
        prior=next((d for d,f in fiscal.items() if f==(year,q-1)),None)
        for k in FIELDS:
            obs=spans.get((end,n),{}).get(k)
            prev=None
            if not obs and not annual and q>1 and prior:
                obs=spans.get((end,q),{}).get(k)
                prev=spans.get((prior,q-1),{}).get(k)
                if not obs or not prev or obs[1]!=prev[1] or obs[4]!=prev[4]:
                    continue
            if obs:
                values[k]=obs[2]-(prev[2] if prev else 0)
                inputs[k]=[dict(value=o[2],start=o[1].isoformat(),end=d.isoformat(),
                            url=source(o[3]),tag=o[4],filed=o[0][0])
                            for o,d in [(obs,end),(prev,prior)] if o]
        if "revenue" not in values:
            return
        rev=values["revenue"]
        if "gross" not in values and "cost" in values:
            values["gross"]=rev-values["cost"]
        for k,out in [("operating","margin"),("gross","grossMargin")]:
            if k in values:
                values[out]=percent(values[k],rev)
        if {"cashflow","capex"}<=values.keys():
            values["fcf"]=values["cashflow"]-values["capex"]
        if "da" not in values and {"depreciation","amortization"}<=values.keys():
            values["da"]=values["depreciation"]+values["amortization"]
        if {"net","da","tax","interest"}<=values.keys():
            values["ebitda"]=sum(values[k] for k in ("net","da","tax","interest"))
        fact=inputs["revenue"][0]
        return dict(year=year,quarter=None if annual else q,end=end.isoformat(),inputs=inputs,
                    source=fact["url"],filed=fact["filed"],**values)

    def rows(annual):
        result={}
        for end,(year,q) in sorted(fiscal.items()):
            if annual and q!=4:
                continue
            row=make(end,year,q,annual)
            if not row:
                continue
            last=result.get((year-1,q))
            row["growth"]=percent(row["revenue"]-last["revenue"],last["revenue"]) if last else None
            if last:
                row["inputs"]["prior"]=last["inputs"]["revenue"]
                row["prior"]=last["revenue"]
            result[year,q]=row
        return [row for row in result.values() if row["year"]>=2021]
    return dict(rows=rows(True),quarters=rows(False),name=payload.get("entityName",""))
