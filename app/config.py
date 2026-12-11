import os
from pathlib import Path

BASE_DIR = Path(__file__).resolve().parent.parent

HN_API_BASE = os.getenv("HN_API_BASE", "https://hacker-news.firebaseio.com/v0")
CACHE_TTL_SECONDS = int(os.getenv("CACHE_TTL_SECONDS", str(15 * 60)))
DB_PATH = Path(os.getenv("HN_PULSE_DB", str(BASE_DIR / "hn_pulse.db")))
MAX_STORIES_TO_FETCH = int(os.getenv("MAX_STORIES_TO_FETCH", "100"))

OLLAMA_BASE_URL = os.getenv("OLLAMA_BASE_URL", "http://localhost:11434").rstrip("/")
OLLAMA_MODEL = os.getenv("OLLAMA_MODEL", "gemma4:e2b")
