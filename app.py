from contextlib import asynccontextmanager, closing

from fastapi import FastAPI, HTTPException
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field

from guardrails import install
from suggestions import Topic, suggest
from finance import DATA, ROOT, notes, open_store, snapshot
from feeds import router as feed_router, valid
from chat import router
from starlette.middleware.trustedhost import TrustedHostMiddleware


@asynccontextmanager
async def lifespan(app):
    with closing(open_store(app.state.folder)) as db:
        app.state.financials = snapshot(db)
    yield


app = FastAPI(title="ATLAS", lifespan=lifespan)
app.state.folder = DATA
app.add_middleware(TrustedHostMiddleware, allowed_hosts=["127.0.0.1","localhost","testserver"])
install(app)
app.include_router(router)
app.include_router(feed_router)


@app.post("/api/suggestions")
async def starters(topic: Topic):
    return {"suggestions": await suggest(topic)}


@app.get("/api/companies")
def companies():
    return app.state.financials


class Note(BaseModel):
    body: str = Field(max_length=20000)


@app.get("/api/notes")
def read_notes():
    with closing(notes(app.state.folder)) as con:
        return dict(con.execute("SELECT ticker, body FROM notes"))


@app.put("/api/notes/{ticker}")
def save_note(ticker: str, note: Note):
    if not valid(ticker):
        raise HTTPException(404, "Unknown company")
    with closing(notes(app.state.folder)) as con, con:
        con.execute("INSERT OR REPLACE INTO notes VALUES (?, ?)", (ticker, note.body))
    return note


if (ROOT / "dist").exists():
    app.mount("/", StaticFiles(directory=ROOT / "dist", html=True))
