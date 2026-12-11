import json
from pathlib import Path
from unittest.mock import AsyncMock, patch

import pytest
from fastapi.testclient import TestClient

from app.cache import PulseCache
from app.classifier import classify_and_rank_story, process_stories
from app.main import app
from app.ollama_client import summarize_daily_briefing
from app.preview_client import _is_safe_public_url, extract_article_snippet


def test_classifier_categorizes_and_ranks_ai_stories():
    llm_story = {
        "id": 1,
        "title": "New open-weights Qwen model with fast MLX inference",
        "url": "https://huggingface.co/qwen/model",
        "score": 250,
        "descendants": 80,
        "time": 1700000000,
        "by": "alice",
    }
    agent_story = {
        "id": 2,
        "title": "Building reliable MCP agents for code review",
        "url": "https://example.com/mcp-agents",
        "score": 120,
        "descendants": 40,
        "time": 1700000100,
        "by": "bob",
    }
    general_story = {
        "id": 3,
        "title": "Why sourdough bread rises",
        "url": "https://bakery.example.com/bread",
        "score": 300,
        "descendants": 90,
        "time": 1700000200,
        "by": "carol",
    }

    ranked = process_stories([general_story, agent_story, llm_story])
    assert ranked[0]["is_ai_related"] is True
    assert ranked[-1]["category"] == "All Tech"
    assert ranked[-1]["is_ai_related"] is False

    qwen_res = classify_and_rank_story(llm_story)
    assert qwen_res["category"] == "Open Weights"
    assert qwen_res["domain"] == "huggingface.co"

    agent_res = classify_and_rank_story(agent_story)
    assert agent_res["category"] == "Agents & Tooling"


def test_sqlite_cache_roundtrip(tmp_path: Path):
    db_file = tmp_path / "test_cache.db"
    cache = PulseCache(db_path=db_file, ttl_seconds=900)
    cache.set("k1", {"hello": "world"})

    # Fresh instance reading from SQLite
    cache2 = PulseCache(db_path=db_file, ttl_seconds=900)
    val, ts = cache2.get("k1")
    assert val == {"hello": "world"}
    assert ts is not None


def test_api_stories_and_ollama_graceful_degradation(tmp_path: Path):
    sample_items = [
        {
            "id": 101,
            "title": "DeepSeek R1 Open Weights Release",
            "url": "https://github.com/deepseek-ai/r1",
            "score": 420,
            "descendants": 150,
            "time": 1700000500,
            "by": "dev1",
        },
        {
            "id": 102,
            "title": "NVIDIA Blackwell CUDA kernel optimization",
            "url": "https://developer.nvidia.com/blog",
            "score": 180,
            "descendants": 45,
            "time": 1700000400,
            "by": "dev2",
        },
    ]

    with (
        patch("app.main.cache", PulseCache(db_path=tmp_path / "api.db", ttl_seconds=900)),
        patch("app.main.fetch_top_and_best_stories", new=AsyncMock(return_value=sample_items)),
        patch(
            "app.main.check_ollama_status",
            new=AsyncMock(
                return_value={
                    "available": False,
                    "model": "gemma4:e2b",
                    "model_installed": False,
                    "installed_models": [],
                    "base_url": "http://localhost:11434",
                    "reason": "Ollama is not reachable",
                }
            ),
        ),
    ):
        client = TestClient(app)

        # Health & Index
        assert client.get("/api/health").status_code == 200
        assert client.get("/").status_code == 200

        # Stories endpoint (miss then cache hit)
        r1 = client.get("/api/stories?category=All+Tech&sort=top")
        assert r1.status_code == 200
        d1 = r1.json()
        assert d1["cache_hit"] is False
        assert d1["total"] == 2
        assert d1["stories"][0]["id"] == 101

        r2 = client.get("/api/stories?category=Infra+%26+Hardware")
        assert r2.status_code == 200
        d2 = r2.json()
        assert d2["cache_hit"] is True
        assert d2["total"] == 1
        assert d2["stories"][0]["id"] == 102

        # Ollama status & summarize graceful degradation
        status_resp = client.get("/api/ollama/status")
        assert status_resp.status_code == 200
        assert status_resp.json()["available"] is False

        sum_resp = client.post("/api/summarize", json={"mode": "briefing"})
        assert sum_resp.status_code == 503


def test_extract_article_snippet_and_preview_endpoint(tmp_path: Path):
    html_doc = """
    <html><head>
      <meta name="description" content="A deep dive into training neural networks on weights directly." />
    </head><body>
      <p>This is a sufficiently long paragraph explaining how weight-space models work in practice.</p>
    </body></html>
    """
    meta, body = extract_article_snippet(html_doc)
    assert "training neural networks" in meta
    assert "weight-space models" in body

    sample_items = [
        {
            "id": 201,
            "title": "Theta - Foundation model on weights",
            "url": "https://weightspacelabs.ai/theta",
            "score": 599,
            "descendants": 199,
            "time": 1700000500,
            "by": "goatley",
        }
    ]
    with (
        patch("app.main.cache", PulseCache(db_path=tmp_path / "preview.db", ttl_seconds=900)),
        patch("app.main.fetch_top_and_best_stories", new=AsyncMock(return_value=sample_items)),
        patch("app.preview_client.fetch_url_snippet", new=AsyncMock(return_value=(meta, body))),
        patch(
            "app.preview_client.check_ollama_status",
            new=AsyncMock(return_value={"available": False, "model_installed": False}),
        ),
    ):
        client = TestClient(app)
        resp = client.get("/api/item/201/preview")
        assert resp.status_code == 200
        data = resp.json()
        assert data["story_id"] == 201
        assert data["source"] == "excerpt"
        assert "training neural networks" in data["summary"]


@pytest.mark.asyncio
async def test_daily_briefing_returns_top_10_with_links():
    stories = [
        {
            "id": 1000 + i,
            "title": f"AI Systems Paper {i}",
            "url": f"https://example.com/paper-{i}",
            "hn_url": f"https://news.ycombinator.com/item?id={1000 + i}",
            "domain": "example.com",
            "category": "AI & LLMs",
            "score": 200 - i,
            "descendants": 50 + i,
            "is_ai_related": True,
        }
        for i in range(1, 13)
    ]

    mock_json = json.dumps(
        {
            "items": [
                {"index": i, "takeaway": f"Key technical insight for paper {i}."}
                for i in range(1, 11)
            ]
        }
    )
    with patch("app.ollama_client.generate_with_ollama", new=AsyncMock(return_value=mock_json)):
        result = await summarize_daily_briefing(stories, limit=10)

    assert len(result["items"]) == 10
    assert result["items"][0]["url"] == "https://example.com/paper-1"
    assert result["items"][9]["index"] == 10
    assert result["items"][9]["takeaway"] == "Key technical insight for paper 10."


def test_ssrf_guard_blocks_private_and_local_urls():
    assert _is_safe_public_url("http://127.0.0.1:8000/secret") is False
    assert _is_safe_public_url("http://localhost:11434/api/tags") is False
    assert _is_safe_public_url("http://169.254.169.254/latest/meta-data/") is False
    assert _is_safe_public_url("file:///etc/passwd") is False


def test_bookmarks_read_state_history_and_security_headers(tmp_path: Path):
    sample_items = [
        {
            "id": 301,
            "title": "Local-first SQLite sync engine",
            "url": "https://example.com/sqlite-sync",
            "score": 310,
            "descendants": 72,
            "time": 1700000500,
            "by": "eng1",
        }
    ]
    test_cache = PulseCache(db_path=tmp_path / "prod.db", ttl_seconds=900)
    with (
        patch("app.main.cache", test_cache),
        patch("app.main.fetch_top_and_best_stories", new=AsyncMock(return_value=sample_items)),
    ):
        client = TestClient(app)

        # Security headers
        health = client.get("/api/health")
        assert health.headers["x-content-type-options"] == "nosniff"
        assert health.headers["x-frame-options"] == "DENY"

        # Stories + bookmark + read state
        r = client.get("/api/stories?category=All+Tech")
        assert r.status_code == 200
        assert r.json()["stories"][0]["bookmarked"] is False

        assert client.post("/api/bookmarks/301").status_code == 200
        assert client.post("/api/read/301").status_code == 200

        saved = client.get("/api/stories?category=Saved").json()
        assert saved["total"] == 1
        assert saved["stories"][0]["bookmarked"] is True
        assert saved["stories"][0]["is_read"] is True

        export_md = client.get("/api/bookmarks/export")
        assert export_md.status_code == 200
        assert "Local-first SQLite sync engine" in export_md.text

        assert client.delete("/api/bookmarks/301").status_code == 200
        assert client.get("/api/stories?category=Saved").json()["total"] == 0

        # Briefing history
        test_cache.save_briefing_history("2026-12-11 17:00 UTC", "gemma4:e2b", {"summary": "test", "items": []})
        hist = client.get("/api/briefings/history").json()
        assert len(hist["history"]) == 1
        assert hist["history"][0]["model"] == "gemma4:e2b"


def test_chat_endpoint_searches_hn_and_replies(tmp_path: Path):
    sample_items = [
        {
            "id": 401,
            "title": "Tokio async runtime internals in Rust",
            "url": "https://tokio.rs/blog",
            "score": 210,
            "descendants": 60,
            "time": 1700000500,
            "by": "rustacean",
        }
    ]
    algolia_hits = [
        {
            "id": 402,
            "title": "Building fast async Rust services",
            "url": "https://example.com/rust-async",
            "hn_url": "https://news.ycombinator.com/item?id=402",
            "domain": "example.com",
            "by": "dev9",
            "score": 140,
            "descendants": 32,
            "time": 1700000400,
            "source": "hn_search",
        }
    ]
    with (
        patch("app.main.cache", PulseCache(db_path=tmp_path / "chat.db", ttl_seconds=900)),
        patch("app.main.fetch_top_and_best_stories", new=AsyncMock(return_value=sample_items)),
        patch(
            "app.main.check_ollama_status",
            new=AsyncMock(return_value={"available": True, "model": "gemma4:e2b", "model_installed": True}),
        ),
        patch(
            "app.chat_client.extract_search_queries",
            new=AsyncMock(return_value=["rust async"]),
        ),
        patch("app.chat_client.search_hn_algolia", new=AsyncMock(return_value=algolia_hits)),
        patch(
            "app.chat_client.generate_with_ollama",
            new=AsyncMock(return_value="Here are two relevant Rust async stories from Hacker News."),
        ),
    ):
        client = TestClient(app)
        resp = client.post("/api/chat", json={"message": "Find articles on Rust async"})
        assert resp.status_code == 200
        data = resp.json()
        assert "Rust async" in data["reply"]
        assert data["search_queries"] == ["rust async"]
        assert len(data["stories"]) == 2
        assert {s["id"] for s in data["stories"]} == {401, 402}


def test_sqlite_wal_and_fts5_search(tmp_path: Path):
    db_file = tmp_path / "fts.db"
    c = PulseCache(db_path=db_file, ttl_seconds=900)
    with c._connect() as conn:
        mode = conn.execute("PRAGMA journal_mode;").fetchone()[0]
        assert mode.lower() == "wal"

    c.index_stories_fts(
        [
            {
                "id": 501,
                "title": "Zero-copy IPC in Rust with io_uring",
                "domain": "rust-lang.org",
                "category": "Infra & Hardware",
                "matched_keywords": ["rust", "kernel"],
            },
            {
                "id": 502,
                "title": "Fine-tuning Gemma4 on Apple Silicon MLX",
                "domain": "huggingface.co",
                "category": "Open Weights",
                "matched_keywords": ["gemma", "mlx"],
            },
        ]
    )
    assert c.search_stories_fts("io_uring") == [501]
    assert c.search_stories_fts("apple mlx") == [502]
    assert isinstance(c.search_stories_fts("c++"), list)
    assert c.search_stories_fts("nonexistentxyz") == []
