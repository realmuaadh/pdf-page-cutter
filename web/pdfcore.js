// Core PDF operations, shared by the browser worker and the Node test.
// Uses MuPDF.js — the same engine (MuPDF) the desktop app uses through PyMuPDF.

/**
 * Extract pages [start, end] (1-based, inclusive) and permanently delete
 * content above `topFrac` on the first kept page and below `botFrac`
 * (both measured from the visual top) on the last kept page.
 *
 * Returns the new PDF as a Uint8Array.
 */
export function cutPdf(mupdf, bytes, { start, end, topFrac = 0, botFrac = 1 }) {
  const doc = new mupdf.PDFDocument(bytes);
  try {
    const keep = [];
    for (let i = start - 1; i < end; i++) keep.push(i);
    doc.rearrangePages(keep);

    topFrac = clamp01(topFrac);
    botFrac = clamp01(botFrac);
    const specs = new Map();               // page index -> [eraseTop, eraseBottom]
    if (topFrac > 0) specs.set(0, [topFrac, 0]);
    if (botFrac < 1) {
      const last = end - start;
      const cur = specs.get(last) || [0, 0];
      cur[1] = 1 - botFrac;
      specs.set(last, cur);
    }

    for (const [idx, [top, bot]] of specs) {
      const page = doc.loadPage(idx);
      // getBounds() is the rotation-aware ("visual") page rectangle, and
      // MuPDF.js annotation rectangles use the same space, so no derotation
      // is needed here (unlike PyMuPDF).
      const [x0, y0, x1, y1] = page.getBounds();
      const h = y1 - y0;
      const bands = [];
      if (top > 0) bands.push([x0, y0, x1, y0 + top * h]);
      if (bot > 0) bands.push([x0, y1 - bot * h, x1, y1]);
      for (const b of bands) {
        const annot = page.createAnnotation("Redact");
        annot.setRect(b);
        annot.update();
      }
      page.applyRedactions(
        false,                                      // no black box: the band is left blank (white)
        mupdf.PDFPage.REDACT_IMAGE_REMOVE,
        mupdf.PDFPage.REDACT_LINE_ART_REMOVE_IF_TOUCHED,
        mupdf.PDFPage.REDACT_TEXT_REMOVE,
      );
    }
    return doc.saveToBuffer("garbage=3,compress").asUint8Array().slice();
  } finally {
    doc.destroy();
  }
}

function clamp01(v) {
  v = Number(v);
  if (!Number.isFinite(v)) return 0;
  return Math.max(0, Math.min(1, v));
}
