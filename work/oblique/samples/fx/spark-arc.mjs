// Sample — Pixelfx lightning/spark-arc, rebuilt for the fixed-camera oblique pixel prototype.
//
// Side-view original: pixelfx `src/fx/lightning/spark-arc.js` at 5294518c (vendored + PROVENANCE.md). Beats
// kept: a climbing arc between two rods — it strikes white at their narrow foot, climbs on rising heat as it
// stretches and bows, sputters and snaps at the top, then strikes again — a seamless 2 s loop.
//
// Oblique rebuild: the two rods are fixed world props standing on the projected floor (world-z columns with
// pointed tips); the arc is a jagged 3D path between their tips whose bottom rises through the loop (heat rising),
// bows out, sputters near the snap and re-strikes at the foot for the next loop. Sparks fall from the arc and land
// on the ground plane.

import {
  boltPath,
  clamp,
  disc,
  drawBolt,
  ease,
  fitPalette,
  glowPx,
  groundDisc,
  groundItem,
  lightHalo,
  loopClock,
  mixHex,
  propSite,
  px,
  sanitizeSeed,
  tabulate,
  TAU,
  worldItem,
} from "./_g3.mjs";
import { createSideViewPlayer } from "../lib/refplayer.mjs";
import * as original from "../vendor/pixelfx/src/fx/lightning/spark-arc.js";

export const id = "spark-arc";
export const name = "火花弧";
export const referenceEffectId = "pixelfx:lightning/spark-arc";
export const duration = 2.0;
export const loop = true;
export const defaultSeed = 3;
export const description = "两根尖铁杆之间爬升的电弧：先在最窄的脚跟处白热起弧，随着热量上升拉长、弯拱、在顶端噼啪断裂，然后重新从低处起弧，2s 无缝循环。";

export const keyframes = Object.freeze([
  { t: 0.12, label: "脚跟白热起弧" },
  { t: 0.5, label: "电弧爬升拉长" },
  { t: 0.96, label: "电弧弯拱" },
  { t: 1.5, label: "顶端噼啪断裂" },
  { t: 1.9, label: "重新起弧" },
]);

const DUR = duration;
const ROD_X = 9; // rods stand ±9 world units from the site
const ROD_H = 18;
const SITE_OFFSET = Object.freeze({ x: 42, y: -4 });

export function arcSiteOf(resolveAnchor) {
  return propSite(resolveAnchor, SITE_OFFSET, { x: -70, y: 34, z: 0 });
}

const PALETTE_DEFAULT = ["#120a2a", "#2a1450", "#4a2280", "#7a3ac0", "#a868e8", "#d0a8ff", "#f0e0ff", "#ffffff"];
const IRON_DEFAULT = ["#0d0b12", "#1e1b26", "#363242", "#5b5566", "#8a8396"];

const TABLE_CACHE = new Map();
function tablesFor(seed) {
  let tables = TABLE_CACHE.get(seed);
  if (tables) return tables;
  const C = fitPalette(Array.isArray(original.meta.options?.palette) ? original.meta.options.palette : PALETTE_DEFAULT, 8);
  tables = {
    seed,
    C,
    IRON: fitPalette(IRON_DEFAULT, 5),
    GLOW: mixHex(C[5], "#ffffff", 0.3),
    sparks: tabulate(seed, 34, 500, (r) => ({ born: r.range(0, 1), life: r.range(0.18, 0.4), side: r.sign(), vx: r.range(6, 20), vz: r.range(-2, 18), size: r.chance(0.3) ? 2 : 1 })),
  };
  TABLE_CACHE.set(seed, tables);
  return tables;
}

/** Arc shape at a loop phase: bottom height, bow and the hot/cold stage (pure, used by the suite). */
export function arcState(phase) {
  const climb = clamp(phase / 0.82, 0, 1);
  const snap = phase > 0.82;
  const bottom = 1.5 + 12 * ease.outCubic(climb);
  const bow = 5 * Math.sin(Math.PI * clamp(phase / 0.95)) * (0.4 + 0.6 * climb);
  const heat = phase < 0.06 ? 1 : snap ? 1 - (phase - 0.82) / 0.18 : 0.7 + 0.3 * Math.cos(phase * TAU * 2);
  return { bottom, top: bottom + 3 + 3 * climb, bow, climb, snap, heat: clamp(heat, 0, 1) };
}

function drawRods(ctx, project, site, phase, table) {
  const { IRON, C } = table;
  for (const side of [-1, 1]) {
    const x = site.x + side * ROD_X;
    for (let z = 0; z <= ROD_H; z += 0.7) {
      const p = project({ x, y: site.y, z });
      px(ctx, p.x - 1, p.y, IRON[0]);
      px(ctx, p.x, p.y, z < ROD_H - 2 ? IRON[2] : IRON[4]);
      px(ctx, p.x + 1, p.y, IRON[1]);
    }
    const base = project({ x, y: site.y, z: 0 });
    for (let i = -3; i <= 3; i++) px(ctx, base.x + i, base.y, IRON[1]);
    const tip = project({ x, y: site.y, z: ROD_H });
    px(ctx, tip.x, tip.y, IRON[4]);
    glowPx(ctx, tip.x, tip.y, 4, C[4], 0.2);
  }
  // a shadow line between the feet
  for (let i = -ROD_X + 2; i < ROD_X - 2; i += 2) {
    const p = project({ x: site.x + i, y: site.y + 1, z: 0 });
    px(ctx, p.x, p.y, "#0b0a10", 0.5);
  }
}

function drawArc(ctx, project, site, phase, table) {
  const { C } = table;
  const st = arcState(phase);
  const from = { x: site.x - ROD_X, y: site.y, z: st.bottom };
  const to = { x: site.x + ROD_X, y: site.y, z: st.top };
  const pts = boltPath(project, from, to, table.seed, Math.round(phase * 12), { amp: 2.2 + st.bow * 0.4, segments: 6, t: phase * DUR });
  // the arc bows toward the camera: offset the middle points in world y before projecting
  if (st.heat > 0.05) {
    const top = pts[pts.length - 1];
    drawBolt(ctx, pts, C.map((c) => mixHex(c, "#ffffff", 0.35 * st.heat)), { glow: 0.2 + 0.2 * st.heat, alpha: 0.55 + 0.45 * st.heat, width: st.heat > 0.6 ? 2 : 1 });
    // white feet where it strikes the rods
    const footA = project(from);
    const footB = project(to);
    const hot = st.heat > 0.55;
    disc(ctx, footA.x, footA.y, hot ? 2.4 : 1.6, "#ffffff", 0.9);
    disc(ctx, footB.x, footB.y, hot ? 2.4 : 1.6, "#ffffff", 0.9);
    glowPx(ctx, footA.x, footA.y, hot ? 8 : 5, C[4], 0.4 * st.heat);
    glowPx(ctx, footB.x, footB.y, hot ? 8 : 5, C[4], 0.4 * st.heat);
    void top;
  }
  // sparks falling from the arc
  for (const spark of table.sparks) {
    const age = ((((phase - spark.born) % 1) + 1) % 1) * DUR;
    if (age >= spark.life) continue;
    const k = 1 - age / spark.life;
    const origin = project({ x: site.x + spark.side * (ROD_X * 0.6), y: site.y, z: st.top - 2 });
    const z = Math.max(0.3, st.top - 2 + spark.vz * age * 0.4 - 0.5 * 60 * age * age);
    const p = project({ x: site.x + spark.side * (ROD_X * 0.6 + spark.vx * age * 0.3), y: site.y, z });
    px(ctx, p.x, p.y, k > 0.5 ? C[6] : C[4], 0.9 * k);
    if (spark.size > 1) px(ctx, p.x, p.y + 1, C[3], 0.6 * k);
    void origin;
  }
  // the snap: a bright flash and a burst of flecks at the top of the arc
  if (st.snap) {
    const k = (phase - 0.82) / 0.18;
    const top = project({ x: site.x, y: site.y, z: st.top });
    glowPx(ctx, top.x, top.y, 10 * (1 - k), "#ffffff", 0.7 * (1 - k));
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * TAU;
      px(ctx, top.x + Math.cos(a) * 4 * k, top.y + Math.sin(a) * 4 * k, C[6], 0.8 * (1 - k));
    }
  }
  // light between the rods
  const mid = project({ x: site.x, y: site.y, z: st.bottom + 3 });
  lightHalo(ctx, project, { x: site.x, y: site.y, z: st.bottom + 3 }, 12, C[4], 0.2 * st.heat);
  glowPx(ctx, mid.x, mid.y, 6, C[5], 0.2 * st.heat);
}

function drawGround(ctx, project, site, phase, table) {
  const C = table.C;
  const st = arcState(phase);
  groundDisc(ctx, project, site, 10, { step: 2, alphaAt: (u) => 0.2 * st.heat * (1 - u), colorAt: () => C[3] });
  lightHalo(ctx, project, { x: site.x, y: site.y, z: 0.5 }, 12, C[3], 0.16 * st.heat);
}

export function frameAt(t, options = {}) {
  const clock = loopClock(t, DUR);
  const seed = sanitizeSeed(options.seed, defaultSeed);
  const table = tablesFor(seed);
  const site = arcSiteOf(options.resolveAnchor);
  const groundPoint = { x: site.x, y: site.y };
  const phase = clock.phase;
  return [
    groundItem("spark-arc-ground", groundPoint, (ctx, project) => drawGround(ctx, project, site, phase, table)),
    worldItem("spark-arc-rods", groundPoint, (ctx, project) => drawRods(ctx, project, site, phase, table)),
    worldItem("spark-arc-arc", groundPoint, (ctx, project) => drawArc(ctx, project, site, phase, table)),
  ];
}

export function createReferencePlayer({ canvas, seed = defaultSeed, scale = 1 } = {}) {
  return createSideViewPlayer({ canvas, module: original, id: referenceEffectId, seed, scale, background: "dark" });
}

export const debug = Object.freeze({
  timeline: Object.freeze({ duration: DUR, loop: true, rodX: ROD_X, rodHeight: ROD_H, siteOffset: SITE_OFFSET }),
  arcSiteOf,
  arcState,
  tablesFor,
  particles: Object.freeze({ sparks: 34 }),
});