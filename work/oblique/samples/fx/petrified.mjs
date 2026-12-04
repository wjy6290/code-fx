// Sample — pixelfx status/petrified, rebuilt for the fixed-camera oblique pixel prototype.
//
// Side-view original: pixelfx `src/fx/status/petrified.js` at 5294518c (vendored byte-identically under
// ../vendor/pixelfx, MIT — see PROVENANCE.md). Beats kept from the original (`act.onBody`, `actor: 2`, 3.8 s
// one-shot, `actorAlpha = (t) => (t < CREEP ? 1 : 0)`): grey creeps up from the feet behind a crackling edge that
// spits grit and dust, the statue holds while the odd pebble drops, cracks run through it from the chest, the
// statue shudders, flashes white and bursts into tumbling chunks / grit / pale skin flakes / dust, and the dust
// settles over the rubble. 3.8 s one-shot.
//
// Oblique rebuild:
//   * the victim is the built-in `target`. Before CREEP (0.95 s) the host still draws the sprite
//     (`actorAlpha = 1`), and a `actor: "target", relativeOrder: +1` overlay paints the creeping stone exactly
//     over the *current* body pixels — the same live `ctx.characterPixels("target", t)` snapshot the host uses to
//     draw the sprite, so the stone front matches the breathing pose pixel for pixel (upstream also overdraws the
//     stand-in with the stone and only hides it once the front is complete);
//   * from CREEP on the takeover is mandatory (upstream hides the pawn forever): one `replaceActor: "target"`
//     item draws the statue from the *committed* CREEP-time pose (the stone cracks the pose in place), paints the
//     actor's own shadow, the running cracks, the pre-shatter shudder/white frame and — after SHATTER — the
//     fading shadow. The committed pose equals the last live overlay pose, so the takeover has no visual jump;
//   * the burst is real world geometry: 18 tumbling chunks each get their own world item + ground point + z arc
//     (they sort against the pillar and the other actor and fall back to the floor), plus a grit/flake/dust column
//     and the shatter light; the floor keeps a growing rubble pile and dust ring to the end;
//   * fallback host (no `characterPixels`): no takeover — a stone dust/grit aura around the target plus the
//     rubble floor carry the effect (`debug.snapshotOf(...).source === "fallback"`), one-shot tail included.

import { TAU, clamp, luma, rand, randRange, sanitizeSeed, smooth } from "../lib/math.mjs";
import { ellipseFill, glowPx, groundDisc, groundRing, linePx, pixel, px, sparkle, style } from "../lib/pixel.mjs";
import { anchorOf } from "../lib/scene.mjs";
import { createSideViewPlayer } from "../lib/refplayer.mjs";
import * as original from "../vendor/pixelfx/src/fx/status/petrified.js";

export const id = "petrified";
export const name = "石化";
export const referenceEffectId = "pixelfx:status/petrified";
export const duration = 3.8;
export const loop = false;
export const defaultSeed = 3; // upstream options.seed = 3
export const description =
  "目标被石化：前段角色仍正常显示，石灰色的石化前沿从脚底沿身体爬升（边缘迸出碎石与灰雾，此时尚未接管角色精灵）；0.95s 整尊石化定格并由 replaceActor 接管换皮，1.75s 起裂纹自胸口扩散、碎石剥落，2.2s 白闪后炸成带 z 弧线的翻滚石块、碎屑与尘雾，最后碎屑落地、尘雾与地面碎石堆留在原地。3.8s 一次性。";

export const keyframes = Object.freeze([
  { t: 0.28, label: "石纹爬过小腿（角色仍正常）" },
  { t: 0.62, label: "石化爬过腰部" },
  { t: 0.95, label: "整尊石化定格（接管角色精灵）" },
  { t: 1.5, label: "雕像静置 / 碎石剥落" },
  { t: 1.95, label: "裂纹扩散" },
  { t: 2.2, label: "白闪 / 崩碎" },
  { t: 3.35, label: "碎石落地 / 尘雾沉降" },
]);

// ---- timeline (seconds; mirrors the upstream effect) ---------------------------------------------
const CREEP = 0.95; // stone front reaches the crown; the stand-in disappears
const CRACK = 1.75; // cracks start running through the statue
const SHATTER = 2.2; // the statue bursts
const CLEAR = duration;
/** The statue pose is committed here (the statue must not breathe after it has set). */
const SNAPSHOT_T = CREEP;

// ---- palette (upstream pixelfx status/petrified default ramp, MIT) -------------------------------
const RAMP = Object.freeze(["#16141c", "#2a2733", "#433f4d", "#5f5a6a", "#7d7889", "#a29dab", "#cdc8d2", "#f0edf3"]);
const WHITE = "#ffffff";
const SHADOW = "#0a0b10";
const DUST = RAMP[3];
const CHUNK_COUNT = 18;
const GRIT_COUNT = 40;
const FLAKE_COUNT = 16;
const PEBBLE_COUNT = 10;
const GRAVITY = 260;

const TARGET_FEET_FALLBACK = Object.freeze({ x: 82, y: -30, z: 0 });
const TARGET_HIT_FALLBACK = Object.freeze({ x: 82, y: -30, z: 13.2 });

// ---- the host's character-pixel snapshot -------------------------------------------------------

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
    pixels.push({ x, y, color: typeof point.color === "string" && point.color ? point.color : RAMP[4] });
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
    time: Number.isFinite(snapshot.time) ? snapshot.time : SNAPSHOT_T,
    pixels,
    bounds: { minX, minY, maxX, maxY, width: maxX - minX + 1, height: maxY - minY + 1 },
  };
}

/** Target body pixels at a given time; a host without the capability returns a fallback marker. */
export function snapshotAt(time, options = {}) {
  const capability = options.characterPixels;
  if (typeof capability === "function") {
    try {
      const snapshot = normalizeSnapshot(capability("target", Number.isFinite(time) ? time : SNAPSHOT_T));
      if (snapshot) return snapshot;
    } catch {
      /* unknown actor / missing capability falls through to the fallback */
    }
  }
  return Object.freeze({ source: "fallback", actorId: "target", time, pixels: Object.freeze([]), bounds: null });
}

const committedCache = new WeakMap();
/** The committed statue body frame (queried once per capability at SNAPSHOT_T). */
export function snapshotOf(options = {}) {
  const capability = options.characterPixels;
  if (typeof capability === "function") {
    let cache = committedCache.get(capability);
    if (!cache) committedCache.set(capability, (cache = new Map()));
    const seed = sanitizeSeed(options.seed, defaultSeed);
    if (cache.has(seed)) return cache.get(seed);
    const snapshot = snapshotAt(SNAPSHOT_T, options);
    cache.set(seed, snapshot);
    return snapshot;
  }
  return Object.freeze({ source: "fallback", actorId: "target", time: SNAPSHOT_T, pixels: Object.freeze([]), bounds: null });
}

// ---- stone shading ------------------------------------------------------------------------------

/** Grey ramp entry for one body pixel (upstream: tone from luma + 2-D mottle, lit on the top-left rim). */
function stoneIndexOf(color, x, y, cell, seed) {
  const tone = clamp((luma(color) - 0.06) / 0.78);
  const mottle = rand(seed, x, y * 7 + 3) * 2 - 1;
  let index = 1 + Math.round(tone * 4.6 + mottle * 1.1);
  if (!cell.has(`${x - 1},${y}`) || !cell.has(`${x},${y - 1}`)) index += 1;
  else if (!cell.has(`${x + 1},${y}`) || !cell.has(`${x},${y + 1}`)) index -= 1;
  return clamp(index, 1, 6);
}

const meanOf = (values) => values.reduce((sum, value) => sum + value, 0) / Math.max(1, values.length);

/**
 * Build the statue model from one committed body frame: per-pixel stone colour, body-relative height `up`
 * (0 at the feet, 1 at the crown), rim flags and the crack walks that will run through it from the chest.
 */
export function buildStatue(options = {}) {
  const snapshot = snapshotOf(options);
  if (!snapshot.pixels.length) return null;
  const seed = sanitizeSeed(options.seed, defaultSeed);
  const { minX, minY, maxX, maxY, width, height } = snapshot.bounds;
  const spanY = Math.max(1, height - 1);
  const cell = new Set(snapshot.pixels.map((point) => `${point.x},${point.y}`));
  const pixels = snapshot.pixels.map((point, index) => {
    const up = (maxY - point.y) / spanY;
    return {
      index,
      x: point.x,
      y: point.y,
      up,
      original: point.color,
      stone: RAMP[stoneIndexOf(point.color, point.x, point.y, cell, seed)],
      litTop: !cell.has(`${point.x - 1},${point.y}`) || !cell.has(`${point.x},${point.y - 1}`),
      litBottom: !cell.has(`${point.x + 1},${point.y}`) || !cell.has(`${point.x},${point.y + 1}`),
    };
  });
  const chest = {
    x: minX + Math.round(width * 0.55),
    y: minY + Math.round(height * 0.42),
  };
  const cracks = buildCracks({ cell, seed, chest, minX, minY, maxX, maxY });
  return {
    source: snapshot.source,
    snapshotTime: SNAPSHOT_T,
    seed,
    bounds: { ...snapshot.bounds },
    pixels,
    cell,
    chest,
    cracks,
  };
}

/** Seven random walks from the chest through the body, with one level of branching (upstream crack generator). */
function buildCracks({ cell, seed, chest, minX, minY, maxX, maxY }) {
  const walks = [];
  const walk = (startX, startY, angle, steps, salt) => {
    let x = startX;
    let y = startY;
    let ang = angle;
    const points = [{ x, y }];
    for (let s = 0; s < steps; s += 1) {
      ang += randRange(seed, salt * 131 + s, 11, -0.55, 0.55);
      const len = randRange(seed, salt * 137 + s, 13, 1.4, 2.4);
      x += Math.cos(ang) * len;
      y += Math.sin(ang) * len;
      const px0 = Math.floor(x);
      const py0 = Math.floor(y);
      if (!cell.has(`${px0},${py0}`)) break;
      points.push({ x: px0, y: py0 });
      if (points.length > 3 && walks.length < 16 && rand(seed, salt * 139 + s, 17) < 0.14) {
        walk(x, y, ang + (rand(seed, salt * 149 + s, 19) < 0.5 ? -1 : 1) * randRange(seed, salt * 151 + s, 23, 0.6, 1.2), Math.floor(steps / 2), salt * 17 + s + 1);
      }
    }
    walks.push(points);
  };
  for (let i = 0; i < 7; i += 1) {
    walk(chest.x, chest.y, (i / 7) * TAU + randRange(seed, i, 29, -0.3, 0.3), 14, i + 1);
  }
  return walks
    .filter((points) => points.length > 2)
    .map((points) => {
      let length = 0;
      for (let i = 1; i < points.length; i += 1) length += Math.hypot(points[i].x - points[i - 1].x, points[i].y - points[i - 1].y);
      return { points, length };
    });
}

// ---- the creeping front --------------------------------------------------------------------------

/** How far up the body the stone has crept: 0 at the feet .. 1.2 past the crown; stutters as it climbs. */
export function levelAt(t) {
  const time = Number.isFinite(t) ? t : 0;
  if (time >= CREEP) return 1.2;
  const base = 1.2 * smooth(0, CREEP, time);
  const stutter = 0.025 * Math.sin((Math.max(0, time) / CREEP) * TAU * 3);
  return clamp(base + stutter, 0, 1.2);
}

/** The ragged stone front for one column (upstream: level + 2-D fBm jitter). */
export function frontAt(t, x, options = {}) {
  const seed = sanitizeSeed(options.seed, defaultSeed);
  const jag = 0.06 * (rand(seed, Math.round(x * 0.4) + 4096, 31) * 2 - 1);
  return levelAt(t) + jag;
}

/** Whether a body pixel has turned to stone already (`d = front - up > 0`, like the upstream test). */
export const stoneDepthAt = (t, pixelModel, options) => frontAt(t, pixelModel.x, options) - pixelModel.up;

// ---- chunk / grit / dust closed-form motion ------------------------------------------------------

/**
 * State of one burst chunk at time t (world position, z arc with one soft bounce, landing + life).
 * The spawn point is back-projected from the body pixel it breaks off the statue: the sprite's design-space
 * foot is the centre-bottom of the committed body bounds, so no host projection is needed here (the affine
 * oblique projection is uniform, x offset = design x offset, height = (footY - pixelY) / 0.85).
 */
export function chunkStateAt(index, statue, t, options = {}) {
  if (!statue || !statue.bounds) return null;
  const seed = sanitizeSeed(options.seed, defaultSeed);
  const age = t - SHATTER;
  const life = randRange(seed, index, 61, 1.1, 1.5);
  if (age < 0 || age > life) return null;
  const { minX, maxX, maxY } = statue.bounds;
  const footPx = { x: (minX + maxX) / 2, y: maxY };
  const bodyPixel = statue.pixels[Math.floor(rand(seed, index, 63) * statue.pixels.length) % statue.pixels.length];
  const ox = bodyPixel.x - footPx.x;
  const oz = clamp((footPx.y - bodyPixel.y) / 0.85, 2, 26);
  const anchor = options.feet ?? TARGET_FEET_FALLBACK;
  const angle = rand(seed, index, 65) * TAU;
  const speed = randRange(seed, index, 67, 35, 105);
  const vx = Math.cos(angle) * speed * 0.9 + ox * 1.6;
  const vy = Math.sin(angle) * speed * 0.45;
  const z0 = oz + randRange(seed, index, 69, -2, 4);
  const vz = randRange(seed, index, 71, 30, 90);
  const x0 = anchor.x + ox;
  const y0 = anchor.y;
  const tLand1 = (vz + Math.sqrt(Math.max(0, vz * vz + 2 * GRAVITY * (z0 - 0.8)))) / GRAVITY;
  let z;
  let vxNow = vx;
  let vyNow = vy;
  let rest = false;
  let landed = age > tLand1;
  let flight = Math.min(age, tLand1);
  if (age <= tLand1) {
    z = Math.max(0.8, z0 + vz * age - 0.5 * GRAVITY * age * age);
  } else {
    // one soft bounce off the floor, then rest on it
    const bounceVz = vz * 0.3;
    const dt = age - tLand1;
    const bounceLand = (2 * bounceVz) / GRAVITY;
    const bouncet = Math.min(dt, bounceLand);
    z = 0.8 + bounceVz * bouncet - 0.5 * GRAVITY * bouncet * bouncet;
    if (dt >= bounceLand) {
      z = 0.4;
      rest = true;
      vxNow = 0;
      vyNow = 0;
    } else {
      flight = tLand1 + bouncet;
      landed = false;
    }
  }
  const x = x0 + vxNow * flight;
  const y = y0 + vyNow * flight;
  const fade = rest ? clamp((life - age) / 0.3) : 1;
  return {
    index,
    age,
    life,
    x,
    y,
    z,
    groundPoint: { x, y },
    rest,
    landed,
    spin: rand(seed, index, 73) * 4 - 2,
    size: 3 + (index % 2),
    color: RAMP[clamp(1 + Math.floor(rand(seed, index, 75) * 3), 1, 4)],
    alpha: fade,
  };
}

/** State of one flying grit particle at time t (world position + z arc, lands on the floor). */
export function gritStateAt(index, t, options = {}) {
  const seed = sanitizeSeed(options.seed, defaultSeed);
  const anchor = options.feet ?? TARGET_FEET_FALLBACK;
  const age = t - SHATTER;
  const life = randRange(seed, index, 81, 0.9, 1.4);
  if (age < 0 || age > life) return null;
  const angle = rand(seed, index, 83) * TAU;
  const speed = randRange(seed, index, 85, 40, 130);
  const vx = Math.cos(angle) * speed;
  const vy = Math.sin(angle) * speed * 0.45;
  const z0 = randRange(seed, index, 87, 2, 28);
  const vz = randRange(seed, index, 89, -15, 100);
  const flight = Math.min(age, (vz + Math.sqrt(Math.max(0, vz * vz + 2 * GRAVITY * z0))) / GRAVITY);
  const z = Math.max(0.3, z0 + vz * flight - 0.5 * GRAVITY * flight * flight);
  return {
    index,
    age,
    x: anchor.x + Math.cos(angle) * randRange(seed, index, 91, 0, 5) + vx * flight,
    y: anchor.y + Math.sin(angle) * randRange(seed, index, 91, 0, 5) * 0.6 + vy * flight,
    z,
    alpha: age > life - 0.25 ? (life - age) / 0.25 : 1,
    color: index % 6 === 0 ? RAMP[6] : index % 3 === 0 ? RAMP[5] : RAMP[3],
  };
}

/** State of one pale skin flake (tumbling, lighter than the chunks) at time t. */
export function flakeStateAt(index, t, options = {}) {
  const seed = sanitizeSeed(options.seed, defaultSeed);
  const anchor = options.feet ?? TARGET_FEET_FALLBACK;
  const core = options.core ?? TARGET_HIT_FALLBACK;
  const age = t - SHATTER;
  const life = randRange(seed, index, 95, 0.9, 1.4);
  if (age < 0 || age > life) return null;
  const angle = -Math.PI / 2 + randRange(seed, index, 97, -1.4, 1.4);
  const speed = randRange(seed, index, 99, 50, 120);
  const vx = Math.cos(angle) * speed;
  const vy = Math.sin(angle) * speed * 0.8;
  const z0 = randRange(seed, index, 101, 10, 26);
  const flight = Math.min(age, (randRange(seed, index, 103, 0.4, 1) + Math.sqrt(2 * GRAVITY * z0)) / GRAVITY);
  const z = Math.max(0.4, z0 + (-20 + randRange(seed, index, 105, 0, 30)) * flight + vy * 0.1 * flight - 0.5 * GRAVITY * 0.55 * flight * flight);
  return {
    index,
    age,
    x: anchor.x + (core.x - anchor.x) * 0.6 + vx * flight * 0.35,
    y: anchor.y + (core.y - anchor.y) * 0.6 + vy * flight * 0.2,
    z,
    alpha: age > life - 0.25 ? (life - age) / 0.25 : 1,
    color: RAMP[4 + (index % 3)],
  };
}

// ---- drawing: the creeping stone overlay (before CREEP; the sprite is still the host's) ----------

/** Stone-coloured overlay on the *current* body pose: the front, its bright crackling edge and chips. */
export function creepPixelsAt(t, live, options = {}) {
  if (!live || !live.pixels.length) return { pixels: [], front: null, count: 0, minY: null };
  const seed = sanitizeSeed(options.seed, defaultSeed);
  const cell = new Set(live.pixels.map((point) => `${point.x},${point.y}`));
  const spanY = Math.max(1, (live.bounds ? live.bounds.height : 1) - 1);
  const maxY = live.bounds ? live.bounds.maxY : 0;
  const level = levelAt(t);
  const pixels = [];
  let minY = Infinity;
  for (const point of live.pixels) {
    const up = (maxY - point.y) / spanY;
    const front = level + 0.06 * (rand(seed, Math.round(point.x * 0.4) + 4096, 31) * 2 - 1);
    const d = front - up;
    if (d <= 0) continue;
    let color;
    if (d < 0.035) color = rand(seed, point.x, point.y * 13 + Math.floor(t * 24), 3) < 0.5 ? RAMP[7] : RAMP[6];
    else if (d < 0.07) color = RAMP[5];
    else color = RAMP[stoneIndexOf(point.color, point.x, point.y, cell, seed)];
    pixels.push({ x: point.x, y: point.y, d, color });
    if (point.y < minY) minY = point.y;
  }
  return { pixels, front: level, count: pixels.length, minY: pixels.length ? minY : null, total: live.pixels.length };
}

function drawCreepOverlay(ctx, project, t, live, seed, feet) {
  if (!live || !live.pixels.length) return;
  const creep = creepPixelsAt(t, live, { seed });
  const p = project({ x: feet.x, y: feet.y, z: 0 });
  // dust puffs rolling off the crackling edge
  for (let i = 0; i < 16; i += 1) {
    const spawnT = rand(seed, i, 111) * CREEP;
    const age = t - spawnT;
    const life = randRange(seed, i, 113, 0.4, 0.7);
    if (age < 0 || age > life) continue;
    const u = age / life;
    const side = rand(seed, i, 115) < 0.5 ? -1 : 1;
    const baseY = live.bounds.maxY - levelAt(spawnT) * Math.max(1, live.bounds.height - 1);
    const x = live.bounds.minX + randRange(seed, i, 117, 1, live.bounds.width - 2) + side * 12 * age;
    const y = baseY + 1 - age * 6 + randRange(seed, i, 119, -2, 2) * u;
    glowPx(ctx, x, y, 1.6 + 2.4 * u, DUST, 0.3 * (1 - u));
  }
  // chips / grit spat off the front
  for (let i = 0; i < 22; i += 1) {
    const spawnT = rand(seed, i, 121) * CREEP;
    const age = t - spawnT;
    const life = randRange(seed, i, 123, 0.45, 0.85);
    if (age < 0 || age > life) continue;
    const side = rand(seed, i, 125) < 0.5 ? -1 : 1;
    const baseY = live.bounds.maxY - levelAt(spawnT) * Math.max(1, live.bounds.height - 1);
    const x = live.bounds.minX + randRange(seed, i, 127, 1, live.bounds.width - 2);
    const vx = side * randRange(seed, i, 129, 15, 60);
    const vy = -randRange(seed, i, 131, 25, 80);
    const qx = x + vx * age;
    const qy = baseY + vy * age + 0.5 * 300 * age * age;
    px(ctx, qx, qy, i % 3 ? RAMP[5] : WHITE, 1 - age / life);
    if (i % 4 === 0) glowPx(ctx, qx, qy, 2, RAMP[6], 0.18 * (1 - age / life));
  }
  // paint the stone over the live sprite: bulk stone + the bright crackling edge colours (already in the model)
  for (const point of creep.pixels) {
    style(ctx, point.color, 1);
    pixel(ctx, point.x, point.y);
  }
  if (creep.pixels.length) {
    const edge = creep.pixels.filter((point) => point.d < 0.07);
    if (edge.length) {
      const meanY = meanOf(edge.map((point) => point.y));
      glowPx(ctx, live.bounds.minX + live.bounds.width / 2, meanY, 14, RAMP[6], 0.16);
    }
  }
  // stone dust settling round the feet while the stone climbs
  const settled = clamp(t / CREEP);
  for (let i = 0; i < 10; i += 1) {
    const q = project({
      x: feet.x + randRange(seed, i, 133, -9, 9),
      y: feet.y + randRange(seed, i, 135, -6, 6),
      z: 0.4,
    });
    px(ctx, q.x, q.y, i % 3 ? RAMP[4] : RAMP[5], 0.35 * settled);
  }
  glowPx(ctx, p.x, p.y, 14, RAMP[4], 0.14 * settled);
}

// ---- drawing: the statue takeover (from CREEP on; replaceActor: "target") ------------------------

function drawStatueShadow(ctx, project, t, feet) {
  const fade = t >= SHATTER ? 1 - smooth(SHATTER, SHATTER + 0.6, t) : 1;
  if (fade <= 0.02) return;
  const p = project({ x: feet.x, y: feet.y, z: 0 });
  ellipseFill(ctx, p.x, p.y, 8, 3.5, SHADOW, 0.45 * fade);
  ellipseFill(ctx, p.x, p.y, 5, 2, SHADOW, 0.24 * fade);
}

function drawStatue(ctx, project, t, statue, seed, feet) {
  drawStatueShadow(ctx, project, t, feet);
  if (!statue) return;
  if (t >= SHATTER) {
    // the statue is gone; only the shatter light and the settling dust stay in its depth slot
    const age = t - SHATTER;
    const k = clamp(1 - age / 0.45);
    if (k > 0.02) {
      const chest = project({ x: feet.x, y: feet.y, z: 13 });
      glowPx(ctx, chest.x, chest.y - 8, 40, RAMP[6], 0.55 * k);
      glowPx(ctx, chest.x, chest.y - 8, 22, WHITE, 0.4 * k);
      sparkle(ctx, chest.x, chest.y - 10, Math.max(1, Math.round(8 * k)), RAMP[6], RAMP[5], 0.7 * k);
    }
    return;
  }
  const sh = t >= CRACK ? Math.round(Math.sin(t * 90) * Math.min(1, (t - CRACK) / (SHATTER - CRACK)) * 1.2) : 0;
  const white = t > SHATTER - 0.035;
  const k = clamp((t - CRACK) / 0.3);
  const crackPoints = [];
  for (const walk of statue.cracks) {
    const shown = Math.floor(walk.points.length * k);
    for (let i = 0; i < shown; i += 1) {
      const point = walk.points[i];
      crackPoints.push({ x: point.x + sh, y: point.y, fresh: i > shown - 3 });
    }
  }
  for (const point of statue.pixels) {
    style(ctx, white ? WHITE : point.stone, 1);
    pixel(ctx, point.x + sh, point.y);
    // a lit rim catches the light while the stone holds
    if (!white && point.litTop) {
      style(ctx, RAMP[6], 0.35);
      pixel(ctx, point.x + sh, point.y);
    }
  }
  // cracks run through it, fresh tips white (drawn after the statue so they read)
  if (t >= CRACK) {
    for (const point of crackPoints) {
      px(ctx, point.x, point.y, point.fresh ? WHITE : RAMP[0], 1);
      if (!point.fresh) px(ctx, point.x, point.y - 1, RAMP[6], 0.75);
    }
    const chest = project({ x: feet.x, y: feet.y, z: 13 });
    glowPx(ctx, chest.x + sh, chest.y - 6, 12, RAMP[6], 0.22 * k);
    // chips popping off the running cracks
    for (let i = 0; i < 8; i += 1) {
      const spawnT = CRACK + rand(seed, i, 141) * (SHATTER - CRACK);
      const age = t - spawnT;
      const life = randRange(seed, i, 143, 0.5, 0.9);
      if (age < 0 || age > life) continue;
      const point = crackPoints[(i * 7 + Math.floor(t * 30)) % Math.max(1, crackPoints.length)];
      if (!point) continue;
      px(ctx, point.x + (rand(seed, i, 145) < 0.5 ? -1 : 1) * age * 14, point.y - age * 10 + 0.5 * 240 * age * age, i % 2 ? RAMP[5] : RAMP[6], 1 - age / life);
    }
  }
  // pebbles drop off the holding statue
  if (t > CREEP + 0.2 && t < SHATTER) {
    for (let i = 0; i < PEBBLE_COUNT; i += 1) {
      const spawnT = CREEP + 0.2 + rand(seed, i, 151) * (SHATTER - CREEP - 0.45);
      const age = t - spawnT;
      const life = randRange(seed, i, 153, 0.8, 1.2);
      if (age < 0 || age > life) continue;
      const point = statue.pixels[Math.floor(rand(seed, i, 155) * statue.pixels.length) % statue.pixels.length];
      const x = point.x + randRange(seed, i, 157, -3, 3) * age;
      const y = point.y + 0.5 * 260 * age * age;
      px(ctx, x, y, i % 2 ? RAMP[4] : RAMP[5], 1 - age / life);
    }
  }
  // the light pressed out of the stone just before it bursts
  if (t > SHATTER - 0.12) glowPx(ctx, statue.bounds.minX + statue.bounds.width / 2, statue.bounds.minY + statue.bounds.height / 2, 24, RAMP[6], 0.25 + 0.3 * clamp((t - (SHATTER - 0.12)) / 0.12));
}

// ---- drawing: the burst (chunks / grit / flakes / dust, world layer) ------------------------------

function drawChunk(ctx, project, state, options) {
  const p = project({ x: state.x, y: state.y, z: state.z });
  const ground = project({ x: state.x, y: state.y, z: 0 });
  if (state.z > 1) {
    ellipseFill(ctx, ground.x, ground.y, Math.max(1, 2 + state.size * 0.6), 1, SHADOW, 0.22 * state.alpha);
  }
  const s = state.size;
  const sx = Math.round(p.x);
  const sy = Math.round(p.y);
  style(ctx, RAMP[1], state.alpha);
  ctx.fillRect(sx - 1, sy - 1, s, s);
  style(ctx, state.color, state.alpha);
  ctx.fillRect(sx - 1, sy - 1, s - 1, s - 1);
  style(ctx, RAMP[5], state.alpha);
  ctx.fillRect(sx - 1, sy - 1, 1, 1);
  // a pale chipped face tumbling as it flies
  const tumbling = Math.round(Math.sin(state.age * 9 + state.index) * 1.2);
  style(ctx, RAMP[6], state.alpha * 0.8);
  ctx.fillRect(sx + Math.max(0, tumbling), sy + 1, 1, 1);
}

function drawGritAndFlakes(ctx, project, t, seed, feet, core) {
  for (let i = 0; i < GRIT_COUNT; i += 1) {
    const state = gritStateAt(i, t, { seed, feet, core });
    if (!state) continue;
    const p = project({ x: state.x, y: state.y, z: state.z });
    px(ctx, p.x, p.y, state.color, state.alpha);
  }
  for (let i = 0; i < FLAKE_COUNT; i += 1) {
    const state = flakeStateAt(i, t, { seed, feet, core });
    if (!state) continue;
    const p = project({ x: state.x, y: state.y, z: state.z });
    px(ctx, p.x, p.y, state.color, state.alpha);
    px(ctx, p.x + 1, p.y + 1, RAMP[4], state.alpha * 0.7);
  }
}

function drawDust(ctx, project, t, seed, feet, core) {
  const age = t - SHATTER;
  if (age < 0 || age > 1.6) return;
  // rolling floor dust on both sides
  for (let i = 0; i < 14; i += 1) {
    const spawnT = SHATTER + rand(seed, i, 161) * 0.25;
    const a = t - spawnT;
    const life = randRange(seed, i, 163, 0.9, 1.5);
    if (a < 0 || a > life) continue;
    const side = i % 2 ? 1 : -1;
    const x = feet.x + side * (2 + randRange(seed, i, 165, 0, 10) + 30 * a);
    const y = feet.y + randRange(seed, i, 167, -4, 4) + side * 9 * a;
    const z = randRange(seed, i, 169, 0, 4) + 9 * a;
    const p = project({ x, y, z });
    glowPx(ctx, p.x, p.y, 2.5 + 4.5 * a, DUST, 0.2 * (1 - a / life));
  }
  // dust rising from where the body was
  for (let i = 0; i < 7; i += 1) {
    const spawnT = SHATTER + rand(seed, i, 171) * 0.3;
    const a = t - spawnT;
    const life = randRange(seed, i, 173, 1, 1.5);
    if (a < 0 || a > life) continue;
    const p = project({
      x: feet.x + randRange(seed, i, 175, -6, 6) * (1 + a),
      y: feet.y + randRange(seed, i, 177, -3, 3),
      z: randRange(seed, i, 179, 4, 16) + 26 * a,
    });
    glowPx(ctx, p.x, p.y, 3 + 5 * a, DUST, 0.2 * (1 - a / life));
  }
  // the chips that hit hard kick up a little dust
  for (let i = 0; i < CHUNK_COUNT; i += 1) {
    const state = chunkStateAt(i, t, { seed, feet, core });
    if (!state || !state.rest) continue;
    if (state.age > state.life - 0.35) continue;
    const p = project({ x: state.x, y: state.y, z: 1 });
    glowPx(ctx, p.x, p.y, 3, DUST, 0.18 * state.alpha);
  }
}

// ---- drawing: the floor (rubble pile + dust ring, stays to the end) ------------------------------

function drawFloor(ctx, project, t, seed, feet) {
  const p = project({ x: feet.x, y: feet.y, z: 0 });
  const settled = smooth(SHATTER, SHATTER + 0.9, t);
  // the stone dust that settles under the statue, growing as the statue crumbles
  groundDisc(ctx, project, feet, 15, {
    step: 2,
    z: 0.05,
    alphaAt: (u) => 0.1 * (0.4 + 0.6 * settled) * (1 - u * 0.7),
    colorAt: (u, wx, wy) => (rand(seed, Math.round(wx * 2), Math.round(wy * 2), 181) > 0.55 ? RAMP[3] : RAMP[2]),
  });
  groundRing(ctx, project, feet, { radius: 9 + 3 * settled, color: RAMP[4], alpha: 0.22, thickness: 1 });
  // scattered rubble kept on the floor after the burst
  for (let i = 0; i < 22; i += 1) {
    const a = rand(seed, i, 183) * TAU;
    const r = randRange(seed, i, 185, 2, 14);
    const q = project({ x: feet.x + Math.cos(a) * r, y: feet.y + Math.sin(a) * r * 0.8, z: 0.4 });
    const pile = rand(seed, i, 187) < 0.3 + 0.6 * settled;
    if (!pile) continue;
    px(ctx, q.x, q.y, i % 3 === 0 ? RAMP[5] : RAMP[3], 1);
    if (i % 4 === 0) px(ctx, q.x, q.y - 1, RAMP[4], 0.9);
  }
  // warm-ish dust hanging over the rubble in the tail
  const tail = smooth(SHATTER + 0.5, SHATTER + 1.2, t) * (1 - smooth(CLEAR - 0.3, CLEAR, t));
  if (tail > 0.02) {
    for (let i = 0; i < 12; i += 1) {
      const a = rand(seed, i, 191) * TAU;
      const r = randRange(seed, i, 193, 2, 16);
      const q = project({ x: feet.x + Math.cos(a) * r, y: feet.y + Math.sin(a) * r * 0.8, z: 0.6 });
      px(ctx, q.x, q.y, RAMP[4], 0.3 * tail);
    }
    glowPx(ctx, p.x, p.y, 22, RAMP[4], 0.12 * tail);
  }
  // dust still drifting up from the floor right after the burst
  const fresh = smooth(SHATTER, SHATTER + 0.2, t) * (1 - smooth(SHATTER + 0.6, SHATTER + 1.3, t));
  if (fresh > 0.02) glowPx(ctx, p.x, p.y, 30, RAMP[4], 0.16 * fresh);
}

// ---- drawing: legacy-host fallback (no characterPixels) -------------------------------------------

function drawFallback(ctx, project, t, seed, feet, core) {
  const c = project(core);
  // the stone front climbing the invisible body: a light band that rises over [0, CREEP]
  if (t < CREEP) {
    const level = levelAt(t);
    const baseY = c.y + 18 - level * 30;
    glowPx(ctx, c.x, baseY, 18, RAMP[5], 0.25);
    for (let i = 0; i < 16; i += 1) {
      const spawnT = rand(seed, i, 201) * CREEP;
      const age = t - spawnT;
      const life = randRange(seed, i, 203, 0.4, 0.8);
      if (age < 0 || age > life) continue;
      const side = rand(seed, i, 205) < 0.5 ? -1 : 1;
      px(ctx, c.x + side * (4 + 22 * age), baseY + randRange(seed, i, 207, -6, 6) - 20 * age + 120 * age * age, i % 2 ? RAMP[5] : RAMP[6], 1 - age / life);
    }
    for (let i = 0; i < 10; i += 1) {
      const q = project({ x: feet.x + randRange(seed, i, 209, -9, 9), y: feet.y + randRange(seed, i, 211, -6, 6), z: 0.5 });
      px(ctx, q.x, q.y, RAMP[4], 0.4 * (t / CREEP));
    }
    return;
  }
  // from CREEP on, the "statue" is not available: dust swirl / cracks / burst all around the chest anchor
  if (t < SHATTER) {
    const sh = t >= CRACK ? Math.round(Math.sin(t * 90) * Math.min(1, (t - CRACK) / (SHATTER - CRACK)) * 1.2) : 0;
    for (let i = 0; i < 20; i += 1) {
      const a = rand(seed, i, 213) * TAU;
      const r = randRange(seed, i, 215, 4, 13);
      const bob = Math.sin(t * 2 + i) * 1.2;
      px(ctx, c.x + Math.cos(a) * r + sh + bob, c.y + Math.sin(a) * r * 0.7, i % 3 === 0 ? RAMP[5] : RAMP[4], 0.8);
    }
    if (t >= CRACK) {
      const k = clamp((t - CRACK) / 0.3);
      for (let i = 0; i < 6; i += 1) {
        const a = (i / 6) * TAU;
        linePx(ctx, c.x + sh, c.y, c.x + Math.cos(a) * 14 * k + sh, c.y + Math.sin(a) * 9 * k, i === 0 ? WHITE : RAMP[0], 0.9);
      }
    }
    if (t > SHATTER - 0.12) glowPx(ctx, c.x, c.y, 22, RAMP[6], 0.4);
    return;
  }
  // the burst: a stylised chunk/grit spray in design space + dust
  const age = t - SHATTER;
  const k = clamp(1 - age / 0.5);
  if (k > 0.02) {
    glowPx(ctx, c.x, c.y, 36, RAMP[6], 0.5 * k);
    glowPx(ctx, c.x, c.y, 18, WHITE, 0.35 * k);
  }
  for (let i = 0; i < 26; i += 1) {
    const life = randRange(seed, i, 221, 0.8, 1.4);
    if (age > life) continue;
    const a = rand(seed, i, 223) * TAU;
    const speed = randRange(seed, i, 225, 30, 110);
    const x = c.x + Math.cos(a) * speed * age * 0.7;
    const y = c.y + Math.sin(a) * speed * 0.4 * age + 0.5 * 160 * age * age - 20 * age;
    px(ctx, x, y, i % 3 ? RAMP[5] : RAMP[6], 1 - age / life);
  }
}

// ---- sample contract ----------------------------------------------------------------------------

/**
 * @param {number} t effect-local seconds
 * @param {{seed?:number, facing?:{x:number,y:number}, resolveAnchor?:Function, characterPixels?:Function}} [options]
 * @returns {import("../lib/host.mjs").ObliqueItem[]}
 */
export function frameAt(t, options = {}) {
  const time = clamp(Number.isFinite(t) ? t : 0, 0, CLEAR);
  if (time >= CLEAR) return [];
  const seed = sanitizeSeed(options.seed, defaultSeed);
  const resolveAnchor = options.resolveAnchor;
  const feet = anchorOf(resolveAnchor, "target", "feet", time, TARGET_FEET_FALLBACK);
  const core = anchorOf(resolveAnchor, "target", "hit", time, { ...TARGET_HIT_FALLBACK, z: feet.z + 13.2 });
  const groundPoint = { x: feet.x, y: feet.y };
  const capability = options.characterPixels;
  const live = typeof capability === "function" && time < CREEP ? snapshotAt(time, { characterPixels: capability }) : null;
  const statue = time >= CREEP ? buildStatue({ characterPixels: capability, seed }) : null;

  const items = [
    {
      id: "petrified-floor",
      layer: "ground",
      groundPoint,
      draw(ctx, project) {
        drawFloor(ctx, project, time, seed, feet);
      },
    },
  ];

  if (!statue && !live) {
    // legacy host: no body takeover, a stone-dust aura + rubble floor carry the effect
    items.push({
      id: "petrified-aura",
      layer: "world",
      groundPoint,
      draw(ctx, project) {
        drawFallback(ctx, project, time, seed, feet, core);
      },
    });
    return items;
  }

  if (time < CREEP) {
    // still the host's sprite: the stone front + crackling edge are painted over the live body pixels
    items.push({
      id: "petrified-creep",
      layer: "world",
      actor: "target",
      relativeOrder: 1,
      draw(ctx, project) {
        drawCreepOverlay(ctx, project, time, live, seed, feet);
      },
    });
    return items;
  }

  // from CREEP on the stand-in is hidden forever: the takeover item owns the target slot
  items.push({
    id: "petrified-statue",
    layer: "world",
    replaceActor: "target",
    draw(ctx, project) {
      drawStatue(ctx, project, time, statue, seed, feet);
    },
  });

  if (time >= SHATTER) {
    for (let i = 0; i < CHUNK_COUNT; i += 1) {
      const state = chunkStateAt(i, statue, time, { seed, feet });
      if (!state) continue;
      items.push({
        id: `petrified-chunk-${i}`,
        layer: "world",
        groundPoint: { x: state.groundPoint.x, y: state.groundPoint.y },
        draw(ctx, project) {
          drawChunk(ctx, project, state, { seed });
        },
      });
    }
    items.push({
      id: "petrified-grit",
      layer: "world",
      groundPoint,
      draw(ctx, project) {
        drawGritAndFlakes(ctx, project, time, seed, feet, core);
      },
    });
    if (time < SHATTER + 1.6) {
      items.push({
        id: "petrified-dust",
        layer: "world",
        groundPoint,
        draw(ctx, project) {
          drawDust(ctx, project, time, seed, feet, core);
        },
      });
    }
  }

  return items;
}

/** Side-view original player (vendored pixelfx status/petrified, MIT) for the horizontal reference canvas. */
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

// ---- test/telemetry hooks (not part of the sample interface) ------------------------------------

/** Live creep overlay pixels at t (uses the host's current body pose; empty before t=0 or after CREEP). */
function creepAt(t, options = {}) {
  const time = clamp(Number.isFinite(t) ? t : 0, 0, CLEAR);
  const capability = options.characterPixels;
  const live = typeof capability === "function" && time < CREEP ? snapshotAt(time, { characterPixels: capability }) : null;
  if (!live || !live.pixels.length) return { source: "fallback", t: time, pixels: [], count: 0, front: levelAt(time) };
  return { source: live.source, t: time, ...creepPixelsAt(time, live, { seed: sanitizeSeed(options.seed, defaultSeed) }) };
}

/** Statue pixels/cracks the takeover paints at t (committed CREEP pose). */
function statueStateAt(t, options = {}) {
  const statue = buildStatue({ characterPixels: options.characterPixels, seed: sanitizeSeed(options.seed, defaultSeed) });
  const time = clamp(Number.isFinite(t) ? t : 0, 0, CLEAR);
  if (!statue) return { source: "fallback", t: time, pixels: [], cracks: [], white: false };
  const k = clamp((time - CRACK) / 0.3);
  const sh = time >= CRACK ? Math.round(Math.sin(time * 90) * Math.min(1, (time - CRACK) / (SHATTER - CRACK)) * 1.2) : 0;
  const cracks = [];
  for (const walk of statue.cracks) {
    const shown = Math.floor(walk.points.length * k);
    for (let i = 0; i < shown; i += 1) cracks.push({ x: walk.points[i].x + sh, y: walk.points[i].y, fresh: i > shown - 3 });
  }
  return {
    source: statue.source,
    t: time,
    shatter: time >= SHATTER,
    white: time > SHATTER - 0.035 && time < SHATTER,
    shake: sh,
    pixels: statue.pixels.map((point) => ({ x: point.x + sh, y: point.y, up: point.up, stone: point.stone })),
    cracks,
    crackCount: cracks.length,
    chest: statue.chest,
  };
}

/** All live chunks at t (world state: x/y/z, landed/rest, ground point). */
function chunksAt(t, options = {}) {
  const seed = sanitizeSeed(options.seed, defaultSeed);
  const statue = buildStatue({ characterPixels: options.characterPixels, seed });
  const feet = options.feet ?? TARGET_FEET_FALLBACK;
  const out = [];
  for (let i = 0; i < CHUNK_COUNT; i += 1) {
    const state = chunkStateAt(i, statue, t, { seed, feet });
    if (state) out.push(state);
  }
  return out;
}

function gritAt(t, options = {}) {
  const seed = sanitizeSeed(options.seed, defaultSeed);
  const feet = options.feet ?? TARGET_FEET_FALLBACK;
  const out = [];
  for (let i = 0; i < GRIT_COUNT; i += 1) {
    const state = gritStateAt(i, t, { seed, feet, core: options.core ?? TARGET_HIT_FALLBACK });
    if (state) out.push(state);
  }
  return out;
}

function resolveWorlds(options = {}) {
  const resolveAnchor = options.resolveAnchor;
  const feet = anchorOf(resolveAnchor, "target", "feet", SHATTER, TARGET_FEET_FALLBACK);
  const core = anchorOf(resolveAnchor, "target", "hit", SHATTER, { ...TARGET_HIT_FALLBACK, z: feet.z + 13.2 });
  return { feet, core };
}

export const debug = Object.freeze({
  timeline: Object.freeze({
    duration,
    creep: CREEP,
    crack: CRACK,
    shatter: SHATTER,
    snapshotTime: SNAPSHOT_T,
    chunks: CHUNK_COUNT,
    grit: GRIT_COUNT,
    palette: RAMP,
  }),
  snapshotAt,
  snapshotOf,
  buildStatue,
  levelAt,
  frontAt,
  stoneDepthAt,
  chunkStateAt,
  gritStateAt,
  flakeStateAt,
  creepPixelsAt,
  creepAt,
  statueStateAt,
  chunksAt,
  gritAt,
  resolveWorlds,
  /** Does the sample take over the target sprite at time t? (upstream actorAlpha flips at CREEP) */
  takesOverAt(t) {
    const time = Number.isFinite(t) ? t : 0;
    return time >= CREEP && time < CLEAR;
  },
  /** Big-ramp greyness check helper: how grey (max-min channel spread) a painted stone colour is. */
  greyness(hex) {
    const value = Number.parseInt(String(hex).slice(1), 16);
    const r = (value >> 16) & 255;
    const g = (value >> 8) & 255;
    const b = value & 255;
    return Math.max(r, g, b) - Math.min(r, g, b);
  },
});