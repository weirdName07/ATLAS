"""Chart time windows and measured observations for model context."""
import re

from feeds import stamp


def price_text(value):
    return f"{value:,.2f}" if abs(value)>=10 else f"{value:,.5f}"


def requested_period(text):
    if re.search(r"\b(max(?:imum)?(?! drawdown)|all[- ]time|full (?:price )?history|since (?:inception|ipo))\b",text,re.I):
        return "max"
    if re.search(r"\b(today|intraday)\b",text,re.I):
        return "1d"
    if re.search(r"\b(?:past|last|over a) decade\b",text,re.I):
        return "10y"
    words = {"one":1,"two":2,"three":3,"five":5,"six":6,"ten":10,"fifteen":15,"twenty":20,"thirty":30}
    match = re.search(r"\b(\d{1,3}|one|two|three|five|six|ten|fifteen|twenty|thirty)[ -]*(years?|yrs?|y|months?|mo|m|days?|d)\b(?!\s+(?:yield|treasury|bond|note|bill))",text.lower())
    if match:
        count,unit = match.groups()
        return str(words.get(count,count))+{"y":"y","m":"mo","d":"d"}[unit[0]]


def chart_facts(r,period):
    points = r["points"]
    def when(t):
        return stamp(t) if period in ("1d","5d") else stamp(t)[:10]
    first,a = points[0]
    last,b = points[-1]
    label = "available history" if period=="max" else period.upper()+" window"
    if len(points)<2:
        return f"{r['symbol']} has only one plotted observation in the {label}, {price_text(b)} on {when(last)}. There is no trend to measure."
    change = f" ({(b/a-1)*100:+.2f}%)" if a>0 else ""
    text = (f"{r['symbol']} · {label}, {when(first)} to {when(last)}. "
            f"The plotted price moved from {price_text(a)} to {price_text(b)} {r['currency']}{change}.")
    low,high = (op(points,key=lambda p:p[1]) for op in (min,max))
    if low[1]==high[1]:
        return text+" All sampled prices were equal."
    text += f" The lowest sample was {price_text(low[1])} on {when(low[0])}, the highest {price_text(high[1])} on {when(high[0])}."
    if low[1]>0 and r["currency"]!="%":
        peak = points[0]
        worst = 0
        for point in points:
            if point[1]>peak[1]:
                peak = point
            drop = point[1]/peak[1]-1
            if drop<worst:
                worst,start,end = drop,peak,point
        if worst<-.00005:
            text += f" The largest sampled drawdown was {worst:.2%} from {when(start[0])} to {when(end[0])}."
            text += (" The price recovered that peak." if b>=start[1]
                     else " The last sample is still below that peak.")
    return text
