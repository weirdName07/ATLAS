# ATLAS development workflow

Automatically test and commit each completed change you make in this repository.

- Run the relevant tests before committing. For Python changes run `python -m unittest` in the project virtual environment. Set `ATLAS_LIVE=1` for local inference tests when Ollama and the models are available.
- For UI changes run `npm run build` and `node smoke.mjs`. On Windows add `.venv\Scripts` to the session PATH to use the bundled Node and npm.
- Fix failures caused by the change and rerun checks. If a required check remains blocked or fails, report it and leave the work uncommitted.
- Inspect the diff, stage only files or hunks for the change, and run `git diff --cached --check`. Preserve unrelated work, including already staged changes.
- Commit locally on the current branch with a descriptive message. Verify the commit and report its short hash and test results. Push only when explicitly requested.
