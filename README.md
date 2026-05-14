# Recall — Browser Extension

A local-first memory layer for your browser. Every page you read for 30+ seconds gets vectorized and stored on-device. Then ask anything in plain language.

## Prerequisites

### 1. Install Ollama

**macOS / Linux:**
```bash
curl -fsSL https://ollama.com/install.sh | sh
```
**Windows:** Download the installer from [ollama.com](https://ollama.com)

### 2. Pull required models

```bash
# Embedding model (required)
ollama pull nomic-embed-text

# LLM for answering queries (pick one)
ollama pull mistral        # recommended — good quality, ~4GB
# ollama pull phi3         # lighter — faster on low-RAM machines
# ollama pull llama3.2     # alternative
```

### 3. Configure Ollama CORS

Browser extensions need explicit CORS permission to talk to Ollama.

**macOS (temporary — for testing):**
```bash
OLLAMA_ORIGINS="chrome-extension://*,moz-extension://*" ollama serve
```

**macOS (permanent via launchd):**
```bash
launchctl setenv OLLAMA_ORIGINS "chrome-extension://*,moz-extension://*"
# Then restart Ollama
```

**Linux (systemd):**
```bash
sudo systemctl edit ollama
```
Add under `[Service]`:
```ini
Environment="OLLAMA_ORIGINS=chrome-extension://*,moz-extension://*"
```
Then: `sudo systemctl restart ollama`

**Windows:**
Add a system environment variable:
- Name: `OLLAMA_ORIGINS`
- Value: `chrome-extension://*,moz-extension://*`
Then restart Ollama.

---

## Load the Extension in Chrome

1. Open Chrome → `chrome://extensions`
2. Enable **Developer mode** (top right toggle)
3. Click **Load unpacked**
4. Select this `recall-extension/` folder
5. The Recall icon appears in your toolbar

For Firefox: go to `about:debugging` → **This Firefox** → **Load Temporary Add-on** → select `manifest.json`

---

## Using Recall

- **Indexing is automatic.** Browse any page for 30 seconds — Recall silently captures and vectorizes it.
- **Click the extension icon** to open the popup.
- **Type a question** (or click a hint chip) to search your indexed memory.
- The answer is generated entirely on-device — no data leaves your machine.

---

## File Structure

```
recall-extension/
├── manifest.json       # Extension manifest (MV3)
├── background.js       # Service worker — orchestrates everything
├── content.js          # Content script — dwell timer + text extraction
├── embed.js            # Ollama embedding client
├── chunker.js          # Text chunking utility
├── store.js            # IndexedDB vector store + cosine search
├── popup/
│   ├── popup.html      # Extension popup UI
│   ├── popup.css       # Popup styles
│   └── popup.js        # Popup controller
└── icons/
    ├── icon16.png
    ├── icon48.png
    └── icon128.png
```

---

## Architecture Notes

**Why IndexedDB instead of sqlite-vec?**
Browser extensions can't load native SQLite extensions. IndexedDB with JS cosine similarity works fine up to ~10k chunks (~200 pages). For larger indexes, a native companion app can take over storage.

**Why nomic-embed-text?**
- 768-dim vectors, strong retrieval performance
- ~274MB, runs on CPU
- 8192-token context window
- Apache 2.0 license

**Changing the LLM**
Edit `QUERY_MODEL` in `background.js`. Any model available via `ollama list` will work.

---

## Roadmap

- [ ] PDF extraction via PDF.js (currently skips PDFs)
- [ ] Memory aging — auto-expire old chunks
- [ ] Domain blocklist (skip social media, email, etc.)
- [ ] `⌘+Shift+R` hotkey to open query from anywhere
- [ ] Export index as JSON backup
