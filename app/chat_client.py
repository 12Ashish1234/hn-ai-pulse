import json
import re
from contextlib import nullcontext
from typing import Any

import httpx

from app.classifier import extract_domain
from app.config import OLLAMA_BASE_URL, OLLAMA_MODEL
from app.ollama_client import generate_with_ollama

HN_ALGOLIA_SEARCH_URL = "https://hn.algolia.com/api/v1/search"
_STOP_WORDS = {
    "a",
    "an",
    "and",
    "are",
    "about",
    "any",
    "articles",
    "can",
    "could",
    "do",
    "find",
    "for",
    "from",
    "give",
    "hacker",
    "hackernews",
    "have",
    "hn",
    "i",
    "in",
    "is",
    "it",
    "me",
    "more",
    "news",
    "of",
    "on",
    "or",
    "page",
    "please",
    "posts",
    "recent",
    "related",
    "search",
    "show",
    "some",
    "stories",
    "tell",
    "that",
    "the",
    "there",
    "these",
    "this",
    "to",
    "top",
    "want",
    "what",
    "which",
    "with",
    "you",
}


def fallback_keywords(message: str) -> list[str]:
    """Extract simple search keywords when LLM query extraction is unavailable."""
    tokens = re.findall(r"[a-zA-Z0-9.+#_-]{2,}", message.lower())
    filtered = [t for t in tokens if t not in _STOP_WORDS]
    if not filtered:
        return [message.strip()[:80]] if message.strip() else []
    return [" ".join(filtered[:4])]


async def extract_search_queries(
    message: str,
    base_url: str = OLLAMA_BASE_URL,
    model: str = OLLAMA_MODEL,
    http_client: httpx.AsyncClient | None = None,
) -> list[str]:
    """Use Ollama to extract 1-2 focused Hacker News search queries from a user's question."""
    system = (
        "Extract 1 or 2 short Hacker News search queries from the user's message. "
        'Return ONLY valid JSON: {"queries": ["query1", "query2"]}. '
        "Keep each query to 1-4 keywords (no punctuation or filler words)."
    )
    try:
        raw = await generate_with_ollama(
            prompt=message,
            system=system,
            base_url=base_url,
            model=model,
            response_format="json",
            http_client=http_client,
        )
        parsed = json.loads(raw)
        queries = parsed.get("queries") if isinstance(parsed, dict) else None
        if isinstance(queries, list):
            cleaned = [str(q).strip() for q in queries if str(q).strip()][:2]
            if cleaned:
                return cleaned
    except (httpx.HTTPError, ValueError, TypeError):
        pass
    return fallback_keywords(message)


async def search_hn_algolia(
    query: str,
    hits_per_page: int = 10,
    http_client: httpx.AsyncClient | None = None,
) -> list[dict[str, Any]]:
    """Search Hacker News stories via the official HN Algolia Search API."""
    if not query.strip():
        return []
    timeout = httpx.Timeout(8.0, connect=4.0)
    params: dict[str, Any] = {
        "query": query.strip(),
        "tags": "story",
        "hitsPerPage": hits_per_page,
    }
    client_cm = nullcontext(http_client) if http_client is not None else httpx.AsyncClient(timeout=timeout)
    try:
        async with client_cm as client:
            resp = await client.get(HN_ALGOLIA_SEARCH_URL, params=params, timeout=timeout)
            resp.raise_for_status()
            data = resp.json()
    except (httpx.HTTPError, ValueError):
        return []

    results: list[dict[str, Any]] = []
    for hit in data.get("hits", []):
        obj_id = hit.get("objectID")
        title = hit.get("title") or hit.get("story_title")
        if not obj_id or not title:
            continue
        story_id = int(obj_id)
        url = hit.get("url") or f"https://news.ycombinator.com/item?id={story_id}"
        results.append(
            {
                "id": story_id,
                "title": title,
                "url": url,
                "hn_url": f"https://news.ycombinator.com/item?id={story_id}",
                "domain": extract_domain(url),
                "by": hit.get("author") or "unknown",
                "score": int(hit.get("points") or 0),
                "descendants": int(hit.get("num_comments") or 0),
                "time": int(hit.get("created_at_i") or 0),
                "source": "hn_search",
            }
        )
    return results


_BROAD_TERMS = {"ai", "llm", "llms", "ml", "tech", "model", "models"}


def search_cached_stories(
    stories: list[dict[str, Any]], queries: list[str], limit: int = 4
) -> list[dict[str, Any]]:
    """Score and return matching stories from the cached /v0/ stories feed."""
    terms: list[str] = []
    for q in queries:
        terms.extend([t for t in re.findall(r"[a-zA-Z0-9.+#_-]{2,}", q.lower()) if t not in _STOP_WORDS])
    unique_terms = list(dict.fromkeys(terms))
    if not unique_terms:
        return []

    has_specific_terms = any(t not in _BROAD_TERMS for t in unique_terms)
    scored: list[tuple[float, int, dict[str, Any]]] = []
    for s in stories:
        haystack = f"{s.get('title', '')} {s.get('domain', '')} {s.get('category', '')}".lower()
        weight = 0.0
        for t in unique_terms:
            if t in haystack:
                weight += 0.25 if (has_specific_terms and t in _BROAD_TERMS) else 1.0
        if weight >= 1.0:
            scored.append((weight, int(s.get("score") or 0), s))

    scored.sort(key=lambda item: (item[0], item[1]), reverse=True)
    return [
        {
            "id": s["id"],
            "title": s["title"],
            "url": s["url"],
            "hn_url": s["hn_url"],
            "domain": s["domain"],
            "by": s["by"],
            "score": s["score"],
            "descendants": s["descendants"],
            "time": s["time"],
            "source": "frontpage_cache",
        }
        for _, _, s in scored[:limit]
    ]


async def run_hn_chat(
    message: str,
    cached_stories: list[dict[str, Any]],
    history: list[dict[str, str]] | None = None,
    base_url: str = OLLAMA_BASE_URL,
    model: str = OLLAMA_MODEL,
    http_client: httpx.AsyncClient | None = None,
) -> dict[str, Any]:
    """Search HN (cached /v0/ feed + HN Search API) and synthesize a grounded answer via Ollama."""
    queries = await extract_search_queries(message, base_url=base_url, model=model, http_client=http_client)

    local_matches = search_cached_stories(cached_stories, queries, limit=4)
    algolia_batches = []
    for q in queries[:2]:
        algolia_batches.extend(await search_hn_algolia(q, hits_per_page=6, http_client=http_client))

    # Merge and deduplicate while preserving frontpage relevance + Algolia hits
    seen_ids: set[int] = set()
    merged: list[dict[str, Any]] = []
    for item in [*local_matches, *algolia_batches]:
        sid = int(item["id"])
        if sid not in seen_ids:
            seen_ids.add(sid)
            merged.append(item)
        if len(merged) >= 5:
            break

    if not merged:
        context_text = "No matching Hacker News stories were found for those search terms."
    else:
        lines = []
        for idx, s in enumerate(merged, 1):
            lines.append(f"{idx}. {s['title']} ({s['domain']}, {s['score']} pts)")
        context_text = "\n".join(lines)

    history_lines = []
    for turn in (history or [])[-4:]:
        role = "User" if turn.get("role") == "user" else "Assistant"
        content = (turn.get("content") or "").strip()
        if content:
            history_lines.append(f"{role}: {content[:200]}")

    system = (
        "You are Pulse AI in a compact side chat. The matching articles are already shown as clickable cards "
        "below your reply, so DO NOT list, number, or repeat article titles, URLs, or markdown headings. "
        "Write ONLY 2 short sentences (under 45 words total) summarizing the key takeaway across the matched stories."
    )
    prompt_parts = []
    if history_lines:
        prompt_parts.append("Recent conversation:\n" + "\n".join(history_lines))
    prompt_parts.append(f"User question: {message}")
    prompt_parts.append(f"Matched Hacker News Stories:\n{context_text}")

    reply = await generate_with_ollama(
        prompt="\n\n".join(prompt_parts),
        system=system,
        base_url=base_url,
        model=model,
        http_client=http_client,
    )

    return {
        "reply": reply,
        "stories": merged[:5],
        "search_queries": queries,
        "model": model,
    }
