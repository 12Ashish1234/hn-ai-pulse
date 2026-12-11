export function timeAgo(unixSeconds) {
  if (!unixSeconds) return "just now";
  const diff = Math.max(0, Math.floor(Date.now() / 1000) - unixSeconds);
  if (diff < 60) return `${diff}s ago`;
  if (diff < 3600) return `${Math.floor(diff / 60)}m ago`;
  if (diff < 86400) return `${Math.floor(diff / 3600)}h ago`;
  return `${Math.floor(diff / 86400)}d ago`;
}

export function escapeHtml(str) {
  const div = document.createElement("div");
  div.textContent = str ?? "";
  return div.innerHTML;
}

export function sanitizeHnHtml(rawHtml) {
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

export function formatInlineMarkdown(str) {
  let safe = escapeHtml(str ?? "");
  safe = safe.replace(/\*\*([^*]+)\*\*/g, '<strong class="font-semibold theme-text-primary">$1</strong>');
  safe = safe.replace(/`([^`]+)`/g, '<code class="px-1 py-0.5 rounded theme-inset font-mono text-xs">$1</code>');
  return safe;
}

export function renderBulletSummary(text) {
  const lines = (text || "")
    .split("\n")
    .map((l) => l.trim())
    .filter(Boolean);
  if (!lines.length) return "<p>No summary generated.</p>";

  return `<ul class="space-y-2.5">${lines
    .map((line) => {
      const cleaned = line.replace(/^[-•*]\s*/, "");
      return `<li class="flex items-start gap-2.5"><span class="theme-accent-text mt-1 text-xs shrink-0">▸</span><span class="leading-relaxed">${formatInlineMarkdown(cleaned)}</span></li>`;
    })
    .join("")}</ul>`;
}
