from __future__ import annotations

import json
from collections.abc import AsyncIterator
from typing import Any, Literal

import httpx

from app.agy_client import check_agy_status, generate_with_agy, stream_with_agy
from app.chat_client import fallback_keywords, run_hn_chat, search_cached_stories, search_hn_algolia
from app.config import AGY_MODEL, OLLAMA_BASE_URL, OLLAMA_MODEL
from app.ollama_client import (
    _parse_briefing_takeaways,
    check_ollama_status,
    stream_thread_summary,
    strip_html,
    summarize_daily_briefing,
    summarize_thread,
)
from app.reader_client import explain_article

ProviderName = Literal["ollama", "agy"]

_BRIEFING_JSON_SCHEMA = json.dumps(
    {
        "type": "object",
        "properties": {
            "items": {
                "type": "array",
                "items": {
                    "type": "object",
                    "properties": {
                        "index": {"type": "integer"},
                        "takeaway": {"type": "string"},
                    },
                    "required": ["index", "takeaway"],
                },
            }
        },
        "required": ["items"],
    }
)


async def check_provider_status(
    provider: ProviderName,
    model: str | None = None,
    *,
    http_client: httpx.AsyncClient | None = None,
    refresh: bool = False,
) -> dict[str, Any]:
    if provider == "agy":
        active_model = (model or "").strip() or AGY_MODEL
        return await check_agy_status(model=active_model, refresh=refresh)

    active_model = (model or "").strip() or OLLAMA_MODEL
    status = await check_ollama_status(
        base_url=OLLAMA_BASE_URL, model=active_model, http_client=http_client
    )
    return {"provider": "ollama", "quota": None, **status}


def _format_thread_prompt(story: dict[str, Any], comments: list[dict[str, Any]]) -> tuple[str, str] | None:
    top_comments = comments[:10]
    formatted_comments = []
    for idx, c in enumerate(top_comments, 1):
        clean_text = strip_html(c.get("text", ""))
        if clean_text:
            formatted_comments.append(f"Comment {idx} (by {c.get('by', 'anon')}): {clean_text[:700]}")

    if not formatted_comments:
        return None

    system = (
        "You are a senior engineer distilling a Hacker News discussion thread. "
        "Synthesize the key community takeaways, technical consensus, and notable skepticism/counterpoints "
        "into 3-5 crisp bullet points (starting with '- '). Be objective and specific."
    )
    prompt = f"Story: {story.get('title', 'Untitled')}\n\nTop Comments:\n" + "\n\n".join(formatted_comments)
    return system, prompt


async def generate_daily_briefing(
    stories: list[dict[str, Any]],
    *,
    provider: ProviderName,
    model: str,
    limit: int = 10,
    http_client: httpx.AsyncClient | None = None,
) -> dict[str, Any]:
    if provider == "ollama":
        return await summarize_daily_briefing(
            stories,
            base_url=OLLAMA_BASE_URL,
            model=model,
            limit=limit,
            http_client=http_client,
        )

    top_ai = [s for s in stories if s.get("is_ai_related")][:limit]
    if not top_ai:
        top_ai = stories[:limit]

    lines = [
        f"{idx}. [{s.get('category')}] {s.get('title')} "
        f"(domain: {s.get('domain')}, {s.get('score')} pts, {s.get('descendants')} comments)"
        for idx, s in enumerate(top_ai, 1)
    ]
    system = (
        "You are an insightful AI & Systems engineering editor writing a Daily AI Briefing "
        "for Hacker News readers. Return valid JSON matching the schema with an 'items' array "
        "of 1-based index and concise 1-2 sentence technical takeaway. No markdown asterisks."
    )
    prompt = f"Summarize today's top {len(top_ai)} AI/Systems Hacker News stories:\n\n" + "\n".join(lines)
    raw = await generate_with_agy(
        prompt=prompt,
        system=system,
        model=model,
        json_schema=_BRIEFING_JSON_SCHEMA,
    )
    takeaways = _parse_briefing_takeaways(raw, len(top_ai))

    briefing_items: list[dict[str, Any]] = []
    summary_lines: list[str] = []
    for idx, s in enumerate(top_ai, 1):
        takeaway = (
            takeaways.get(idx)
            or f"{s.get('category')} story from {s.get('domain')} ({s.get('score')} pts)."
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

    return {"summary": "\n".join(summary_lines), "items": briefing_items}


async def generate_thread_summary(
    story: dict[str, Any],
    comments: list[dict[str, Any]],
    *,
    provider: ProviderName,
    model: str,
    http_client: httpx.AsyncClient | None = None,
) -> str:
    if provider == "ollama":
        return await summarize_thread(
            story, comments, base_url=OLLAMA_BASE_URL, model=model, http_client=http_client
        )

    built = _format_thread_prompt(story, comments)
    if built is None:
        return "- No substantive comments available yet for this thread."
    system, prompt = built
    return await generate_with_agy(prompt=prompt, system=system, model=model)


async def stream_thread_summary_for_provider(
    story: dict[str, Any],
    comments: list[dict[str, Any]],
    *,
    provider: ProviderName,
    model: str,
    http_client: httpx.AsyncClient | None = None,
) -> AsyncIterator[str]:
    if provider == "ollama":
        async for token in stream_thread_summary(
            story, comments, base_url=OLLAMA_BASE_URL, model=model, http_client=http_client
        ):
            yield token
        return

    built = _format_thread_prompt(story, comments)
    if built is None:
        yield "- No substantive comments available yet for this thread."
        return
    system, prompt = built
    async for token in stream_with_agy(prompt=prompt, system=system, model=model):
        yield token


async def generate_article_explanation(
    article: dict[str, Any],
    *,
    mode: Literal["simple", "claims"],
    provider: ProviderName,
    model: str,
    http_client: httpx.AsyncClient | None = None,
) -> str:
    if provider == "ollama":
        return await explain_article(
            article, mode=mode, base_url=OLLAMA_BASE_URL, model=model, http_client=http_client
        )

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
    else:
        system = (
            "You are a skeptical staff engineer reviewing an article. Extract 3-5 concise bullet points "
            "(starting with '- ') covering the article's main claims, supporting evidence, and any "
            "notable caveats or limitations. Stay strictly grounded in the text."
        )
    prompt = f"Title: {article.get('title', 'Untitled')}\n\nArticle:\n{joined}"
    return await generate_with_agy(prompt=prompt, system=system, model=model)


async def generate_hn_chat(
    message: str,
    cached_stories: list[dict[str, Any]],
    *,
    provider: ProviderName,
    model: str,
    history: list[dict[str, str]] | None = None,
    http_client: httpx.AsyncClient | None = None,
) -> dict[str, Any]:
    if provider == "ollama":
        result = await run_hn_chat(
            message=message,
            cached_stories=cached_stories,
            history=history,
            base_url=OLLAMA_BASE_URL,
            model=model,
            http_client=http_client,
        )
        return {"provider": "ollama", **result}

    # Hybrid optimization: skip extra LLM query-extraction call on `agy` to halve Pro quota usage!
    queries = fallback_keywords(message)
    local_matches = search_cached_stories(cached_stories, queries, limit=4)
    algolia_batches = []
    for q in queries[:2]:
        algolia_batches.extend(await search_hn_algolia(q, hits_per_page=6, http_client=http_client))

    seen_ids: set[int] = set()
    merged: list[dict[str, Any]] = []
    for item in [*local_matches, *algolia_batches]:
        sid = int(item["id"])
        if sid not in seen_ids:
            seen_ids.add(sid)
            merged.append(item)
        if len(merged) >= 5:
            break

    context_text = (
        "No matching Hacker News stories were found for those search terms."
        if not merged
        else "\n".join(
            f"{idx}. {s['title']} ({s['domain']}, {s['score']} pts)" for idx, s in enumerate(merged, 1)
        )
    )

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

    reply = await generate_with_agy(prompt="\n\n".join(prompt_parts), system=system, model=model)
    return {
        "provider": "agy",
        "reply": reply,
        "stories": merged[:5],
        "search_queries": queries,
        "model": model,
    }
