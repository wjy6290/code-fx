// Sample — Pixelfx arcane/spell-charge, rebuilt for the fixed-camera oblique pixel prototype.
//
// Side-view original: pixelfx `src/fx/arcane/spell-charge.js` at 5294518c (vendored + PROVENANCE.md). Beats kept:
// energy gathers in the caster's hand — streaks and motes spiral in, rings collapse into a swelling orb that
// crackles with arcs, ready to fire — a seamless 1.6 s loop.
//
// Oblique rebuild: direction-sensitive and actor-relative: the gather point is the *live* caster hand anchor at
// loop-local time (periodic), rings collapse toward it as screen-facing billboards at the projected hand, motes
// spiral in from around it in world space, and the orb swells with crackling arcs. The whole effect is drawn on top
// of the hand (relativeOrder +1) so it reads as held in front of the pawn.

import { normalizeFacing } from "../lib/math.mjs";
import {
  boltPath,
  clamp,
  disc,
  drawBolt,
  ellipseRing,
  fitPalette,
  glowPx,
  lightHalo,
  loopClock,
  makeR,
  mixHex,
  propSite,
  px,
  sanitizeSeed,
  TAU,
  worldItem,
} from "./_g3.mjs";
import { createSideViewPlayer } from "../lib/refplayer.mjs";
import * as original from "../vendor/pixelfx/src/fx/arcane/spell-charge.js";

export const id = "spell-charge";
export const name = "法术蓄能";
export const referenceEffectId = "pixelfx:arcane/spell-charge";
export const duration = 1.6;
export const loop = true;
export const defaultSeed = 7;
export const description = "手部法术蓄能：光尘与流线从四周旋入施法者手心，多圈光环向内塌缩，掌心光球越胀越大并噼啪放电，1.6s 无缝循环。";

export const keyframes = Object.freeze([
  { t: 0.2, label: "光尘开始旋入" },
  { t: 0.5, label: "第一圈光环塌缩" },
  { t: 0.86, label: "光球成形" },
  { t: 1.16, label: "电弧噼啪" },
  { t: 1.44, label: "蓄能峰值" },
  { t: 1.56, label: "循环接缝" },
]);

const DUR = duration;
const ORB_R = 4.5;
const SITE_OFFSET = Object.freeze({ x: 20, y: -6 });

export function chargeSiteOf(resolveAnchor) {
  return propSite(resolveAnchor, SITE_OFFSET, { x: -70, y: 34, z: 0 });
}

const PALETTE_DEFAULT = ["#14082a", "#2a1050", "#4a1e88", "#7433c0", "#a05ff0", "#c88cff", "#e8c8ff", "#ffffff"];

const TABLE_CACHE = new Map();
function tablesFor(seed) {
  let tables = TABLE_CACHE.get(seed);
  if (tables) return tables;
  const C = fitPalette(Array.isArray(original.meta.options?.palette) ? original.meta.options.palette : PALETTE_DEFAULT, 8);
  tables = { seed, C, GLOW: mixHex(C[5], "#ffffff", 0.35), motes: motesOf(seed) };
  TABLE_CACHE.set(seed, tables);
  return tables;
}

/** The live hand anchor at loop-local time (periodic): the gather point. */
export function handAt(resolveAnchor, t, facing) {
  const tt = loopClock(t, DUR).time;
  const f = normalizeFacing(facing);
  let p = null;
  try {
    p = typeof resolveAnchor === "function" ? resolveAnchor("caster", "hand", tt) : null;
  } catch {
    p = null;
  }
  if (p && Number.isFinite(p.x) && Number.isFinite(p.y)) return { x: p.x, y: p.y, z: Number.isFinite(p.z) ? p.z : 16 };
  return { x: -70 + f.x * 6, y: 34 + f.y * 6, z: 16 };
}

const MOTE_COUNT = 26;
function motesOf(seed) {
  const out = [];
  for (let i = 0; i < MOTE_COUNT; i++) {
    const r = makeR(seed, i, 100);
    out.push({ i, born: r.next(), life: r.range(0.5, 0.9), a: r.range(0, TAU), r0: r.range(10, 20), lift: r.range(-6, 8), spin: r.range(1.5, 2.5) * r.sign() });
  }
  return out;
}

/** Pure mote state at a loop age: spirals into the hand. */
export function moteAt(mote, age, phase) {
  const k = clamp(age / mote.life, 0, 1);
  const a = mote.a - mote.spin * k * Math.PI * 1.8 + phase * TAU;
  const radius = mote.r0 * (1 - k);
  return { k, x: Math.cos(a) * radius, y: Math.sin(a) * radius * 0.6, z: mote.lift * (1 - k), radius, alpha: Math.min(1, age * 6) * (1 - k) };
}

/** Ring radius factor at a loop phase (rings collapse inward; three staggered rings). */
export function ringAt(i, phase) {
  const k = (((phase * 2 + i / 3) % 1) + 1) % 1;
  return { radius: 13 * (1 - k) + 2, k, alpha: Math.sin(k * Math.PI) };
}

function loopAge(phase, born, life) {
  const age = ((((phase - born) % 1) + 1) % 1) * DUR;
  return age < life ? age : null;
}

/**
 * One crackling arc at loop phase `phase` — pure, loop-periodic state (screen the tip height uses an
 * integer number of vertical wobble cycles per loop, so the tip z closes exactly at phase 0/1; the old
 * `sin(th * 1.7)` accumulated 5.1 cycles per loop and left a ~1.0 design-px tip height jump at the seam).
 */
export function arcStateAt(phase, i, hand, swell, seed) {
  const on = Math.sin(phase * TAU * 4 + i * 2.1) > 0.35;
  const theta = phase * TAU * 3 + i * 2.1;
  const to = {
    x: hand.x + Math.cos(theta) * (6 + 3 * swell),
    y: hand.y + Math.sin(theta) * (4 + 2 * swell),
    z: hand.z + Math.sin(phase * TAU * 5 + i * 3.57) * 4,
  };
  // Perturbation seed / bolt jitter must also be loop-periodic: the modulo keeps salt in 0..13.
  const salt = i * 7 + (Math.round(phase * 14) % 14);
  return { i, on, theta, to, salt, swell, seed };
}

/** Draw only the crackling arcs (separate layer for seam evidence / tests). */
export function drawArcLayer(ctx, project, hand, phase, table, swell) {
  for (let i = 0; i < 3; i += 1) {
    const arc = arcStateAt(phase, i, hand, swell, table.seed);
    if (!arc.on) continue;
    drawBolt(ctx, boltPath(project, hand, arc.to, table.seed, arc.salt, { amp: 1.4, segments: 4, t: phase * DUR }), table.C, { glow: 0.2, alpha: 0.8 });
  }
}

function drawCharge(ctx, project, site, phase, table, hand, facing) {
  const C = table.C;
  const f = normalizeFacing(facing);
  const c = project(hand);
  // the swelling orb: grows through the loop, white-hot heart
  const swell = 0.55 + 0.45 * Math.sin(phase * Math.PI);
  for (let dy = -Math.ceil(ORB_R * swell); dy <= Math.ceil(ORB_R * swell); dy++) {
    const R = ORB_R * swell;
    const half = Math.floor(Math.sqrt(Math.max(0, R * R - dy * dy)));
    for (let dx = -half; dx <= half; dx++) {
      const d = Math.hypot(dx, dy) / R;
      px(ctx, c.x + dx, c.y + dy, d > 0.82 ? C[4] : d > 0.55 ? C[5] : d > 0.3 ? C[6] : "#ffffff", d > 0.55 ? 0.9 : 1);
    }
  }
  glowPx(ctx, c.x, c.y, 10, C[5], 0.4);
  // rings collapsing toward the hand (billboard ellipses)
  for (let i = 0; i < 3; i++) {
    const ring = ringAt(i, phase);
    if (ring.alpha <= 0.03) continue;
    ellipseRing(ctx, c.x, c.y, ring.radius, ring.radius * 0.62, C[5], 0.9 * ring.alpha);
    ellipseRing(ctx, c.x, c.y, ring.radius - 1, (ring.radius - 1) * 0.62, C[4], 0.6 * ring.alpha);
  }
  // motes and streaks spiralling in
  for (const mote of table.motes) {
    const age = loopAge(phase, mote.born, mote.life);
    if (age === null) continue;
    const st = moteAt(mote, age, phase);
    const p = project({ x: hand.x + st.x, y: hand.y + st.y, z: hand.z + st.z });
    px(ctx, p.x, p.y, st.k > 0.6 ? C[6] : C[4], st.alpha);
    if (mote.i % 4 === 0) {
      // a short streak along the spiral
      const q = moteAt(mote, Math.max(0, age - 0.05), phase);
      const qp = project({ x: hand.x + q.x, y: hand.y + q.y, z: hand.z + q.z });
      px(ctx, qp.x, qp.y, C[3], st.alpha * 0.6);
      glowPx(ctx, p.x, p.y, 2.5, C[5], 0.2 * st.alpha);
    }
  }
  // crackling arcs off the orb (separate layer helper: arc tip height uses integer wobble cycles)
  drawArcLayer(ctx, project, hand, phase, table, swell);
  // the hand's own light on the palm
  lightHalo(ctx, project, hand, 8, table.GLOW, 0.28);
  void f;
}

function drawLight(ctx, project, site, phase, table, hand) {
  lightHalo(ctx, project, hand, 14, table.GLOW, 0.2);
  lightHalo(ctx, project, { x: hand.x, y: hand.y, z: 1 }, 12, table.C[4], 0.08);
}

// Opt in to the wrappable loop pose clock (character drawing + hand anchors + effect share t mod duration).
export const scene = Object.freeze({ poseClock: true });

export function frameAt(t, options = {}) {
  const clock = loopClock(t, DUR);
  const seed = sanitizeSeed(options.seed, defaultSeed);
  const table = tablesFor(seed);
  const facing = normalizeFacing(options.facing ?? { x: 1, y: 0 });
  const hand = handAt(options.resolveAnchor, clock.time, facing);
  const site = chargeSiteOf(options.resolveAnchor);
  const phase = clock.phase;
  return [
    worldItem(
      "spell-charge-orb",
      { x: site.x, y: site.y },
      (ctx, project) => drawCharge(ctx, project, site, phase, table, hand, facing),
      { actor: "caster", relativeOrder: 1 },
    ),
    worldItem("spell-charge-light", { x: hand.x, y: hand.y }, (ctx, project) => drawLight(ctx, project, site, phase, table, hand)),
  ];
}

export function createReferencePlayer({ canvas, seed = defaultSeed, scale = 1 } = {}) {
  return createSideViewPlayer({ canvas, module: original, id: referenceEffectId, seed, scale, background: "dark" });
}

export const debug = Object.freeze({
  timeline: Object.freeze({ duration: DUR, loop: true, orbRadius: ORB_R, siteOffset: SITE_OFFSET }),
  chargeSiteOf,
  handAt,
  moteAt,
  ringAt,
  arcStateAt,
  drawArcLayer,
  tablesFor,
  particles: Object.freeze({ motes: MOTE_COUNT }),
});