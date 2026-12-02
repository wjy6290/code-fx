// style/webgl2/preview/preview.js
//
// Independent single-canvas desktop preview for the WebGL2 style line.
// Talks to the frozen host contract in ../API.md only (catalog.js §2, instance §3,
// debug extensions §4, capability degradation §5).
//
// Responsibilities:
//   - exactly ONE <canvas> for every effect; switching disposes the old instance and
//     creates the new one on the same canvas (§3 "dispose 之后同一 canvas 立刻再 create 必须可用").
//   - live playback / pause / replay / seek, seed & palette inputs, keyboard shortcuts.
//   - status + performance HUD: CPU submit time (performance.now around render), rAF
//     interval median/p95, GPU timer stats polled from getGpuStats() every ~0.5 s,
//     explicit "GPU 时间不可测 + reason" when unavailable.
//   - FxError / page error surfacing (code + message + detail) instead of a white page.
//   - URL flags for screenshots / degradation tests:
//       ?effect=<id>&t=<sec>&seed=<n>&palette=<name>&frozen=1
//       ?nogl=1  ?ldr=1  ?notimer=1
//   - window.__FX_PREVIEW__ scripting surface (§7), including a `ready` promise that
//     settles after the first frame (or the first error) has been rendered and painted
//     into the DOM. Frozen mode renders exactly one frame at `t` and never starts rAF.

import { StatWindow, fmtNum } from "./stats.js";

const HUD_INTERVAL_MS = 250;
const GPU_INTERVAL_MS = 500;
const SAMPLE_WINDOW = 240;

// ---------------------------------------------------------------------------
// URL flags & capability simulation (must be installed before any GL context)
// ---------------------------------------------------------------------------
const params = new URLSearchParams(location.search);
const flags = {
  frozen: params.get("frozen") === "1",
  nogl: params.get("nogl") === "1",
  ldr: params.get("ldr") === "1",
  notimer: params.get("notimer") === "1",
};

installCapabilityPatches(flags);

// ---------------------------------------------------------------------------
// DOM
// ---------------------------------------------------------------------------
const $ = (id) => document.getElementById(id);
const canvas = $("fx");
const els = {
  status: $("status"),
  flags: $("flags"),
  effectTabs: $("effectTabs"),
  seed: $("seed"),
  seedRand: $("seedRand"),
  palette: $("palette"),
  canvasBadge: $("canvasBadge"),
  lostBanner: $("lostBanner"),
  canvasError: $("canvasError"),
  canvasErrorCode: $("canvasErrorCode"),
  canvasErrorMessage: $("canvasErrorMessage"),
  play: $("play"),
  replay: $("replay"),
  loop: $("loop"),
  scrub: $("scrub"),
  time: $("time"),
  stEffect: $("st-effect"),
  stSeed: $("st-seed"),
  stTime: $("st-time"),
  stCaps: $("st-caps"),
  stRenderer: $("st-renderer"),
  stGlVersion: $("st-glversion"),
  stCanvas: $("st-canvas"),
  stContext: $("st-context"),
  stFrames: $("st-frames"),
  perfCpu: $("perf-cpu"),
  perfRaf: $("perf-raf"),
  perfGpu: $("perf-gpu"),
  perfGpuSamples: $("perf-gpu-samples"),
  perfNote: $("perf-note"),
  perfGpuReason: $("perf-gpu-reason"),
  loseCtx: $("loseCtx"),
  restoreCtx: $("restoreCtx"),
  ctxNote: $("ctx-note"),
  fxError: $("fx-error"),
  errCount: $("errCount"),
  fxErrorCode: $("fx-error-code"),
  fxErrorSource: $("fx-error-source"),
  fxErrorMessage: $("fx-error-message"),
  fxErrorDetail: $("fx-error-detail"),
  eventLog: $("eventLog"),
};

// ---------------------------------------------------------------------------
// State
// ---------------------------------------------------------------------------
const S = {
  phase: "loading", // loading | ready | frozen | playing | paused | error
  loaded: false,
  bootAt: performance.now(),

  entries: [],
  PALETTES: null,
  entry: null,

  instance: null,
  error: null,
  errorCount: 0,
  readySnapshot: null,

  seed: 1,
  palette: "",
  t: 0,
  playing: false,
  loop: true,
  frozen: flags.frozen,

  cpu: new StatWindow(SAMPLE_WINDOW),
  raf: new StatWindow(SAMPLE_WINDOW),
  lastCpuMs: null,
  frames: 0,
  lastRenderOk: null,

  gpu: null,

  rafId: 0,
  rafLast: 0,

  ctxLost: false,
  ctxRecovered: false,
  // Cached while the context is alive: after a loss, getExtension() returns null, so the
  // page keeps its own reference as a fallback for the restore button (engine API first).
  loseExtension: null,

  frameHash: null,
  alphaCoverage: null,

  events: [],
  sim: describeSimulation(),
};

// ---------------------------------------------------------------------------
// Scripting surface (§7)
// ---------------------------------------------------------------------------
const api = {
  ready: null,
  entries: [],
  readyResult: null,
  flags: { ...flags },
  canvas,
  status,
  perf,
  setEffect,
  seek,
  play,
  pause,
  replay,
  // Extra helpers (not required by the contract) used by local CDP checks.
  renderOnce: (t) => {
    const ok = renderOnce(Number.isFinite(Number(t)) ? Number(t) : S.t);
    updateScrubUi();
    updateHud();
    return !!ok;
  },
  snapshot: () => ({ status: status(), perf: perf() }),
};
Object.defineProperty(api, "instance", { get: () => S.instance, enumerable: true });
Object.defineProperty(api, "error", { get: () => S.error, enumerable: true });
window.__FX_PREVIEW__ = api;

// ---------------------------------------------------------------------------
// Boot
// ---------------------------------------------------------------------------
wireEvents();
syncLoopButton();
updateHud();
window.setInterval(updateHud, HUD_INTERVAL_MS);
window.setInterval(refreshGpuStats, GPU_INTERVAL_MS);

api.ready = bootstrap()
  .then((snapshot) => snapshot)
  .catch((err) => {
    try {
      showError(err, "bootstrap-uncaught");
    } catch {
      /* never let the error panel break the page */
    }
    return finishReady(false);
  });

async function bootstrap() {
  setPhase("loading");
  logEvent("boot", `${location.pathname}${location.search}`);
  if (S.sim) logEvent("simulate", S.sim);

  let mod;
  try {
    // Dynamic import so a missing/not-yet-written catalog.js is reported on screen
    // instead of producing a white page.
    mod = await import("../catalog.js");
  } catch (err) {
    showError(
      {
        name: "Error",
        code: "catalog-load-failed",
        message: "无法加载 style/webgl2/catalog.js（依赖模块未就绪，或静态服务器未以仓库根目录启动）",
        detail: errorDetailOf(err),
      },
      "bootstrap"
    );
    return finishReady(false);
  }

  S.PALETTES = mod.PALETTES && typeof mod.PALETTES === "object" ? mod.PALETTES : {};
  const rawEntries = Array.isArray(mod.entries) ? mod.entries : [];
  S.entries = rawEntries.filter((entry) => entry && typeof entry.id === "string" && typeof entry.create === "function");
  api.entries = S.entries;
  if (!S.entries.length) {
    showError(
      {
        name: "Error",
        code: "catalog-empty",
        message: "catalog.js 的 entries 为空或不含可用条目（需要 { id, create }）",
        detail: { received: rawEntries.length, exports: Object.keys(mod) },
      },
      "bootstrap"
    );
    return finishReady(false);
  }

  buildEffectTabs();

  // effect ---------------------------------------------------------------
  const wantedEffect = params.get("effect") || "";
  let entry = S.entries.find((item) => item.id === wantedEffect) || null;
  if (!entry) {
    entry = S.entries[0];
    if (wantedEffect) logEvent("warn", `未知 effect「${wantedEffect}」，回退到 ${entry.id}`);
  }
  S.entry = entry;

  // seed -----------------------------------------------------------------
  const seedParam = readNumberParam("seed");
  const defaultSeed = Number(entry.defaultSeed);
  S.seed = seedParam !== null ? seedParam : Number.isFinite(defaultSeed) ? defaultSeed : 1;

  // palette --------------------------------------------------------------
  const paletteParam = params.get("palette") || "";
  if (paletteParam) {
    if (paletteNames(entry.id).includes(paletteParam)) S.palette = paletteParam;
    else logEvent("warn", `effect「${entry.id}」没有名为「${paletteParam}」的 palette，使用默认值`);
  }

  // time -----------------------------------------------------------------
  const tParam = readNumberParam("t");
  S.t = clampT(tParam !== null ? tParam : 0, entry.duration);

  syncControls();

  const ok = createInstance("bootstrap");
  if (!ok) return finishReady(false);

  if (S.frozen) {
    captureFrameInfo();
    setPhase("frozen");
    logEvent("frozen", `t=${S.t.toFixed(3)}s · hash=${S.frameHash || "n/a"} · alpha≈${fmtAlpha()}`);
  } else {
    play();
  }
  updateScrubUi();
  updateHud();
  return finishReady(true);
}

function finishReady(ok) {
  S.loaded = true;
  document.body.dataset.ready = "1";
  document.documentElement.dataset.fxState = S.phase;
  const snapshot = {
    ok,
    phase: S.phase,
    effect: S.entry ? S.entry.id : null,
    t: S.t,
    frozen: flags.frozen,
    hash: S.frameHash,
    alphaCoverage: S.alphaCoverage,
    error: S.error,
    flags: { ...flags },
  };
  S.readySnapshot = snapshot;
  api.readyResult = snapshot;
  updateHud();
  try {
    window.dispatchEvent(new CustomEvent("fx-preview-ready", { detail: snapshot }));
  } catch {
    /* CustomEvent unavailable: ignore */
  }
  return snapshot;
}

// ---------------------------------------------------------------------------
// Instance lifecycle (§3)
// ---------------------------------------------------------------------------
function createInstance(reason) {
  const entry = S.entry;
  if (!entry) return false;

  // 1) dispose the previous instance BEFORE creating the next one on the same canvas.
  if (S.instance) {
    try {
      S.instance.dispose();
    } catch (err) {
      logEvent("warn", `dispose() threw: ${errMessage(err)}`);
    }
    S.instance = null;
  }

  S.frameHash = null;
  S.alphaCoverage = null;
  S.cpu.clear();
  S.raf.clear();
  S.lastCpuMs = null;
  S.frames = 0;
  S.lastRenderOk = null;
  S.gpu = null;
  S.ctxLost = false;
  S.ctxRecovered = false;
  els.lostBanner.hidden = true;

  logEvent("create", `${entry.id} · seed=${S.seed} · palette=${paletteLabel()}`);

  let inst = null;
  const createStart = performance.now();
  try {
    inst = entry.create({ canvas, seed: S.seed, palette: S.palette || undefined });
  } catch (err) {
    showError(err, "create");
    return false;
  }
  const createMs = performance.now() - createStart;

  if (!inst || typeof inst.render !== "function") {
    showError(
      {
        name: "Error",
        code: "invalid-instance",
        message: "create() 未返回可用实例（缺少 render()）",
        detail: { entry: entry.id, received: typeof inst },
      },
      "create"
    );
    return false;
  }

  S.instance = inst;
  cacheLoseExtension();
  clearError();
  // Render immediately so switching / frozen mode always shows this instance's frame.
  renderOnce(S.t);
  refreshGpuStats();
  logEvent(
    "ready",
    `${entry.id} · create ${createMs.toFixed(1)} ms · webgl2=${mark(instStatusValue("webgl2"))} hdr=${mark(instStatusValue("hdr"))} timer=${mark(instStatusValue("timerQuery"))}`
  );
  updateHud();
  return true;
}

/** Recreate the instance on the same canvas (seed / palette changes, manual recovery). */
function rebuild(reason) {
  if (!S.entry) return false;
  const wasPlaying = S.playing;
  stopPlayback();
  const ok = createInstance(reason || "rebuild");
  if (!ok) {
    setPhase("error");
    updateHud();
    return false;
  }
  syncControls();
  if (wasPlaying) play();
  else if (S.frozen) setPhase("frozen");
  else setPhase("paused");
  updateHud();
  return true;
}

// ---------------------------------------------------------------------------
// Rendering / playback
// ---------------------------------------------------------------------------
function renderOnce(t) {
  if (!S.instance) return false;
  const start = performance.now();
  let ok = false;
  try {
    ok = S.instance.render(t);
  } catch (err) {
    showError(err, "render");
    return false;
  }
  const submitMs = performance.now() - start;
  S.cpu.push(submitMs);
  S.lastCpuMs = submitMs;
  S.frames += 1;
  S.lastRenderOk = !!ok;
  return !!ok;
}

function rafFrame(now) {
  if (!S.playing) {
    S.rafId = 0;
    return;
  }
  S.rafId = requestAnimationFrame(rafFrame);

  // rAF interval statistics (drop multi-second gaps from tab switches / debugger pauses).
  const deltaMs = S.rafLast > 0 ? now - S.rafLast : 0;
  S.rafLast = now;
  if (deltaMs > 0 && deltaMs < 500) S.raf.push(deltaMs);

  const duration = currentDuration();
  if (deltaMs > 0) S.t += deltaMs / 1000;
  if (duration > 0 && S.t >= duration) {
    if (S.loop) {
      S.t = S.t % duration;
    } else {
      S.t = duration;
      stopPlayback();
      setPhase(S.frozen ? "frozen" : "paused");
      syncPlayButton();
      updateScrubUi();
      updateHud();
      return;
    }
  }

  renderOnce(S.t);
  updateScrubUi();
}

function play() {
  if (!S.instance || S.playing || !S.entry) return false;
  const duration = currentDuration();
  if (duration > 0 && S.t >= duration) S.t = 0;
  S.playing = true;
  S.rafLast = 0;
  setPhase("playing");
  syncPlayButton();
  logEvent("play", `t=${S.t.toFixed(3)}s`);
  S.rafId = requestAnimationFrame(rafFrame);
  updateHud();
  return true;
}

function pause() {
  const wasPlaying = S.playing;
  stopPlayback();
  if (S.instance) setPhase(S.frozen ? "frozen" : "paused");
  if (wasPlaying) logEvent("pause", `t=${S.t.toFixed(3)}s`);
  syncPlayButton();
  updateHud();
  return !!S.instance;
}

function replay() {
  if (!S.entry) return false;
  if (!S.instance) {
    S.t = 0;
    updateScrubUi();
    return false;
  }
  stopPlayback();
  S.t = 0;
  renderOnce(0);
  play();
  updateScrubUi();
  updateHud();
  return true;
}

function seek(value) {
  if (!S.entry) return false;
  const next = clampT(Number(value), currentDuration());
  S.t = next;
  S.rafLast = 0;
  const ok = S.instance ? renderOnce(S.t) : false;
  if (!S.playing && S.instance) setPhase(S.frozen ? "frozen" : "paused");
  updateScrubUi();
  updateHud();
  return ok;
}

function stopPlayback() {
  S.playing = false;
  if (S.rafId) {
    cancelAnimationFrame(S.rafId);
    S.rafId = 0;
  }
  S.rafLast = 0;
  syncPlayButton();
}

function currentDuration() {
  const d = S.entry ? Number(S.entry.duration) : 0;
  return Number.isFinite(d) && d > 0 ? d : 0;
}

// ---------------------------------------------------------------------------
// Effect / seed / palette changes
// ---------------------------------------------------------------------------
function setEffect(id) {
  const next = S.entries.find((item) => item.id === id);
  if (!next) {
    logEvent("warn", `setEffect: 未知 id「${id}」`);
    return false;
  }
  if (S.entry && S.entry.id === next.id) return true;

  const wasPlaying = S.playing;
  stopPlayback();
  const previous = S.entry;
  // Follow the next effect's default seed only while the current seed is still the previous
  // effect's default; a seed the user typed is preserved across switches for A/B comparison.
  const seedWasUntouched = !!(
    previous &&
    Number.isFinite(Number(previous.defaultSeed)) &&
    S.seed === Number(previous.defaultSeed)
  );
  S.entry = next;
  if (seedWasUntouched && Number.isFinite(Number(next.defaultSeed))) S.seed = Number(next.defaultSeed);
  S.t = clampT(S.t, next.duration);
  if (S.palette && !paletteNames(next.id).includes(S.palette)) S.palette = "";
  logEvent("effect", `${next.id}（旧实例 dispose → 新实例同一 canvas create）`);

  const ok = createInstance("setEffect");
  if (!ok) {
    setPhase("error");
    syncControls();
    return false;
  }
  syncControls();
  if (wasPlaying) play();
  else if (S.frozen) setPhase("frozen");
  else setPhase("paused");
  syncUrl();
  updateHud();
  return true;
}

function applySeed(raw) {
  const value = Number(raw);
  if (!Number.isFinite(value)) {
    logEvent("warn", `非法 seed「${raw}」，保持 ${S.seed}`);
    els.seed.value = String(S.seed);
    return false;
  }
  if (value === S.seed) return true;
  S.seed = value;
  syncUrl();
  return rebuild("seed");
}

function applyPalette(name) {
  if (name === S.palette) return true;
  S.palette = name;
  syncUrl();
  return rebuild("palette");
}

// ---------------------------------------------------------------------------
// URL / DOM sync
// ---------------------------------------------------------------------------
function syncControls() {
  const entry = S.entry;
  if (!entry) return;
  els.seed.value = String(S.seed);
  buildPaletteOptions();
  els.scrub.max = String(currentDuration() || 0);
  els.scrub.step = "0.001";
  els.scrub.value = String(clampT(S.t, currentDuration()));
  updateTimeLabel();
  highlightTabs();
  els.canvasBadge.textContent = `canvas ${canvas.width}×${canvas.height} · ${entry.name || entry.id} · t=${S.t.toFixed(3)}s`;
}

function buildPaletteOptions() {
  const entry = S.entry;
  if (!entry) return;
  const names = paletteNames(entry.id);
  els.palette.textContent = "";
  const def = document.createElement("option");
  def.value = "";
  def.textContent = entry.defaultPalette ? `默认（${entry.defaultPalette}）` : "默认";
  els.palette.append(def);
  for (const name of names) {
    const option = document.createElement("option");
    option.value = name;
    option.textContent = name;
    els.palette.append(option);
  }
  if (S.palette && !names.includes(S.palette)) S.palette = "";
  els.palette.value = S.palette;
}

function buildEffectTabs() {
  els.effectTabs.textContent = "";
  for (const entry of S.entries) {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "tab";
    button.dataset.effectId = entry.id;
    button.textContent = entry.name || entry.id;
    button.title = `${entry.id} · duration ${fmtNum(Number(entry.duration))}s${entry.loop ? " · loop" : ""}`;
    button.setAttribute("role", "tab");
    button.addEventListener("click", () => setEffect(entry.id));
    els.effectTabs.append(button);
  }
  highlightTabs();
}

function highlightTabs() {
  for (const button of els.effectTabs.querySelectorAll(".tab")) {
    const active = !!(S.entry && button.dataset.effectId === S.entry.id);
    button.classList.toggle("on", active);
    button.setAttribute("aria-selected", active ? "true" : "false");
  }
}

function syncLoopButton() {
  els.loop.classList.toggle("on", S.loop);
  els.loop.setAttribute("aria-pressed", S.loop ? "true" : "false");
  els.loop.title = S.loop ? "循环播放（点击关闭）" : "单次播放（点击开启）";
}

function syncPlayButton() {
  els.play.textContent = S.playing ? "暂停" : "播放";
  els.play.classList.toggle("on", S.playing);
  els.play.setAttribute("aria-pressed", S.playing ? "true" : "false");
}

function updateScrubUi() {
  if (!S.entry) return;
  const duration = currentDuration();
  if (document.activeElement !== els.scrub) els.scrub.value = String(clampT(S.t, duration));
  updateTimeLabel();
}

function updateTimeLabel() {
  els.time.textContent = `t = ${S.t.toFixed(3)} / ${currentDuration().toFixed(3)} s`;
}

function syncUrl() {
  try {
    const next = new URLSearchParams(location.search);
    if (S.entry) next.set("effect", S.entry.id);
    next.set("seed", String(S.seed));
    if (S.palette) next.set("palette", S.palette);
    else next.delete("palette");
    if (flags.frozen) {
      next.set("frozen", "1");
      next.set("t", S.t.toFixed(3));
    }
    history.replaceState(null, "", `${location.pathname}?${next.toString()}`);
  } catch {
    /* history API restrictions: the page still works */
  }
}

// ---------------------------------------------------------------------------
// HUD
// ---------------------------------------------------------------------------
function setPhase(phase) {
  S.phase = phase;
  updateStatusPill();
}

function updateStatusPill() {
  const phase = S.phase;
  let label = "LOADING…";
  if (phase === "ready") label = "READY";
  else if (phase === "frozen") label = "READY · FROZEN";
  else if (phase === "playing") label = "PLAYING";
  else if (phase === "paused") label = "PAUSED";
  else if (phase === "error") label = "ERROR";
  if (phase === "playing" || phase === "paused" || phase === "frozen" || phase === "ready") {
    if (S.entry) label += ` · t=${S.t.toFixed(3)}s`;
  }
  if (phase === "error" && S.error) label += ` · ${S.error.code}`;
  els.status.textContent = label;
  els.status.dataset.state = phase;
  document.documentElement.dataset.fxState = phase;
  document.body.dataset.fxState = phase;
}

function updateHud() {
  updateStatusPill();
  syncPlayButton();

  const inst = S.instance;
  const st = inst && typeof inst.status === "function" ? safeCall(() => inst.status(), null) : null;

  // ---- top badge -------------------------------------------------------
  const cssWidth = Math.round(canvas.getBoundingClientRect().width);
  const cssHeight = Math.round(canvas.getBoundingClientRect().height);
  if (S.entry) {
    els.canvasBadge.textContent = `canvas ${canvas.width}×${canvas.height} · ${S.entry.name || S.entry.id} · t=${S.t.toFixed(3)}s`;
  } else {
    els.canvasBadge.textContent = `canvas ${canvas.width}×${canvas.height}`;
  }

  // ---- status rows -----------------------------------------------------
  els.stEffect.textContent = S.entry ? `${S.entry.name || S.entry.id} (${S.entry.id})` : "—";
  els.stSeed.textContent = S.entry ? `${S.seed} · ${paletteLabel()}` : "—";
  els.stTime.textContent = S.entry ? `${S.t.toFixed(3)} / ${currentDuration().toFixed(3)} s` : "—";
  els.stCaps.textContent = st
    ? `${mark(st.webgl2)} / ${st.hdr ? "HDR" : "LDR"} / ${st.timerQuery ? "timer" : "no-timer"}`
    : "—";
  els.stRenderer.textContent = st && st.renderer ? String(st.renderer) : "—";
  els.stRenderer.title = st && st.renderer ? String(st.renderer) : "";
  els.stGlVersion.textContent = st && st.glVersion ? String(st.glVersion) : "—";
  els.stGlVersion.title = st && st.glVersion ? String(st.glVersion) : "";
  els.stCanvas.textContent = `${canvas.width}×${canvas.height} px · css ${cssWidth}×${cssHeight}`;
  els.stContext.textContent = st
    ? `${st.lost ? "LOST" : "ok"} / ${st.recovered ? "recovered" : "—"}${st.disposed ? " / disposed" : ""}`
    : "—";
  const lastDraw = st && Number.isFinite(Number(st.lastDrawMs)) ? `${fmtNum(Number(st.lastDrawMs))} ms` : "—";
  els.stFrames.textContent = st ? `${st.frames ?? "—"} / ${lastDraw}` : "—";

  // ---- context banner / buttons / note --------------------------------
  const lost = !!(S.ctxLost || (st && st.lost));
  els.lostBanner.hidden = !lost;
  els.loseCtx.disabled = !inst;
  els.restoreCtx.disabled = !inst;
  if (lost) {
    els.ctxNote.textContent = "上下文丢失中：render() 应返回 false；点「恢复上下文」或等待引擎自动恢复。";
    els.ctxNote.className = "note bad";
  } else if (S.ctxRecovered) {
    els.ctxNote.textContent = "上下文已恢复：引擎已重建资源，画面继续渲染（status().recovered=true）。";
    els.ctxNote.className = "note ok";
  } else {
    els.ctxNote.textContent = "点击走 WEBGL_lose_context 调试路径；不支持时返回 false 并记入下方事件日志。";
    els.ctxNote.className = "note";
  }

  renderPerf(st);
}

function renderPerf(st) {
  // ---- CPU submit ------------------------------------------------------
  const cpu = S.cpu.summary();
  els.perfCpu.textContent = cpu.samples
    ? `${fmtNum(cpu.medianMs)} / ${fmtNum(cpu.p95Ms)} ms · n=${cpu.samples}`
    : "—";

  // ---- rAF interval ----------------------------------------------------
  const raf = S.raf.summary();
  if (raf.samples) {
    els.perfRaf.textContent = `${fmtNum(raf.medianMs)} / ${fmtNum(raf.p95Ms)} ms · n=${raf.samples}`;
  } else {
    els.perfRaf.textContent = S.playing ? "采样中…" : "—（无 rAF 采样）";
  }

  // ---- GPU timer -------------------------------------------------------
  const gpu = S.gpu;
  const timerCapable = !!(st && st.timerQuery === true);
  let gpuReason = "";
  const total = gpu && gpu.totalSamples !== undefined ? gpu.totalSamples : "?";
  const valid = gpu && gpu.samples !== undefined ? gpu.samples : 0;
  const disjoint = gpu && gpu.disjointSamples !== undefined ? gpu.disjointSamples : 0;
  if (!S.instance) {
    els.perfGpu.textContent = "无实例";
    els.perfGpuSamples.textContent = "—";
  } else if (!gpu) {
    els.perfGpu.textContent = "采样中…";
    els.perfGpuSamples.textContent = "—";
  } else if (gpu.available === true && Number(gpu.samples) > 0) {
    els.perfGpu.textContent = `${fmtNum(gpu.medianMs)} / ${fmtNum(gpu.p95Ms)} ms`;
    els.perfGpuSamples.textContent = `${valid}/${total} · ${disjoint}`;
  } else {
    // Never print a fake 0.00 ms: say the GPU time is unmeasurable and why.
    els.perfGpu.textContent = gpu.available === true ? "无有效样本" : "不可测";
    els.perfGpuSamples.textContent = `${valid}/${total} · ${disjoint}`;
    const reason = (gpu && gpu.reason) || "getGpuStats().available=false 但未提供 reason";
    gpuReason = `GPU 时间不可测：reason=${reason}`;
    if (reason === "no-samples-yet") {
      gpuReason += timerCapable
        ? S.frozen
          ? "（timer query 可用，frozen 单帧不产生后续异步回读）"
          : "（timer query 可用，正在等待异步回读）"
        : "";
    }
    if (flags.notimer) gpuReason += " · 本次由 ?notimer=1 模拟屏蔽 EXT_disjoint_timer_query_webgl2";
  }
  if (gpuReason) {
    els.perfGpuReason.hidden = false;
    els.perfGpuReason.textContent = gpuReason;
  } else {
    els.perfGpuReason.hidden = true;
    els.perfGpuReason.textContent = "";
  }

  // ---- sampling note ---------------------------------------------------
  if (!S.entry) {
    els.perfNote.textContent = "等待 catalog.js …";
  } else if (S.frozen) {
    els.perfNote.textContent = "frozen 单帧模式：不启动 rAF；CPU 为首次提交耗时，GPU timer 需后续帧回读，通常无有效样本。";
  } else if (S.playing) {
    els.perfNote.textContent = `运行中 · CPU = performance.now() 包住 instance.render(t) · 窗口 ${SAMPLE_WINDOW} 帧 · GPU 每 ${GPU_INTERVAL_MS / 1000}s 刷新。`;
  } else {
    els.perfNote.textContent = `已暂停（无新采样）· 统计窗口 ${SAMPLE_WINDOW} 帧，当前 CPU 样本 ${S.cpu.size} / rAF 样本 ${S.raf.size}。`;
  }
}

function refreshGpuStats() {
  const inst = S.instance;
  if (!inst) {
    S.gpu = null;
    return;
  }
  try {
    const stats = typeof inst.getGpuStats === "function" ? inst.getGpuStats() : null;
    if (stats && typeof stats === "object") {
      S.gpu = stats;
    } else {
      S.gpu = { available: false, reason: typeof inst.getGpuStats === "function" ? "getGpuStats-returned-null" : "getGpuStats-missing" };
    }
  } catch (err) {
    S.gpu = { available: false, reason: `getGpuStats-threw: ${errMessage(err)}` };
  }
}

// ---------------------------------------------------------------------------
// Errors
// ---------------------------------------------------------------------------
function showError(err, source) {
  const normalized = normalizeError(err);
  S.error = normalized;
  S.errorCount += 1;
  els.errCount.textContent = String(S.errorCount);
  els.fxError.hidden = false;
  els.fxErrorCode.textContent = normalized.code;
  els.fxErrorSource.textContent = source ? `@ ${source}` : "";
  els.fxErrorMessage.textContent = normalized.message;
  els.fxErrorDetail.textContent = buildErrorDetailText(normalized);

  // When there is no live instance the canvas is blank: put the error on top of it too.
  if (!S.instance) {
    els.canvasError.hidden = false;
    els.canvasErrorCode.textContent = normalized.code;
    els.canvasErrorMessage.textContent = normalized.message;
  }
  logEvent("error", `${normalized.code} · ${normalized.message}`);
  setPhase("error");
  stopPlayback();
  updateHud();
}

function clearError() {
  S.error = null;
  els.fxError.hidden = true;
  els.canvasError.hidden = true;
}

function normalizeError(err) {
  if (err && typeof err === "object") {
    return {
      name: String(err.name || "Error"),
      code: typeof err.code === "string" && err.code ? err.code : "unknown-error",
      message: String(err.message !== undefined ? err.message : err),
      detail: err.detail === undefined ? null : err.detail,
      stack: typeof err.stack === "string" ? err.stack : null,
    };
  }
  return { name: "Error", code: "unknown-error", message: String(err), detail: null, stack: null };
}

function buildErrorDetailText(error) {
  const parts = [];
  if (error.detail !== null && error.detail !== undefined) parts.push(formatDetail(error.detail));
  else parts.push("(no detail)");
  if (error.stack) {
    parts.push("— stack —");
    parts.push(error.stack.split("\n").slice(0, 8).join("\n"));
  }
  return parts.join("\n");
}

function formatDetail(detail) {
  if (detail === null || detail === undefined) return "(no detail)";
  if (typeof detail === "string") return detail;
  try {
    return JSON.stringify(detail, null, 2);
  } catch {
    return String(detail);
  }
}

function errorDetailOf(err) {
  if (err && typeof err === "object") {
    return { name: err.name || "Error", message: err.message || String(err), stack: typeof err.stack === "string" ? err.stack.split("\n").slice(0, 6).join("\n") : null };
  }
  return String(err);
}

function logEvent(tag, message) {
  const seconds = ((performance.now() - S.bootAt) / 1000).toFixed(2);
  S.events.push(`[${seconds}s] ${tag}${message ? " · " + message : ""}`);
  if (S.events.length > 16) S.events.shift();
  els.eventLog.textContent = S.events.length ? S.events.join("\n") : "（无）";
}

// ---------------------------------------------------------------------------
// Events / keyboard / context loss
// ---------------------------------------------------------------------------
function wireEvents() {
  els.play.addEventListener("click", () => {
    if (S.playing) pause();
    else play();
  });
  els.replay.addEventListener("click", () => replay());
  els.loop.addEventListener("click", () => {
    S.loop = !S.loop;
    syncLoopButton();
    logEvent("loop", S.loop ? "on" : "off");
    updateHud();
  });

  els.scrub.addEventListener("input", () => {
    seek(parseFloat(els.scrub.value));
  });

  els.seed.addEventListener("change", () => applySeed(els.seed.value));
  els.seed.addEventListener("keydown", (event) => {
    if (event.key === "Enter") {
      event.preventDefault();
      els.seed.blur();
      applySeed(els.seed.value);
    }
  });
  els.seedRand.addEventListener("click", () => {
    const seed = 1 + Math.floor(Math.random() * 99999);
    els.seed.value = String(seed);
    applySeed(seed);
  });

  els.palette.addEventListener("change", () => {
    applyPalette(els.palette.value);
  });

  els.loseCtx.addEventListener("click", () => requestContextLoss());
  els.restoreCtx.addEventListener("click", () => requestContextRestore());

  window.addEventListener("keydown", onKeyDown);

  canvas.addEventListener("webglcontextlost", () => {
    S.ctxLost = true;
    S.ctxRecovered = false;
    logEvent("contextlost", "canvas webglcontextlost");
    els.lostBanner.hidden = false;
    updateHud();
  });
  canvas.addEventListener("webglcontextrestored", () => {
    S.ctxLost = false;
    S.ctxRecovered = true;
    S.cpu.clear();
    S.raf.clear();
    cacheLoseExtension();
    logEvent("contextrestored", "canvas webglcontextrestored");
    els.lostBanner.hidden = true;
    if (S.instance) renderOnce(S.t);
    updateHud();
  });

  window.addEventListener("error", (event) => {
    if (S.errorCount >= 100) return;
    const error = event && event.error;
    if (error) {
      showError(error, "window.error");
    } else if (event && event.message) {
      showError(
        {
          name: "Error",
          code: "page-error",
          message: String(event.message),
          detail: event.filename ? `${event.filename}:${event.lineno}:${event.colno}` : null,
        },
        "window.error"
      );
    }
  });
  window.addEventListener("unhandledrejection", (event) => {
    if (S.errorCount >= 100) return;
    showError(event && event.reason, "unhandledrejection");
  });
}

function onKeyDown(event) {
  const target = event.target;
  const tag = target && target.tagName ? target.tagName.toLowerCase() : "";
  if (tag === "input" || tag === "select" || tag === "textarea" || (target && target.isContentEditable)) return;
  switch (event.code) {
    case "Space":
      event.preventDefault();
      if (S.playing) pause();
      else play();
      break;
    case "KeyR":
      event.preventDefault();
      replay();
      break;
    case "ArrowLeft":
      event.preventDefault();
      seek(S.t - (event.shiftKey ? 0.25 : 0.05));
      break;
    case "ArrowRight":
      event.preventDefault();
      seek(S.t + (event.shiftKey ? 0.25 : 0.05));
      break;
    case "Home":
      event.preventDefault();
      seek(0);
      break;
    case "End":
      event.preventDefault();
      seek(currentDuration());
      break;
    default:
      break;
  }
}

function cacheLoseExtension() {
  S.loseExtension = null;
  try {
    // getContext('webgl2') on the same canvas returns the already-created context (no extra context).
    const gl = canvas.getContext("webgl2");
    S.loseExtension = gl && typeof gl.getExtension === "function" ? gl.getExtension("WEBGL_lose_context") : null;
  } catch {
    S.loseExtension = null;
  }
}

function requestContextLoss() {
  if (!S.instance) {
    logEvent("warn", "loseContext: 当前没有实例");
    return false;
  }
  let ok = false;
  try {
    ok = typeof S.instance.loseContext === "function" ? !!S.instance.loseContext() : false;
  } catch (err) {
    showError(err, "loseContext");
    return false;
  }
  if (!ok && S.loseExtension) {
    try {
      S.loseExtension.loseContext();
      ok = true;
      logEvent("fallback", "实例 loseContext() 返回 false，使用页面缓存的 WEBGL_lose_context");
    } catch {
      ok = false;
    }
  }
  logEvent("loseContext", ok ? "requested" : "unsupported（实例与页面缓存均无法触发 WEBGL_lose_context）");
  window.setTimeout(updateHud, 60);
  return ok;
}

function requestContextRestore() {
  if (!S.instance) {
    logEvent("warn", "restoreContext: 当前没有实例");
    return false;
  }
  let ok = false;
  try {
    ok = typeof S.instance.restoreContext === "function" ? !!S.instance.restoreContext() : false;
  } catch (err) {
    showError(err, "restoreContext");
    return false;
  }
  if (!ok && S.loseExtension) {
    // Some engine builds re-fetch the extension after loss, when getExtension() already returns null;
    // the reference cached while the context was alive still works.
    try {
      S.loseExtension.restoreContext();
      ok = true;
      logEvent("fallback", "实例 restoreContext() 返回 false，使用页面缓存的 WEBGL_lose_context");
    } catch {
      ok = false;
    }
  }
  logEvent("restoreContext", ok ? "requested" : "unsupported（实例与页面缓存均无法恢复 WEBGL_lose_context）");
  // Restored event handling is async in some browsers; re-render shortly after so the
  // frozen/paused page shows the recovered frame without needing an rAF loop.
  window.setTimeout(() => {
    if (S.instance) renderOnce(S.t);
    updateHud();
  }, 150);
  return ok;
}

// ---------------------------------------------------------------------------
// window.__FX_PREVIEW__ helpers (§7)
// ---------------------------------------------------------------------------
function status() {
  const inst = S.instance;
  const instanceStatus = inst && typeof inst.status === "function" ? safeCall(() => inst.status(), null) : null;
  const base = {
    page: "style/webgl2/preview.html",
    loaded: S.loaded,
    phase: S.phase,
    effect: S.entry ? S.entry.id : null,
    effectName: S.entry ? S.entry.name || S.entry.id : null,
    entries: S.entries.map((entry) => entry.id),
    seed: S.seed,
    palettes: S.entry ? paletteNames(S.entry.id) : [],
    palette: S.palette || null,
    paletteResolved: S.palette || (S.entry && S.entry.defaultPalette) || null,
    t: S.t,
    time: S.t,
    duration: S.entry ? Number(S.entry.duration) : null,
    playing: S.playing,
    loop: S.loop,
    frozen: flags.frozen,
    flags: { ...flags },
    sim: S.sim,
    canvas: {
      width: canvas.width,
      height: canvas.height,
      cssWidth: Math.round(canvas.getBoundingClientRect().width),
      cssHeight: Math.round(canvas.getBoundingClientRect().height),
      count: document.querySelectorAll("canvas").length,
    },
    frame: { hash: S.frameHash, alphaCoverage: S.alphaCoverage, lastOk: S.lastRenderOk },
    gpu: S.gpu,
    perf: perf(),
    error: S.error,
    ready: S.readySnapshot,
    instance: instanceStatus,
  };
  // Flatten the engine debug status (webgl2/hdr/timerQuery/renderer/lost/...) for scripts
  // that expect the §4 fields directly, while keeping preview-specific fields authoritative.
  return { ...(instanceStatus || {}), ...base };
}

function perf() {
  return {
    phase: S.phase,
    frozen: flags.frozen,
    playing: S.playing,
    frames: S.frames,
    uptimeMs: performance.now() - S.bootAt,
    sampleCapacity: SAMPLE_WINDOW,
    lastCpuMs: S.lastCpuMs,
    cpu: S.cpu.summary(),
    raf: S.raf.summary(),
    gpu: S.gpu,
    gpuReason: S.gpu && S.gpu.available === false ? S.gpu.reason || null : null,
  };
}

// ---------------------------------------------------------------------------
// Small helpers
// ---------------------------------------------------------------------------
function readNumberParam(name) {
  const raw = params.get(name);
  if (raw === null || raw.trim() === "") return null;
  const value = Number(raw);
  return Number.isFinite(value) ? value : null;
}

function clampT(value, duration) {
  const max = Number.isFinite(Number(duration)) && Number(duration) > 0 ? Number(duration) : 0;
  let t = Number(value);
  if (!Number.isFinite(t) || t < 0) t = 0;
  if (max > 0 && t > max) t = max;
  return t;
}

function paletteNames(entryId) {
  const table = S.PALETTES && S.PALETTES[entryId];
  if (!table || typeof table !== "object" || Array.isArray(table)) return [];
  return Object.keys(table);
}

function paletteLabel() {
  if (!S.entry) return "—";
  if (S.palette) return S.palette;
  return S.entry.defaultPalette ? `默认（${S.entry.defaultPalette}）` : "默认";
}

function mark(value) {
  return value ? "✓" : "✗";
}

function instStatusValue(key) {
  if (!S.instance) return null;
  const st = safeCall(() => (typeof S.instance.status === "function" ? S.instance.status() : null), null);
  return st ? st[key] : null;
}

function safeCall(fn, fallback) {
  try {
    return fn();
  } catch {
    return fallback;
  }
}

function errMessage(err) {
  if (err && typeof err === "object" && err.message) return String(err.message);
  return String(err);
}

function fmtAlpha() {
  return Number.isFinite(S.alphaCoverage) ? S.alphaCoverage.toFixed(3) : "n/a";
}

function captureFrameInfo() {
  S.frameHash = null;
  S.alphaCoverage = null;
  if (!S.instance) return;
  try {
    if (typeof S.instance.hashFrame === "function") {
      const hash = S.instance.hashFrame();
      S.frameHash = hash === null || hash === undefined ? null : String(hash);
    }
    if (typeof S.instance.readPixels === "function") {
      const pixels = S.instance.readPixels();
      if (pixels && pixels.length) {
        let hit = 0;
        let total = 0;
        // Sample every 16th pixel's alpha channel; good enough to prove "not empty".
        for (let i = 3; i < pixels.length; i += 4 * 16) {
          total += 1;
          if (pixels[i] > 0) hit += 1;
        }
        S.alphaCoverage = total ? hit / total : null;
      }
    }
  } catch (err) {
    logEvent("warn", `captureFrameInfo: ${errMessage(err)}`);
  }
}

function describeSimulation() {
  const parts = [];
  if (flags.nogl) parts.push("nogl（getContext('webgl2') 返回 null）");
  if (flags.ldr) parts.push("ldr（屏蔽 EXT_color_buffer_float / EXT_color_buffer_half_float）");
  if (flags.notimer) parts.push("notimer（屏蔽 EXT_disjoint_timer_query_webgl2）");
  return parts.length ? parts.join(" + ") : null;
}

function capabilityFlagsText() {
  const sims = [];
  if (flags.nogl) sims.push("nogl");
  if (flags.ldr) sims.push("ldr");
  if (flags.notimer) sims.push("notimer");
  return `${flags.frozen ? "frozen" : "live"}${sims.length ? " · sim: " + sims.join(",") : ""}`;
}

// ---------------------------------------------------------------------------
// Capability simulation for URL flags (?nogl / ?ldr / ?notimer)
// ---------------------------------------------------------------------------
function installCapabilityPatches(flagsToSimulate) {
  if (!flagsToSimulate.nogl && !flagsToSimulate.ldr && !flagsToSimulate.notimer) return;
  const blockFloat = (name) => name === "EXT_color_buffer_float" || name === "EXT_color_buffer_half_float";
  const blockTimer = (name) => name === "EXT_disjoint_timer_query_webgl2" || name === "EXT_disjoint_timer_query";

  if (flagsToSimulate.nogl) {
    const originalGetContext = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = function getContextPatched(type, ...rest) {
      if (String(type).toLowerCase() === "webgl2") return null;
      return originalGetContext.call(this, type, ...rest);
    };
  }

  const gl2 = typeof WebGL2RenderingContext !== "undefined" ? WebGL2RenderingContext.prototype : null;
  if (!gl2) return;

  if (flagsToSimulate.ldr || flagsToSimulate.notimer) {
    const originalGetExtension = gl2.getExtension;
    gl2.getExtension = function getExtensionPatched(name) {
      const key = String(name);
      if (flagsToSimulate.ldr && blockFloat(key)) return null;
      if (flagsToSimulate.notimer && blockTimer(key)) return null;
      return originalGetExtension.call(this, name);
    };
  }
  if ((flagsToSimulate.ldr || flagsToSimulate.notimer) && typeof gl2.getSupportedExtensions === "function") {
    const originalGetSupported = gl2.getSupportedExtensions;
    gl2.getSupportedExtensions = function getSupportedExtensionsPatched() {
      const list = originalGetSupported.call(this) || [];
      return list.filter((name) => {
        if (flagsToSimulate.ldr && blockFloat(name)) return false;
        if (flagsToSimulate.notimer && blockTimer(name)) return false;
        return true;
      });
    };
  }
}

// Keep the header flags line in sync with the URL (informational only).
els.flags.textContent = capabilityFlagsText();