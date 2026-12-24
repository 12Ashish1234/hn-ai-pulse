from __future__ import annotations

import builtins
import json
import re
import sqlite3
import time
from pathlib import Path
from typing import Any

_FTS_TOKEN_RE = re.compile(r"[a-zA-Z0-9]+")


class PulseCache:
    """Two-tier (in-memory + SQLite) TTL cache + persistence for bookmarks, read state, and briefing history."""

    def __init__(self, db_path: Path, ttl_seconds: int = 900) -> None:
        self.db_path = db_path
        self.ttl_seconds = ttl_seconds
        self._memory: dict[str, tuple[float, Any]] = {}
        self._init_db()

    def _connect(self) -> sqlite3.Connection:
        conn = sqlite3.connect(self.db_path, check_same_thread=False)
        conn.row_factory = sqlite3.Row
        conn.execute("PRAGMA journal_mode=WAL;")
        conn.execute("PRAGMA synchronous=NORMAL;")
        return conn

    def _init_db(self) -> None:
        self.db_path.parent.mkdir(parents=True, exist_ok=True)
        with self._connect() as conn:
            conn.execute(
                """
                CREATE TABLE IF NOT EXISTS cache_entries (
                    key TEXT PRIMARY KEY,
                    value_json TEXT NOT NULL,
                    updated_at REAL NOT NULL
                )
                """
            )
            conn.execute(
                """
                CREATE TABLE IF NOT EXISTS bookmarks (
                    story_id INTEGER PRIMARY KEY,
                    story_json TEXT NOT NULL,
                    created_at REAL NOT NULL
                )
                """
            )
            conn.execute(
                """
                CREATE TABLE IF NOT EXISTS read_items (
                    story_id INTEGER PRIMARY KEY,
                    read_at REAL NOT NULL
                )
                """
            )
            conn.execute(
                """
                CREATE TABLE IF NOT EXISTS briefings_history (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    date_str TEXT NOT NULL,
                    model TEXT NOT NULL,
                    payload_json TEXT NOT NULL,
                    created_at REAL NOT NULL
                )
                """
            )
            conn.execute(
                """
                CREATE VIRTUAL TABLE IF NOT EXISTS stories_fts USING fts5(
                    story_id UNINDEXED,
                    title,
                    domain,
                    category,
                    keywords
                )
                """
            )
            conn.execute(
                """
                CREATE TABLE IF NOT EXISTS story_snapshots (
                    story_id INTEGER PRIMARY KEY,
                    first_seen_at REAL NOT NULL,
                    first_score INTEGER NOT NULL,
                    last_seen_at REAL NOT NULL,
                    last_score INTEGER NOT NULL
                )
                """
            )
            conn.commit()

    def get(self, key: str, ttl_override: int | None = None) -> tuple[Any | None, float | None]:
        """Return (cached_value, updated_at) if fresh, else (None, None)."""
        val, updated_at, is_stale = self.get_with_stale(key, ttl_override=ttl_override)
        if val is not None and not is_stale:
            return val, updated_at
        return None, None

    def get_with_stale(
        self, key: str, ttl_override: int | None = None, max_stale_seconds: int = 86400
    ) -> tuple[Any | None, float | None, bool]:
        """Return (value, updated_at, is_stale). Allows serving stale data up to max_stale_seconds."""
        ttl = self.ttl_seconds if ttl_override is None else ttl_override
        now = time.time()

        mem = self._memory.get(key)
        if mem is not None:
            updated_at, value = mem
            age = now - updated_at
            if age < max_stale_seconds:
                return value, updated_at, age >= ttl
            self._memory.pop(key, None)

        with self._connect() as conn:
            row = conn.execute(
                "SELECT value_json, updated_at FROM cache_entries WHERE key = ?",
                (key,),
            ).fetchone()

        if row is None:
            return None, None, False

        updated_at = float(row["updated_at"])
        age = now - updated_at
        if age >= max_stale_seconds:
            return None, None, False

        value = json.loads(row["value_json"])
        self._memory[key] = (updated_at, value)
        return value, updated_at, age >= ttl

    def set(self, key: str, value: Any) -> float:
        """Store value in both memory and SQLite, returning the timestamp."""
        now = time.time()
        self._memory[key] = (now, value)
        payload = json.dumps(value)
        with self._connect() as conn:
            conn.execute(
                """
                INSERT INTO cache_entries (key, value_json, updated_at)
                VALUES (?, ?, ?)
                ON CONFLICT(key) DO UPDATE SET
                    value_json = excluded.value_json,
                    updated_at = excluded.updated_at
                """,
                (key, payload, now),
            )
            conn.commit()
        return now

    def delete(self, key: str) -> None:
        self._memory.pop(key, None)
        with self._connect() as conn:
            conn.execute("DELETE FROM cache_entries WHERE key = ?", (key,))
            conn.commit()

    # --- Bookmarks ---
    def list_bookmarks(self) -> list[dict[str, Any]]:
        with self._connect() as conn:
            rows = conn.execute(
                "SELECT story_json, created_at FROM bookmarks ORDER BY created_at DESC"
            ).fetchall()
        results = []
        for row in rows:
            story = json.loads(row["story_json"])
            story["bookmarked_at"] = float(row["created_at"])
            results.append(story)
        return results

    def list_bookmark_ids(self) -> builtins.set[int]:
        with self._connect() as conn:
            rows = conn.execute("SELECT story_id FROM bookmarks").fetchall()
        return {int(r["story_id"]) for r in rows}

    def add_bookmark(self, story: dict[str, Any]) -> None:
        story_id = int(story["id"])
        now = time.time()
        with self._connect() as conn:
            conn.execute(
                """
                INSERT INTO bookmarks (story_id, story_json, created_at)
                VALUES (?, ?, ?)
                ON CONFLICT(story_id) DO UPDATE SET
                    story_json = excluded.story_json
                """,
                (story_id, json.dumps(story), now),
            )
            conn.commit()

    def remove_bookmark(self, story_id: int) -> None:
        with self._connect() as conn:
            conn.execute("DELETE FROM bookmarks WHERE story_id = ?", (story_id,))
            conn.commit()

    # --- Read State ---
    def mark_read(self, story_id: int) -> None:
        now = time.time()
        with self._connect() as conn:
            conn.execute(
                """
                INSERT INTO read_items (story_id, read_at)
                VALUES (?, ?)
                ON CONFLICT(story_id) DO UPDATE SET read_at = excluded.read_at
                """,
                (story_id, now),
            )
            conn.commit()

    def list_read_ids(self) -> builtins.set[int]:
        with self._connect() as conn:
            rows = conn.execute("SELECT story_id FROM read_items").fetchall()
        return {int(r["story_id"]) for r in rows}

    # --- Briefing History ---
    def save_briefing_history(self, date_str: str, model: str, payload: dict[str, Any]) -> int:
        now = time.time()
        with self._connect() as conn:
            cur = conn.execute(
                """
                INSERT INTO briefings_history (date_str, model, payload_json, created_at)
                VALUES (?, ?, ?, ?)
                """,
                (date_str, model, json.dumps(payload), now),
            )
            conn.commit()
            return int(cur.lastrowid or 0)

    def list_briefing_history(self, limit: int = 15) -> list[dict[str, Any]]:
        with self._connect() as conn:
            rows = conn.execute(
                """
                SELECT id, date_str, model, payload_json, created_at
                FROM briefings_history
                ORDER BY created_at DESC
                LIMIT ?
                """,
                (limit,),
            ).fetchall()
        return [
            {
                "id": int(r["id"]),
                "date_str": r["date_str"],
                "model": r["model"],
                "created_at": float(r["created_at"]),
                **json.loads(r["payload_json"]),
            }
            for r in rows
        ]

    # --- Full-Text Search (FTS5) ---
    def index_stories_fts(self, stories: list[dict[str, Any]]) -> None:
        """Rebuild the FTS5 index for the current batch of stories."""
        rows = [
            (
                str(s.get("id", "")),
                str(s.get("title", "")),
                str(s.get("domain", "")),
                str(s.get("category", "")),
                " ".join(s.get("matched_keywords", [])),
            )
            for s in stories
            if s.get("id") is not None
        ]
        with self._connect() as conn:
            conn.execute("DELETE FROM stories_fts")
            conn.executemany(
                "INSERT INTO stories_fts (story_id, title, domain, category, keywords) VALUES (?, ?, ?, ?, ?)",
                rows,
            )
            conn.commit()

    def search_stories_fts(self, query: str) -> list[int]:
        """Return matching story IDs ordered by FTS5 BM25 rank."""
        tokens = _FTS_TOKEN_RE.findall(query.lower())
        if not tokens:
            return []
        fts_expr = " AND ".join(f'"{t}"*' for t in tokens[:6])
        try:
            with self._connect() as conn:
                rows = conn.execute(
                    "SELECT story_id FROM stories_fts WHERE stories_fts MATCH ? ORDER BY rank",
                    (fts_expr,),
                ).fetchall()
            return [int(r["story_id"]) for r in rows]
        except sqlite3.OperationalError:
            return []

    # --- Story Snapshots (Velocity & First-Seen) ---
    def record_story_snapshots(
        self, stories: list[dict[str, Any]], now: float | None = None
    ) -> dict[int, dict[str, Any]]:
        """Persist first_seen/score snapshots and return metadata keyed by story_id."""
        ts = time.time() if now is None else now
        ids = [int(s["id"]) for s in stories if s.get("id") is not None]
        if not ids:
            return {}

        existing = self.get_story_snapshots(ids)
        to_upsert: list[tuple[int, float, int, float, int]] = []
        result: dict[int, dict[str, Any]] = {}

        for s in stories:
            if s.get("id") is None:
                continue
            sid = int(s["id"])
            score = int(s.get("score") or 0)
            prev = existing.get(sid)
            if prev is None:
                snap = {
                    "first_seen_at": ts,
                    "first_score": score,
                    "last_seen_at": ts,
                    "last_score": score,
                }
            else:
                snap = {
                    "first_seen_at": prev["first_seen_at"],
                    "first_score": prev["first_score"],
                    "last_seen_at": ts,
                    "last_score": score,
                }
            to_upsert.append(
                (
                    sid,
                    snap["first_seen_at"],
                    int(snap["first_score"]),
                    snap["last_seen_at"],
                    int(snap["last_score"]),
                )
            )
            result[sid] = snap

        with self._connect() as conn:
            conn.executemany(
                """
                INSERT INTO story_snapshots (story_id, first_seen_at, first_score, last_seen_at, last_score)
                VALUES (?, ?, ?, ?, ?)
                ON CONFLICT(story_id) DO UPDATE SET
                    last_seen_at = excluded.last_seen_at,
                    last_score = excluded.last_score
                """,
                to_upsert,
            )
            conn.commit()
        return result

    def get_story_snapshots(self, story_ids: list[int] | None = None) -> dict[int, dict[str, Any]]:
        """Fetch stored snapshot rows for story_ids (or all rows if None)."""
        with self._connect() as conn:
            if story_ids is None:
                rows = conn.execute(
                    "SELECT story_id, first_seen_at, first_score, last_seen_at, last_score FROM story_snapshots"
                ).fetchall()
            elif not story_ids:
                return {}
            else:
                placeholders = ",".join("?" for _ in story_ids)
                # Safe: placeholders only contains literal "?" tokens; story_ids are bound params.
                rows = conn.execute(
                    f"SELECT story_id, first_seen_at, first_score, last_seen_at, last_score FROM story_snapshots WHERE story_id IN ({placeholders})",  # noqa: S608
                    story_ids,
                ).fetchall()
        return {
            int(r["story_id"]): {
                "first_seen_at": float(r["first_seen_at"]),
                "first_score": int(r["first_score"]),
                "last_seen_at": float(r["last_seen_at"]),
                "last_score": int(r["last_score"]),
            }
            for r in rows
        }
