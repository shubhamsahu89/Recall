// store.js — IndexedDB-based vector store for Recall

import { cosineSimilarity } from "./embed.js";

const DB_NAME    = "recall-db";
const DB_VERSION = 1;
const STORE_NAME = "chunks";

// Auto-delete after this many days (configurable)
export const DEFAULT_RETENTION_DAYS = 30;

function openDB() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = (e) => {
      const db = e.target.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        const store = db.createObjectStore(STORE_NAME, { keyPath: "chunk_id" });
        store.createIndex("by_url",         "url",         { unique: false });
        store.createIndex("by_captured_at", "captured_at", { unique: false });
        store.createIndex("by_domain",      "domain",      { unique: false });
      }
    };
    req.onsuccess = (e) => resolve(e.target.result);
    req.onerror   = (e) => reject(e.target.error);
  });
}

// ─── Save chunks ──────────────────────────────────────────────────────────────

export async function saveChunks(chunks, meta) {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx    = db.transaction(STORE_NAME, "readwrite");
    const store = tx.objectStore(STORE_NAME);
    for (const chunk of chunks) {
      store.put({
        chunk_id:    `${meta.url}::${chunk.index}`,
        url:         meta.url,
        title:       meta.title,
        domain:      meta.domain,
        captured_at: meta.captured_at,
        chunk_index: chunk.index,
        chunk_text:  chunk.text,
        embedding:   Array.from(chunk.embedding),
      });
    }
    tx.oncomplete = () => resolve(chunks.length);
    tx.onerror    = (e) => reject(e.target.error);
  });
}

// ─── Get all chunks ───────────────────────────────────────────────────────────

export async function getAllChunks() {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx  = db.transaction(STORE_NAME, "readonly");
    const req = tx.objectStore(STORE_NAME).getAll();
    req.onsuccess = (e) => resolve(e.target.result);
    req.onerror   = (e) => reject(e.target.error);
  });
}

// ─── Vector search ────────────────────────────────────────────────────────────

export async function vectorSearch(queryEmbedding, topK = 8) {
  const all = await getAllChunks();
  if (all.length === 0) return [];

  const qVec = queryEmbedding instanceof Float32Array
    ? queryEmbedding
    : new Float32Array(queryEmbedding);

  const scored = all.map(chunk => ({
    ...chunk,
    score: cosineSimilarity(qVec, new Float32Array(chunk.embedding)),
  }));

  scored.sort((a, b) => b.score - a.score);
  const top = scored.slice(0, topK);

  top.sort((a, b) => {
    if (a.url !== b.url) return b.score - a.score;
    return a.chunk_index - b.chunk_index;
  });

  return top;
}

// ─── Auto-delete expired chunks ───────────────────────────────────────────────

export async function deleteExpiredChunks(retentionDays) {
  const days = retentionDays ?? DEFAULT_RETENTION_DAYS;
  const cutoff = Date.now() - days * 24 * 60 * 60 * 1000;
  const db = await openDB();

  return new Promise((resolve, reject) => {
    const tx    = db.transaction(STORE_NAME, "readwrite");
    const store = tx.objectStore(STORE_NAME);
    const index = store.index("by_captured_at");
    // IDBKeyRange.upperBound(cutoff) = everything older than cutoff
    const range = IDBKeyRange.upperBound(cutoff);
    const req   = index.openCursor(range);
    let deleted = 0;

    req.onsuccess = (e) => {
      const cursor = e.target.result;
      if (cursor) {
        cursor.delete();
        deleted++;
        cursor.continue();
      }
    };
    tx.oncomplete = () => resolve(deleted);
    tx.onerror    = (e) => reject(e.target.error);
  });
}

// ─── Stats ────────────────────────────────────────────────────────────────────

export async function getStats() {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx       = db.transaction(STORE_NAME, "readonly");
    const store    = tx.objectStore(STORE_NAME);
    const countReq = store.count();

    countReq.onsuccess = () => {
      const total    = countReq.result;
      const urlIndex = store.index("by_url");
      const urls     = new Set();

      urlIndex.openKeyCursor().onsuccess = (e) => {
        const cursor = e.target.result;
        if (cursor) { urls.add(cursor.key); cursor.continue(); }
        else resolve({ totalChunks: total, totalPages: urls.size });
      };
    };
    countReq.onerror = (e) => reject(e.target.error);
  });
}

// ─── Delete by URL ────────────────────────────────────────────────────────────

export async function deleteByUrl(url) {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx    = db.transaction(STORE_NAME, "readwrite");
    const store = tx.objectStore(STORE_NAME);
    const req   = store.index("by_url").openCursor(IDBKeyRange.only(url));
    let deleted = 0;
    req.onsuccess = (e) => {
      const cursor = e.target.result;
      if (cursor) { cursor.delete(); deleted++; cursor.continue(); }
    };
    tx.oncomplete = () => resolve(deleted);
    tx.onerror    = (e) => reject(e.target.error);
  });
}

// ─── Clear all ────────────────────────────────────────────────────────────────

export async function clearAll() {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx  = db.transaction(STORE_NAME, "readwrite");
    tx.objectStore(STORE_NAME).clear().onsuccess = () => resolve();
    tx.onerror = (e) => reject(e.target.error);
  });
}
