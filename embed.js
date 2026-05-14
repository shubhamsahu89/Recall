// embed.js — Ollama embedding client for Recall
// Calls nomic-embed-text at localhost:11434

const OLLAMA_BASE    = "http://localhost:11434";
const EMBED_ENDPOINT = `${OLLAMA_BASE}/api/embeddings`;
const EMBED_MODEL    = "nomic-embed-text";
const HEALTH_TIMEOUT = 2000; // ms

// ─── Health check ────────────────────────────────────────────────────────────

export async function checkOllamaHealth() {
  try {
    const res = await fetch(`${OLLAMA_BASE}/api/tags`, {
      signal: AbortSignal.timeout(HEALTH_TIMEOUT),
    });
    if (!res.ok) return { ok: false, reason: `HTTP ${res.status}` };

    const data = await res.json();
    const models = (data.models || []).map(m => m.name);
    const hasEmbedModel = models.some(m => m.includes("nomic-embed-text"));

    return {
      ok: true,
      models,
      hasEmbedModel,
      warning: hasEmbedModel ? null : "nomic-embed-text not found — run: ollama pull nomic-embed-text",
    };
  } catch (err) {
    const isTimeout = err.name === "TimeoutError";
    return {
      ok: false,
      reason: isTimeout ? "Ollama not running (timeout)" : err.message,
    };
  }
}

// ─── Single embedding ─────────────────────────────────────────────────────────

export async function getEmbedding(text) {
  try {
    const res = await fetch(EMBED_ENDPOINT, {
      method:  "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        model:  EMBED_MODEL,
        prompt: text,          // Ollama uses "prompt" not "input"
      }),
    });

    if (!res.ok) {
      console.error("[Recall] Embedding failed:", res.status, await res.text());
      return null;
    }

    const data = await res.json();
    return new Float32Array(data.embedding);  // 768 floats
  } catch (err) {
    console.error("[Recall] Embedding error:", err.message);
    return null;
  }
}

// ─── Batch embed with throttle ───────────────────────────────────────────────
// Embeds an array of chunks, yielding progress callbacks.
// Adds a small delay between calls to avoid overwhelming a CPU-only Ollama.

export async function embedChunks(chunks, onProgress) {
  const results = [];
  for (let i = 0; i < chunks.length; i++) {
    const chunk = chunks[i];
    const embedding = await getEmbedding(chunk.text);
    if (embedding) {
      results.push({ ...chunk, embedding });
    }
    if (onProgress) onProgress(i + 1, chunks.length);
    // 50ms breathing room between requests
    if (i < chunks.length - 1) {
      await new Promise(r => setTimeout(r, 50));
    }
  }
  return results;
}

// ─── Cosine similarity (for query-time ranking) ───────────────────────────────

export function cosineSimilarity(a, b) {
  let dot = 0, normA = 0, normB = 0;
  for (let i = 0; i < a.length; i++) {
    dot   += a[i] * b[i];
    normA += a[i] * a[i];
    normB += b[i] * b[i];
  }
  return dot / (Math.sqrt(normA) * Math.sqrt(normB) + 1e-8);
}
