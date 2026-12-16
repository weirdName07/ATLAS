"""Read a single News Wire story, keeping publisher text separate from instructions."""
import asyncio
import re
from collections import OrderedDict
from urllib.parse import urljoin

import httpx
from bs4 import BeautifulSoup
from starlette.concurrency import run_in_threadpool

from feed_cache import cached
from sources import UA, TLS
from feeds import news

DOMAINS = ("indianexpress.com thehindu.com ndtv.com timesofindia.indiatimes.com "
           "bbc.com bbc.co.uk espn.com upi.com bloomberg.com economictimes.indiatimes.com "
           "cnbc.com marketwatch.com aljazeera.com theguardian.com arstechnica.com "
           "techcrunch.com").split()
STORIES = OrderedDict()
READERS = asyncio.Semaphore(3)
GATE = re.compile(r"subscribe to (?:continue|read|unlock)|sign in to (?:continue|read)|"
                  r"this article is (?:only |available )?for subscribers|verify you are human|"
                  r"enable javascript and cookies|you have reached your (?:free )?article limit",re.I)
NOISE = re.compile(r"^(?:advertisement|also read|read more|related stories|sign up|follow us|"
                   r"subscribe|copyright|recommended stories|click here|download the app)\b",re.I)


def remember(item):
    STORIES[item["id"]] = item
    STORIES.move_to_end(item["id"])
    while len(STORIES)>2000:
        STORIES.popitem(last=False)


async def resolve(key):
    if key not in STORIES:
        await news()
    return STORIES.get(key)


def destination(url):
    target = httpx.URL(url)
    if (target.scheme not in {"http","https"} or target.userinfo or target.port is not None
            or not any(target.host==d or target.host.endswith("."+d) for d in DOMAINS)):
        raise ValueError("Unrecognized publisher")
    return target.copy_with(scheme="https")


async def fetch(url):
    async with READERS, httpx.AsyncClient(verify=TLS,trust_env=False,timeout=9,headers={"User-Agent":UA}) as client:
        for _ in range(4):
            target = destination(url)
            async with client.stream("GET",target) as response:
                if response.is_redirect:
                    url = urljoin(str(target),response.headers["location"])
                    continue
                response.raise_for_status()
                if "html" not in response.headers.get("content-type","").lower():
                    raise ValueError("Non-HTML response")
                body = bytearray()
                async for chunk in response.aiter_bytes(65536):
                    body.extend(chunk)
                    if len(body)>4_000_000:
                        raise ValueError("Page too large")
                return bytes(body)
    raise ValueError("Too many redirects")


def clean(text):
    return " ".join(text.split())


def extract(raw,title):
    soup = BeautifulSoup(raw,"html.parser")
    if soup.select_one(".ArticleBody-meteredPaywallPreview, .paywall-gate, [data-testid='paywall']"):
        return []
    heading = soup.find("h1")
    if heading:
        terms = lambda s:set(re.findall(r"\w{4,}",s.casefold()))
        words = terms(title)
        if len(words)>=3 and not words.intersection(terms(heading.get_text(" "))):
            return []
    for node in soup.select("script,style,nav,aside,form,footer,noscript,iframe,figure,button,"
                            "[hidden],[aria-hidden=true],.related,.advertisement,.newsletter,"
                            "[class*=recommendation],[class*=social-share]"):
        node.decompose()
    for selector in (".articlebodycontent .schemaDiv",".js_tbl_article .LEzX4",
                     '[itemprop="articleBody"]',".article-body",".article__body",".story-content",
                     ".story_details",".entry-content",".artText",".articlecontent",
                     "#story_content","article","main"):
        root = soup.select_one(selector)
        if not root:
            continue
        lines = []
        for br in root.find_all("br"):
            br.replace_with("\n")
        for p in root.select("p,blockquote"):
            if p.name=="blockquote" and p.find("p"):
                continue
            text = clean(p.get_text(" "))
            if GATE.search(text):
                return []
            if len(text)>35 and not NOISE.match(text) and text not in lines:
                lines.append(text)
        if selector==".js_tbl_article .LEzX4" and len(lines)<3:
            lines = [clean(t) for t in root.get_text(" ").splitlines() if len(clean(t))>35 and not NOISE.match(clean(t))]
            if any(GATE.search(t) for t in lines):
                return []
        if len(lines)>=3 and sum(map(len,lines))>=500:
            return lines
    return []


async def read_story(item):
    async def load():
        async with asyncio.timeout(18):
            body = await fetch(item["url"])
            lines = await run_in_threadpool(extract,body,item["title"])
            if not lines:
                raise ValueError("No reliable body")
            return {"paragraphs":lines}
    try:
        page = await cached(("article",item["id"]),900,load)
        if not page["stale"]:
            return page["paragraphs"]
    except (TimeoutError,httpx.InvalidURL,UnicodeError):
        pass
    return []


def passages(lines,question):
    """Preserve the lead and conclusion, then prioritize relevant and contrasting passages."""
    groups = []
    block = ""
    for line in lines:
        while line:
            if len(block)+len(line)>1150 and block:
                groups.append(block)
                block = ""
            block = (block+" "+line[:1150]).strip()
            line = line[1150:]
    if block:
        groups.append(block)
    if len(groups)<=9:
        return list(enumerate(groups,1))
    words = set(re.findall(r"\w{4,}",question.lower()))
    def score(i):
        text = groups[i].lower()
        return (len(words.intersection(re.findall(r"\w+",text)))+
                3*bool(re.search(r"\b(however|although|but|despite|yet|critics|instead|whereas)\b",text))+
                bool(re.search(r"\d|according to|said",text)))
    keep = {0,1,len(groups)//2,len(groups)-2,len(groups)-1}
    keep.update(sorted(set(range(len(groups)))-keep,key=score,reverse=True)[:4])
    return [(i+1,groups[i]) for i in sorted(keep)]
