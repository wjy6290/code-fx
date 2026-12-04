// Sample — Pixelfx arcane/portal, rebuilt for the fixed-camera oblique pixel prototype.
//
// Side-view original: pixelfx `src/fx/arcane/portal.js` at 5294518c (vendored + PROVENANCE.md). Beats kept: an
// upright rift — fibrous spiral arms wind down into the dark, a lit rim wobbles, motes and streaks are pulled in,
// the floor glows — a seamless 2.4 s loop.
//
// Oblique rebuild: the portal is a floating world item at a fixed site: an upright screen-facing rift at world
// height (a portal plane is vertical, so the billboard sits on the projected centre above its floor mark), the
// lit rim is a screen ellipse that wobbles with the loop, spiral arms are logarithmic arcs winding into the dark,
// and motes/streaks are closed-form particles pulled inward. The floor under it glows on the ground plane.

import {
  clamp,
  disc,
  ellipseRing,
  fitPalette,
  glowPx,
  groundDisc,
  groundItem,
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
import * as original from "../vendor/pixelfx/src/fx/arcane/portal.js";

export const id = "portal";
export const name = "传送门";
export const referenceEffectId = "pixelfx:arcane/portal";
export const duration = 2.4;
export const loop = true;
export const defaultSeed = 6;
export const description = "悬浮立起的奥术裂隙：暗色门心外一圈摇晃的亮边，纤维状螺旋臂向中心卷下，光尘与流线被吸入、地面映出紫光，2.4s 无缝循环。";

export const keyframes = Object.freeze([
  { t: 0.28, label: "裂隙张开" },
  { t: 0.7, label: "亮边摇晃" },
  { t: 1.12, label: "螺旋臂卷向中心" },
  { t: 1.6, label: "光尘被吸入" },
  { t: 2.04, label: "地面紫光脉动" },
  { t: 2.34, label: "循环接缝" },
]);

const DUR = duration;
const PORTAL_Z = 24; // centre height of the rift
const PORTAL_RX = 10;
const PORTAL_RY = 14;
const SITE_OFFSET = Object.freeze({ x: 48, y: -4 });

export function portalSiteOf(resolveAnchor) {
  return propSite(resolveAnchor, SITE_OFFSET, { x: -70, y: 34, z: 0 });
}

const PALETTE_DEFAULT = ["#14082a", "#2a1050", "#4a1e88", "#7433c0", "#a05ff0", "#c88cff", "#e8c8ff", "#ffffff"];

const TABLE_CACHE = new Map();
function tablesFor(seed) {
  let tables = TABLE_CACHE.get(seed);
  if (tables) return tables;
  const C = fitPalette(Array.isArray(original.meta.options?.palette) ? original.meta.options.palette : PALETTE_DEFAULT, 8);
  tables = { seed, C, GLOW: mixHex(C[5], "#ffffff", 0.3), motes: motesOf(seed), streaks: streaksOf(seed) };
  TABLE_CACHE.set(seed, tables);
  return tables;
}

/** Rim wobble at a loop phase (screen radius scale factors for the lit rim). */
export function rimAt(phase) {
  return {
    rx: PORTAL_RX * (1 + 0.05 * Math.sin(phase * TAU * 2)),
    ry: PORTAL_RY * (1 + 0.05 * Math.sin(phase * TAU * 2 + 1.3)),
    wobble: Math.sin(phase * TAU * 3) * 0.6,
  };
}

const MOTE_COUNT = 22;
function motesOf(seed) {
  const out = [];
  for (let i = 0; i < MOTE_COUNT; i++) {
    const r = makeR(seed, i, 100);
    out.push({ i, born: r.next(), life: r.range(0.8, 1.4), a: r.range(0, TAU), r0: r.range(14, 26), spin: r.range(1.5, 3) * r.sign(), size: r.chance(0.3) ? 2 : 1 });
  }
  return out;
}

/** Pure mote state at a loop age: pulled inward along a spiral. */
export function moteAt(mote, age, phase) {
  const k = clamp(age / mote.life, 0, 1);
  const a = mote.a + mote.spin * k * Math.PI * 1.6 + phase * TAU;
  const radius = mote.r0 * (1 - k * 0.88);
  return { k, x: Math.cos(a) * radius, y: Math.sin(a) * radius * 0.6, radius, alpha: Math.min(1, age * 4) * (1 - k) };
}

const STREAK_COUNT = 18;
function streaksOf(seed) {
  const out = [];
  for (let i = 0; i < STREAK_COUNT; i++) {
    const r = makeR(seed, i, 200);
    out.push({ i, born: r.next(), life: r.range(0.5, 0.9), a: r.range(0, TAU), r0: r.range(18, 30) });
  }
  return out;
}

function loopAge(phase, born, life) {
  const age = ((((phase - born) % 1) + 1) % 1) * DUR;
  return age < life ? age : null;
}

function drawGround(ctx, project, site, phase, table) {
  const C = table.C;
  const pulse = 0.75 + 0.25 * Math.sin(phase * TAU * 2);
  groundDisc(ctx, project, site, 14, { step: 2, alphaAt: (u) => 0.2 * pulse * (1 - u) * (1 - u), colorAt: () => table.GLOW });
  groundDisc(ctx, project, site, 7, { step: 1.5, alphaAt: (u) => 0.3 * pulse * (1 - u), colorAt: () => C[4] });
  lightHalo(ctx, project, { x: site.x, y: site.y, z: 1 }, 14, C[4], 0.16 * pulse);
}

function drawPortal(ctx, project, site, phase, table) {
  const C = table.C;
  const c = project({ x: site.x, y: site.y, z: PORTAL_Z });
  const rim = rimAt(phase);
  // the dark rift interior
  for (let dy = -Math.ceil(rim.ry); dy <= Math.ceil(rim.ry); dy++) {
    const half = Math.floor(rim.rx * Math.sqrt(Math.max(0, 1 - (dy / rim.ry) ** 2)));
    for (let dx = -half; dx <= half; dx++) {
      if (Math.abs(dx) === half || Math.abs(dy) === Math.ceil(rim.ry)) px(ctx, c.x + dx, c.y + dy, C[5], 0.9);
      else px(ctx, c.x + dx, c.y + dy, C[0], 0.9);
    }
  }
  // the lit rim, wobbling
  ellipseRing(ctx, c.x + rim.wobble, c.y, rim.rx, rim.ry, C[6], 1);
  ellipseRing(ctx, c.x + rim.wobble * 0.5, c.y, rim.rx - 1.5, rim.ry - 1.5, C[4], 0.8);
  // fibrous spiral arms winding down into the dark
  for (let arm = 0; arm < 5; arm++) {
    const base = (arm / 5) * TAU + phase * TAU;
    for (let s = 0; s < 1; s += 0.04) {
      const a = base + s * 4.2;
      const r = 1 - s;
      const x = Math.cos(a) * rim.rx * 0.85 * r;
      const y = Math.sin(a) * rim.ry * 0.85 * r;
      px(ctx, c.x + x, c.y + y, s < 0.4 ? C[5] : s < 0.75 ? C[3] : C[1], 0.55 + 0.35 * (1 - s));
    }
  }
  // the white-hot heart
  disc(ctx, c.x, c.y, 2.2, C[7], 0.9);
  disc(ctx, c.x, c.y, 1.2, "#ffffff", 1);
  glowPx(ctx, c.x, c.y, 8, C[5], 0.35);
  // motes and streaks being pulled in
  for (const mote of table.motes) {
    const age = loopAge(phase, mote.born, mote.life);
    if (age === null) continue;
    const st = moteAt(mote, age, phase);
    const p = project({ x: site.x + st.x, y: site.y + st.y * 0.4, z: PORTAL_Z + st.y });
    px(ctx, p.x, p.y, st.k > 0.6 ? C[6] : C[4], st.alpha);
    if (mote.size > 1) {
      px(ctx, p.x + 1, p.y, C[5], st.alpha * 0.8);
      glowPx(ctx, p.x, p.y, 2.5, C[5], 0.2 * st.alpha);
    }
  }
  for (const streak of table.streaks) {
    const age = loopAge(phase, streak.born, streak.life);
    if (age === null) continue;
    const k = clamp(age / streak.life, 0, 1);
    const a = streak.a + phase * TAU;
    const radius = streak.r0 * (1 - k);
    const p0 = project({ x: site.x + Math.cos(a) * radius, y: site.y + Math.sin(a) * radius * 0.4, z: PORTAL_Z + Math.sin(a) * radius * 0.5 });
    const p1 = project({ x: site.x + Math.cos(a) * (radius - 3), y: site.y + Math.sin(a) * (radius - 3) * 0.4, z: PORTAL_Z + Math.sin(a) * (radius - 3) * 0.5 });
    px(ctx, p0.x, p0.y, C[5], 0.7 * (1 - k));
    px(ctx, p1.x, p1.y, C[6], 0.5 * (1 - k));
  }
}

export function frameAt(t, options = {}) {
  const clock = loopClock(t, DUR);
  const seed = sanitizeSeed(options.seed, defaultSeed);
  const table = tablesFor(seed);
  const site = portalSiteOf(options.resolveAnchor);
  const groundPoint = { x: site.x, y: site.y };
  const phase = clock.phase;
  return [
    groundItem("portal-ground", groundPoint, (ctx, project) => drawGround(ctx, project, site, phase, table)),
    worldItem("portal-rift", groundPoint, (ctx, project) => drawPortal(ctx, project, site, phase, table)),
  ];
}

export function createReferencePlayer({ canvas, seed = defaultSeed, scale = 1 } = {}) {
  return createSideViewPlayer({ canvas, module: original, id: referenceEffectId, seed, scale, background: "dark" });
}

export const debug = Object.freeze({
  timeline: Object.freeze({ duration: DUR, loop: true, portalZ: PORTAL_Z, rx: PORTAL_RX, ry: PORTAL_RY, siteOffset: SITE_OFFSET }),
  portalSiteOf,
  rimAt,
  moteAt,
  tablesFor,
});