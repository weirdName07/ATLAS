# ATLAS

Single-user research terminal. Open [ATLAS](http://127.0.0.1:8765/) after launching `./start.cmd`. Keep the server on loopback. It has no login or multi-user isolation.

## Setup on Windows

On this prepared computer the only runtime steps are starting Ollama with `qwen3.5:9b` installed and running `./start.cmd`. Stop the server with Ctrl+C. A new checkout needs Python 3.14 and the following PowerShell commands.

```powershell
python -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r requirements.txt
$env:Path="$PWD\.venv\Scripts;$env:Path"
npm.exe ci
npm.exe run build
python models.py
.\start.cmd
```

Node and npm come from nodejs-wheel. Repeat the build after editing the UI. Restart the API for Python changes. The optional models.py downloads two pinned ONNX BGE checkpoints for filing retrieval. Configure SEC_USER_AGENT with your organization and contact email for SEC requests. Without it the terminal sends a generic ATLAS application identifier. See [SEC access guidance](https://www.sec.gov/search-filings/edgar-search-assistance/accessing-edgar-data).

## Using the screen

- Select an index or equity, or use Ctrl+K to enter a Yahoo Finance ticker such as RELIANCE.NS. Select from the chart ranges to change what the assistant sees. Hover for samples. The chart header shows a range change. Watchlist changes are daily. The local time display uses the browser timezone.
- Pick a region or asset class from Global markets. The starter lists are in catalog.py. Ctrl+K also queries Yahoo Finance by company or asset name after a short pause. Search text and quote symbols go to Yahoo Finance. Search results are provider-dependent and do not cover all historical listings.
- Visible instruments use Yahoo Finance WebSocket updates relayed through /api/ticks, batched for display every 100 ms. The browser refreshes snapshots every minute. Longer-range snapshots may be cached for five minutes. The provider may delay or omit updates. No exchange-grade latency guarantee is available. Check quote timestamps. Sparse intraday series may use labeled five-day daily points.
- News wire checks 24 RSS feeds every two minutes while open. General news questions use headlines. Choose **Discuss in chat** on a story and send the editable question to request that publisher’s public article. The composer keeps that article attached for follow-ups until you detach it or start a new chat. The reader selects up to nine passages, including opening and closing material. It can miss material in long, scripted or restricted pages. If extraction fails, the answer labels the available RSS preview or headline. The article request goes to the publisher, while Qwen runs locally. Cited passages are retained in the conversation.
- Assistant replies stream into the panel. Drafts can change during final citation checks. The pencil button revises a prompt in a new conversation with the preceding turns copied. The original thread stays in History. New market citations store the chart snapshot. Select Show findings to mark the high, low and last plotted close. Use Return to current chart to resume live updates.
- Annual financials use SEC Company Facts for Microsoft, Apple and Alphabet from FY2021. Compare metrics or select a company in that panel to see all metrics. Select a value to open the filing. Fiscal year ends can differ. CSV exports all three companies. Operating margin divides operating income by revenue. Growth divides the annual change by prior revenue. Both round half up to two decimals.
- SEC filings lists recent filings for supported US issuers. When possible the assistant fetches the matching annual filing, quarterly filing or current report directly. It ranks text and tables using BM25 and optionally BGE similarity and reranking. Alphabet category revenue uses the online 10-K table. Non-US tickers may have market coverage without EDGAR coverage.
- **New** starts a blank chat. The first completed exchange saves it. **History** reopens earlier chats with their answers and supporting records. Up to four previous exchanges inform follow-ups. Use a ticker prefixed by $ for a company outside the watchlist. Try “Interpret the MSFT price chart”, “Compare FY2025 operating margin”, “Google Search revenue FY2025” followed by “and FY2024?”.
- Notes are separate per symbol. Click Save to persist them. Expand a panel with its upper-right button and press Escape to restore it.

## Privacy and limits

Chat text and notes stay local. Market symbols, SEC identifiers and feed requests go to external providers. Inference uses Ollama on 127.0.0.1:11434. There is no general-purpose web crawler. The terminal uses these online feeds, scoped conversation context and the model's general reasoning. Review cited evidence. Numeric format checks do not guarantee accuracy or prove that an interpretation follows from the data.

The running app has no upload API. It does not query the older uploaded document library. Existing files remain intact. Legacy local snapshot and offline indexing code remain for compatibility and regression tests. The live financials panel uses /api/statements, not /api/companies. The server caches prices and RSS briefly, SEC facts for an hour, submissions for 15 minutes and filing text for a day. Data from failed refreshes is marked cached or unavailable.

Back up data/workspace.sqlite and its SQLite sidecars with the app stopped. Chat history and notes are unencrypted and shared by anyone with access to this server.

## Checks

```powershell
.\.venv\Scripts\python.exe -m unittest -v
.\.venv\Scripts\node.exe smoke.mjs
```

The React check renders markup without a browser. Set ATLAS_LIVE=1 for the additional legacy local inference regression. Interactive API documentation is at /docs.
