// content.js — Recall content script
// Handles dwell timing and text extraction for normal web pages.
// PDF extraction is handled separately by pdf-handler.js

const DWELL_MS     = 10_000;  // 10 seconds
const MIN_TEXT_LEN = 500;

let dwellTimer = null;
let hasIndexed = false;

function extractPageText() {
  const clone = document.body.cloneNode(true);
  clone.querySelectorAll(
    "script, style, noscript, nav, footer, header, aside, [role='navigation'], [role='banner']"
  ).forEach(el => el.remove());
  return (clone.innerText || clone.textContent || "").replace(/\s+/g, " ").trim();
}

function startDwellTimer() {
  if (hasIndexed) return;
  clearTimeout(dwellTimer);
  dwellTimer = setTimeout(() => {
    const text = extractPageText();
    if (text.length < MIN_TEXT_LEN) return;
    hasIndexed = true;
    chrome.runtime.sendMessage({
      type: "PAGE_READY",
      payload: { url: location.href, title: document.title, text },
    });
  }, DWELL_MS);
}

document.addEventListener("visibilitychange", () => {
  if (document.hidden) clearTimeout(dwellTimer);
  else startDwellTimer();
});

if (!document.hidden) startDwellTimer();
