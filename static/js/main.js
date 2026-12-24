import { applyTheme } from "./theme.js?v=20";
import { showToast } from "./toast.js?v=20";
import {
  escapeHtml,
  formatInlineMarkdown,
  renderBulletSummary,
  sanitizeHnHtml,
  timeAgo,
} from "./utils.js?v=20";

const CATEGORIES = [
  "AI & LLMs",
  "Agents & Tooling",
  "Open Weights",
  "Infra & Hardware",
  "All Tech",
  "Saved",
];

const CONTENT_TYPES = ["Paper", "Repo", "Show HN", "Ask HN", "Video", "PDF", "Article"];

const CONTENT_TYPE_STYLES = {
  Paper: "border-sky-400/40 bg-sky-500/10 text-sky-600 dark:text-sky-300",
  Repo: "border-emerald-400/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300",
  "Show HN": "border-amber-400/40 bg-amber-500/10 text-amber-700 dark:text-amber-300",
  "Ask HN": "border-violet-400/40 bg-violet-500/10 text-violet-700 dark:text-violet-300",
  Video: "border-rose-400/40 bg-rose-500/10 text-rose-700 dark:text-rose-300",
  PDF: "border-orange-400/40 bg-orange-500/10 text-orange-700 dark:text-orange-300",
  Article: "theme-inset theme-text-muted",
};

function getInitialLastSeen() {
  const raw = Number(localStorage.getItem("hn-pulse-last-seen"));
  if (Number.isFinite(raw) && raw > 0) return raw;
  const now = Math.floor(Date.now() / 1000);
  localStorage.setItem("hn-pulse-last-seen", String(now));
  return now;
}

function getSavedModelForProvider(provider) {
  const key = `hn-pulse-model-${provider}`;
  const specific = localStorage.getItem(key);
  if (specific) return specific;
  if (provider === "ollama") return localStorage.getItem("hn-pulse-model") || "";
  return "";
}

function getProviderLabel(provider = state.provider) {
  return provider === "agy" ? "Antigravity" : "Ollama";
}

const initialProvider = localStorage.getItem("hn-pulse-provider") === "agy" ? "agy" : "ollama";

const state = {
  category: "AI & LLMs",
  contentType: "All",
  unreadOnly: false,
  density: localStorage.getItem("hn-pulse-density") === "compact" ? "compact" : "editorial",
  lastSeenAt: getInitialLastSeen(),
  sort: "pulse",
  query: "",
  stories: [],
  categoryCounts: {},
  contentTypeCounts: {},
  unreadCount: 0,
  provider: initialProvider,
  selectedModel: getSavedModelForProvider(initialProvider),
  ollama: {
    provider: initialProvider,
    available: false,
    model: initialProvider === "agy" ? "gemini-4-hydrogen-low" : "gemma4:e2b",
    model_installed: false,
    installed_models: [],
    quota: null,
    reason: "Checking...",
  },
  activeStoryId: null,
  drawerTab: "comments",
  focusedIndex: -1,
  briefingExpanded: true,
  briefingHistory: [],
  chatOpen: false,
  chatHistory: [],
  expandedPreviews: {},
  previews: {},
  loadingPreviews: {},
  articles: {},
};

const els = {
  storyFeed: document.getElementById("storyFeed"),
  categoryPills: document.getElementById("categoryPills"),
  contentTypeChips: document.getElementById("contentTypeChips"),
  markSeenBtn: document.getElementById("markSeenBtn"),
  markSeenLabel: document.getElementById("markSeenLabel"),
  unreadToggleBtn: document.getElementById("unreadToggleBtn"),
  unreadCountBadge: document.getElementById("unreadCountBadge"),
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
  modelSelectWrap: document.getElementById("modelSelectWrap"),
  modelSelect: document.getElementById("modelSelect"),
  quotaBadge: document.getElementById("quotaBadge"),
  quota5hWrap: document.getElementById("quota5hWrap"),
  quota5hBar: document.getElementById("quota5hBar"),
  quota5hText: document.getElementById("quota5hText"),
  quotaWeeklyWrap: document.getElementById("quotaWeeklyWrap"),
  quotaWeeklyBar: document.getElementById("quotaWeeklyBar"),
  quotaWeeklyText: document.getElementById("quotaWeeklyText"),
  briefingSubtitle: document.getElementById("briefingSubtitle"),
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
  drawerContentType: document.getElementById("drawerContentType"),
  drawerTitle: document.getElementById("drawerTitle"),
  drawerDomain: document.getElementById("drawerDomain"),
  drawerMeta: document.getElementById("drawerMeta"),
  drawerArticleLink: document.getElementById("drawerArticleLink"),
  drawerHnLink: document.getElementById("drawerHnLink"),
  drawerSummarizeBtn: document.getElementById("drawerSummarizeBtn"),
  drawerSummarizeText: document.getElementById("drawerSummarizeText"),
  drawerTabComments: document.getElementById("drawerTabComments"),
  drawerTabArticle: document.getElementById("drawerTabArticle"),
  drawerReadingMeta: document.getElementById("drawerReadingMeta"),
  drawerCommentsView: document.getElementById("drawerCommentsView"),
  drawerArticleView: document.getElementById("drawerArticleView"),
  drawerSummaryBox: document.getElementById("drawerSummaryBox"),
  drawerSummaryTitle: document.getElementById("drawerSummaryTitle"),
  drawerSummaryModel: document.getElementById("drawerSummaryModel"),
  drawerSummaryContent: document.getElementById("drawerSummaryContent"),
  drawerComments: document.getElementById("drawerComments"),
  articleAiBar: document.getElementById("articleAiBar"),
  articleExplainSimpleBtn: document.getElementById("articleExplainSimpleBtn"),
  articleKeyClaimsBtn: document.getElementById("articleKeyClaimsBtn"),
  articleByline: document.getElementById("articleByline"),
  articleAiBox: document.getElementById("articleAiBox"),
  articleAiLabel: document.getElementById("articleAiLabel"),
  articleAiModel: document.getElementById("articleAiModel"),
  articleAiContent: document.getElementById("articleAiContent"),
  drawerArticleBody: document.getElementById("drawerArticleBody"),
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

function formatModelDisplayName(modelId) {
  if (!modelId) return "";
  const m = modelId.match(/^gemini-(?:4-)?([a-z]+)-([a-z]+)$/i);
  if (m) {
    const family = m[1].charAt(0).toUpperCase() + m[1].slice(1).toLowerCase();
    const effortMap = { low: "Low", medium: "Med", high: "High", xhigh: "XHigh" };
    const effort = effortMap[m[2].toLowerCase()] || m[2];
    return `${family} · ${effort}`;
  }
  return modelId;
}

function renderProviderButtons() {
  document.querySelectorAll(".provider-btn").forEach((btn) => {
    const active = btn.dataset.provider === state.provider;
    btn.className = `provider-btn px-2.5 py-0.5 rounded-md text-[11px] font-medium transition cursor-pointer whitespace-nowrap ${
      active
        ? "theme-accent-btn border font-semibold"
        : "theme-text-muted hover:opacity-85 border border-transparent"
    }`;
    btn.setAttribute("aria-pressed", String(active));
  });
}

function applyQuotaMeter(wrapEl, barEl, textEl, pct) {
  if (pct == null) {
    wrapEl.classList.add("hidden");
    return;
  }
  const clamped = Math.max(0, Math.min(100, Math.round(pct)));
  barEl.style.width = `${clamped}%`;
  barEl.classList.toggle("warn", clamped >= 20 && clamped < 50);
  barEl.classList.toggle("crit", clamped < 20);
  textEl.textContent = `${clamped}%`;
  wrapEl.classList.remove("hidden");
}

async function fetchOllamaStatus(refresh = false) {
  renderProviderButtons();
  els.ollamaLabel.textContent = "checking...";
  els.ollamaLabel.classList.remove("hidden");
  els.modelSelectWrap.classList.add("hidden");
  els.quotaBadge.classList.add("hidden");

  try {
    const params = new URLSearchParams({ provider: state.provider });
    if (state.selectedModel) params.set("model", state.selectedModel);
    if (refresh) params.set("refresh", "true");
    const res = await fetch(`/api/llm/status?${params.toString()}`);
    const data = await res.json();
    state.ollama = data;
    if (!state.selectedModel && data.model) {
      state.selectedModel = data.model;
    }
  } catch {
    state.ollama = {
      provider: state.provider,
      available: false,
      model: state.selectedModel || (state.provider === "agy" ? "gemini-4-hydrogen-low" : "gemma4:e2b"),
      model_installed: false,
      installed_models: [],
      quota: null,
      reason: `Unable to reach backend status endpoint for ${getProviderLabel()}.`,
    };
  }
  updateOllamaUI();
}

function updateOllamaUI() {
  const { available, model, model_installed, installed_models = [], quota, reason } = state.ollama;
  const provName = getProviderLabel(state.provider);
  renderProviderButtons();
  els.briefingSubtitle.textContent =
    state.provider === "agy"
      ? "Antigravity Pro synthesis of today's top 10 AI & Systems stories"
      : "Local Ollama synthesis of today's top 10 AI & Systems stories";

  if (available && installed_models.length > 0) {
    els.modelSelect.innerHTML = installed_models
      .map(
        (m) =>
          `<option value="${escapeHtml(m)}" ${m === model ? "selected" : ""}>${escapeHtml(formatModelDisplayName(m))}</option>`
      )
      .join("");
    els.modelSelectWrap.classList.remove("hidden");
    els.ollamaLabel.classList.add("hidden");
  } else {
    els.modelSelectWrap.classList.add("hidden");
    els.ollamaLabel.classList.remove("hidden");
  }

  if (state.provider === "agy" && quota && (quota.five_hour_pct != null || quota.weekly_pct != null)) {
    applyQuotaMeter(els.quota5hWrap, els.quota5hBar, els.quota5hText, quota.five_hour_pct);
    applyQuotaMeter(els.quotaWeeklyWrap, els.quotaWeeklyBar, els.quotaWeeklyText, quota.weekly_pct);
    const tipParts = [];
    if (quota.five_hour_reset) tipParts.push(`5h resets ${quota.five_hour_reset}`);
    if (quota.weekly_reset) tipParts.push(`Weekly resets ${quota.weekly_reset}`);
    els.quotaBadge.title = `Antigravity Pro quota (${tipParts.join(" • ")})`;
    els.quotaBadge.classList.remove("hidden");
  } else {
    els.quotaBadge.classList.add("hidden");
  }

  const displayModel = formatModelDisplayName(model);
  if (available && model_installed) {
    els.ollamaDot.className = "w-2 h-2 rounded-full bg-emerald-500 dark:bg-emerald-400 shrink-0";
    if (!installed_models.length) els.ollamaLabel.textContent = displayModel;
    els.ollamaBadge.title = `Connected to ${provName} (${model} ready)`;
    els.generateBriefingBtn.disabled = false;
    els.generateBriefingBtn.title = `Generate Daily AI Briefing using ${provName} (${model})`;
    els.drawerSummarizeBtn.disabled = false;
    els.drawerSummarizeBtn.title = `Summarize top 10 comments using ${provName} (${model})`;
    els.articleExplainSimpleBtn.disabled = false;
    els.articleExplainSimpleBtn.title = `Explain this article simply using ${provName} (${model})`;
    els.articleKeyClaimsBtn.disabled = false;
    els.articleKeyClaimsBtn.title = `Extract key claims & caveats using ${provName} (${model})`;
    els.chatSendBtn.disabled = false;
    els.chatModelBadge.textContent = `${provName} • ${displayModel}`;
  } else if (available && !model_installed) {
    els.ollamaDot.className = "w-2 h-2 rounded-full bg-amber-400 shrink-0";
    els.ollamaLabel.textContent = state.provider === "ollama" ? `pull ${model}` : "select model";
    els.ollamaBadge.title = reason || `Model ${model} unavailable`;
    els.generateBriefingBtn.disabled = true;
    els.generateBriefingBtn.title = reason || `Model ${model} unavailable`;
    els.drawerSummarizeBtn.disabled = true;
    els.drawerSummarizeBtn.title = reason || `Model ${model} unavailable`;
    els.articleExplainSimpleBtn.disabled = true;
    els.articleExplainSimpleBtn.title = reason || `Model ${model} unavailable`;
    els.articleKeyClaimsBtn.disabled = true;
    els.articleKeyClaimsBtn.title = reason || `Model ${model} unavailable`;
    els.chatSendBtn.disabled = true;
    els.chatModelBadge.textContent = "model missing";
  } else {
    els.ollamaDot.className = "w-2 h-2 rounded-full bg-slate-400 dark:bg-slate-500 shrink-0";
    els.ollamaLabel.textContent = "Offline";
    const offlineTip = reason || `${provName} is unavailable. Switch providers or start ${provName}.`;
    els.ollamaBadge.title = offlineTip;
    els.generateBriefingBtn.disabled = true;
    els.generateBriefingBtn.title = offlineTip;
    els.drawerSummarizeBtn.disabled = true;
    els.drawerSummarizeBtn.title = offlineTip;
    els.articleExplainSimpleBtn.disabled = true;
    els.articleExplainSimpleBtn.title = offlineTip;
    els.articleKeyClaimsBtn.disabled = true;
    els.articleKeyClaimsBtn.title = offlineTip;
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
      state.contentType = "All";
      state.focusedIndex = -1;
      fetchStories();
    });
  });
}

function renderContentTypeChips() {
  const totalInCategory = Object.values(state.contentTypeCounts).reduce((a, b) => a + b, 0);
  const availableTypes = CONTENT_TYPES.filter((ct) => (state.contentTypeCounts[ct] ?? 0) > 0 || state.contentType === ct);
  const chipList = [
    { key: "All", label: "All types", count: totalInCategory },
    ...availableTypes.map((ct) => ({ key: ct, label: ct, count: state.contentTypeCounts[ct] ?? 0 })),
  ];

  els.contentTypeChips.innerHTML = chipList
    .map((chip) => {
      const active = state.contentType === chip.key;
      const cls = active
        ? "theme-accent-btn border font-semibold"
        : "theme-inset border theme-text-muted hover:opacity-90";
      return `
        <button
          type="button"
          data-content-type="${escapeHtml(chip.key)}"
          class="content-type-chip inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-[11px] font-mono transition cursor-pointer ${cls}"
        >
          <span>${escapeHtml(chip.label)}</span>
          <span class="opacity-70">${chip.count}</span>
        </button>
      `;
    })
    .join("");

  document.querySelectorAll(".content-type-chip").forEach((btn) => {
    btn.addEventListener("click", () => {
      state.contentType = btn.dataset.contentType;
      state.focusedIndex = -1;
      fetchStories();
    });
  });
}

function renderViewControls() {
  els.unreadCountBadge.textContent = String(state.unreadCount);
  els.unreadToggleBtn.setAttribute("aria-pressed", String(state.unreadOnly));
  els.unreadToggleBtn.className = `inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md border text-xs font-medium transition cursor-pointer ${
    state.unreadOnly
      ? "theme-accent-btn"
      : "theme-surface-interactive theme-text-secondary"
  }`;

  document.querySelectorAll(".density-btn").forEach((btn) => {
    const active = btn.dataset.density === state.density;
    btn.className = `density-btn px-2 py-1 rounded-md text-[11px] font-medium transition cursor-pointer ${
      active ? "theme-accent-btn border" : "theme-text-muted hover:opacity-80"
    }`;
  });

  const newCount = state.stories.filter((s) => isStoryNew(s)).length;
  els.markSeenBtn.classList.toggle("hidden", newCount === 0);
  if (newCount > 0) {
    els.markSeenLabel.textContent = `${newCount} new • Mark seen`;
  }
}

function isStoryNew(story) {
  return Boolean(story.first_seen_at && story.first_seen_at > state.lastSeenAt);
}

function renderContentTypeBadge(contentType) {
  const ct = contentType || "Article";
  const style = CONTENT_TYPE_STYLES[ct] || CONTENT_TYPE_STYLES.Article;
  return `<span class="px-1.5 py-0.5 rounded border text-[10px] font-mono font-medium shrink-0 ${style}">${escapeHtml(ct)}</span>`;
}

function renderVelocityBadge(story, compact = false) {
  const rate = Number(story.points_per_hour || 0);
  if (rate < 5) return "";
  if (story.is_rising) {
    const label = compact ? `🔥 +${rate}/h` : `🔥 +${rate} pts/hr`;
    const title = story.score_delta > 0
      ? `Rising fast (+${story.score_delta} pts since first seen)`
      : `High momentum (~${rate} pts/hr since posted)`;
    return `<span class="font-mono text-[11px] font-semibold text-amber-500 dark:text-amber-400 shrink-0" title="${escapeHtml(title)}">${label}</span>`;
  }
  const label = compact ? `+${rate}/h` : `+${rate} pts/hr`;
  return `<span class="font-mono text-[11px] theme-text-muted shrink-0" title="Estimated momentum">${label}</span>`;
}

function renderSortButtons() {
  document.querySelectorAll(".sort-btn").forEach((btn) => {
    const active = btn.dataset.sort === state.sort;
    btn.className = `sort-btn px-2.5 py-1 rounded-md text-xs font-medium transition cursor-pointer ${
      active ? "theme-accent-btn border" : "theme-text-muted hover:opacity-80"
    }`;
  });
}

function renderSkeletons() {
  els.storyFeed.innerHTML = Array.from({ length: 6 })
    .map(
      () => `
      <div class="rounded-xl border theme-surface p-4 animate-pulse space-y-3">
        <div class="h-4 bg-slate-500/20 rounded w-3/4"></div>
        <div class="h-3 bg-slate-500/10 rounded w-1/3"></div>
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
      <div class="mt-3 pt-3 border-t theme-border text-xs font-mono theme-text-muted animate-pulse">
        Fetching brief summary...
      </div>
    `;
  }

  if (!preview) return "";

  const sourceBadge =
    preview.source === "ai"
      ? `<span class="text-[11px] font-mono theme-accent-text">AI BRIEF • ${escapeHtml(preview.model || state.ollama.model)}</span>`
      : `<span class="text-[11px] font-mono theme-text-muted">ARTICLE EXCERPT</span>`;

  return `
    <div class="mt-3.5 pt-3.5 border-t theme-border space-y-2.5" data-preview-panel>
      <div class="flex items-center justify-between gap-2">
        ${sourceBadge}
        <a
          href="${escapeHtml(story.url)}"
          target="_blank"
          rel="noopener noreferrer"
          class="inline-flex items-center gap-1 text-xs font-medium theme-accent-text hover:underline"
        >
          Open Article ↗
        </a>
      </div>
      <p class="text-sm theme-text-secondary leading-relaxed">
        ${escapeHtml(preview.summary)}
      </p>
    </div>
  `;
}

async function markRead(storyId) {
  const target = state.stories.find((s) => s.id === storyId);
  if (target && !target.is_read) {
    target.is_read = true;
    state.unreadCount = Math.max(0, state.unreadCount - 1);
    renderViewControls();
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
  showToast(nextBookmarked ? "Saved to bookmarks" : "Removed from bookmarks");

  try {
    await fetch(`/api/bookmarks/${storyId}`, {
      method: nextBookmarked ? "POST" : "DELETE",
    });
  } catch {
    showToast("Failed to update bookmark", "error");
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
    // Hybrid optimization: keep inline card previews local (Ollama/excerpt) to avoid burning Pro quota
    const res = await fetch(`/api/item/${storyId}/preview`);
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

function renderStoryCardEditorial(story, idx, aiReady, aiTooltip) {
  const rank = idx + 1;
  const isExpanded = Boolean(state.expandedPreviews[story.id]);
  const isFocused = state.focusedIndex === idx;
  const borderClass = isFocused || isExpanded ? "theme-accent-ring" : "";
  const isNew = isStoryNew(story);

  const categoryBadge =
    story.category !== "All Tech"
      ? `<span class="px-2 py-0.5 rounded theme-accent-btn border text-[11px] font-medium">${escapeHtml(story.category)}</span>`
      : `<span class="px-2 py-0.5 rounded theme-inset border theme-text-muted text-[11px] font-medium">All Tech</span>`;

  const newBadge = isNew
    ? `<span class="inline-flex items-center gap-1 text-[10px] font-mono uppercase font-semibold px-1.5 py-0.5 rounded border border-emerald-400/45 bg-emerald-500/15 text-emerald-600 dark:text-emerald-300"><span class="w-1.5 h-1.5 rounded-full bg-emerald-500"></span>NEW</span>`
    : "";

  const readBadge = story.is_read
    ? `<span class="text-[10px] font-mono uppercase px-1.5 py-0.5 rounded theme-inset border theme-text-muted">Read</span>`
    : "";

  return `
    <article
      data-story-card="${story.id}"
      data-story-idx="${idx}"
      aria-expanded="${isExpanded}"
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
              ${newBadge}
              ${categoryBadge}
              ${renderContentTypeBadge(story.content_type)}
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
              ${renderVelocityBadge(story, false)}
              <span>by ${escapeHtml(story.by)}</span>
              <span>${timeAgo(story.time)}</span>
            </div>

            <div class="flex flex-wrap items-center gap-2">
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
                data-reader-id="${story.id}"
                title="Open in-app Reader Mode (r)"
                class="open-reader-btn inline-flex items-center gap-1 px-2.5 py-1 rounded-md border theme-inset theme-text-secondary hover:opacity-90 text-xs transition cursor-pointer"
              >
                <span>Reader</span>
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
}

function renderStoryCardCompact(story, idx, aiReady, aiTooltip) {
  const rank = idx + 1;
  const isExpanded = Boolean(state.expandedPreviews[story.id]);
  const isFocused = state.focusedIndex === idx;
  const borderClass = isFocused || isExpanded ? "theme-accent-ring" : "";
  const isNew = isStoryNew(story);

  const newDot = isNew
    ? `<span class="w-2 h-2 rounded-full bg-emerald-500 shrink-0" title="New since last visit"></span>`
    : `<span class="w-2 h-2 shrink-0"></span>`;

  return `
    <article
      data-story-card="${story.id}"
      data-story-idx="${idx}"
      aria-expanded="${isExpanded}"
      title="Click row for a brief description"
      class="story-card rounded-lg border theme-surface-interactive ${borderClass} transition px-3 py-2 cursor-pointer"
    >
      <div class="flex flex-wrap sm:flex-nowrap items-center justify-between gap-2.5">
        <div class="flex items-center gap-2 min-w-0 flex-1">
          <span class="hidden sm:inline-block w-6 text-right font-mono text-[11px] theme-text-muted shrink-0">${String(rank).padStart(2, "0")}</span>
          ${newDot}
          ${renderContentTypeBadge(story.content_type)}
          <a
            href="${escapeHtml(story.url)}"
            target="_blank"
            rel="noopener noreferrer"
            data-article-link="${story.id}"
            class="story-article-link text-[13px] font-medium ${story.is_read ? "theme-text-muted" : "theme-text-primary"} hover:underline truncate"
          >
            ${escapeHtml(story.title)}
          </a>
          <span class="hidden md:inline font-mono text-[11px] theme-text-muted shrink-0">(${escapeHtml(story.domain)})</span>
        </div>

        <div class="flex items-center gap-2 shrink-0 ml-auto">
          <span class="font-mono text-[11px] theme-text-secondary">▲ ${story.score}</span>
          ${renderVelocityBadge(story, true)}
          <button
            type="button"
            data-bookmark-id="${story.id}"
            title="${story.bookmarked ? "Remove bookmark (b)" : "Save story (b)"}"
            class="bookmark-btn px-1.5 py-0.5 rounded border ${
              story.bookmarked
                ? "border-amber-400/50 bg-amber-400/10 text-amber-500 dark:text-amber-400"
                : "theme-inset theme-text-muted hover:text-amber-500"
            } text-[11px] cursor-pointer"
          >
            ${story.bookmarked ? "★" : "☆"}
          </button>
          <button
            type="button"
            data-reader-id="${story.id}"
            title="Reader Mode (r)"
            class="open-reader-btn px-1.5 py-0.5 rounded border theme-inset text-[11px] font-mono theme-text-secondary cursor-pointer"
          >
            R
          </button>
          <button
            type="button"
            data-story-id="${story.id}"
            title="Open comments (c)"
            class="open-comments-btn px-1.5 py-0.5 rounded border theme-inset text-[11px] font-mono theme-text-secondary cursor-pointer"
          >
            💬 ${story.descendants}
          </button>
          <button
            type="button"
            data-story-id="${story.id}"
            title="${escapeHtml(aiTooltip)}"
            ${aiReady ? "" : "disabled"}
            class="summarize-story-btn px-1.5 py-0.5 rounded border theme-accent-btn text-[10px] font-mono font-medium cursor-pointer disabled:opacity-35 disabled:cursor-not-allowed"
          >
            TL;DR
          </button>
        </div>
      </div>

      ${renderPreviewPanel(story)}
    </article>
  `;
}

function renderStories() {
  renderCategories();
  renderContentTypeChips();
  renderViewControls();
  renderSortButtons();

  els.storyFeed.className = state.density === "compact" ? "space-y-1.5" : "space-y-3";

  if (!state.stories.length) {
    const emptyMsg =
      state.category === "Saved"
        ? "No saved stories yet. Click the ★ icon on any story to save it."
        : state.unreadOnly || state.contentType !== "All"
        ? 'No stories matched your active filters. <button id="resetFiltersBtn" class="theme-accent-text hover:underline cursor-pointer">Clear filters</button>.'
        : 'No stories matched your current filter. Try switching to <button id="resetToAllBtn" class="theme-accent-text hover:underline cursor-pointer">All Tech</button>.';
    els.storyFeed.innerHTML = `
      <div class="rounded-xl border theme-surface p-10 text-center theme-text-muted text-sm">
        ${emptyMsg}
      </div>
    `;
    document.getElementById("resetToAllBtn")?.addEventListener("click", () => {
      state.category = "All Tech";
      state.contentType = "All";
      state.unreadOnly = false;
      state.query = "";
      els.searchInput.value = "";
      els.mobileSearchInput.value = "";
      fetchStories();
    });
    document.getElementById("resetFiltersBtn")?.addEventListener("click", () => {
      state.contentType = "All";
      state.unreadOnly = false;
      fetchStories();
    });
    return;
  }

  const aiReady = state.ollama.available && state.ollama.model_installed;
  const aiTooltip = aiReady
    ? `Summarize top 10 comments with ${state.ollama.model}`
    : state.ollama.reason || "Start local Ollama to summarize discussions";

  els.storyFeed.innerHTML = state.stories
    .map((story, idx) =>
      state.density === "compact"
        ? renderStoryCardCompact(story, idx, aiReady, aiTooltip)
        : renderStoryCardEditorial(story, idx, aiReady, aiTooltip)
    )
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

  document.querySelectorAll(".open-reader-btn").forEach((btn) => {
    btn.addEventListener("click", (e) => {
      e.stopPropagation();
      openCommentDrawer(Number(btn.dataset.readerId), false, "article");
    });
  });

  document.querySelectorAll(".open-comments-btn").forEach((btn) => {
    btn.addEventListener("click", (e) => {
      e.stopPropagation();
      openCommentDrawer(Number(btn.dataset.storyId), false, "comments");
    });
  });

  document.querySelectorAll(".summarize-story-btn").forEach((btn) => {
    btn.addEventListener("click", (e) => {
      e.stopPropagation();
      openCommentDrawer(Number(btn.dataset.storyId), true, "comments");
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
      content_type: state.contentType,
      unread_only: String(state.unreadOnly),
      sort: state.sort,
      q: state.query,
      refresh: String(refresh),
    });
    const res = await fetch(`/api/stories?${params.toString()}`);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = await res.json();
    state.stories = data.stories || [];
    state.categoryCounts = data.category_counts || {};
    state.contentTypeCounts = data.content_type_counts || {};
    state.unreadCount = data.unread_count ?? 0;
    const cacheStatus = data.cache_hit ? "cached" : "live";
    els.cacheMeta.textContent = `${state.stories.length} stories • ${cacheStatus} ${timeAgo(Math.floor(data.cached_at))}`;
    renderStories();
    if (refresh) showToast("Stories refreshed from Hacker News");
  } catch (err) {
    showToast(`Failed to load stories: ${err.message}`, "error");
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
  els.toggleBriefingBtn.setAttribute("aria-expanded", String(expanded));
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
  els.briefingContent.innerHTML = `<p class="text-xs font-mono theme-text-muted animate-pulse">Reading top 10 AI stories with ${escapeHtml(state.ollama.model)}...</p>`;

  try {
    const res = await fetch("/api/summarize", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        mode: "briefing",
        refresh,
        provider: state.provider,
        model: state.ollama.model,
      }),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.detail || "Failed to generate briefing");
    displayBriefingData(data);
    els.briefingBtnText.textContent = "Regenerate";
    fetchBriefingHistory();
  } catch (err) {
    els.briefingContent.innerHTML = `<p class="text-xs text-red-500">${escapeHtml(err.message)}</p>`;
    els.briefingBtnText.textContent = "Retry Briefing";
  } finally {
    els.generateBriefingBtn.disabled = !(state.ollama.available && state.ollama.model_installed);
  }
}

function renderCommentTree(comments, depth = 0) {
  if (!comments || !comments.length) return "";
  return comments
    .map((c) => {
      const indentClass = depth > 0 ? "ml-4 sm:ml-6 pl-3.5 border-l theme-border" : "";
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

function renderArticleBlocks(blocks) {
  if (!blocks || !blocks.length) return "";
  const out = [];
  let listBuf = [];

  const flushList = () => {
    if (listBuf.length) {
      out.push(`<ul>${listBuf.map((t) => `<li>${escapeHtml(t)}</li>`).join("")}</ul>`);
      listBuf = [];
    }
  };

  for (const b of blocks) {
    if (b.type === "li") {
      listBuf.push(b.text);
      continue;
    }
    flushList();
    if (b.type === "h2") out.push(`<h2>${escapeHtml(b.text)}</h2>`);
    else if (b.type === "h3") out.push(`<h3>${escapeHtml(b.text)}</h3>`);
    else if (b.type === "blockquote") out.push(`<blockquote>${escapeHtml(b.text)}</blockquote>`);
    else if (b.type === "pre") out.push(`<pre><code>${escapeHtml(b.text)}</code></pre>`);
    else out.push(`<p>${escapeHtml(b.text)}</p>`);
  }
  flushList();
  return out.join("");
}

function updateDrawerTabUI() {
  const isArticle = state.drawerTab === "article";
  els.drawerTabComments.setAttribute("aria-selected", String(!isArticle));
  els.drawerTabArticle.setAttribute("aria-selected", String(isArticle));
  els.drawerTabComments.className = `drawer-tab-btn px-3 py-1 rounded-md text-xs font-medium transition cursor-pointer ${
    !isArticle ? "theme-accent-btn border" : "theme-text-muted hover:opacity-80"
  }`;
  els.drawerTabArticle.className = `drawer-tab-btn px-3 py-1 rounded-md text-xs font-medium transition cursor-pointer ${
    isArticle ? "theme-accent-btn border" : "theme-text-muted hover:opacity-80"
  }`;
  els.drawerCommentsView.classList.toggle("hidden", isArticle);
  els.drawerArticleView.classList.toggle("hidden", !isArticle);
  els.drawerSummarizeBtn.classList.toggle("hidden", isArticle);
  if (!isArticle) {
    els.drawerReadingMeta.classList.add("hidden");
  } else if (state.activeStoryId && state.articles[state.activeStoryId]?.reading_time_min) {
    const a = state.articles[state.activeStoryId];
    els.drawerReadingMeta.textContent = `${a.reading_time_min} min read • ${a.word_count} words`;
    els.drawerReadingMeta.classList.remove("hidden");
  }
}

async function loadArticleForDrawer(storyId) {
  els.articleAiBox.classList.add("hidden");
  els.articleAiContent.innerHTML = "";
  const cached = state.articles[storyId];
  if (cached) {
    renderArticleView(cached);
    return;
  }

  els.articleAiBar.classList.add("hidden");
  els.drawerReadingMeta.classList.add("hidden");
  els.drawerArticleBody.innerHTML = `<p class="text-xs font-mono theme-text-muted animate-pulse py-6">Extracting readable article...</p>`;

  try {
    const res = await fetch(`/api/item/${storyId}/article`);
    const data = await res.json();
    if (!res.ok) throw new Error(data.detail || `HTTP ${res.status}`);
    if (state.activeStoryId !== storyId) return;
    state.articles[storyId] = data;
    renderArticleView(data);
  } catch (err) {
    if (state.activeStoryId !== storyId) return;
    els.drawerArticleBody.innerHTML = `<p class="text-sm text-red-500 py-6">${escapeHtml(err.message)}</p>`;
  }
}

function renderArticleView(article) {
  if (!article.blocks || !article.blocks.length) {
    els.articleAiBar.classList.add("hidden");
    els.drawerReadingMeta.classList.add("hidden");
    els.drawerArticleBody.innerHTML = `
      <div class="rounded-xl border theme-surface p-5 space-y-3">
        <p class="text-sm theme-text-secondary">${escapeHtml(article.message || "Reader Mode is unavailable for this link.")}</p>
        <a href="${escapeHtml(article.url)}" target="_blank" rel="noopener noreferrer" class="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border theme-accent-btn text-xs font-semibold">
          Open External Article ↗
        </a>
      </div>
    `;
    return;
  }

  els.articleAiBar.classList.remove("hidden");
  els.articleByline.textContent = article.byline ? `by ${article.byline}` : "";
  els.drawerReadingMeta.textContent = `${article.reading_time_min} min read • ${article.word_count} words`;
  els.drawerReadingMeta.classList.remove("hidden");
  els.drawerArticleBody.innerHTML = renderArticleBlocks(article.blocks);
}

async function explainActiveArticle(mode) {
  if (!state.activeStoryId) return;
  els.articleExplainSimpleBtn.disabled = true;
  els.articleKeyClaimsBtn.disabled = true;
  els.articleAiBox.classList.remove("hidden");
  els.articleAiLabel.textContent =
    mode === "simple"
      ? `EXPLAINED SIMPLY • ${getProviderLabel().toUpperCase()}`
      : `KEY CLAIMS & CAVEATS • ${getProviderLabel().toUpperCase()}`;
  els.articleAiModel.textContent = state.ollama.model;
  els.articleAiContent.innerHTML = `<p class="text-xs font-mono theme-text-muted animate-pulse">Analyzing article with ${escapeHtml(getProviderLabel())} (${escapeHtml(state.ollama.model)})...</p>`;

  try {
    const res = await fetch(`/api/item/${state.activeStoryId}/article/explain`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        mode,
        provider: state.provider,
        model: state.ollama.model,
      }),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.detail || `HTTP ${res.status}`);
    els.articleAiContent.innerHTML =
      mode === "claims"
        ? renderBulletSummary(data.analysis)
        : `<p class="leading-relaxed">${formatInlineMarkdown(data.analysis)}</p>`;
  } catch (err) {
    els.articleAiContent.innerHTML = `<p class="text-xs text-red-500">${escapeHtml(err.message)}</p>`;
  } finally {
    const aiReady = state.ollama.available && state.ollama.model_installed;
    els.articleExplainSimpleBtn.disabled = !aiReady;
    els.articleKeyClaimsBtn.disabled = !aiReady;
  }
}

function switchDrawerTab(tab) {
  state.drawerTab = tab;
  updateDrawerTabUI();
  if (tab === "article" && state.activeStoryId) {
    loadArticleForDrawer(state.activeStoryId);
  }
}

async function openCommentDrawer(storyId, autoSummarize = false, initialTab = "comments") {
  state.activeStoryId = storyId;
  state.drawerTab = initialTab;
  markRead(storyId);
  els.drawerBackdrop.classList.remove("hidden");
  els.drawer.classList.remove("translate-x-full");
  els.drawerSummaryBox.classList.add("hidden");
  els.drawerSummaryContent.innerHTML = "";
  els.drawerSummarizeText.textContent = "Summarize Discussion";
  els.articleAiBox.classList.add("hidden");
  els.drawerComments.innerHTML = `<p class="text-xs font-mono theme-text-muted animate-pulse py-6">Loading discussion thread...</p>`;
  updateDrawerTabUI();

  const localStory = state.stories.find((s) => s.id === storyId);
  if (localStory) {
    const ctype = localStory.content_type || "Article";
    els.drawerContentType.textContent = ctype;
    els.drawerContentType.className = `px-1.5 py-0.5 rounded border text-[10px] font-medium ${CONTENT_TYPE_STYLES[ctype] || CONTENT_TYPE_STYLES.Article}`;
    els.drawerTitle.textContent = localStory.title;
    els.drawerDomain.textContent = localStory.domain;
    els.drawerMeta.textContent = `${localStory.score} pts • ${localStory.descendants} comments`;
    els.drawerArticleLink.href = localStory.url;
    els.drawerHnLink.href = localStory.hn_url;
  } else {
    els.drawerContentType.className = "hidden";
  }

  if (initialTab === "article") {
    loadArticleForDrawer(storyId);
  }

  try {
    const res = await fetch(`/api/item/${storyId}/comments`);
    const data = await res.json();
    if (!res.ok) throw new Error(data.detail || "Failed to load comments");
    if (state.activeStoryId !== storyId) return;

    const s = data.story;
    const ctype = s.content_type || "Article";
    els.drawerContentType.textContent = ctype;
    els.drawerContentType.className = `px-1.5 py-0.5 rounded border text-[10px] font-medium ${CONTENT_TYPE_STYLES[ctype] || CONTENT_TYPE_STYLES.Article}`;
    els.drawerTitle.textContent = s.title;
    els.drawerDomain.textContent = s.domain;
    els.drawerMeta.textContent = `${s.score} pts • ${s.descendants} comments`;
    els.drawerArticleLink.href = s.url;
    els.drawerHnLink.href = s.hn_url;

    if (!data.comments.length) {
      els.drawerComments.innerHTML = `<p class="text-sm theme-text-muted py-6">No comments yet.</p>`;
    } else {
      els.drawerComments.innerHTML = renderCommentTree(data.comments);
    }

    if (autoSummarize && state.ollama.available && state.ollama.model_installed) {
      await summarizeActiveThread();
    }
  } catch (err) {
    if (state.activeStoryId !== storyId) return;
    els.drawerComments.innerHTML = `<p class="text-sm text-red-500 py-6">${escapeHtml(err.message)}</p>`;
  }
}

async function summarizeActiveThread() {
  if (!state.activeStoryId) return;
  els.drawerSummarizeBtn.disabled = true;
  els.drawerSummarizeText.textContent = "Streaming...";
  els.drawerSummaryBox.classList.remove("hidden");
  els.drawerSummaryTitle.textContent = `THREAD TL;DR • ${getProviderLabel().toUpperCase()}`;
  els.drawerSummaryModel.textContent = state.ollama.model;
  els.drawerSummaryContent.innerHTML = `<p class="text-xs font-mono theme-text-muted animate-pulse">Synthesizing top 10 comments with ${escapeHtml(getProviderLabel())}...</p>`;

  try {
    const res = await fetch("/api/summarize/stream", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        mode: "thread",
        story_id: state.activeStoryId,
        provider: state.provider,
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
    els.drawerSummaryContent.innerHTML = `<p class="text-xs text-red-500">${escapeHtml(err.message)}</p>`;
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
    `<span class="font-mono theme-text-muted animate-pulse">Searching Hacker News & thinking with ${escapeHtml(getProviderLabel())} (${escapeHtml(state.ollama.model)})...</span>`
  );

  try {
    const res = await fetch("/api/chat", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        message: msg,
        history: state.chatHistory.slice(-6),
        provider: state.provider,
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

document.querySelectorAll(".provider-btn").forEach((btn) => {
  btn.addEventListener("click", () => {
    const nextProvider = btn.dataset.provider === "agy" ? "agy" : "ollama";
    if (nextProvider === state.provider) return;
    state.provider = nextProvider;
    localStorage.setItem("hn-pulse-provider", state.provider);
    state.selectedModel = getSavedModelForProvider(state.provider);
    showToast(`Switched AI provider to ${getProviderLabel()}`);
    fetchOllamaStatus();
  });
});

els.modelSelect.addEventListener("change", (e) => {
  state.selectedModel = e.target.value;
  localStorage.setItem(`hn-pulse-model-${state.provider}`, state.selectedModel);
  if (state.provider === "ollama") {
    localStorage.setItem("hn-pulse-model", state.selectedModel);
  }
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
    toggleChatPanel(false);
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
      openCommentDrawer(story.id, false, "comments");
    } else if (e.key === "r") {
      openCommentDrawer(story.id, false, "article");
    } else if (e.key === "t" && state.ollama.available && state.ollama.model_installed) {
      openCommentDrawer(story.id, true, "comments");
    } else if (e.key === "b") {
      toggleBookmark(story.id);
    }
  }
});

document.querySelectorAll(".density-btn").forEach((btn) => {
  btn.addEventListener("click", () => {
    state.density = btn.dataset.density === "compact" ? "compact" : "editorial";
    localStorage.setItem("hn-pulse-density", state.density);
    renderStories();
  });
});

els.unreadToggleBtn.addEventListener("click", () => {
  state.unreadOnly = !state.unreadOnly;
  state.focusedIndex = -1;
  fetchStories();
});

els.markSeenBtn.addEventListener("click", () => {
  const maxSeen = state.stories.reduce(
    (acc, s) => Math.max(acc, Number(s.first_seen_at || 0)),
    Math.floor(Date.now() / 1000)
  );
  state.lastSeenAt = maxSeen;
  localStorage.setItem("hn-pulse-last-seen", String(maxSeen));
  renderStories();
  showToast("All visible stories marked as seen");
});

els.drawerTabComments.addEventListener("click", () => switchDrawerTab("comments"));
els.drawerTabArticle.addEventListener("click", () => switchDrawerTab("article"));
els.articleExplainSimpleBtn.addEventListener("click", () => explainActiveArticle("simple"));
els.articleKeyClaimsBtn.addEventListener("click", () => explainActiveArticle("claims"));

els.themeSelect.addEventListener("change", (e) => applyTheme(e.target.value, els.themeSelect));
els.refreshBtn.addEventListener("click", () => fetchStories(true));
els.generateBriefingBtn.addEventListener("click", () => generateDailyBriefing(false));
els.toggleBriefingBtn.addEventListener("click", () => setBriefingExpanded(!state.briefingExpanded));
els.drawerSummarizeBtn.addEventListener("click", summarizeActiveThread);
els.closeDrawerBtn.addEventListener("click", closeDrawer);
els.drawerBackdrop.addEventListener("click", closeDrawer);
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

// Init
applyTheme(localStorage.getItem("hn-pulse-theme") || "obsidian", els.themeSelect);
fetchOllamaStatus();
fetchBriefingHistory();
fetchStories();
