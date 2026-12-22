from __future__ import annotations

import asyncio
import html
import re
from contextlib import nullcontext
from html.parser import HTMLParser
from typing import Any, Literal
from urllib.parse import urljoin, urlparse

import httpx

from app.config import OLLAMA_BASE_URL, OLLAMA_MODEL
from app.ollama_client import generate_with_ollama, strip_html
from app.preview_client import _is_safe_public_url

_WS_RE = re.compile(r"\s+")
_AUTHOR_META_RE = re.compile(
    r'<meta[^>]+(?:name=["\']author["\']|property=["\']article:author["\'])[^>]+content=["\']([^"\']+)["\']',
    re.IGNORECASE,
)
_AUTHOR_META_REV_RE = re.compile(
    r'<meta[^>]+content=["\']([^"\']+)["\'][^>]+(?:name=["\']author["\']|property=["\']article:author["\'])',
    re.IGNORECASE,
)
_SKIP_TAGS = {
    "script",
    "style",
    "noscript",
    "svg",
    "nav",
    "header",
    "footer",
    "aside",
    "form",
    "iframe",
    "button",
    "select",
    "textarea",
    "canvas",
}
_VOID_TAGS = {
    "area",
    "base",
    "br",
    "col",
    "embed",
    "hr",
    "img",
    "input",
    "link",
    "meta",
    "param",
    "source",
    "track",
    "wbr",
}
_BLOCK_TAG_MAP = {
    "h1": "h2",
    "h2": "h2",
    "h3": "h3",
    "h4": "h3",
    "p": "p",
    "blockquote": "blockquote",
    "pre": "pre",
    "li": "li",
}
_MAX_BLOCKS = 160
_MAX_CHARS = 24_000
_MAX_REDIRECTS = 3


class _ReadableArticleParser(HTMLParser):
    """Extract clean, structured article blocks from HTML without third-party dependencies."""

    def __init__(self, *, restrict_to_main: bool = False) -> None:
        super().__init__(convert_charrefs=True)
        self.restrict_to_main = restrict_to_main
        self.blocks: list[dict[str, str]] = []
        self._skip_depth = 0
        self._main_depth = 0
        self._tag_stack: list[str] = []
        self._active_tag: str | None = None
        self._buffer: list[str] = []
        self._total_chars = 0

    def handle_starttag(self, tag: str, attrs: list[tuple[str, str | None]]) -> None:
        t = tag.lower()
        if t in _VOID_TAGS:
            if t == "br" and self._active_tag == "pre":
                self._buffer.append("\n")
            return

        if t in _SKIP_TAGS:
            self._skip_depth += 1
            self._tag_stack.append(t)
            return

        if t in {"article", "main"}:
            self._main_depth += 1

        self._tag_stack.append(t)

        if self._skip_depth > 0:
            return
        if self.restrict_to_main and self._main_depth == 0:
            return

        if t in _BLOCK_TAG_MAP and self._active_tag is None:
            self._active_tag = t
            self._buffer = []

    def handle_endtag(self, tag: str) -> None:
        t = tag.lower()
        if t in _VOID_TAGS:
            return

        if self._active_tag == t:
            self._flush_block()

        if self._tag_stack:
            # Pop matching tag if present to stay resilient on malformed HTML
            for idx in range(len(self._tag_stack) - 1, -1, -1):
                if self._tag_stack[idx] == t:
                    popped = self._tag_stack[idx:]
                    del self._tag_stack[idx:]
                    for pt in popped:
                        if pt in _SKIP_TAGS and self._skip_depth > 0:
                            self._skip_depth -= 1
                        if pt in {"article", "main"} and self._main_depth > 0:
                            self._main_depth -= 1
                    break

    def handle_data(self, data: str) -> None:
        if self._skip_depth > 0 or self._active_tag is None:
            return
        if self.restrict_to_main and self._main_depth == 0:
            return
        self._buffer.append(data)

    def _flush_block(self) -> None:
        tag = self._active_tag
        self._active_tag = None
        if not tag or len(self.blocks) >= _MAX_BLOCKS or self._total_chars >= _MAX_CHARS:
            self._buffer = []
            return

        block_type = _BLOCK_TAG_MAP.get(tag, "p")
        raw_text = "".join(self._buffer)
        self._buffer = []

        if block_type == "pre":
            text = raw_text.strip("\r\n")
            if len(text) < 4:
                return
            text = text[:2000]
        else:
            text = _WS_RE.sub(" ", raw_text).strip()
            min_len = 8 if block_type in {"h2", "h3"} else 20
            if block_type == "li":
                min_len = 12
            if len(text) < min_len:
                return

        if self.blocks and self.blocks[-1]["text"] == text:
            return

        self.blocks.append({"type": block_type, "text": text})
        self._total_chars += len(text)

    def close(self) -> None:
        self._flush_block()
        super().close()


def _extract_byline(raw_html: str) -> str | None:
    match = _AUTHOR_META_RE.search(raw_html[:30_000]) or _AUTHOR_META_REV_RE.search(raw_html[:30_000])
    if not match:
        return None
    author = html.unescape(match.group(1)).strip()
    if not author or author.startswith("http"):
        return None
    return author[:80]


def extract_readable_article(raw_html: str) -> dict[str, Any]:
    """Parse an HTML document into readable blocks, word count, reading time, and byline."""
    if not raw_html:
        return {"blocks": [], "word_count": 0, "reading_time_min": 1, "byline": None}

    byline = _extract_byline(raw_html)

    main_parser = _ReadableArticleParser(restrict_to_main=True)
    main_parser.feed(raw_html)
    main_parser.close()

    main_chars = sum(len(b["text"]) for b in main_parser.blocks)
    if main_chars >= 200:
        blocks = main_parser.blocks
    else:
        full_parser = _ReadableArticleParser(restrict_to_main=False)
        full_parser.feed(raw_html)
        full_parser.close()
        blocks = full_parser.blocks

    # Drop leading H1/H2 only? Keep structure intact; count words for reading time
    word_count = sum(len(b["text"].split()) for b in blocks)
    reading_time_min = max(1, round(word_count / 220)) if word_count else 0

    return {
        "blocks": blocks,
        "word_count": word_count,
        "reading_time_min": reading_time_min,
        "byline": byline,
    }


def _blocks_from_hn_text(raw_text: str) -> dict[str, Any]:
    clean = strip_html(raw_text)
    paragraphs = [p.strip() for p in clean.splitlines() if p.strip()]
    blocks = [{"type": "p", "text": p} for p in paragraphs]
    word_count = sum(len(p.split()) for p in paragraphs)
    return {
        "blocks": blocks,
        "word_count": word_count,
        "reading_time_min": max(1, round(word_count / 220)) if word_count else 0,
        "byline": None,
    }


async def _safe_get_html(
    url: str,
    http_client: httpx.AsyncClient | None = None,
) -> tuple[str | None, str | None]:
    """Fetch HTML while validating every redirect hop against the SSRF guard."""
    timeout = httpx.Timeout(8.0, connect=3.5)
    headers = {
        "User-Agent": (
            "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) "
            "AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36"
        ),
        "Accept": "text/html,application/xhtml+xml",
    }
    current_url = url
    client_cm = (
        nullcontext(http_client)
        if http_client is not None
        else httpx.AsyncClient(timeout=timeout, follow_redirects=False)
    )
    try:
        async with client_cm as client:
            for _ in range(_MAX_REDIRECTS + 1):
                is_safe = await asyncio.to_thread(_is_safe_public_url, current_url)
                if not is_safe:
                    return None, "This link cannot be loaded safely in Reader Mode."

                resp = await client.get(
                    current_url,
                    headers=headers,
                    timeout=timeout,
                    follow_redirects=False,
                )
                if resp.status_code in {301, 302, 303, 307, 308}:
                    location = resp.headers.get("location")
                    if not location:
                        return None, "Redirect target was missing."
                    current_url = urljoin(current_url, location)
                    continue

                if resp.status_code >= 400:
                    return None, f"Site returned HTTP {resp.status_code}; open externally to read."

                content_type = resp.headers.get("content-type", "").lower()
                if "pdf" in content_type:
                    return None, "PDF documents open best in your browser viewer."
                if "html" not in content_type and "text" not in content_type:
                    return None, "This link is not a readable web article."

                return resp.text[:350_000], None
        return None, "Too many redirects while loading article."
    except (httpx.HTTPError, ValueError):
        return None, "Could not reach the site to extract article text."


async def fetch_and_extract_article(
    story: dict[str, Any],
    http_client: httpx.AsyncClient | None = None,
) -> dict[str, Any]:
    """Fetch a story and return Reader Mode content blocks and reading metrics."""
    url = story.get("url") or ""
    story_id = story.get("id")
    title = story.get("title") or "Untitled"
    domain = story.get("domain") or "news.ycombinator.com"
    hn_text = story.get("text") or ""

    # Self-posts (Ask HN / Show HN text)
    if hn_text and (not url or url.startswith("https://news.ycombinator.com/item")):
        extracted = _blocks_from_hn_text(hn_text)
        return {
            "story_id": story_id,
            "title": title,
            "url": url,
            "domain": domain,
            "byline": story.get("by"),
            "source": "hn_text",
            "message": None,
            **extracted,
        }

    # Skip PDF / Video links
    lower_path = ""
    try:
        lower_path = urlparse(url).path.lower()
    except ValueError:
        pass
    content_type = story.get("content_type")
    if content_type in {"PDF", "Video"} or lower_path.endswith(".pdf"):
        return {
            "story_id": story_id,
            "title": title,
            "url": url,
            "domain": domain,
            "byline": None,
            "source": "unsupported",
            "blocks": [],
            "word_count": 0,
            "reading_time_min": 0,
            "message": f"{content_type or 'PDF'} links are best viewed externally — click Open Article ↗.",
        }

    raw_html, error_msg = await _safe_get_html(url, http_client=http_client)
    if raw_html is None:
        if hn_text:
            extracted = _blocks_from_hn_text(hn_text)
            return {
                "story_id": story_id,
                "title": title,
                "url": url,
                "domain": domain,
                "byline": story.get("by"),
                "source": "hn_text",
                "message": None,
                **extracted,
            }
        return {
            "story_id": story_id,
            "title": title,
            "url": url,
            "domain": domain,
            "byline": None,
            "source": "unavailable",
            "blocks": [],
            "word_count": 0,
            "reading_time_min": 0,
            "message": error_msg or "Reader Mode could not extract this article.",
        }

    extracted = extract_readable_article(raw_html)
    if not extracted["blocks"]:
        return {
            "story_id": story_id,
            "title": title,
            "url": url,
            "domain": domain,
            "byline": extracted["byline"],
            "source": "unavailable",
            "blocks": [],
            "word_count": 0,
            "reading_time_min": 0,
            "message": "This page appears to be JavaScript-rendered or paywalled — open externally to read.",
        }

    return {
        "story_id": story_id,
        "title": title,
        "url": url,
        "domain": domain,
        "source": "article",
        "message": None,
        **extracted,
    }


async def explain_article(
    article: dict[str, Any],
    mode: Literal["simple", "claims"],
    base_url: str = OLLAMA_BASE_URL,
    model: str = OLLAMA_MODEL,
    http_client: httpx.AsyncClient | None = None,
) -> str:
    """Use Ollama to either explain the article simply or extract key claims & caveats."""
    blocks = article.get("blocks") or []
    joined = "\n\n".join(b.get("text", "") for b in blocks)[:6500]
    if not joined:
        return "No readable article text available to analyze."

    if mode == "simple":
        system = (
            "You are a clear, approachable technical writer. Explain this article simply in "
            "3-4 short plain sentences so a busy developer grasps the core idea immediately. "
            "Avoid buzzwords and fluff."
        )
        prompt = f"Title: {article.get('title', 'Untitled')}\n\nArticle:\n{joined}"
    else:
        system = (
            "You are a skeptical staff engineer reviewing an article. Extract 3-5 concise bullet points "
            "(starting with '- ') covering the article's main claims, supporting evidence, and any "
            "notable caveats or limitations. Stay strictly grounded in the text."
        )
        prompt = f"Title: {article.get('title', 'Untitled')}\n\nArticle:\n{joined}"

    return await generate_with_ollama(
        prompt=prompt,
        system=system,
        base_url=base_url,
        model=model,
        http_client=http_client,
    )
