import asyncio
import html
import ipaddress
import re
import socket
from contextlib import nullcontext
from typing import Any
from urllib.parse import urlparse

import httpx

from app.config import OLLAMA_BASE_URL, OLLAMA_MODEL
from app.ollama_client import check_ollama_status, generate_with_ollama, strip_html

_META_DESC_RE = re.compile(
    r'<meta[^>]+(?:name=["\'](?:description|twitter:description)["\']|property=["\']og:description["\'])[^>]+content=["\']([^"\']+)["\']',
    re.IGNORECASE,
)
_META_DESC_REV_RE = re.compile(
    r'<meta[^>]+content=["\']([^"\']+)["\'][^>]+(?:name=["\'](?:description|twitter:description)["\']|property=["\']og:description["\'])',
    re.IGNORECASE,
)
_SCRIPT_STYLE_RE = re.compile(r"<(script|style|noscript|svg)[^>]*>.*?</\1>", re.IGNORECASE | re.DOTALL)
_P_TAG_RE = re.compile(r"<p[^>]*>(.*?)</p>", re.IGNORECASE | re.DOTALL)
_TAG_RE = re.compile(r"<[^>]+>")
_WS_RE = re.compile(r"\s+")


def extract_article_snippet(raw_html: str) -> tuple[str, str]:
    """Return (meta_description, body_excerpt) from an HTML document."""
    if not raw_html:
        return "", ""

    meta_match = _META_DESC_RE.search(raw_html) or _META_DESC_REV_RE.search(raw_html)
    meta_desc = html.unescape(meta_match.group(1)).strip() if meta_match else ""

    cleaned_html = _SCRIPT_STYLE_RE.sub(" ", raw_html)
    paragraphs = []
    for p_match in _P_TAG_RE.finditer(cleaned_html):
        text = _WS_RE.sub(" ", html.unescape(_TAG_RE.sub(" ", p_match.group(1)))).strip()
        if len(text) >= 40:
            paragraphs.append(text)
        if sum(len(p) for p in paragraphs) >= 1600:
            break

    body_excerpt = "\n".join(paragraphs)[:1600]
    return meta_desc, body_excerpt


def _is_safe_public_url(url: str) -> bool:
    """Validate scheme and ensure resolved host is not loopback/private/link-local (SSRF guard)."""
    try:
        parsed = urlparse(url)
        if parsed.scheme not in {"http", "https"} or not parsed.hostname:
            return False
        hostname = parsed.hostname.lower()
        if hostname in {"localhost", "127.0.0.1", "::1"} or hostname.endswith(".local"):
            return False
        infos = socket.getaddrinfo(hostname, parsed.port or (443 if parsed.scheme == "https" else 80))
        for info in infos:
            ip_str = info[4][0]
            ip = ipaddress.ip_address(ip_str)
            if ip.is_private or ip.is_loopback or ip.is_link_local or ip.is_multicast or ip.is_reserved:
                return False
        return True
    except (OSError, ValueError):
        return False


async def fetch_url_snippet(
    url: str,
    http_client: httpx.AsyncClient | None = None,
) -> tuple[str, str]:
    """Best-effort fetch of an article URL to extract meta description and text excerpt."""
    if not url or url.startswith("https://news.ycombinator.com/item"):
        return "", ""

    is_safe = await asyncio.to_thread(_is_safe_public_url, url)
    if not is_safe:
        return "", ""

    timeout = httpx.Timeout(5.0, connect=3.0)
    headers = {
        "User-Agent": "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36",
        "Accept": "text/html,application/xhtml+xml",
    }
    client_cm = (
        nullcontext(http_client)
        if http_client is not None
        else httpx.AsyncClient(timeout=timeout, follow_redirects=True)
    )
    try:
        async with client_cm as client:
            resp = await client.get(url, headers=headers, timeout=timeout, follow_redirects=True)
            if resp.status_code >= 400:
                return "", ""
            content_type = resp.headers.get("content-type", "")
            if "html" not in content_type and "text" not in content_type:
                return "", ""
            return extract_article_snippet(resp.text[:150_000])
    except (httpx.HTTPError, ValueError):
        return "", ""


async def build_story_preview(
    story: dict[str, Any],
    base_url: str = OLLAMA_BASE_URL,
    model: str = OLLAMA_MODEL,
    http_client: httpx.AsyncClient | None = None,
) -> dict[str, Any]:
    """Generate a brief 2-3 sentence description of a story for quick decision-making."""
    title = story.get("title") or "Untitled"
    url = story.get("url") or ""
    hn_text = strip_html(story.get("text") or "")

    meta_desc, body_excerpt = await fetch_url_snippet(url, http_client=http_client)

    context_parts = []
    if hn_text:
        context_parts.append(f"Author post text: {hn_text[:1200]}")
    if meta_desc:
        context_parts.append(f"Meta description: {meta_desc}")
    if body_excerpt:
        context_parts.append(f"Article excerpt: {body_excerpt}")

    context_blob = "\n\n".join(context_parts).strip()

    status = await check_ollama_status(base_url=base_url, model=model, http_client=http_client)
    if status.get("available") and status.get("model_installed"):
        system = (
            "You are a concise technical editor. Write a 2 to 3 sentence plain-text brief "
            "explaining what this link/post is about and what a reader will learn if they open it. "
            "No bullet points, no markdown headings, no fluff. If only the title is available, "
            "briefly explain the topic clearly without inventing specific claims from the article."
        )
        prompt = f"Title: {title}\nDomain: {story.get('domain', '')}\n\n{context_blob or 'No article body could be fetched; summarize based on the title and domain.'}"
        try:
            brief = await generate_with_ollama(
                prompt=prompt, system=system, base_url=base_url, model=model, http_client=http_client
            )
            if brief:
                return {
                    "story_id": story.get("id"),
                    "summary": brief,
                    "source": "ai",
                    "model": model,
                }
        except (httpx.HTTPError, ValueError):
            pass

    # Fallback when Ollama is offline or unavailable
    fallback = meta_desc or hn_text[:360] or body_excerpt[:360]
    if not fallback:
        fallback = f"Discussion on Hacker News ({story.get('domain', 'external link')}). Click 'Open Article' to read the full piece."
    return {
        "story_id": story.get("id"),
        "summary": fallback,
        "source": "excerpt" if (meta_desc or body_excerpt) else "hn_text",
        "model": None,
    }
