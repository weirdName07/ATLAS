"""Local SQLite conversations. Hosted chats stay in the visitor's browser."""
import json
import time
from contextlib import closing

from fastapi import APIRouter, HTTPException, Request

from finance import notes

router = APIRouter()


@router.delete("/chats/{chat}", status_code=204)
def delete_chat(request: Request, chat: int):
    with closing(notes(request.app.state.folder)) as db, db:
        db.execute("DELETE FROM turns WHERE chat=?", (chat,))
        if not db.execute("DELETE FROM conversations WHERE id=?", (chat,)).rowcount:
            raise HTTPException(404, "Conversation not found.")


@router.get("/chats")
def history(request:Request):
    with closing(notes(request.app.state.folder)) as db:
        return [dict(id=i,title=t,updated=u) for i,t,u in db.execute(
            "SELECT id,title,updated FROM conversations ORDER BY updated DESC,id DESC")]


def turns(folder,chat,limit=-1):
    with closing(notes(folder)) as db:
        rows = db.execute("""SELECT question,response,symbol,created FROM turns
            WHERE chat=? ORDER BY id DESC LIMIT ?""",(chat,limit)).fetchall()
    return [dict(question=q,symbol=s,created=d,**json.loads(r)) for q,r,s,d in reversed(rows)]


@router.get("/chats/{chat}")
def read(request:Request,chat:int):
    return turns(request.app.state.folder,chat)


def save(folder,q,answer,symbol):
    now = int(time.time())
    title = answer.get("story",{}).get("title",q.question)[:75]
    with closing(notes(folder)) as db,db:
        db.execute("BEGIN IMMEDIATE")
        if q.chat is not None and not db.execute("SELECT 1 FROM conversations WHERE id=?", (q.chat,)).fetchone():
            raise HTTPException(404, "Conversation not found.")
        if q.edit is not None:
            chat = db.execute("INSERT INTO conversations(title,updated) VALUES(?,?)",
                              ("Revision · "+title[:65],now)).lastrowid
            db.execute("""INSERT INTO turns(chat,question,response,symbol,created)
                          SELECT ?,question,response,symbol,created FROM turns
                          WHERE chat=? ORDER BY id LIMIT ?""",(chat,q.chat,q.edit))
        else:
            chat = q.chat or db.execute("INSERT INTO conversations(title,updated) VALUES(?,?)",
                                    (title,now)).lastrowid
        db.execute("INSERT INTO turns(chat,question,response,symbol,created) VALUES(?,?,?,?,?)",
                   (chat,q.question,json.dumps(answer),symbol,now))
        db.execute("UPDATE conversations SET updated=? WHERE id=?",(now,chat))
    return dict(chat=chat,question=q.question,created=now,symbol=symbol,**answer)
