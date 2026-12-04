// Sample — pixelfx status/rage, rebuilt for the fixed-camera oblique pixel prototype.
//
// Side-view original: pixelfx `src/fx/status/rage.js` at 5294518c (vendored byte-identically under
// ../vendor/pixelfx, MIT — see PROVENANCE.md; the shaded anger mark and the embers are adapted from Sprite
// Fusion's heal / fire, MIT). Beats kept from the original: "seething: the body judders on every heartbeat, an
// anger mark throbs at the temple, eyes burn, steam jets off the head, stress lines flash out and the floor cracks
// hot underfoot." 1.2 s loop, target-relative, `act.onBody`.
//
// Upstream hides the stock actor *only while the body judders* (`actorAlpha = (t) => (shaking(t) ? 0 : 1)`):
// every beat the effect redraws the shaken (and red-flushed) body itself. The oblique rebuild mirrors that phase
// switch exactly:
//   * during the two judder windows one `replaceActor: "target"` item takes the pawn over: the characterPixels
//     snapshot of the target at loop-local time is redrawn with the 60 Hz ±1 px judder and the skin flushed by the
//     beat, and that item paints the floor shadow itself;
//   * outside the judder windows the host keeps the normal sprite — the effect only adds the throbbing anger mark at
//     the temple (big on the lub, smaller on the dub), the jagged stress lines, the steam jets and the burning eyes;
//   * the floor cracks / red heat pool / rising embers are world geometry at the target's feet, so the oblique
//     camera gives them real depth; the stamp of each beat heats them up and they cool between beats;
//   * the loop phase is quantised on an exact 120 Hz grid before any anchor or characterPixels query, so the
//     breathing lookup follows the loop-local clock and `hash(t) === hash(t + duration)` exactly.
//
// Fallback (host without the character-pixel capability): no takeover — the mark/stress lines/steam, the floor
// cracks and the embers still render (`debug.snapshotAt(...).source === "fallback"`).

import { TAU, clamp, luma, mixHex, parseHex, rand, randRange, sanitizeSeed } from "../lib/math.mjs";
import { disc, ellipseFill, glowPx, groundDisc, linePx, pixel, px, style } from "../lib/pixel.mjs";
import { anchorOf } from "../lib/scene.mjs";
import { createSideViewPlayer } from "../lib/refplayer.mjs";
import * as original from "../vendor/pixelfx/src/fx/status/rage.js";

export const id = "rage";
export const name = "暴怒";
export const referenceEffectId = "pixelfx:status/rage";
export const duration = 1.2;
export const loop = true;
export const defaultSeed = 6;
export const description =
  "目标心跳暴怒：每 1.2s 两次心跳（小拍 0.05s、重拍 0.29s）身体整体抖动 1px 并被怒火染红（换皮帧），太阳穴上的怒气符号随拍涨大、应力线向外炸开、头顶喷出蒸汽；脚下的地面裂纹与红热余烬随每次跺地发亮，拍间冷却。1.2s 无缝循环。";

export const keyframes = Object.freeze([
  { t: 0.02, label: "红池/裂纹点亮" },
  { t: 0.07, label: "第一拍：身体抖动 + 怒气符号涨大" },
  { t: 0.2, label: "抖完：怒气符号稳定" },
  { t: 0.31, label: "第二拍：应力线与蒸汽爆开" },
  { t: 0.6, label: "裂纹发红 / 蒸汽上飘" },
  { t: 1.0, label: "怒火余波（回到循环起点）" },
]);

// ---- timeline / phase grid ------------------------------------------------------------------------
const DURATION = 1.2;
const LOOP_FPS = 120;
const LOOP_FRAMES = Math.round(DURATION * LOOP_FPS); // 144
const LUB = 0.05; // the small heartbeat
const DUB = 0.29; // the heavy one
const HEAD_LIFT = 8; // world units above the hit anchor: the temple / steam vent height
const TARGET_FEET = Object.freeze({ x: 82, y: -30, z: 0 });
const TARGET_HIT = Object.freeze({ x: 80.9, y: -29.5, z: 13.2 });

/** Loop-local time: wraps into [0, duration) and snaps onto the 120 Hz phase grid. */
export function phaseFrame(t) {
  const raw = Number.isFinite(t) ? t : 0;
  const wrapped = ((raw % DURATION) + DURATION) % DURATION;
  return Math.round(wrapped * LOOP_FPS) % LOOP_FRAMES;
}
export const phaseTime = (t) => phaseFrame(t) / LOOP_FPS;

// ---- palette (upstream pixelfx status/rage default ramps, MIT) ------------------------------------
const C = Object.freeze(["#1a0208", "#4a0612", "#8a0c1c", "#c81828", "#ff3040", "#ff7a7a", "#ffc8c8", "#ffffff"]);
const HEAT = Object.freeze(["#5a0a0a", "#c8281a", "#ff7a2a", "#ffd27a"]);
const STEAM = "#f2e8ee";
const SHADOW = "#04070b";

const MARK_SMALL = Object.freeze(["..#.#..", "..#.#..", "##...##", ".......", "##...##", "..#.#..", "..#.#.."]);
const MARK_BIG = Object.freeze(["...#.#...", "...#.#...", "..##.##..", "###...###", ".........", "###...###", "..##.##..", "...#.#...", "...#.#..."]);

// ---- jump-safe beat math (mirrors the upstream loop) ---------------------------------------------

/** Time since `at` inside the loop (upstream `since`). */
export function sinceAt(t, at) {
  return (((t - at) % DURATION) + DURATION) % DURATION;
}

/** Wrapped gaussian pulse at `at` with width `w` (upstream `pulse`). */
export function pulseAt(t, at, w = 0.06) {
  const d = (((t - at) % DURATION) + DURATION + DURATION / 2) % DURATION - DURATION / 2;
  return Math.exp(-((d / w) ** 2));
}

/** The heartbeat energy: small lub plus the 0.65 heavy dub. */
export const beatAt = (t) => pulseAt(t, LUB) + 0.65 * pulseAt(t, DUB);

/** 0..1 heat of the stamp, decaying after each lub. */
export const stampAt = (t) => Math.exp(-sinceAt(t, LUB) / 0.18);

/** Upstream `shaking`: the two short judder windows after each beat. */
export const shakingAt = (t) => sinceAt(t, LUB - 0.02) < 0.13 || sinceAt(t, DUB - 0.02) < 0.09;

/** The judder offset of the body during the shake windows: 60 Hz ±1 px with a -1 px kick on the lub. */
export function shakeOffsetAt(t) {
  const dx = Math.floor(t * 60) % 2 ? 1 : -1;
  const dy = sinceAt(t, LUB - 0.02) < 0.06 ? -1 : 0;
  return { dx, dy };
}

// ---- the host's character-pixel snapshot ---------------------------------------------------------

function normalizeSnapshot(snapshot) {
  if (!snapshot || !Array.isArray(snapshot.pixels) || !snapshot.pixels.length) return null;
  const seen = new Set();
  const pixels = [];
  for (const point of snapshot.pixels) {
    if (!point || !Number.isFinite(point.x) || !Number.isFinite(point.y)) continue;
    const x = Math.round(point.x);
    const y = Math.round(point.y);
    const key = `${x},${y}`;
    if (seen.has(key)) continue;
    seen.add(key);
    pixels.push({ x, y, color: typeof point.color === "string" && point.color ? point.color : C[4] });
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
  return {
    source: "characterPixels",
    actorId: "target",
    time: Number.isFinite(snapshot.time) ? snapshot.time : 0,
    pixels,
    bounds: { minX, minY, maxX, maxY, width: maxX - minX + 1, height: maxY - minY + 1 },
  };
}

/** The target body frame at loop-local time `t`; a host without the capability returns a fallback marker. */
export function snapshotAt(t, options = {}) {
  const capability = options.characterPixels;
  if (typeof capability === "function") {
    try {
      const snapshot = normalizeSnapshot(capability("target", phaseTime(t)));
      if (snapshot) return snapshot;
    } catch {
      /* unknown actor / missing capability falls through to the fallback */
    }
  }
  return Object.freeze({ source: "fallback", actorId: "target", time: phaseTime(t), pixels: Object.freeze([]), bounds: null });
}

/** Skin detection on a host palette colour (the upstream test is "bright and red-dominant"). */
function isSkin(color) {
  const [r, g, b] = parseHex(color);
  return luma(color) > 0.5 && r > b + 30 && r >= g;
}

/** One flushed body pixel colour at the current beat (upstream mixes the skin towards the anger red). */
export function bodyColorOf(point, t) {
  const beat = beatAt(t);
  return isSkin(point.color) ? mixHex(point.color, C[4], 0.22 + 0.3 * beat) : point.color;
}

// ---- drawing: the shaken body takeover (replaceActor: "target") -----------------------------------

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

/** Everything the takeover item paints at time t, in draw order (shared by draw + debug.paintAt). */
function paintTakeover(ctx, project, t, snapshot, feetP, headP) {
  const { dx, dy } = shakeOffsetAt(t);
  // the floor shadow: mandatory when the item replaces the actor sprite
  ellipseFill(ctx, feetP.x, feetP.y, 8, 4, SHADOW, 0.46);
  ellipseFill(ctx, feetP.x, feetP.y, 5, 2, SHADOW, 0.3);
  // the shaken, flush-red body
  const beat = beatAt(t);
  for (const point of snapshot.pixels) {
    style(ctx, bodyColorOf(point, t), 1);
    pixel(ctx, point.x + dx, point.y + dy);
  }
  // burning eyes under the brows: a hot glow at the front of the head
  glowPx(ctx, headP.x + dx, headP.y + 2 + dy, 6, C[5], 0.35 + 0.35 * beat);
}

// ---- the anger mark / stress lines / steam / burning eyes (always drawn) --------------------------

function markAt(t, headP) {
  const big = pulseAt(t, LUB + 0.02, 0.05) > 0.35 || pulseAt(t, DUB + 0.02, 0.04) > 0.6;
  const beat = beatAt(t);
  const { dx, dy } = shakingAt(t) ? shakeOffsetAt(t) : { dx: 0, dy: 0 };
  return { x: headP.x + 5 + dx, y: headP.y - 5 + dy, big, beat, size: big ? 9 : 7 };
}

function drawMark(ctx, t, headP) {
  const mark = markAt(t, headP);
  const rows = mark.big ? MARK_BIG : MARK_SMALL;
  const size = rows.length;
  const X = Math.round(mark.x - (size - 1) / 2);
  const Y = Math.round(mark.y - (size - 1) / 2);
  // a soft red aura so the mark reads over any ground
  glowPx(ctx, mark.x, mark.y, 8, C[4], 0.25 + 0.4 * mark.beat);
  for (let row = 0; row < size; row += 1) {
    const line = rows[row];
    for (let col = 0; col < size; col += 1) {
      if (line[col] !== "#") continue;
      const upper = row < size * 0.35;
      const color = upper ? C[5] : row < size * 0.7 ? C[4] : C[3];
      px(ctx, X + col, Y + row, color, 1);
    }
  }
  // the dark outline pass under the cross gap (upstream draws the mark over an outlined icon)
  for (let row = 0; row < size; row += 1) {
    const line = rows[row];
    for (let col = 0; col < size; col += 1) {
      if (line[col] === "#") continue;
      const neighbour = (row > 0 && rows[row - 1][col] === "#") || (row + 1 < size && rows[row + 1][col] === "#") || (col > 0 && line[col - 1] === "#") || (col + 1 < size && line[col + 1] === "#");
      if (neighbour) px(ctx, X + col, Y + row, C[0], 0.85);
    }
  }
  // the white sparkle the upstream puts on the mark's corner
  px(ctx, Math.round(mark.x - (mark.big ? 3 : 2)), Math.round(mark.y - (mark.big ? 3 : 2)), C[6], 1);
}

function drawStressLines(ctx, t, headP) {
  for (const [at, count, length] of [
    [LUB, 8, 7],
    [DUB, 6, 5],
  ]) {
    const age = sinceAt(t, at);
    if (age > 0.2) continue;
    const k = age / 0.2;
    for (let i = 0; i < count; i += 1) {
      const angle = -Math.PI / 2 + ((i + 0.5) / count - 0.5) * 4.4;
      const r0 = 11 + 5 * k;
      const cos = Math.cos(angle);
      const sin = Math.sin(angle);
      let prev = null;
      for (let j = 0; j <= 3; j += 1) {
        const r = r0 + (j / 3) * length;
        const off = j % 2 ? 1.3 : -0.4;
        const point = { x: headP.x + cos * r - sin * off, y: headP.y + 2 + sin * r + cos * off };
        if (prev) linePx(ctx, prev.x, prev.y, point.x, point.y, j >= 3 ? C[7] : j >= 2 ? C[5] : C[4], 1.2 - k);
        prev = point;
      }
      glowPx(ctx, headP.x + cos * r0, headP.y + 2 + sin * r0, 3, C[4], 0.3 * (1 - k));
    }
  }
}

function drawSteam(ctx, t, headP) {
  for (const [at, count, power] of [
    [LUB + 0.04, 7, 1],
    [DUB + 0.04, 4, 0.75],
  ]) {
    for (const side of [-1, 1]) {
      for (let i = 0; i < count; i += 1) {
        const age = sinceAt(t, at + i * 0.016);
        const life = 0.22 + 0.12 * rand(i, side, 3);
        if (age >= life) continue;
        const u = age / life;
        const speed = (90 + 40 * rand(i, side, 7)) * power;
        const travel = (speed * (1 - Math.exp(-7 * age))) / 7;
        const x = headP.x + side * 4 + side * travel * 0.16 + side * randRange(i, side, 5, 0.2, 1);
        const y = headP.y - 1 - travel * 0.16 - 8 * age;
        const radius = (1 + 3.2 * Math.sqrt(u)) * (0.8 + 0.4 * rand(i, side, 9));
        const k = Math.min(1, u * 12) * (1 - u) * (1 - u);
        disc(ctx, x, y, radius, STEAM, 0.7 * k);
        disc(ctx, x - radius * 0.2, y - radius * 0.25, radius * 0.6, "#ffffff", 0.55 * k);
        if (u < 0.3) px(ctx, x, y, "#ffffff", 1 - u / 0.3);
      }
    }
  }
}

/** Steam states (for the acceptance suite: the jets only rise). */
export function steamAt(t) {
  const out = [];
  for (const [at, count, power] of [
    [LUB + 0.04, 7, 1],
    [DUB + 0.04, 4, 0.75],
  ]) {
    for (const side of [-1, 1]) {
      for (let i = 0; i < count; i += 1) {
        const age = sinceAt(t, at + i * 0.016);
        const life = 0.22 + 0.12 * rand(i, side, 3);
        if (age >= life) continue;
        const u = age / life;
        const speed = (90 + 40 * rand(i, side, 7)) * power;
        const travel = (speed * (1 - Math.exp(-7 * age))) / 7;
        out.push({ beat: at === LUB + 0.04 ? "lub" : "dub", side, i, age, u, x: side * travel * 0.16, y: -1 - travel * 0.16 - 8 * age, radius: (1 + 3.2 * Math.sqrt(u)) * (0.8 + 0.4 * rand(i, side, 9)) });
      }
    }
  }
  return out;
}

// ---- drawing: the hot floor + cracks + embers ----------------------------------------------------

/** Jagged crack runs out from under the feet, worked out deterministically from the seed (upstream `cracks`). */
export function crackRuns(seed, feet) {
  const runs = [];
  for (const [offset, direction] of [
    [-6, -1],
    [6, 1],
    [0, -1],
    [1, 1],
  ]) {
    let x = feet.x + offset;
    let y = feet.y + 0.5;
    const points = [{ x, y }];
    const count = 5 + Math.floor(rand(seed, offset + 7, 13) * 5);
    for (let i = 0; i < count; i += 1) {
      x += direction * randRange(seed, i + offset * 3, 17, 1.2, 2.4);
      y = clamp(y + randRange(seed, i + offset * 3, 19, -0.9, 0.9), feet.y, feet.y + 2.5);
      points.push({ x, y });
    }
    runs.push(points);
  }
  return runs;
}

function drawFloor(ctx, project, t, seed, feet) {
  const S = sanitizeSeed(seed, defaultSeed);
  const beat = beatAt(t);
  const stamp = stampAt(t);
  // red heat pooling round the feet
  groundDisc(ctx, project, feet, 22, {
    step: 2,
    alphaAt: (u) => (0.14 + 0.24 * beat) * (1 - u) * (1 - u),
    colorAt: (u, wx, wy) => (rand(S, Math.round(wx), Math.round(wy), 23) > 0.5 ? C[3] : C[2]),
  });
  // cracks under the feet glow hot on each stamp and cool between
  const heat = 0.25 + 0.75 * stamp;
  for (const points of crackRuns(S, feet)) {
    for (let i = 1; i < points.length; i += 1) {
      const a = project(points[i - 1]);
      const b = project(points[i]);
      const far = i / points.length;
      const color = heat * (1 - far * 0.6) > 0.6 ? HEAT[3] : heat * (1 - far * 0.5) > 0.35 ? HEAT[2] : HEAT[1];
      linePx(ctx, a.x, a.y, b.x, b.y, color, 1);
      if (i % 2) glowPx(ctx, b.x, b.y, 4, HEAT[2], 0.25 * heat * (1 - far * 0.5));
    }
  }
  const p = project({ x: feet.x, y: feet.y, z: 0 });
  glowPx(ctx, p.x, p.y, 20, C[4], 0.1 + 0.3 * beat);
}

/** Ember states at time t: each stamp spits embers up out of the cracks. */
export function embersAt(t, seed = defaultSeed) {
  const st = sinceAt(t, LUB);
  const out = [];
  for (let i = 0; i < 10; i += 1) {
    const life = 0.5 + 0.5 * rand(i, 11);
    const age = st - 0.02 * rand(i, 12);
    if (age < 0 || age > life) continue;
    const u = age / life;
    out.push({
      i,
      age,
      u,
      dx: (rand(i, 13) - 0.5) * 15 + Math.sin(age * 9 + i) * 1.5 * age,
      dz: Math.max(0, (40 + 50 * rand(i, 14)) * age - 0.5 * 760 * age * age * 0.08),
      color: u < 0.3 ? HEAT[3] : u < 0.65 ? HEAT[2] : HEAT[1],
      alpha: 1 - u,
      seed,
    });
  }
  return out;
}

function drawEmbers(ctx, project, t, seed, feet) {
  for (const ember of embersAt(t, seed)) {
    const p = project({ x: feet.x + ember.dx, y: feet.y + (rand(ember.i, 23) - 0.5) * 10, z: 1 + ember.dz });
    px(ctx, p.x, p.y, ember.color, ember.alpha);
    if (ember.u < 0.4) glowPx(ctx, p.x, p.y, 2.5, HEAT[2], 0.22 * (1 - ember.u));
  }
  // grit hopping out of the cracks
  for (let i = 0; i < 12; i += 1) {
    const age = sinceAt(t, LUB);
    const vx = (rand(i, 21) - 0.5) * 45;
    const vz = 20 + 35 * rand(i, 22);
    const x = feet.x + (rand(i, 23) - 0.5) * 9 + vx * age;
    const z = 0.5 + vz * age - 0.5 * 380 * age * age * 0.1;
    if (age > 0.35 || z < 0) continue;
    const p = project({ x, y: feet.y + (rand(i, 25) - 0.5) * 4, z });
    px(ctx, p.x, p.y, i % 3 ? C[2] : C[1], 0.85);
  }
}

/** Heat shimmer wisps rising round the body (world space; screen-facing pixel dots). */
function drawHeatShimmer(ctx, project, t, seed, feet) {
  const S = sanitizeSeed(seed, defaultSeed);
  for (let i = 0; i < 9; i += 1) {
    const t0 = (i / 9) * DURATION;
    const life = randRange(S, i, 31, 0.55, 0.95);
    const age = sinceAt(t, t0);
    if (age > life) continue;
    const u = age / life;
    const k = Math.sin(Math.PI * u) * 0.55;
    const x0 = feet.x + randRange(S, i, 33, -12, 12);
    const y0 = feet.y + randRange(S, i, 35, -3, 3);
    const z = randRange(S, i, 37, 8, 26) + age * randRange(S, i, 39, 8, 16);
    const p = project({ x: x0 + Math.sin(u * TAU + i) * 1.2, y: y0, z });
    px(ctx, p.x, p.y, u < 0.5 ? C[2] : C[1], k * (1 - Math.abs(u - 0.5) * 0.8));
  }
}

// ---- sample contract -----------------------------------------------------------------------------

/** Target anchors at loop-local time t (feet on the floor, hit chest, head/temple above it). */
export function resolveWorlds(options = {}, t = 0) {
  const resolveAnchor = options.resolveAnchor;
  const clock = phaseTime(t);
  const feet = anchorOf(resolveAnchor, "target", "feet", clock, TARGET_FEET);
  const hit = anchorOf(resolveAnchor, "target", "hit", clock, TARGET_HIT);
  return { clock, feet, hit, head: { x: hit.x, y: hit.y, z: hit.z + HEAD_LIFT } };
}

/**
 * @param {number} t effect-local seconds
 * @param {{seed?:number, facing?:{x:number,y:number}, resolveAnchor?:Function, characterPixels?:Function}} [options]
 * @returns {import("../lib/host.mjs").ObliqueItem[]}
 */
export function frameAt(t, options = {}) {
  const frame = phaseFrame(t);
  const clock = frame / LOOP_FPS;
  const seed = sanitizeSeed(options.seed, defaultSeed);
  const { feet, hit, head } = resolveWorlds(options, t);
  const groundPoint = { x: feet.x, y: feet.y };
  const shaking = shakingAt(clock);
  const snapshot = shaking ? snapshotAt(t, options) : null;
  const model = snapshot && snapshot.pixels.length ? snapshot : null;
  const items = [];

  // ---- ground: red pool / hot cracks / embers
  items.push({
    id: "rage-floor",
    layer: "ground",
    groundPoint,
    draw(ctx, project) {
      drawFloor(ctx, project, clock, seed, feet);
    },
  });

  // ---- heat shimmer + embers (real z, sorted against the actor/pillar)
  items.push({
    id: "rage-embers",
    layer: "world",
    groundPoint,
    draw(ctx, project) {
      drawHeatShimmer(ctx, project, clock, seed, feet);
      drawEmbers(ctx, project, clock, seed, feet);
    },
  });

  // ---- the judder takeover (upstream hides the pawn only while it shakes)
  if (model) {
    items.push({
      id: "rage-body",
      layer: "world",
      replaceActor: "target",
      draw(ctx, project) {
        paintTakeover(ctx, project, clock, model, project({ x: feet.x, y: feet.y, z: 0 }), project(head));
      },
    });
  } else if (shaking) {
    // legacy host during a judder frame: a red anger flash around the target instead of the takeover
    items.push({
      id: "rage-flash",
      layer: "world",
      groundPoint,
      draw(ctx, project) {
        const core = project(hit);
        glowPx(ctx, core.x, core.y, 18, C[4], 0.35);
        glowPx(ctx, core.x, core.y, 8, C[5], 0.25);
      },
    });
  }

  // ---- the anger mark / stress lines / steam / burning eyes (drawn after the actor slot)
  items.push({
    id: "rage-marks",
    layer: "world",
    groundPoint,
    draw(ctx, project) {
      const headP = project(head);
      drawMark(ctx, clock, headP);
      drawStressLines(ctx, clock, headP);
      drawSteam(ctx, clock, headP);
    },
  });

  return items;
}

/** Side-view original player (vendored pixelfx status/rage, MIT) for the horizontal reference canvas. */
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

/** Every design pixel the takeover item paints at time t, in draw order (needs the host projection). */
function paintAt(t, options = {}, project) {
  const clock = phaseTime(t);
  const { feet, head } = resolveWorlds(options, t);
  const snapshot = snapshotAt(t, options);
  if (!snapshot.pixels.length || typeof project !== "function") return [];
  const recorder = recorderCtx();
  paintTakeover(recorder, project, clock, snapshot, project({ x: feet.x, y: feet.y, z: 0 }), project(head));
  return recorder.calls;
}

/** Body pixel colours of the takeover (judder offset applied) — one entry per host character pixel. */
function bodyPaintAt(t, options = {}) {
  const clock = phaseTime(t);
  const snapshot = snapshotAt(t, options);
  if (!snapshot.pixels.length) return [];
  const offset = shakeOffsetAt(clock);
  return snapshot.pixels.map((point) => ({ x: point.x + offset.dx, y: point.y + offset.dy, color: bodyColorOf(point, clock) }));
}

export const debug = Object.freeze({
  timeline: Object.freeze({ duration: DURATION, loopFps: LOOP_FPS, loopFrames: LOOP_FRAMES, lub: LUB, dub: DUB, headLift: HEAD_LIFT }),
  phaseFrame,
  phaseTime,
  pulseAt,
  sinceAt,
  beatAt,
  stampAt,
  shakingAt,
  shakeOffsetAt,
  markAt,
  steamAt,
  embersAt,
  crackRuns,
  snapshotAt,
  resolveWorlds,
  bodyColorOf,
  paintAt,
  bodyPaintAt,
});