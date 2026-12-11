export function showToast(message, type = "info") {
  const container = document.getElementById("toastContainer");
  if (!container) return;

  const toast = document.createElement("div");
  const borderAccent = type === "error" ? "border-red-500/60 text-red-400" : "theme-accent-btn";
  toast.className = `px-3.5 py-2 rounded-lg border theme-surface ${borderAccent} shadow-lg text-xs font-mono transition-opacity duration-200`;
  toast.textContent = message;
  container.appendChild(toast);

  setTimeout(() => {
    toast.classList.add("opacity-0");
    setTimeout(() => toast.remove(), 220);
  }, 2400);
}
