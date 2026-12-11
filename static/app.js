const CATEGORIES = [
  "AI & LLMs",
  "Agents & Tooling",
  "Open Weights",
  "Infra & Hardware",
  "All Tech",
  "Saved",
];

const state = {
  category: "AI & LLMs",
  sort: "pulse",
  query: "",
  stories: [],
  categoryCounts: {},
  selectedModel: localStorage.getItem("hn-pulse-model") || "",
  ollama: { available: false, model: "gemma4:e2b", model_installed: false, installed_models: [], reason: "Checking..." },
  activeStoryId: null,
  focusedIndex: -1,
  briefingExpanded: true,
  briefingHistory: [],
  chatOpen: false,
  chatHistory: [],
  expandedPreviews: {},
  previews: {},
  loadingPreviews: {},
};

const els = {
  storyFeed: document.getElementById("storyFeed"),
  categoryPills: document.getElementById("categoryPills"),
  cacheMeta: document.getElementById("cacheMeta"),
  exportBookmarksBtn: document.getElementById("exportBookmarksBtn"),
  searchInput: document.getElementById("searchInput"),
  mobileSearchInput: document.getElementById("mobileSearchInput"),
  themeSelect: document.getElementById("themeSelect"),
  refreshBtn: document.getElementById("refreshBtn"),
  refreshIcon: document.getElementById("refreshIcon"),
  ollamaBadge: document.getElementById("ollamaBadge"),
  ollamaDot: document.getElementById("ollamaDot"),
  ollamaLabel: document.getElementById("ollamaLabel"),
  modelSelect: document.getElementById("modelSelect"),
  generateBriefingBtn: document.getElementById("generateBriefingBtn"),
  briefingBtnText: document.getElementById("briefingBtnText"),
  briefingHistorySelect: document.getElementById("briefingHistorySelect"),
  toggleBriefingBtn: document.getElementById("toggleBriefingBtn"),
  toggleBriefingText: document.getElementById("toggleBriefingText"),
  toggleBriefingIcon: document.getElementById("toggleBriefingIcon"),
  briefingContent: document.getElementById("briefingContent"),
  drawer: document.getElementById("commentDrawer"),
  drawerBackdrop: document.getElementById("drawerBackdrop"),
  closeDrawerBtn: document.getElementById("closeDrawerBtn"),
  drawerTitle: document.getElementById("drawerTitle"),
  drawerDomain: document.getElementById("drawerDomain"),
  drawerMeta: document.getElementById("drawerMeta"),
  drawerArticleLink: document.getElementById("drawerArticleLink"),
  drawerHnLink: document.getElementById("drawerHnLink"),
  drawerSummarizeBtn: document.getElementById("drawerSummarizeBtn"),
  drawerSummarizeText: document.getElementById("drawerSummarizeText"),
  drawerSummaryBox: document.getElementById("drawerSummaryBox"),
  drawerSummaryModel: document.getElementById("drawerSummaryModel"),
  drawerSummaryContent: document.getElementById("drawerSummaryContent"),
  drawerComments: document.getElementById("drawerComments"),
  chatToggleBtn: document.getElementById("chatToggleBtn"),
  chatPanel: document.getElementById("chatPanel"),
  chatModelBadge: document.getElementById("chatModelBadge"),
  chatClearBtn: document.getElementById("chatClearBtn"),
  chatCloseBtn: document.getElementById("chatCloseBtn"),
  chatMessages: document.getElementById("chatMessages"),
  chatForm: document.getElementById("chatForm"),
  chatInput: document.getElementById("chatInput"),
  chatSendBtn: document.getElementById("chatSendBtn"),
};

const LIGHT_THEMES = new Set(["light", "solarized-light"]);

function applyTheme(themeId) {
  let theme = themeId || "obsidian";
  if (theme === "dark") theme = "obsidian";
  document.documentElement.setAttribute("data-theme", theme);
  document.documentElement.classList.toggle("dark", !LIGHT_THEMES.has(theme));
  localStorage.setItem("hn-pulse-theme", theme);
  if (els.themeSelect) {
    els.themeSelect.value = theme;
  }
}

function timeAgo(unixSeconds) {
  if (!unixSeconds) return "just now";
  const diff = Math.max(0, Math.floor(Date.now() / 1000) - unixSeconds);
  if (diff < 60) return `${diff}s ago`;
  if (diff < 3600) return `${Math.floor(diff / 60)}m ago`;
  if (diff < 86400) return `${Math.floor(diff / 3600)}h ago`;
  return `${Math.floor(diff / 86400)}d ago`;
}

function escapeHtml(str) {
  const div = document.createElement("div");
  div.textContent = str ?? "";
  return div.innerHTML;
}

function sanitizeHnHtml(rawHtml) {
  if (!rawHtml) return "";
  const template = document.createElement("template");
  template.innerHTML = rawHtml;
  const allowedTags = new Set(["P", "A", "I", "B", "EM", "STRONG", "CODE", "PRE", "BR"]);

  function clean(node) {
    for (const child of Array.from(node.childNodes)) {
      if (child.nodeType === Node.ELEMENT_NODE) {
        if (!allowedTags.has(child.tagName)) {
          const textNode = document.createTextNode(child.textContent || "");
          node.replaceChild(textNode, child);
        } else {
          if (child.tagName === "A") {
            const href = child.getAttribute("href") || "";
            if (!href.startsWith("http://") && !href.startsWith("https://")) {
              child.removeAttribute("href");
            } else {
              child.setAttribute("target", "_blank");
              child.setAttribute("rel", "noopener noreferrer");
            }
          }
          for (const attr of Array.from(child.attributes)) {
            if (!(child.tagName === "A" && ["href", "target", "rel"].includes(attr.name))) {
              child.removeAttribute(attr.name);
            }
          }
          clean(child);
        }
      }
    }
  }
  clean(template.content);
  return template.innerHTML;
}

function formatInlineMarkdown(str) {
  let safe = escapeHtml(str ?? "");
  safe = safe.replace(/\*\*([^*]+)\*\*/g, '<strong class="font-semibold text-slate-900 dark:text-white">$1</strong>');
  safe = safe.replace(/`([^`]+)`/g, '<code class="px-1 py-0.5 rounded bg-slate-100 dark:bg-slate-800 font-mono text-xs">$1</code>');
  return safe;
}

function renderBulletSummary(text) {
  const lines = (text || "")
    .split("\n")
    .map((l) => l.trim())
    .filter(Boolean);
  if (!lines.length) return "<p>No summary generated.</p>";

  return `<ul class="space-y-2.5">${lines
    .map((line) => {
      const cleaned = line.replace(/^[-•*]\s*/, "");
      return `<li class="flex items-start gap-2.5"><span class="text-pulseOrange mt-1 text-xs shrink-0">▸</span><span class="leading-relaxed">${formatInlineMarkdown(cleaned)}</span></li>`;
    })
    .join("")}</ul>`;
}

function renderBriefingCards(items) {
  if (!items || !items.length) return "";
  return `
        <div class="grid grid-cols-1 md:grid-cols-2 gap-3">
      ${items
        .map((item) => {
          const num = String(item.index).padStart(2, "0");
          return `
            <div class="rounded-lg border theme-inset p-3.5 flex flex-col justify-between gap-2.5 transition">
              <div class="space-y-1.5">
                <div class="flex items-center justify-between gap-2 text-[11px] font-mono">
                  <div class="flex items-center gap-2 min-w-0">
                    <span class="px-1.5 py-0.5 rounded theme-accent-btn font-semibold">${num}</span>
                    <span class="px-1.5 py-0.5 rounded theme-surface border theme-text-secondary truncate">${escapeHtml(item.category)}</span>
                    <span class="theme-text-muted truncate">${escapeHtml(item.domain)}</span>
                  </div>
                  <span class="theme-text-muted shrink-0">▲ ${item.score}</span>
                </div>
                <h4 class="text-sm font-semibold theme-text-primary leading-snug">
                  <a href="${escapeHtml(item.url)}" target="_blank" rel="noopener noreferrer" class="hover:underline transition">
                    ${escapeHtml(item.title)} <span class="text-xs theme-accent-text">↗</span>
                  </a>
                </h4>
                <p class="text-[13px] theme-text-secondary leading-relaxed">
                  ${formatInlineMarkdown(item.takeaway)}
                </p>
              </div>
              <div class="flex items-center justify-between pt-1 border-t theme-border text-xs">
                <a href="${escapeHtml(item.url)}" target="_blank" rel="noopener noreferrer" class="font-medium theme-accent-text hover:underline">
                  Read article ↗
                </a>
                <button
                  type="button"
                  data-briefing-discuss="${item.id}"
                  class="briefing-discuss-btn font-mono text-[11px] theme-text-muted hover:underline transition cursor-pointer"
                >
                  💬 ${item.descendants} comments
                </button>
              </div>
            </div>
          `;
        })
        .join("")}
    </div>
  `;
}

async function fetchOllamaStatus() {
  try {
    const query = state.selectedModel ? `?model=${encodeURIComponent(state.selectedModel)}` : "";
    const res = await fetch(`/api/ollama/status${query}`);
    const data = await res.json();
    state.ollama = data;
    if (!state.selectedModel && data.model) {
      state.selectedModel = data.model;
    }
  } catch {
    state.ollama = {
      available: false,
      model: state.selectedModel || "gemma4:e2b",
      model_installed: false,
      installed_models: [],
      reason: "Unable to reach backend Ollama status endpoint.",
    };
  }
  updateOllamaUI();
}

function updateOllamaUI() {
  const { available, model, model_installed, installed_models = [], reason } = state.ollama;
  if (available && installed_models.length > 0) {
    els.modelSelect.innerHTML = installed_models
      .map(
        (m) =>
          `<option value="${escapeHtml(m)}" ${m === model ? "selected" : ""}>${escapeHtml(m)}</option>`
      )
      .join("");
    els.modelSelect.classList.remove("hidden");
    els.ollamaLabel.textContent = "Ollama:";
  } else {
    els.modelSelect.classList.add("hidden");
  }

  if (available && model_installed) {
    els.ollamaDot.className = "w-2 h-2 rounded-full bg-emerald-500 dark:bg-emerald-400 shrink-0";
    if (!installed_models.length) els.ollamaLabel.textContent = `Ollama: ${model}`;
    els.ollamaBadge.title = `Connected to local Ollama (${model} ready)`;
    els.generateBriefingBtn.disabled = false;
    els.generateBriefingBtn.title = `Generate Daily AI Briefing using ${model}`;
    els.drawerSummarizeBtn.disabled = false;
    els.drawerSummarizeBtn.title = `Summarize top 10 comments using ${model}`;
    els.chatSendBtn.disabled = false;
    els.chatModelBadge.textContent = model;
  } else if (available && !model_installed) {
    els.ollamaDot.className = "w-2 h-2 rounded-full bg-amber-400 shrink-0";
    els.ollamaLabel.textContent = `Ollama: pull ${model}`;
    els.ollamaBadge.title = reason || `Model ${model} not pulled yet`;
    els.generateBriefingBtn.disabled = true;
    els.generateBriefingBtn.title = reason || `Run: ollama pull ${model}`;
    els.drawerSummarizeBtn.disabled = true;
    els.drawerSummarizeBtn.title = reason || `Run: ollama pull ${model}`;
    els.chatSendBtn.disabled = true;
    els.chatModelBadge.textContent = "model missing";
  } else {
    els.ollamaDot.className = "w-2 h-2 rounded-full bg-slate-400 dark:bg-slate-500 shrink-0";
    els.ollamaLabel.textContent = "Ollama: Offline";
    const offlineTip = reason || "Local Ollama is not running. Start Ollama to enable AI briefings & thread TL;DRs.";
    els.ollamaBadge.title = offlineTip;
    els.generateBriefingBtn.disabled = true;
    els.generateBriefingBtn.title = offlineTip;
    els.drawerSummarizeBtn.disabled = true;
    els.drawerSummarizeBtn.title = offlineTip;
    els.chatSendBtn.disabled = true;
    els.chatModelBadge.textContent = "offline";
  }
  renderStories();
}

function renderCategories() {
  els.categoryPills.innerHTML = CATEGORIES.map((cat) => {
    const active = state.category === cat;
    const count = state.categoryCounts[cat] ?? 0;
    const activeClasses = active
      ? "theme-accent-pill shadow-sm"
      : "theme-surface-interactive theme-text-secondary";
    return `
      <button
        type="button"
        data-category="${escapeHtml(cat)}"
        class="category-pill inline-flex items-center gap-2 px-3 py-1.5 rounded-full border text-xs font-medium transition cursor-pointer ${activeClasses}"
      >
        <span>${cat === "Saved" ? "★ Saved" : escapeHtml(cat)}</span>
        <span class="font-mono text-[11px] opacity-75">${count}</span>
      </button>
    `;
  }).join("");

  const savedCount = state.categoryCounts["Saved"] ?? 0;
  els.exportBookmarksBtn.classList.toggle("hidden", savedCount === 0);

  document.querySelectorAll(".category-pill").forEach((btn) => {
    btn.addEventListener("click", () => {
      state.category = btn.dataset.category;
      state.focusedIndex = -1;
      fetchStories();
    });
  });
}

function renderSortButtons() {
  document.querySelectorAll(".sort-btn").forEach((btn) => {
    const active = btn.dataset.sort === state.sort;
    btn.className = `sort-btn px-2.5 py-1 rounded-md text-xs font-medium transition cursor-pointer ${
      active
        ? "theme-accent-btn border"
        : "theme-text-muted hover:opacity-80"
    }`;
  });
}

function renderSkeletons() {
  els.storyFeed.innerHTML = Array.from({ length: 6 })
    .map(
      () => `
      <div class="rounded-xl border border-slate-200 dark:border-hairline bg-white dark:bg-surface p-4 animate-pulse space-y-3">
        <div class="h-4 bg-slate-200 dark:bg-slate-800 rounded w-3/4"></div>
        <div class="h-3 bg-slate-100 dark:bg-slate-800/70 rounded w-1/3"></div>
      </div>`
    )
    .join("");
}

function renderPreviewPanel(story) {
  if (!state.expandedPreviews[story.id]) return "";

  const isLoading = state.loadingPreviews[story.id];
  const preview = state.previews[story.id];

  if (isLoading) {
    return `
      <div class="mt-3 pt-3 border-t border-slate-200 dark:border-hairline/80 text-xs font-mono text-slate-500 dark:text-slate-400 animate-pulse">
        Fetching brief summary...
      </div>
    `;
  }

  if (!preview) return "";

  const sourceBadge =
    preview.source === "ai"
      ? `<span class="text-[11px] font-mono text-pulseOrange">AI BRIEF • ${escapeHtml(preview.model || state.ollama.model)}</span>`
      : `<span class="text-[11px] font-mono text-slate-400 dark:text-slate-500">ARTICLE EXCERPT</span>`;

  return `
    <div class="mt-3.5 pt-3.5 border-t border-slate-200 dark:border-hairline/80 space-y-2.5" data-preview-panel>
      <div class="flex items-center justify-between gap-2">
        ${sourceBadge}
        <a
          href="${escapeHtml(story.url)}"
          target="_blank"
          rel="noopener noreferrer"
          class="inline-flex items-center gap-1 text-xs font-medium text-pulseOrange hover:underline"
        >
          Open Article ↗
        </a>
      </div>
      <p class="text-sm text-slate-700 dark:text-slate-300 leading-relaxed">
        ${escapeHtml(preview.summary)}
      </p>
    </div>
  `;
}

async function markRead(storyId) {
  const target = state.stories.find((s) => s.id === storyId);
  if (target && !target.is_read) {
    target.is_read = true;
    try {
      await fetch(`/api/read/${storyId}`, { method: "POST" });
    } catch {
      // Non-critical
    }
  }
}

async function toggleBookmark(storyId) {
  const story = state.stories.find((s) => s.id === storyId);
  if (!story) return;
  const nextBookmarked = !story.bookmarked;
  story.bookmarked = nextBookmarked;
  state.categoryCounts["Saved"] = Math.max(
    0,
    (state.categoryCounts["Saved"] || 0) + (nextBookmarked ? 1 : -1)
  );
  if (state.category === "Saved" && !nextBookmarked) {
    state.stories = state.stories.filter((s) => s.id !== storyId);
  }
  renderStories();

  try {
    await fetch(`/api/bookmarks/${storyId}`, {
      method: nextBookmarked ? "POST" : "DELETE",
    });
  } catch {
    fetchStories();
  }
}

async function toggleStoryPreview(storyId) {
  if (state.expandedPreviews[storyId]) {
    state.expandedPreviews[storyId] = false;
    renderStories();
    return;
  }

  state.expandedPreviews[storyId] = true;
  markRead(storyId);
  if (state.previews[storyId]) {
    renderStories();
    return;
  }

  state.loadingPreviews[storyId] = true;
  renderStories();

  try {
    const modelParam = state.ollama.model ? `?model=${encodeURIComponent(state.ollama.model)}` : "";
    const res = await fetch(`/api/item/${storyId}/preview${modelParam}`);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = await res.json();
    state.previews[storyId] = data;
  } catch (err) {
    state.previews[storyId] = {
      summary: `Could not load preview (${err.message}). Click 'Open Article' to read directly.`,
      source: "excerpt",
    };
  } finally {
    state.loadingPreviews[storyId] = false;
    renderStories();
  }
}

function renderStories() {
  renderCategories();
  renderSortButtons();

  if (!state.stories.length) {
    els.storyFeed.innerHTML = `
      <div class="rounded-xl border border-slate-200 dark:border-hairline bg-white dark:bg-surface p-10 text-center text-slate-500 dark:text-slate-400 text-sm">
        ${state.category === "Saved" ? "No saved stories yet. Click the ★ icon on any story to save it." : 'No stories matched your current filter. Try switching to <button id="resetToAllBtn" class="text-pulseOrange hover:underline cursor-pointer">All Tech</button>.'}
      </div>
    `;
    document.getElementById("resetToAllBtn")?.addEventListener("click", () => {
      state.category = "All Tech";
      state.query = "";
      els.searchInput.value = "";
      els.mobileSearchInput.value = "";
      fetchStories();
    });
    return;
  }

  const aiReady = state.ollama.available && state.ollama.model_installed;
  const aiTooltip = aiReady
    ? `Summarize top 10 comments with ${state.ollama.model}`
    : state.ollama.reason || "Start local Ollama to summarize discussions";

  els.storyFeed.innerHTML = state.stories
    .map((story, idx) => {
      const rank = idx + 1;
      const isExpanded = Boolean(state.expandedPreviews[story.id]);
      const isFocused = state.focusedIndex === idx;
      const borderClass = isFocused || isExpanded ? "theme-accent-ring" : "";

      const categoryBadge =
        story.category !== "All Tech"
          ? `<span class="px-2 py-0.5 rounded theme-accent-btn border text-[11px] font-medium">${escapeHtml(story.category)}</span>`
          : `<span class="px-2 py-0.5 rounded theme-inset border theme-text-muted text-[11px] font-medium">All Tech</span>`;

      const readBadge = story.is_read
        ? `<span class="text-[10px] font-mono uppercase px-1.5 py-0.5 rounded theme-inset border theme-text-muted">Read</span>`
        : "";

      return `
        <article
          data-story-card="${story.id}"
          data-story-idx="${idx}"
          title="Click card for a brief description"
          class="story-card group rounded-xl border theme-surface-interactive ${borderClass} transition p-4 sm:p-5 cursor-pointer"
        >
          <div class="flex items-start gap-3.5">
            <div class="hidden sm:flex flex-col items-center justify-center w-9 pt-0.5 shrink-0 font-mono text-xs theme-text-muted">
              <span>${String(rank).padStart(2, "0")}</span>
            </div>
            <div class="flex-1 min-w-0 space-y-2">
              <div class="flex flex-wrap items-center justify-between gap-2">
                <div class="flex flex-wrap items-center gap-2">
                  ${categoryBadge}
                  <span class="font-mono text-xs theme-text-muted truncate">${escapeHtml(story.domain)}</span>
                  ${readBadge}
                </div>
                <span class="text-[11px] font-mono theme-text-muted transition">
                  ${isExpanded ? "Hide brief ▲" : "Click for brief ▼"}
                </span>
              </div>

              <h3 class="text-[15px] sm:text-base font-semibold ${story.is_read ? "theme-text-muted" : "theme-text-primary"} leading-snug">
                <a href="${escapeHtml(story.url)}" target="_blank" rel="noopener noreferrer" data-article-link="${story.id}" class="story-article-link hover:underline transition">
                  ${escapeHtml(story.title)}
                </a>
              </h3>

              <div class="flex flex-wrap items-center justify-between gap-3 pt-1">
                <div class="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs font-mono theme-text-muted">
                  <span class="theme-text-secondary font-medium">▲ ${story.score}</span>
                  <span>by ${escapeHtml(story.by)}</span>
                  <span>${timeAgo(story.time)}</span>
                </div>

                <div class="flex items-center gap-2">
                  <button
                    type="button"
                    data-bookmark-id="${story.id}"
                    title="${story.bookmarked ? "Remove bookmark (b)" : "Save story (b)"}"
                    class="bookmark-btn px-2 py-1 rounded-md border ${
                      story.bookmarked
                        ? "border-amber-400/50 bg-amber-400/10 text-amber-500 dark:text-amber-400"
                        : "theme-inset theme-text-muted hover:text-amber-500"
                    } text-xs transition cursor-pointer"
                  >
                    ${story.bookmarked ? "★" : "☆"}
                  </button>

                  <button
                    type="button"
                    data-story-id="${story.id}"
                    class="open-comments-btn inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md border theme-inset theme-text-secondary hover:opacity-90 text-xs transition cursor-pointer"
                  >
                    <svg class="w-3.5 h-3.5 theme-text-muted" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                      <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M8 12h.01M12 12h.01M16 12h.01M21 12c0 4.418-4.03 8-9 8a9.863 9.863 0 01-4.255-.949L3 20l1.395-3.72C3.512 15.042 3 13.574 3 12c0-4.418 4.03-8 9-8s9 3.582 9 8z" />
                    </svg>
                    <span>${story.descendants} comments</span>
                  </button>

                  <button
                    type="button"
                    data-story-id="${story.id}"
                    title="${escapeHtml(aiTooltip)}"
                    ${aiReady ? "" : "disabled"}
                    class="summarize-story-btn inline-flex items-center gap-1 px-2.5 py-1 rounded-md border theme-accent-btn text-xs font-medium transition cursor-pointer disabled:opacity-35 disabled:cursor-not-allowed"
                  >
                    <span>TL;DR</span>
                  </button>
                </div>
              </div>

              ${renderPreviewPanel(story)}
            </div>
          </div>
        </article>
      `;
    })
    .join("");

  document.querySelectorAll(".story-card").forEach((card) => {
    card.addEventListener("click", (e) => {
      if (e.target.closest("a, button, [data-preview-panel]")) return;
      state.focusedIndex = Number(card.dataset.storyIdx);
      toggleStoryPreview(Number(card.dataset.storyCard));
    });
  });

  document.querySelectorAll(".story-article-link").forEach((link) => {
    link.addEventListener("click", () => {
      markRead(Number(link.dataset.articleLink));
      setTimeout(renderStories, 100);
    });
  });

  document.querySelectorAll(".bookmark-btn").forEach((btn) => {
    btn.addEventListener("click", (e) => {
      e.stopPropagation();
      toggleBookmark(Number(btn.dataset.bookmarkId));
    });
  });

  document.querySelectorAll(".open-comments-btn").forEach((btn) => {
    btn.addEventListener("click", (e) => {
      e.stopPropagation();
      openCommentDrawer(Number(btn.dataset.storyId), false);
    });
  });

  document.querySelectorAll(".summarize-story-btn").forEach((btn) => {
    btn.addEventListener("click", (e) => {
      e.stopPropagation();
      openCommentDrawer(Number(btn.dataset.storyId), true);
    });
  });
}

async function fetchStories(refresh = false) {
  if (refresh) {
    els.refreshIcon.classList.add("spin-slow");
  }
  if (!state.stories.length) {
    renderSkeletons();
  }

  try {
    const params = new URLSearchParams({
      category: state.category,
      sort: state.sort,
      q: state.query,
      refresh: String(refresh),
    });
    const res = await fetch(`/api/stories?${params.toString()}`);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = await res.json();
    state.stories = data.stories || [];
    state.categoryCounts = data.category_counts || {};
    const cacheStatus = data.cache_hit ? "cached" : "live";
    els.cacheMeta.textContent = `${state.stories.length} stories • ${cacheStatus} ${timeAgo(Math.floor(data.cached_at))}`;
    renderStories();
  } catch (err) {
    els.storyFeed.innerHTML = `
      <div class="rounded-xl border border-red-300 dark:border-red-900/50 bg-red-50 dark:bg-red-950/20 p-6 text-sm text-red-700 dark:text-red-300">
        Failed to load Hacker News stories: ${escapeHtml(err.message)}
      </div>
    `;
  } finally {
    els.refreshIcon.classList.remove("spin-slow");
  }
}

function setBriefingExpanded(expanded) {
  state.briefingExpanded = expanded;
  els.briefingContent.classList.toggle("hidden", !expanded);
  els.toggleBriefingText.textContent = expanded ? "Hide" : "Expand";
  els.toggleBriefingIcon.classList.toggle("rotate-180", !expanded);
}

function displayBriefingData(data) {
  els.toggleBriefingBtn.classList.remove("hidden");
  setBriefingExpanded(true);
  if (data.items && data.items.length) {
    els.briefingContent.innerHTML = renderBriefingCards(data.items);
    document.querySelectorAll(".briefing-discuss-btn").forEach((btn) => {
      btn.addEventListener("click", () => openCommentDrawer(Number(btn.dataset.briefingDiscuss), false));
    });
  } else {
    els.briefingContent.innerHTML = renderBulletSummary(data.summary);
  }
}

async function fetchBriefingHistory() {
  try {
    const res = await fetch("/api/briefings/history");
    const data = await res.json();
    state.briefingHistory = data.history || [];
    if (state.briefingHistory.length > 0) {
      els.briefingHistorySelect.innerHTML =
        `<option value="">History (${state.briefingHistory.length})</option>` +
        state.briefingHistory
          .map(
            (h) =>
              `<option value="${h.id}">${escapeHtml(h.date_str)} (${escapeHtml(h.model)})</option>`
          )
          .join("");
      els.briefingHistorySelect.classList.remove("hidden");
    }
  } catch {
    // Non-critical
  }
}

async function generateDailyBriefing(refresh = false) {
  els.generateBriefingBtn.disabled = true;
  els.briefingBtnText.textContent = "Synthesizing...";
  els.toggleBriefingBtn.classList.remove("hidden");
  setBriefingExpanded(true);
  els.briefingContent.innerHTML = `<p class="text-xs font-mono text-slate-500 dark:text-slate-400 animate-pulse">Reading top 10 AI stories with ${escapeHtml(state.ollama.model)}...</p>`;

  try {
    const res = await fetch("/api/summarize", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ mode: "briefing", refresh, model: state.ollama.model }),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.detail || "Failed to generate briefing");
    displayBriefingData(data);
    els.briefingBtnText.textContent = "Regenerate";
    fetchBriefingHistory();
  } catch (err) {
    els.briefingContent.innerHTML = `<p class="text-xs text-red-600 dark:text-red-400">${escapeHtml(err.message)}</p>`;
    els.briefingBtnText.textContent = "Retry Briefing";
  } finally {
    els.generateBriefingBtn.disabled = !(state.ollama.available && state.ollama.model_installed);
  }
}

function renderCommentTree(comments, depth = 0) {
  if (!comments || !comments.length) return "";
  return comments
    .map((c) => {
      const indentClass = depth > 0 ? "ml-4 sm:ml-6 pl-3.5 border-l border-slate-200 dark:border-hairline" : "";
      const repliesHtml = c.replies?.length ? renderCommentTree(c.replies, depth + 1) : "";
      return `
        <div class="${indentClass} space-y-2">
          <div class="rounded-lg theme-surface border p-3.5">
            <div class="flex items-center gap-2 text-xs font-mono theme-text-muted mb-2">
              <span class="theme-text-primary font-medium">${escapeHtml(c.by)}</span>
              <span>•</span>
              <span>${timeAgo(c.time)}</span>
            </div>
            <div class="hn-comment-body text-sm theme-text-secondary leading-relaxed">
              ${sanitizeHnHtml(c.text)}
            </div>
          </div>
          ${repliesHtml}
        </div>
      `;
    })
    .join("");
}

async function openCommentDrawer(storyId, autoSummarize = false) {
  state.activeStoryId = storyId;
  markRead(storyId);
  els.drawerBackdrop.classList.remove("hidden");
  els.drawer.classList.remove("translate-x-full");
  els.drawerSummaryBox.classList.add("hidden");
  els.drawerSummaryContent.innerHTML = "";
  els.drawerSummarizeText.textContent = "Summarize Discussion";
  els.drawerComments.innerHTML = `<p class="text-xs font-mono text-slate-500 dark:text-slate-400 animate-pulse py-6">Loading discussion thread...</p>`;

  const localStory = state.stories.find((s) => s.id === storyId);
  if (localStory) {
    els.drawerTitle.textContent = localStory.title;
    els.drawerDomain.textContent = localStory.domain;
    els.drawerMeta.textContent = `${localStory.score} pts • ${localStory.descendants} comments`;
    els.drawerArticleLink.href = localStory.url;
    els.drawerHnLink.href = localStory.hn_url;
  }

  try {
    const res = await fetch(`/api/item/${storyId}/comments`);
    const data = await res.json();
    if (!res.ok) throw new Error(data.detail || "Failed to load comments");

    const s = data.story;
    els.drawerTitle.textContent = s.title;
    els.drawerDomain.textContent = s.domain;
    els.drawerMeta.textContent = `${s.score} pts • ${s.descendants} comments`;
    els.drawerArticleLink.href = s.url;
    els.drawerHnLink.href = s.hn_url;

    if (!data.comments.length) {
      els.drawerComments.innerHTML = `<p class="text-sm text-slate-500 dark:text-slate-400 py-6">No comments yet.</p>`;
    } else {
      els.drawerComments.innerHTML = renderCommentTree(data.comments);
    }

    if (autoSummarize && state.ollama.available && state.ollama.model_installed) {
      await summarizeActiveThread();
    }
  } catch (err) {
    els.drawerComments.innerHTML = `<p class="text-sm text-red-600 dark:text-red-400 py-6">${escapeHtml(err.message)}</p>`;
  }
}

async function summarizeActiveThread() {
  if (!state.activeStoryId) return;
  els.drawerSummarizeBtn.disabled = true;
  els.drawerSummarizeText.textContent = "Streaming...";
  els.drawerSummaryBox.classList.remove("hidden");
  els.drawerSummaryModel.textContent = state.ollama.model;
  els.drawerSummaryContent.innerHTML = `<p class="text-xs font-mono text-slate-500 dark:text-slate-400 animate-pulse">Synthesizing top 10 comments...</p>`;

  try {
    const res = await fetch("/api/summarize/stream", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        mode: "thread",
        story_id: state.activeStoryId,
        model: state.ollama.model,
      }),
    });

    if (!res.ok || !res.body) {
      const errData = await res.json().catch(() => ({}));
      throw new Error(errData.detail || `HTTP ${res.status}`);
    }

    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let buffer = "";
    let fullText = "";

    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const events = buffer.split("\n\n");
      buffer = events.pop() || "";
      for (const evt of events) {
        const line = evt.split("\n").find((l) => l.startsWith("data: "));
        if (!line) continue;
        const payload = JSON.parse(line.slice(6));
        if (payload.error) throw new Error(payload.error);
        if (payload.token) {
          fullText += payload.token;
          els.drawerSummaryContent.innerHTML = renderBulletSummary(fullText);
        }
      }
    }

    els.drawerSummarizeText.textContent = "Summarized";
  } catch (err) {
    els.drawerSummaryContent.innerHTML = `<p class="text-xs text-red-600 dark:text-red-400">${escapeHtml(err.message)}</p>`;
    els.drawerSummarizeText.textContent = "Retry Summary";
  } finally {
    els.drawerSummarizeBtn.disabled = !(state.ollama.available && state.ollama.model_installed);
  }
}

function closeDrawer() {
  els.drawer.classList.add("translate-x-full");
  els.drawerBackdrop.classList.add("hidden");
  state.activeStoryId = null;
}

function moveFocus(delta) {
  if (!state.stories.length) return;
  const next = Math.max(0, Math.min(state.stories.length - 1, state.focusedIndex + delta));
  state.focusedIndex = next;
  renderStories();
  const card = document.querySelector(`[data-story-idx="${next}"]`);
  card?.scrollIntoView({ block: "nearest", behavior: "smooth" });
}

// Event Listeners
document.querySelectorAll(".sort-btn").forEach((btn) => {
  btn.addEventListener("click", () => {
    state.sort = btn.dataset.sort;
    state.focusedIndex = -1;
    fetchStories();
  });
});

let searchTimer;
function handleSearch(val) {
  clearTimeout(searchTimer);
  searchTimer = setTimeout(() => {
    state.query = val;
    state.focusedIndex = -1;
    fetchStories();
  }, 180);
}

els.searchInput.addEventListener("input", (e) => {
  els.mobileSearchInput.value = e.target.value;
  handleSearch(e.target.value);
});

els.mobileSearchInput.addEventListener("input", (e) => {
  els.searchInput.value = e.target.value;
  handleSearch(e.target.value);
});

els.modelSelect.addEventListener("change", (e) => {
  state.selectedModel = e.target.value;
  localStorage.setItem("hn-pulse-model", state.selectedModel);
  fetchOllamaStatus();
});

els.briefingHistorySelect.addEventListener("change", (e) => {
  const id = Number(e.target.value);
  if (!id) return;
  const entry = state.briefingHistory.find((h) => h.id === id);
  if (entry) {
    displayBriefingData(entry);
  }
});

document.addEventListener("keydown", (e) => {
  const activeTag = document.activeElement?.tagName;
  const isTyping = activeTag === "INPUT" || activeTag === "TEXTAREA" || activeTag === "SELECT";

  if (e.key === "Escape") {
    closeDrawer();
    return;
  }
  if (isTyping) return;

  if (e.key === "/") {
    e.preventDefault();
    els.searchInput.focus();
  } else if (e.key === "j") {
    e.preventDefault();
    moveFocus(1);
  } else if (e.key === "k") {
    e.preventDefault();
    moveFocus(-1);
  } else if (state.focusedIndex >= 0 && state.stories[state.focusedIndex]) {
    const story = state.stories[state.focusedIndex];
    if (e.key === "Enter") {
      e.preventDefault();
      toggleStoryPreview(story.id);
    } else if (e.key === "o") {
      markRead(story.id);
      window.open(story.url, "_blank", "noopener,noreferrer");
    } else if (e.key === "c") {
      openCommentDrawer(story.id, false);
    } else if (e.key === "t" && state.ollama.available && state.ollama.model_installed) {
      openCommentDrawer(story.id, true);
    } else if (e.key === "b") {
      toggleBookmark(story.id);
    }
  }
});

function toggleChatPanel(forceOpen = null) {
  state.chatOpen = forceOpen !== null ? forceOpen : !state.chatOpen;
  els.chatPanel.classList.toggle("hidden", !state.chatOpen);
  if (state.chatOpen) {
    els.chatInput.focus();
  }
}

function appendChatMessage(role, contentHtml) {
  const wrapper = document.createElement("div");
  wrapper.className = role === "user" ? "flex justify-end" : "flex justify-start";
  const bubble = document.createElement("div");
  bubble.className =
    role === "user"
      ? "max-w-[85%] rounded-xl px-3.5 py-2 text-xs theme-accent-pill"
      : "w-full rounded-xl border theme-inset p-3 text-xs theme-text-secondary space-y-2.5";
  bubble.innerHTML = contentHtml;
  wrapper.appendChild(bubble);
  els.chatMessages.appendChild(wrapper);
  els.chatMessages.scrollTop = els.chatMessages.scrollHeight;
  return bubble;
}

function renderChatReply(data) {
  const replyParagraphs = (data.reply || "")
    .split("\n")
    .map((l) => l.trim())
    .filter(Boolean)
    .map((l) => `<p class="leading-relaxed">${formatInlineMarkdown(l)}</p>`)
    .join("");

  const queriesHtml = (data.search_queries || []).length
    ? `<div class="text-[10px] font-mono theme-text-muted">Searched HN: ${data.search_queries.map((q) => `<code>${escapeHtml(q)}</code>`).join(", ")}</div>`
    : "";

  const storiesHtml = (data.stories || []).length
    ? `<div class="space-y-1.5 pt-2 border-t theme-border">
        ${data.stories
          .map(
            (s) => `
          <div class="rounded-lg border theme-surface p-2 flex items-start justify-between gap-2">
            <div class="min-w-0">
              <a href="${escapeHtml(s.url)}" target="_blank" rel="noopener noreferrer" class="font-medium theme-text-primary hover:underline block truncate">
                ${escapeHtml(s.title)} ↗
              </a>
              <div class="text-[10px] font-mono theme-text-muted">
                ${escapeHtml(s.domain)} • ▲ ${s.score} • ${s.descendants} comments
              </div>
            </div>
            <button
              type="button"
              data-chat-comments="${s.id}"
              class="chat-open-comments shrink-0 px-2 py-1 rounded border theme-inset text-[10px] font-mono theme-text-secondary cursor-pointer"
            >
              Read
            </button>
          </div>
        `
          )
          .join("")}
      </div>`
    : "";

  return `${queriesHtml}${replyParagraphs}${storiesHtml}`;
}

async function sendChatMessage(messageText) {
  const msg = messageText.trim();
  if (!msg) return;

  appendChatMessage("user", escapeHtml(msg));
  state.chatHistory.push({ role: "user", content: msg });
  els.chatInput.value = "";
  els.chatSendBtn.disabled = true;

  const loadingBubble = appendChatMessage(
    "assistant",
    `<span class="font-mono theme-text-muted animate-pulse">Searching Hacker News & thinking with ${escapeHtml(state.ollama.model)}...</span>`
  );

  try {
    const res = await fetch("/api/chat", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        message: msg,
        history: state.chatHistory.slice(-6),
        model: state.ollama.model,
      }),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.detail || `HTTP ${res.status}`);

    state.chatHistory.push({ role: "assistant", content: data.reply || "" });
    loadingBubble.innerHTML = renderChatReply(data);
    loadingBubble.querySelectorAll(".chat-open-comments").forEach((btn) => {
      btn.addEventListener("click", () => openCommentDrawer(Number(btn.dataset.chatComments), false));
    });
  } catch (err) {
    loadingBubble.innerHTML = `<p class="text-red-500">${escapeHtml(err.message)}</p>`;
  } finally {
    els.chatSendBtn.disabled = !(state.ollama.available && state.ollama.model_installed);
    els.chatMessages.scrollTop = els.chatMessages.scrollHeight;
  }
}

els.themeSelect.addEventListener("change", (e) => applyTheme(e.target.value));
els.chatToggleBtn.addEventListener("click", () => toggleChatPanel());
els.chatCloseBtn.addEventListener("click", () => toggleChatPanel(false));
els.chatClearBtn.addEventListener("click", () => {
  state.chatHistory = [];
  const firstChild = els.chatMessages.firstElementChild;
  els.chatMessages.innerHTML = "";
  if (firstChild) els.chatMessages.appendChild(firstChild);
});
els.chatForm.addEventListener("submit", (e) => {
  e.preventDefault();
  sendChatMessage(els.chatInput.value);
});
document.querySelectorAll(".chat-suggestion").forEach((btn) => {
  btn.addEventListener("click", () => sendChatMessage(btn.dataset.chatPrompt));
});
els.refreshBtn.addEventListener("click", () => fetchStories(true));
els.generateBriefingBtn.addEventListener("click", () => generateDailyBriefing(false));
els.toggleBriefingBtn.addEventListener("click", () => setBriefingExpanded(!state.briefingExpanded));
els.drawerSummarizeBtn.addEventListener("click", summarizeActiveThread);
els.closeDrawerBtn.addEventListener("click", closeDrawer);
els.drawerBackdrop.addEventListener("click", closeDrawer);

// Init
applyTheme(localStorage.getItem("hn-pulse-theme") || "obsidian");
fetchOllamaStatus();
fetchBriefingHistory();
fetchStories();
