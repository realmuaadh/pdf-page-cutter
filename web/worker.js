// Runs MuPDF in a background thread so the page stays responsive.
// The PDF arrives here as bytes from the page itself; nothing is sent over
// the network. The only network request is the one-off download of the MuPDF
// engine (JavaScript + WebAssembly) from jsDelivr, which the browser caches.
import { cutPdf } from "./pdfcore.js";

const ENGINE_URL = "https://cdn.jsdelivr.net/npm/mupdf@1.28.6/dist/mupdf.js";
let mupdf = null;

let srcBytes = null;   // the original file, kept in memory only
let viewDoc = null;    // opened copy used for thumbnails

function closeView() {
  if (viewDoc) {
    try { viewDoc.destroy(); } catch { /* ignore */ }
    viewDoc = null;
  }
}

const handlers = {
  ping() {
    return { ok: true };
  },

  open({ bytes }) {
    closeView();
    srcBytes = null;
    const data = new Uint8Array(bytes);
    const doc = mupdf.Document.openDocument(data, "application/pdf");
    if (doc.needsPassword()) {
      doc.destroy();
      throw new Error("PASSWORD");
    }
    const pages = doc.countPages();
    if (!pages) {
      doc.destroy();
      throw new Error("This PDF has no pages.");
    }
    srcBytes = data;
    viewDoc = doc;
    return { pages };
  },

  render({ index, maxW, maxH }) {
    if (!viewDoc) throw new Error("No PDF loaded");
    const page = viewDoc.loadPage(index);
    try {
      const [x0, y0, x1, y1] = page.getBounds();   // rotation-aware size
      const pw = x1 - x0, ph = y1 - y0;
      const scale = Math.max(0.05, Math.min(maxW / pw, maxH / ph));
      const pix = page.toPixmap(mupdf.Matrix.scale(scale, scale), mupdf.ColorSpace.DeviceRGB, false, true);
      try {
        const png = pix.asPNG().slice();
        return { result: { png, pw, ph }, transfer: [png.buffer] };
      } finally {
        pix.destroy();
      }
    } finally {
      page.destroy();
    }
  },

  cut({ start, end, topFrac, botFrac }) {
    if (!srcBytes) throw new Error("No PDF loaded");
    const out = cutPdf(mupdf, srcBytes, { start, end, topFrac, botFrac });
    return { result: { pdf: out }, transfer: [out.buffer] };
  },
};

self.onmessage = (e) => {
  const { id, type, args } = e.data;
  try {
    const r = handlers[type](args || {});
    if (r && r.transfer) self.postMessage({ id, ok: true, result: r.result }, r.transfer);
    else self.postMessage({ id, ok: true, result: r });
  } catch (err) {
    self.postMessage({ id, ok: false, error: String(err && err.message || err) });
  }
};

import(ENGINE_URL).then(
  (m) => { mupdf = m; self.postMessage({ ready: true }); },
  (err) => self.postMessage({ engineError: String((err && (err.message || err)) || "unknown error") }),
);
