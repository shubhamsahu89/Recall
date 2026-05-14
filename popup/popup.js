// popup.js — Recall popup controller

const statusDot     = document.getElementById("status-dot");
const statusText    = document.getElementById("status-text");
const statsRow      = document.getElementById("stats-row");
const statPages     = document.getElementById("stat-pages");
const statChunks    = document.getElementById("stat-chunks");
const indexBanner   = document.getElementById("indexing-banner");
const bannerBar     = document.getElementById("banner-bar");
const bannerText    = document.getElementById("banner-text");
const queryInput    = document.getElementById("query-input");
const askBtn        = document.getElementById("ask-btn");
const answerSection = document.getElementById("answer-section");
const answerBody    = document.getElementById("answer-body");
const sourcesEl     = document.getElementById("sources");
const emptyState    = document.getElementById("empty-state");
const errorState    = document.getElementById("error-state");
const errorTitle    = document.getElementById("error-title");
const errorSub      = document.getElementById("error-sub");
const errorCode     = document.getElementById("error-code");
const settingsBtn   = document.getElementById("settings-btn");
const settingsPanel = document.getElementById("settings-panel");
const retentionSel  = document.getElementById("retention-select");
const cleanupBtn    = document.getElementById("cleanup-btn");
const cleanupSub    = document.getElementById("cleanup-sub");

// ─── Init ─────────────────────────────────────────────────────────────────────

async function init() {
  const { status, stats } = await chrome.runtime.sendMessage({ type: "GET_STATUS" });
  applyStatus(status);
  applyStats(stats);

  const { retentionDays } = await chrome.runtime.sendMessage({ type: "GET_RETENTION" });
  retentionSel.value = String(retentionDays);
}

init();

// ─── Status ───────────────────────────────────────────────────────────────────

function applyStatus(status) {
  if (!status.ok) {
    statusDot.className    = "status-dot error";
    statusText.textContent = "Ollama offline";
    errorTitle.textContent = "Ollama is not running";
    errorSub.textContent   = "Start Ollama to enable indexing and queries.";
    errorCode.textContent  = status.reason || "";
    errorState.style.display = "block";
    emptyState.style.display = "none";
    askBtn.disabled = true;
  } else if (!status.hasEmbedModel) {
    statusDot.className    = "status-dot warn";
    statusText.textContent = "Model missing";
    errorTitle.textContent = "nomic-embed-text not installed";
    errorSub.textContent   = "Run:";
    errorCode.textContent  = "ollama pull nomic-embed-text";
    errorState.style.display = "block";
    emptyState.style.display = "none";
    askBtn.disabled = false;
  } else {
    statusDot.className    = "status-dot ok";
    statusText.textContent = "Ready";
    errorState.style.display = "none";
    askBtn.disabled = false;
  }
}

function applyStats(stats) {
  if (!stats || stats.totalPages === 0) {
    emptyState.style.display = "block";
    statsRow.style.display   = "none";
  } else {
    emptyState.style.display = "none";
    statsRow.style.display   = "flex";
    statPages.textContent  = `${stats.totalPages} page${stats.totalPages !== 1 ? "s" : ""}`;
    statChunks.textContent = `${stats.totalChunks} chunk${stats.totalChunks !== 1 ? "s" : ""}`;
  }
}

// ─── Settings panel ───────────────────────────────────────────────────────────

settingsBtn.addEventListener("click", () => {
  const open = settingsPanel.style.display === "none";
  settingsPanel.style.display = open ? "block" : "none";
  settingsBtn.classList.toggle("active", open);
});

retentionSel.addEventListener("change", () => {
  chrome.runtime.sendMessage({ type: "SET_RETENTION", days: Number(retentionSel.value) });
});

cleanupBtn.addEventListener("click", async () => {
  cleanupBtn.disabled    = true;
  cleanupBtn.textContent = "Cleaning…";
  const result = await chrome.runtime.sendMessage({ type: "RUN_CLEANUP" });
  cleanupBtn.disabled    = false;
  cleanupBtn.textContent = "Clean up";
  cleanupSub.textContent = result.deleted > 0
    ? `Deleted ${result.deleted} expired chunks`
    : "Nothing to delete yet";
  applyStats(result.stats);
});

// ─── Query ────────────────────────────────────────────────────────────────────

queryInput.addEventListener("input", () => {
  askBtn.disabled = queryInput.value.trim().length === 0;
});

queryInput.addEventListener("keydown", (e) => {
  if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); if (!askBtn.disabled) submitQuery(); }
});

document.querySelectorAll(".hint").forEach(h => {
  h.addEventListener("click", () => {
    queryInput.value = h.dataset.q;
    askBtn.disabled  = false;
    submitQuery();
  });
});

askBtn.addEventListener("click", submitQuery);

async function submitQuery() {
  const query = queryInput.value.trim();
  if (!query) return;

  answerSection.style.display = "block";
  emptyState.style.display    = "none";
  answerBody.innerHTML = `<span class="spinner"></span>Searching your memory…`;
  sourcesEl.innerHTML  = "";
  askBtn.disabled      = true;

  const result = await chrome.runtime.sendMessage({ type: "QUERY", query });
  askBtn.disabled = queryInput.value.trim().length === 0;

  if (!result.ok) { answerBody.textContent = `Error: ${result.error}`; return; }

  answerBody.textContent = result.answer;
  sourcesEl.innerHTML    = "";

  (result.sources || []).forEach(src => {
    const date = new Date(src.captured_at).toLocaleDateString(undefined, {
      month: "short", day: "numeric", year: "numeric",
    });
    const item = document.createElement("div");
    item.className = "source-item";
    item.innerHTML = `
      <div class="source-num">${src.index}</div>
      <div class="source-body">
        <div class="source-title" title="${esc(src.title)}">${esc(src.title)}</div>
        <div class="source-meta">${esc(src.domain || new URL(src.url).hostname)} · ${date}</div>
        <a class="source-link" href="${esc(src.url)}" target="_blank">Open ↗</a>
      </div>`;
    sourcesEl.appendChild(item);
  });
}

// ─── Live indexing progress ───────────────────────────────────────────────────

chrome.runtime.onMessage.addListener((msg) => {
  if (msg.type === "INDEXING_START") {
    indexBanner.style.display = "flex";
    bannerBar.style.width     = "0%";
    bannerText.textContent    = `Indexing "${trunc(msg.payload.title, 38)}"…`;
  }
  if (msg.type === "INDEXING_PROGRESS") {
    const pct = Math.round((msg.payload.done / msg.payload.total) * 100);
    bannerBar.style.width  = `${pct}%`;
    bannerText.textContent = `Indexing… ${pct}%`;
  }
  if (msg.type === "INDEXING_DONE") {
    bannerText.textContent = `Indexed "${trunc(msg.payload.title, 38)}"`;
    bannerBar.style.width  = "100%";
    setTimeout(() => { indexBanner.style.display = "none"; }, 2000);
    chrome.runtime.sendMessage({ type: "GET_STATS" }).then(applyStats);
  }
});

// ─── Helpers ─────────────────────────────────────────────────────────────────

function esc(s) {
  return String(s).replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;").replace(/"/g,"&quot;");
}
function trunc(s, n) { return s.length > n ? s.slice(0, n) + "…" : s; }
