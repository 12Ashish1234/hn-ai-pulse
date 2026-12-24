import { setMotionTheme } from "./motion.js?v=20";

const LIGHT_THEMES = new Set(["light", "solarized-light", "daybreak"]);

export function applyTheme(themeId, selectEl = null) {
  let theme = themeId || "obsidian";
  if (theme === "dark") theme = "obsidian";
  if (theme === "neural") theme = "tokenflow";
  document.documentElement.setAttribute("data-theme", theme);
  document.documentElement.classList.toggle("dark", !LIGHT_THEMES.has(theme));
  localStorage.setItem("hn-pulse-theme", theme);
  if (selectEl) {
    selectEl.value = theme;
  }
  setMotionTheme(theme);
}
