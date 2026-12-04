// Sample — pixelfx lightning/charge-up, rebuilt for the fixed-camera oblique pixel prototype.
//
// Side-view original: pixelfx `src/fx/lightning/charge-up.js` at 5294518c (vendored byte-identically under
// ../vendor/pixelfx, MIT; the crest/spark palette and flare recipe come from pixelfx `lightning/_lib.js`, itself
// adapted from Sprite Fusion's energy charge, MIT). Beats kept from the original: sparks streak and arcs whip in
// from all round a crackling core that swells and pulses faster and faster, then the release flashes the body
// white, a ring bursts outward, eight bolts strike every way (the downward ones ground out on the floor), a spray
// of motes/stars flies off, and the last charge crackles bleed away. 2.7 s one-shot, `charge` = 1.6 s.
//
// Oblique rebuild:
//   * the core is a *fixed world point*: `resolveAnchor("target", "hit", RELEASE)` queried at the committed release
//     time 1.6 s, whatever frame is being drawn. Jumping straight to any beat therefore converges the streaks onto
//     exactly the same hand/chest-height world point (the acceptance suite pins this within one design pixel);
//   * the converging streaks are closed-form world spirals: each family loops its own spawn period, starts 26–64
//     world units out at chest height (z), spirals in and lands on the core. Families whose start point is on the
//     far ground side (`y < core.y`) are drawn in the `relativeOrder:-1` item (behind the target sprite); near-side
//     families in the `+1` item (in front). The start angles are rotated by the caster's ground facing, so the
//     vortex follows the eight directions;
//   * the body itself is sampled through `ctx.characterPixels("target", t)` for the "body catches the core's light"
//     pass (and the release white frame, drawn last so the silhouette really turns white). A host without the
//     capability degrades to the pure world charge/burst, no throw;
//   * the release burst is world geometry wherever it has depth: eight struck bolts (zig-zag paths projected from
//     the core, the downward ones clipped to the floor with a ground flash), an expanding floor ring, residual floor
//     charge that keeps a faint stain until `duration`, and the pulse rings / core discs are projected screen-facing
//     light like the original. Everything is hashed from (seed, index, frame) — no cross-frame state.

import { TAU, clamp, ease, normalizeFacing, rand, randRange, sanitizeSeed, smooth } from "../lib/math.mjs";
import { disc, glowPx, groundDisc, groundRing, linePx, projectWorld, px, ringPx, sparkle } from "../lib/pixel.mjs";
import { anchorOf } from "../lib/scene.mjs";
import { createSideViewPlayer } from "../lib/refplayer.mjs";
import * as original from "../vendor/pixelfx/src/fx/lightning/charge-up.js";

export const id = "charge-up";
export const name = "蓄力电光";
export const referenceEffectId = "pixelfx:lightning/charge-up";
export const duration = 2.7;
export const loop = false;
export const defaultSeed = 4; // upstream `options.seed`
export const description =
  "受击者胸口高度聚起一团噼啪作响的电核：光条从四周世界空间螺旋汇聚（远侧在角色身后、近侧在身前），脉冲环越缩越快；1.6s 释放时角色全身白闪、光环炸开、八道闪电向八方劈出（向下的落地炸出地面电环），余电与地面焦痕慢慢褪去，2.7s 收尾。";

export const keyframes = Object.freeze([
  { t: 0.14, label: "起手：光条开始汇聚" },
  { t: 0.62, label: "汇聚加速 / 电核成形" },
  { t: 1.18, label: "蓄力顶点 / 电核最大" },
  { t: 1.6, label: "释放：白闪 + 爆发" },
  { t: 1.78, label: "闪电劈出 / 地面电环" },
  { t: 2.18, label: "余电噼啪" },
  { t: 2.68, label: "余波收尾" },
]);

// ---- timeline (seconds; mirrors the upstream effect) ---------------------------------------------
const CLEAR = duration; // 2.7 s one-shot
const RELEASE = 1.6; // upstream `options.charge` = 1.6: the core blows open
const FLASH_HOLD = 0.07; // the whole body is a white silhouette for the first two frames
const BURST_LIFE = 0.45; // the expanding release ring
const ACTOR = "target"; // upstream actor 2 = the scene's target
const CORE_HOOK = "hit"; // the core sits at hand/chest height (world z), not at the feet
const CORE_FALLBACK = Object.freeze({ x: 82, y: -30, z: 13.2 });
const FEET_FALLBACK = Object.freeze({ x: 82, y: -30, z: 0 });

// ---- palette (pixelfx `lightning/_lib.js` VOLT / PLASMA, MIT) ------------------------------------
const RAMP = Object.freeze(["#120a33", "#2a1b78", "#4630c0", "#5a62f0", "#58a6ff", "#9ed8ff", "#e4f6ff", "#ffffff"]);
const SPARK = Object.freeze(["#ffffff", "#c8f8ff", "#7ff3ff", "#1ab8e6"]);
const WHITE = "#ffffff";
const BK = Object.freeze([1, 0.7, 0.95, 0.5, 0.8, 0.35]); // upstream bolt flicker alphas (6 struck frames)

// ---- charge geometry -----------------------------------------------------------------------------
const STREAK_FAMILIES = 30;
const SPIRAL_TURNS = 0.55; // how far round the core a streak winds on its way in
const RING_BEATS = 6; // pulse rings that fall inward during the charge
const BOLTS = 8; // the release strikes every way (upstream)
const BOLT_FRAMES = BK.length;
const EMBERS = 9; // residual charge motes that live past the release

const facingAngleOf = (options = {}) => {
  const facing = normalizeFacing(options.facing);
  return Math.atan2(facing.y, facing.x);
};

/** Clamped effect time + the upstream charge level `k` and its square `e`. */
export function chargeAt(t) {
  const time = clamp(Number.isFinite(t) ? t : 0, 0, CLEAR);
  const k = clamp(time / RELEASE);
  return { time, k, e: k * k, released: time >= RELEASE };
}

/** The fixed world point the streaks converge on: the target hit (hand/chest height) anchor at RELEASE. */
export function coreWorldOf(options = {}) {
  return anchorOf(options.resolveAnchor, ACTOR, CORE_HOOK, RELEASE, CORE_FALLBACK);
}

/** The target feet anchor at RELEASE (the ground layer / burst ring centre). */
export function feetWorldOf(options = {}) {
  return anchorOf(options.resolveAnchor, ACTOR, "feet", RELEASE, FEET_FALLBACK);
}

/** Sustained pulse phase of the core: frequency 1.5 + 11 e^2 cycles/s, integrated in closed form. */
export function pulsePhaseAt(t) {
  const time = clamp(Number.isFinite(t) ? t : 0, 0, CLEAR);
  return 1.5 * time + (11 * Math.pow(time, 5)) / (5 * Math.pow(RELEASE, 4));
}

/** Beat times of the falling pulse rings: the instants pulsePhaseAt(t) crosses an integer. */
const RING_BEAT_TIMES = (() => {
  const out = [];
  const phase = (time) => 1.5 * time + (11 * Math.pow(time, 5)) / (5 * Math.pow(RELEASE, 4));
  for (let beat = 1; beat <= RING_BEATS; beat += 1) {
    let lo = 0;
    let hi = RELEASE;
    for (let step = 0; step < 42; step += 1) {
      const mid = (lo + hi) / 2;
      if (phase(mid) < beat) lo = mid;
      else hi = mid;
    }
    out.push((lo + hi) / 2);
  }
  return Object.freeze(out);
})();

// ---- converging streaks --------------------------------------------------------------------------

/** One streak family's fixed (seed-only) parameters: its spawn period, spiral and visibility gate. */
export function streakFamily(seed, i) {
  const S = sanitizeSeed(seed, defaultSeed);
  const life = randRange(S, i, 2, 0.18, 0.3); // spawn period == lifetime: one generation per family
  return Object.freeze({
    i,
    life,
    offset: rand(S, i, 1) * life,
    theta0: rand(S, i, 3) * TAU,
    dist: randRange(S, i, 4, 26, 64),
    height: randRange(S, i, 5, -10, 9),
    turn: (rand(S, i, 6) < 0.5 ? -1 : 1) * randRange(S, i, 7, 0.35, 0.8),
    gate: 0.05 + 0.78 * rand(S, i, 8), // the vortex thickens as the charge builds
    depth: randRange(S, i, 9, 0.75, 0.95),
    hot: i % 3 === 0,
  });
}

export function streakFamilies(seed) {
  const S = sanitizeSeed(seed, defaultSeed);
  return Array.from({ length: STREAK_FAMILIES }, (_, i) => streakFamily(S, i));
}

/**
 * The visible streaks at time t: world-space head/tail points on the spiral, each assigned to the far (`near:false`,
 * drawn before the target) or near (`near:true`, drawn after it) side by the sign of its start ground-y offset.
 */
/**
 * One point of a streak family's world spiral: q = 0 is the far spawning point, q = 1 lands on the core (the
 * remaining 0.4 world units are inside the core's own hot disc, i.e. < 1 design pixel once projected).
 */
export function streakPoint(fam, core, base, k, q) {
  const radius = fam.dist * (1 - 0.55 * k) * (1 - q) + 0.4;
  const theta = fam.theta0 + base + fam.turn * q;
  return {
    x: core.x + Math.cos(theta) * radius,
    y: core.y + Math.sin(theta) * radius * fam.depth,
    z: core.z + fam.height * (1 - q) * (1 - 0.4 * k),
  };
}

/** One streak family's world head point for the telemetry/test hooks (see `streakPoint`). */
export function streakPointAt(familyIndex, q, options = {}) {
  const seed = sanitizeSeed(options.seed, defaultSeed);
  const fam = streakFamily(seed, familyIndex);
  const core = coreWorldOf(options);
  const base = facingAngleOf(options);
  return { family: fam, core, head: streakPoint(fam, core, base, clamp(options.k ?? 1, 0, 1), clamp(q, 0, 1)) };
}

export function streakStatesAt(t, options = {}) {
  const seed = sanitizeSeed(options.seed, defaultSeed);
  const { time, k } = chargeAt(t);
  const core = coreWorldOf(options);
  const base = facingAngleOf(options);
  const states = [];
  for (const fam of streakFamilies(seed)) {
    if (k < fam.gate) continue;
    const age = (((time - fam.offset) % fam.life) + fam.life) % fam.life;
    const u = age / fam.life; // 0 = just spawned far out, 1 = reaching the core
    const q = ease.inQuad(u);
    const startTheta = fam.theta0 + base;
    const near = Math.sin(startTheta) >= 0;
    states.push({
      i: fam.i,
      near,
      u,
      q,
      head: streakPoint(fam, core, base, k, q),
      tail: streakPoint(fam, core, base, k, Math.max(0, q - 0.22)),
      color: fam.hot ? RAMP[6] : RAMP[5],
      hot: fam.hot,
    });
  }
  return { time, k, core, states };
}

/** The falling pulse rings that shrink into the core on every beat. */
export function ringStatesAt(t) {
  const { time, k } = chargeAt(t);
  const out = [];
  for (const beat of RING_BEAT_TIMES) {
    const age = time - beat;
    if (age < 0 || age > 0.22) continue;
    const u = age / 0.22;
    out.push({
      beat,
      u,
      radius: Math.max(1, (4 + 14 * (1 - ease.inQuad(u)) * (0.5 + k)) * (0.9 + 0.2 * k)),
      color: u > 0.6 ? RAMP[6] : RAMP[4],
      alpha: 0.4 + 0.6 * u,
    });
  }
  return out;
}

// ---- release burst -------------------------------------------------------------------------------

/**
 * The eight release bolts. Each is struck along a *screen-space* direction from the core; the world endpoint is the
 * point whose projection lands there, with the downward bolts clipped to the floor (z = 0) so they ground out.
 * `near` splits them over the two actor layers; `ba` is the struck 30 Hz frame (0..5) and `alpha` its flicker.
 */
export function boltStatesAt(t, options = {}) {
  const seed = sanitizeSeed(options.seed, defaultSeed);
  const { time, released } = chargeAt(t);
  const core = coreWorldOf(options);
  const out = [];
  for (let i = 0; i < BOLTS; i += 1) {
    const angle = (i / BOLTS) * TAU + randRange(seed, i, 21, -0.25, 0.25);
    const length = randRange(seed, i, 23, 44, 72);
    const t0 = RELEASE + randRange(seed, i, 25, 0, 0.05);
    const dx = Math.cos(angle) * length;
    const dy = Math.sin(angle) * length;
    // clip the downward bolts on the floor plane: the screen distance from the core down to its ground point
    const downToFloor = core.z * 0.85;
    const f = dy > 0 && dy > downToFloor ? downToFloor / dy : 1;
    const end = {
      x: core.x + dx * f,
      y: core.y,
      z: dy > 0 ? Math.max(0, core.z - (dy * f) / 0.85) : core.z + -dy / 0.85,
    };
    const ba = Math.floor((time - t0) * 30 + 1e-4);
    const visible = released && time >= t0 && ba >= 0 && ba < BOLT_FRAMES;
    out.push({
      i,
      near: i % 2 === 1,
      t0,
      ba,
      visible,
      alpha: visible ? BK[ba] : 0,
      start: { x: core.x, y: core.y, z: core.z },
      end,
      grounded: end.z <= 0.001,
      angle,
    });
  }
  return out;
}

/** Residual charge motes that outlive the burst on the floor (they keep the one-shot tail populated). */
export function emberStatesAt(t, options = {}) {
  const seed = sanitizeSeed(options.seed, defaultSeed);
  const { time, released } = chargeAt(t);
  const out = [];
  for (let i = 0; i < EMBERS; i += 1) {
    const life = 1.15 + rand(seed, i, 41) * 0.2;
    const age = time - RELEASE;
    if (!released || age < 0 || age > life) continue;
    out.push({ i, age, life, remaining: 1 - age / life });
  }
  return out;
}

// ---- body pixels (charge edge light + the release white frame) ------------------------------------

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
    pixels.push({ x, y, color: typeof point.color === "string" && point.color ? point.color : RAMP[6] });
  }
  return pixels.length ? { source: "characterPixels", pixels } : null;
}

/** The target's visible body pixels at effect time t (fallback marker when the host lacks the capability). */
export function bodySnapshotAt(t, options = {}) {
  const capability = options.characterPixels;
  if (typeof capability !== "function") return { source: "fallback", pixels: [] };
  const { time } = chargeAt(t);
  try {
    return normalizeSnapshot(capability(ACTOR, time)) ?? { source: "fallback", pixels: [] };
  } catch {
    return { source: "fallback", pixels: [] };
  }
}

// ---- deterministic jagged bolt path in design space ----------------------------------------------

export function boltPoints(seed, boltIndex, frame, ax, ay, bx, by, jag = 0.28) {
  const S = sanitizeSeed(seed, defaultSeed);
  const length = Math.hypot(bx - ax, by - ay) || 1;
  let pts = [
    [ax, ay],
    [bx, by],
  ];
  let offset = length * jag;
  let round = 0;
  while (pts.length < 2 + length / 3 && round < 8) {
    const next = [pts[0]];
    for (let i = 0; i < pts.length - 1; i += 1) {
      const [x0, y0] = pts[i];
      const [x1, y1] = pts[i + 1];
      const len = Math.hypot(x1 - x0, y1 - y0) || 1;
      const swing = randRange(S, boltIndex * 31 + i, 29 + round, -offset, offset);
      next.push([(x0 + x1) / 2 - ((y1 - y0) / len) * swing, (y0 + y1) / 2 + ((x1 - x0) / len) * swing]);
      next.push([x1, y1]);
    }
    pts = next;
    offset *= 0.52;
    round += 1;
  }
  return pts;
}

// ---- drawing: streaks / rings / core -------------------------------------------------------------

function drawStreaks(ctx, project, states, near) {
  for (const streak of states) {
    if (streak.near !== near) continue;
    const head = projectWorld(project, streak.head);
    const tail = projectWorld(project, streak.tail);
    linePx(ctx, tail.x, tail.y, head.x, head.y, streak.color, 0.75);
    px(ctx, head.x, head.y, streak.hot ? RAMP[7] : SPARK[1], 0.95);
    if (streak.q > 0.72) px(ctx, tail.x, tail.y, RAMP[4], 0.6);
  }
}

function drawBackGlow(ctx, project, t, core, k) {
  const fade = t < RELEASE ? k * k : 1 - smooth(RELEASE, RELEASE + 0.5, t);
  if (fade <= 0.02) return;
  const cs = projectWorld(project, core);
  glowPx(ctx, cs.x, cs.y, 34, RAMP[3], 0.26 * fade);
  glowPx(ctx, cs.x, cs.y, 17 + 8 * k, RAMP[2], (0.14 + 0.1 * k) * fade);
}

function drawChargeRings(ctx, t, coreScreen) {
  for (const ring of ringStatesAt(t)) {
    ringPx(ctx, coreScreen.x, coreScreen.y, ring.radius, ring.color, ring.alpha);
    if (ring.radius > 7) ringPx(ctx, coreScreen.x, coreScreen.y, ring.radius * 0.72, RAMP[3], ring.alpha * 0.5);
  }
}

/** The swelling core: layered discs + a racing skin spark + the pulse; drawn AFTER the body edge light. */
function drawCore(ctx, project, t, core) {
  const { time, k, e } = chargeAt(t);
  const pr = 0.5 + 0.5 * Math.sin(pulsePhaseAt(time) * TAU);
  const cs = projectWorld(project, core);
  const r = 1.2 + 6.5 * e + pr * (0.5 + 1.2 * k);
  // the halo first, so the hot white centre of the core is the top paint at the anchor pixel
  glowPx(ctx, cs.x, cs.y, 12 + 30 * k, RAMP[4], 0.3 + 0.4 * k);
  glowPx(ctx, cs.x, cs.y, 6 + 6 * k, RAMP[6], 0.22 + 0.28 * k);
  disc(ctx, cs.x, cs.y, r + 1.3, RAMP[2], 0.9);
  disc(ctx, cs.x, cs.y, r, RAMP[4], 0.95);
  disc(ctx, cs.x - r * 0.12, cs.y - r * 0.12, r * 0.7, RAMP[5], 1);
  // arcs racing round the core skin (before the white pupil, so the anchor pixel stays pure white)
  if (r > 3) {
    for (const side of [0, Math.PI]) {
      for (let a = 0; a < 1.3; a += 0.12) {
        const ang = time * 10 + side + a;
        const rr = r * (0.62 + 0.1 * Math.sin(a * 3));
        px(ctx, cs.x + Math.cos(ang) * rr, cs.y + Math.sin(ang) * rr, a < 0.5 ? WHITE : RAMP[6], 0.9);
      }
    }
  }
  disc(ctx, cs.x, cs.y, Math.max(0, r * 0.38), WHITE, 1);
}

/** Body edge light during the charge / the full white release frame. */
function drawBodyOverlay(ctx, t, snapshot, coreScreen) {
  if (!snapshot.pixels.length) return;
  const { time, k, e } = chargeAt(t);
  if (time >= RELEASE) {
    const age = time - RELEASE;
    if (age >= FLASH_HOLD) return;
    // the caster flashed white: the first frame is a pure white silhouette, the next an electric white
    const color = age < FLASH_HOLD / 2 ? WHITE : RAMP[6];
    for (const point of snapshot.pixels) px(ctx, point.x, point.y, color, 1);
    return;
  }
  if (e <= 0.08) return;
  for (const point of snapshot.pixels) {
    const d = Math.hypot(point.x - coreScreen.x, point.y - coreScreen.y);
    if (d < 6 + 10 * k) px(ctx, point.x, point.y, d < 4 + 6 * k && e > 0.4 ? RAMP[6] : RAMP[4], 1);
  }
}

// ---- drawing: the release ------------------------------------------------------------------------

/** A screen-facing shock ring, clipped above the floor line (an energy ring sunk into the ground is hidden). */
function ringAboveFloor(ctx, cx, cy, radius, color, alpha, floorY) {
  if (alpha <= 0 || radius < 1) return;
  const n = Math.max(24, Math.ceil(radius * 2.2));
  let prev = null;
  for (let i = 0; i <= n; i += 1) {
    const angle = (i / n) * TAU;
    const point = { x: Math.round(cx + Math.cos(angle) * radius), y: Math.round(cy + Math.sin(angle) * radius) };
    const visible = point.y <= floorY;
    if (prev && visible) linePx(ctx, prev.x, prev.y, point.x, point.y, color, alpha);
    prev = visible ? point : null;
  }
}

function drawFlash(ctx, t, coreScreen, floorY) {
  const age = chargeAt(t).time - RELEASE;
  if (age < 0) return;
  if (age < 0.22) {
    const q = age / 0.22;
    disc(ctx, coreScreen.x, coreScreen.y, Math.max(0, 12 * (1 - q * 2.5) + 1.5), WHITE, 1);
    const arm = 44 * Math.pow(1 - q, 1.4);
    if (arm > 1) {
      sparkle(ctx, coreScreen.x, coreScreen.y, Math.max(1, Math.round(arm * 0.42)), WHITE, RAMP[6], 0.9 * (1 - q));
      linePx(ctx, coreScreen.x - arm, coreScreen.y, coreScreen.x + arm, coreScreen.y, RAMP[6], 0.5 * (1 - q));
      linePx(ctx, coreScreen.x, coreScreen.y - arm * 0.7, coreScreen.x, coreScreen.y + arm * 0.7, RAMP[6], 0.35 * (1 - q));
    }
    glowPx(ctx, coreScreen.x, coreScreen.y, 36, RAMP[4], 0.6 * (1 - q));
  }
  if (age < BURST_LIFE) {
    const q = age / BURST_LIFE;
    ringAboveFloor(ctx, coreScreen.x, coreScreen.y, 7 + 34 * ease.outCubic(q), q < 0.25 ? WHITE : RAMP[5], 1 - q, floorY);
    ringAboveFloor(ctx, coreScreen.x, coreScreen.y, 5 + 20 * ease.outCubic(Math.min(1, q * 1.3)), RAMP[4], 0.8 - q, floorY);
    glowPx(ctx, coreScreen.x, coreScreen.y, 22 * (1 - q), RAMP[3], 0.4 * (1 - q) * (1 - q));
  }
  // last crackles bleeding off the core
  if (age > 0.15 && age < 0.5) {
    const strength = 0.8 * (1 - (age - 0.15) / 0.35) + 0.15;
    const salt = 10 + Math.floor(age * 30);
    const a = rand(defaultSeed, salt, 71) * TAU;
    const l = randRange(defaultSeed, salt, 73, 5, 10);
    linePx(ctx, coreScreen.x, coreScreen.y, coreScreen.x + Math.cos(a) * l, coreScreen.y + Math.sin(a) * l, RAMP[6], strength);
  }
}

function drawBoltPaths(ctx, project, t, bolts, seed) {
  for (const bolt of bolts) {
    if (!bolt.visible) continue;
    const start = projectWorld(project, bolt.start);
    const end = projectWorld(project, bolt.end);
    const pts = boltPoints(seed, bolt.i, bolt.ba, start.x, start.y, end.x, end.y);
    const color = bolt.ba === 0 ? WHITE : bolt.ba === 1 || bolt.ba === 2 ? RAMP[6] : RAMP[5];
    for (let i = 0; i < pts.length - 1; i += 1) {
      linePx(ctx, pts[i][0], pts[i][1], pts[i + 1][0], pts[i + 1][1], RAMP[2], 0.9 * bolt.alpha);
    }
    for (let i = 0; i < pts.length - 1; i += 1) {
      linePx(ctx, pts[i][0] + 0.4, pts[i][1], pts[i + 1][0] + 0.4, pts[i + 1][1], color, bolt.alpha);
    }
    if (bolt.grounded) {
      glowPx(ctx, end.x, end.y, 8, RAMP[5], 0.6 * bolt.alpha);
      px(ctx, end.x, end.y, WHITE, bolt.alpha);
    }
  }
}

/** The spray of motes / stars thrown outward with the burst (upstream P.MOTE / P.STAR), drawn once (front). */
function drawBurstSpray(ctx, t, coreScreen, seed) {
  const age = chargeAt(t).time - RELEASE;
  if (age < 0 || age > 0.6) return;
  for (let i = 0; i < 26; i += 1) {
    const life = randRange(seed, i, 51, 0.25, 0.6);
    if (age > life) continue;
    const angle = rand(seed, i, 53) * TAU;
    const speed = randRange(seed, i, 55, 90, 230);
    const x = coreScreen.x + Math.cos(angle) * speed * age;
    const y = coreScreen.y + Math.sin(angle) * speed * age * 0.7 - 25 * age + 60 * age * age;
    const u = age / life;
    px(ctx, x, y, u < 0.4 ? WHITE : u < 0.75 ? RAMP[6] : RAMP[5], 1 - u * u);
  }
}

function drawEmbers(ctx, project, t, feet, seed) {
  for (const ember of emberStatesAt(t, { seed })) {
    const angle = rand(seed, ember.i, 43) * TAU;
    const radius = randRange(seed, ember.i, 45, 4, 20);
    const lift = ember.age * randRange(seed, ember.i, 47, 6, 16);
    const p = projectWorld(project, {
      x: feet.x + Math.cos(angle) * radius,
      y: feet.y + Math.sin(angle) * radius * 0.8,
      z: lift + 1,
    });
    px(ctx, p.x, p.y, ember.remaining > 0.5 ? RAMP[6] : RAMP[5], Math.max(0.02, ember.remaining * 0.9));
    if (ember.i % 3 === 0) glowPx(ctx, p.x, p.y, 3, RAMP[4], 0.14 * ember.remaining);
  }
}

// ---- drawing: the floor --------------------------------------------------------------------------

function drawGround(ctx, project, t, feet, seed) {
  const { time, k, released } = chargeAt(t);
  const age = time - RELEASE;
  const footP = projectWorld(project, { x: feet.x, y: feet.y, z: 0 });
  // the charge pulls a pool of light onto the floor; the pool keeps a stain after the burst
  const stain = smooth(1.6, 2.1, time);
  if (!released) {
    groundDisc(ctx, project, feet, 13 + 12 * k, {
      step: 2,
      alphaAt: (u) => (0.08 + 0.24 * k * k) * (1 - u * 0.75),
      colorAt: (u) => (u < 0.4 ? RAMP[2] : u < 0.75 ? RAMP[3] : RAMP[4]),
    });
    groundRing(ctx, project, feet, { radius: 10 + 17 * k, color: RAMP[4], alpha: 0.25 + 0.35 * k, segments: 48 });
  } else {
    const q = clamp(age / BURST_LIFE);
    if (q < 1) {
      groundRing(ctx, project, feet, {
        radius: 6 + 26 * ease.outCubic(q),
        color: q < 0.3 ? WHITE : RAMP[5],
        alpha: 1 - q,
        segments: 64,
      });
      groundRing(ctx, project, feet, { radius: 4 + 16 * ease.outCubic(Math.min(1, q * 1.3)), color: RAMP[3], alpha: 0.7 - q * 0.6, segments: 40 });
    }
    if (stain > 0) {
      groundDisc(ctx, project, feet, 16, {
        step: 2,
        alphaAt: (u) => 0.1 * stain * (1 - u * 0.7),
        colorAt: (u) => (u < 0.5 ? RAMP[1] : RAMP[0]),
      });
      // glowing embers of the charge still crackling in the stain
      for (let i = 0; i < 10; i += 1) {
        const a = rand(seed, i, 61) * TAU;
        const r = randRange(seed, i, 63, 2, 13);
        const p = projectWorld(project, { x: feet.x + Math.cos(a) * r, y: feet.y + Math.sin(a) * r * 0.8, z: 0.3 });
        const flick = 0.45 + 0.55 * Math.sin(time * 9 + i * 1.7);
        px(ctx, p.x, p.y, flick > 0.6 ? RAMP[5] : RAMP[3], 0.35 + 0.3 * flick);
      }
    }
  }
  // always keep a faint crackling ring on the foot print so the one-shot tail never empties
  groundRing(ctx, project, feet, { radius: 12, color: RAMP[2], alpha: 0.1 + 0.05 * Math.sin(time * 7), segments: 40 });
  glowPx(ctx, footP.x, footP.y, 18, RAMP[3], released ? 0.05 + 0.06 * stain : 0.08 + 0.16 * k);
}

// ---- sample contract -----------------------------------------------------------------------------

/**
 * @param {number} t effect-local seconds
 * @param {{seed?:number, facing?:{x:number,y:number}, resolveAnchor?:Function, characterPixels?:Function}} [options]
 * @returns {import("../lib/host.mjs").ObliqueItem[]}
 */
export function frameAt(t, options = {}) {
  const { time } = chargeAt(t);
  if (time >= CLEAR) return [];
  const seed = sanitizeSeed(options.seed, defaultSeed);
  const core = coreWorldOf(options);
  const feet = feetWorldOf(options);
  const streakState = streakStatesAt(time, { ...options, seed });
  const bolts = boltStatesAt(time, { ...options, seed });
  const snapshot = bodySnapshotAt(time, options);
  const groundPoint = { x: feet.x, y: feet.y };
  const context = { seed, time, core, feet, streakState, bolts, snapshot };

  return [
    {
      id: "charge-up-ground",
      layer: "ground",
      groundPoint,
      coreWorld: { ...core },
      feetWorld: { ...feet },
      draw(ctx, project) {
        drawGround(ctx, project, context.time, context.feet, context.seed);
      },
    },
    {
      // far half of the vortex: streaks on the far ground side are drawn before the target sprite
      id: "charge-up-back",
      layer: "world",
      groundPoint,
      actor: ACTOR,
      relativeOrder: -1,
      coreWorld: { ...core },
      draw(ctx, project) {
        const { time: frameTime, core: frameCore, streakState: streaks, bolts: frameBolts, seed: frameSeed } = context;
        const charge = chargeAt(frameTime);
        drawBackGlow(ctx, project, frameTime, frameCore, charge.k);
        if (!charge.released) drawStreaks(ctx, project, streaks.states, false);
        else drawBoltPaths(ctx, project, frameTime, frameBolts.filter((bolt) => !bolt.near && bolt.visible), frameSeed);
      },
    },
    {
      // near half: streaks, pulse rings, the core and the whole release read in front of the target
      id: "charge-up-front",
      layer: "world",
      groundPoint,
      actor: ACTOR,
      relativeOrder: 1,
      coreWorld: { ...core },
      draw(ctx, project) {
        const { time: frameTime, streakState: streaks, bolts: frameBolts, snapshot: frameSnapshot, seed: frameSeed } = context;
        const charge = chargeAt(frameTime);
        const coreScreen = projectWorld(project, context.core);
        if (!charge.released) {
          // the body catches the core's light along its near edge (drawn first, so the hot core stays on top)
          drawBodyOverlay(ctx, frameTime, frameSnapshot, coreScreen);
          drawChargeRings(ctx, frameTime, coreScreen);
          drawStreaks(ctx, project, streaks.states, true);
          drawCore(ctx, project, frameTime, context.core);
        } else {
          const floorY = projectWorld(project, { x: context.feet.x, y: context.feet.y, z: 0 }).y;
          drawFlash(ctx, frameTime, coreScreen, floorY);
          drawBoltPaths(ctx, project, frameTime, frameBolts.filter((bolt) => bolt.near && bolt.visible), frameSeed);
          drawBurstSpray(ctx, frameTime, coreScreen, frameSeed);
          drawEmbers(ctx, project, frameTime, context.feet, frameSeed);
          // the white release frame is painted last so the silhouette really reads as a white flash
          drawBodyOverlay(ctx, frameTime, frameSnapshot, coreScreen);
        }
      },
    },
  ];
}

/** Side-view original player (vendored pixelfx charge-up, MIT) for the horizontal reference canvas. */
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

export const debug = Object.freeze({
  timeline: Object.freeze({
    duration: CLEAR,
    release: RELEASE,
    flashHold: FLASH_HOLD,
    burstLife: BURST_LIFE,
    coreActor: ACTOR,
    coreHook: CORE_HOOK,
    streakFamilies: STREAK_FAMILIES,
    ringBeats: RING_BEATS,
    ringBeatTimes: RING_BEAT_TIMES,
    bolts: BOLTS,
    boltFrames: BOLT_FRAMES,
    spiralTurns: SPIRAL_TURNS,
    embers: EMBERS,
  }),
  chargeAt,
  pulsePhaseAt,
  coreWorldOf,
  feetWorldOf,
  streakFamily,
  streakFamilies,
  streakPoint,
  streakPointAt,
  streakStatesAt,
  ringStatesAt,
  boltStatesAt,
  emberStatesAt,
  bodySnapshotAt,
  boltPoints,
  /** Core in world space + its projection (the anchor-accuracy assertion); `screen` needs a `project` arg. */
  coreAt(t, options = {}, project = null) {
    const core = coreWorldOf(options);
    return { world: core, screen: typeof project === "function" ? project(core) : null, release: RELEASE };
  },
  /** The design pixel the core lands on: the fixed hit-anchor projection rounded to the pixel grid. */
  corePixelAt(t, options = {}, project) {
    const info = debug.coreAt(t, options, project);
    return info.screen ? { x: Math.round(info.screen.x), y: Math.round(info.screen.y) } : null;
  },
});