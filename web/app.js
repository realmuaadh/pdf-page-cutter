// PDF Page Cutter — web version.
// Everything runs on this device: the PDF is read with the File API, handed to
// a Web Worker running MuPDF (WebAssembly), and the result is offered back as a
// download. No file is ever uploaded.

// Translations
const T = {
  en: {
    title: "PDF Page Cutter",
    header: "PDF Page Cutter",
    privacy: "Your PDF never leaves this device. Everything happens inside your browser.",
    sec_input: "Input PDF",
    browse: "Choose PDF…",
    no_file: "No file selected",
    total_pages: "Total pages: {n}",
    sec_range: "Page range",
    from_lbl: "From page",
    to_lbl: "to page",
    sec_name: "Output file name",
    save_btn: "Save Pages",
    download_btn: "Download PDF",
    share_btn: "Share / Save to Files",
    status_saved: "Done — {count} page(s) ready. Tap Download.",
    status_loading_engine: "Loading the PDF engine…",
    status_opening: "Opening PDF…",
    status_working: "Cutting pages…",
    sec_cut: "Partial page cut  (drag the lines)",
    cut_first: "First page — start at",
    cut_last: "Last page — end at",
    cut_reset: "Reset",
    cut_hint: "Cut-away content is permanently deleted, not just hidden.",
    cut_pick_pdf: "Select a PDF to preview",
    err_cut_order: "On a single page, the start position must be above the end position.",
    warn_no_file: "Please select a PDF file first.",
    err_int: "Page numbers must be integers.",
    err_ge1: "Page numbers must be at least 1.",
    err_order: "Start page must be ≤ end page.",
    err_overflow: "End page ({end}) exceeds total pages ({total}).",
    err_read: "Could not read PDF:\n{e}",
    err_password: "This PDF is password-protected. Remove the password and try again.",
    err_save: "Failed to create PDF:\n{e}",
    err_engine: "The PDF engine could not be loaded. Check your internet connection once, then reload the page.",
    created_by: "Created by",
    source: "Source code",
    lang_other: "العربية",
    rtl: false,
  },
  ar: {
    title: "قاطع صفحات PDF",
    header: "قاطع صفحات PDF",
    privacy: "لا يغادر ملفك هذا الجهاز. تتم كل المعالجة داخل متصفحك.",
    sec_input: "ملف PDF المصدر",
    browse: "اختر ملف PDF…",
    no_file: "لم يتم اختيار ملف",
    total_pages: "إجمالي الصفحات: {n}",
    sec_range: "نطاق الصفحات",
    from_lbl: "من صفحة",
    to_lbl: "إلى صفحة",
    sec_name: "اسم الملف الناتج",
    save_btn: "حفظ الصفحات",
    download_btn: "تنزيل الملف",
    share_btn: "مشاركة / حفظ في الملفات",
    status_saved: "تم — {count} صفحة جاهزة. اضغط تنزيل.",
    status_loading_engine: "جارٍ تحميل محرك PDF…",
    status_opening: "جارٍ فتح الملف…",
    status_working: "جارٍ قص الصفحات…",
    sec_cut: "قص جزئي للصفحة  (اسحب الخطوط)",
    cut_first: "الصفحة الأولى — البداية عند",
    cut_last: "الصفحة الأخيرة — النهاية عند",
    cut_reset: "إعادة تعيين",
    cut_hint: "المحتوى المقصوص يُحذف نهائياً، ولا يتم إخفاؤه فقط.",
    cut_pick_pdf: "اختر ملف PDF للمعاينة",
    err_cut_order: "في حالة الصفحة الواحدة، يجب أن يكون موضع البداية أعلى من موضع النهاية.",
    warn_no_file: "يرجى اختيار ملف PDF أولاً.",
    err_int: "يجب أن تكون أرقام الصفحات أعداداً صحيحة.",
    err_ge1: "يجب أن تكون أرقام الصفحات 1 على الأقل.",
    err_order: "يجب أن تكون الصفحة الأولى ≤ الصفحة الأخيرة.",
    err_overflow: "الصفحة الأخيرة ({end}) تتجاوز إجمالي الصفحات ({total}).",
    err_read: "تعذر قراءة ملف PDF:\n{e}",
    err_password: "هذا الملف محمي بكلمة مرور. أزل كلمة المرور ثم حاول مرة أخرى.",
    err_save: "فشل إنشاء ملف PDF:\n{e}",
    err_engine: "تعذر تحميل محرك PDF. تأكد من اتصالك بالإنترنت مرة واحدة ثم أعد تحميل الصفحة.",
    created_by: "من إعداد",
    source: "الشيفرة المصدرية",
    lang_other: "English",
    rtl: true,
  },
};

const fmt = (s, vars = {}) => s.replace(/\{(\w+)\}/g, (_, k) => (k in vars ? vars[k] : `{${k}}`));
const $ = (sel) => document.querySelector(sel);
const LANG_KEY = "pdfPageCutter.lang";

let lang = "en";
let s = T.en;

// Worker plumbing
const worker = new Worker(new URL("./worker.js", import.meta.url), { type: "module" });
let nextId = 1;
const pending = new Map();
let engineReady = false;
let engineFailed = false;
let engineDetail = "";
const readyWaiters = [];

function failEngine(detail) {
  engineFailed = true;
  engineDetail = detail || "";
  const err = new Error("ENGINE");
  readyWaiters.splice(0).forEach((w) => w.reject(err));
  pending.forEach((p) => p.reject(err));
  pending.clear();
}

worker.onmessage = (e) => {
  const msg = e.data;
  if (msg.engineError) return failEngine(msg.engineError);
  if (msg.ready) {
    engineReady = true;
    readyWaiters.splice(0).forEach((w) => w.resolve());
    return;
  }
  const p = pending.get(msg.id);
  if (!p) return;
  pending.delete(msg.id);
  msg.ok ? p.resolve(msg.result) : p.reject(new Error(msg.error));
};
worker.onerror = (e) => {
  e.preventDefault?.();
  failEngine(e.message);
};

function engine() {
  if (engineReady) return Promise.resolve();
  if (engineFailed) return Promise.reject(new Error("ENGINE"));
  return new Promise((resolve, reject) => readyWaiters.push({ resolve, reject }));
}

async function call(type, args, transfer = []) {
  await engine();
  const id = nextId++;
  return new Promise((resolve, reject) => {
    pending.set(id, { resolve, reject });
    worker.postMessage({ id, type, args }, transfer);
  });
}

// State
const state = {
  fileName: "",
  totalPages: 0,
  loaded: false,
  startPct: 0,
  endPct: 100,
  resultUrl: null,
  resultFile: null,
};

const el = {
  fileInput: $("#fileInput"),
  fileName: $("#fileName"),
  pagesLabel: $("#pagesLabel"),
  startPage: $("#startPage"),
  endPage: $("#endPage"),
  outName: $("#outName"),
  saveBtn: $("#saveBtn"),
  result: $("#result"),
  downloadLink: $("#downloadLink"),
  shareBtn: $("#shareBtn"),
  status: $("#status"),
  resetBtn: $("#resetBtn"),
  langBtn: $("#langBtn"),
  langDialog: $("#langDialog"),
};

// Status line
function setStatus(text, kind = "") {
  el.status.textContent = text;
  el.status.className = "status" + (kind ? " " + kind : "");
}

function errorText(err, key) {
  const m = String(err && err.message || err);
  if (m === "ENGINE") return s.err_engine + (engineDetail ? `\n(${engineDetail})` : "");
  if (m === "PASSWORD") return s.err_password;
  return fmt(s[key], { e: m });
}

// Language
function applyLang(code) {
  lang = T[code] ? code : "en";
  s = T[lang];
  document.documentElement.lang = lang;
  document.documentElement.dir = s.rtl ? "rtl" : "ltr";
  document.title = s.title;
  document.querySelectorAll("[data-t]").forEach((node) => {
    const key = node.dataset.t;
    if (key === "no_file" && state.fileName) return;
    node.textContent = s[key];
  });
  el.langBtn.textContent = s.lang_other;
  el.pagesLabel.textContent = state.loaded ? fmt(s.total_pages, { n: state.totalPages }) : "";
  if (!el.status.classList.contains("error") && !el.status.classList.contains("busy")) {
    setStatus(state.resultUrl ? fmt(s.status_saved, { count: resultCount }) : "");
  }
  try { localStorage.setItem(LANG_KEY, lang); } catch { /* private mode */ }
}

el.langBtn.addEventListener("click", () => applyLang(lang === "en" ? "ar" : "en"));

el.langDialog.addEventListener("click", (e) => {
  const b = e.target.closest("[data-lang]");
  if (!b) return;
  applyLang(b.dataset.lang);
  el.langDialog.close();
});

// Cut previews
class CutPreview {
  constructor(root, mode) {
    this.root = root;
    this.mode = mode;                      // "start": discard above, "end": discard below
    this.box = root.querySelector(".page-box");
    this.wrap = root.querySelector(".page-wrap");
    this.img = root.querySelector("img");
    this.hatch = root.querySelector(".hatch");
    this.line = root.querySelector(".cut-line");
    this.input = root.querySelector(".pct");
    this.aspect = 612 / 792;
    this.index = -1;
    this.url = null;
    this.renderToken = 0;

    this.input.addEventListener("input", () => {
      const v = parseFloat(this.input.value);
      if (Number.isFinite(v)) this.setPct(v, false);
    });
    this.input.addEventListener("change", () => this.setPct(parseFloat(this.input.value)));

    let dragging = false;
    const move = (ev) => {
      const r = this.wrap.getBoundingClientRect();
      this.setPct(((ev.clientY - r.top) / Math.max(1, r.height)) * 100);
    };
    this.wrap.addEventListener("pointerdown", (ev) => {
      dragging = true;
      this.wrap.setPointerCapture(ev.pointerId);
      move(ev);
      ev.preventDefault();
    });
    this.wrap.addEventListener("pointermove", (ev) => { if (dragging) move(ev); });
    const stop = () => { dragging = false; };
    this.wrap.addEventListener("pointerup", stop);
    this.wrap.addEventListener("pointercancel", stop);

    this.draw();
  }

  get pct() { return this.mode === "start" ? state.startPct : state.endPct; }

  setPct(v, syncInput = true) {
    if (!Number.isFinite(v)) v = this.mode === "start" ? 0 : 100;
    v = Math.round(Math.max(0, Math.min(100, v)) * 10) / 10;
    if (this.mode === "start") state.startPct = v; else state.endPct = v;
    if (syncInput) this.input.value = String(v);
    this.draw();
    invalidateResult();
  }

  maxBoxHeight() {
    const vh = window.innerHeight || 800;
    return window.innerWidth <= 600 ? Math.min(vh * 0.48, 420) : Math.min(vh * 0.62, 640);
  }

  layout() {
    const bw = this.box.clientWidth, bh = this.maxBoxHeight();
    if (!bw || !bh) return;
    let w = bw, h = bw / this.aspect;
    if (h > bh) { h = bh; w = bh * this.aspect; }
    this.wrap.style.width = `${Math.floor(w)}px`;
    this.wrap.style.height = `${Math.floor(h)}px`;
    this.wrap.style.aspectRatio = "auto";
    this.box.style.height = `${Math.floor(h)}px`;
  }

  draw() {
    const p = this.pct;
    this.line.style.top = `${p}%`;
    if (this.mode === "start") {
      this.hatch.style.top = "0";
      this.hatch.style.height = `${p}%`;
    } else {
      this.hatch.style.top = `${p}%`;
      this.hatch.style.height = `${100 - p}%`;
    }
  }

  clear() {
    this.index = -1;
    this.renderToken++;
    if (this.url) URL.revokeObjectURL(this.url);
    this.url = null;
    this.img.removeAttribute("src");
    this.wrap.classList.remove("has-image");
    this.aspect = 612 / 792;
    this.layout();
  }

  async show(index) {
    this.index = index;
    const token = ++this.renderToken;
    const dpr = Math.min(window.devicePixelRatio || 1, 2.5);
    const maxW = Math.min(1600, Math.max(120, this.box.clientWidth * dpr));
    const maxH = Math.min(2000, Math.max(160, this.maxBoxHeight() * dpr));
    try {
      const { png, pw, ph } = await call("render", { index, maxW, maxH });
      if (token !== this.renderToken) return;
      if (this.url) URL.revokeObjectURL(this.url);
      this.url = URL.createObjectURL(new Blob([png], { type: "image/png" }));
      this.aspect = pw / ph;
      this.img.src = this.url;
      this.wrap.classList.add("has-image");
      this.layout();
    } catch {
      if (token === this.renderToken) this.clear();
    }
  }
}

const prevStart = new CutPreview(document.querySelector('.preview[data-mode="start"]'), "start");
const prevEnd = new CutPreview(document.querySelector('.preview[data-mode="end"]'), "end");

function resetCut() {
  prevStart.setPct(0);
  prevEnd.setPct(100);
}
el.resetBtn.addEventListener("click", resetCut);

function readRange() {
  const a = el.startPage.value.trim(), b = el.endPage.value.trim();
  if (!/^\d+$/.test(a) || !/^\d+$/.test(b)) return null;
  return [parseInt(a, 10), parseInt(b, 10)];
}

let previewTimer = null;
function schedulePreview() {
  clearTimeout(previewTimer);
  previewTimer = setTimeout(refreshPreviews, 250);
}

function refreshPreviews() {
  if (!state.loaded) { prevStart.clear(); prevEnd.clear(); return; }
  const r = readRange();
  if (!r) return;
  const [start, end] = r;
  const n = state.totalPages;
  if (!(start >= 1 && start <= n && end >= 1 && end <= n)) return;
  prevStart.show(start - 1);
  prevEnd.show(end - 1);
}

for (const inp of [el.startPage, el.endPage]) {
  inp.addEventListener("input", () => { invalidateResult(); schedulePreview(); });
}
el.outName.addEventListener("input", invalidateResult);

// Re-fit (and re-render sharper) when the window or device orientation changes.
let fitTimer = null;
const ro = new ResizeObserver(() => {
  prevStart.layout();
  prevEnd.layout();
  clearTimeout(fitTimer);
  fitTimer = setTimeout(() => {
    if (prevStart.index >= 0) prevStart.show(prevStart.index);
    if (prevEnd.index >= 0) prevEnd.show(prevEnd.index);
  }, 300);
});
ro.observe(document.querySelector("#previews"));

// Picking a PDF
el.fileInput.addEventListener("change", async () => {
  const file = el.fileInput.files && el.fileInput.files[0];
  el.fileInput.value = "";                 // allow re-picking the same file
  if (!file) return;
  invalidateResult();
  setStatus(engineReady ? s.status_opening : s.status_loading_engine, "busy");
  try {
    const bytes = await file.arrayBuffer();
    const { pages } = await call("open", { bytes }, [bytes]);
    state.loaded = true;
    state.totalPages = pages;
    state.fileName = file.name;
    el.fileName.textContent = file.name;
    el.fileName.title = file.name;
    el.pagesLabel.textContent = fmt(s.total_pages, { n: pages });
    el.startPage.value = "1";
    el.endPage.value = String(pages);
    el.startPage.max = el.endPage.max = String(pages);
    const base = file.name.replace(/\.pdf$/i, "");
    el.outName.value = `${base}_pages`;
    setStatus("");
    resetCut();
    refreshPreviews();
  } catch (err) {
    state.loaded = false;
    state.totalPages = 0;
    state.fileName = "";
    el.fileName.textContent = s.no_file;
    el.pagesLabel.textContent = "";
    prevStart.clear();
    prevEnd.clear();
    setStatus(errorText(err, "err_read"), "error");
  }
});

// Saving
let resultCount = 0;

function invalidateResult() {
  if (state.resultUrl) URL.revokeObjectURL(state.resultUrl);
  state.resultUrl = null;
  state.resultFile = null;
  el.result.hidden = true;
  el.downloadLink.removeAttribute("href");
  if (!el.status.classList.contains("busy") && !el.status.classList.contains("error")) setStatus("");
}

el.saveBtn.addEventListener("click", async () => {
  if (!state.loaded) return setStatus(s.warn_no_file, "error");
  const r = readRange();
  if (!r) return setStatus(s.err_int, "error");
  const [start, end] = r;
  const total = state.totalPages;
  if (start < 1 || end < 1) return setStatus(s.err_ge1, "error");
  if (start > end) return setStatus(s.err_order, "error");
  if (end > total) return setStatus(fmt(s.err_overflow, { end, total }), "error");

  const topFrac = Math.max(0, Math.min(1, state.startPct / 100));
  const botFrac = Math.max(0, Math.min(1, state.endPct / 100));
  if (start === end && topFrac > 0 && botFrac < 1 && topFrac >= botFrac) {
    return setStatus(s.err_cut_order, "error");
  }

  let name = el.outName.value.trim().replace(/[\\/:*?"<>|]+/g, "_") || "output";
  if (!/\.pdf$/i.test(name)) name += ".pdf";

  invalidateResult();
  el.saveBtn.disabled = true;
  setStatus(s.status_working, "busy");
  try {
    const { pdf } = await call("cut", { start, end, topFrac, botFrac });
    const blob = new Blob([pdf], { type: "application/pdf" });
    state.resultUrl = URL.createObjectURL(blob);
    try { state.resultFile = new File([blob], name, { type: "application/pdf" }); } catch { state.resultFile = null; }
    el.downloadLink.href = state.resultUrl;
    el.downloadLink.download = name;
    el.shareBtn.hidden = !(state.resultFile && navigator.canShare && navigator.canShare({ files: [state.resultFile] }));
    el.result.hidden = false;
    resultCount = end - start + 1;
    setStatus(fmt(s.status_saved, { count: resultCount }));
  } catch (err) {
    setStatus(errorText(err, "err_save"), "error");
  } finally {
    el.saveBtn.disabled = false;
  }
});

el.shareBtn.addEventListener("click", async () => {
  if (!state.resultFile) return;
  try {
    await navigator.share({ files: [state.resultFile], title: state.resultFile.name });
  } catch { /* the user closed the share sheet */ }
});

// Start-up
let saved = null;
try { saved = localStorage.getItem(LANG_KEY); } catch { /* private mode */ }
applyLang(saved || "en");
if (!saved) {
  if (typeof el.langDialog.showModal === "function") el.langDialog.showModal();
}
prevStart.layout();
prevEnd.layout();

// Offline support: cache the app and the PDF engine after the first visit.
if ("serviceWorker" in navigator && location.protocol === "https:") {
  navigator.serviceWorker.register("./sw.js").catch(() => {});
}
