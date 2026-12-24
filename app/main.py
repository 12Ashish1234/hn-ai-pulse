import asyncio
import json
import logging
import os
import time
from contextlib import asynccontextmanager
from datetime import UTC, datetime
from pathlib import Path
from typing import Annotated, Any, Literal

import httpx
from fastapi import FastAPI, HTTPException, Query, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, PlainTextResponse, StreamingResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel

from app.agy_client import AgyError
from app.cache import PulseCache
from app.classifier import (
    CONTENT_TYPES,
    classify_and_rank_story,
    detect_content_type,
    process_stories,
)
from app.config import (
    AGY_MODEL,
    CACHE_TTL_SECONDS,
    DB_PATH,
    DEFAULT_LLM_PROVIDER,
    OLLAMA_BASE_URL,
    OLLAMA_MODEL,
)
from app.hn_client import fetch_story_comments, fetch_top_and_best_stories
from app.llm_provider import (
    ProviderName,
    check_provider_status,
    generate_article_explanation,
    generate_daily_briefing,
    generate_hn_chat,
    generate_thread_summary,
    stream_thread_summary_for_provider,
)
from app.ollama_client import check_ollama_status
from app.preview_client import build_story_preview
from app.reader_client import fetch_and_extract_article

logging.basicConfig(
    level=os.getenv("LOG_LEVEL", "INFO"),
    format="%(asctime)s %(levelname)s %(name)s %(message)s",
)
logger = logging.getLogger("hn_ai_pulse")

STATIC_DIR = Path(__file__).resolve().parent.parent / "static"

ALLOWED_ORIGINS = [
    o.strip()
    for o in os.getenv(
        "ALLOWED_ORIGINS",
        "http://localhost:8000,http://127.0.0.1:8000",
    ).split(",")
    if o.strip()
]


@asynccontextmanager
async def lifespan(application: FastAPI):
    limits = httpx.Limits(max_connections=50, max_keepalive_connections=20)
    async with httpx.AsyncClient(limits=limits, timeout=httpx.Timeout(15.0, connect=5.0)) as client:
        application.state.http_client = client
        logger.info("Shared httpx.AsyncClient pool initialized")
        yield
    logger.info("Shared httpx.AsyncClient pool closed")


app = FastAPI(title="HN AI Pulse", version="0.3.0", lifespan=lifespan)
app.add_middleware(
    CORSMiddleware,
    allow_origins=ALLOWED_ORIGINS,
    allow_methods=["GET", "POST", "DELETE"],
    allow_headers=["Content-Type"],
)


@app.middleware("http")
async def add_security_headers_and_log(request: Request, call_next):
    start = time.perf_counter()
    response = await call_next(request)
    duration_ms = round((time.perf_counter() - start) * 1000, 1)
    response.headers["X-Content-Type-Options"] = "nosniff"
    response.headers["X-Frame-Options"] = "DENY"
    response.headers["Referrer-Policy"] = "strict-origin-when-cross-origin"
    if request.url.path.startswith("/api/"):
        logger.info(
            "%s %s status=%s duration_ms=%s",
            request.method,
            request.url.path,
            response.status_code,
            duration_ms,
        )
    return response


cache = PulseCache(db_path=DB_PATH, ttl_seconds=CACHE_TTL_SECONDS)
_refresh_lock = asyncio.Lock()
_background_tasks: set[asyncio.Task[Any]] = set()

CATEGORIES = [
    "AI & LLMs",
    "Agents & Tooling",
    "Open Weights",
    "Infra & Hardware",
    "All Tech",
    "Saved",
]


class SummarizeRequest(BaseModel):
    mode: Literal["briefing", "thread"]
    story_id: int | None = None
    refresh: bool = False
    model: str | None = None
    provider: ProviderName | None = None


class ChatMessage(BaseModel):
    role: Literal["user", "assistant"]
    content: str


class ChatRequest(BaseModel):
    message: str
    history: list[ChatMessage] = []
    model: str | None = None
    provider: ProviderName | None = None


class ArticleExplainRequest(BaseModel):
    mode: Literal["simple", "claims"]
    model: str | None = None
    provider: ProviderName | None = None
    refresh: bool = False


def _get_http_client() -> httpx.AsyncClient | None:
    return getattr(app.state, "http_client", None)


async def _refresh_stories_in_background() -> None:
    if _refresh_lock.locked():
        return
    async with _refresh_lock:
        try:
            raw_items = await fetch_top_and_best_stories(http_client=_get_http_client())
            processed = process_stories(raw_items)
            cache.record_story_snapshots(processed)
            cache.set("hn_stories_v1", processed)
            cache.index_stories_fts(processed)
            logger.info("Background SWR refresh updated %d stories", len(processed))
        except httpx.HTTPError as exc:
            logger.warning("Background SWR refresh failed: %s", exc)


async def _get_or_fetch_stories(refresh: bool = False) -> tuple[list[dict[str, Any]], float, bool]:
    cache_key = "hn_stories_v1"
    if not refresh:
        cached, updated_at, is_stale = cache.get_with_stale(cache_key)
        if cached is not None and updated_at is not None:
            if is_stale:
                task = asyncio.create_task(_refresh_stories_in_background())
                _background_tasks.add(task)
                task.add_done_callback(_background_tasks.discard)
            return cached, updated_at, True

    async with _refresh_lock:
        raw_items = await fetch_top_and_best_stories(http_client=_get_http_client())
        processed = process_stories(raw_items)
        cache.record_story_snapshots(processed)
        updated_at = cache.set(cache_key, processed)
        cache.index_stories_fts(processed)
        return processed, updated_at, False


def _compute_velocity(
    story: dict[str, Any], snap: dict[str, Any] | None, now: float
) -> tuple[int, bool, int, float]:
    score = int(story.get("score") or 0)
    story_time = int(story.get("time") or 0)
    score_delta = 0
    first_seen_at = float(story_time) if story_time else now
    rate = 0.0

    if snap is not None:
        first_seen_at = float(snap["first_seen_at"])
        score_delta = max(0, score - int(snap["first_score"]))
        delta_hours = (float(snap["last_seen_at"]) - first_seen_at) / 3600.0
        if delta_hours >= 0.15 and score_delta > 0:
            rate = score_delta / delta_hours

    if rate <= 0 and story_time > 0:
        age_hours = max((now - story_time) / 3600.0, 0.25)
        rate = score / age_hours

    points_per_hour = max(0, round(rate))
    is_rising = points_per_hour >= 30 and score >= 15
    return points_per_hour, is_rising, score_delta, first_seen_at


def _resolve_model(requested: str | None) -> str:
    candidate = (requested or "").strip()
    return candidate or OLLAMA_MODEL


def _resolve_provider_and_model(
    requested_provider: ProviderName | None,
    requested_model: str | None,
) -> tuple[ProviderName, str]:
    provider: ProviderName = requested_provider or ("agy" if DEFAULT_LLM_PROVIDER == "agy" else "ollama")
    default_model = AGY_MODEL if provider == "agy" else OLLAMA_MODEL
    model = (requested_model or "").strip() or default_model
    return provider, model


def _provider_cache_tag(provider: ProviderName, model: str) -> str:
    return model if provider == "ollama" else f"agy_{model}"


@app.get("/api/health")
async def health() -> dict[str, str]:
    return {"status": "ok"}


@app.get("/api/stories")
async def get_stories(
    category: str = Query(default="AI & LLMs"),
    sort: Literal["pulse", "top", "discussed", "newest"] = Query(default="pulse"),
    q: str = Query(default=""),
    content_type: str = Query(default="All"),
    unread_only: bool = Query(default=False),
    refresh: bool = Query(default=False),
) -> dict[str, Any]:
    try:
        stories, updated_at, cache_hit = await _get_or_fetch_stories(refresh=refresh)
    except httpx.HTTPError as exc:
        raise HTTPException(status_code=502, detail=f"Failed to fetch from Hacker News API: {exc}") from exc

    bookmark_ids = cache.list_bookmark_ids()
    read_ids = cache.list_read_ids()
    bookmarked_stories = cache.list_bookmarks()
    story_ids = [int(s["id"]) for s in (*stories, *bookmarked_stories) if s.get("id") is not None]
    snapshots = cache.get_story_snapshots(list(dict.fromkeys(story_ids)))
    now = time.time()

    # Compute counts per category
    counts: dict[str, int] = {cat: 0 for cat in CATEGORIES}
    counts["All Tech"] = len(stories)
    counts["Saved"] = len(bookmarked_stories)
    for s in stories:
        for cat in s.get("matched_categories", []):
            if cat in counts:
                counts[cat] += 1

    # Filter by category
    if category == "Saved":
        filtered = [dict(s) for s in bookmarked_stories]
    elif category == "All Tech":
        filtered = [dict(s) for s in stories]
    elif category in CATEGORIES:
        filtered = [
            dict(s)
            for s in stories
            if s.get("category") == category or category in s.get("matched_categories", [])
        ]
    else:
        filtered = [dict(s) for s in stories]

    # Annotate user state, content type, and velocity
    type_counts: dict[str, int] = {ct: 0 for ct in CONTENT_TYPES}
    unread_count = 0
    for s in filtered:
        sid = int(s["id"])
        s["bookmarked"] = sid in bookmark_ids
        s["is_read"] = sid in read_ids
        if not s["is_read"]:
            unread_count += 1
        ctype = s.get("content_type") or detect_content_type(
            s.get("title", ""), s.get("url"), s.get("domain")
        )
        s["content_type"] = ctype
        type_counts[ctype] = type_counts.get(ctype, 0) + 1
        pts_hr, is_rising, score_delta, first_seen_at = _compute_velocity(s, snapshots.get(sid), now)
        s["points_per_hour"] = pts_hr
        s["is_rising"] = is_rising
        s["score_delta"] = score_delta
        s["first_seen_at"] = first_seen_at

    # Filter by content type
    if content_type and content_type != "All":
        filtered = [s for s in filtered if s.get("content_type") == content_type]

    # Filter by unread only
    if unread_only:
        filtered = [s for s in filtered if not s.get("is_read")]

    # Filter by search query (FTS5 with substring fallback)
    query_text = q.strip().lower()
    if query_text:
        fts_ids = set(cache.search_stories_fts(query_text))
        if fts_ids and category != "Saved":
            filtered = [s for s in filtered if int(s["id"]) in fts_ids]
        else:
            filtered = [
                s
                for s in filtered
                if query_text in s.get("title", "").lower()
                or query_text in s.get("domain", "").lower()
                or any(query_text in kw for kw in s.get("matched_keywords", []))
            ]

    # Sort
    if sort == "top":
        filtered.sort(key=lambda s: (s.get("score", 0), s.get("descendants", 0)), reverse=True)
    elif sort == "discussed":
        filtered.sort(key=lambda s: (s.get("descendants", 0), s.get("score", 0)), reverse=True)
    elif sort == "newest":
        filtered.sort(key=lambda s: s.get("time", 0), reverse=True)
    else:
        filtered.sort(key=lambda s: (s.get("pulse_rank", 0), s.get("score", 0)), reverse=True)

    return {
        "stories": filtered,
        "total": len(filtered),
        "cached_at": updated_at,
        "cache_hit": cache_hit,
        "category_counts": counts,
        "content_type_counts": type_counts,
        "unread_count": unread_count,
    }


@app.get("/api/item/{item_id}/comments")
async def get_item_comments(
    item_id: int,
    refresh: bool = Query(default=False),
) -> dict[str, Any]:
    cache_key = f"hn_comments_{item_id}_v1"
    if not refresh:
        cached, updated_at = cache.get(cache_key)
        if cached is not None and updated_at is not None:
            return {**cached, "cached_at": updated_at, "cache_hit": True}

    try:
        data = await fetch_story_comments(item_id, http_client=_get_http_client())
    except httpx.HTTPError as exc:
        raise HTTPException(status_code=502, detail=f"Failed to fetch comments from HN API: {exc}") from exc

    if data.get("story") is None:
        raise HTTPException(status_code=404, detail=f"Story {item_id} not found")

    enriched_story = classify_and_rank_story(data["story"])
    payload = {
        "story": enriched_story,
        "comments": data["comments"],
    }
    updated_at = cache.set(cache_key, payload)
    return {**payload, "cached_at": updated_at, "cache_hit": False}


@app.get("/api/item/{item_id}/preview")
async def get_item_preview(
    item_id: int,
    refresh: bool = Query(default=False),
    model: str | None = Query(default=None),
) -> dict[str, Any]:
    active_model = _resolve_model(model)
    cache_key = f"hn_preview_{item_id}_{active_model}_v1"
    if not refresh:
        cached, updated_at = cache.get(cache_key)
        if cached is not None and updated_at is not None:
            return {**cached, "cached_at": updated_at, "cache_hit": True}

    stories, _, _ = await _get_or_fetch_stories(refresh=False)
    story = next((s for s in stories if s.get("id") == item_id), None)
    if story is None:
        comments_resp = await get_item_comments(item_id, refresh=False)
        story = comments_resp["story"]

    preview = await build_story_preview(
        story, base_url=OLLAMA_BASE_URL, model=active_model, http_client=_get_http_client()
    )
    updated_at = cache.set(cache_key, preview)
    return {**preview, "cached_at": updated_at, "cache_hit": False}


@app.get("/api/item/{item_id}/article")
async def get_item_article(
    item_id: int,
    refresh: bool = Query(default=False),
) -> dict[str, Any]:
    """Extract clean Reader Mode text blocks and reading time for a story."""
    cache_key = f"hn_article_{item_id}_v1"
    if not refresh:
        cached, updated_at = cache.get(cache_key)
        if cached is not None and updated_at is not None:
            return {**cached, "cached_at": updated_at, "cache_hit": True}

    stories, _, _ = await _get_or_fetch_stories(refresh=False)
    story = next((s for s in stories if s.get("id") == item_id), None)
    if story is None:
        comments_resp = await get_item_comments(item_id, refresh=False)
        story = comments_resp["story"]

    article = await fetch_and_extract_article(story, http_client=_get_http_client())
    updated_at = cache.set(cache_key, article)
    return {**article, "cached_at": updated_at, "cache_hit": False}


@app.post("/api/item/{item_id}/article/explain")
async def explain_item_article(item_id: int, req: ArticleExplainRequest) -> dict[str, Any]:
    """Explain an article simply or list key claims & caveats using the selected LLM provider."""
    provider, active_model = _resolve_provider_and_model(req.provider, req.model)
    http_client = _get_http_client()
    status = await _check_active_status(provider, active_model, http_client=http_client)
    if not status["available"]:
        raise HTTPException(status_code=503, detail=status["reason"] or f"{provider} is unavailable")

    cache_key = f"hn_article_ai_{item_id}_{req.mode}_{_provider_cache_tag(provider, active_model)}_v1"
    if not req.refresh:
        cached, updated_at = cache.get(cache_key)
        if cached is not None and updated_at is not None:
            return {**cached, "cached_at": updated_at, "cache_hit": True}

    article = await get_item_article(item_id, refresh=False)
    if not article.get("blocks"):
        raise HTTPException(
            status_code=422,
            detail=article.get("message") or "No readable article text available to analyze.",
        )

    try:
        analysis = await generate_article_explanation(
            article,
            mode=req.mode,
            provider=provider,
            model=active_model,
            http_client=http_client,
        )
    except (httpx.HTTPError, AgyError) as exc:
        raise HTTPException(status_code=502, detail=_format_llm_error(exc)) from exc

    payload = {
        "story_id": item_id,
        "mode": req.mode,
        "provider": provider,
        "model": active_model,
        "analysis": analysis,
    }
    updated_at = cache.set(cache_key, payload)
    return {**payload, "cached_at": updated_at, "cache_hit": False}


# --- Bookmarks & Read State ---
@app.post("/api/bookmarks/{story_id}")
async def add_bookmark(story_id: int) -> dict[str, Any]:
    stories, _, _ = await _get_or_fetch_stories(refresh=False)
    story = next((s for s in stories if s.get("id") == story_id), None)
    if story is None:
        comments_resp = await get_item_comments(story_id, refresh=False)
        story = comments_resp["story"]
    cache.add_bookmark(story)
    return {"status": "bookmarked", "story_id": story_id}


@app.delete("/api/bookmarks/{story_id}")
async def remove_bookmark(story_id: int) -> dict[str, Any]:
    cache.remove_bookmark(story_id)
    return {"status": "removed", "story_id": story_id}


@app.get("/api/bookmarks/export")
async def export_bookmarks() -> PlainTextResponse:
    bookmarks = cache.list_bookmarks()
    lines = ["# HN AI Pulse — Saved Stories\n"]
    if not bookmarks:
        lines.append("_No saved stories yet._\n")
    else:
        for idx, s in enumerate(bookmarks, 1):
            lines.append(
                f"{idx}. **[{s.get('title')}]({s.get('url')})** "
                f"({s.get('category')} • {s.get('domain')} • ▲ {s.get('score')} • "
                f"[HN Thread]({s.get('hn_url')}))"
            )
    return PlainTextResponse(
        "\n".join(lines),
        headers={"Content-Disposition": 'attachment; filename="hn-ai-pulse-saved.md"'},
    )


@app.post("/api/read/{story_id}")
async def mark_story_read(story_id: int) -> dict[str, Any]:
    cache.mark_read(story_id)
    return {"status": "read", "story_id": story_id}


# --- LLM Providers (Ollama + Antigravity CLI) & Summaries ---
async def _check_active_status(
    provider: ProviderName,
    model: str,
    *,
    http_client: httpx.AsyncClient | None = None,
    refresh: bool = False,
) -> dict[str, Any]:
    if provider == "ollama":
        status = await check_ollama_status(base_url=OLLAMA_BASE_URL, model=model, http_client=http_client)
        return {"provider": "ollama", "quota": None, **status}
    return await check_provider_status(provider, model=model, http_client=http_client, refresh=refresh)


@app.get("/api/llm/status")
async def llm_status(
    provider: Annotated[ProviderName | None, Query()] = None,
    model: str | None = Query(default=None),
    refresh: bool = Query(default=False),
) -> dict[str, Any]:
    active_provider, active_model = _resolve_provider_and_model(provider, model)
    status = await _check_active_status(
        active_provider, active_model, http_client=_get_http_client(), refresh=refresh
    )
    return {**status, "default_provider": DEFAULT_LLM_PROVIDER}


@app.get("/api/ollama/status")
async def ollama_status(model: str | None = Query(default=None)) -> dict[str, Any]:
    active_model = _resolve_model(model)
    return await check_ollama_status(
        base_url=OLLAMA_BASE_URL, model=active_model, http_client=_get_http_client()
    )


def _format_llm_error(exc: httpx.HTTPError | AgyError) -> str:
    if isinstance(exc, AgyError):
        return str(exc)
    if isinstance(exc, httpx.HTTPStatusError):
        try:
            err_msg = exc.response.json().get("error")
            if err_msg:
                return f"Ollama error ({exc.response.status_code}): {err_msg}"
        except ValueError:
            pass
    return f"Ollama generation failed: {exc}"


@app.get("/api/briefings/history")
async def get_briefings_history() -> dict[str, Any]:
    return {"history": cache.list_briefing_history(limit=15)}


@app.post("/api/summarize")
async def summarize(req: SummarizeRequest) -> dict[str, Any]:
    provider, active_model = _resolve_provider_and_model(req.provider, req.model)
    http_client = _get_http_client()
    status = await _check_active_status(provider, active_model, http_client=http_client)
    if not status["available"]:
        raise HTTPException(status_code=503, detail=status["reason"] or f"{provider} is unavailable")

    cache_tag = _provider_cache_tag(provider, active_model)

    if req.mode == "briefing":
        cache_key = f"summary_briefing_{cache_tag}_v2"
        if not req.refresh:
            cached, updated_at = cache.get(cache_key)
            if cached is not None:
                return {**cached, "cached_at": updated_at, "cache_hit": True}

        stories, _, _ = await _get_or_fetch_stories(refresh=False)
        try:
            briefing = await generate_daily_briefing(
                stories,
                provider=provider,
                model=active_model,
                limit=10,
                http_client=http_client,
            )
        except (httpx.HTTPError, AgyError) as exc:
            raise HTTPException(status_code=502, detail=_format_llm_error(exc)) from exc

        payload = {
            "mode": "briefing",
            "provider": provider,
            "model": active_model,
            "summary": briefing["summary"],
            "items": briefing["items"],
        }
        updated_at = cache.set(cache_key, payload)
        date_str = datetime.now(UTC).strftime("%Y-%m-%d %H:%M UTC")
        history_label = active_model if provider == "ollama" else f"agy:{active_model}"
        cache.save_briefing_history(date_str=date_str, model=history_label, payload=payload)
        return {**payload, "cached_at": updated_at, "cache_hit": False}

    # Thread summarization
    if req.story_id is None:
        raise HTTPException(status_code=400, detail="story_id is required for thread mode")

    cache_key = f"summary_thread_{req.story_id}_{cache_tag}_v1"
    if not req.refresh:
        cached, updated_at = cache.get(cache_key)
        if cached is not None:
            return {**cached, "cached_at": updated_at, "cache_hit": True}

    comments_resp = await get_item_comments(req.story_id, refresh=False)
    try:
        summary_text = await generate_thread_summary(
            comments_resp["story"],
            comments_resp["comments"],
            provider=provider,
            model=active_model,
            http_client=http_client,
        )
    except (httpx.HTTPError, AgyError) as exc:
        raise HTTPException(status_code=502, detail=_format_llm_error(exc)) from exc

    payload = {
        "mode": "thread",
        "story_id": req.story_id,
        "provider": provider,
        "model": active_model,
        "summary": summary_text,
    }
    updated_at = cache.set(cache_key, payload)
    return {**payload, "cached_at": updated_at, "cache_hit": False}


@app.post("/api/summarize/stream")
async def summarize_stream(req: SummarizeRequest) -> StreamingResponse:
    """Stream thread TL;DR tokens via Server-Sent Events (SSE)."""
    if req.mode != "thread" or req.story_id is None:
        raise HTTPException(status_code=400, detail="Streaming is supported for thread mode with story_id")

    provider, active_model = _resolve_provider_and_model(req.provider, req.model)
    http_client = _get_http_client()
    status = await _check_active_status(provider, active_model, http_client=http_client)
    if not status["available"]:
        raise HTTPException(status_code=503, detail=status["reason"] or f"{provider} is unavailable")

    cache_key = f"summary_thread_{req.story_id}_{_provider_cache_tag(provider, active_model)}_v1"
    if not req.refresh:
        cached, _ = cache.get(cache_key)
        if cached is not None:

            async def cached_stream():
                yield f"data: {json.dumps({'token': cached['summary'], 'done': True, 'provider': provider, 'model': active_model})}\n\n"

            return StreamingResponse(cached_stream(), media_type="text/event-stream")

    comments_resp = await get_item_comments(req.story_id, refresh=False)

    async def event_generator():
        chunks: list[str] = []
        try:
            async for token in stream_thread_summary_for_provider(
                comments_resp["story"],
                comments_resp["comments"],
                provider=provider,
                model=active_model,
                http_client=http_client,
            ):
                chunks.append(token)
                yield f"data: {json.dumps({'token': token, 'done': False})}\n\n"
            full_text = "".join(chunks).strip()
            cache.set(
                cache_key,
                {
                    "mode": "thread",
                    "story_id": req.story_id,
                    "provider": provider,
                    "model": active_model,
                    "summary": full_text,
                },
            )
            yield f"data: {json.dumps({'done': True, 'provider': provider, 'model': active_model})}\n\n"
        except (httpx.HTTPError, AgyError) as exc:
            yield f"data: {json.dumps({'error': _format_llm_error(exc), 'done': True})}\n\n"

    return StreamingResponse(event_generator(), media_type="text/event-stream")


@app.post("/api/chat")
async def chat_with_hn(req: ChatRequest) -> dict[str, Any]:
    """Search Hacker News stories and answer the user's query using the selected LLM provider."""
    user_msg = req.message.strip()
    if not user_msg:
        raise HTTPException(status_code=400, detail="Message cannot be empty")

    provider, active_model = _resolve_provider_and_model(req.provider, req.model)
    http_client = _get_http_client()
    status = await _check_active_status(provider, active_model, http_client=http_client)
    if not status["available"]:
        raise HTTPException(status_code=503, detail=status["reason"] or f"{provider} is unavailable")

    stories, _, _ = await _get_or_fetch_stories(refresh=False)
    try:
        return await generate_hn_chat(
            message=user_msg,
            cached_stories=stories,
            history=[m.model_dump() for m in req.history],
            provider=provider,
            model=active_model,
            http_client=http_client,
        )
    except (httpx.HTTPError, AgyError) as exc:
        raise HTTPException(status_code=502, detail=_format_llm_error(exc)) from exc


if STATIC_DIR.exists():
    app.mount("/static", StaticFiles(directory=str(STATIC_DIR)), name="static")


@app.get("/")
async def index() -> FileResponse:
    index_file = STATIC_DIR / "index.html"
    if not index_file.exists():
        raise HTTPException(status_code=404, detail="Frontend not found")
    return FileResponse(index_file)
