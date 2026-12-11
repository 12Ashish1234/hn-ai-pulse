const LIGHT_THEMES = new Set(["light", "solarized-light"]);

export function applyTheme(themeId, selectEl = null) {
  let theme = themeId || "obsidian";
  if (theme === "dark") theme = "obsidian";
  document.documentElement.setAttribute("data-theme", theme);
  document.documentElement.classList.toggle("dark", !LIGHT_THEMES.has(theme));
  localStorage.setItem("hn-pulse-theme", theme);
  if (selectEl) {
    selectEl.value = theme;
  }
}
