# ATLAS

Local financial research starter for Microsoft, Apple and Alphabet. Use [the dashboard](http://127.0.0.1:8765/) or [API docs](http://127.0.0.1:8765/docs). Keep the server bound to loopback. There is no authentication.

## Windows

On this prepared machine, run `./start.cmd` in PowerShell. Stop the process with Ctrl+C. On a fresh checkout, install Python 3.14 and run the following commands in PowerShell first.

```powershell
python -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r requirements.txt
$env:Path="$PWD\.venv\Scripts;$env:Path"
npm.exe ci
npm.exe run build
.\.venv\Scripts\python.exe models.py
.\start.cmd
```

Node and npm come from nodejs-wheel inside the virtual environment. Run the build again after editing JSX or CSS. Restart the server for Python or data changes.

## Try it

Select Operating margin in Compare and click a point to see the inputs, fiscal year-end and SEC link. Open a company card to view annual figures. Press Ctrl+K to find a company. Notes require an explicit save. CSV exports all metrics for the visible companies and years in dollars and percentage units.

## Data

The bundled seed.json contains manually transcribed income statements in USD millions. Its six links identify the FY2023 filings used for FY2021–22 and FY2025 filings used for FY2023–25. Apple reports total net sales as its top line. DuckDB stores whole dollars. Comparing the same fiscal year label does not align calendar dates. The snapshot uses comparative figures and is unsuitable for historical as-of analysis.

Operating margin divides operating income by revenue. Revenue growth divides the annual change by prior revenue. Both are percentages rounded half up to two decimals. Missing prior years and zero denominators produce no result.

## Optional SEC refresh

Stop the server first. Replace the sample identity with your organization and contact address. The refresh sends that identity to data.sec.gov and downloads Company Facts for the three supported issuers.

```powershell
$env:SEC_USER_AGENT = "Your organization your-contact@example.com"
.\.venv\Scripts\python.exe sync.py
.\start.cmd
```

The importer accepts complete annual USD 10-K groups from FY2021 onward with matching periods and accession numbers. It skips conflicting observations and favors the latest complete filing. It assumes the existing fiscal end months. Inspect the cached JSON for omissions. Refreshes replace annual values, not the bundled seed. Back up data/ before refreshing. The folder includes facts.duckdb, workspace.sqlite and any SQLite sidecars. Do not share this folder if your notes are private.

## Checks

```powershell
.\.venv\Scripts\python.exe -m unittest -v
# With ATLAS running, in a second PowerShell window
.\.venv\Scripts\node.exe smoke.mjs
```

The smoke check renders React against the running API. It does not exercise browser layout or interaction.

## Local research

Open **Research**. ATLAS uses the installed `qwen3.5:9b` at `127.0.0.1:11434`. Start Ollama locally if the indicator is offline. The app never pulls models, uses external inference or sends uploads outside this machine. The separate setup command `models.py` downloads pinned quantized ONNX weights and tokenizers from Xenova on Hugging Face once. It can be rerun after an interrupted setup.

1. Try “Why did Microsoft Cloud gross margin decrease?” to query the excerpt from the [Microsoft FY2025 filing](https://www.sec.gov/Archives/edgar/data/789019/000095017025100235/msft-20250630.htm). The other short excerpts come from [Apple](https://www.sec.gov/Archives/edgar/data/320193/000032019325000079/aapl-20250927.htm) and [Alphabet](https://www.sec.gov/Archives/edgar/data/1652044/000165204426000018/goog-20251231.htm). These are partial sources. The financial refresh does not download full filing text.
2. With no individual documents checked, try “Compare FY2025 operating margin” for a deterministic result. Simple annual revenue, operating income, net income, revenue growth and operating margin requests use the financial engine. Other questions use passages. Complex numerical requests do not run a financial model.
3. Add a trusted text-based PDF, UTF-8 TXT, Markdown or HTML document, choose the issuer and optionally supply a publication date. Duplicate bytes for the same company select the existing record. Removing and re-adding lets you correct the date. Checking any documents restricts retrieval to them and skips the financial engine. Use the As of control for publication cutoffs. Undated items are excluded. This does not reconstruct earlier revisions of financial data.
4. Search passages skips generation and reranking. Ask ATLAS uses the reranker and model for passage questions. Source numbers expand local evidence. Stop disconnects the response and cancels an active model request. In-progress CPU indexing can finish in the background.

### Implementation and limits

- The SQLite database `data/research.sqlite` holds original uploads, passages and cached vectors. Protect it like your notes. It is unencrypted. Delete controls remove records from the active library, without secure erasure of backups or database pages.
- A timed subprocess extracts page and section text with roughly 205 words per window and 30 words of overlap. No OCR, table reconciliation or OS security sandbox is provided. Use trusted files only. Limits are 15 MB, 400 PDF pages and 1,200 chunks per file.
- On first search the CPU encoder embeds the scoped passages. Embedded Qdrant uses cosine search with BGE-small-en-v1.5. BM25Plus and vector hits are fused by reciprocal rank with k=60. The top ten candidates can be rescored by BGE-reranker-base. Up to five passages go to Qwen. Thresholds are heuristics. Without weights, search falls back to the available stages. Without Ollama, evidence and direct financial lookups remain available.
- Model claims require a real source ID, a verbatim substring and matching numeric tokens. These checks do not establish logical entailment, units or completeness. Untrusted text is delimited as data and common injection phrases are filtered. Qwen has no tools. Review interpretations before relying on them.
- API routes under `/api/research` provide status and documents (GET), uploads (POST /documents), removal (DELETE /documents/{key}) and streamed progress and results (POST /ask, SSE). See /docs for the request schema.

Run the live end-to-end test with Ollama online and weights installed. It uses a temporary library.

```powershell
$env:ATLAS_LIVE="1"
.\.venv\Scripts\python.exe -m unittest -v
```
