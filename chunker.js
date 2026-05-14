// chunker.js — text chunking utility for Recall
// Used by background.js after page text is received from content.js

const CHUNK_SIZE = 512;       // target tokens per chunk
const OVERLAP = 64;           // token overlap between adjacent chunks
const CHARS_PER_TOKEN = 4;    // conservative estimate (real tokenizers vary)

export function chunkText(text) {
  const chunkChars   = CHUNK_SIZE * CHARS_PER_TOKEN;   // ~2048 chars
  const overlapChars = OVERLAP   * CHARS_PER_TOKEN;    //  ~256 chars

  // Normalize: collapse whitespace, strip zero-width chars
  const clean = text
    .replace(/\s+/g, " ")
    .replace(/[\u200B-\u200D\uFEFF]/g, "")
    .trim();

  if (clean.length === 0) return [];

  const chunks = [];
  let start = 0;

  while (start < clean.length) {
    const end = Math.min(start + chunkChars, clean.length);
    const chunkText = clean.slice(start, end);

    // Skip very short trailing chunks (< 100 chars = not useful)
    if (chunkText.length >= 100) {
      chunks.push({
        text: chunkText,
        index: chunks.length,
        charStart: start,
        charEnd: end,
      });
    }

    if (end === clean.length) break;
    start = end - overlapChars;
  }

  return chunks;
}

// Estimate token count (rough — for display purposes only)
export function estimateTokens(text) {
  return Math.ceil(text.length / CHARS_PER_TOKEN);
}
