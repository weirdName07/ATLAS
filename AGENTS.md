# ATLAS development workflow

Automatically test, commit and push each completed change you make in this repository to `origin/qa`.

- Work on the local `qa` branch. Check the branch and working tree before editing. Preserve unrelated local work when switching branches.

- Run the relevant tests before committing. For Python changes run `python -m unittest` in the project virtual environment. Set `ATLAS_LIVE=1` for local inference tests when Ollama and the models are available.
- For UI changes run `npm run build` and `node smoke.mjs`. On Windows add `.venv\Scripts` to the session PATH to use the bundled Node and npm.
- Fix failures caused by the change and rerun checks. If a required check remains blocked or fails, report it and leave the work uncommitted.
- Inspect the diff, stage only files or hunks for the change, and run `git diff --cached --check`. Preserve unrelated work, including already staged changes.
- Confirm `git branch --show-current` returns `qa` before committing and pushing. Use a descriptive commit message and run `git push origin HEAD:refs/heads/qa`. Never push to `main` or force-push.
- Verify the pushed commit with `git ls-remote --heads origin refs/heads/qa`. Report the short hash, test results and push status. If a push fails, preserve the local commit.
