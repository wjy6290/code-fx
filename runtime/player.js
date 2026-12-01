// runtime/player.js — a zero-dependency HTML canvas player for pixelfx effects.
//
// What it does, in one sentence: owns a frame (`createFrame`) + an offscreen canvas, advances one effect with a
// fixed timestep, composites the effect's color/light buffers over a backdrop into an `ImageData`, and nearest-
// neighbour upscales that to the game's canvas.
//
// Browser-safe by construction: this module imports `./core/index.js` and nothing else — no Node APIs, no
// bundler, no frameworks. Feed it with `player.update(dtSeconds)` from your own rAF loop and call
// `player.render()` once per displayed frame; that is the whole integration.

import { createFrame, clearFrame, createFx, composite, backdrop, painterFor } from "./core/index.js";

const SAMPLE_FRAMES = 60; // rolling window for stats (the spec: last 60 draw+composite timings)
const MAX_CATCHUP = 8; // never run more than this many fixed steps in one update()
const MAX_DT = 0.25; // clamp wall-clock dt (tab switch / debugger) so catch-up can't spiral

const nowMs =
  typeof performance !== "undefined" && typeof performance.now === "function"
    ? () => performance.now()
    : () => Date.now();

/** Fixed-size ring of samples, with a rolling average. Preallocated: no per-frame garbage. */
class Ring {
  constructor(size) {
    this.buf = new Float64Array(size);
    this.size = size;
    this.next = 0;
    this.count = 0;
  }
  push(value) {
    this.buf[this.next] = value;
    this.next = (this.next + 1) % this.size;
    if (this.count < this.size) this.count++;
  }
  get average() {
    if (!this.count) return 0;
    let sum = 0;
    for (let i = 0; i < this.count; i++) sum += this.buf[i];
    return sum / this.count;
  }
  reset() {
    this.next = 0;
    this.count = 0;
  }
}

/**
 * Create a player bound to one canvas.
 *
 * @param {object} options
 * @param {HTMLCanvasElement} options.canvas   target canvas (its backing store is resized to frame size * scale)
 * @param {number} [options.scale=1]           integer nearest-neighbour upscale factor
 * @param {number} [options.fps=30]            fixed simulation/update rate (the effect's native cadence)
 * @param {string} [options.background="none"] core backdrop: "none" | "dark" | "ground" | "sky" | "light" | "black"
 * @param {number} [options.width]             force the logical frame width  (default: each effect's meta.size[0])
 * @param {number} [options.height]            force the logical frame height (default: each effect's meta.size[1])
 * @param {number} [options.groundY]           backdrop horizon in frame pixels (default: each effect's meta.origin[1])
 */
export function createPlayer(options = {}) {
  const canvas = options.canvas;
  if (!canvas || typeof canvas.getContext !== "function") throw new Error("createPlayer: options.canvas must be a <canvas> element");
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("createPlayer: could not get a 2d context from the canvas");

  const scale = Math.max(1, Math.floor(options.scale ?? 1));
  const fps = Math.max(1, Math.round(options.fps ?? 30));
  const step = 1 / fps;
  const backgroundKind = options.background ?? "none";
  const forcedW = Math.max(0, Math.floor(options.width ?? 0));
  const forcedH = Math.max(0, Math.floor(options.height ?? 0));

  const off = document.createElement("canvas"); // frame-sized staging canvas: putImageData then one drawImage
  const offCtx = off.getContext("2d");
  const registry = new Map();
  const doneCallbacks = [];
  const bgCache = new Map();
  const msRing = new Ring(SAMPLE_FRAMES);
  const fpsRing = new Ring(SAMPLE_FRAMES);

  let frame = null; // core frame: color + light Uint32Array
  let image = null; // ImageData sharing frame.color's buffer (zero-copy composite target)
  let backdropColors = null;
  let frameW = 0;
  let frameH = 0;
  let groundY = 0;

  let id = null;
  let playModule = null; // effect module, with meta.loop overridden when `play(..., { loop })` is used
  let meta = null;
  let fx = null;
  let playOpts = null; // { x, y, seed, palette, accent, light, options }
  let paletteOverride; // undefined = follow playOpts; null = effect default; array = override
  let seedOverride; // undefined = follow playOpts; number = override
  let time = 0; // logical effect seconds (same clock createFx keeps)
  let accumulator = 0;
  let paused = false;
  let ended = false;
  let lastRenderAt = 0;
  let actorDraw = null; // reserved act/actor hook (see setActor below)

  // ---- buffers -------------------------------------------------------------------------------------------

  function ensureBuffers(w, h) {
    if (frame && frameW === w && frameH === h) return;
    frameW = w;
    frameH = h;
    frame = createFrame(w, h);
    // 32-bit core colors are laid out to match ImageData's byte order, so this view is zero-copy.
    image = new ImageData(new Uint8ClampedArray(frame.color.buffer), w, h);
    off.width = w;
    off.height = h;
    backdropColors = null;
    canvas.width = w * scale;
    canvas.height = h * scale;
    msRing.reset();
    fpsRing.reset();
    lastRenderAt = 0;
  }

  function backdropFor() {
    if (backgroundKind === "none") return null;
    if (backdropColors) return backdropColors;
    const key = `${backgroundKind}|${frameW}x${frameH}|${groundY}`;
    let colors = bgCache.get(key);
    if (!colors) bgCache.set(key, (colors = backdrop(backgroundKind, frameW, frameH, groundY)));
    return (backdropColors = colors);
  }

  // ---- effect instances ----------------------------------------------------------------------------------

  function fxOptions() {
    const o = {};
    if (playOpts.options) Object.assign(o, playOpts.options);
    o.x = playOpts.x;
    o.y = playOpts.y;
    o.seed = seedOverride !== undefined ? seedOverride : playOpts.seed ?? meta.options?.seed ?? 1;
    const palette = paletteOverride !== undefined ? paletteOverride : playOpts.palette;
    if (palette) o.palette = palette;
    if (playOpts.accent) o.accent = playOpts.accent;
    if (playOpts.light !== undefined) o.light = playOpts.light;
    return o;
  }

  /** Rebuild the live instance at time 0. Simulated effects restart their particle history; pure ones don't care. */
  function buildInstance() {
    fx = createFx(playModule, fxOptions());
  }

  /**
   * Rebuild, then deterministically fast-forward to `target` with the same fixed steps playback uses.
   * Pure-function effects are exactly seekable; simulated ones are deterministic replays (bounded by duration).
   */
  function rebuildAt(target) {
    buildInstance();
    let left = Math.max(0, target);
    while (left > 1e-9) {
      const dt = left > step ? step : left;
      fx.update(dt);
      left -= dt;
    }
    time = target;
    accumulator = 0;
  }

  function emitDone() {
    if (ended) return;
    ended = true;
    paused = false;
    for (const cb of doneCallbacks.slice()) {
      try {
        cb(player);
      } catch (err) {
        console.error("player.onDone callback failed:", err);
      }
    }
  }

  // ---- public API ----------------------------------------------------------------------------------------

  function register(effectId, module) {
    if (!module || typeof module !== "object" || !module.meta) throw new Error(`player.register: "${effectId}" is not a pixelfx effect module (missing meta)`);
    registry.set(String(effectId), module);
    return player;
  }

  function registerAll(entries) {
    if (entries instanceof Map) for (const [effectId, module] of entries) register(effectId, module);
    else if (entries && typeof entries === "object") for (const [effectId, module] of Object.entries(entries)) register(effectId, module);
    else throw new Error("player.registerAll: expected a Map<id, module> or a plain object");
    return player;
  }

  function play(effectId, opts = {}) {
    const module = registry.get(effectId);
    if (!module) {
      const known = [...registry.keys()].join(", ") || "none registered";
      throw new Error(`player.play: unknown effect "${effectId}" (known: ${known})`);
    }
    const baseMeta = module.meta ?? {};
    const [w, h] = Array.isArray(baseMeta.size) ? baseMeta.size : [320, 216];
    ensureBuffers(forcedW || w, forcedH || h);

    id = effectId;
    playModule = opts.loop === undefined ? module : { ...module, meta: { ...baseMeta, loop: !!opts.loop } };
    meta = playModule.meta;
    groundY = Math.max(0, Math.floor(opts.groundY ?? options.groundY ?? (Array.isArray(meta.origin) ? meta.origin[1] : frameH)));
    playOpts = {
      x: opts.x ?? (Array.isArray(meta.origin) ? meta.origin[0] : frameW / 2),
      y: opts.y ?? (Array.isArray(meta.origin) ? meta.origin[1] : frameH),
      seed: opts.seed,
      palette: opts.palette,
      accent: opts.accent,
      light: opts.light,
      options: opts.options,
    };
    paletteOverride = undefined;
    seedOverride = undefined;
    time = 0;
    accumulator = 0;
    paused = false;
    ended = false;
    msRing.reset();
    fpsRing.reset();
    lastRenderAt = 0;
    backdropColors = backdropFor();
    buildInstance();
    render(); // show frame 0 immediately (also makes synchronous screenshots deterministic)
    return player;
  }

  function pause() {
    if (fx && !ended) paused = true;
    return player;
  }

  function resume() {
    if (fx && !ended) paused = false;
    return player;
  }

  function stop() {
    if (!fx || ended) return player;
    paused = false;
    fx.stop(); // one-shots cut short, loops fade out over 0.3 s; done() follows
    return player;
  }

  /**
   * Jump to `t` seconds. One-shots clamp to [0, duration] and show the "empty by contract" frame at the end;
   * loops wrap by duration. Implemented as a deterministic replay from 0 at the player's fixed step, so a seek
   * lands on exactly the same pixels as playing there (no state drift).
   * Seeking a finished one-shot back into its timeline leaves the player paused on that frame (call resume()/play()
   * to continue); seeking while playing keeps playing.
   */
  function seek(seconds) {
    if (!fx) return player;
    const duration = meta.duration ?? 1;
    let target = +seconds;
    if (!Number.isFinite(target)) return player;
    const wasEnded = ended;
    target = Math.max(0, target);
    target = meta.loop ? target % duration : Math.min(target, duration);
    rebuildAt(target);
    ended = false;
    if (fx.done()) {
      ended = true;
      paused = false;
    } else if (wasEnded) {
      paused = true;
    }
    return player;
  }

  /** Step the effect with a fixed 1/fps accumulator. Call once per rAF with the real delta, in seconds. */
  function update(dtSeconds) {
    if (!fx || ended || paused) return player;
    let dt = +dtSeconds;
    if (!(dt > 0)) return player;
    if (dt > MAX_DT) dt = MAX_DT;
    accumulator += dt;
    let steps = 0;
    while (accumulator >= step && steps < MAX_CATCHUP) {
      fx.update(step);
      time += step;
      accumulator -= step;
      steps++;
      if (fx.done()) {
        emitDone();
        break;
      }
    }
    if (steps >= MAX_CATCHUP) accumulator = 0; // drop the backlog instead of spiralling
    return player;
  }

  /** Draw the current frame: clear -> effect back -> (actor hook) -> effect front -> composite -> upscale. */
  function render() {
    if (!frame || !image) return player;
    clearFrame(frame); // excluded from the measured cost: stats are draw + composite, as documented
    const start = nowMs();
    if (fx) {
      fx.draw(frame, "back");
      if (actorDraw) {
        const painter = painterFor(frame);
        painter.place(playOpts.x, playOpts.y, false, 0);
        try {
          actorDraw(painter, time);
        } catch (err) {
          actorDraw = null; // a broken hook should not kill the render loop
          console.error("player.setActor callback failed:", err);
        }
      }
      fx.draw(frame, "front");
    }
    composite(frame, image.data, backdropColors);
    const drawMs = nowMs() - start;
    msRing.push(drawMs);

    offCtx.putImageData(image, 0, 0);
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.imageSmoothingEnabled = false;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(off, 0, 0, frameW, frameH, 0, 0, canvas.width, canvas.height);
    const now = nowMs();
    if (lastRenderAt > 0) {
      const frameMs = now - lastRenderAt;
      if (frameMs > 0) fpsRing.push(1000 / frameMs);
    }
    lastRenderAt = now;
    return player;
  }

  /**
   * Rebuild at the current time after a hot-swap. Loops rebuild at their phase (time % duration) so the replay
   * stays bounded no matter how long the loop has been running; the player clock itself keeps counting.
   */
  function rebuildPreservingTime() {
    if (!fx) return;
    const duration = meta.duration ?? 1;
    const target = meta.loop ? time % duration : Math.min(time, duration);
    const clock = time;
    rebuildAt(target);
    time = clock;
    if (target >= duration && !meta.loop) ended = true;
  }

  /** Hot-swap the palette: rebuilds the instance and replays to the current time. Pass null for the effect default. */
  function setPalette(palette) {
    paletteOverride = palette ?? null;
    rebuildPreservingTime();
    return player;
  }

  /** Hot-swap the seed: rebuilds the instance and replays to the current time. */
  function setSeed(seed) {
    seedOverride = seed;
    rebuildPreservingTime();
    return player;
  }

  /**
   * Register a callback fired once when the effect ends (one-shot reaching its duration, or a loop finishing its
   * 0.3 s fade after stop()). Receives the player.
   */
  function onDone(callback) {
    if (typeof callback === "function") doneCallbacks.push(callback);
    return player;
  }

  /**
   * Reserved hook for the act / character-performance layer (deferred, see docs/06 §5). The callback is invoked
   * between the effect's back and front layers with a core Painter placed at the effect origin, so a game can
   * draw its own character in effect-local pixel space. `act` rig/poses are not wired up yet — this only fixes
   * the API position. Pass null to clear.
   */
  function setActor(callback) {
    actorDraw = typeof callback === "function" ? callback : null;
    return player;
  }

  const player = {
    register,
    registerAll,
    play,
    pause,
    resume,
    stop,
    seek,
    update,
    render,
    setPalette,
    setSeed,
    setActor,
    onDone,

    /** Rolling average of draw+composite over the last 60 rendered frames, plus the measured render rate. */
    get stats() {
      return { ms: msRing.average, fps: fpsRing.average };
    },
    get time() {
      return time;
    },
    get duration() {
      return meta?.duration ?? 0;
    },
    get effectId() {
      return id;
    },
    get effectMeta() {
      return meta;
    },
    get loop() {
      return !!meta?.loop;
    },
    get fps() {
      return fps;
    },
    get scale() {
      return scale;
    },
    get width() {
      return frameW;
    },
    get height() {
      return frameH;
    },
    get paused() {
      return paused;
    },
    get ended() {
      return ended;
    },
    get canvas() {
      return canvas;
    },
    get effects() {
      return [...registry.keys()];
    },
  };

  return player;
}