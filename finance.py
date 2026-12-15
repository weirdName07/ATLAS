import json
import sqlite3
from datetime import date
from decimal import Decimal, ROUND_HALF_UP
from pathlib import Path


ROOT = Path(__file__).parent
DATA = ROOT / "data"
COMPANIES = json.loads((ROOT / "seed.json").read_text())
TAGS = {
    "revenue": ["RevenueFromContractWithCustomerExcludingAssessedTax", "Revenues", "SalesRevenueNet"],
    "operating": ["OperatingIncomeLoss"],
    "net": ["NetIncomeLoss"],
}


def normalize(ticker: str, payload: dict):
    """Group annual USD observations by exact period and accession."""
    cik = COMPANIES[ticker]["cik"]
    if int(payload["cik"]) != cik:
        raise ValueError("Wrong company")
    groups = {}
    gaap = payload["facts"]["us-gaap"]
    for key, tags in TAGS.items():
        for tag in tags:
            for obs in gaap.get(tag, {}).get("units", {}).get("USD", []):
                if obs["form"] != "10-K" or obs.get("fp") != "FY" or not obs.get("start"):
                    continue
                end = date.fromisoformat(obs["end"])
                if not 350 <= (end - date.fromisoformat(obs["start"])).days <= 380:
                    continue
                if end.year < 2021 or end.month != int(COMPANIES[ticker]["rows"][0][0][5:7]):
                    continue
                group = groups.setdefault((obs["filed"], obs["accn"], obs["start"], end), {})
                group.setdefault(key, set()).add(obs["val"])
    latest = {}
    for (filed, accession, start, end), values in sorted(groups.items()):
        if len(values) != len(TAGS) or any(len(v) != 1 for v in values.values()):
            continue
        url = f"https://www.sec.gov/Archives/edgar/data/{cik}/{accession.replace('-', '')}/{accession}-index.htm"
        latest[end.year] = (ticker, end, *(next(iter(values[k])) for k in TAGS), url, filed)
    return list(latest.values())


def open_store(folder: Path = DATA):
    import duckdb
    folder.mkdir(exist_ok=True)
    db = duckdb.connect(str(folder / "facts.duckdb"))
    db.execute("""CREATE TABLE IF NOT EXISTS annual(
        ticker VARCHAR, period_end DATE, revenue BIGINT, operating BIGINT,
        net BIGINT, source VARCHAR, filed DATE, PRIMARY KEY(ticker, period_end))""")
    for ticker, company in COMPANIES.items():
        for end, *numbers in company["rows"]:
            source = company["sources"][int(end[:4] >= "2023")]
            db.execute("INSERT OR IGNORE INTO annual VALUES (?, ?, ?, ?, ?, ?, NULL)",
                       [ticker, end, *(n * 1000000 for n in numbers), source])
    return db


def notes(folder=DATA):
    con = sqlite3.connect(folder / "workspace.sqlite")
    con.execute("PRAGMA journal_mode=WAL")
    con.execute("CREATE TABLE IF NOT EXISTS notes(ticker TEXT PRIMARY KEY, body TEXT)")
    con.execute("""CREATE TABLE IF NOT EXISTS conversations(
        id INTEGER PRIMARY KEY, title TEXT, updated INTEGER)""")
    con.execute("""CREATE TABLE IF NOT EXISTS turns(
        id INTEGER PRIMARY KEY, chat INTEGER REFERENCES conversations(id),
        question TEXT, response TEXT, symbol TEXT, created INTEGER)""")
    return con


def percent(n: int, d: int):
    if not d:
        return None
    return str((Decimal(n) * 100 / d).quantize(Decimal("0.01"), rounding=ROUND_HALF_UP))


def snapshot(db):
    results = {t: {"name": c["name"], "rows": []} for t, c in COMPANIES.items()}
    for ticker, end, revenue, operating, net, source, filed in db.execute(
            "SELECT * FROM annual ORDER BY period_end").fetchall():
        rows = results[ticker]["rows"]
        prev = rows[-1] if rows and rows[-1]["year"] == end.year - 1 else None
        rows.append(dict(year=end.year, end=end.isoformat(), revenue=revenue,
                         operating=operating, net=net, margin=percent(operating, revenue),
                         growth=percent(revenue - prev["revenue"], prev["revenue"]) if prev else None,
                         source=source, filed=filed.isoformat() if filed else None))
    return results
