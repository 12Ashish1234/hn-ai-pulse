import html
import json
import re
from contextlib import nullcontext
from typing import Any

import httpx

from app.config import OLLAMA_BASE_URL, OLLAMA_MODEL

_TAG_RE = re.compile(r"<[^>]+>")


def strip_html(raw_html: str) -> str:
    """Convert HN HTML comment text into clean plain text."""
    if not raw_html:
        return ""
    text = raw_html.replace("<p>", "\n").replace("<br>", "\n")
    text = _TAG_RE.sub("", text)
    return html.unescape(text).strip()


async def check_ollama_status(
    base_url: str = OLLAMA_BASE_URL,
    model: str = OLLAMA_MODEL,
    http_client: httpx.AsyncClient | None = None,
) -> dict[str, Any]:
    """Check whether local Ollama is reachable and if the configured model is available."""
    timeout = httpx.Timeout(2.0, connect=1.0)
    client_cm = nullcontext(http_client) if http_client is not None else httpx.AsyncClient(timeout=timeout)
    try:
        async with client_cm as client:
            resp = await client.get(f"{base_url}/api/tags", timeout=timeout)
            resp.raise_for_status()
            data = resp.json()
            models = [m.get("name", "") for m in data.get("models", []) if isinstance(m, dict)]
            # Match exact name or tag prefix (e.g., gemma4:e2b)
            model_installed = any(
                m == model or m.split(":")[0] == model.split(":")[0] and (":" not in model or m == model)
                for m in models
            )
            return {
                "available": True,
                "model": model,
                "model_installed": model_installed,
                "installed_models": models,
                "base_url": base_url,
                "reason": None
                if model_installed
                else f"Model '{model}' not found in Ollama. Run: ollama pull {model}",
            }
    except (httpx.HTTPError, ValueError) as exc:
        return {
            "available": False,
            "model": model,
            "model_installed": False,
            "installed_models": [],
            "base_url": base_url,
            "reason": f"Ollama is not reachable at {base_url} ({type(exc).__name__})",
        }


async def generate_with_ollama(
    prompt: str,
    system: str,
    base_url: str = OLLAMA_BASE_URL,
    model: str = OLLAMA_MODEL,
    response_format: str | None = None,
    http_client: httpx.AsyncClient | None = None,
) -> str:
    """Call local Ollama /api/generate endpoint."""
    timeout = httpx.Timeout(120.0, connect=3.0)
    payload: dict[str, Any] = {
        "model": model,
        "system": system,
        "prompt": prompt,
        "stream": False,
        "options": {
            "temperature": 0.3,
        },
    }
    if response_format:
        payload["format"] = response_format
    client_cm = nullcontext(http_client) if http_client is not None else httpx.AsyncClient(timeout=timeout)
    async with client_cm as client:
        resp = await client.post(f"{base_url}/api/generate", json=payload, timeout=timeout)
        resp.raise_for_status()
        data = resp.json()
        return (data.get("response") or "").strip()


def _parse_briefing_takeaways(raw_response: str, count: int) -> dict[int, str]:
    """Parse JSON or numbered-list takeaways keyed by 1-based story index."""
    takeaways: dict[int, str] = {}
    try:
        parsed = json.loads(raw_response)
        items = parsed.get("items") if isinstance(parsed, dict) else parsed
        if isinstance(items, list):
            for entry in items:
                if isinstance(entry, dict) and "index" in entry and "takeaway" in entry:
                    idx = int(entry["index"])
                    text = str(entry["takeaway"]).strip()
                    if 1 <= idx <= count and text:
                        takeaways[idx] = text
        if takeaways:
            return takeaways
    except (ValueError, TypeError):
        pass

    # Fallback: parse numbered lines like "1. ..." or "- ..."
    lines = [raw_line.strip() for raw_line in raw_response.splitlines() if raw_line.strip()]
    for pos, line in enumerate(lines, 1):
        match = re.match(r"^(\d+)[.):]\s*(.+)$", line)
        if match:
            idx = int(match.group(1))
            if 1 <= idx <= count:
                takeaways[idx] = match.group(2).strip()
        elif pos <= count and pos not in takeaways:
            takeaways[pos] = re.sub(r"^[-•*]\s*", "", line)
    return takeaways


async def summarize_daily_briefing(
    stories: list[dict[str, Any]],
    base_url: str = OLLAMA_BASE_URL,
    model: str = OLLAMA_MODEL,
    limit: int = 10,
    http_client: httpx.AsyncClient | None = None,
) -> dict[str, Any]:
    """Generate a structured Daily AI Briefing summarizing the top 10 AI stories."""
    top_ai = [s for s in stories if s.get("is_ai_related")][:limit]
    if not top_ai:
        top_ai = stories[:limit]

    lines = []
    for idx, s in enumerate(top_ai, 1):
        lines.append(
            f"{idx}. [{s.get('category')}] {s.get('title')} "
            f"(domain: {s.get('domain')}, {s.get('score')} pts, {s.get('descendants')} comments)"
        )

    system = (
        "You are an insightful AI & Systems engineering editor writing a Daily AI Briefing "
        "for Hacker News readers. Return ONLY valid JSON with key 'items': an array of objects "
        'with {"index": <1-based integer>, "takeaway": "<1-2 crisp sentences explaining what it is and why it matters technically>"}. '
        "Do not use markdown asterisks in 'takeaway'. Cover every numbered story."
    )
    prompt = f"Summarize today's top {len(top_ai)} AI/Systems Hacker News stories:\n\n" + "\n".join(lines)
    raw = await generate_with_ollama(
        prompt=prompt,
        system=system,
        base_url=base_url,
        model=model,
        response_format="json",
        http_client=http_client,
    )
    takeaways = _parse_briefing_takeaways(raw, len(top_ai))

    briefing_items: list[dict[str, Any]] = []
    summary_lines: list[str] = []
    for idx, s in enumerate(top_ai, 1):
        takeaway = (
            takeaways.get(idx) or f"{s.get('category')} story from {s.get('domain')} ({s.get('score')} pts)."
        )
        briefing_items.append(
            {
                "index": idx,
                "id": s.get("id"),
                "title": s.get("title"),
                "url": s.get("url"),
                "hn_url": s.get("hn_url"),
                "domain": s.get("domain"),
                "category": s.get("category"),
                "score": s.get("score"),
                "descendants": s.get("descendants"),
                "takeaway": takeaway,
            }
        )
        summary_lines.append(f"- {s.get('title')}: {takeaway}")

    return {
        "summary": "\n".join(summary_lines),
        "items": briefing_items,
    }


async def summarize_thread(
    story: dict[str, Any],
    comments: list[dict[str, Any]],
    base_url: str = OLLAMA_BASE_URL,
    model: str = OLLAMA_MODEL,
    http_client: httpx.AsyncClient | None = None,
) -> str:
    """Synthesize top 10 comments of a story into key community takeaways."""
    top_comments = comments[:10]
    if not top_comments:
        return "- No substantive comments available yet for this thread."

    formatted_comments = []
    for idx, c in enumerate(top_comments, 1):
        clean_text = strip_html(c.get("text", ""))
        if clean_text:
            formatted_comments.append(f"Comment {idx} (by {c.get('by', 'anon')}): {clean_text[:700]}")

    if not formatted_comments:
        return "- No readable comment text found in the top comments."

    system = (
        "You are a senior engineer distilling a Hacker News discussion thread. "
        "Synthesize the key community takeaways, technical consensus, and notable skepticism/counterpoints "
        "into 3-5 crisp bullet points (starting with '- '). Be objective and specific."
    )
    prompt = f"Story: {story.get('title', 'Untitled')}\n\nTop Comments:\n" + "\n\n".join(formatted_comments)
    return await generate_with_ollama(
        prompt=prompt, system=system, base_url=base_url, model=model, http_client=http_client
    )


async def stream_thread_summary(
    story: dict[str, Any],
    comments: list[dict[str, Any]],
    base_url: str = OLLAMA_BASE_URL,
    model: str = OLLAMA_MODEL,
    http_client: httpx.AsyncClient | None = None,
):
    """Async generator yielding text chunks for a thread TL;DR from Ollama."""
    top_comments = comments[:10]
    if not top_comments:
        yield "- No substantive comments available yet for this thread."
        return

    formatted_comments = []
    for idx, c in enumerate(top_comments, 1):
        clean_text = strip_html(c.get("text", ""))
        if clean_text:
            formatted_comments.append(f"Comment {idx} (by {c.get('by', 'anon')}): {clean_text[:700]}")

    if not formatted_comments:
        yield "- No readable comment text found in the top comments."
        return

    system = (
        "You are a senior engineer distilling a Hacker News discussion thread. "
        "Synthesize the key community takeaways, technical consensus, and notable skepticism/counterpoints "
        "into 3-5 crisp bullet points (starting with '- '). Be objective and specific."
    )
    prompt = f"Story: {story.get('title', 'Untitled')}\n\nTop Comments:\n" + "\n\n".join(formatted_comments)
    payload = {
        "model": model,
        "system": system,
        "prompt": prompt,
        "stream": True,
        "options": {"temperature": 0.3},
    }
    timeout = httpx.Timeout(120.0, connect=3.0)
    client_cm = nullcontext(http_client) if http_client is not None else httpx.AsyncClient(timeout=timeout)
    async with client_cm as client:
        async with client.stream("POST", f"{base_url}/api/generate", json=payload, timeout=timeout) as resp:
            resp.raise_for_status()
            async for line in resp.aiter_lines():
                if not line:
                    continue
                try:
                    chunk = json.loads(line)
                except ValueError:
                    continue
                token = chunk.get("response")
                if token:
                    yield token
                if chunk.get("done"):
                    break
