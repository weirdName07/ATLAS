# ATLAS

Vercel hosts the terminal and retrieves source data. Groq runs hosted inference. Visitors can open the site and start chatting on a phone or computer without an account, installation or API key. See [Vercel setup](#vercel-and-automatic-updates) for the project owner.

For the optional single-user local version, open [ATLAS](http://127.0.0.1:8765/) after launching `./start.cmd`. Keep the server on loopback. It has no login or multi-user isolation.

## Local setup on Windows

On this prepared computer the only runtime steps are starting Ollama with `qwen3.5:9b` installed and running `./start.cmd`. Stop the server with Ctrl+C. A new checkout needs Python 3.14 and the following PowerShell commands.

```powershell
python -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r requirements-local.txt
$env:Path="$PWD\.venv\Scripts;$env:Path"
npm.exe ci
npm.exe run build
python models.py
.\start.cmd
```

Node and npm come from nodejs-wheel. Repeat the build after editing the UI. Restart the API for Python changes. The optional models.py downloads two pinned ONNX BGE checkpoints for filing retrieval. Configure SEC_USER_AGENT with your organization and contact email for SEC requests. Without it the terminal sends a generic ATLAS application identifier. See [SEC access guidance](https://www.sec.gov/search-filings/edgar-search-assistance/accessing-edgar-data).

## Vercel and automatic updates

1. Connect the GitHub repository to Vercel from the repository root. Keep the Vite preset. The checked-in `vercel.json` builds the frontend into `dist` and routes requests under `/api` to the stateless [Python function](https://vercel.com/docs/functions/runtimes/python) in `api/public.py`. Its dependencies are in `requirements.txt`. Do not upload local data, models, or credentials.
2. This site's production branch is `main`. Pushes to that branch trigger [Vercel Git deployments](https://vercel.com/docs/git). The local Python backend needs a restart after backend updates.
3. Check `/api/status` on the deployment for JSON with `mode` set to `hosted` and the Git revision when supplied by Vercel. Check `/api/chart?symbol=MSFT&period=1d` for prices. HTML or a 404 usually indicates a missing function or incorrect project root. Check the deployment's function logs for upstream failures. The public service uses periodic snapshots and can run independently of your PC. Upstream feeds may restrict cloud requests. Set `SEC_USER_AGENT` in Vercel and locally for EDGAR requests.

### Hosted assistant

Use a dedicated [Groq Free account](https://console.groq.com/docs/billing-faqs) without a payment method. Create a key in [Groq Console](https://console.groq.com/keys). In the Vercel project, save `GROQ_API_KEY` as a sensitive server variable for Production. [Redeploy](https://vercel.com/docs/environment-variables/managing-environment-variables) after changing it. Keep the key out of chat, Git, screenshots and all Vite variables. Revoke any exposed key immediately.

The server streams [Qwen via Groq](https://console.groq.com/docs/model/qwen/qwen3.8-27b). There is no secondary provider or automatic billing upgrade. The key's organization controls its plan. Check [Groq's shared limits](https://console.groq.com/docs/rate-limits) before sharing the site widely. The app limits chat requests to 12 per minute per IP on each instance. Each model answer can have one verification retry. A missing key, denial or rate limit leaves quote and statement lookups, price calculations and article excerpts available.

Check `/api/status` for the Git revision and configured provider. The `online` field indicates key presence only. Ask “Explain diversification” to verify real inference and confirm the model name on the completed turn. For a second check, select a story in News Wire and ask which evidence supports the author's argument. A source-only or limited-preview label identifies restricted answers.

### Visitor privacy

The browser stores history, chart snapshots and notes in IndexedDB on the current site. They are shared by anyone using the same browser profile, do not sync between devices or deployment URLs, and can disappear when browser storage is cleared. Export important notes. The server provides no API to read other visitors' history or notes. A hosted question sends the prompt, selected symbol and period, optional story ID and up to four recent turns to ATLAS. Inference sends the prompt, recent context and relevant source passages to Groq. Keep sensitive information out of hosted chats. The hosted version does not access your local workspace.

## Using the screen

- Select an index or equity, or use Ctrl+K to enter a Yahoo Finance ticker such as RELIANCE.NS. Select from the chart ranges to change what the assistant sees. Hover for samples. The chart header shows a range change. Watchlist changes are daily. The local time display uses the browser timezone.
- Pick a region or asset class from Global markets. The starter lists are in catalog.py. Ctrl+K also queries Yahoo Finance by company or asset name after a short pause. Search text and quote symbols go to Yahoo Finance. Search results are provider-dependent and do not cover all historical listings.
- Select the star beside an instrument to toggle it in the current watchlist. Open the named list in Global markets to switch lists or create one. Portfolio shows estimated values for stocks, ETFs and crypto in that list, grouped by quote currency. Breadth covers only the current list. Market caps come from a subset of Yahoo USD screeners. Missing values sort last.
- Candles use provider OHLC bars. The newest quote may appear as a dot until the next bar arrives. Use Studies for volume, moving averages, RSI, MACD and corporate events. Hover over clustered markers to see the events. Draw adds levels, trendlines and labels per ticker and range. Compare overlays up to two tickers as percentage changes from each series’ own first close, aligned using the latest observation at or before each chart time. Trading sessions can differ.
- Hosted browsers subscribe directly to Yahoo Finance over WebSocket for visible market symbols and the selected ticker. Local sessions use the /api/ticks relay. ATLAS batches ticks for display every 180 ms and refreshes snapshots every minute. Longer-range snapshots may be cached for five minutes. The provider may delay or omit updates. Closed markets can remain unchanged. Green and red price flashes indicate movement since the previous displayed value. Sparse intraday series may use labeled five-day daily points.
- News wire checks 24 RSS feeds every two minutes while open. Ranking, breaking labels and tone use headline keywords. Click a headline to read the available article or preview in a drawer. General news questions use headlines. Choose **Discuss in chat** on a story and send the editable question to request that publisher’s public article. The composer keeps that article attached for follow-ups until you detach it or start a new chat. The reader selects up to nine passages, including opening and closing material. It can miss material in long, scripted or restricted pages. If extraction fails, the answer labels the available RSS preview or headline. The article request goes to the publisher. Cited passages are retained in the conversation.
- Assistant replies stream into the panel. Drafts can change during final citation checks. The pencil button revises a prompt in a new conversation with the preceding turns copied. The original thread stays in History. New market citations store the chart snapshot. Select Show findings to mark the high, low and last plotted close. Use Return to current chart to resume live updates.
- Financials uses annual and quarterly SEC Company Facts for Microsoft, Apple, Alphabet and supported selected US tickers from FY2021. The peer view defaults to the latest shared fiscal period. Fiscal year ends can differ. Select an issuer to view its history or a cell to inspect the formula, observations and filings. CSV exports the visible rows. Quarterly amounts may use differences between cumulative periods. Calculated EBITDA and free cash flow depend on available tags. Missing values appear as a dash.
- SEC filings lists recent filings for supported US issuers. When possible the assistant fetches the matching annual filing, quarterly filing or current report directly. It ranks text and tables using BM25 and optionally BGE similarity and reranking. Alphabet category revenue uses the online 10-K table. Non-US tickers may have market coverage without EDGAR coverage.
- **New** starts a blank chat. The first completed exchange saves it. **History** reopens earlier chats with their answers and supporting records. Up to four previous exchanges inform follow-ups. Use a ticker prefixed by $ for a company outside the watchlist. Type a range like “over 15 years” to override the chart selector. The displayed dates reflect available observations. Drawdowns use the plotted samples and can miss moves between observations. Try “Interpret the MSFT price chart”, “Compare FY2025 operating margin”, “Google Search revenue FY2025” followed by “and FY2024?”.
- Research workspace includes public earnings and analyst coverage via Google News RSS, SEC excerpts, saved links and notes. Subscriber-only reports and full transcripts may be unavailable. Markdown notes autosave per symbol. Use hashtags for tags, download a Markdown copy, or choose Save to notes on an assistant reply. Expand a panel with its upper-right button and press Escape to restore it.
- Watchlists, position quantities, drawings, panel preferences and saved links live in browser storage. Clearing site data removes them. Opening articles and loading publisher icons contact external sites. Analyst sentiment uses public headlines, with no independent consensus feed.

## Privacy and limits

In the optional local version, chat text and notes stay on the computer. Market symbols, SEC identifiers and feed requests go to external providers. Local inference uses Ollama on 127.0.0.1:11434. There is no general-purpose web crawler. The terminal uses these online feeds, scoped conversation context and the model's general reasoning. Review cited evidence. Numeric format checks do not guarantee accuracy or prove that an interpretation follows from the data.

The running app has no upload API. It does not query the older uploaded document library. Existing files remain intact. Legacy local snapshot and offline indexing code remain for compatibility and regression tests. The live financials panel uses /api/statements, not /api/companies. The server caches prices and RSS briefly, SEC facts for an hour, submissions for 15 minutes and filing text for a day. Data from failed refreshes is marked cached or unavailable.

For local installations, back up data/workspace.sqlite and its SQLite sidecars with the app stopped. Chat history and notes are unencrypted and shared by anyone with access to this server.

## Checks

```powershell
.\.venv\Scripts\python.exe -m unittest -v
.\.venv\Scripts\node.exe smoke.mjs
```

The React check renders markup without a browser. Set ATLAS_LIVE=1 for the additional legacy local inference regression. Local API documentation is at /docs. Hosted tests simulate Groq and exercise the stateless chat route and browser persistence.
