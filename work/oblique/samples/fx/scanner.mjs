// Sample — Pixelfx scifi/scanner, rebuilt for the fixed-camera oblique pixel prototype.
//
// Side-view original: pixelfx `src/fx/scifi/scanner.js` at 5294518c (vendored + PROVENANCE.md). Beats kept:
// brackets snap onto the hero, a scan line sweeps head to toe leaving a cooling outline, and a readout counts up
// to OK before it all lets go — a seamless 3.2 s loop.
//
// Oblique rebuild: the HUD is anchored to the target's chest (hit hook) at loop-local time, but drawn on the
// **screen layer** at native 1x pixel size — brackets, the sweeping scan line, the cooling outline and the 3x5
// readout panel are screen-fixed graphics around the projected world point (C10), so the HUD keeps its native
// size and screen anchor while the target's body sits in the world depth order. The scan line is a vertical
// screen-space sweep of the bracket box; the count-up resolves to "OK" before the brackets let go.

import {
  clamp,
  ease,
  fitPalette,
  glowPx,
  lightHalo,
  loopClock,
  mixHex,
  pixelText,
  propSite,
  px,
  rand,
  rect,
  sanitizeSeed,
  seg,
  TAU,
  worldItem,
} from "./_g3.mjs";
import { createSideViewPlayer } from "../lib/refplayer.mjs";
import * as original from "../vendor/pixelfx/src/fx/scifi/scanner.js";

export const id = "scanner";
export const name = "扫描仪";
export const referenceEffectId = "pixelfx:scifi/scanner";
export const duration = 3.2;
export const loop = true;
export const defaultSeed = 6;
export const description = "目标胸口的扫描 HUD：四角括号合拢锁定、扫描线从上到下扫过并留下冷却轮廓，右侧读数从计数升到 OK 后整个 HUD 松开，3.2s 无缝循环。";

export const keyframes = Object.freeze([
  { t: 0.3, label: "括号合拢锁定" },
  { t: 0.9, label: "扫描线开始下扫" },
  { t: 1.7, label: "扫过胸口" },
  { t: 2.3, label: "读数计数上升" },
  { t: 2.8, label: "显示 OK" },
  { t: 3.1, label: "HUD 松开" },
]);

const DUR = duration;
const BOX_W = 26; // native HUD width in design px (screen-fixed)
const BOX_H = 30;
const BUBBLE_Z = 13; // the hit hook is at chest height
const SITE_OFFSET = Object.freeze({ x: 20, y: -6 });

export function scannerSiteOf(resolveAnchor) {
  return propSite(resolveAnchor, SITE_OFFSET, { x: -70, y: 34, z: 0 });
}

/** The target chest anchor at loop-local time (periodic HUD anchor). */
export function anchorAt(resolveAnchor, t) {
  const tt = loopClock(t, DUR).time;
  let p = null;
  try {
    p = typeof resolveAnchor === "function" ? resolveAnchor("target", "hit", tt) : null;
  } catch {
    p = null;
  }
  if (p && Number.isFinite(p.x) && Number.isFinite(p.y)) return { x: p.x, y: p.y, z: Number.isFinite(p.z) ? p.z : BUBBLE_Z };
  return { x: 82, y: -30, z: BUBBLE_Z };
}

/** HUD state at a loop phase: bracket snap, scan position (0 top .. 1 bottom or null), readout, alpha. */
export function hudAt(phase) {
  const lock = ease.outCubic(seg(phase, 0.06, 0.3));
  const release = 1 - ease.inQuad(seg(phase, 0.84, 0.96));
  const scanning = phase >= 0.26 && phase < 0.78;
  const scanK = scanning ? seg(phase, 0.26, 0.72) : null;
  const progress = clamp((phase - 0.3) / 0.52);
  const text = phase >= 0.76 ? "OK" : String(Math.floor(progress * 100)).padStart(3, "0");
  const alpha = clamp(Math.min(lock, release)) * (phase < 0.05 || phase > 0.97 ? 0 : 1);
  return { lock, release, scanning, scanK, progress, text, alpha };
}

const PALETTE_DEFAULT = ["#04121c", "#0a2838", "#124a5c", "#1e7888", "#32a8b0", "#68d8d8", "#b8f8f0", "#ffffff"];

const TABLE_CACHE = new Map();
function tablesFor(seed) {
  let tables = TABLE_CACHE.get(seed);
  if (tables) return tables;
  const C = fitPalette(Array.isArray(original.meta.options?.palette) ? original.meta.options.palette : PALETTE_DEFAULT, 8);
  tables = { seed, C, GLOW: mixHex(C[5], "#ffffff", 0.3), jitter: (rand(seed, 4, 4) - 0.5) * 1.6, blink: rand(seed, 5, 5) * TAU };
  TABLE_CACHE.set(seed, tables);
  return tables;
}

/** Bracket geometry in screen space around a projected point (native px, constant size). */
export function bracketAt(phase, centre) {
  const { lock, alpha } = hudAt(phase);
  const pad = 10 * (1 - lock);
  const hw = BOX_W / 2 + pad;
  const hh = BOX_H / 2 + pad;
  const x0 = Math.round(centre.x - hw);
  const x1 = Math.round(centre.x + hw);
  const y0 = Math.round(centre.y - hh);
  const y1 = Math.round(centre.y + hh);
  return { x0, x1, y0, y1, alpha };
}

function drawHud(ctx, project, site, phase, table, anchor) {
  const { C, GLOW } = table;
  const centre = project(anchor);
  centre.x += table.jitter;
  const hud = hudAt(phase);
  if (hud.alpha <= 0.02) {
    // idle: a small pulsing crosshair keeps the HUD anchored and alive between sweeps
    const a = 0.3 + 0.2 * Math.sin(phase * TAU * 4 + table.blink);
    px(ctx, centre.x, centre.y, table.C[4], a);
    px(ctx, centre.x - 2, centre.y, table.C[3], a * 0.6);
    px(ctx, centre.x + 2, centre.y, table.C[3], a * 0.6);
    px(ctx, centre.x, centre.y - 2, table.C[3], a * 0.6);
    px(ctx, centre.x, centre.y + 2, table.C[3], a * 0.6);
    return;
  }
  const box = bracketAt(phase, centre);
  const a = hud.alpha;
  // the four corner brackets (fixed 6 px arms, native size)
  const arm = 6;
  for (const [x, y] of [[box.x0, box.y0], [box.x1, box.y0], [box.x0, box.y1], [box.x1, box.y1]]) {
    const dx = x === box.x0 ? 1 : -1;
    const dy = y === box.y0 ? 1 : -1;
    for (let i = 0; i <= arm; i++) {
      px(ctx, x + dx * i, y, C[7], a);
      px(ctx, x, y + dy * i, C[7], a);
    }
  }
  // the cooling outline swept so far by the scan line
  if (hud.scanK !== null) {
    const scanY = Math.round(box.y0 + (box.y1 - box.y0) * hud.scanK);
    for (let x = box.x0; x <= box.x1; x += 1) {
      px(ctx, x, scanY, C[7], a);
      px(ctx, x, scanY + 1, C[5], a * 0.6);
    }
    for (let y = box.y0; y <= scanY; y += 1) {
      px(ctx, box.x0, y, C[5], a * 0.55);
      px(ctx, box.x1, y, C[5], a * 0.55);
    }
    // a hot scan glow that travels with the line
    for (let x = box.x0 + 2; x <= box.x1 - 2; x += 2) px(ctx, x, scanY - 1, C[6], a * 0.8);
  }
  // the readout panel to the right: native 3x5 text, no projection
  const panelX = box.x1 + 8;
  const panelY = box.y0 + 4;
  rect(ctx, panelX, panelY, 22, 13, C[1], a * 0.7);
  for (let x = 0; x < 22; x++) px(ctx, panelX + x, panelY, C[3], a * 0.8);
  pixelText(ctx, hud.text, panelX + 4, panelY + 4, { color: hud.text === "OK" ? C[7] : C[5], alpha: a, scale: 1 });
  // the bar under the text fills as the scan progresses
  const bar = Math.round(18 * hud.progress);
  for (let x = 0; x < bar; x++) px(ctx, panelX + 2 + x, panelY + 11, C[6], a * 0.9);
  // the target body outline glow, world-anchored (behind the screen HUD)
  const bodyTop = project({ x: anchor.x, y: anchor.y, z: anchor.z - 8 });
  const bodyBottom = project({ x: anchor.x, y: anchor.y, z: 1 });
  for (let y = bodyTop.y; y <= bodyBottom.y; y += 2) {
    px(ctx, bodyTop.x - BOX_W * 0.32, y, C[4], a * 0.16);
    px(ctx, bodyTop.x + BOX_W * 0.32, y, C[4], a * 0.16);
  }
  glowPx(ctx, centre.x, centre.y, 6, GLOW, 0.15 * a);
}

function drawLight(ctx, project, site, phase, table, anchor) {
  const hud = hudAt(phase);
  lightHalo(ctx, project, { x: anchor.x, y: anchor.y, z: anchor.z }, 10, table.GLOW, 0.1 + 0.12 * hud.alpha);
}

export function frameAt(t, options = {}) {
  const clock = loopClock(t, DUR);
  const seed = sanitizeSeed(options.seed, defaultSeed);
  const table = tablesFor(seed);
  const site = scannerSiteOf(options.resolveAnchor);
  const anchor = anchorAt(options.resolveAnchor, clock.time);
  const groundPoint = { x: site.x, y: site.y };
  const phase = clock.phase;
  return [
    worldItem("scanner-glow", { x: anchor.x, y: anchor.y }, (ctx, project) => drawLight(ctx, project, site, phase, table, anchor)),
    {
      id: "scanner-hud",
      layer: "screen",
      draw(ctx, project) {
        drawHud(ctx, project, site, phase, table, anchor);
      },
    },
  ];
}

export function createReferencePlayer({ canvas, seed = defaultSeed, scale = 1 } = {}) {
  return createSideViewPlayer({ canvas, module: original, id: referenceEffectId, seed, scale, background: "none" });
}

export const debug = Object.freeze({
  timeline: Object.freeze({ duration: DUR, loop: true, boxW: BOX_W, boxH: BOX_H, bubbleZ: BUBBLE_Z, siteOffset: SITE_OFFSET }),
  scannerSiteOf,
  anchorAt,
  hudAt,
  bracketAt,
  tablesFor,
});