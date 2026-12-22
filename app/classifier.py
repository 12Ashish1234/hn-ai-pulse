import math
import re
from typing import Any
from urllib.parse import urlparse

CATEGORY_KEYWORDS: dict[str, dict[str, float]] = {
    "Agents & Tooling": {
        "agent": 3.0,
        "agents": 3.0,
        "agentic": 3.2,
        "mcp": 3.2,
        "model context protocol": 3.5,
        "tool use": 2.5,
        "function calling": 2.5,
        "claude code": 3.2,
        "codex": 2.8,
        "cursor": 2.5,
        "copilot": 2.4,
        "langchain": 2.5,
        "langgraph": 2.5,
        "crewai": 2.5,
        "autogen": 2.5,
        "workflow": 1.6,
        "evals": 2.6,
        "evaluation": 1.8,
        "coding assistant": 2.8,
        "browser use": 2.5,
        "rag": 2.5,
        "vector database": 2.4,
    },
    "Open Weights": {
        "open weights": 3.5,
        "open-weights": 3.5,
        "open source ai": 3.2,
        "llama": 3.0,
        "qwen": 3.2,
        "mistral": 3.0,
        "mixtral": 3.0,
        "deepseek": 3.2,
        "gemma": 3.2,
        "phi-": 2.8,
        "huggingface": 2.8,
        "hugging face": 2.8,
        "ollama": 3.0,
        "llama.cpp": 3.2,
        "gguf": 3.0,
        "vllm": 3.0,
        "mlx": 2.8,
        "quantization": 2.8,
        "quantized": 2.8,
        "fine-tune": 2.6,
        "fine-tuning": 2.6,
        "lora": 2.6,
        "safetensors": 2.8,
    },
    "Infra & Hardware": {
        "gpu": 2.8,
        "gpus": 2.8,
        "nvidia": 2.8,
        "cuda": 3.0,
        "tpu": 3.0,
        "amd": 2.2,
        "rocm": 2.8,
        "npu": 2.6,
        "silicon": 2.2,
        "inference": 2.6,
        "training": 1.8,
        "cluster": 2.0,
        "kernel": 2.0,
        "triton": 2.8,
        "fp8": 3.0,
        "fp4": 3.0,
        "h100": 3.0,
        "b200": 3.0,
        "blackwell": 2.8,
        "distributed": 1.8,
        "compiler": 2.0,
        "rust": 1.6,
        "zig": 1.6,
        "ebpf": 2.2,
        "wasm": 1.8,
        "webassembly": 1.8,
        "linux": 1.5,
        "database": 1.6,
        "postgres": 1.6,
        "sqlite": 1.6,
        "systems": 1.6,
    },
    "AI & LLMs": {
        "ai": 2.4,
        "llm": 3.2,
        "llms": 3.2,
        "gpt": 3.0,
        "openai": 3.0,
        "anthropic": 3.0,
        "claude": 3.0,
        "gemini": 3.0,
        "transformer": 2.8,
        "transformers": 2.8,
        "neural": 2.4,
        "machine learning": 2.8,
        "deep learning": 2.8,
        "diffusion": 2.6,
        "multimodal": 2.8,
        "reasoning": 2.4,
        "token": 2.0,
        "tokens": 2.0,
        "prompt": 2.0,
        "embedding": 2.4,
        "embeddings": 2.4,
        "rlhf": 3.0,
        "alignment": 2.4,
        "synthetic data": 2.6,
        "benchmark": 2.0,
        "arxiv": 2.2,
        "robotics": 2.4,
        "autonomous": 2.0,
        "foundation model": 3.0,
    },
}

AI_DOMAINS = {
    "arxiv.org",
    "huggingface.co",
    "openai.com",
    "anthropic.com",
    "deepmind.google",
    "ai.meta.com",
    "mistral.ai",
    "ollama.com",
    "simonwillison.net",
    "lilianweng.github.io",
    "transformer-circuits.pub",
}


CONTENT_TYPES = [
    "Paper",
    "Repo",
    "Show HN",
    "Ask HN",
    "Video",
    "PDF",
    "Article",
]

PAPER_DOMAINS = {
    "arxiv.org",
    "openreview.net",
    "semanticscholar.org",
    "aclanthology.org",
    "biorxiv.org",
    "medrxiv.org",
    "nature.com",
    "science.org",
    "distill.pub",
    "transformer-circuits.pub",
}

REPO_DOMAINS = {
    "github.com",
    "gitlab.com",
    "codeberg.org",
    "pypi.org",
    "crates.io",
    "npmjs.com",
    "huggingface.co",
}

VIDEO_DOMAINS = {
    "youtube.com",
    "youtu.be",
    "vimeo.com",
    "twitch.tv",
}


def extract_domain(url: str | None) -> str:
    if not url:
        return "news.ycombinator.com"
    try:
        netloc = urlparse(url).netloc.lower()
        return netloc.removeprefix("www.") or "news.ycombinator.com"
    except ValueError:
        return "news.ycombinator.com"


def detect_content_type(title: str, url: str | None, domain: str | None = None) -> str:
    """Infer a concise HN content-type label (Paper, Repo, Show HN, Ask HN, Video, PDF, Article)."""
    lower_title = (title or "").strip().lower()
    if lower_title.startswith("show hn"):
        return "Show HN"
    if lower_title.startswith("ask hn"):
        return "Ask HN"

    dom = (domain or extract_domain(url)).lower()
    path = ""
    if url:
        try:
            path = urlparse(url).path.lower()
        except ValueError:
            path = ""

    if dom in PAPER_DOMAINS or (dom == "huggingface.co" and path.startswith("/papers")):
        return "Paper"
    if dom in REPO_DOMAINS:
        return "Repo"
    if dom in VIDEO_DOMAINS or "[video]" in lower_title:
        return "Video"
    if path.endswith(".pdf") or "[pdf]" in lower_title:
        return "PDF"
    return "Article"


def _match_keyword(text: str, keyword: str) -> bool:
    if " " in keyword or "-" in keyword or "." in keyword:
        return keyword in text
    return re.search(rf"\b{re.escape(keyword)}\b", text) is not None


def classify_and_rank_story(item: dict[str, Any]) -> dict[str, Any]:
    """Enrich an HN story item with AI/Systems category, matched keywords, and weighted rank."""
    title = (item.get("title") or "").strip()
    url = item.get("url")
    domain = extract_domain(url)
    text_snippet = (item.get("text") or "")[:500]
    searchable = f"{title} {domain} {text_snippet}".lower()

    category_scores: dict[str, float] = {}
    matched_keywords: list[str] = []

    for category, kw_map in CATEGORY_KEYWORDS.items():
        cat_score = 0.0
        for kw, weight in kw_map.items():
            if _match_keyword(searchable, kw):
                cat_score += weight
                if kw not in matched_keywords:
                    matched_keywords.append(kw)
        if cat_score > 0:
            category_scores[category] = cat_score

    if domain in AI_DOMAINS:
        category_scores["AI & LLMs"] = category_scores.get("AI & LLMs", 0.0) + 2.5

    hn_score = int(item.get("score") or 0)
    descendants = int(item.get("descendants") or 0)

    # Determine primary category
    if category_scores:
        primary_category = max(category_scores.items(), key=lambda kv: kv[1])[0]
        keyword_weight = sum(category_scores.values())
        is_ai_related = True
    else:
        primary_category = "All Tech"
        keyword_weight = 0.0
        is_ai_related = False

    # Combined ranking: keyword relevance + log-weighted HN score & discussion activity
    engagement = math.log1p(max(hn_score, 0)) * 2.2 + math.log1p(max(descendants, 0)) * 1.1
    pulse_rank = round(keyword_weight * 3.0 + engagement, 2)

    content_type = detect_content_type(title, url, domain)

    return {
        "id": item.get("id"),
        "title": title,
        "url": url or f"https://news.ycombinator.com/item?id={item.get('id')}",
        "hn_url": f"https://news.ycombinator.com/item?id={item.get('id')}",
        "domain": domain,
        "by": item.get("by", "unknown"),
        "score": hn_score,
        "descendants": descendants,
        "time": int(item.get("time") or 0),
        "text": item.get("text") or "",
        "category": primary_category,
        "content_type": content_type,
        "matched_categories": list(category_scores.keys()),
        "matched_keywords": matched_keywords[:6],
        "is_ai_related": is_ai_related,
        "pulse_rank": pulse_rank,
    }


def process_stories(raw_items: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """Classify and sort stories by pulse_rank descending."""
    enriched = [classify_and_rank_story(item) for item in raw_items]
    enriched.sort(key=lambda s: (s["is_ai_related"], s["pulse_rank"], s["score"]), reverse=True)
    return enriched
