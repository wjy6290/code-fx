// style/webgl2/verify/harness.js
//
// Browser-side verification harness for the frozen style/webgl2 contract (API.md §2–§5).
// This file is *driven* over CDP by `run.mjs`; it exposes `window.__VERIFY__` and only uses
// contract-level API (catalog entries + instance debug extensions §4). It contains no
// effect-specific knowledge, so it can validate any conforming catalog.
//
// Roundtrip budget matters: multi-step operations (seeded series, perf loops, loss/restore)
// run entirely in the page and return compact JSON.

const PAGE_ERRORS = [];
window.addEventListener("error", (e) => {
  PAGE_ERRORS.push({
    kind: "error",
    message: String(e.message || e.error || e),
    source: e.filename ? `${e.filename}:${e.lineno}:${e.colno}` : null,
    stack: e.error?.stack ? String(e.error.stack).split("\n").slice(0, 8).join("\n") : null,
    at: performance.now(),
  });
});
window.addEventListener("unhandledrejection", (e) => {
  const r = e.reason;
  PAGE_ERRORS.push({
    kind: "unhandledrejection",
    message: r?.message !== undefined ? String(r.message) : String(r),
    name: r?.name ?? null,
    code: r?.code ?? null,
    stack: r?.stack ? String(r.stack).split("\n").slice(0, 8).join("\n") : null,
    at: performance.now(),
  });
});

const state = {
  readyState: "loading", // loading | ok | error
  catalogError: null,
  FxError: null,
  FX_ERROR: null,
  palettes: null,
  entries: [],
  entryById: Object.create(null),
  inst: null,
  entry: null,
  canvas: null,
  opts: null,
  lastDisposed: null,
  canvases: new Map(),
  contextEvents: [],
  snapshots: new Map(),
  patch: {
    getContextOriginal: null,
    getExtensionOriginal: null,
    blockedGetContextCalls: 0,
    blockedExtensions: [],
    noWebGL2: false,
    active: false,
  },
};

const now = () => performance.now();
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const stage = () => document.getElementById("stage");

function errInfo(e) {
  const info = {
    name: e?.name ?? null,
    message: e?.message !== undefined ? String(e.message) : String(e),
    code: e?.code ?? null,
    detail: null,
    stack: null,
    isFxError: false,
  };
  try {
    if (typeof state.FxError === "function" && e instanceof state.FxError) info.isFxError = true;
  } catch {
    /* ignore */
  }
  if (e?.detail !== undefined) {
    try {
      info.detail = typeof e.detail === "string" ? e.detail : JSON.stringify(e.detail).slice(0, 4000);
    } catch {
      info.detail = String(e.detail).slice(0, 4000);
    }
  }
  if (e?.stack) info.stack = String(e.stack).split("\n").slice(0, 10).join("\n");
  return info;
}

function safeStatus(inst) {
  try {
    const s = inst.status();
    return { ok: true, status: s };
  } catch (e) {
    return { ok: false, error: errInfo(e) };
  }
}

function getCanvas(key, width, height, fresh) {
  let canvas = state.canvases.get(key);
  if (!canvas || fresh) {
    if (canvas) {
      try {
        canvas.remove();
      } catch {
        /* ignore */
      }
      state.canvases.delete(key);
    }
    canvas = document.createElement("canvas");
    canvas.dataset.verifyKey = key;
    canvas.style.position = "fixed";
    canvas.style.left = "0px";
    canvas.style.top = "0px";
    canvas.style.zIndex = "2";
    canvas.style.display = "block";
    stage().appendChild(canvas);
    state.canvases.set(key, canvas);
  }
  if (canvas.width !== width) canvas.width = width;
  if (canvas.height !== height) canvas.height = height;
  canvas.style.width = `${width}px`;
  canvas.style.height = `${height}px`;
  return canvas;
}

function attachContextListeners(canvas) {
  if (canvas.__verifyCtxListeners) return;
  canvas.__verifyCtxListeners = true;
  canvas.addEventListener("webglcontextlost", () => {
    state.contextEvents.push({ type: "webglcontextlost", at: now() });
  });
  canvas.addEventListener("webglcontextrestored", () => {
    state.contextEvents.push({ type: "webglcontextrestored", at: now() });
  });
}

function entryMeta(entry) {
  return {
    id: entry?.id ?? null,
    name: entry?.name ?? null,
    category: entry?.category ?? null,
    duration: entry?.duration ?? null,
    loop: entry?.loop ?? null,
    size: Array.isArray(entry?.size) ? entry.size.slice() : null,
    origin: Array.isArray(entry?.origin) ? entry.origin.slice() : null,
    tags: Array.isArray(entry?.tags) ? entry.tags.slice() : null,
    referenceEffectId: entry?.referenceEffectId ?? null,
    defaultSeed: entry?.defaultSeed ?? null,
    defaultPalette: entry?.defaultPalette ?? null,
    createType: typeof entry?.create,
  };
}

async function init() {
  try {
    const mod = await import("../catalog.js");
    state.FxError = typeof mod.FxError === "function" ? mod.FxError : null;
    state.FX_ERROR = mod.FX_ERROR ?? null;
    state.palettes = mod.PALETTES && typeof mod.PALETTES === "object" ? mod.PALETTES : null;
    const entries = Array.isArray(mod.entries) ? mod.entries.slice() : [];
    for (const entry of entries) {
      if (!entry || typeof entry.id !== "string") continue;
      state.entries.push(entry);
      state.entryById[entry.id] = entry;
    }
    state.readyState = "ok";
    return { ok: true, entryCount: state.entries.length };
  } catch (e) {
    state.catalogError = errInfo(e);
    state.readyState = "error";
    return { ok: false, error: state.catalogError };
  }
}

// ---------------------------------------------------------------------------------------------
// Capability probe (independent of catalog: throws away its own context afterwards)
// ---------------------------------------------------------------------------------------------
function probe() {
  const out = {
    dpr: window.devicePixelRatio,
    ua: navigator.userAgent,
    webgl2: false,
    error: null,
  };
  const canvas = document.createElement("canvas");
  canvas.width = 64;
  canvas.height = 64;
  let gl = null;
  try {
    gl = canvas.getContext("webgl2", {
      alpha: true,
      antialias: false,
      depth: false,
      stencil: false,
      preserveDrawingBuffer: false,
      premultipliedAlpha: false,
    });
  } catch (e) {
    out.error = errInfo(e);
    return out;
  }
  if (!gl) {
    out.error = { name: "Error", message: "canvas.getContext('webgl2') 返回 null" };
    return out;
  }
  out.webgl2 = true;
  try {
    out.version = gl.getParameter(gl.VERSION);
    out.shadingLanguageVersion = gl.getParameter(gl.SHADING_LANGUAGE_VERSION);
    out.vendor = gl.getParameter(gl.VENDOR);
    out.renderer = gl.getParameter(gl.RENDERER);
    out.maxTextureSize = gl.getParameter(gl.MAX_TEXTURE_SIZE);
    out.maxSamples = gl.getParameter(gl.MAX_SAMPLES);
    const debug = gl.getExtension("WEBGL_debug_renderer_info");
    out.capabilities = {
      colorBufferFloat: !!gl.getExtension("EXT_color_buffer_float"),
      colorBufferHalfFloat: !!gl.getExtension("EXT_color_buffer_half_float"),
      timerQuery: !!gl.getExtension("EXT_disjoint_timer_query_webgl2"),
      loseContext: !!gl.getExtension("WEBGL_lose_context"),
      debugRenderer: !!debug,
    };
    if (debug) {
      out.unmaskedVendor = gl.getParameter(debug.UNMASKED_VENDOR_WEBGL);
      out.unmaskedRenderer = gl.getParameter(debug.UNMASKED_RENDERER_WEBGL);
    }
    try {
      gl.getExtension("WEBGL_lose_context")?.loseContext();
    } catch {
      /* ignore */
    }
  } finally {
    canvas.remove();
  }
  return out;
}

function meta() {
  const palettes = {};
  if (state.palettes) {
    for (const [id, names] of Object.entries(state.palettes)) {
      palettes[id] = names && typeof names === "object" ? Object.keys(names) : [];
    }
  }
  return {
    readyState: state.readyState,
    catalogError: state.catalogError,
    pageErrors: PAGE_ERRORS.slice(),
    contextEvents: state.contextEvents.slice(),
    fxError: {
      exported: typeof state.FxError === "function",
      name: state.FxError?.name ?? null,
      isErrorSubclass: typeof state.FxError === "function" && state.FxError.prototype instanceof Error,
    },
    errorCodes: state.FX_ERROR && typeof state.FX_ERROR === "object" ? JSON.parse(JSON.stringify(state.FX_ERROR)) : null,
    palettes,
    entries: state.entries.map(entryMeta),
    canvases: [...state.canvases.keys()],
    instance: state.inst ? safeStatus(state.inst) : null,
  };
}

// ---------------------------------------------------------------------------------------------
// Instance lifecycle
// ---------------------------------------------------------------------------------------------
function create(opts) {
  const { id, seed, palette, canvasKey = "main", width = 960, height = 540, freshCanvas = false } = opts ?? {};
  const entry = state.entryById[id];
  if (!entry) {
    return { ok: false, error: { name: "HarnessError", message: `未知 entry id: ${String(id)}`, code: "harness-unknown-entry" } };
  }
  if (state.inst) {
    try {
      state.inst.dispose();
    } catch {
      /* ignored: dispose assertion is tested explicitly through dispose() */
    }
    state.inst = null;
    state.entry = null;
    state.canvas = null;
    state.opts = null;
  }
  const canvas = getCanvas(canvasKey, width, height, freshCanvas);
  attachContextListeners(canvas);
  const t0 = now();
  try {
    const inst = entry.create({ canvas, seed, palette });
    if (!inst || typeof inst !== "object") {
      return {
        ok: false,
        createMs: now() - t0,
        threw: false,
        error: { name: "HarnessError", message: "entry.create() 未返回实例对象", code: null },
      };
    }
    state.inst = inst;
    state.entry = entry;
    state.canvas = canvas;
    state.opts = { id, seed: seed ?? entry.defaultSeed ?? null, palette: palette ?? entry.defaultPalette ?? null, canvasKey, width, height };
    return { ok: true, createMs: now() - t0, status: safeStatus(inst) };
  } catch (e) {
    return { ok: false, createMs: now() - t0, threw: true, error: errInfo(e) };
  }
}

function dispose() {
  if (!state.inst) return { ok: true, wasNull: true, threw: false };
  const inst = state.inst;
  state.lastDisposed = inst;
  state.inst = null;
  state.entry = null;
  state.canvas = null;
  state.opts = null;
  const t0 = now();
  try {
    inst.dispose();
    return { ok: true, wasNull: false, threw: false, disposeMs: now() - t0 };
  } catch (e) {
    return { ok: false, wasNull: false, threw: true, disposeMs: now() - t0, error: errInfo(e) };
  }
}

function disposeAgain() {
  if (!state.lastDisposed) return { ok: false, reason: "没有已 dispose 的实例" };
  const t0 = now();
  try {
    state.lastDisposed.dispose();
    return { ok: true, threw: false, disposeMs: now() - t0 };
  } catch (e) {
    return { ok: false, threw: true, disposeMs: now() - t0, error: errInfo(e) };
  }
}

function renderDisposed(t) {
  if (!state.lastDisposed) return { ok: false, reason: "没有已 dispose 的实例" };
  const t0 = now();
  try {
    const ret = state.lastDisposed.render(t);
    return { ok: true, threw: false, ret, cpuMs: now() - t0 };
  } catch (e) {
    return { ok: false, threw: true, cpuMs: now() - t0, error: errInfo(e) };
  }
}

function render(t) {
  if (!state.inst) return { ok: false, threw: false, ret: false, reason: "没有实例" };
  const t0 = now();
  try {
    const ret = state.inst.render(t);
    return { ok: true, threw: false, ret, cpuMs: now() - t0 };
  } catch (e) {
    return { ok: false, threw: true, ret: null, cpuMs: now() - t0, error: errInfo(e) };
  }
}

function hash() {
  if (!state.inst) return { ok: false, reason: "没有实例" };
  try {
    const value = state.inst.hashFrame();
    return { ok: true, hash: value };
  } catch (e) {
    return { ok: false, error: errInfo(e) };
  }
}

function status() {
  if (!state.inst) return { ok: false, reason: "没有实例" };
  return safeStatus(state.inst);
}

function gpuStats() {
  if (!state.inst) return { ok: false, reason: "没有实例" };
  try {
    const stats = typeof state.inst.getGpuStats === "function" ? state.inst.getGpuStats() : null;
    return { ok: true, stats };
  } catch (e) {
    return { ok: false, error: errInfo(e) };
  }
}

function canvasInfo() {
  const canvas = state.canvas;
  if (!canvas) return { ok: false, reason: "没有实例" };
  const rect = canvas.getBoundingClientRect();
  return {
    ok: true,
    width: canvas.width,
    height: canvas.height,
    cssWidth: canvas.style.width,
    cssHeight: canvas.style.height,
    rect: { x: rect.x, y: rect.y, width: rect.width, height: rect.height },
    dpr: window.devicePixelRatio,
    clientWidth: canvas.clientWidth,
    clientHeight: canvas.clientHeight,
  };
}

function resize(opts) {
  const { width, height } = opts ?? {};
  if (!state.canvas) return { ok: false, reason: "没有实例" };
  if (!(Number.isFinite(width) && Number.isFinite(height) && width > 0 && height > 0)) {
    return { ok: false, reason: `非法尺寸 ${width}x${height}` };
  }
  state.canvas.width = width;
  state.canvas.height = height;
  state.canvas.style.width = `${width}px`;
  state.canvas.style.height = `${height}px`;
  return { ok: true, width: state.canvas.width, height: state.canvas.height };
}

function showOnly(key) {
  for (const [k, canvas] of state.canvases) canvas.style.display = k === key ? "block" : "none";
  const canvas = state.canvases.get(key);
  if (!canvas) return { ok: false, reason: `没有 canvas key: ${key}` };
  const rect = canvas.getBoundingClientRect();
  return {
    ok: true,
    key,
    width: canvas.width,
    height: canvas.height,
    rect: { x: rect.x, y: rect.y, width: rect.width, height: rect.height },
    dpr: window.devicePixelRatio,
  };
}

/**
 * Release a pooled canvas and its WebGL2 context. The harness intentionally reuses canvases to
 * stay far below Chrome's per-renderer live-context limit (~16); call this for one-shot canvases.
 */
function releaseCanvas(opts) {
  const key = opts?.key;
  const canvas = state.canvases.get(key);
  if (!canvas) return { ok: true, missing: true, key };
  let released = false;
  try {
    const gl = canvas.getContext("webgl2");
    const ext = gl?.getExtension("WEBGL_lose_context");
    if (ext) {
      ext.loseContext();
      released = true;
    }
  } catch {
    /* ignore */
  }
  try {
    canvas.remove();
  } catch {
    /* ignore */
  }
  state.canvases.delete(key);
  return { ok: true, released, key };
}

/** Release every pooled canvas (final cleanup; keeps context count bounded during the run). */
function releaseAll() {
  const keys = [...state.canvases.keys()];
  const results = keys.map((key) => releaseCanvas({ key }));
  state.canvases.clear();
  state.canvas = null;
  return { ok: true, released: results.filter((r) => r.released).length, keys };
}

// ---------------------------------------------------------------------------------------------
// Pixel helpers
// ---------------------------------------------------------------------------------------------
function readPixelsRaw() {
  if (!state.inst) return null;
  const px = state.inst.readPixels();
  return px ?? null;
}

function readPixelsInfo() {
  if (!state.inst) return { ok: false, reason: "没有实例" };
  try {
    const px = state.inst.readPixels();
    if (px == null) return { ok: true, null: true, length: 0 };
    return { ok: true, null: false, length: px.length, isUint8: px instanceof Uint8Array };
  } catch (e) {
    return { ok: false, error: errInfo(e) };
  }
}

function frameStats() {
  if (!state.inst) return { ok: false, reason: "没有实例" };
  try {
    const px = state.inst.readPixels();
    if (!px) return { ok: false, reason: "readPixels() 返回 null" };
    const pixels = px.length >> 2;
    let alphaGt0 = 0;
    let alphaFull = 0;
    let sumR = 0;
    let sumG = 0;
    let sumB = 0;
    let maxR = 0;
    let maxG = 0;
    let maxB = 0;
    let lumaSum = 0;
    for (let i = 0; i < px.length; i += 4) {
      const r = px[i];
      const g = px[i + 1];
      const b = px[i + 2];
      const a = px[i + 3];
      if (a > 0) {
        alphaGt0++;
        sumR += r;
        sumG += g;
        sumB += b;
        lumaSum += 0.2126 * r + 0.7152 * g + 0.0722 * b;
        if (r > maxR) maxR = r;
        if (g > maxG) maxG = g;
        if (b > maxB) maxB = b;
      }
      if (a === 255) alphaFull++;
    }
    const visible = Math.max(1, alphaGt0);
    return {
      ok: true,
      length: px.length,
      pixels,
      alphaGt0,
      alphaGt0Ratio: pixels ? alphaGt0 / pixels : 0,
      alphaFull,
      alphaFullRatio: pixels ? alphaFull / pixels : 0,
      meanR: sumR / visible,
      meanG: sumG / visible,
      meanB: sumB / visible,
      meanLuma: lumaSum / visible,
      maxRGB: [maxR, maxG, maxB],
      fullyTransparent: alphaGt0 === 0,
    };
  } catch (e) {
    return { ok: false, error: errInfo(e) };
  }
}

function readPixelsBase64() {
  if (!state.inst) return { ok: false, reason: "没有实例" };
  try {
    const px = state.inst.readPixels();
    if (!px) return { ok: false, reason: "readPixels() 返回 null" };
    let binary = "";
    const chunk = 0x8000;
    for (let i = 0; i < px.length; i += chunk) {
      binary += String.fromCharCode.apply(null, px.subarray(i, Math.min(i + chunk, px.length)));
    }
    return { ok: true, length: px.length, b64: btoa(binary) };
  } catch (e) {
    return { ok: false, error: errInfo(e) };
  }
}

function snapshot(opts) {
  const slot = opts?.slot ?? "default";
  if (!state.inst) return { ok: false, reason: "没有实例" };
  try {
    const px = state.inst.readPixels();
    if (!px) {
      state.snapshots.set(slot, null);
      return { ok: false, reason: "readPixels() 返回 null", slot };
    }
    state.snapshots.set(slot, Uint8Array.from(px));
    return { ok: true, slot, length: px.length };
  } catch (e) {
    return { ok: false, slot, error: errInfo(e) };
  }
}

function compareSnapshot(opts) {
  const slot = opts?.slot ?? "default";
  if (!state.inst) return { ok: false, reason: "没有实例" };
  const saved = state.snapshots.get(slot);
  if (!saved) return { ok: false, reason: `快照不存在: ${slot}` };
  try {
    const px = state.inst.readPixels();
    if (!px) return { ok: false, reason: "readPixels() 返回 null" };
    if (px.length !== saved.length) {
      return { ok: true, equal: false, reason: "length-mismatch", savedLength: saved.length, length: px.length };
    }
    let firstDiff = -1;
    let diffCount = 0;
    let maxDiff = 0;
    for (let i = 0; i < px.length; i++) {
      if (px[i] !== saved[i]) {
        if (firstDiff < 0) firstDiff = i;
        diffCount++;
        const d = Math.abs(px[i] - saved[i]);
        if (d > maxDiff) maxDiff = d;
      }
    }
    return {
      ok: true,
      equal: diffCount === 0,
      slot,
      length: px.length,
      diffCount,
      maxChannelDiff: maxDiff,
      firstDiffIndex: firstDiff,
      firstDiffPixel:
        firstDiff >= 0
          ? {
              pixel: firstDiff >> 2,
              channel: firstDiff & 3,
              x: (firstDiff >> 2) % (state.canvas?.width ?? 1),
              y: Math.floor((firstDiff >> 2) / (state.canvas?.width ?? 1)),
            }
          : null,
    };
  } catch (e) {
    return { ok: false, slot, error: errInfo(e) };
  }
}

// ---------------------------------------------------------------------------------------------
// Seeded hash series (forward / reverse / random jump order)
// ---------------------------------------------------------------------------------------------
function orderOf(count, mode, rngSeed) {
  const indexes = Array.from({ length: count }, (_, i) => i);
  if (mode === "reverse") return indexes.reverse();
  if (mode === "random") {
    let s = (Number(rngSeed) >>> 0) || 0x9e3779b9;
    const rnd = () => {
      s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
      return s / 4294967296;
    };
    for (let i = indexes.length - 1; i > 0; i--) {
      const j = Math.floor(rnd() * (i + 1));
      const tmp = indexes[i];
      indexes[i] = indexes[j];
      indexes[j] = tmp;
    }
    return indexes;
  }
  return indexes;
}

function captureSeries(opts) {
  const { times, mode = "forward", rngSeed = 1337 } = opts ?? {};
  if (!state.inst) return { ok: false, reason: "没有实例" };
  if (!Array.isArray(times) || !times.length) return { ok: false, reason: "times 必须是非空数组" };
  const order = orderOf(times.length, mode, rngSeed);
  const hashes = new Array(times.length);
  const returns = new Array(times.length);
  try {
    for (const index of order) {
      returns[index] = state.inst.render(times[index]);
      hashes[index] = state.inst.hashFrame();
    }
    return { ok: true, mode, order, hashes, returns };
  } catch (e) {
    return { ok: false, mode, error: errInfo(e), hashes, returns };
  }
}

// ---------------------------------------------------------------------------------------------
// Context loss / restore
// ---------------------------------------------------------------------------------------------
async function waitUntil(fn, timeoutMs, intervalMs = 25) {
  const t0 = now();
  let lastError;
  while (now() - t0 < timeoutMs) {
    try {
      if (fn()) return { ok: true, waitedMs: now() - t0 };
    } catch (e) {
      lastError = errInfo(e);
    }
    await sleep(intervalMs);
  }
  return { ok: false, waitedMs: now() - t0, error: lastError ?? null };
}

function loseContext() {
  if (!state.inst) return { ok: false, reason: "没有实例" };
  try {
    const ret = state.inst.loseContext();
    return { ok: true, ret: ret ?? null };
  } catch (e) {
    return { ok: false, threw: true, error: errInfo(e) };
  }
}

function restoreContext() {
  if (!state.inst) return { ok: false, reason: "没有实例" };
  try {
    const ret = state.inst.restoreContext();
    return { ok: true, ret: ret ?? null };
  } catch (e) {
    return { ok: false, threw: true, error: errInfo(e) };
  }
}

async function loseRestore(opts) {
  const { t, lostTimeoutMs = 3000, restoredTimeoutMs = 5000 } = opts ?? {};
  const out = { t, ok: false };
  if (!state.inst) return { ok: false, reason: "没有实例" };
  const inst = state.inst;
  out.statusBefore = safeStatus(inst);
  const before = render(t);
  out.renderBefore = before;
  out.hashBefore = (() => {
    try {
      return inst.hashFrame();
    } catch {
      return null;
    }
  })();
  if (typeof inst.loseContext !== "function" || typeof inst.restoreContext !== "function") {
    return { ...out, reason: "实例未实现 loseContext/restoreContext" };
  }
  const t0 = now();
  try {
    out.loseRet = inst.loseContext();
  } catch (e) {
    out.loseThrew = errInfo(e);
  }
  const lost = await waitUntil(() => safeStatus(inst).status?.lost === true, lostTimeoutMs);
  out.lost = lost.ok;
  out.lostWaitMs = now() - t0;
  out.lostError = lost.error ?? null;
  if (!lost.ok) {
    out.statusAtTimeout = safeStatus(inst);
    return out;
  }
  // While lost: render must return false and must not throw; no status() failure expected.
  out.renderWhileLost = render(t);
  out.hashWhileLost = (() => {
    try {
      return inst.hashFrame();
    } catch {
      return "threw";
    }
  })();
  out.statusWhileLost = safeStatus(inst);
  const t1 = now();
  try {
    out.restoreRet = inst.restoreContext();
  } catch (e) {
    out.restoreThrew = errInfo(e);
  }
  const restored = await waitUntil(() => safeStatus(inst).status?.lost === false, restoredTimeoutMs);
  out.restored = restored.ok;
  out.restoreWaitMs = now() - t1;
  out.restoreError = restored.error ?? null;
  if (!restored.ok) {
    out.statusAtRestoreTimeout = safeStatus(inst);
    return out;
  }
  // Give the engine one macrotask to finish any queued rebuild work, then render.
  await sleep(60);
  out.renderAfter = render(t);
  try {
    out.hashAfterFirstRender = inst.hashFrame();
  } catch {
    out.hashAfterFirstRender = null;
  }
  // Diagnostic only: if the first frame after restore differs, does a second render converge?
  out.renderAfter2 = render(t);
  try {
    out.hashAfter = inst.hashFrame();
  } catch {
    out.hashAfter = null;
  }
  out.statusAfter = safeStatus(inst);
  out.events = state.contextEvents.slice(-6);
  out.ok = true;
  return out;
}

// ---------------------------------------------------------------------------------------------
// Forced-capability monkeypatches (must be installed *before* entry.create)
// ---------------------------------------------------------------------------------------------
function patch(opts) {
  const { noWebGL2 = false, noFloatColorBuffer = false, noTimerQuery = false } = opts ?? {};
  restorePatches();
  const applied = { noWebGL2: false, blockedExtensions: [] };
  if (noWebGL2) {
    if (!state.patch.getContextOriginal) state.patch.getContextOriginal = HTMLCanvasElement.prototype.getContext;
    const original = state.patch.getContextOriginal;
    state.patch.blockedGetContextCalls = 0;
    HTMLCanvasElement.prototype.getContext = function patchedGetContext(type, ...rest) {
      if (typeof type === "string" && type.toLowerCase().startsWith("webgl2")) {
        state.patch.blockedGetContextCalls++;
        return null;
      }
      return original.call(this, type, ...rest);
    };
    applied.noWebGL2 = true;
    state.patch.noWebGL2 = true;
  }
  if (noFloatColorBuffer || noTimerQuery) {
    const proto = window.WebGL2RenderingContext?.prototype;
    if (!proto) return { ok: false, reason: "WebGL2RenderingContext 不存在，无法安装扩展 patch", ...applied };
    if (!state.patch.getExtensionOriginal) state.patch.getExtensionOriginal = proto.getExtension;
    const original = state.patch.getExtensionOriginal;
    const blocked = new Set();
    if (noFloatColorBuffer) {
      blocked.add("EXT_color_buffer_float");
      blocked.add("EXT_color_buffer_half_float");
    }
    if (noTimerQuery) blocked.add("EXT_disjoint_timer_query_webgl2");
    proto.getExtension = function patchedGetExtension(name) {
      if (blocked.has(name)) return null;
      return original.call(this, name);
    };
    applied.blockedExtensions = [...blocked];
    state.patch.blockedExtensions = applied.blockedExtensions;
  }
  state.patch.active = true;
  return { ok: true, ...applied };
}

function restorePatches() {
  if (state.patch.getContextOriginal) {
    HTMLCanvasElement.prototype.getContext = state.patch.getContextOriginal;
    state.patch.getContextOriginal = null;
  }
  if (state.patch.getExtensionOriginal) {
    const proto = window.WebGL2RenderingContext?.prototype;
    if (proto) proto.getExtension = state.patch.getExtensionOriginal;
    state.patch.getExtensionOriginal = null;
  }
  const result = {
    ok: true,
    restoredGetContext: true,
    restoredGetExtension: true,
    blockedGetContextCalls: state.patch.blockedGetContextCalls,
  };
  state.patch.active = false;
  state.patch.noWebGL2 = false;
  state.patch.blockedExtensions = [];
  return result;
}

function patchState() {
  return {
    active: state.patch.active,
    getContextPatched: !!state.patch.getContextOriginal,
    getExtensionPatched: !!state.patch.getExtensionOriginal,
    blockedGetContextCalls: state.patch.blockedGetContextCalls,
    blockedExtensions: state.patch.blockedExtensions.slice(),
  };
}

// ---------------------------------------------------------------------------------------------
// GPU stats polling (engine reads timer queries back asynchronously)
// ---------------------------------------------------------------------------------------------
// ---------------------------------------------------------------------------------------------
// GPU resource tracking + deterministic failure injection (init-failure rollback regression)
//
// The real WebGL2 context is instrumented at the WebGL2RenderingContext.prototype level:
//   - create*/delete* wrappers keep per-context created/deleted/live counts for the object kinds the engine uses;
//   - compileShader / linkProgram / getProgramParameter wrappers inject a reproducible failure at a chosen call.
// All assertions live in run.mjs; this file only records what happened.
// ---------------------------------------------------------------------------------------------

const RESOURCE_SPECS = [
  { kind: "program", create: "createProgram", del: "deleteProgram" },
  { kind: "shader", create: "createShader", del: "deleteShader" },
  { kind: "buffer", create: "createBuffer", del: "deleteBuffer" },
  { kind: "vertexArray", create: "createVertexArray", del: "deleteVertexArray" },
  { kind: "texture", create: "createTexture", del: "deleteTexture" },
  { kind: "framebuffer", create: "createFramebuffer", del: "deleteFramebuffer" },
  { kind: "renderbuffer", create: "createRenderbuffer", del: "deleteRenderbuffer" },
  { kind: "query", create: "createQuery", del: "deleteQuery" },
  { kind: "sampler", create: "createSampler", del: "deleteSampler" },
];

const RESOURCE_KINDS = RESOURCE_SPECS.map((spec) => spec.kind);
const RESOURCE_EVENT_LIMIT = 4000;

const glTrack = {
  installed: false,
  originals: new Map(), // method name -> original
  contexts: new WeakMap(), // gl -> { created, deleted, live, events }
};

const fault = {
  active: false,
  spec: null,
  trigger: null,
  lastTrigger: null,
  restore: null,
};

const hostResources = new Map(); // canvasKey -> { canvas, gl, handles, baseline }

// Native WebGL program-lifecycle probes: the object handles must stay in the page (they cannot be serialized),
// so setup/release happen in one round-trip each and only booleans/numbers cross CDP.
const programProbes = new Map(); // canvasKey -> { inst, gl, canvas, copyProgram, trackerBaseline }

const EMPTY_GLSL = `#version 300 es
precision highp float;
void main() {
  // deliberately invalid GLSL: injected by verify/harness.js for rollback testing
  this is_not_valid_glsl;
}
`;

function emptyResourceCounts() {
  const out = { created: {}, deleted: {}, live: {} };
  for (const kind of RESOURCE_KINDS) {
    out.created[kind] = 0;
    out.deleted[kind] = 0;
    out.live[kind] = 0;
  }
  return out;
}

function statsFor(gl) {
  let stats = glTrack.contexts.get(gl);
  if (!stats) {
    stats = { ...emptyResourceCounts(), events: [] };
    glTrack.contexts.set(gl, stats);
  }
  return stats;
}

function recordEvent(stats, op, kind, label) {
  stats.events.push({ op, kind, live: stats.live[kind], label: label ?? null, at: now() });
  if (stats.events.length > RESOURCE_EVENT_LIMIT) stats.events.splice(0, stats.events.length - RESOURCE_EVENT_LIMIT);
}

function installResourceTracker() {
  if (glTrack.installed) return { ok: true, already: true };
  const proto = window.WebGL2RenderingContext?.prototype;
  if (!proto) return { ok: false, reason: "WebGL2RenderingContext.prototype 不存在（无法安装资源计数）" };
  const methods = [];
  for (const spec of RESOURCE_SPECS) {
    const create = proto[spec.create];
    const del = proto[spec.del];
    if (typeof create !== "function" || typeof del !== "function") continue;
    glTrack.originals.set(spec.create, create);
    glTrack.originals.set(spec.del, del);
    proto[spec.create] = function trackedCreate(...args) {
      const obj = create.apply(this, args);
      if (obj != null) {
        const stats = statsFor(this);
        stats.created[spec.kind]++;
        stats.live[spec.kind]++;
        recordEvent(stats, "create", spec.kind, null);
      }
      return obj;
    };
    proto[spec.del] = function trackedDelete(obj) {
      const stats = statsFor(this);
      if (obj != null) {
        stats.deleted[spec.kind]++;
        stats.live[spec.kind]--;
        recordEvent(stats, "delete", spec.kind, null);
      }
      return del.call(this, obj);
    };
    methods.push(spec.create, spec.del);
  }
  glTrack.installed = true;
  return { ok: true, methods };
}

function restoreResourceTracker() {
  if (!glTrack.installed) return { ok: true, wasInstalled: false };
  const proto = window.WebGL2RenderingContext?.prototype;
  if (proto) {
    for (const [name, original] of glTrack.originals) proto[name] = original;
  }
  glTrack.originals.clear();
  glTrack.installed = false;
  return { ok: true, wasInstalled: true };
}

function snapshotGl(gl) {
  const stats = statsFor(gl);
  const events = stats.events.slice(-120);
  return {
    ok: true,
    created: { ...stats.created },
    deleted: { ...stats.deleted },
    live: { ...stats.live },
    eventCount: stats.events.length,
    eventsTail: events,
  };
}

function diffGl(before, after) {
  const out = {};
  for (const kind of RESOURCE_KINDS) {
    out[kind] = {
      createdDuring: (after.created[kind] ?? 0) - (before.created[kind] ?? 0),
      deletedDuring: (after.deleted[kind] ?? 0) - (before.deleted[kind] ?? 0),
      liveBefore: before.live[kind] ?? 0,
      liveAfter: after.live[kind] ?? 0,
      liveDelta: (after.live[kind] ?? 0) - (before.live[kind] ?? 0),
    };
  }
  return out;
}

function shaderTypeName(gl, shader) {
  try {
    const type = gl.getShaderParameter(shader, gl.SHADER_TYPE);
    if (type === gl.VERTEX_SHADER) return "VERTEX";
    if (type === gl.FRAGMENT_SHADER) return "FRAGMENT";
    return `UNKNOWN(${String(type)})`;
  } catch {
    return "UNKNOWN";
  }
}

/**
 * spec = { compileFailAt?: number, linkFailAt?: number, label?: string }
 * compileFailAt: replace the source of that shader-compile call with invalid GLSL.
 * linkFailAt: make the getProgramParameter(LINK_STATUS) query for that link call return false (real link path,
 *             shaders already compiled, program already created -> exercises Program + engine rollback).
 */
function installFault(spec) {
  restoreFault();
  const proto = window.WebGL2RenderingContext?.prototype;
  if (!proto) return { ok: false, reason: "WebGL2RenderingContext.prototype 不存在（无法安装故障注入）" };
  const compileFailAt = Number.isFinite(spec?.compileFailAt) ? Math.trunc(spec.compileFailAt) : null;
  const linkFailAt = Number.isFinite(spec?.linkFailAt) ? Math.trunc(spec.linkFailAt) : null;
  if (!compileFailAt && !linkFailAt) return { ok: false, reason: "需要 compileFailAt 或 linkFailAt" };

  const original = {
    compileShader: proto.compileShader,
    linkProgram: proto.linkProgram,
    getProgramParameter: proto.getProgramParameter,
  };
  const counters = new WeakMap();
  const counterFor = (gl) => {
    let c = counters.get(gl);
    if (!c) {
      c = { compile: 0, link: 0 };
      counters.set(gl, c);
    }
    return c;
  };
  const failingPrograms = new WeakSet();

  fault.active = true;
  fault.spec = { compileFailAt, linkFailAt, label: spec?.label ?? null };
  fault.trigger = null;

  proto.compileShader = function faultCompileShader(shader) {
    const c = counterFor(this);
    c.compile++;
    if (compileFailAt && c.compile === compileFailAt) {
      const shaderType = shaderTypeName(this, shader);
      fault.trigger = {
        kind: "compile",
        callIndex: c.compile,
        shaderType,
        label: fault.spec.label,
        injected: "invalid-glsl",
        stack: String(new Error("fault-trigger").stack ?? "").split("\n").slice(0, 6).join("\n"),
      };
      // compileShader takes no source: override the pending shader source first, then compile it for real.
      this.shaderSource(shader, EMPTY_GLSL);
      return original.compileShader.call(this, shader);
    }
    return original.compileShader.call(this, shader);
  };

  proto.linkProgram = function faultLinkProgram(program) {
    const c = counterFor(this);
    c.link++;
    if (linkFailAt && c.link === linkFailAt) {
      failingPrograms.add(program);
      fault.trigger = { kind: "link", callIndex: c.link, label: fault.spec.label, injected: "link-status-false" };
    }
    return original.linkProgram.call(this, program);
  };

  proto.getProgramParameter = function faultGetProgramParameter(program, pname) {
    if (pname === this.LINK_STATUS && failingPrograms.has(program)) return false;
    return original.getProgramParameter.call(this, program, pname);
  };

  fault.restore = () => {
    proto.compileShader = original.compileShader;
    proto.linkProgram = original.linkProgram;
    proto.getProgramParameter = original.getProgramParameter;
  };
  return { ok: true, spec: fault.spec };
}

function restoreFault() {
  if (fault.restore) fault.restore();
  if (fault.trigger) fault.lastTrigger = fault.trigger;
  fault.restore = null;
  fault.active = false;
  fault.trigger = null;
  fault.spec = null;
  return { ok: true, lastTrigger: fault.lastTrigger ? { ...fault.lastTrigger } : null };
}

function faultSnapshot() {
  return {
    active: fault.active,
    spec: fault.spec ? { ...fault.spec } : null,
    trigger: fault.trigger ? { ...fault.trigger } : null,
    lastTrigger: fault.lastTrigger ? { ...fault.lastTrigger } : null,
  };
}

function createHostResources(gl) {
  const tex = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, tex);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 2, 2, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(2 * 2 * 4));
  gl.bindTexture(gl.TEXTURE_2D, null);
  const buf = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, buf);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(16), gl.STATIC_DRAW);
  gl.bindBuffer(gl.ARRAY_BUFFER, null);
  const fbo = gl.createFramebuffer();
  gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
  gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
  const status = gl.checkFramebufferStatus(gl.FRAMEBUFFER);
  gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  const vao = gl.createVertexArray();
  return { tex, buf, fbo, vao, framebufferComplete: status === gl.FRAMEBUFFER_COMPLETE };
}

function hostCheck(gl, handles) {
  if (!handles) return { ok: false, reason: "no host handles" };
  // Headless Chrome/ANGLE reports isVertexArray()=false for a live VAO in this environment, so validate the VAO
  // by binding it and reading back VERTEX_ARRAY_BINDING (delete would make the binding revert to null).
  let vertexArrayAlive = false;
  try {
    gl.bindVertexArray(handles.vao);
    vertexArrayAlive = gl.getParameter(gl.VERTEX_ARRAY_BINDING) === handles.vao;
  } catch {
    vertexArrayAlive = false;
  } finally {
    try {
      gl.bindVertexArray(null);
    } catch {
      /* context lost */
    }
  }
  return {
    textureAlive: gl.isTexture(handles.tex),
    bufferAlive: gl.isBuffer(handles.buf),
    framebufferAlive: gl.isFramebuffer(handles.fbo),
    vertexArrayAlive,
    vertexArrayIsApi: (() => {
      try {
        return gl.isVertexArray(handles.vao);
      } catch {
        return null;
      }
    })(),
    framebufferComplete: handles.framebufferComplete,
  };
}

function hostIntact(checks) {
  return Boolean(checks && checks.textureAlive && checks.bufferAlive && checks.framebufferAlive && checks.vertexArrayAlive && checks.framebufferComplete);
}

function getCanvasGl(canvasKey) {
  const canvas = state.canvases.get(canvasKey);
  if (!canvas) return { ok: false, reason: `未知 canvasKey: ${String(canvasKey)}` };
  const gl = canvas.getContext("webgl2");
  if (!gl) return { ok: false, reason: "canvas 上没有可复用的 WebGL2 上下文" };
  return { ok: true, canvas, gl };
}

/** Create the tracked context + host-owned resources once per canvas. */
function faultSetup(opts) {
  const key = opts?.canvasKey ?? "fault";
  const width = opts?.width ?? 960;
  const height = opts?.height ?? 540;
  const tracker = installResourceTracker();
  if (!tracker.ok) return { ok: false, reason: tracker.reason };
  const canvas = getCanvas(key, width, height, opts?.freshCanvas === true);
  attachContextListeners(canvas);
  const gl = canvas.getContext("webgl2");
  if (!gl) return { ok: false, reason: "canvas.getContext('webgl2') 返回 null", canvasKey: key };
  let host = hostResources.get(key);
  if (!host) {
    const handles = createHostResources(gl);
    host = { canvas, gl, handles, baseline: snapshotGl(gl) };
    hostResources.set(key, host);
  }
  return {
    ok: true,
    canvasKey: key,
    baseline: host.baseline,
    host: hostCheck(gl, host.handles),
    hostIntact: hostIntact(hostCheck(gl, host.handles)),
    contextLost: gl.isContextLost(),
    tracker,
  };
}

/**
 * Fault-injected create on the same real context. Returns before/after resource snapshots, the injected failure
 * trigger and host-resource survival checks.
 */
function faultCreate(opts) {
  const key = opts?.canvasKey ?? "fault";
  const id = opts?.id;
  const entry = state.entryById[id];
  if (!entry) return { ok: false, reason: `未知 entry id: ${String(id)}` };
  const setup = faultSetup({ canvasKey: key, width: opts?.width, height: opts?.height, freshCanvas: opts?.freshCanvas });
  if (!setup.ok) return { ok: false, reason: setup.reason ?? "faultSetup failed", setup };
  const host = hostResources.get(key);
  const gl = host.gl;
  const install = installFault(opts?.fault ?? {});
  if (!install.ok) return { ok: false, reason: install.reason };
  const baseline = snapshotGl(gl);
  const t0 = now();
  let createRes = null;
  try {
    const inst = entry.create({ canvas: host.canvas, seed: opts?.seed, palette: opts?.palette });
    createRes = { ok: true, threw: false, createMs: now() - t0, status: safeStatus(inst) };
    // The failure was not triggered: release immediately so counts can still be compared to baseline.
    if (inst && typeof inst.dispose === "function") inst.dispose();
  } catch (e) {
    createRes = { ok: false, threw: true, createMs: now() - t0, error: errInfo(e) };
  }
  const faultInfo = faultSnapshot();
  restoreFault();
  const after = snapshotGl(gl);
  const hostChecks = hostCheck(gl, host.handles);
  return {
    ok: true,
    canvasKey: key,
    entryId: id,
    fault: faultInfo,
    create: createRes,
    baseline,
    after,
    delta: diffGl(baseline, after),
    host: hostChecks,
    hostIntact: hostIntact(hostChecks),
    contextLost: gl.isContextLost(),
    contextEventCount: state.contextEvents.length,
  };
}

function pixelSummary(px) {
  if (!px || !px.length) return { ok: false };
  let alphaGt0 = 0;
  let maxR = 0;
  let maxG = 0;
  let maxB = 0;
  for (let i = 0; i < px.length; i += 4) {
    if (px[i + 3] > 0) alphaGt0++;
    if (px[i] > maxR) maxR = px[i];
    if (px[i + 1] > maxG) maxG = px[i + 1];
    if (px[i + 2] > maxB) maxB = px[i + 2];
  }
  const pixels = px.length >> 2;
  return { ok: true, length: px.length, pixels, alphaGt0, alphaGt0Ratio: alphaGt0 / Math.max(1, pixels), maxRGB: [maxR, maxG, maxB], fullyTransparent: alphaGt0 === 0 };
}

/** Recovery on the same canvas after the injected failures: create -> render -> dispose twice -> counts back. */
function faultRecover(opts) {
  const key = opts?.canvasKey ?? "fault";
  const id = opts?.id;
  const entry = state.entryById[id];
  if (!entry) return { ok: false, reason: `未知 entry id: ${String(id)}` };
  const setup = faultSetup({ canvasKey: key, width: opts?.width, height: opts?.height });
  if (!setup.ok) return { ok: false, reason: setup.reason ?? "faultSetup failed" };
  restoreFault();
  const host = hostResources.get(key);
  const gl = host.gl;
  const baseline = snapshotGl(gl);
  const t = Number.isFinite(opts?.t) ? opts.t : 0.8;
  let inst = null;
  let createRes = null;
  let renderRes = null;
  let frame = null;
  let hash = null;
  let status = null;
  try {
    inst = entry.create({ canvas: host.canvas, seed: opts?.seed, palette: opts?.palette });
    createRes = { ok: true, threw: false, status: safeStatus(inst) };
    status = createRes.status?.status ?? null;
  } catch (e) {
    createRes = { ok: false, threw: true, error: errInfo(e) };
  }
  if (inst) {
    try {
      const ret = inst.render(t);
      hash = inst.hashFrame();
      frame = pixelSummary(inst.readPixels());
      renderRes = { ok: true, ret, hash, frame };
    } catch (e) {
      renderRes = { ok: false, error: errInfo(e) };
    }
  }
  const dispose = { first: null, second: null, renderAfter: null };
  if (inst) {
    try {
      inst.dispose();
      dispose.first = { ok: true };
    } catch (e) {
      dispose.first = { ok: false, error: errInfo(e) };
    }
    try {
      inst.dispose();
      dispose.second = { ok: true };
    } catch (e) {
      dispose.second = { ok: false, error: errInfo(e) };
    }
    try {
      dispose.renderAfter = { ret: inst.render(t), threw: false };
    } catch (e) {
      dispose.renderAfter = { threw: true, error: errInfo(e) };
    }
  }
  const after = snapshotGl(gl);
  const hostChecks = hostCheck(gl, host.handles);
  return {
    ok: true,
    canvasKey: key,
    entryId: id,
    t,
    baseline,
    after,
    delta: diffGl(baseline, after),
    create: createRes,
    status,
    render: renderRes,
    dispose,
    host: hostChecks,
    hostIntact: hostIntact(hostChecks),
    contextLost: gl.isContextLost(),
  };
}

function faultRelease(opts) {
  const key = opts?.canvasKey ?? "fault";
  const host = hostResources.get(key);
  let released = null;
  if (host) {
    try {
      releaseCanvas({ key });
      released = { ok: true };
    } catch (e) {
      released = { ok: false, error: errInfo(e) };
    }
    hostResources.delete(key);
  }
  return { ok: true, released };
}

// ---------------------------------------------------------------------------------------------
// Native Program lifecycle probes (successful render -> dispose -> actual delete + binding state)
// ---------------------------------------------------------------------------------------------

function programProbeCanvas(canvasKey, width, height, freshCanvas) {
  const canvas = getCanvas(canvasKey, width, height, freshCanvas === true);
  attachContextListeners(canvas);
  const gl = canvas.getContext("webgl2");
  return { canvas, gl };
}

/** Create + render an instance, then capture the copy Program handle while it is the native CURRENT_PROGRAM. */
function programProbeSetup(opts) {
  const key = opts?.canvasKey ?? "program";
  const entry = state.entryById[opts?.id];
  if (!entry) return { ok: false, reason: `未知 entry id: ${String(opts?.id)}` };
  installResourceTracker();
  const previous = programProbes.get(key);
  if (previous) {
    try {
      previous.inst?.dispose?.();
    } catch {
      /* previous probe cleanup is best effort */
    }
    programProbes.delete(key);
  }
  const { canvas, gl } = programProbeCanvas(key, opts?.width ?? 960, opts?.height ?? 540, opts?.freshCanvas !== false);
  if (!gl) return { ok: false, reason: "canvas.getContext('webgl2') 返回 null" };
  const trackerBaseline = snapshotGl(gl);
  const t = Number.isFinite(opts?.t) ? opts.t : 0.8;
  let inst = null;
  try {
    inst = entry.create({ canvas, seed: opts?.seed, palette: opts?.palette });
  } catch (e) {
    return { ok: false, stage: "create", error: errInfo(e) };
  }
  let rendered = false;
  let frame = null;
  let hash = null;
  try {
    rendered = inst.render(t);
    hash = inst.hashFrame();
    frame = pixelSummary(inst.readPixels());
  } catch (e) {
    try {
      inst.dispose();
    } catch {
      /* ignore */
    }
    return { ok: false, stage: "render", error: errInfo(e) };
  }
  // Capture native state AFTER the last render: the engine's composite pass binds its copy Program last.
  let currentProgram = null;
  try {
    currentProgram = gl.getParameter(gl.CURRENT_PROGRAM);
  } catch {
    currentProgram = null;
  }
  const copyProgram = inst?.post?.copy?.program?.program ?? null;
  const stateBefore = {
    copyProgramPresent: Boolean(copyProgram),
    currentIsCopyProgram: Boolean(copyProgram) && currentProgram === copyProgram,
    copyProgramIsProgram: copyProgram ? gl.isProgram(copyProgram) : null,
    copyProgramDeleteStatus: copyProgram ? gl.getProgramParameter(copyProgram, gl.DELETE_STATUS) : null,
    currentProgramIsNull: currentProgram === null,
  };
  programProbes.set(key, { inst, gl, canvas, copyProgram, trackerBaseline });
  return {
    ok: true,
    canvasKey: key,
    entryId: entry.id,
    t,
    rendered,
    hash,
    frame,
    stateBefore,
    status: safeStatus(inst),
    contextLost: gl.isContextLost(),
  };
}

/** Dispose once (no manual unbind!) and inspect native state; then dispose again for idempotency. */
function programProbeDispose(opts) {
  const key = opts?.canvasKey ?? "program";
  const probe = programProbes.get(key);
  if (!probe) return { ok: false, reason: `没有待释放的 program probe: ${String(key)}` };
  const { inst, gl, copyProgram, trackerBaseline } = probe;
  let currentBefore = null;
  try {
    currentBefore = gl.getParameter(gl.CURRENT_PROGRAM);
  } catch {
    currentBefore = null;
  }
  const before = {
    currentIsCopyProgram: Boolean(copyProgram) && currentBefore === copyProgram,
    copyProgramIsProgram: copyProgram ? gl.isProgram(copyProgram) : null,
    copyProgramDeleteStatus: copyProgram ? gl.getProgramParameter(copyProgram, gl.DELETE_STATUS) : null,
  };
  let firstError = null;
  try {
    inst.dispose();
  } catch (e) {
    firstError = errInfo(e);
  }
  const afterFirst = {
    currentProgramIsNull: (() => {
      try {
        return gl.getParameter(gl.CURRENT_PROGRAM) === null;
      } catch {
        return null;
      }
    })(),
    currentProgramIsCopyProgram: (() => {
      try {
        return gl.getParameter(gl.CURRENT_PROGRAM) === copyProgram;
      } catch {
        return null;
      }
    })(),
    // After a real delete, isProgram() must be false; DELETE_STATUS is no longer queried (object is gone).
    copyProgramIsProgram: copyProgram ? gl.isProgram(copyProgram) : null,
  };
  let secondError = null;
  try {
    inst.dispose();
  } catch (e) {
    secondError = errInfo(e);
  }
  const afterSecond = {
    currentProgramIsNull: (() => {
      try {
        return gl.getParameter(gl.CURRENT_PROGRAM) === null;
      } catch {
        return null;
      }
    })(),
    copyProgramIsProgram: copyProgram ? gl.isProgram(copyProgram) : null,
  };
  const trackerAfter = snapshotGl(gl);
  const trackInstalled = installResourceTracker();
  programProbes.delete(key);
  return {
    ok: true,
    canvasKey: key,
    before,
    firstError,
    afterFirst,
    secondError,
    afterSecond,
    contextLost: gl.isContextLost(),
    programResource: {
      createdDuring: (trackerAfter.created.program ?? 0) - (trackerBaseline.created.program ?? 0),
      deletedDuring: (trackerAfter.deleted.program ?? 0) - (trackerBaseline.deleted.program ?? 0),
      liveDelta: (trackerAfter.live.program ?? 0) - (trackerBaseline.live.program ?? 0),
      liveAfter: trackerAfter.live.program ?? 0,
    },
    trackerInstalled: trackInstalled.ok === true,
  };
}

function createHostProgram(gl) {
  const vsSource = `#version 300 es
precision highp float;
layout(location = 0) in vec2 aPos;
void main() { gl_Position = vec4(aPos, 0.0, 1.0); }
`;
  const fsSource = `#version 300 es
precision highp float;
out vec4 outColor;
void main() { outColor = vec4(0.25, 0.5, 0.75, 1.0); }
`;
  const vs = gl.createShader(gl.VERTEX_SHADER);
  const fs = gl.createShader(gl.FRAGMENT_SHADER);
  const program = gl.createProgram();
  try {
    gl.shaderSource(vs, vsSource);
    gl.compileShader(vs);
    gl.shaderSource(fs, fsSource);
    gl.compileShader(fs);
    gl.attachShader(program, vs);
    gl.attachShader(program, fs);
    gl.linkProgram(program);
    const linked = gl.getProgramParameter(program, gl.LINK_STATUS);
    gl.deleteShader(vs);
    gl.deleteShader(fs);
    if (!linked) {
      gl.deleteProgram(program);
      return { ok: false, error: "host program link failed" };
    }
    return { ok: true, program };
  } catch (e) {
    try {
      gl.deleteShader(vs);
      gl.deleteShader(fs);
      gl.deleteProgram(program);
    } catch {
      /* ignore */
    }
    return { ok: false, error: errInfo(e) };
  }
}

/** Bind a host-owned program AFTER the effect render, then dispose the effect and check the host program survives. */
function programProbeHostDispose(opts) {
  const key = opts?.canvasKey ?? "program";
  const probe = programProbes.get(key);
  if (!probe) return { ok: false, reason: `没有待释放的 program probe: ${String(key)}` };
  const { inst, gl, copyProgram } = probe;
  const host = createHostProgram(gl);
  if (!host.ok) return { ok: false, reason: "host program create/link failed", host };
  let boundBefore = false;
  try {
    gl.useProgram(host.program);
    boundBefore = gl.getParameter(gl.CURRENT_PROGRAM) === host.program;
  } catch {
    boundBefore = false;
  }
  const before = {
    boundBefore,
    copyProgramIsProgram: copyProgram ? gl.isProgram(copyProgram) : null,
  };
  let disposeError = null;
  try {
    inst.dispose();
  } catch (e) {
    disposeError = errInfo(e);
  }
  let currentAfter = null;
  try {
    currentAfter = gl.getParameter(gl.CURRENT_PROGRAM);
  } catch {
    currentAfter = null;
  }
  const hostIsProgram = gl.isProgram(host.program);
  const hostDeleteStatus = hostIsProgram ? gl.getProgramParameter(host.program, gl.DELETE_STATUS) : null;
  const hostLinkStatus = hostIsProgram ? gl.getProgramParameter(host.program, gl.LINK_STATUS) : null;
  const copyProgramReleased = copyProgram ? gl.isProgram(copyProgram) === false : null;
  const currentProgramIsHost = currentAfter === host.program;
  const currentProgramIsNull = currentAfter === null;
  const currentProgramIsCopyProgram = copyProgram ? currentAfter === copyProgram : null;
  // Test-side cleanup happens AFTER all assertions (deleting host program also unbinds it).
  try {
    gl.useProgram(null);
    gl.deleteProgram(host.program);
  } catch {
    /* ignore */
  }
  programProbes.delete(key);
  return {
    ok: true,
    canvasKey: key,
    before,
    disposeError,
    currentProgramIsHost,
    currentProgramIsNull,
    currentProgramIsCopyProgram,
    hostIsProgram,
    hostDeleteStatus,
    hostLinkStatus,
    copyProgramReleased,
    contextLost: gl.isContextLost(),
  };
}

async function waitGpuStats(opts) {
  const { expected = 0, timeoutMs = 6000, settleMs = 900 } = opts ?? {};
  if (!state.inst) return { ok: false, reason: "没有实例", stats: null };
  const inst = state.inst;
  const t0 = now();
  let last = null;
  let lastTotal = null;
  let lastChangeAt = now();
  while (now() - t0 < timeoutMs) {
    let stats = null;
    try {
      stats = typeof inst.getGpuStats === "function" ? inst.getGpuStats() : null;
    } catch (e) {
      return { ok: false, reason: `getGpuStats() 抛出异常: ${e?.message ?? e}`, stats: null, error: errInfo(e), waitedMs: now() - t0 };
    }
    if (stats) {
      last = stats;
      const total = Number.isFinite(stats.totalSamples) ? stats.totalSamples : 0;
      if (total !== lastTotal) {
        lastTotal = total;
        lastChangeAt = now();
      }
      if (expected > 0 && total >= expected) return { ok: true, stats, waitedMs: now() - t0, hitExpected: true };
      if (expected === 0 && stats.available && (stats.samples ?? 0) > 0) return { ok: true, stats, waitedMs: now() - t0 };
      if (now() - lastChangeAt > settleMs) {
        return { ok: !!stats.available, stats, waitedMs: now() - t0, settled: true, note: "settled" };
      }
    }
    await sleep(50);
  }
  return { ok: !!last?.available, stats: last, waitedMs: now() - t0, reason: "gpu-stats-timeout" };
}

// ---------------------------------------------------------------------------------------------
// Performance loops
// ---------------------------------------------------------------------------------------------
const nextRaf = () => new Promise((resolve) => requestAnimationFrame(resolve));

/**
 * Timer-query results become pollable only when the engine polls (after a render), and ANGLE only
 * signals QUERY_RESULT_AVAILABLE around a frame boundary. The harness-driven tight loop therefore
 * finishes with a few rAF-paced frames so getGpuStats() can report the samples for the sampling window.
 */
async function flushTimerQueries(inst, frames, t) {
  let rendered = 0;
  for (let i = 0; i < frames; i++) {
    await nextRaf();
    try {
      inst.render(t);
      rendered++;
    } catch {
      break;
    }
  }
  return rendered;
}

async function perfTight(opts) {
  const { warmup = 90, frames = 300, duration, gpuWaitMs = 8000 } = opts ?? {};
  if (!state.inst) return { ok: false, reason: "没有实例" };
  const inst = state.inst;
  const d = Number.isFinite(duration) ? duration : state.entry?.duration;
  if (!(d > 0)) return { ok: false, reason: `非法 duration: ${String(d)}` };
  const warmupCpu = new Array(warmup);
  for (let i = 0; i < warmup; i++) {
    const t = d * ((i + 0.5) / Math.max(1, warmup));
    const t0 = now();
    inst.render(t);
    warmupCpu[i] = now() - t0;
  }
  let gpuBefore = null;
  try {
    gpuBefore = typeof inst.getGpuStats === "function" ? inst.getGpuStats() : null;
  } catch {
    /* ignore */
  }
  const cpu = new Array(frames);
  const tStart = now();
  for (let i = 0; i < frames; i++) {
    const t = d * ((i + 0.5) / frames);
    const t0 = now();
    inst.render(t);
    cpu[i] = now() - t0;
  }
  const loopMs = now() - tStart;
  const flushFrames = 8;
  const flushed = await flushTimerQueries(inst, flushFrames, d * 0.5);
  const gpuTotalBefore = Number.isFinite(gpuBefore?.totalSamples) ? gpuBefore.totalSamples : 0;
  const expected = gpuTotalBefore + frames + warmup + flushed;
  const gpu = await waitGpuStats({ expected, timeoutMs: gpuWaitMs });
  return {
    ok: true,
    warmup,
    frames,
    duration: d,
    loopMs,
    cpu,
    warmupCpu,
    flushFrames: flushed,
    gpuBefore,
    gpu: gpu.stats ?? null,
    gpuWait: { ok: gpu.ok, waitedMs: gpu.waitedMs, reason: gpu.reason ?? null, note: gpu.note ?? null },
    status: safeStatus(inst).status ?? null,
  };
}

async function perfRaf(opts) {
  const { frames = 180, duration, timeoutMs = 120000, gpuWaitMs = 8000 } = opts ?? {};
  if (!state.inst) return { ok: false, reason: "没有实例" };
  const inst = state.inst;
  const d = Number.isFinite(duration) ? duration : state.entry?.duration;
  if (!(d > 0)) return { ok: false, reason: `非法 duration: ${String(d)}` };
  const cpu = [];
  const intervals = [];
  const times = [];
  let note = null;
  let gpuBefore = null;
  try {
    gpuBefore = typeof inst.getGpuStats === "function" ? inst.getGpuStats() : null;
  } catch {
    /* ignore */
  }
  await new Promise((resolve) => {
    let i = 0;
    let last = null;
    let finished = false;
    const finish = (why) => {
      if (finished) return;
      finished = true;
      note = why;
      clearTimeout(watchdog);
      resolve(undefined);
    };
    const watchdog = setTimeout(() => finish("raf-watchdog-timeout"), timeoutMs);
    const step = (ts) => {
      if (finished) return;
      if (last !== null) intervals.push(ts - last);
      last = ts;
      if (i >= frames) {
        finish("completed");
        return;
      }
      const t = d * ((i + 0.5) / frames);
      const t0 = now();
      inst.render(t);
      cpu.push(now() - t0);
      times.push(t);
      i++;
      if (i >= frames) finish("completed");
      else requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  });
  const flushed = await flushTimerQueries(inst, 8, d * 0.5);
  const gpuTotalBefore = Number.isFinite(gpuBefore?.totalSamples) ? gpuBefore.totalSamples : 0;
  const gpu = await waitGpuStats({ expected: gpuTotalBefore + times.length + flushed, timeoutMs: gpuWaitMs, settleMs: 600 });
  return {
    ok: true,
    frames,
    rendered: times.length,
    duration: d,
    note,
    cpu,
    intervals,
    flushFrames: flushed,
    gpu: gpu.stats ?? null,
    gpuWait: { ok: gpu.ok, waitedMs: gpu.waitedMs, reason: gpu.reason ?? null, note: gpu.note ?? null },
    status: safeStatus(inst).status ?? null,
  };
}

// ---------------------------------------------------------------------------------------------
// Public surface
// ---------------------------------------------------------------------------------------------
window.__VERIFY__ = {
  get readyState() {
    return state.readyState;
  },
  get catalogError() {
    return state.catalogError;
  },
  get pageErrors() {
    return PAGE_ERRORS.slice();
  },
  init,
  meta,
  probe,
  create,
  dispose,
  disposeAgain,
  renderDisposed,
  render,
  hash,
  status,
  gpuStats,
  canvasInfo,
  resize,
  showOnly,
  releaseCanvas,
  releaseAll,
  readPixelsInfo,
  readPixelsBase64,
  frameStats,
  snapshot,
  compareSnapshot,
  captureSeries,
  loseContext,
  restoreContext,
  loseRestore,
  patch,
  restorePatches,
  patchState,
  installResourceTracker,
  restoreResourceTracker,
  faultSetup,
  faultCreate,
  faultRecover,
  faultRelease,
  faultSnapshot,
  restoreFault,
  programProbeSetup,
  programProbeDispose,
  programProbeHostDispose,
  waitGpuStats,
  perfTight,
  perfRaf,
};

globalThis.__VERIFY_READY__ = init();