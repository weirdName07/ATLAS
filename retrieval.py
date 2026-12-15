import hashlib
import json
import re
import sqlite3
import subprocess
import sys
import threading
from contextlib import closing
from functools import lru_cache
from pathlib import Path

import numpy as np
import onnxruntime as ort
from qdrant_client import QdrantClient, models
from rank_bm25 import BM25Plus
from tokenizers import Tokenizer

from finance import COMPANIES
from revenue import seed_revenue
from models import BASE, MODELS

EMBED, RERANK = MODELS.values()
EXCERPTS = {
    "MSFT": ("Management discussion", "Microsoft Cloud gross margin percentage decreased to 69% driven by the impact of scaling our AI infrastructure, offset in part by efficiency gains in Azure."),
    "AAPL": ("Risk factors", "The Company depends on component and product manufacturing and logistical services provided by outsourcing partners, many of which are located outside of the U.S."),
    "GOOGL": ("Risk factors", "We must continue to invest significant resources in technical infrastructure, including the development of our custom TPUs, and research and development, including through acquisitions"),
}
INJECTION = re.compile(r"(ignore|disregard|override).{0,60}(instructions?|prompts?|rules?)|system prompt|<\|im_start\|>", re.I)
STOP = set("a an and are as at be by did do does for from has have how in is it of on or s that the their this to was were what when which why with".split())


def tokens(text):
    return [w for w in re.findall(r"\w+", text.lower()) if w not in STOP]


def available(rev):
    return all((BASE/rev/f).exists() for f in ("tokenizer.json","model_quantized.onnx"))


class Encoder:
    def __init__(self, rev):
        self.tok = Tokenizer.from_file(str(BASE/rev/"tokenizer.json"))
        self.tok.enable_truncation(max_length=512)
        pad = 0 if rev == EMBED else 1
        self.tok.enable_padding(pad_id=pad, pad_token=self.tok.id_to_token(pad))
        opts = ort.SessionOptions()
        opts.intra_op_num_threads = 4
        self.net = ort.InferenceSession(str(BASE/rev/"model_quantized.onnx"), opts, providers=["CPUExecutionProvider"])

    def __call__(self, texts):
        batch = self.tok.encode_batch(texts)
        fields = {"input_ids":"ids", "attention_mask":"attention_mask", "token_type_ids":"type_ids"}
        inputs = {x.name:np.asarray([getattr(t, fields[x.name]) for t in batch], dtype=np.int64)
                  for x in self.net.get_inputs()}
        return self.net.run(None, inputs)[0][:,0]


@lru_cache
def encoder(rev):
    return Encoder(rev)


def parse(name, raw):
    suffix = Path(name).suffix.lower()
    if suffix not in {".pdf",".txt",".md",".html",".htm"}:
        raise ValueError("Choose a PDF, UTF-8 text, Markdown or HTML file.")
    try:
        result = subprocess.run([sys.executable, "-I", str(Path(__file__).with_name("parse_document.py")), suffix],
                                input=raw, capture_output=True, timeout=40, check=True)
        chunks = json.loads(result.stdout)
    except (subprocess.SubprocessError, ValueError):
        raise ValueError("Cannot extract text. Use a smaller, unencrypted text-based document.") from None
    if not chunks or len(chunks)>1200 or len(result.stdout)>6_000_000:
        raise ValueError("Empty or oversized document. Scanned PDFs need OCR first.")
    return chunks


class Index:
    """SQLite owns passages and vector cache. Qdrant is rebuilt from that cache."""
    def __init__(self, folder):
        self.path = folder/"research.sqlite"
        self.lock = threading.RLock()
        self.client = None
        with closing(self.connect()) as db:
            db.executescript("""
                PRAGMA journal_mode=WAL;
                CREATE TABLE IF NOT EXISTS documents (
                    id TEXT PRIMARY KEY, ticker TEXT, name TEXT, url TEXT, published TEXT, raw BLOB);
                CREATE TABLE IF NOT EXISTS chunks (
                    id INTEGER PRIMARY KEY AUTOINCREMENT, doc TEXT REFERENCES documents(id) ON DELETE CASCADE,
                    location TEXT, text TEXT, embedding BLOB, revision TEXT);
            """)
        for ticker, (section, text) in EXCERPTS.items():
            self.add(ticker, "FY2025 10-K excerpt", text.encode(), None,
                     COMPANIES[ticker]["sources"][1], [(section,text)])
        seed_revenue(self)

    def connect(self):
        db = sqlite3.connect(self.path, timeout=30)
        db.row_factory = sqlite3.Row
        db.execute("PRAGMA foreign_keys=ON")
        return db

    def documents(self):
        with closing(self.connect()) as db:
            return [dict(row) for row in db.execute("""SELECT d.id,ticker,name,url,published,count(*) AS passages
                FROM documents d JOIN chunks c ON d.id=c.doc GROUP BY d.id ORDER BY d.rowid""")]

    def add(self, ticker, name, raw, published=None, url=None, chunks=None):
        key = hashlib.sha256(ticker.encode()+raw).hexdigest()
        with self.lock, closing(self.connect()) as db, db:
            if db.execute("SELECT 1 FROM documents WHERE id=?", (key,)).fetchone():
                return {"id":key,"duplicate":True}
            chunks = chunks or parse(name,raw)
            db.execute("INSERT INTO documents VALUES (?,?,?,?,?,?)",(key,ticker,name,url,published,raw))
            db.executemany("INSERT INTO chunks(doc,location,text) VALUES (?,?,?)",
                           [(key, f"{loc} · §{i}", text) for i,(loc,text) in enumerate(chunks,1)])
            return {"id":key,"duplicate":False,"passages":len(chunks)}

    def remove(self, key):
        with self.lock, closing(self.connect()) as db, db:
            deleted = db.execute("DELETE FROM documents WHERE id=? AND url IS NULL",(key,)).rowcount
            if deleted:
                self.close()
            return bool(deleted)

    def close(self):
        if self.client:
            self.client.close()
            self.client = None

    def dense(self, db, rows, query):
        if not self.client:
            self.client = QdrantClient(":memory:")
            self.client.create_collection("atlas", vectors_config=models.VectorParams(size=384,distance=models.Distance.COSINE))
            self.loaded = set()
        pending = [i for i in rows if i not in self.loaded]
        for offset in range(0,len(pending),8):
            ids = pending[offset:offset+8]
            vector_map = {i:np.frombuffer(rows[i]["embedding"],dtype=np.float32) for i in ids if rows[i]["revision"]==EMBED}
            missing = [i for i in ids if i not in vector_map]
            if missing:
                vectors = encoder(EMBED)([rows[i]["context"] for i in missing])
                for i, vector in zip(missing,vectors):
                    vector_map[i] = vector
                    db.execute("UPDATE chunks SET embedding=?,revision=? WHERE id=?", (vector.tobytes(),EMBED,i))
                db.commit()
            self.client.upsert("atlas",points=[models.PointStruct(id=i,vector=vector_map[i].tolist()) for i in ids])
            self.loaded.update(ids)
        vector = encoder(EMBED)(["Represent this sentence for searching relevant passages: "+query])[0]
        hits = self.client.query_points("atlas", query=vector.tolist(), limit=20,
              query_filter=models.Filter(must=[models.HasIdCondition(has_id=list(rows))])).points
        return {p.id:p.score for p in hits if p.score>=0.38}

    def search(self, query, ticker, selected, as_of, rerank=True):
        with self.lock, closing(self.connect()) as db:
            rows = {}
            for record in db.execute("""SELECT c.*,d.ticker,d.name,d.url,d.published FROM chunks c
                    JOIN documents d ON d.id=c.doc WHERE (?='' OR d.ticker=?)
                    AND (? IS NULL OR d.published<=?)""",(ticker,ticker,as_of,as_of)):
                row = dict(record)
                if (selected and row["doc"] not in selected) or INJECTION.search(row["text"]):
                    continue
                row["context"] = f"{COMPANIES[row['ticker']]['name']} {row['ticker']} {row['name']} {row['location']} {row['text']}"
                rows[row["id"]] = row
            trace = {"candidates":len(rows), "dense":False,"reranked":False}
            if not rows or not tokens(query):
                return [], trace
            scores = BM25Plus([tokens(r["context"]) for r in rows.values()],delta=0).get_scores(tokens(query))
            weights = dict(zip(rows,scores))
            lexical = sorted([i for i in weights if weights[i]>0],key=lambda i:-weights[i])[:20]
            dense = {}
            if available(EMBED):
                dense = self.dense(db,rows,query)
                trace["dense"] = True
            fused = {}
            for ranking in (lexical,dense):
                for rank,i in enumerate(ranking,1):
                    fused[i] = fused.get(i,0)+1/(60+rank)
            top = sorted(fused,key=fused.get,reverse=True)[:10]
            if top and rerank and available(RERANK):
                logits = encoder(RERANK)([(query, rows[i]["context"]) for i in top])
                trace["reranked"] = True
                for i,score in zip(top,logits):
                    rows[i]["rerank"] = round(float(score),3)
                top.sort(key=lambda i:rows[i]["rerank"],reverse=True)
            result = []
            for i in top[:5]:
                row = rows[i]
                row.pop("embedding")
                row.pop("context")
                row.update(rrf=round(fused[i],6),cosine=round(dense.get(i,0),4),lexical=round(float(weights[i]),4))
                result.append(row)
            return result,trace
