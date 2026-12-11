import asyncio
import json
import logging
import os
import time
from contextlib import asynccontextmanager
from datetime import UTC, datetime
from pathlib import Path
from typing import Any, Literal

import httpx
from fastapi import FastAPI, HTTPException, Query, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, PlainTextResponse, StreamingResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel

from app.cache import PulseCache
from app.chat_client import run_hn_chat
from app.classifier import classify_and_rank_story, process_stories
from app.config import CACHE_TTL_SECONDS, DB_PATH, OLLAMA_BASE_URL, OLLAMA_MODEL
from app.hn_client import fetch_story_comments, fetch_top_and_best_stories
from app.ollama_client import (
    check_ollama_status,
    stream_thread_summary,
    summarize_daily_briefing,
    summarize_thread,
)
from app.preview_client import build_story_preview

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
        logger.info("%s %s status=%s duration_ms=%s", request.method, request.url.path, response.status_code, duration_ms)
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


class ChatMessage(BaseModel):
    role: Literal["user", "assistant"]
    content: str


class ChatRequest(BaseModel):
    message: str
    history: list[ChatMessage] = []
    model: str | None = None


def _get_http_client() -> httpx.AsyncClient | None:
    return getattr(app.state, "http_client", None)


async def _refresh_stories_in_background() -> None:
    if _refresh_lock.locked():
        return
    async with _refresh_lock:
        try:
            raw_items = await fetch_top_and_best_stories(http_client=_get_http_client())
            processed = process_stories(raw_items)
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
        updated_at = cache.set(cache_key, processed)
        cache.index_stories_fts(processed)
        return processed, updated_at, False


def _resolve_model(requested: str | None) -> str:
    candidate = (requested or "").strip()
    return candidate or OLLAMA_MODEL


@app.get("/api/health")
async def health() -> dict[str, str]:
    return {"status": "ok"}


@app.get("/api/stories")
async def get_stories(
    category: str = Query(default="AI & LLMs"),
    sort: Literal["pulse", "top", "discussed", "newest"] = Query(default="pulse"),
    q: str = Query(default=""),
    refresh: bool = Query(default=False),
) -> dict[str, Any]:
    try:
        stories, updated_at, cache_hit = await _get_or_fetch_stories(refresh=refresh)
    except httpx.HTTPError as exc:
        raise HTTPException(status_code=502, detail=f"Failed to fetch from Hacker News API: {exc}") from exc

    bookmark_ids = cache.list_bookmark_ids()
    read_ids = cache.list_read_ids()
    bookmarked_stories = cache.list_bookmarks()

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

    # Annotate user state
    for s in filtered:
        sid = int(s["id"])
        s["bookmarked"] = sid in bookmark_ids
        s["is_read"] = sid in read_ids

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


# --- Ollama & Summaries ---
@app.get("/api/ollama/status")
async def ollama_status(model: str | None = Query(default=None)) -> dict[str, Any]:
    active_model = _resolve_model(model)
    return await check_ollama_status(
        base_url=OLLAMA_BASE_URL, model=active_model, http_client=_get_http_client()
    )


def _format_ollama_error(exc: httpx.HTTPError) -> str:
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
    active_model = _resolve_model(req.model)
    http_client = _get_http_client()
    status = await check_ollama_status(
        base_url=OLLAMA_BASE_URL, model=active_model, http_client=http_client
    )
    if not status["available"]:
        raise HTTPException(status_code=503, detail=status["reason"] or "Ollama is unavailable")

    if req.mode == "briefing":
        cache_key = f"summary_briefing_{active_model}_v2"
        if not req.refresh:
            cached, updated_at = cache.get(cache_key)
            if cached is not None:
                return {**cached, "cached_at": updated_at, "cache_hit": True}

        stories, _, _ = await _get_or_fetch_stories(refresh=False)
        try:
            briefing = await summarize_daily_briefing(
                stories, base_url=OLLAMA_BASE_URL, model=active_model, limit=10, http_client=http_client
            )
        except httpx.HTTPError as exc:
            raise HTTPException(status_code=502, detail=_format_ollama_error(exc)) from exc

        payload = {
            "mode": "briefing",
            "model": active_model,
            "summary": briefing["summary"],
            "items": briefing["items"],
        }
        updated_at = cache.set(cache_key, payload)
        date_str = datetime.now(UTC).strftime("%Y-%m-%d %H:%M UTC")
        cache.save_briefing_history(date_str=date_str, model=active_model, payload=payload)
        return {**payload, "cached_at": updated_at, "cache_hit": False}

    # Thread summarization
    if req.story_id is None:
        raise HTTPException(status_code=400, detail="story_id is required for thread mode")

    cache_key = f"summary_thread_{req.story_id}_{active_model}_v1"
    if not req.refresh:
        cached, updated_at = cache.get(cache_key)
        if cached is not None:
            return {**cached, "cached_at": updated_at, "cache_hit": True}

    comments_resp = await get_item_comments(req.story_id, refresh=False)
    try:
        summary_text = await summarize_thread(
            comments_resp["story"],
            comments_resp["comments"],
            base_url=OLLAMA_BASE_URL,
            model=active_model,
            http_client=http_client,
        )
    except httpx.HTTPError as exc:
        raise HTTPException(status_code=502, detail=_format_ollama_error(exc)) from exc

    payload = {
        "mode": "thread",
        "story_id": req.story_id,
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

    active_model = _resolve_model(req.model)
    http_client = _get_http_client()
    status = await check_ollama_status(
        base_url=OLLAMA_BASE_URL, model=active_model, http_client=http_client
    )
    if not status["available"]:
        raise HTTPException(status_code=503, detail=status["reason"] or "Ollama is unavailable")

    cache_key = f"summary_thread_{req.story_id}_{active_model}_v1"
    if not req.refresh:
        cached, _ = cache.get(cache_key)
        if cached is not None:
            async def cached_stream():
                yield f"data: {json.dumps({'token': cached['summary'], 'done': True, 'model': active_model})}\n\n"
            return StreamingResponse(cached_stream(), media_type="text/event-stream")

    comments_resp = await get_item_comments(req.story_id, refresh=False)

    async def event_generator():
        chunks: list[str] = []
        try:
            async for token in stream_thread_summary(
                comments_resp["story"],
                comments_resp["comments"],
                base_url=OLLAMA_BASE_URL,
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
                    "model": active_model,
                    "summary": full_text,
                },
            )
            yield f"data: {json.dumps({'done': True, 'model': active_model})}\n\n"
        except httpx.HTTPError as exc:
            yield f"data: {json.dumps({'error': _format_ollama_error(exc), 'done': True})}\n\n"

    return StreamingResponse(event_generator(), media_type="text/event-stream")


@app.post("/api/chat")
async def chat_with_hn(req: ChatRequest) -> dict[str, Any]:
    """Search Hacker News stories and answer the user's query using Ollama."""
    user_msg = req.message.strip()
    if not user_msg:
        raise HTTPException(status_code=400, detail="Message cannot be empty")

    active_model = _resolve_model(req.model)
    http_client = _get_http_client()
    status = await check_ollama_status(
        base_url=OLLAMA_BASE_URL, model=active_model, http_client=http_client
    )
    if not status["available"]:
        raise HTTPException(status_code=503, detail=status["reason"] or "Ollama is unavailable")

    stories, _, _ = await _get_or_fetch_stories(refresh=False)
    try:
        return await run_hn_chat(
            message=user_msg,
            cached_stories=stories,
            history=[m.model_dump() for m in req.history],
            base_url=OLLAMA_BASE_URL,
            model=active_model,
            http_client=http_client,
        )
    except httpx.HTTPError as exc:
        raise HTTPException(status_code=502, detail=_format_ollama_error(exc)) from exc


if STATIC_DIR.exists():
    app.mount("/static", StaticFiles(directory=str(STATIC_DIR)), name="static")


@app.get("/")
async def index() -> FileResponse:
    index_file = STATIC_DIR / "index.html"
    if not index_file.exists():
        raise HTTPException(status_code=404, detail="Frontend not found")
    return FileResponse(index_file)
