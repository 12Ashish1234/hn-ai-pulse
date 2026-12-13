# HN AI Pulse

A local-first Hacker News reader and AI/Systems engineering briefing app built with **FastAPI**, **SQLite (WAL + FTS5)**, **compiled Tailwind CSS**, and **Ollama**.

HN AI Pulse fetches top and best stories from the official Hacker News API, classifies and ranks AI/ML/Systems stories, caches everything locally for instant reloads, and optionally pairs with a local Ollama model for daily briefings, streaming thread TL;DRs, article previews, and a conversational HN search assistant.

---

## Features

- **Smart AI & Systems Curation:** Fetches `/v0/topstories.json` and `/v0/beststories.json` asynchronously via a shared `httpx` connection pool, classifying stories into **AI & LLMs**, **Agents & Tooling**, **Open Weights**, **Infra & Hardware**, and **All Tech**.
- **Instant Local Caching & Full-Text Search:** Two-tier in-memory + SQLite cache (`WAL` mode) with a 15-minute TTL, stale-while-revalidate background refresh, and SQLite `FTS5` search.
- **Daily AI Briefing:** Synthesizes the top 10 AI & Systems stories into a scannable 2-column card grid with direct article links, discussion triggers, briefing history archive, and an expand/hide toggle.
- **Slide-Over Comment Reader & Streaming TL;DR:** Reads nested HN comment threads and streams key community takeaways token-by-token via Server-Sent Events (SSE).
- **Click-for-Brief Card Previews:** Click any story card to get a 2–3 sentence brief (SSRF-guarded article extraction + Ollama synthesis) before opening the link.
- **Ask Pulse AI Side Chat:** Floating search assistant that turns natural-language queries into live Hacker News searches (local cache + HN Algolia Search API) and returns concise summaries with clickable story cards.
- **Bookmarks & Keyboard Navigation:** Save stories (`★ Saved`), export bookmarks to Markdown, track read state, and navigate with `j`/`k`, `Enter`, `o`, `c`, `t`, `b`, and `/`.
- **13 Themes (Including 4 Motion Themes):** Switch live between Obsidian, Light Paper, Techno, Neon, Solarized Dark/Light, Nord, Dracula, Gruvbox, plus animated **Aurora**, **Matrix Rain**, **Synthwave 3D**, and **Deep Sea** themes.
- **Graceful Degradation:** Works cleanly even if Ollama is not running—AI controls disable with helpful tooltips while browsing, search, bookmarks, and comment reading remain fully functional.

---

## Tech Stack

- **Backend:** Python 3.11+, FastAPI, Uvicorn, `httpx`, Pydantic, SQLite (`WAL` + `FTS5`)
- **Frontend:** Vanilla ES Modules (`static/js/`), Tailwind CSS v4 (compiled locally via `@tailwindcss/cli`)
- **Local AI:** [Ollama](https://ollama.com) (default model: `gemma4:e2b`)
- **Tooling:** `uv`, `pytest`, `ruff`, `mypy`, GitHub Actions CI

---

## Quick Start (macOS)

1. **Clone the repository:**
   ```bash
   git clone https://github.com/12Ashish1234/hn-ai-pulse.git
   cd hn-ai-pulse
   ```

2. **Install `uv` (if not already installed):**
   ```bash
   curl -LsSf https://astral.sh/uv/install.sh | sh
   ```

3. **Run the app:**
   ```bash
   ./run.sh
   ```
   `run.sh` syncs the Python environment with `uv`, starts FastAPI on `http://localhost:8000`, and automatically opens your browser.

---

## Run Automatically at Login (macOS LaunchAgent)

To run HN AI Pulse in the background automatically whenever you log in on macOS:

```bash
./scripts/login-item.sh install
```

Manage the login service anytime:
```bash
./scripts/login-item.sh status     # Check service status
./scripts/login-item.sh uninstall  # Stop and remove the login item
```

Once installed, the app stays available at `http://localhost:8000` (logs in `/tmp/hn-ai-pulse.log`).

---

## Installing Ollama & Downloading Models (Optional)

HN AI Pulse works without Ollama, but installing Ollama unlocks the **Daily AI Briefing**, **Streaming Thread TL;DR**, **AI Card Previews**, and **Ask Pulse AI** chat.

1. **Install Ollama on macOS:**
   - Using Homebrew:
     ```bash
     brew install ollama
     ```
   - Or download the macOS desktop app from [ollama.com/download](https://ollama.com/download).

2. **Start the Ollama server** (skip if the Ollama desktop app is already running):
   ```bash
   ollama serve
   ```

3. **Download the default model (`gemma4:e2b`):**
   ```bash
   ollama pull gemma4:e2b
   ```

4. **Verify installed models:**
   ```bash
   ollama list
   ```

> **Tip:** You can pull any other model (e.g. `ollama pull llama3.2` or `ollama pull qwen2.5:7b`) and switch between installed models directly from the **Ollama dropdown** in the app header—or set `OLLAMA_MODEL=<model>` before running `./run.sh`.

---

## Configuration

All settings can be overridden via environment variables:

| Variable | Default | Description |
| --- | --- | --- |
| `OLLAMA_BASE_URL` | `http://localhost:11434` | Local Ollama API URL |
| `OLLAMA_MODEL` | `gemma4:e2b` | Default Ollama model |
| `CACHE_TTL_SECONDS` | `900` | Cache TTL in seconds (15 minutes) |
| `HN_PULSE_DB` | `./hn_pulse.db` | SQLite database file path |
| `HOST` | `127.0.0.1` | Server bind host |
| `PORT` | `8000` | Server port |
| `ALLOWED_ORIGINS` | `http://localhost:8000,http://127.0.0.1:8000` | Comma-separated CORS origins |

---

## Development & Testing

```bash
# Run unit & API tests
uv run pytest -v

# Lint & type-check backend
uv run ruff check app tests
uv run mypy app

# Rebuild compiled Tailwind CSS (only needed if editing HTML/JS classes)
npm install
npm run build:css
```
