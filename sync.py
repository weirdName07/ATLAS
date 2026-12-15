"""Run with the server stopped. Keep successful downloads for offline inspection."""
import os
import time
import json
from contextlib import closing
import httpx
from finance import COMPANIES, DATA, normalize, open_store


def download(cik: int, contact: str):
    for attempt in range(4):
        time.sleep(0.6 * 2**attempt)
        try:
            response = httpx.get(f"https://data.sec.gov/api/xbrl/companyfacts/CIK{cik:010d}.json",
                                 headers={"User-Agent": contact}, timeout=30)
            if response.status_code == 429 or response.status_code >= 500:
                continue
            return response.raise_for_status().json()
        except httpx.TransportError:
            if attempt == 3:
                raise
    raise RuntimeError("SEC unavailable or throttled. Retry later.")


if __name__ == "__main__":
    contact = os.getenv("SEC_USER_AGENT", "")
    if "@" not in contact:
        raise SystemExit("Set SEC_USER_AGENT to your organization and contact email.")
    with closing(open_store()) as db:
        for ticker, company in COMPANIES.items():
            payload = download(company["cik"], contact)
            rows = normalize(ticker, payload)
            if not rows:
                raise ValueError(f"No complete annual statements for {ticker}")
            (DATA / f"{ticker}.json").write_text(json.dumps(payload))
            db.begin()
            for row in rows:
                db.execute("""INSERT INTO annual VALUES (?, ?, ?, ?, ?, ?, ?)
                    ON CONFLICT (ticker, period_end) DO UPDATE SET
                    revenue=excluded.revenue, operating=excluded.operating, net=excluded.net,
                    source=excluded.source, filed=excluded.filed
                    WHERE annual.filed IS NULL OR annual.filed <= excluded.filed""", row)
            db.commit()
            print(ticker, len(rows), "annual statements")
