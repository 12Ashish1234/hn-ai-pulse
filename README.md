# HN AI Pulse

[![CI](https://github.com/12Ashish1234/hn-ai-pulse/actions/workflows/ci.yml/badge.svg)](https://github.com/12Ashish1234/hn-ai-pulse/actions/workflows/ci.yml)
[![CodeQL](https://github.com/12Ashish1234/hn-ai-pulse/actions/workflows/codeql.yml/badge.svg)](https://github.com/12Ashish1234/hn-ai-pulse/actions/workflows/codeql.yml)
[![Secret Scan](https://github.com/12Ashish1234/hn-ai-pulse/actions/workflows/gitleaks.yml/badge.svg)](https://github.com/12Ashish1234/hn-ai-pulse/actions/workflows/gitleaks.yml)
![Python 3.11+](https://img.shields.io/badge/python-3.11%2B-3776ab?logo=python&logoColor=white)
[![Ruff](https://img.shields.io/endpoint?url=https://raw.githubusercontent.com/astral-sh/ruff/main/assets/badge/v2.json)](https://github.com/astral-sh/ruff)

A local-first Hacker News reader and AI/Systems engineering briefing app built with **FastAPI**, **SQLite (WAL + FTS5)**, **compiled Tailwind CSS**, and a hybrid AI backend supporting both **Ollama** (local) and the **Antigravity CLI (`agy`)**.

HN AI Pulse fetches top and best stories from the official Hacker News API, classifies and ranks AI/ML/Systems stories, caches everything locally for instant reloads, and pairs with local or Pro-tier AI models for daily briefings, streaming thread TL;DRs, in-app Reader Mode insights, article previews, and a conversational HN search assistant.

---

## Demo & Screenshots

### Thor Motion Theme (Live Recording)

![HN AI Pulse — Thor Motion Theme Demo](docs/screenshots/demo.gif)

*Animated preview of the **Thor ✨** motion theme with live traced lightning, Stormbreaker arcs, and translucent glass cards (converted from the screen recording as an 8s loop so it plays inline on GitHub).*

### Theme Showcase

| Obsidian (Dark) | Light Paper (Light) |
| --- | --- |
| ![HN AI Pulse — Obsidian dark theme](docs/screenshots/obsidian.jpg) | ![HN AI Pulse — Light Paper theme](docs/screenshots/light-paper.jpg) |

---

## Features

- **Smart AI & Systems Curation:** Fetches `/v0/topstories.json` and `/v0/beststories.json` asynchronously via a shared `httpx` connection pool, classifying stories into **AI & LLMs**, **Agents & Tooling**, **Open Weights**, **Infra & Hardware**, and **All Tech**.
- **Instant Local Caching & Full-Text Search:** Two-tier in-memory + SQLite cache (`WAL` mode) with a 15-minute TTL, stale-while-revalidate background refresh, and SQLite `FTS5` search.
- **Velocity, `NEW` Badges & `Unread` Filter:** Tracks story score snapshots in SQLite to highlight rising momentum (`🔥 +XX pts/hr`), marks stories first seen since your last visit with a `NEW` badge (`Mark seen` button), and lets you filter to **Unread** stories only.
- **Content-Type Badges & Filter Chips:** Automatically tags and filters links as **Paper**, **Repo**, **Show HN**, **Ask HN**, **Video**, **PDF**, or **Article**.
- **Editorial & Compact Density Views:** Flip between roomy editorial cards and tight single-line headline rows for fast morning scanning.
- **In-App Reader Mode (`Comments` / `Article Reader`):** Clean two-tab slide-over drawer. Extracts readable article blocks using Python's stdlib `HTMLParser` (redirect-safe SSRF guard, zero raw third-party HTML injected), displays reading time, word count, and author byline, and offers one-click **Explain simply** and **Key claims & caveats** AI actions.
- **Daily AI Briefing:** Synthesizes the top 10 AI & Systems stories into a scannable 2-column card grid with direct article links, discussion triggers, briefing history archive, and an expand/hide toggle.
- **Streaming Thread TL;DR:** Reads nested HN comment threads and streams key community takeaways token-by-token via Server-Sent Events (SSE).
- **Click-for-Brief Card Previews:** Click any story card to get a 2–3 sentence brief (kept local via Ollama or extracted excerpt to protect cloud quota) before opening the link.
- **Ask Pulse AI Side Chat:** Floating search assistant that turns natural-language queries into live Hacker News searches (local cache + HN Algolia Search API) and returns concise summaries with clickable story cards.
- **Hybrid AI Provider Switcher (Ollama + Antigravity CLI):** Two-row modern header with a segmented **Ollama | Antigravity** toggle, clean model labels (e.g. `Hydrogen · Low`), and live `5h` / `Weekly` quota progress bars when using Antigravity.
- **Bookmarks & Keyboard Navigation:** Save stories (`★ Saved`), export bookmarks to Markdown, track read state, and navigate with `j`/`k`, `Enter` (brief), `o` (open), `c` (comments), `r` (reader mode), `t` (TL;DR), `b` (bookmark), `/` (search), and `Esc`.
- **17 Themes (Including 8 Scroll-Smooth Canvas Motion Themes):** 9 static palettes (Obsidian, Light Paper, Techno, Neon, Solarized Dark/Light, Nord, Dracula, Gruvbox) plus 8 hardware-accelerated HTML5 `<canvas>` motion themes with subtle scroll parallax: **Daybreak ✨** (light), **Token Stream ✨** (AI), **Doomsday ✨** (Doctor Doom artwork with hand-anchored emerald magic), **Thor ✨** (Thor artwork with live traced lightning, Stormbreaker arcs & storm rain), **Aurora ✨**, **Matrix ✨**, **Synthwave ✨**, and **Deep Sea ✨**. Automatically pauses on static themes, hidden tabs, and `prefers-reduced-motion`.
- **Graceful Degradation:** Works cleanly even if neither AI backend is available—AI controls disable with helpful tooltips while browsing, Reader Mode, search, bookmarks, and comments remain fully functional.

---

## Tech Stack

- **Backend:** Python 3.11+, FastAPI, Uvicorn, `httpx`, Pydantic, SQLite (`WAL` + `FTS5`), stdlib `HTMLParser`
- **Frontend:** Vanilla ES Modules (`static/js/`), HTML5 `<canvas>` (`requestAnimationFrame`), Tailwind CSS v4 (compiled locally via `@tailwindcss/cli`)
- **AI Providers:** [Ollama](https://ollama.com) (default: `gemma4:e2b`) and optional [Antigravity CLI (`agy`)](https://antigravity.google) (default: `gemini-4-hydrogen-low`)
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

This writes `~/Library/LaunchAgents/com.hn-ai-pulse.server.plist` with `LLM_PROVIDER`, `OLLAMA_MODEL`, `AGY_BIN`, `AGY_MODEL`, and `~/.local/bin` on `PATH` so both Ollama and Antigravity CLI work reliably under `launchd`.

Manage the login service anytime:
```bash
./scripts/login-item.sh status     # Check service status
./scripts/login-item.sh uninstall  # Stop and remove the login item
```

Once installed, the app stays available at `http://localhost:8000` (logs in `/tmp/hn-ai-pulse.log`).

---

## Installing Ollama & Downloading Models (Optional)

HN AI Pulse works without Ollama, but installing Ollama gives you fast, private, zero-quota local AI for briefings, streaming TL;DRs, card previews, Reader Mode insights, and side chat.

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

> **Tip:** You can pull any other model (e.g. `ollama pull llama3.2` or `ollama pull qwen2.5:7b`) and switch between installed models directly from the model dropdown in the AI sub-bar—or set `OLLAMA_MODEL=<model>` before running `./run.sh`.

---

## Using Antigravity CLI (Optional Hybrid Provider)

If you have a Google AI Pro subscription and the **Antigravity CLI (`agy`)** installed, you can switch between **Ollama** and **Antigravity** right from the segmented toggle in the header AI bar.

1. **Verify `agy` is installed and signed in:**
   ```bash
   agy --version
   agy login --status
   ```
   If not signed in, run `agy login` and follow the prompts.

2. **Check available models and quota:**
   ```bash
   agy models
   agy usage
   ```

3. **Hybrid safeguards built in:**
   - Every `agy` call runs in an empty isolated temp directory with `--sandbox`, `--disable-slash-commands`, `--print-timeout`, and `--settings '{"toolPermission":"strict"}'` (never `--dangerously-skip-permissions`).
   - Inline card-click previews stay local (`ollama` or article excerpt) and **Ask Pulse AI** uses keyword extraction instead of a second LLM call on `agy`, minimizing shared Pro quota consumption.
   - `agy models` and `agy usage --json` are cached for 5 minutes (`AGY_STATUS_TTL_SECONDS`).
   - Separate cache keys (`agy_` prefix) keep Ollama and Antigravity summaries cleanly separated.

---

## Configuration

All settings can be overridden via environment variables:

| Variable | Default | Description |
| --- | --- | --- |
| `LLM_PROVIDER` | `ollama` | Default AI provider (`ollama` or `agy`) |
| `OLLAMA_BASE_URL` | `http://localhost:11434` | Local Ollama API URL |
| `OLLAMA_MODEL` | `gemma4:e2b` | Default Ollama model |
| `AGY_BIN` | auto-detected (`~/.local/bin/agy`) | Path to the `agy` CLI executable |
| `AGY_MODEL` | `gemini-4-hydrogen-low` | Default Antigravity CLI model |
| `AGY_TIMEOUT_SECONDS` | `90` | Timeout per `agy` generation request |
| `AGY_STATUS_TTL_SECONDS` | `300` | Cache TTL for `agy models` / `agy usage` checks |
| `CACHE_TTL_SECONDS` | `900` | Story/summary cache TTL in seconds (15 minutes) |
| `HN_PULSE_DB` | `./hn_pulse.db` | SQLite database file path |
| `HOST` | `127.0.0.1` | Server bind host |
| `PORT` | `8000` | Server port |
| `ALLOWED_ORIGINS` | `http://localhost:8000,http://127.0.0.1:8000` | Comma-separated CORS origins |

---

## Development & Testing

```bash
# Run unit & API tests with coverage
uv run pytest -v --cov=app --cov-report=term-missing --cov-fail-under=55

# Lint (includes S security rules), format check & type-check backend
uv run ruff check app tests
uv run ruff format --check app tests
uv run mypy app

# Check frontend build, JS syntax & ?v=N cache-busting alignment
npm install
npm run build:css
python3 scripts/check_static_versions.py

# Check shell scripts
bash -n run.sh scripts/login-item.sh

# Optional: install local pre-commit hooks
uvx pre-commit install
```
