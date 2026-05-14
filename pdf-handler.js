// pdf-handler.js — Recall PDF content script

const DWELL_MS  = 5_000;   // 5s after PDF finishes loading (not 10s from navigation)
const MIN_CHARS = 200;

let hasIndexed = false;

async function extractPdfText(url) {
  const pdfjsLib = globalThis.pdfjsLib;
  if (!pdfjsLib) {
    console.error("[Recall] PDF.js not loaded");
    return null;
  }

  pdfjsLib.GlobalWorkerOptions.workerSrc = chrome.runtime.getURL("pdfjs/pdf.worker.min.js");

  try {
    const pdf      = await pdfjsLib.getDocument(url).promise;
    const texts    = [];

    for (let i = 1; i <= pdf.numPages; i++) {
      const page    = await pdf.getPage(i);
      const content = await page.getTextContent();
      texts.push(content.items.map(it => it.str).join(" "));
    }

    return texts.join("\n\n");
  } catch (err) {
    console.error("[Recall] PDF extraction error:", err);
    return null;
  }
}

async function waitForPdfReady() {
  // PDF.js embed renders an <embed> or the viewer loads into #viewer
  // We poll until the DOM has settled
  return new Promise((resolve) => {
    let attempts = 0;
    const check = () => {
      attempts++;
      const ready =
        document.readyState === "complete" &&
        (document.querySelector("embed") ||
         document.querySelector("#viewer") ||
         document.querySelector("canvas") ||   // PDF.js canvas renderer
         attempts > 30);                        // give up after ~15s and try anyway
      if (ready) resolve();
      else setTimeout(check, 500);
    };
    check();
  });
}

async function run() {
  const url = location.href;
  const isPdf =
    document.contentType === "application/pdf" ||
    url.toLowerCase().split("?")[0].endsWith(".pdf");

  if (!isPdf || hasIndexed) return;

  console.log("[Recall] PDF detected, waiting for it to load…");

  // Wait for PDF to finish rendering, then add dwell buffer
  await waitForPdfReady();
  await new Promise(r => setTimeout(r, DWELL_MS));

  if (hasIndexed) return;
  hasIndexed = true;

  console.log("[Recall] Extracting PDF text…");
  const text = await extractPdfText(url);

  if (!text || text.trim().length < MIN_CHARS) {
    console.log("[Recall] PDF text too short or empty, skipping");
    return;
  }

  const title = document.title || url.split("/").pop().replace(".pdf", "") || "PDF Document";

  console.log(`[Recall] PDF ready: "${title}" — ${text.length} chars`);

  chrome.runtime.sendMessage({
    type:    "PDF_READY",
    payload: { url, title, text },
  });
}

run();
