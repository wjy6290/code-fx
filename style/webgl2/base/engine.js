// Minimal shared WebGL2 base for the realistic style line.
//
// Owns: context acquisition + capability detection, deterministic time-driven dispatch (`render(t)` is a pure
// function of seed/palette/size/t), HDR scene target, bloom/composite chain, instanced line + particle
// renderers, GPU timer sampling, and the context-lost/restore lifecycle. Effects only describe their scene.

import { FxError, FX_ERROR, describeError } from "./errors.js";
import {
  acquireContext,
  detectCapabilities,
  createRenderTarget,
  deleteRenderTarget,
  isLost,
  getOptionalExtension,
} from "./gl.js";
import { FullscreenState, FullscreenPass } from "./fullscreen.js";
import { LineRenderer } from "./lines.js";
import { ParticleRenderer } from "./particles.js";
import { PostChain } from "./post.js";
import { buildRamp, normalizePalette, hexToLinear } from "./palette.js";

const MAX_GPU_SAMPLES = 240;
const now = () => (typeof performance !== "undefined" && performance.now ? performance.now() : Date.now());

function percentile(sorted, p) {
  if (sorted.length === 0) return null;
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1));
  return sorted[idx];
}

function fnv1a(bytes) {
  let h = 0x811c9dc5;
  for (let i = 0; i < bytes.length; i++) {
    h ^= bytes[i];
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(16).padStart(8, "0");
}

export class Engine {
  /**
   * @param def effect definition: { id, duration, design:[w,h], defaultSeed, defaultPalette, palettes, build(engine) }
   * @param opts { canvas, seed, palette }
   */
  constructor(def, { canvas, seed, palette } = {}) {
    if (!def || typeof def.build !== "function") throw new FxError(FX_ERROR.INVALID_CANVAS, "effect definition 缺少 build()", def ? typeof def : "null");
    this.def = def;
    this.id = def.id;
    this.duration = def.duration;
    this.design = def.design || [960, 540];
    this.canvas = canvas;
    this.seed = Number.isFinite(seed) ? Math.trunc(seed) : Number.isFinite(def.defaultSeed) ? def.defaultSeed : 1;

    const paletteTables = def.palettes || {};
    const defaultName = def.defaultPalette;
    const defaultHex = (defaultName && paletteTables[defaultName]) || Object.values(paletteTables)[0] || ["#ffffff", "#000000"];
    this.palette = normalizePalette(palette, defaultHex, (name) => paletteTables[name] || null);
    if (this.palette.name === "default" && defaultName) this.palette.name = defaultName;
    if (this.palette.name === "custom") this.palette.name = `custom:${this.palette.hex.join(",")}`;

    this.gl = acquireContext(canvas);
    if (isLost(this.gl)) {
      throw new FxError(FX_ERROR.WEBGL2_LOST, "WebGL2 上下文在创建后立即丢失", "gl.isContextLost() === true");
    }
    this.caps = detectCapabilities(this.gl);
    this.hdr = this.caps.hdr;

    this._disposed = false;
    this.lost = false;
    this.recovered = false;
    this.frames = 0;
    this.lastDrawMs = 0;
    this.lastError = null;
    this.width = 0;
    this.height = 0;
    this.sceneTarget = null;
    this.presentTarget = null;
    this.scene = null;
    this._passes = [];
    this._ramps = new Map();
    this._currentTime = 0;
    this._frame = null;

    this._onContextLost = (event) => {
      if (event && event.preventDefault) event.preventDefault();
      this.lost = true;
      this.recovered = false;
      this._dropStale();
    };
    this._onContextRestored = () => {
      this.lost = false;
      try {
        // Extensions (and their enablement) are lost with the context: re-detect capabilities BEFORE rebuilding
        // render targets, otherwise RGBA16F allocation silently fails and the instance degrades to LDR forever.
        this.caps = detectCapabilities(this.gl);
        this.hdr = this.caps.hdr;
        this._loseCtxExt = null;
        this._build();
        this.recovered = true;
        this.lastError = null;
      } catch (err) {
        this.lastError = err;
        this.lost = true;
      }
    };
    canvas.addEventListener("webglcontextlost", this._onContextLost, false);
    canvas.addEventListener("webglcontextrestored", this._onContextRestored, false);

    try {
      this._build();
    } catch (err) {
      canvas.removeEventListener("webglcontextlost", this._onContextLost, false);
      canvas.removeEventListener("webglcontextrestored", this._onContextRestored, false);
      throw err;
    }
  }

  // ---------------------------------------------------------------- build / rebuild

  _build() {
    const gl = this.gl;
    gl.disable(gl.DEPTH_TEST);
    gl.disable(gl.CULL_FACE);
    gl.disable(gl.BLEND);
    gl.colorMask(true, true, true, true);
    this.fullscreen = new FullscreenState(gl);
    this.lines = new LineRenderer(gl);
    this.linesAlpha = new LineRenderer(gl, 2048, "alpha");
    this.particles = new ParticleRenderer(gl);
    this.post = new PostChain(gl, this.fullscreen, this.caps);
    this._passes = [];
    this._ramps = new Map();
    this.scene = this.def.build(this);
    this.width = 0;
    this.height = 0;
    this.sceneTarget = null;
    this.presentTarget = null;
    this._gpuSamples = [];
    this._gpuTotal = 0;
    this._gpuDisjoint = 0;
    this._pendingQueries = [];
    this._activeQuery = null;
    this._timerExt = getOptionalExtension(gl, "EXT_disjoint_timer_query_webgl2");
  }

  /** Drop references to GL objects after a context loss (the objects themselves are already invalid). */
  _dropStale() {
    this.scene = null;
    this.lines = null;
    this.linesAlpha = null;
    this.particles = null;
    this.post = null;
    this.fullscreen = null;
    this.sceneTarget = null;
    this.presentTarget = null;
    this._passes = [];
    this._pendingQueries = [];
    this._activeQuery = null;
    this.width = 0;
    this.height = 0;
  }

  // ---------------------------------------------------------------- helpers for effects

  /** Register a full-screen effect pass (fragment body without #version/precision header). */
  createPass(fragBody, label = "effect-pass") {
    const p = new FullscreenPass(this.gl, fragBody, label);
    this._passes.push(p);
    return p;
  }

  /** Palette as linear RGB array (cached). */
  paletteLinear() {
    if (!this._paletteLinear) this._paletteLinear = this.palette.hex.map(hexToLinear);
    return this._paletteLinear;
  }

  /** Resampled linear ramp of `stops` colours from the active palette (cached per stop count). */
  ramp(stops = 8) {
    let r = this._ramps.get(stops);
    if (!r) {
      r = buildRamp(this.palette.hex, stops);
      this._ramps.set(stops, r);
    }
    return r;
  }

  _setCommonUniforms(program) {
    program.set2f("uResolution", this.width, this.height);
    program.set3f("uView", this._view ? this._view.scale : 1, this._view ? this._view.x : 0, this._view ? this._view.y : 0);
    program.set1f("uTime", this._currentTime);
    return program;
  }

  beginScene() {
    const gl = this.gl;
    const t = this.sceneTarget;
    gl.bindFramebuffer(gl.FRAMEBUFFER, t.fbo);
    gl.viewport(0, 0, t.width, t.height);
    gl.disable(gl.BLEND);
    gl.disable(gl.DEPTH_TEST);
    gl.disable(gl.CULL_FACE);
    gl.disable(gl.SCISSOR_TEST);
    gl.colorMask(true, true, true, true);
    gl.clearColor(0, 0, 0, 1);
    gl.clear(gl.COLOR_BUFFER_BIT);
  }

  /** Draw a full-screen pass into the scene target (or opts.target). */
  drawPass(pass, view, opts = {}) {
    const gl = this.gl;
    const target = opts.target || this.sceneTarget;
    gl.bindFramebuffer(gl.FRAMEBUFFER, target.fbo);
    gl.viewport(0, 0, target.width, target.height);
    gl.disable(gl.DEPTH_TEST);
    gl.disable(gl.CULL_FACE);
    if (opts.blend === "add") {
      gl.enable(gl.BLEND);
      gl.blendEquation(gl.FUNC_ADD);
      gl.blendFunc(gl.ONE, gl.ONE);
    } else {
      gl.disable(gl.BLEND);
    }
    this._view = view;
    const p = pass.use();
    this._setCommonUniforms(p);
    if (opts.setup) opts.setup(p);
    this.fullscreen.draw();
    gl.disable(gl.BLEND);
  }

  // ---------------------------------------------------------------- time-driven render

  _computeView() {
    const cw = this.width;
    const ch = this.height;
    const dw = this.design[0];
    const dh = this.design[1];
    const scale = Math.max(cw / dw, ch / dh);
    return { scale, x: (cw - dw * scale) * 0.5, y: (ch - dh * scale) * 0.5, width: cw, height: ch };
  }

  _ensureSize(cw, ch) {
    if (cw === this.width && ch === this.height && this.sceneTarget && this.post.targets) return;
    this.width = cw;
    this.height = ch;
    this.post.resize(cw, ch);
    if (this.sceneTarget) deleteRenderTarget(this.gl, this.sceneTarget);
    this.sceneTarget = createRenderTarget(this.gl, cw, ch, this.post.hdrSupported);
    this.presentTarget = null;
    this._view = this._computeView();
  }

  _clearTransparent() {
    const gl = this.gl;
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, this.width, this.height);
    gl.disable(gl.BLEND);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    if (this.presentTarget) {
      gl.bindFramebuffer(gl.FRAMEBUFFER, this.presentTarget.fbo);
      gl.viewport(0, 0, this.presentTarget.width, this.presentTarget.height);
      gl.clearColor(0, 0, 0, 0);
      gl.clear(gl.COLOR_BUFFER_BIT);
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    }
  }

  /**
   * Render the effect at time `t` (seconds).
   * @returns {boolean} true when a frame was drawn; false for out-of-range t, lost/disposed/zero-size canvas.
   */
  render(t) {
    const t0 = now();
    if (this._disposed) return false;
    if (this.lost || isLost(this.gl)) {
      this.lastDrawMs = now() - t0;
      return false;
    }
    const cw = this.canvas.width | 0;
    const ch = this.canvas.height | 0;
    if (cw <= 0 || ch <= 0) {
      this.lastDrawMs = now() - t0;
      return false;
    }
    this._ensureSize(cw, ch);

    const valid = typeof t === "number" && Number.isFinite(t) && t >= 0 && t < this.duration;
    if (!valid) {
      this._clearTransparent();
      this.frames++;
      this.lastDrawMs = now() - t0;
      return false;
    }

    this._currentTime = t;
    this._view = this._computeView();
    this._frame = {
      flash: [0, 0, 0],
      flashAmount: 0,
      alpha: 1,
      exposure: 1,
      bloom: 1,
      vignette: 0.55,
      grain: 0.022,
      saturation: 1.02,
    };

    this._beginTimer();
    this.beginScene();
    this.scene.draw(t, this._view, this._frame);
    const present = this.post.process(this.sceneTarget.tex, this._frame, t);
    this.post.presentToCanvas(present);
    this.presentTarget = present;
    this._endTimer();
    this.frames++;
    this.lastDrawMs = now() - t0;
    return true;
  }

  // ---------------------------------------------------------------- GPU timer queries

  _beginTimer() {
    const ext = this._timerExt;
    if (!ext) return;
    const q = this.gl.createQuery();
    this.gl.beginQuery(ext.TIME_ELAPSED_EXT, q);
    this._activeQuery = q;
  }

  _endTimer() {
    const ext = this._timerExt;
    const q = this._activeQuery;
    if (!ext || !q) return;
    this.gl.endQuery(ext.TIME_ELAPSED_EXT);
    this._activeQuery = null;
    this._pendingQueries.push(q);
    this._gpuTotal++;
    this._pollTimers(ext);
  }

  _pollTimers(ext) {
    const gl = this.gl;
    const results = [];
    while (this._pendingQueries.length) {
      const q = this._pendingQueries[0];
      let available = false;
      try {
        available = !!gl.getQueryParameter(q, gl.QUERY_RESULT_AVAILABLE);
      } catch {
        available = false;
      }
      if (!available) break;
      this._pendingQueries.shift();
      const ns = gl.getQueryParameter(q, gl.QUERY_RESULT);
      gl.deleteQuery(q);
      results.push(ns);
    }
    if (results.length === 0) return;
    let disjoint = false;
    try {
      disjoint = !!gl.getParameter(ext.GPU_DISJOINT_EXT);
    } catch {
      disjoint = false;
    }
    if (disjoint) {
      this._gpuDisjoint += results.length;
      return;
    }
    for (const ns of results) {
      if (!Number.isFinite(ns) || ns <= 0) continue;
      this._gpuSamples.push(ns / 1e6);
      if (this._gpuSamples.length > MAX_GPU_SAMPLES) this._gpuSamples.shift();
    }
  }

  getGpuStats() {
    if (!this._timerExt) {
      return {
        available: false,
        reason: "ext-disjoint-timer-query-missing",
        samples: 0,
        totalSamples: this._gpuTotal || 0,
        disjointSamples: this._gpuDisjoint || 0,
        medianMs: null,
        p95Ms: null,
      };
    }
    const sorted = this._gpuSamples.slice().sort((a, b) => a - b);
    return {
      available: sorted.length > 0,
      reason: sorted.length > 0 ? null : "no-samples-yet",
      samples: sorted.length,
      totalSamples: this._gpuTotal,
      disjointSamples: this._gpuDisjoint,
      medianMs: percentile(sorted, 50),
      p95Ms: percentile(sorted, 95),
    };
  }

  // ---------------------------------------------------------------- introspection / tests

  status() {
    return {
      id: this.id,
      duration: this.duration,
      seed: this.seed,
      palette: this.palette.name,
      paletteHex: this.palette.hex.slice(),
      width: this.width,
      height: this.height,
      webgl2: true,
      hdr: this.post ? this.post.hdrSupported : this.caps.hdr,
      timerQuery: !!this._timerExt,
      renderer: this.caps.renderer,
      glVersion: this.caps.glVersion,
      capabilities: this.caps,
      lost: this.lost,
      recovered: this.recovered,
      disposed: this._disposed,
      frames: this.frames,
      lastDrawMs: this.lastDrawMs,
      error: describeError(this.lastError),
    };
  }

  /** RGBA8 of the last presented frame (canvas pixel size), read from the internal present target. */
  readPixels() {
    if (this._disposed || this.lost || !this.presentTarget) return null;
    const gl = this.gl;
    const w = this.presentTarget.width;
    const h = this.presentTarget.height;
    const buf = new Uint8Array(w * h * 4);
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.presentTarget.fbo);
    gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, buf);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    return buf;
  }

  hashFrame() {
    const px = this.readPixels();
    return px ? fnv1a(px) : null;
  }

  loseContext() {
    if (this._disposed) return false;
    // Cache the extension: once the context is lost, gl.getExtension('WEBGL_lose_context') returns null, so the
    // restore call must use the reference obtained while the context was still alive.
    if (!this._loseCtxExt) {
      try {
        this._loseCtxExt = this.gl.getExtension("WEBGL_lose_context");
      } catch {
        this._loseCtxExt = null;
      }
    }
    if (!this._loseCtxExt) return false;
    this._loseCtxExt.loseContext();
    return true;
  }

  restoreContext() {
    if (this._disposed) return false;
    if (!this._loseCtxExt) {
      try {
        this._loseCtxExt = this.gl.getExtension("WEBGL_lose_context");
      } catch {
        this._loseCtxExt = null;
      }
    }
    if (!this._loseCtxExt) return false;
    this._loseCtxExt.restoreContext();
    return true;
  }

  dispose() {
    if (this._disposed) return;
    this._disposed = true;
    const canvas = this.canvas;
    if (canvas) {
      canvas.removeEventListener("webglcontextlost", this._onContextLost, false);
      canvas.removeEventListener("webglcontextrestored", this._onContextRestored, false);
    }
    if (this.lost || isLost(this.gl)) {
      this._dropStale();
      return;
    }
    const gl = this.gl;
    try {
      if (this.scene && typeof this.scene.dispose === "function") this.scene.dispose();
      for (const p of this._passes) if (p && p.dispose) p.dispose();
      this._passes = [];
      if (this.particles) this.particles.dispose();
      if (this.lines) this.lines.dispose();
      if (this.linesAlpha) this.linesAlpha.dispose();
      if (this.post) this.post.dispose();
      if (this.fullscreen) this.fullscreen.dispose();
      if (this.sceneTarget) deleteRenderTarget(gl, this.sceneTarget);
      for (const q of this._pendingQueries || []) {
        try {
          gl.deleteQuery(q);
        } catch {
          /* context may already be gone */
        }
      }
    } finally {
      this.scene = null;
      this.lines = null;
      this.linesAlpha = null;
      this.particles = null;
      this.post = null;
      this.fullscreen = null;
      this.sceneTarget = null;
      this.presentTarget = null;
      this._pendingQueries = [];
    }
  }
}

export function createInstance(def, opts) {
  return new Engine(def, opts);
}