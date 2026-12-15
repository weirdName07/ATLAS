"""Explicit one-time model setup. Runtime never downloads weights."""
import hashlib
import time
from pathlib import Path
import httpx

MODELS = {
    "bge-small-en-v1.5": "ea104dacec62c0de699686887e3f920caeb4f3e3",
    "bge-reranker-base": "280bcc27a84e0b898c251e06fddb25171bd9b101",
}
BASE = Path(__file__).parent / "data" / "models"


def fetch(client, model, revision):
    folder = BASE / revision
    folder.mkdir(parents=True, exist_ok=True)
    meta = client.get(f"https://huggingface.co/api/models/Xenova/{model}/revision/{revision}?blobs=true").raise_for_status().json()
    for name in ["tokenizer.json", "onnx/model_quantized.onnx"]:
        info = next(i for i in meta["siblings"] if i["rfilename"] == name)
        target = folder / Path(name).name
        tmp = target.with_suffix(".part")
        if target.exists() and target.stat().st_size == info["size"]:
            continue
        url = f"https://huggingface.co/Xenova/{model}/resolve/{revision}/{name}"
        print(model, name, info["size"], flush=True)
        for attempt in range(3):
            try:
                with client.stream("GET", url) as response, tmp.open("wb") as out:
                    response.raise_for_status()
                    digest = hashlib.sha256()
                    for chunk in response.iter_bytes():
                        out.write(chunk)
                        digest.update(chunk)
                if tmp.stat().st_size != info["size"] or ("lfs" in info and digest.hexdigest() != info["lfs"]["sha256"]):
                    raise ValueError("Invalid model download")
                tmp.replace(target)
                break
            except (ValueError, httpx.HTTPError) as exc:
                if attempt == 2:
                    raise RuntimeError(f"Could not download {name}: {type(exc).__name__}") from None
                time.sleep(2**attempt)


if __name__ == "__main__":
    with httpx.Client(follow_redirects=True, timeout=120) as client:
        for model, revision in MODELS.items():
            fetch(client, model, revision)
