import asyncio
from contextlib import nullcontext
from typing import Any

import httpx

from app.config import HN_API_BASE, MAX_STORIES_TO_FETCH


async def _fetch_json(
    client: httpx.AsyncClient,
    url: str,
    semaphore: asyncio.Semaphore | None = None,
) -> Any:
    if semaphore is not None:
        async with semaphore:
            resp = await client.get(url)
    else:
        resp = await client.get(url)
    resp.raise_for_status()
    return resp.json()


async def fetch_top_and_best_stories(
    limit: int = MAX_STORIES_TO_FETCH,
    base_url: str = HN_API_BASE,
    http_client: httpx.AsyncClient | None = None,
) -> list[dict[str, Any]]:
    """Fetch topstories and beststories IDs, then fetch up to `limit` unique items concurrently."""
    timeout = httpx.Timeout(12.0, connect=6.0)
    semaphore = asyncio.Semaphore(20)
    client_cm = nullcontext(http_client) if http_client is not None else httpx.AsyncClient(timeout=timeout)

    async with client_cm as client:
        top_ids, best_ids = await asyncio.gather(
            _fetch_json(client, f"{base_url}/topstories.json"),
            _fetch_json(client, f"{base_url}/beststories.json"),
        )

        # Interleave top and best so both fresh top stories and high-signal best stories appear
        seen: set[int] = set()
        merged_ids: list[int] = []
        top_list = top_ids or []
        best_list = best_ids or []
        max_len = max(len(top_list), len(best_list))

        for i in range(max_len):
            if i < len(top_list) and top_list[i] not in seen:
                seen.add(top_list[i])
                merged_ids.append(top_list[i])
                if len(merged_ids) >= limit:
                    break
            if i < len(best_list) and best_list[i] not in seen:
                seen.add(best_list[i])
                merged_ids.append(best_list[i])
                if len(merged_ids) >= limit:
                    break

        async def safe_fetch_item(item_id: int) -> dict[str, Any] | None:
            try:
                data = await _fetch_json(client, f"{base_url}/item/{item_id}.json", semaphore=semaphore)
                if (
                    isinstance(data, dict)
                    and data.get("type") in {"story", "job", "poll"}
                    and not data.get("deleted")
                    and not data.get("dead")
                ):
                    return data
            except (httpx.HTTPError, ValueError):
                return None
            return None

        items = await asyncio.gather(*(safe_fetch_item(sid) for sid in merged_ids))
        return [item for item in items if item is not None]


async def fetch_story_comments(
    story_id: int,
    max_top_level: int = 20,
    max_depth: int = 2,
    base_url: str = HN_API_BASE,
    http_client: httpx.AsyncClient | None = None,
) -> dict[str, Any]:
    """Fetch a story item and its top-level comments (plus nested replies up to max_depth)."""
    timeout = httpx.Timeout(12.0, connect=6.0)
    semaphore = asyncio.Semaphore(20)
    client_cm = nullcontext(http_client) if http_client is not None else httpx.AsyncClient(timeout=timeout)

    async with client_cm as client:
        story = await _fetch_json(client, f"{base_url}/item/{story_id}.json")
        if not isinstance(story, dict):
            return {"story": None, "comments": []}

        async def fetch_comment_node(comment_id: int, depth: int) -> dict[str, Any] | None:
            try:
                node = await _fetch_json(client, f"{base_url}/item/{comment_id}.json", semaphore=semaphore)
            except (httpx.HTTPError, ValueError):
                return None

            if not isinstance(node, dict) or node.get("deleted") or node.get("dead"):
                return None

            replies: list[dict[str, Any]] = []
            if depth < max_depth and node.get("kids"):
                child_ids = node["kids"][:5]
                fetched_replies = await asyncio.gather(
                    *(fetch_comment_node(cid, depth + 1) for cid in child_ids)
                )
                replies = [r for r in fetched_replies if r is not None]

            return {
                "id": node.get("id"),
                "by": node.get("by", "anonymous"),
                "time": node.get("time", 0),
                "text": node.get("text", ""),
                "kids_count": len(node.get("kids", [])),
                "replies": replies,
            }

        top_kid_ids = (story.get("kids") or [])[:max_top_level]
        fetched = await asyncio.gather(*(fetch_comment_node(cid, 0) for cid in top_kid_ids))
        comments = [c for c in fetched if c is not None]
        return {"story": story, "comments": comments}
