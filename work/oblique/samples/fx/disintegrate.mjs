// Sample — pixelfx spawn/disintegrate, rebuilt for the fixed-camera oblique pixel prototype.
//
// Side-view original: pixelfx `src/fx/spawn/disintegrate.js` at 5294518c (see ../vendor/pixelfx/PROVENANCE.md).
// Beats kept: light gathers into the body in streaks; the character flickers, shudders and flashes white; the body
// peels away from the crown down, every pixel flaring white-hot as it lets go and streaming off on the wind as a
// cooling mote; a floor ring and a cold pool stay behind; the last motes hang and dither out.
//
// Oblique rebuild — this is the one sample that needs the host's character-pixel capability:
//   * the caster's visible pixels are fetched through `ctx.characterPixels("caster", t)`. The host returns the
//     character in *design canvas coordinates*, which is exactly what a body takeover needs, so the replacement
//     item draws the same pixels the host would have drawn;
//   * the whole body is committed/frozen at SNAPSHOT_T (0.3s — upstream freezes the actor's pose at 0.3s too and
//     the body is dead from there on). We query the capability once for that committed frame instead of every
//     frame: breathing would make every body pixel jitter by a pixel while it is being converted to particles,
//     and the spawned particle's position must be *exactly* the removed character pixel;
//   * one `replaceActor: "caster"` world item takes over the actor sprite: it draws the surviving pixels (charge
//     tint, white flash, the peel front riding down) and then the motes that spawn from those very pixels. The
//     host therefore never draws the caster body a second time;
//   * the floor ring / cold pool are ground-layer world geometry; the charge streaks travel in world space toward
//     the caster's chest anchor so they read in perspective;
//   * the frame stays a pure function of (t, seed, facing, resolveAnchor, characterPixels): the per-pixel peel key
//     is hashed from (seed, pixel index), so jumping straight to any beat gives the same frame.
//
// Fallback (host without the capability): a pure particle dissolve around the projected chest anchor — the body is
// left to the host, no replaceActor item is emitted. See `debug.snapshotOf(...).source === "fallback"`.

import { TAU, clamp, ease, mixHex, normalizeFacing, rand, randRange, sanitizeSeed, smooth } from "../lib/math.mjs";
import { ellipseFill, glowPx, groundDisc, linePx, pixel, px, rect, sparkle, style } from "../lib/pixel.mjs";
import { anchorOf } from "../lib/scene.mjs";
import { createSideViewPlayer } from "../lib/refplayer.mjs";
import * as original from "../vendor/pixelfx/src/fx/spawn/disintegrate.js";

export const id = "disintegrate";
export const name = "角色瓦解";
export const referenceEffectId = "pixelfx:spawn/disintegrate";
export const duration = 3.4;
export const loop = false;
export const defaultSeed = 5;
export const description =
  "角色可见像素被宿主逐像素接管：蓄力灵光汇聚 → 白闪 → 从头顶向下逐像素剥离，每个像素化作随风冷却的光点；地面留环与冷光余烬。";

export const keyframes = Object.freeze([
  { t: 0.18, label: "灵光汇聚" },
  { t: 0.44, label: "白闪" },
  { t: 0.7, label: "剥离头顶" },
  { t: 1.1, label: "剥离过半" },
  { t: 1.7, label: "躯干散尽" },
  { t: 2.4, label: "光点余烬" },
  { t: 3.2, label: "消散" },
]);

// ---- timeline (seconds; mirrors the upstream effect) ---------------------------------------------
const FLASH = 0.42; // white silhouette flash
const WHITE_T = 0.07; // ...held for 1-2 frames
const P0 = FLASH + WHITE_T; // 0.49: the peel front starts eating the body
const PEEL = 1.2; // ...and finishes 1.2s later (1.69s)
const CLEAR = duration; // 3.4s one-shot
/** The body pose is committed here (upstream freezes the actor pose at 0.3s, the peeled body is a frozen corpse). */
const SNAPSHOT_T = 0.3;
/** Charge streaks / flash lights aim at the chest anchor. */
const CORE_HOOK = "hit";

// Upstream pixelfx `spawn/disintegrate.js` palette (MIT): a cold arcane ramp plus a violet accent.
const RAMP = Object.freeze(["#120a26", "#2a1658", "#3d2f9c", "#3f68d4", "#3fa8ec", "#86e0ff", "#d6f8ff", "#ffffff"]);
const ACCENT = Object.freeze(["#7a3ae4", "#b682ff", "#ecd2ff"]);
const WHITE = "#ffffff";
const VOID = "#070b10";
const SHADOW = "#04070b";
/** What a mote cools through after its white flare: the main ramp, the accent, or a white-then-ramp mix. */
const COOL = Object.freeze([
  Object.freeze([RAMP[6], RAMP[5], RAMP[5], RAMP[4]]),
  Object.freeze([ACCENT[2], ACCENT[1], ACCENT[1], ACCENT[0]]),
  Object.freeze([WHITE, RAMP[6], RAMP[5], RAMP[5]]),
]);
const STREAKS = 22;

const easeInOutSine = (u) => (1 - Math.cos(Math.PI * u)) / 2;

/** Peel front in body-row space: -0.06 (above the crown) -> 1.14*1-0.06 (below the feet). */
export function frontAt(t) {
  return -0.06 + 1.14 * easeInOutSine(clamp((t - P0) / PEEL));
}

/** Exact time a pixel with peel key `key` lets go (analytic inverse of `frontAt`). */
export function spawnTimeFor(key) {
  const s = clamp((key + 0.06) / 1.14, 0, 1);
  return P0 + PEEL * (Math.acos(clamp(1 - 2 * s, -1, 1)) / Math.PI);
}

// ---- the host's character-pixel snapshot (frozen body) -------------------------------------------

function normalizeSnapshot(snapshot) {
  if (!snapshot || !Array.isArray(snapshot.pixels)) return null;
  const seen = new Set();
  const pixels = [];
  for (const point of snapshot.pixels) {
    if (!point || !Number.isFinite(point.x) || !Number.isFinite(point.y)) continue;
    const x = Math.round(point.x);
    const y = Math.round(point.y);
    const key = `${x},${y}`;
    if (seen.has(key)) continue;
    seen.add(key);
    pixels.push({ x, y, color: typeof point.color === "string" && point.color ? point.color : RAMP[6] });
  }
  if (!pixels.length) return null;
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const point of pixels) {
    if (point.x < minX) minX = point.x;
    if (point.y < minY) minY = point.y;
    if (point.x > maxX) maxX = point.x;
    if (point.y > maxY) maxY = point.y;
  }
  const width = maxX - minX + 1;
  const height = maxY - minY + 1;
  return {
    source: "characterPixels",
    actorId: typeof snapshot.actorId === "string" ? snapshot.actorId : "caster",
    time: Number.isFinite(snapshot.time) ? snapshot.time : SNAPSHOT_T,
    pixels,
    bounds: { minX, minY, maxX, maxY, width, height },
  };
}

/**
 * The committed body frame. The capability is queried at SNAPSHOT_T (see the header); a host without it returns a
 * fallback marker with no pixels, and `frameAt` degrades to a pure particle burst.
 */
export function snapshotOf(options = {}) {
  const capability = options.characterPixels;
  if (typeof capability === "function") {
    try {
      const snapshot = normalizeSnapshot(capability("caster", SNAPSHOT_T));
      if (snapshot) return snapshot;
    } catch {
      /* a host that throws for unknown actors falls through to the fallback */
    }
  }
  return Object.freeze({ source: "fallback", actorId: "caster", time: SNAPSHOT_T, pixels: Object.freeze([]), bounds: null });
}

/**
 * The body model: every recorded pixel gets a hash-random peel key (row + ragged noise + rim a beat early), the
 * exact spawn time its key reaches the peel front, a mote kind/life, and closed-form launch velocities.
 */
export function buildBody(options = {}) {
  const snapshot = snapshotOf(options);
  if (!snapshot.pixels.length) return null;
  const seed = sanitizeSeed(options.seed, defaultSeed);
  const { minX, minY, height, width } = snapshot.bounds;
  const cell = new Set(snapshot.pixels.map((point) => `${point.x},${point.y}`));
  const spanY = Math.max(1, height - 1);
  const centerX = minX + width / 2;
  const pixels = snapshot.pixels.map((point, index) => {
    const u = (point.y - minY) / spanY;
    const edge =
      !cell.has(`${point.x},${point.y - 1}`) ||
      !cell.has(`${point.x},${point.y + 1}`) ||
      !cell.has(`${point.x - 1},${point.y}`) ||
      !cell.has(`${point.x + 1},${point.y}`);
    const rawKey = u + 0.14 * (rand(seed, index, 3) - 0.5) + 0.05 * rand(seed, index, 7) - (edge ? 0.03 : 0);
    // Clamp so the whole body is gone by the end of the peel (upstream can leave a pixel or two hanging).
    const key = clamp(rawKey, -0.05, 1.06);
    const spawnT = spawnTimeFor(key);
    // heavier ash from the lower half, short-lived sparks, the occasional star
    const kind = u > 0.62 && rand(seed, index, 5) < 0.22 ? 2 : rand(seed, index, 11) < 0.42 ? 1 : rand(seed, index, 13) < 0.07 ? 3 : 0;
    const life =
      kind === 2
        ? randRange(seed, index, 17, 0.7, 1.2)
        : kind === 1
          ? randRange(seed, index, 19, 0.25, 0.5)
          : randRange(seed, index, 21, 0.9, 1.7);
    const out = (point.x + 0.5 - centerX) * randRange(seed, index, 29, 0.12, 0.4);
    const vx0 = out + randRange(seed, index, 31, 0.4, 16) * (kind === 2 ? 0.4 : 1);
    const vy0 = (kind === 2 ? randRange(seed, index, 33, 0.3, 1) * -26 : randRange(seed, index, 37, -46, -8)) * (kind === 1 ? 0.7 : 1);
    const cool = COOL[rand(seed, index, 41) < 0.3 ? 1 : rand(seed, index, 43) < 0.3 ? 2 : 0];
    return {
      index,
      x: point.x,
      y: point.y,
      color: point.color,
      u,
      edge,
      key,
      spawnT,
      life,
      kind,
      vx0,
      vy0,
      lift: randRange(seed, index, 47, 0.4, 1.4),
      phase: randRange(seed, index, 53, 0, TAU),
      own: rand(seed, index, 59) < 0.2,
      cool,
    };
  });
  return { source: snapshot.source, snapshotTime: SNAPSHOT_T, bounds: snapshot.bounds, pixels };
}

// ---- mote motion (closed form, jump-safe) --------------------------------------------------------

/** Design-space position/colour/alpha of one mote at time t, or null when it is not in the air. */
export function moteAt(mote, t) {
  const age = t - mote.spawnT;
  if (age < 0 || age > mote.life) return null;
  let x;
  let y;
  if (mote.kind === 2) {
    // heavier ash: drifts with the wind, tips over and settles a couple of pixels below the body, then glows out
    const drift = 11 * age + 5 * Math.sin(mote.phase + age * 2.1) * age;
    x = mote.x + drift;
    y = mote.y + 22 * age * age;
  } else {
    const drag = mote.kind === 1 ? 3 : 1.5;
    const gust = 26 + 10 * Math.sin(mote.phase * 1.7 + age * 1.9);
    const rise = -12 * mote.lift + 6 * Math.sin(mote.phase + age * 1.4);
    const decay = Math.exp(-drag * age);
    x = mote.x + gust * age + (mote.vx0 - gust) * (1 - decay) / drag;
    y = mote.y + rise * age + (mote.vy0 - rise) * (1 - decay) / drag;
  }
  const remaining = 1 - age / mote.life;
  const alpha = remaining < 0.35 ? remaining / 0.35 : 1;
  let color;
  if (age < 0.034) color = mixHex(mote.color, WHITE, 0.55);
  else if (age < 0.06) color = WHITE;
  else if (age < 0.15) color = mote.cool[0];
  else {
    const u = (age - 0.15) / Math.max(0.05, mote.life - 0.15);
    color = mote.cool[1 + Math.min(2, Math.floor(u * 3))];
    if (mote.own && u < 0.5) color = mixHex(mote.color, color, 0.55);
    if (mote.kind === 0 && Math.sin(t * 21 + mote.phase) > 0.8) color = mote.cool[0];
  }
  return { x, y, age, alpha, color, remaining };
}

// ---- drawing: one replacement item takes over the whole caster slot -------------------------------

/** Track the last fill for every design pixel (used to prove the host paints exactly our takeover). */
function recorderCtx() {
  const calls = [];
  let fillStyle = "#000000";
  let globalAlpha = 1;
  const ctx = {
    calls,
    get fillStyle() {
      return fillStyle;
    },
    set fillStyle(value) {
      fillStyle = String(value);
    },
    get globalAlpha() {
      return globalAlpha;
    },
    set globalAlpha(value) {
      globalAlpha = Number.isFinite(value) ? value : 1;
    },
    set globalCompositeOperation(_value) {},
    fillRect(x, y, w, h) {
      calls.push({ x, y, w, h, color: fillStyle, alpha: globalAlpha });
    },
  };
  return ctx;
}

function drawShadow(ctx, feet, t) {
  // the caster's own ground shadow: the replacement item has to paint it (the host stops drawing the sprite),
  // and it fades out with the body instead of outliving it
  const fade = 1 - smooth(P0 + PEEL * 0.55, P0 + PEEL + 0.3, t);
  if (fade <= 0.02) return;
  ellipseFill(ctx, feet.x, feet.y, 8, 4, SHADOW, 0.5 * fade);
  ellipseFill(ctx, feet.x, feet.y, 5, 2, SHADOW, 0.3 * fade);
}

function drawCharge(ctx, project, t, seed, coreWorld, core) {
  if (t >= FLASH) return;
  const k = clamp(t / FLASH);
  // the core lights up inside the chest
  glowPx(ctx, core.x, core.y, 26, RAMP[4], 0.42 * k);
  glowPx(ctx, core.x, core.y, 12, RAMP[6], 0.25 * k * k);
  // streaks of light drag inward and accelerate into the core (world-space so the perspective reads)
  const DEN = Math.exp(3) - 1;
  for (let i = 0; i < STREAKS; i += 1) {
    const t0 = 0.02 + rand(seed, i, 61) * (FLASH - 0.14);
    const life = randRange(seed, i, 63, 0.16, 0.26);
    const age = t - t0;
    if (age < 0 || age > life) continue;
    const angle = rand(seed, i, 67) * TAU;
    const distance = randRange(seed, i, 69, 22, 44);
    const start = {
      x: coreWorld.x + Math.cos(angle) * distance,
      y: coreWorld.y + Math.sin(angle) * distance * 0.9,
      z: coreWorld.z + randRange(seed, i, 71, -16, 8),
    };
    const q = (Math.exp(3 * (age / life)) - 1) / DEN;
    const pos = {
      x: start.x + (coreWorld.x - start.x) * q,
      y: start.y + (coreWorld.y - start.y) * q,
      z: start.z + (coreWorld.z - start.z) * q,
    };
    const tail = {
      x: pos.x + (start.x - pos.x) * 0.16,
      y: pos.y + (start.y - pos.y) * 0.16,
      z: pos.z + (start.z - pos.z) * 0.16,
    };
    const head = project(pos);
    const back = project(tail);
    linePx(ctx, back.x, back.y, head.x, head.y, i % 2 ? RAMP[5] : RAMP[6], 0.75);
    // the flying streak head is its own hot particle: set its own style instead of inheriting the line's
    px(ctx, head.x, head.y, i % 2 ? RAMP[6] : WHITE, 0.9);
  }
}

/** Charge tint / white flash / peel colour of one surviving pixel (mirrors upstream's body colouring). */
function survivorColor(pixelModel, t, front, aboveGone) {
  if (t < FLASH - 0.1) {
    // still alive: the committed body colours, heating up with the charge
    const k = clamp((t - 0.1) / (FLASH - 0.2));
    return k <= 0 ? pixelModel.color : mixHex(pixelModel.color, RAMP[5], 0.1 * k * k);
  }
  if (t >= FLASH && t < P0) return pixelModel.edge ? RAMP[6] : WHITE;
  if (t < FLASH) {
    return pixelModel.edge ? mixHex(pixelModel.color, RAMP[6], 0.7) : mixHex(pixelModel.color, RAMP[5], 0.25);
  }
  const d = pixelModel.key - front;
  if (aboveGone && d < 0.06) return WHITE;
  if (d < 0.03) return mixHex(pixelModel.color, RAMP[6], 0.7);
  if (d < 0.1) return mixHex(pixelModel.color, RAMP[5], 0.4);
  return pixelModel.edge ? mixHex(pixelModel.color, RAMP[5], 0.5) : mixHex(pixelModel.color, RAMP[4], 0.16);
}

/**
 * Record the actual ``fillRect`` style the canvas holds for one core (a core must paint with its own cooled colour
 * and fade alpha; recording the *canvas state at paint time* is what lets the acceptance suite prove there is no
 * inheritance from the previous mote's trail/glow).
 */
function traceCore(ctx, trace, mote, state) {
  if (!trace) return;
  const calls = ctx.calls;
  const last = Array.isArray(calls) && calls.length ? calls[calls.length - 1] : null;
  trace.push({
    index: mote.index,
    kind: mote.kind,
    x: last ? Math.round(last.x) : Math.round(state.x),
    y: last ? Math.round(last.y) : Math.round(state.y),
    color: last ? last.color : ctx.fillStyle,
    alpha: last ? last.alpha : ctx.globalAlpha,
    intendedColor: state.color,
    intendedAlpha: state.alpha,
  });
}

/**
 * The flying motes: every removed character pixel, now a cooling light point. Each core sets its own style first
 * (`px` => colour + fade alpha): calling `pixel(ctx, x, y)` bare would silently inherit the previously painted
 * trail/glow/canvas fillStyle+globalAlpha, so a whole dissolve would share one washed-out style. `trace`, when
 * given, receives the actual recorded core fill style in draw order (test/telemetry hook).
 */
function drawMotes(ctx, project, t, model, trace = null) {
  for (const mote of model.pixels) {
    const state = moteAt(mote, t);
    if (!state || state.alpha <= 0) continue;
    if (mote.kind === 2) {
      // heavier ash: its own cooled colour/alpha, then a cold glow around it
      px(ctx, state.x, state.y, state.color, state.alpha);
      traceCore(ctx, trace, mote, state);
      if (state.remaining > 0.15) glowPx(ctx, state.x, state.y, 3, RAMP[5], 0.3 * state.remaining);
      continue;
    }
    const dx = state.x - mote.x;
    const dy = state.y - mote.y;
    const speed = Math.hypot(dx, dy);
    if (speed > 30 && mote.kind === 0) {
      // motion trail behind the core, dimmed towards the void
      const ux = dx / speed;
      const uy = dy / speed;
      style(ctx, mixHex(state.color, VOID, 0.6), state.alpha * 0.6);
      pixel(ctx, state.x - ux * 1.2, state.y - uy * 1.2);
      if (speed > 85) {
        style(ctx, mixHex(state.color, VOID, 0.75), state.alpha * 0.5);
        pixel(ctx, state.x - ux * 2.4, state.y - uy * 2.4);
      }
    }
    px(ctx, state.x, state.y, state.color, state.alpha);
    traceCore(ctx, trace, mote, state);
    if (state.remaining > 0.15) glowPx(ctx, state.x, state.y, 2.5, state.color, (mote.kind === 1 ? 0.16 : 0.11) * state.remaining);
  }
}

/**
 * Everything the replacement item paints, in draw order. Used by the item's draw and by `debug.paintAt`, so the
 * acceptance suite can byte-compare the host frame with the takeover plan (no hidden second sprite).
 */
function paintReplacement(ctx, project, t, options) {
  const { seed, model, coreWorld, feetWorld } = options;
  const front = frontAt(t);
  const core = project(coreWorld);
  const feet = project(feetWorld);
  drawShadow(ctx, feet, t);
  drawCharge(ctx, project, t, seed, coreWorld, core);

  // the surviving body: frozen pixels, shuddering during the charge, then peeled from the crown down
  const surviving = [];
  const alive = new Set();
  for (const pixelModel of model.pixels) {
    if (pixelModel.key < front) continue;
    surviving.push(pixelModel);
    alive.add(`${pixelModel.x},${pixelModel.y}`);
  }
  const shake = t >= FLASH - 0.1 && t < FLASH ? (Math.floor(t * 60) % 2 ? 1 : -1) : 0;
  if (surviving.length) {
    for (const pixelModel of surviving) {
      const aboveGone = !alive.has(`${pixelModel.x},${pixelModel.y - 1}`);
      style(ctx, survivorColor(pixelModel, t, front, aboveGone), 1);
      pixel(ctx, pixelModel.x + shake, pixelModel.y);
    }
    // crackling rim: a thin outline catches the charge, thicker as the flash approaches
    if (t < FLASH) {
      const charge = clamp(t / FLASH);
      const frame = Math.floor(t * 30);
      for (const pixelModel of surviving) {
        if (!pixelModel.edge) continue;
        const h = rand(seed, pixelModel.index, frame + 7);
        if (h < 0.12 + 0.62 * charge * charge) {
          const rim = charge > 0.72 && rand(seed, pixelModel.index, frame + 11) < 0.5 ? WHITE : h < 0.2 ? RAMP[6] : RAMP[5];
          style(ctx, rim, 1);
          pixel(ctx, pixelModel.x, pixelModel.y);
        }
      }
    }
  }

  // light rides the peel front down the body
  if (t >= P0 && front < 1.05) {
    const rowY = Math.round(model.bounds.minY + clamp(front) * Math.max(1, model.bounds.height - 1));
    const k = 1 - smooth(0.85, 1.05, front);
    const width = model.bounds.width + 6;
    rect(ctx, model.bounds.minX - 3, rowY, width, 1, RAMP[5], 0.32 * k);
    glowPx(ctx, core.x, rowY, 22, RAMP[4], 0.2 * k);
  }

  // the flash: white core light plus a few stars thrown off, and the near/far floor ring is on the ground item
  if (t >= FLASH) {
    const age = t - FLASH;
    const k = clamp(1 - age / 0.42);
    if (k > 0.02) {
      glowPx(ctx, core.x, core.y, 34, RAMP[5], 0.7 * k);
      glowPx(ctx, core.x, core.y, 14, WHITE, 0.55 * k);
      sparkle(ctx, core.x, core.y - 3, Math.max(1, Math.round(9 * k)), RAMP[6], RAMP[4], 0.8 * k);
      for (let i = 0; i < 14; i += 1) {
        const life = randRange(seed, i, 73, 0.35, 0.8);
        if (age > life) continue;
        const angle = rand(seed, i, 77) * TAU;
        const speed = randRange(seed, i, 79, 50, 150);
        const px2 = core.x + Math.cos(angle) * speed * age;
        const py2 = core.y + Math.sin(angle) * speed * 0.7 * age - 25 * age + 60 * age * age;
        const lf = age / life;
        style(ctx, lf < 0.4 ? WHITE : lf < 0.75 ? RAMP[6] : RAMP[5], 1 - lf * lf);
        pixel(ctx, px2, py2);
      }
    }
  }

  // the motes: the removed character pixels, now flying (every core sets its own colour + alpha)
  drawMotes(ctx, project, t, model);
}

// ---- fallback: no character-pixel capability, pure particle dissolve -----------------------------

function drawFallbackBurst(ctx, project, t, seed, coreWorld, feetWorld) {
  const core = project(coreWorld);
  const feet = project(feetWorld);
  const k = t < FLASH ? clamp(t / FLASH) : clamp(1 - (t - FLASH) / 0.42);
  if (k > 0.02) {
    glowPx(ctx, core.x, core.y, 22, RAMP[4], 0.4 * k);
    glowPx(ctx, core.x, core.y, 10, RAMP[6], 0.25 * k);
  }
  // a shower of pixels thrown off the core, cooling down the ramp
  for (let i = 0; i < 64; i += 1) {
    const spawnT = P0 + rand(seed, i, 81) * 1.1;
    const age = t - spawnT;
    const life = randRange(seed, i, 83, 0.5, 1.4);
    if (age < 0 || age > life) continue;
    const angle = rand(seed, i, 87) * TAU;
    const speed = randRange(seed, i, 89, 10, 46);
    const drag = 1.6;
    const decay = Math.exp(-drag * age);
    const x = core.x + Math.cos(angle) * speed * (1 - decay) / drag;
    const y = core.y + Math.sin(angle) * speed * (1 - decay) / drag - 20 * age;
    const remaining = 1 - age / life;
    // the fallback shower is made of the same kind of flying cores: each sets its own cooling colour + fade alpha
    px(ctx, x, y, remaining > 0.5 ? RAMP[6] : remaining > 0.25 ? RAMP[5] : RAMP[3], remaining < 0.35 ? remaining / 0.35 : 1);
  }
  const pool = smooth(0.1, FLASH, t) * (1 - smooth(P0 + PEEL * 0.8, P0 + PEEL + 0.6, t));
  if (pool > 0) {
    for (let i = 0; i < 18; i += 1) {
      const angle = rand(seed, i, 91) * TAU;
      const radius = randRange(seed, i, 93, 4, 26);
      const p = project({ x: feetWorld.x + Math.cos(angle) * radius, y: feetWorld.y + Math.sin(angle) * radius, z: 0 });
      glowPx(ctx, p.x, p.y, 6, RAMP[4], 0.1 * pool);
    }
  }
}

// ---- ground layer: the flash ring and the cold pool ----------------------------------------------

function drawFloor(ctx, project, t, seed, feetWorld) {
  const k = (t - FLASH) / 0.5;
  if (k > 0 && k < 1) {
    const radius = 6 + 30 * ease.outCubic(k);
    const alpha = 1.15 - k;
    const thickness = Math.max(1, Math.round(3.5 * (1 - k)));
    // far half first (screen-up / behind), then the near half brighter
    for (const half of [-1, 1]) {
      const segments = Math.max(20, Math.ceil(radius * 1.6));
      let prev = null;
      for (let i = 0; i <= segments; i += 1) {
        const angle = (i / segments) * TAU;
        const sin = Math.sin(angle);
        if (half < 0 ? sin >= 0 : sin < 0) {
          prev = null;
          continue;
        }
        const p = project({ x: feetWorld.x + Math.cos(angle) * radius, y: feetWorld.y + sin * radius, z: 0 });
        if (prev) linePx(ctx, prev.x, prev.y, p.x, p.y, half > 0 ? RAMP[6] : RAMP[5], (half > 0 ? alpha : alpha * 0.8) * 0.9);
        prev = p;
      }
      if (thickness > 1) {
        for (let ring = 1; ring < thickness; ring += 1) {
          const rr = radius - ring;
          if (rr < 1) continue;
          let prev2 = null;
          for (let i = 0; i <= segments; i += 1) {
            const angle = (i / segments) * TAU;
            const sin = Math.sin(angle);
            if (half < 0 ? sin >= 0 : sin < 0) {
              prev2 = null;
              continue;
            }
            const p = project({ x: feetWorld.x + Math.cos(angle) * rr, y: feetWorld.y + sin * rr, z: 0 });
            if (prev2) linePx(ctx, prev2.x, prev2.y, p.x, p.y, RAMP[5], alpha * 0.5);
            prev2 = p;
          }
        }
      }
    }
  }
  const pool = smooth(0.1, FLASH, t) * (1 - smooth(P0 + PEEL * 0.8, P0 + PEEL + 0.6, t));
  if (pool > 0) {
    groundDisc(ctx, project, feetWorld, 26, {
      step: 2,
      alphaAt: (u) => 0.2 * pool * (1 - u * 0.8),
      colorAt: (u, wx, wy) => (rand(seed, Math.round(wx), Math.round(wy), 97) > 0.55 ? RAMP[2] : RAMP[1]),
    });
  }
}

// ---- sample contract ----------------------------------------------------------------------------

function resolveWorlds(options) {
  const resolveAnchor = options.resolveAnchor;
  const feetFallback = { x: -70, y: 34, z: 0 };
  const feet = anchorOf(resolveAnchor, "caster", "feet", SNAPSHOT_T, feetFallback);
  const core = anchorOf(resolveAnchor, "caster", CORE_HOOK, SNAPSHOT_T, { x: feet.x, y: feet.y, z: 14 });
  return { feet, core };
}

/**
 * @param {number} t effect-local seconds
 * @param {{seed?:number, facing?:{x:number,y:number}, resolveAnchor?:Function, characterPixels?:Function}} [options]
 * @returns {import("../lib/host.mjs").ObliqueItem[]}
 */
export function frameAt(t, options = {}) {
  // Negative times are clamped to the first frame; the one-shot is empty from its duration on, by contract.
  const time = clamp(Number.isFinite(t) ? t : 0, 0, CLEAR);
  if (time >= CLEAR) return [];
  const seed = sanitizeSeed(options.seed, defaultSeed);
  const { feet, core } = resolveWorlds(options);
  const model = buildBody({ ...options, seed });
  const groundPoint = { x: feet.x, y: feet.y };
  const paintOptions = { seed, model, coreWorld: core, feetWorld: feet };
  const items = [];

  // ---- ground layer: cold pool + the flash ring on the floor --------------------------------------
  items.push({
    id: "disintegrate-floor",
    layer: "ground",
    groundPoint,
    draw(ctx, project) {
      drawFloor(ctx, project, time, seed, feet);
    },
  });

  if (model) {
    // ---- the takeover: one replaceActor item owns the caster sprite for the whole effect ----------
    items.push({
      id: "disintegrate-body",
      layer: "world",
      replaceActor: "caster",
      draw(ctx, project) {
        paintReplacement(ctx, project, time, paintOptions);
      },
    });
  } else {
    // ---- fallback (no characterPixels capability): pure particle dissolve around the chest anchor --
    items.push({
      id: "disintegrate-burst",
      layer: "world",
      groundPoint,
      draw(ctx, project) {
        drawFallbackBurst(ctx, project, time, seed, core, feet);
      },
    });
  }

  return items;
}

/** Side-view original player (vendored pixelfx spawn/disintegrate, MIT) for the horizontal reference canvas. */
export function createReferencePlayer({ canvas, seed = defaultSeed, scale = 1 } = {}) {
  return createSideViewPlayer({
    canvas,
    module: original,
    id: referenceEffectId,
    seed,
    scale,
    background: "ground",
  });
}

// ---- test/telemetry hooks (not part of the sample interface) -------------------------------------

function reproduceModel(options) {
  const seed = sanitizeSeed(options.seed, defaultSeed);
  return buildBody({ ...options, seed, facing: normalizeFacing(options.facing) });
}

/** Design-pixel survival snapshot at time t (what remains of the committed body). */
function survivalAt(t, options = {}) {
  const model = reproduceModel(options);
  if (!model) return { source: "fallback", t, count: 0, pixels: [], minY: null, maxY: null };
  const time = clamp(Number.isFinite(t) ? t : 0, 0, CLEAR);
  const front = frontAt(time);
  const pixels = model.pixels.filter((point) => point.key >= front);
  let minY = Infinity;
  let maxY = -Infinity;
  for (const point of pixels) {
    if (point.y < minY) minY = point.y;
    if (point.y > maxY) maxY = point.y;
  }
  return {
    source: model.source,
    t: time,
    front,
    count: pixels.length,
    minY: pixels.length ? minY : null,
    maxY: pixels.length ? maxY : null,
    pixels: pixels.map((point) => ({ index: point.index, x: point.x, y: point.y, key: point.key, color: point.color })),
  };
}

/** Ordered design-pixel fills the replacement item will paint at time t (needs the host projection). */
function paintAt(t, options = {}, project) {
  const model = reproduceModel(options);
  if (!model || typeof project !== "function") return [];
  const time = clamp(Number.isFinite(t) ? t : 0, 0, CLEAR);
  const { feet, core } = resolveWorlds(options);
  const recorder = recorderCtx();
  paintReplacement(recorder, project, time, { seed: sanitizeSeed(options.seed, defaultSeed), model, coreWorld: core, feetWorld: feet });
  return recorder.calls;
}

/**
 * Every airborne mote core at time t, with the style its core fill actually recorded (the canvas state at paint
 * time) next to the intended `moteAt` style. The two must agree: a core that calls `pixel()` bare inherits the
 * previous trail/glow style and shows up here as a recorded style != intended.
 */
function moteCoresAt(t, options = {}, project) {
  const model = reproduceModel(options);
  if (!model || typeof project !== "function") return [];
  const time = clamp(Number.isFinite(t) ? t : 0, 0, CLEAR);
  const recorder = recorderCtx();
  const cores = [];
  drawMotes(recorder, project, time, model, cores);
  return cores;
}

export const debug = Object.freeze({
  timeline: Object.freeze({
    flash: FLASH,
    whiteT: WHITE_T,
    peelStart: P0,
    peel: PEEL,
    snapshotTime: SNAPSHOT_T,
    duration: CLEAR,
  }),
  snapshotTime: SNAPSHOT_T,
  frontAt,
  spawnTimeFor,
  snapshotOf,
  buildBody,
  moteAt,
  survivalAt,
  paintAt,
  moteCoresAt,
  resolveWorlds,
  /** Every spawned mote with its exact spawn pixel (the removed character pixel) + spawn time. */
  spawns(options = {}) {
    const model = reproduceModel(options);
    if (!model) return [];
    return model.pixels.map((point) => ({
      index: point.index,
      spawnX: point.x,
      spawnY: point.y,
      color: point.color,
      spawnT: point.spawnT,
      life: point.life,
      kind: point.kind,
      key: point.key,
      edge: point.edge,
    }));
  },
  /** Removed character pixels as an indexable set of "x,y" keys. */
  removedPixels(options = {}) {
    const model = reproduceModel(options);
    if (!model) return [];
    return model.pixels.map((point) => ({ index: point.index, x: point.x, y: point.y, key: point.key }));
  },
});