"""Plain-text extraction worker. Never follows links or runs document code."""
import io
import json
import re
import sys


def pages(kind, raw):
    if kind == ".pdf":
        from pypdf import PdfReader
        pdf = PdfReader(io.BytesIO(raw))
        if pdf.is_encrypted or len(pdf.pages) > 400:
            raise ValueError("Unsupported PDF")
        for i, page in enumerate(pdf.pages, 1):
            yield f"Page {i}", page.extract_text()
        return
    text = raw.decode("utf-8-sig")
    if kind in (".html", ".htm"):
        from bs4 import BeautifulSoup
        soup = BeautifulSoup(text, "html.parser")
        for element in soup.find_all(["script", "style", "noscript", "ix:hidden", "ix:header", "template", "head"]):
            element.decompose()
        for block in soup.find_all(["p", "div", "br", "tr", "h1", "h2", "h3", "li"]):
            block.insert_before("\n")
        text = soup.get_text(" ")
    yield "Text", text


def chunks(kind, raw):
    result = []
    for page, text in pages(kind, raw):
        section = ""
        words = []
        for line in text.splitlines()+[""]:
            line = " ".join(line.split())
            heading = re.match(r"^(?:#{1,6}\s|item\s+\d+[a-z]?[.\s])", line, re.I) and len(line)<150
            if not line or heading:
                if words and (heading or len(words)>100):
                    result.append((page+" "+section, " ".join(words)))
                    words = []
                if heading:
                    section = line
            words.extend(line.split())
            while len(words)>=205:
                result.append((page+" "+section, " ".join(words[:205])))
                words = words[175:]
            if len(result)>1200 or any(len(w)>2000 for w in words):
                raise ValueError("Oversized document")
        if words:
            result.append((page+" "+section, " ".join(words)))
    return [(loc.strip(), text) for loc,text in result if re.search(r"\w",text)]


if __name__ == "__main__":
    print(json.dumps(chunks(sys.argv[1], sys.stdin.buffer.read())))
