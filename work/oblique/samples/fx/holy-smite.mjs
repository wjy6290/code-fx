// Sample — pixelfx moves/holy-smite (upstream 5294518c), rebuilt for the fixed-camera oblique pixel prototype.
//
// Side-view original: pixelfx `src/fx/moves/holy-smite.js`. Beats preserved exactly: the caster raises both hands
// while a glint marks the target, then at 0.47 s (BOLT) a hammer of light drops out of the sky on the target and
// leaves it blanched; one-shot, 2.8 s total (upstream duration kept unchanged). The warning sigil spans the
// upstream mark window 0.10 -> 0.47 s and the light hammer starts falling at 0.40 s.
//
// Oblique rebuild (fixed camera, world coordinates, facing-relative):
//   * the target stays on its built-in scene spot (this is a ranged / instant sky strike — no staging needed), and
//     the warning sigil is drawn on its captured `resolveAnchor("target","feet",0.47)` ground point;
//   * the light pillar is a real world-space vertical beam from the captured hit point up to z = hit.z + 120 — it
//     is authored in world coordinates, so the oblique projection keeps the bottom exactly on the captured chest
//     anchor while the top may leave the frame (the host clips);
//   * the charge follows the *current* caster hand anchor (`resolveAnchor("caster","hand",t)`, both hands raised),
//     so the gathering light tracks the body and rotates with the eight-direction selector; the hit point itself
//     is a fixed-time capture and never chases anything afterwards;
//   * the impact is a white flash + jagged holy star on the captured chest, a floor shock ring / cracks / scorch at
//     the captured feet, a target "blanched" white flash and a light afterglow that fades to the 2.8 s end.
//
// Determinism: pure frame function of (t, seed, facing, resolveAnchor); no module state, hash random only.

import { TAU, clamp, ease, fitPalette, mixHex, normalizeFacing, rand, randRange, sanitizeSeed, seg, smooth } from "../lib/math.mjs";
import {
  beamPx,
  disc,
  ellipseRing,
  glowPx,
  groundDisc,
  groundRing,
  linePx,
  projectWorld,
  px,
  sparkle,
  style,
  worldLine,
} from "../lib/pixel.mjs";
import { anchorOf } from "../lib/scene.mjs";
import { createSideViewPlayer } from "../lib/refplayer.mjs";
import * as original from "../vendor/pixelfx/src/fx/moves/holy-smite.js";

export const id = "holy-smite";
export const name = "圣光制裁";
export const referenceEffectId = "pixelfx:moves/holy-smite";
export const duration = 2.8; // upstream meta.duration, kept unchanged
export const loop = false;
export const defaultSeed = 9;
export const description =
  "双手上举蓄力，0.10~0.47s 目标脚下旋转预警光环逐渐收拢；0.40s 光锤从 z≈120 高处砸下、0.47s 命中受击点：白闪 + 冲击环 + 地裂焦痕 + 目标漂白闪光，余波光尘落到 2.8s。原版 2.8s 时长保留。";

export const keyframes = Object.freeze([
  { t: 0.1, label: "预警光环出现" },
  { t: 0.4, label: "光环收拢 / 光锤开始下落" },
  { t: 0.47, label: "光锤命中（受击点）" },
  { t: 0.6, label: "冲击环扩散 / 光柱余辉" },
  { t: 1.0, label: "地裂冷却" },
  { t: 1.8, label: "光尘飘落" },
  { t: 2.5, label: "余波收尾" },
]);

// ---- timeline (upstream cues, s) ----------------------------------------------------------------
const MARK = 0.1; // warning sigil appears
const HAMMER = 0.4; // light hammer starts falling (upstream mark closes here)
const BOLT = 0.47; // upstream impact beat
const DURATION = 2.8;
const TOP_Z = 120; // world height of the pillar top above the captured hit point

// ---- palettes (upstream holy GOLD ramp) ---------------------------------------------------------
const GOLD = fitPalette(["#3b1d2a", "#7a3a2c", "#c4652e", "#f0a040", "#ffd25e", "#fff0a0", "#fffbe0", "#ffffff"], 8);
const ASH = fitPalette(["#16131c", "#26222f", "#3a3546", "#524c5e", "#6e6878", "#8c8796", "#b6b2c0"], 7);
const DUST = mixHex("#8a8094", "#fff0a0", 0.25);
const SOOT = fitPalette(["#0b0a10", "#16131c", "#241f2d", "#38323f"], 4);
const WARM = mixHex(GOLD[5], "#ffffff", 0.15);
const WHITE = "#ffffff";
const EAST = Object.freeze({ x: 1, y: 0 });

/** Read the ground facing from the host context `{ facing }` (also tolerates a bare unit vector). */
function facingFrom(context) {
  if (context && typeof context === "object") {
    if (context.facing) return normalizeFacing(context.facing);
    if (Number.isFinite(context.x) && Number.isFinite(context.y)) return normalizeFacing(context);
  }
  return EAST;
}

// ---- fallbacks (frameAt without a host resolver still draws a stable frame) ----------------------
// No scene: both actors stay on the built-in spots. The hand fallback reproduces the host's hand formula closely
// enough for a drawable frame; a real host always resolves the actual anchor.
function fallbackAnchor(actor, hook, time, facing) {
  const f = normalizeFacing(facing ?? EAST);
  const right = { x: -f.y, y: f.x };
  const base = actor === "caster" ? { x: -70, y: 34 } : { x: 82, y: -30 };
  const d = actor === "caster" ? f : { x: f.x, y: f.y };
  if (hook === "feet") return { x: base.x, y: base.y, z: 0 };
  if (hook === "hand") {
    return { x: base.x + d.x * 5.7 + right.x * 2.4, y: base.y + d.y * 5.7 + right.y * 2.4, z: 16.9 };
  }
  const breath = 0.9 * Math.sin(time * 1.7);
  return { x: base.x + d.x * 1.2, y: base.y + d.y * 1.2, z: 13.2 + breath };
}
const queryAnchor = (resolveAnchor, actor, hook, time, facing) => anchorOf(resolveAnchor, actor, hook, time, fallbackAnchor(actor, hook, time, facing));

/** The caster's current hand (the charge follows it pre-impact; the hit point is a separate fixed capture). */
export function chargeHand(resolveAnchor, t, facing = EAST) {
  return queryAnchor(resolveAnchor, "caster", "hand", Number.isFinite(t) ? t : 0, facing);
}

/** Everything the smite commits to at the fixed impact time (0.47 s). */
export function castAnchors(resolveAnchor, facing = EAST) {
  const f = normalizeFacing(facing ?? EAST);
  const at = (actor, hook, time) => queryAnchor(resolveAnchor, actor, hook, time, f);
  const hit = at("target", "hit", BOLT);
  const feet = at("target", "feet", BOLT);
  const hand = at("caster", "hand", BOLT);
  return Object.freeze({
    hit: Object.freeze({ ...hit }),
    feet: Object.freeze({ ...feet }),
    handAtBolt: Object.freeze({ ...hand }),
    casterFeet: Object.freeze({ ...at("caster", "feet", BOLT) }),
  });
}

/** The world-space light pillar: bottom exactly on the captured chest, top 120 world units above it. */
export function pillarGeometry(resolveAnchor, facing = EAST) {
  const cap = castAnchors(resolveAnchor, facing);
  const bottom = { x: cap.hit.x, y: cap.hit.y, z: cap.hit.z };
  const top = { x: cap.hit.x, y: cap.hit.y, z: cap.hit.z + TOP_Z };
  return Object.freeze({ bottom, top, height: TOP_Z, groundPoint: { x: cap.feet.x, y: cap.feet.y } });
}

/** Radius of the closing warning ring at time t (26 -> 8 over [0.10, 0.40], held until the bolt). */
export function markRadius(t) {
  const time = Number.isFinite(t) ? t : 0;
  if (time < MARK) return 26;
  if (time >= HAMMER) return 8;
  return 26 - 18 * ease.inOutCubic(seg(time, MARK, HAMMER));
}

/** World-z of the falling light hammer head at t (from the pillar top down to the chest at the bolt beat). */
export function hammerHeadZ(t) {
  const time = Number.isFinite(t) ? t : 0;
  if (time < HAMMER || time > BOLT) return null;
  return TOP_Z + 13.2 - (TOP_Z - 0.2) * ease.inCubic(seg(time, HAMMER, BOLT));
}

// ---- drawing: warning sigil ---------------------------------------------------------------------
function drawMark(ctx, project, feet, t, facing) {
  const k = seg(t, MARK, MARK + 0.08);
  if (k <= 0) return;
  const f = normalizeFacing(facing ?? EAST);
  const p = projectWorld(project, feet);
  const r = markRadius(t);
  const pulse = 0.72 + 0.28 * Math.sin(t * 26);
  const alpha = k * pulse;
  // outer dais ring on the floor (world ring -> oblique ellipse for free)
  groundRing(ctx, project, feet, { radius: r, color: GOLD[5], alpha: 0.75 * alpha, thickness: 1 });
  groundRing(ctx, project, feet, { radius: r * 0.82, color: GOLD[4], alpha: 0.5 * alpha });
  groundDisc(ctx, project, feet, r * 0.92, {
    step: 2,
    z: 0.15,
    alphaAt: (d) => 0.14 * alpha * (1 - d),
    colorAt: (d) => (d > 0.7 ? GOLD[3] : GOLD[2]),
  });
  // rotating rune cross: four spokes around the ring, plus a counter-rotating inner cross
  const spin = t * 3.2;
  const right = { x: -f.y, y: f.x };
  for (let i = 0; i < 4; i++) {
    const a = spin + (i * Math.PI) / 2;
    const dx = Math.cos(a) * f.x + Math.sin(a) * right.x;
    const dy = Math.cos(a) * f.y + Math.sin(a) * right.y;
    const p0 = { x: feet.x + dx * r * 0.28, y: feet.y + dy * r * 0.28, z: 0.2 };
    const p1 = { x: feet.x + dx * r * 0.96, y: feet.y + dy * r * 0.96, z: 0.2 };
    worldLine(ctx, project, p0, p1, i % 2 ? GOLD[5] : GOLD[4], 0.7 * alpha);
    const q1 = projectWorld(project, p1);
    px(ctx, q1.x, q1.y, WARM, 0.8 * alpha);
  }
  const spin2 = -t * 2.1;
  for (let i = 0; i < 4; i++) {
    const a = spin2 + (i * Math.PI) / 2 + Math.PI / 4;
    const dx = Math.cos(a) * f.x + Math.sin(a) * right.x;
    const dy = Math.cos(a) * f.y + Math.sin(a) * right.y;
    const p0 = { x: feet.x + dx * r * 0.42, y: feet.y + dy * r * 0.42, z: 0.2 };
    const p1 = { x: feet.x + dx * r * 0.62, y: feet.y + dy * r * 0.62, z: 0.2 };
    worldLine(ctx, project, p0, p1, GOLD[3], 0.45 * alpha);
  }
  // closing bright ring + glint at the centre as the bolt arrives
  const close = clamp(1 - (markRadius(t) - 8) / 18);
  if (close > 0.02) {
    groundRing(ctx, project, feet, { radius: 8 - 2 * close, color: WARM, alpha: 0.8 * close * alpha });
  }
  sparkle(ctx, p.x, p.y, 1 + Math.round(2 * close), WARM, GOLD[4], 0.6 * alpha);
}

// ---- drawing: charge, hammer, pillar ------------------------------------------------------------
function drawCharge(ctx, project, resolveAnchor, t, facing, seed) {
  const hand = chargeHand(resolveAnchor, t, facing);
  const p = projectWorld(project, hand);
  const S = sanitizeSeed(seed, defaultSeed);
  const k = seg(t, MARK, BOLT);
  const r = 1.6 + 3.4 * ease.outCubic(k) + 0.3 * Math.sin(t * 30);
  // rays gathering inward from above (both hands raised)
  for (let i = 0; i < 5; i++) {
    const ph = (t * 1.6 + i / 5) % 1;
    const a = rand(S, i, 1) * TAU + ph * 2.2;
    const d = 5 + 16 * (1 - ease.inQuad(ph));
    const sx = p.x + Math.cos(a) * d;
    const sy = p.y + Math.sin(a) * d * 0.8 - 6 * (1 - ph);
    beamPx(ctx, sx, sy, p.x + Math.cos(a) * (r + 1), p.y + Math.sin(a) * (r + 1) * 0.8, 2, i % 2 ? GOLD[5] : GOLD[4], 0.4 * (1 - ph) * (0.3 + 0.7 * k));
  }
  disc(ctx, p.x, p.y, r + 1.2, GOLD[4], 0.5);
  disc(ctx, p.x, p.y, r, GOLD[5], 0.95);
  disc(ctx, p.x, p.y, r * 0.55, GOLD[6], 1);
  disc(ctx, p.x, p.y, r * 0.26, WARM, 1);
  glowPx(ctx, p.x, p.y, r + 10, GOLD[4], 0.2 + 0.14 * k);
  // motes rising / falling around the raised hands
  for (let i = 0; i < 6; i++) {
    const ph = (t * 1.1 + i / 6) % 1;
    const a = rand(S, i, 2) * TAU + ph * 1.8;
    const d = 4 + 10 * ph;
    const q = { x: p.x + Math.cos(a) * d, y: p.y + Math.sin(a) * d * 0.8 - 8 * ph };
    px(ctx, q.x, q.y, ph < 0.5 ? WARM : GOLD[4], 0.7 * (1 - ph) * k);
  }
}

/** The falling hammer head: a bright blunt head with speed lines, drawn in world space while it descends. */
function drawHammer(ctx, project, feet, t, seed) {
  if (t < HAMMER || t > BOLT) return;
  const z = hammerHeadZ(t);
  if (z === null) return;
  const S = sanitizeSeed(seed, defaultSeed);
  const head = projectWorld(project, { x: feet.x, y: feet.y, z });
  const k = seg(t, HAMMER, BOLT);
  for (let i = 0; i < 4; i++) {
    const dx = (i - 1.5) * 4;
    const len = 14 + rand(S, i, 3) * 12;
    const x = head.x + dx;
    linePx(ctx, x, head.y - len, x, head.y - 7, i % 2 ? WARM : GOLD[5], 0.4 + 0.3 * k);
  }
  disc(ctx, head.x, head.y, 6 + 2 * k, GOLD[5], 0.85);
  disc(ctx, head.x, head.y, 4, GOLD[6], 0.95);
  disc(ctx, head.x, head.y, 2, WARM, 1);
  glowPx(ctx, head.x, head.y, 14, GOLD[4], 0.4);
  // a thin thread of light back up to the sky
  const top = projectWorld(project, { x: feet.x, y: feet.y, z: z + 40 });
  beamPx(ctx, top.x, top.y, head.x, head.y - 6, 2, GOLD[4], 0.3 * (0.4 + k));
}

/** The light pillar that slams down at the bolt beat (world-space bottom = captured chest anchor). */
function drawPillar(ctx, project, pillar, age, seed) {
  const fade = 1 - smooth(0.22, 0.62, age);
  if (fade <= 0.02) return;
  const S = sanitizeSeed(seed, defaultSeed);
  const bottom = projectWorld(project, pillar.bottom);
  const top = projectWorld(project, pillar.top);
  const k = 1 - clamp(age / 0.62);
  // thick layered beam: gold halo, cream body, white core
  beamPx(ctx, top.x, top.y, bottom.x, bottom.y, 13, GOLD[4], 0.4 * fade);
  beamPx(ctx, top.x, top.y, bottom.x, bottom.y, 7, GOLD[5], 0.8 * fade);
  beamPx(ctx, top.x, top.y, bottom.x, bottom.y, 3, WARM, 0.95 * fade);
  beamPx(ctx, top.x, top.y, bottom.x, bottom.y, 1, WHITE, fade);
  // light running down the shaft
  for (let i = 0; i < 5; i++) {
    const u = ((age * 2.2 + i / 5) % 1);
    const y = bottom.y + (top.y - bottom.y) * u;
    const x = bottom.x + (top.x - bottom.x) * u;
    const w = Math.max(1, Math.round(7 * (1 - u * 0.5)));
    style(ctx, GOLD[6], 0.6 * fade);
    ctx.fillRect(Math.round(x) - Math.floor(w / 2), Math.round(y), w, 1);
  }
  // a hot bloom at the contact point and a soft column glow
  glowPx(ctx, bottom.x, bottom.y, 16 + 10 * k, GOLD[5], 0.5 * fade);
  glowPx(ctx, top.x, top.y, 8, GOLD[4], 0.25 * fade);
  // rain of light sparks shed off the shaft
  for (let i = 0; i < 10; i++) {
    const life = randRange(S, i, 11, 0.18, 0.4);
    if (age > life) continue;
    const u = rand(S, i, 12);
    const side = randRange(S, i, 13, -9, 9);
    const x = bottom.x + side + (top.x - bottom.x) * u;
    const y = bottom.y + (top.y - bottom.y) * u + randRange(S, i, 14, -4, 4) + age * 30 * (1 - u);
    px(ctx, x, y, i % 2 ? WARM : GOLD[5], (1 - age / life) * fade);
  }
}

// ---- drawing: impact + scorch -------------------------------------------------------------------
function drawExplosion(ctx, project, hit, feet, age, seed) {
  const S = sanitizeSeed(seed, defaultSeed);
  const p = projectWorld(project, hit);
  const punch = 1 - smooth(0, 0.1, age);
  if (punch > 0.02) {
    disc(ctx, p.x, p.y, 4 + 13 * punch, WHITE, 0.72 * punch);
    glowPx(ctx, p.x, p.y, 20 + 16 * punch, GOLD[6], 0.55 * punch);
    glowPx(ctx, p.x, p.y, 34 + 12 * punch, GOLD[4], 0.26 * punch);
  }
  // the holy star: long cardinal rays + short diagonals, white first then gold
  const pop = ease.outBack(clamp(age / 0.06)) * (1 - smooth(0.1, 0.34, age));
  if (pop > 0.03) {
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * TAU + rand(S, i, 21) * 0.4;
      const len = (6 + rand(S, i, 22) * 11) * pop * (i % 3 === 0 ? 1.5 : 0.85);
      const x1 = p.x + Math.cos(a) * (2 + len);
      const y1 = p.y + Math.sin(a) * (2 + len);
      beamPx(ctx, p.x + Math.cos(a) * 2, p.y + Math.sin(a) * 2, x1, y1, age < 0.07 ? 4 : 2, age < 0.07 ? WHITE : i % 2 ? GOLD[6] : GOLD[5], pop);
    }
    const r = 5 + 18 * ease.outCubic(clamp(age / 0.24));
    ellipseRing(ctx, p.x, p.y, r, r * 0.75, age < 0.08 ? WHITE : GOLD[5], (1 - clamp(age / 0.24)) * 0.7);
  }
  // the air shock dome over the impact
  if (age < 0.3) {
    const d = clamp(age / 0.3);
    const r = 7 + 34 * ease.outCubic(d);
    for (let g = Math.PI * 1.08; g < TAU - 0.15; g += 0.45) {
      const x = p.x + Math.cos(g) * r;
      const y = p.y + Math.sin(g) * r * 0.6;
      px(ctx, x, y, d < 0.25 ? WHITE : GOLD[5], 0.7 * (1 - d));
    }
  }
  // gold sparks sprayed off the hit
  for (let i = 0; i < 18; i++) {
    const life = randRange(S, i, 31, 0.2, 0.55);
    if (age > life) continue;
    const a = rand(S, i, 32) * TAU;
    const sp = randRange(S, i, 33, 40, 150);
    const u = age / life;
    const x = p.x + Math.cos(a) * sp * age;
    const y = p.y + Math.sin(a) * sp * age * 0.8 + 160 * age * age - randRange(S, i, 34, 0, 40) * age;
    px(ctx, x, y, u < 0.35 ? WHITE : u < 0.7 ? GOLD[6] : GOLD[4], 1 - u * u);
  }
  // stone chips bounced off the floor (short ballistic hops)
  for (let i = 0; i < 8; i++) {
    const life = randRange(S, i, 41, 0.35, 0.8);
    if (age > life) continue;
    const a = rand(S, i, 42) * TAU;
    const sp = randRange(S, i, 43, 18, 55);
    const t = Math.min(age, life);
    const gx = feet.x + Math.cos(a) * sp * t;
    const gy = feet.y + Math.sin(a) * sp * t;
    const gz = Math.max(0, randRange(S, i, 44, 40, 90) * t - 200 * t * t);
    const q = projectWorld(project, { x: gx, y: gy, z: gz });
    px(ctx, q.x, q.y, gz < 1 ? ASH[3] : i % 2 ? GOLD[6] : ASH[5], 1 - clamp(age / life));
  }
  // the target blanched: a white wash over the chest + a short white body rim
  if (age < 0.26) {
    const k = 1 - clamp(age / 0.26);
    const ff = projectWorld(project, feet);
    ellipseRing(ctx, ff.x, ff.y - 6, 8 + 2 * (1 - k), 15 + 3 * (1 - k), WARM, 0.55 * k);
    glowPx(ctx, p.x, p.y, 12, WHITE, 0.4 * k);
    for (let i = 0; i < 5; i++) {
      const off = (i - 2) * 3;
      linePx(ctx, p.x + off, p.y - 12, p.x + off, p.y + 6, i % 2 ? WHITE : WARM, 0.5 * k);
    }
  }
}

function drawScorch(ctx, project, feet, age, seed) {
  const fade = 1 - smooth(1.7, 2.76, age);
  if (fade <= 0.02) return;
  const S = sanitizeSeed(seed, defaultSeed);
  const grow = ease.outCubic(clamp(age / 0.12));
  groundDisc(ctx, project, feet, 6 + 11 * grow, {
    step: 1,
    alphaAt: (d) => (0.4 * (1 - d) + 0.1) * fade,
    colorAt: (d, wx, wy) => {
      if (d < 0.42) return SOOT[0];
      return rand(S, Math.round(wx), Math.round(wy), 51) > 0.55 ? ASH[2] : SOOT[1];
    },
  });
  // glowing cracks racing out of the impact
  const heat = 1 - smooth(0.08, 1.4, age);
  if (heat > 0.03) {
    for (let c = 0; c < 7; c++) {
      const ang = (c / 7) * TAU + randRange(S, c, 52, -0.25, 0.25);
      let prev = { x: feet.x, y: feet.y, z: 0 };
      const len = randRange(S, c, 53, 6, 13) * grow;
      for (let k = 1; k <= 3; k++) {
        const d = (len * k) / 3;
        const wob = randRange(S, c * 7 + k, 54, -0.8, 0.8);
        const wp = { x: feet.x + Math.cos(ang) * d - Math.sin(ang) * wob, y: feet.y + Math.sin(ang) * d + Math.cos(ang) * wob, z: 0 };
        worldLine(ctx, project, prev, wp, heat > 0.55 ? GOLD[6] : heat > 0.25 ? GOLD[4] : ASH[3], 0.8 * heat * fade);
        prev = wp;
      }
    }
  }
}

function drawShock(ctx, project, feet, age) {
  if (age < 0 || age > 0.5) return;
  const u = clamp(age / 0.5);
  const r = 4 + 54 * ease.outCubic(u);
  groundRing(ctx, project, feet, { radius: r, color: GOLD[6], alpha: (1 - u) * 0.9, thickness: 2 });
  groundRing(ctx, project, feet, { radius: r * 0.84, color: GOLD[4], alpha: (1 - u) * 0.55 });
  if (u < 0.2) groundRing(ctx, project, feet, { radius: r * 1.1, color: WARM, alpha: (1 - u / 0.2) * 0.35 });
}

/** Afterglow: a thin thread of light above the hit and golden motes raining down to the scorch. */
function drawAfterglow(ctx, project, hit, feet, age, seed) {
  const S = sanitizeSeed(seed, defaultSeed);
  const p = projectWorld(project, hit);
  const thread = 1 - smooth(0.05, 0.7, age);
  if (thread > 0.02) {
    const top = projectWorld(project, { x: hit.x, y: hit.y, z: hit.z + 96 });
    beamPx(ctx, top.x, top.y, p.x, p.y, 3, GOLD[5], 0.4 * thread);
    beamPx(ctx, top.x, top.y, p.x, p.y, 1, WHITE, 0.5 * thread);
  }
  // golden motes drifting down from the fading light
  if (age > 0.12 && age < 1.6) {
    const fade = 1 - smooth(1.0, 1.6, age);
    for (let i = 0; i < 12; i++) {
      const t0 = 0.05 + rand(S, i, 61) * 0.5;
      const a = age - t0;
      if (a < 0) continue;
      const life = randRange(S, i, 62, 0.7, 1.3);
      if (a > life) continue;
      const u = a / life;
      const wx = feet.x + randRange(S, i, 63, -14, 14) + Math.sin(a * 2 + i) * 2;
      const wy = feet.y + randRange(S, i, 64, -9, 9);
      const wz = 4 + 34 * (1 - u);
      const q = projectWorld(project, { x: wx, y: wy, z: wz });
      px(ctx, q.x, q.y, u < 0.5 ? WARM : GOLD[4], (1 - u) * 0.8 * fade);
    }
  }
}

// ---- sample contract ----------------------------------------------------------------------------

/**
 * @param {number} t effect-local seconds
 * @param {{seed?:number, facing?:{x:number,y:number}, resolveAnchor?:Function}} [options]
 * @returns {Array} oblique draw items
 */
export function frameAt(t, options = {}) {
  const time = clamp(Number.isFinite(t) ? t : 0, 0, DURATION);
  if (time >= DURATION) return [];
  const seed = sanitizeSeed(options.seed, defaultSeed);
  const facing = normalizeFacing(options.facing ?? EAST);
  const resolveAnchor = options.resolveAnchor;
  const cap = castAnchors(resolveAnchor, facing);
  const pillar = pillarGeometry(resolveAnchor, facing);
  const items = [];

  // ---- ground layer -----------------------------------------------------------------------------
  if (time >= MARK && time < BOLT) {
    items.push({
      id: "holy-smite-mark",
      layer: "ground",
      groundPoint: { x: cap.feet.x, y: cap.feet.y },
      capture: "target.feet@" + BOLT,
      draw(ctx, project) {
        drawMark(ctx, project, cap.feet, time, facing);
      },
    });
  }
  if (time >= BOLT) {
    const age = time - BOLT;
    items.push({
      id: "holy-smite-shock",
      layer: "ground",
      groundPoint: { x: cap.feet.x, y: cap.feet.y },
      capture: "target.feet@" + BOLT,
      draw(ctx, project) {
        drawShock(ctx, project, cap.feet, age);
      },
    });
    items.push({
      id: "holy-smite-scorch",
      layer: "ground",
      groundPoint: { x: cap.feet.x, y: cap.feet.y },
      capture: "target.feet@" + BOLT,
      draw(ctx, project) {
        drawScorch(ctx, project, cap.feet, age, seed);
      },
    });
  }

  // ---- world layer: charge, falling hammer, pillar, impact, drag ---------------------------------
  if (time >= MARK && time < BOLT) {
    items.push({
      id: "holy-smite-charge",
      layer: "world",
      actor: "caster",
      relativeOrder: 1,
      draw(ctx, project) {
        drawCharge(ctx, project, resolveAnchor, time, facing, seed);
      },
    });
  }
  if (time >= HAMMER && time <= BOLT) {
    items.push({
      id: "holy-smite-hammer",
      layer: "world",
      groundPoint: { x: cap.feet.x, y: cap.feet.y },
      capture: "target.feet@" + BOLT,
      draw(ctx, project) {
        drawHammer(ctx, project, cap.feet, time, seed);
      },
    });
  }
  if (time >= BOLT && time < BOLT + 0.62) {
    const age = time - BOLT;
    items.push({
      id: "holy-smite-pillar",
      layer: "world",
      groundPoint: { x: cap.feet.x, y: cap.feet.y },
      capture: "target.hit@" + BOLT,
      pillar: { bottom: pillar.bottom, top: pillar.top, height: pillar.height },
      draw(ctx, project) {
        drawPillar(ctx, project, pillar, age, seed);
      },
    });
  }
  if (time >= BOLT && time < BOLT + 0.62) {
    const age = time - BOLT;
    items.push({
      id: "holy-smite-impact",
      layer: "world",
      groundPoint: { x: cap.hit.x, y: cap.hit.y },
      actor: "target",
      relativeOrder: 1,
      hitWorld: { x: cap.hit.x, y: cap.hit.y, z: cap.hit.z },
      capture: "target.hit@" + BOLT,
      draw(ctx, project) {
        drawExplosion(ctx, project, cap.hit, cap.feet, age, seed);
      },
    });
  }
  if (time >= BOLT) {
    const age = time - BOLT;
    if (age < 1.7) {
      items.push({
        id: "holy-smite-afterglow",
        layer: "world",
        groundPoint: { x: cap.feet.x, y: cap.feet.y },
        capture: "target.hit@" + BOLT,
        draw(ctx, project) {
          drawAfterglow(ctx, project, cap.hit, cap.feet, age, seed);
        },
      });
    }
  }
  return items;
}

/** Side-view original player (vendored pixelfx holy-smite chain, MIT) for the horizontal reference canvas. */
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

// ---- telemetry / acceptance hooks ---------------------------------------------------------------
export const debug = Object.freeze({
  timeline: Object.freeze({
    markT: MARK,
    hammerT: HAMMER,
    boltT: BOLT,
    duration: DURATION,
    upstreamDuration: 2.8,
    pillarTopZ: TOP_Z,
    markRadiusStart: 26,
    markRadiusEnd: 8,
  }),
  castAnchors,
  pillarGeometry,
  markRadius,
  hammerHeadZ,
  chargeHand,
  /** Runner state at any t: the committed anchors, the falling hammer height and the warning ring radius. */
  stateAt({ resolveAnchor, t, facing = EAST } = {}) {
    const f = normalizeFacing(facing ?? EAST);
    return {
      t,
      facing: f,
      phase: t < MARK ? "windup" : t < BOLT ? "charge" : t < BOLT + 0.62 ? "impact" : "afterglow",
      anchors: castAnchors(resolveAnchor, f),
      pillar: pillarGeometry(resolveAnchor, f),
      hand: chargeHand(resolveAnchor, t, f),
      markRadius: markRadius(t),
      hammerZ: hammerHeadZ(t),
    };
  },
  hitBeats(resolveAnchor, facing = EAST) {
    const cap = castAnchors(resolveAnchor, facing);
    return [{ id: "smite", t: BOLT, sourceActor: "target", sourceHook: "hit", point: cap.hit }];
  },
  /** Fixed ground traces: the warning sigil circle and the cooling scorch (both captured at the impact beat). */
  scarGroundPoints(resolveAnchor, facing = EAST) {
    const cap = castAnchors(resolveAnchor, facing);
    return [
      { id: "mark", t: MARK, groundPoint: { x: cap.feet.x, y: cap.feet.y } },
      { id: "scorch", t: BOLT, groundPoint: { x: cap.feet.x, y: cap.feet.y } },
    ];
  },
  /** The world pillar used by the "top z >= 100" acceptance check. */
  pillar(resolveAnchor, facing = EAST) {
    return pillarGeometry(resolveAnchor, facing);
  },
  /** Convenience: the falling hammer's world-z at the mark-close / mid-fall / impact beats (test hooks). */
  fallSamples() {
    return [
      { t: HAMMER, z: hammerHeadZ(HAMMER) },
      { t: (HAMMER + BOLT) / 2, z: hammerHeadZ((HAMMER + BOLT) / 2) },
      { t: BOLT, z: hammerHeadZ(BOLT) },
    ];
  },
  /** Hand anchor rotation across the eight directions (the charge tracks the raised hands). */
  handOffsets(resolveAnchor, facing = EAST) {
    const cap = castAnchors(resolveAnchor, facing);
    return { x: cap.handAtBolt.x - cap.casterFeet.x, y: cap.handAtBolt.y - cap.casterFeet.y, z: cap.handAtBolt.z - cap.casterFeet.z };
  },
});