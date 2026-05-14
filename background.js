// background.js — Recall service worker

import { checkOllamaHealth, getEmbedding, embedChunks } from "./embed.js";
import { chunkText }                                     from "./chunker.js";
import { saveChunks, vectorSearch, getStats, deleteExpiredChunks, DEFAULT_RETENTION_DAYS } from "./store.js";

const OLLAMA_BASE        = "http://localhost:11434";
const QUERY_MODEL        = "llama3.2";
const HEALTH_INTERVAL_MS = 60_000;
const CLEANUP_ALARM      = "recall-cleanup";

let ollamaStatus = { ok: false, checked: false };

// ─── Health check ─────────────────────────────────────────────────────────────

async function refreshHealth() {
  ollamaStatus = { ...(await checkOllamaHealth()), checked: true };
  updateBadge();
  return ollamaStatus;
}

function updateBadge() {
  if (!ollamaStatus.checked) return;
  if (!ollamaStatus.ok) {
    chrome.action.setBadgeText({ text: "OFF" });
    chrome.action.setBadgeBackgroundColor({ color: "#E24B4A" });
  } else if (!ollamaStatus.hasEmbedModel) {
    chrome.action.setBadgeText({ text: "!" });
    chrome.action.setBadgeBackgroundColor({ color: "#BA7517" });
  } else {
    chrome.action.setBadgeText({ text: "" });
  }
}

refreshHealth();
setInterval(refreshHealth, HEALTH_INTERVAL_MS);

// ─── Daily cleanup alarm ──────────────────────────────────────────────────────

chrome.alarms.get(CLEANUP_ALARM, (alarm) => {
  if (!alarm) {
    chrome.alarms.create(CLEANUP_ALARM, {
      delayInMinutes: 1,          // first run 1 min after install
      periodInMinutes: 60 * 24,   // then every 24 hours
    });
  }
});

chrome.alarms.onAlarm.addListener(async (alarm) => {
  if (alarm.name !== CLEANUP_ALARM) return;
  const settings = await chrome.storage.local.get({ retentionDays: DEFAULT_RETENTION_DAYS });
  const deleted  = await deleteExpiredChunks(settings.retentionDays);
  if (deleted > 0) {
    console.log(`[Recall] Auto-deleted ${deleted} expired chunks (>${settings.retentionDays} days old)`);
  }
});

// ─── Message router ───────────────────────────────────────────────────────────

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  switch (msg.type) {

    case "PAGE_READY":
      handlePageReady(msg.payload, sender.tab);
      sendResponse({ ok: true });
      break;

    case "PDF_READY":
      handlePageReady(msg.payload, sender.tab);
      sendResponse({ ok: true });
      break;

    case "QUERY":
      handleQuery(msg.query).then(sendResponse);
      return true;

    case "GET_STATUS":
      refreshHealth().then(status => {
        getStats().then(stats => sendResponse({ status, stats }));
      });
      return true;

    case "GET_STATS":
      getStats().then(sendResponse);
      return true;

    case "SET_RETENTION":
      chrome.storage.local.set({ retentionDays: msg.days }).then(() => sendResponse({ ok: true }));
      return true;

    case "GET_RETENTION":
      chrome.storage.local.get({ retentionDays: DEFAULT_RETENTION_DAYS }).then(s => sendResponse(s));
      return true;

    case "RUN_CLEANUP":
      chrome.storage.local.get({ retentionDays: DEFAULT_RETENTION_DAYS }).then(async (s) => {
        const deleted = await deleteExpiredChunks(s.retentionDays);
        getStats().then(stats => sendResponse({ deleted, stats }));
      });
      return true;
  }
});

// ─── Page / PDF ingestion ─────────────────────────────────────────────────────

async function handlePageReady({ url, title, text }, tab) {
  if (!ollamaStatus.ok || !ollamaStatus.hasEmbedModel) {
    await refreshHealth();
    if (!ollamaStatus.ok) return;
  }

  const domain      = new URL(url).hostname;
  const chunks      = chunkText(text);
  const captured_at = Date.now();

  if (chunks.length === 0) return;

  console.log(`[Recall] Indexing "${title}" — ${chunks.length} chunks`);

  chrome.runtime.sendMessage({
    type: "INDEXING_START",
    payload: { url, title, chunkCount: chunks.length },
  }).catch(() => {});

  const embeddedChunks = await embedChunks(chunks, (done, total) => {
    chrome.runtime.sendMessage({
      type: "INDEXING_PROGRESS",
      payload: { done, total, url },
    }).catch(() => {});
  });

  await saveChunks(embeddedChunks, { url, title, domain, captured_at });

  console.log(`[Recall] Indexed ${embeddedChunks.length} chunks from "${title}"`);

  chrome.runtime.sendMessage({
    type: "INDEXING_DONE",
    payload: { url, title, count: embeddedChunks.length },
  }).catch(() => {});
}

// ─── Query pipeline ───────────────────────────────────────────────────────────

async function handleQuery(query) {
  const queryEmbedding = await getEmbedding(query);
  if (!queryEmbedding) {
    return { ok: false, error: "Could not embed query — is Ollama running?" };
  }

  const chunks = await vectorSearch(queryEmbedding, 8);
  if (chunks.length === 0) {
    return {
      ok: true,
      answer: "Nothing found — your Recall index is empty. Browse some pages for 10+ seconds to build up your memory.",
      sources: [],
    };
  }

  const context = chunks
    .map((c, i) =>
      `[${i + 1}] ${c.title} (${c.url})\nCaptured: ${new Date(c.captured_at).toLocaleString()}\n\n${c.chunk_text}`
    )
    .join("\n\n---\n\n");

  const prompt = `You are a personal memory assistant. The user previously read these web pages.
Answer their question using ONLY the excerpts below.
Cite sources as [1], [2], etc. inline. Be concise. If the answer is not in the excerpts, say so clearly.

${context}

---

Question: ${query}

Answer:`;

  try {
    const res = await fetch(`${OLLAMA_BASE}/api/generate`, {
      method:  "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        model:   QUERY_MODEL,
        prompt:  prompt,
        stream:  false,
        options: { temperature: 0.2, num_predict: 512 },
      }),
    });

    if (!res.ok) return { ok: false, error: `LLM error: ${await res.text()}` };

    const data   = await res.json();
    const answer = data.response?.trim() || "No answer generated.";

    const seen = new Set();
    const sources = chunks
      .filter(c => { if (seen.has(c.url)) return false; seen.add(c.url); return true; })
      .map((c, i) => ({
        index: i + 1,
        url:   c.url,
        title: c.title,
        domain: c.domain,
        captured_at: c.captured_at,
        score: c.score,
      }));

    return { ok: true, answer, sources };

  } catch (err) {
    return { ok: false, error: `LLM unreachable: ${err.message}` };
  }
}
