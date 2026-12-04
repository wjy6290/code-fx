// Sample — pixelfx spawn/summon-rise, rebuilt for the fixed-camera oblique pixel prototype.
//
// Side-view original: pixelfx `src/fx/spawn/summon-rise.js` at 5294518c (vendored byte-identically under
// ../vendor/pixelfx, MIT — see PROVENANCE.md). Beats kept: rune rings burn into the floor from the front round to
// the back while embers and thin smoke come off the lines, the runes between the rings ignite, the floor rumbles,
// then it bursts open — a glowing gash, dust and rubble — and a horned brute heaves up out of the hole in two heaves
// (with a sag between and a little overshoot), lit from below; its eyes flare at 2.3 s, it fades away from 3.4 s.
//
// Oblique rebuild:
//   * the whole summon is committed to the caster's `feet@0` ground point (`novaOrigin`); both rune rings, the
//     rune glyphs (drawn as projected ground-plane strokes, not billboards), the radial cracks, the glowing gash and
//     every dust/rubble contact point are world-plane geometry projected through the host `project`;
//   * the summoned silhouette is real z content: its rows are mapped to world heights and projected, so the rise is
//     a height envelope (`debug.riseAt` / `debug.heightEnvelope`) that starts *below* the floor, heaves up with a
//     visible sag, overshoots and holds; `debug.visibleRows` reports how many sprite rows have cleared the floor;
//   * rubble chunks are closed-form ballistic bodies (real z, bounce, rest on the floor, dust on landing) bucketed
//     by ground depth so the host interleaves them with the actor; the underlight is real world-z rows, not a sprite
//     tint;
//   * the cast keeps a cooling rune-circle scorch + embers + drifting smoke until duration-ε, then clears.

import {
  PAL,
  TAU,
  ballistic,
  clamp,
  debrisChunk,
  dustPuff,
  ease,
  fitPalette,
  glowPx,
  groundCracks,
  groundDisc,
  groundItem,
  linePx,
  mixHex,
  novaOrigin,
  projectWorld,
  px,
  rand,
  randRange,
  sanitizeSeed,
  smooth,
  smokePuff,
  style,
  tabulate,
  worldItem,
} from "./_g2.mjs";
import { createSideViewPlayer } from "../lib/refplayer.mjs";
import * as original from "../vendor/pixelfx/src/fx/spawn/summon-rise.js";

export const id = "summon-rise";
export const name = "召唤升起";
export const referenceEffectId = "pixelfx:spawn/summon-rise";
export const duration = 4.6;
export const loop = false;
export const defaultSeed = 9;
export const description =
  "施法者脚下更大的符文阵：双环从正面烧向背面、12 枚符文依次点亮、地面震动 → 1.05s 地面炸开裂隙与发光裂口、碎石抛射 → 带角的召唤物轮廓分两次从 z 方向顶出地面（中间有下沉、顶部轻微过冲）、底部火光映亮 → 2.3s 眼睛爆闪 → 3.4s 起轮廓逐像素消散、余下焦痕与余烬清尾。";

export const keyframes = Object.freeze([
  { t: 0.2, label: "符文双环烧入地面" },
  { t: 0.78, label: "12 符文点亮 / 地面震动" },
  { t: 1.05, label: "地面炸开：裂口与碎石" },
  { t: 1.5, label: "召唤物第一次顶出" },
  { t: 2.1, label: "第二次顶出 / 站定" },
  { t: 2.3, label: "双眼爆闪" },
  { t: 3.9, label: "轮廓消散（清尾）" },
]);

// ---- timeline (seconds; mirrors upstream summon-rise.js) -----------------------------------------
const DURATION = 4.6;
const IGN = 0.5; // rune rings burn in
const RUNES = 0.78; // the rune glyphs ignite
const BREAK = 1.05; // the floor bursts open
const EYES = 2.3; // the eyes flare
const FADE = 3.4; // the body starts dissolving
const R0 = 46; // outer ring radius (the summon's circle is deliberately larger than magic-circle-cast's 40)
const R1 = 34.5; // inner ring radius
const BH = 40; // summoned silhouette height in design px (drawn as real z rows)
const BW = 38; // silhouette width
const G = 320; // rubble gravity
const POCKETS = 6;

const C = fitPalette(PAL.fire, 8); // the fire palette (underlight, cracks, eyes)
// The summoned body: a dark, cool demon hide — lifted off the upstream near-black body ramp just enough to read
// against the oblique night ground while the fire below does the silhouette lighting.
const SH = Object.freeze(["#0a0710", "#150e1e", "#241733", "#352346", "#48335c"]);
const HR = fitPalette(["#0c080c", "#201820", "#352a32", "#4e3f48", "#6e5c64"], 5); // horns
const ST = fitPalette(PAL.rock, 5); // stone / rubble
const RUB = [ST[0], ST[1], mixHex(ST[2], C[2], 0.3), mixHex(ST[3], C[4], 0.3), mixHex(ST[4], C[5], 0.35)];
const DUST = [mixHex(ST[2], "#7a6c78", 0.45), mixHex(ST[3], "#7a6c78", 0.4), "#6e6470"];
const SOOT = mixHex(SH[2], "#2a1e2a", 0.5);
// 12 rune glyphs (upstream arcane-style 3x5 strokes, in (along, across) ground units)
const GLYPHS = Object.freeze([
  [[[0, -2], [0, 2]], [[-1.5, -1], [1.5, 1]]],
  [[[-1.5, 2], [0, -2], [1.5, 2]], [[-0.8, 0.4], [0.8, 0.4]]],
  [[[-1.5, -2], [-1.5, 2], [1.5, 2]], [[0, -2], [1.5, -0.5]]],
  [[[0, -2], [0, 2]], [[0, -2], [1.6, -0.6], [0, 0.6]]],
  [[[-1.5, -2], [1.5, 2]], [[1.5, -2], [-1.5, 2]], [[-1.5, 0], [1.5, 0]]],
  [[[-1.4, -2], [1.4, -2], [-1.4, 2], [1.4, 2]]],
]);

/** The ground point the whole summon is committed to: the caster's feet at t=0. */
export function centerOf(resolveAnchor) {
  return novaOrigin(resolveAnchor, { x: -70, y: 34, z: 0 });
}

// ---- the summoned silhouette: a small deterministic pixel brute (built once at module load) --------

function buildBeast() {
  const W = BW;
  const H = BH;
  const N = W * H;
  const body = new Uint8Array(N);
  const horn = new Uint8Array(N);
  let cur = body;
  const put = (x, y) => {
    const X = Math.round(x);
    const Y = Math.round(y);
    if (X >= 0 && Y >= 0 && X < W && Y < H) cur[Y * W + X] = 1;
  };
  const ell = (cx, cy, rx, ry) => {
    for (let y = Math.floor(cy - ry); y <= Math.ceil(cy + ry); y += 1) {
      for (let x = Math.floor(cx - rx); x <= Math.ceil(cx + rx); x += 1) {
        const dx = (x + 0.5 - cx) / rx;
        const dy = (y + 0.5 - cy) / ry;
        if (dx * dx + dy * dy <= 1) put(x, y);
      }
    }
  };
  const stroke = (pts, r0, r1) => {
    let total = 0;
    const lens = [];
    for (let i = 1; i < pts.length; i += 1) {
      lens[i - 1] = Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]);
      total += lens[i - 1];
    }
    let acc = 0;
    for (let i = 1; i < pts.length; i += 1) {
      const n = Math.ceil(lens[i - 1] * 3) + 1;
      for (let j = 0; j <= n; j += 1) {
        const u = j / n;
        const r = r0 + (r1 - r0) * ((acc + lens[i - 1] * u) / Math.max(1, total));
        ell(pts[i - 1][0] + (pts[i][0] - pts[i - 1][0]) * u, pts[i - 1][1] + (pts[i][1] - pts[i - 1][1]) * u, r, r);
      }
      acc += lens[i - 1];
    }
  };
  const CX = W / 2;
  for (const s of [-1, 1]) {
    const X = (d) => CX + s * d;
    cur = horn;
    stroke([[X(3.5), 9], [X(7), 6], [X(11), 4.5], [X(13), 1.5]], 2.0, 0.45);
    cur = body;
    ell(X(8), 14, 5.5, 4);
    ell(X(6.5), 17.5, 4.5, 3.6);
    stroke([[X(12), 14.5], [X(14.5), 20], [X(15.5), 26]], 3.2, 2.4);
    stroke([[X(15.5), 26], [X(16), 31], [X(16), 34.5]], 2.6, 2.1);
    ell(X(16), 35.6, 2.4, 1.7);
    stroke([[X(3.5), 26], [X(5), 32], [X(4.5), 37.5]], 3.2, 2.4);
    ell(X(5), 38.4, 3.2, 1.4);
  }
  ell(CX, 18.5, 6.6, 6.6);
  ell(CX, 25, 5.2, 4.2);
  ell(CX, 8.8, 4.4, 4);
  ell(CX, 11.8, 3.4, 2.4);
  stroke([[CX, 26], [CX + 1, 31], [CX + 3, 36], [CX + 7, 38.5], [CX + 11, 38]], 1.8, 0.6);
  // glyph-ish surface accents: eye sockets + tusks (documented so the tests can light them)
  const eyes = [
    [Math.round(CX - 2.4), 8],
    [Math.round(CX + 2.4), 8],
  ];
  const torso = [[Math.round(CX - 3), 17], [Math.round(CX + 3), 21]];
  // runs per row (start, end)
  const runs = [];
  const hornRuns = [];
  for (let y = 0; y < H; y += 1) {
    const row = [];
    const hrow = [];
    let x = 0;
    while (x < W) {
      if (body[y * W + x]) {
        let e = x;
        while (e + 1 < W && body[y * W + e + 1]) e += 1;
        row.push([x, e]);
        x = e + 1;
      } else if (horn[y * W + x]) {
        let e = x;
        while (e + 1 < W && horn[y * W + e + 1]) e += 1;
        hrow.push([x, e]);
        x = e + 1;
      } else {
        x += 1;
      }
    }
    runs.push(row);
    hornRuns.push(hrow);
  }
  return { w: W, h: H, body, horn, runs, hornRuns, eyes, torso };
}

const BEAST = buildBeast();

// ---- deterministic envelopes (debug/test surface) ------------------------------------------------

/** How far the rune rings have burned in from the front round to the back (0..1). */
export function ringReveal(t) {
  return clamp(t / IGN);
}

/** The rise envelope of the summoned silhouette (0..1): two heaves with a sag between and a little overshoot. */
export function riseAt(t) {
  if (t < BREAK) return 0;
  const a = ease.outCubic(clamp((t - BREAK) / 0.4)) * 0.56;
  const sag = 0.04 * Math.sin(Math.PI * clamp((t - BREAK - 0.42) / 0.3));
  const b = ease.outBack(clamp((t - BREAK - 0.62) / 0.45), 1.4) * 0.44;
  return a - sag + b;
}

/** Number of silhouette rows that have cleared the floor (0..BH). */
export function visibleRows(t) {
  return clamp(Math.floor(riseAt(t) * BH), 0, BH);
}

/** Visible height of the silhouette in design px / world z (the height envelope the suite checks). */
export function heightEnvelope(t) {
  const rows = visibleRows(t);
  return { rows, px: rows, z: rows / 0.85 };
}

/** World z of sprite row y at time t (rows still under the floor are negative / hidden). */
export function rowZ(t, y) {
  return (BH - 1 - y - (1 - riseAt(t)) * BH) / 0.85;
}

/** The head row's world point (for the eye-flare pixel assertions), or null while still underground. */
export function headPoint(resolveAnchor, t) {
  const z = rowZ(t, 8);
  if (z < 0) return null;
  const center = centerOf(resolveAnchor);
  return { x: center.x, y: center.y, z };
}

/** The fire heat envelope of the circle: ramps up to the break, flares, dies during the fade. */
export function heatAt(t) {
  return (
    smooth(0, IGN, t) *
    (1 - smooth(FADE, FADE + 0.8, t)) *
    (1 - 0.25 * smooth(EYES + 0.2, EYES + 0.9, t)) *
    (0.85 + 0.15 * Math.sin(t * 9) + 0.5 * Math.exp(-((t - BREAK) ** 2) / 0.02) + 0.3 * Math.exp(-((t - EYES) ** 2) / 0.01))
  );
}

/** The 12 rune sites between the rings, with their pattern and the ignition time (after RUNES). */
export function runeSites(seed = defaultSeed) {
  const S = sanitizeSeed(seed, defaultSeed);
  return Array.from({ length: 12 }, (_, i) => ({
    i,
    angle: (i / 12) * TAU + 0.13,
    glyph: GLYPHS[(i * 5 + 2) % GLYPHS.length],
    lit: RUNES + (i / 12) * 0.24 + rand(S, i, 1) * 0.03,
    mid: (R0 + R1) / 2,
  }));
}

/** The radial cracks: jagged ground-plane polylines that open as the floor gives way. */
export function cracksOf(seed = defaultSeed) {
  const S = sanitizeSeed(seed, defaultSeed);
  const cracks = [];
  for (let i = 0; i < 7; i += 1) {
    let a = (i / 7) * TAU + randRange(S, i, 1, -0.25, 0.25);
    let r = 3;
    const pts = [[0, 0]];
    const len = randRange(S, i, 2, R1 * 0.6, R1 * 1.05);
    while (r < len) {
      r += randRange(S, i, 3, 2, 4);
      a += randRange(S, i, 4, -0.3, 0.3);
      pts.push([Math.cos(a) * r, Math.sin(a) * r]);
    }
    cracks.push(pts);
  }
  return cracks;
}

/** Rubble torn out of the floor at the break and at the second heave. */
export function rocksOf(center, seed = defaultSeed) {
  const S = sanitizeSeed(seed, defaultSeed);
  const make = (born, count, salt, spread) =>
    tabulate(S, count, salt, (r) => {
      const body = ballistic(born + r.range(0, 0.05), {
        x0: center.x + r.range(-spread, spread),
        y0: center.y + r.range(-spread * 0.6, spread * 0.6),
        z0: r.range(1, 4),
        vx: r.range(-70, 70),
        vy: r.range(-40, 40),
        vz: r.range(90, 200),
        g: G,
        bounce: 1,
        restitution: 0.3,
      });
      return {
        body,
        landT: body.landT,
        rest: body.groundAt(body.landT + 1e-6),
        size: r.range(1.2, 2.6),
        spin: r.range(0, TAU),
        spinV: r.range(-13, 13),
      };
    });
  const first = make(BREAK, 18, 40, 14);
  const second = make(BREAK + 0.64, 8, 90, 20);
  return { first, second, all: [...first, ...second] };
}

/** Grit / dust / sparks thrown by the break and by the heaves. */
export function gritOf(center, seed = defaultSeed) {
  const S = sanitizeSeed(seed, defaultSeed);
  return tabulate(S, 46, 140, (r) => {
    const u = r.range(-1, 1);
    const a = -Math.PI / 2 + u * 0.7;
    const sp = r.range(80, 230) * (1 - 0.4 * Math.abs(u));
    const body = ballistic(BREAK + r.range(0, 0.04), {
      x0: center.x + u * 10,
      y0: center.y + r.range(-3, 3),
      z0: 1,
      vx: Math.cos(a) * sp,
      vy: Math.sin(a) * sp * 0.5,
      vz: Math.sin(a) * sp * 0.8,
      g: 260,
    });
    return { body, life: r.range(1, 1.8), color: RUB[Math.floor(r.range(0, RUB.length)) % RUB.length], size: r.range(0.8, 1.6) };
  });
}

/** Grit shed off the silhouette's top edge while it heaves up. */
export function shedOf(center, seed = defaultSeed) {
  const S = sanitizeSeed(seed, defaultSeed);
  return tabulate(S, 20, 220, (r) => {
    const born = BREAK + 0.15 + r.range(0, 1.1);
    const z0 = Math.max(4, rowZ(born, 0) * 0.85);
    return {
      born,
      x: center.x + r.range(-11, 11),
      y: center.y + r.range(-4, 4),
      z0,
      vz: r.range(10, 40),
      vx: r.range(-25, 25),
      life: r.range(0.8, 1.4),
      color: RUB[Math.floor(r.range(0, RUB.length)) % RUB.length],
    };
  });
}

/** Dust puffs over the whole summon (stirring before the break, rolling out after it, off the fading body). */
export function dustOf(center, seed = defaultSeed) {
  const S = sanitizeSeed(seed, defaultSeed);
  const list = [];
  const add = (born, count, salt, spread, vz, size) => {
    for (let i = 0; i < count; i += 1) {
      const a = rand(S, i, salt) * TAU;
      const d = rand(S, i, salt + 1) * spread;
      list.push({
        born: born + rand(S, i, salt + 2) * 0.12,
        life: 0.9 + rand(S, i, salt + 3) * 1.1,
        x: center.x + Math.cos(a) * d,
        y: center.y + Math.sin(a) * d,
        vx: Math.cos(a) * (10 + rand(S, i, salt + 4) * 26),
        vy: Math.sin(a) * (8 + rand(S, i, salt + 5) * 20),
        z0: 1 + rand(S, i, salt + 6) * 3,
        vz: vz * (0.5 + rand(S, i, salt + 7)),
        size,
      });
    }
  };
  add(RUNES, 6, 300, R1, 8, 2.4); // the rumble stirs the dust
  add(BREAK, 14, 400, 22, 12, 4.2); // the floor bursts
  add(BREAK + 0.64, 6, 500, 20, 14, 4.0); // the second heave
  add(FADE + 0.05, 8, 600, 16, 16, 3.4); // smoke off the dissolving body
  return list;
}

// ---- drawing ------------------------------------------------------------------------------------

/** The rune rings: burned in from the front round to the back, flickering, with embers and a warm floor. */
function drawRuneCircle(ctx, project, t, center, seed) {
  const h = heatAt(t);
  if (h <= 0.01) return;
  const S = sanitizeSeed(seed, defaultSeed);
  const prog = clamp(t / IGN) * Math.PI;
  const cool = smooth(BREAK + 0.1, BREAK + 1.1, t);
  // the warm pool on the floor
  groundDisc(ctx, project, center, R0 * 1.45, {
    step: 5,
    alphaAt: (u) => 0.12 * h * (1 - u) * (1 - u),
    colorAt: () => C[3],
  });
  // the rings themselves: sampled world-plane points, only where the burning front already passed
  for (let j = 0; j < 220; j += 1) {
    const a = (j / 220) * TAU;
    const dist = Math.abs(Math.atan2(Math.sin(a - Math.PI / 2), Math.cos(a - Math.PI / 2)));
    if (dist > prog) continue;
    const fresh = prog - dist < 0.25 && t < IGN + 0.1;
    const f = 0.5 + 0.5 * Math.sin(a * 6 + t * 5);
    const k = h * (0.7 + 0.5 * f);
    const ca = Math.cos(a);
    const sa = Math.sin(a);
    const p = projectWorld(project, { x: center.x + ca * R0, y: center.y + sa * R0, z: 0.3 });
    px(ctx, p.x, p.y, fresh ? "#ffffff" : k > 1.1 ? C[6] : k > 0.75 ? C[5] : k > 0.4 ? C[4] : C[3]);
    const p2 = projectWorld(project, { x: center.x + ca * (R0 + 2.2), y: center.y + sa * (R0 + 2.2), z: 0.3 });
    px(ctx, p2.x, p2.y, C[4], 0.9);
    if (t > RUNES - 0.15) {
      const p3 = projectWorld(project, { x: center.x + ca * R1, y: center.y + sa * R1, z: 0.3 });
      px(ctx, p3.x, p3.y, k > 0.9 ? C[5] : k > 0.5 ? C[4] : C[3], clamp((t - RUNES + 0.15) / 0.2));
    }
    if (j % 11 === 0) glowPx(ctx, p.x, p.y, 5, C[4], 0.18 * k);
  }
  // the 12 rune glyphs between the rings (flat ground-plane strokes, revealed after RUNES)
  const rk = smooth(RUNES - 0.1, RUNES + 0.15, t);
  if (rk > 0) {
    for (const rune of runeSites(seed)) {
      const k = h * rk * (0.75 + 0.35 * Math.sin(t * 4 + rune.angle * 5));
      const na = [Math.cos(rune.angle), Math.sin(rune.angle)];
      const ta = [-Math.sin(rune.angle), Math.cos(rune.angle)];
      const proj = ([u, v]) => ({
        x: center.x + na[0] * rune.mid + ta[0] * u * 1.1 + na[0] * v,
        y: center.y + na[1] * rune.mid + ta[1] * u * 1.1 + na[1] * v,
        z: 0.35,
      });
      for (const stroke of rune.glyph) {
        for (let i = 1; i < stroke.length; i += 1) {
          const a = projectWorld(project, proj(stroke[i - 1]));
          const b = projectWorld(project, proj(stroke[i]));
          linePx(ctx, a.x, a.y, b.x, b.y, k > 0.9 ? C[6] : k > 0.55 ? C[5] : C[4], Math.min(1, k * 1.5));
        }
      }
    }
  }
  // embers riding the burning front
  for (let i = 0; i < 10; i += 1) {
    const born = rand(S, i, 700) * IGN;
    const age = t - born;
    if (age < 0 || age > 0.5) continue;
    const u = age / 0.5;
    const a = Math.PI / 2 + (rand(S, i, 701) < 0.5 ? -1 : 1) * rand(S, i, 702) * 2.4;
    const p = projectWorld(project, { x: center.x + Math.cos(a) * (R0 + 1), y: center.y + Math.sin(a) * (R0 + 1), z: 1 + u * 8 });
    px(ctx, p.x, p.y, u < 0.4 ? C[6] : C[4], 1 - u);
  }
  // radial cracks open and glow as the floor gives way
  const ck = smooth(RUNES, BREAK, t) * (1 - smooth(FADE, FADE + 0.7, t));
  if (ck > 0.02) {
    groundCracks(ctx, project, center, {
      reach: R1 * 1.05,
      count: 7,
      seed,
      alpha: ck,
      color: "#241a24",
      hotColor: C[4],
      width: 1.6,
    });
  }
  // the glowing gash the brute climbs out of
  const hole = smooth(BREAK - 0.05, BREAK + 0.15, t) * (1 - smooth(BREAK + 0.95, BREAK + 1.5, t));
  if (hole > 0.02) {
    const hw = 18 * hole;
    groundDisc(ctx, project, center, hw, {
      step: 2,
      alphaAt: (u) => (u < 0.85 ? 1 : 0),
      colorAt: (u) => (u > 0.86 ? C[4] : u > 0.62 ? C[1] : C[0]),
    });
    glowPx(ctx, projectWorld(project, { x: center.x, y: center.y, z: 0.5 }).x, projectWorld(project, { x: center.x, y: center.y, z: 0.5 }).y, 12, C[5], 0.24 * hole * h);
  }
  void cool;
}

/** The summoned silhouette: real z rows of a dark brute, underlit by the fire below the floor. */
function drawBeast(ctx, project, t, center, seed) {
  const rise = riseAt(t);
  if (rise <= 0) return;
  const fade = smooth(FADE + 0.1, FADE + 0.8, t);
  const heat = Math.min(1, heatAt(t));
  const rows = visibleRows(t);
  const base = projectWorld(project, { x: center.x, y: center.y, z: 0 });
  const fading = fade > 0.02;
  const gone = (x, y) => fade > 0.06 + 0.86 * (0.55 * (1 - y / BH) + 0.45 * rand(seed, x * 7 + y * 13, 3));
  for (let y = 0; y < rows; y += 1) {
    const z = rowZ(t, y);
    if (z < 0) continue;
    const p = projectWorld(project, { x: center.x, y: center.y, z });
    const Y = Math.round(p.y);
    const hIdx = BH - 1 - y;
    const under = clamp(1 - hIdx / (BH * 0.5));
    // horns are drawn per pixel with the pale horn ramp
    for (const [x0, x1] of BEAST.hornRuns[y]) {
      for (let x = x0; x <= x1; x += 1) {
        if (fading && gone(x, y)) continue;
        const X = Math.round(base.x + x - BW / 2);
        px(ctx, X, Y, y < 4 ? HR[4] : HR[3], 1);
      }
    }
    for (const [x0, x1] of BEAST.runs[y]) {
      if (x1 - x0 < 0) continue;
      if (!fading) {
        // run-length body: a dark bulk with a lit upper-left plane, a hard edge and the hot rim from below
        const X0 = Math.round(base.x + x0 - BW / 2);
        const w = x1 - x0 + 1;
        const bodyIdx = hIdx < 4 ? 4 : hIdx < BH * 0.34 ? 3 : 2;
        rect(ctx, X0, Y, w, 1, SH[bodyIdx], 1);
        if (w >= 3) {
          rect(ctx, X0 + 1, Y, Math.max(1, Math.floor((w - 2) / 2)), 1, SH[Math.min(SH.length - 1, bodyIdx + 1)], 1);
          if (under > 0.45) px(ctx, X0 + w - 2, Y, C[3], 0.7);
        }
        const rim = under > 0.62 ? C[5] : under > 0.34 ? C[4] : under > 0.16 ? C[3] : SH[4];
        style(ctx, rim, under > 0.1 ? 0.95 : 0.7);
        ctx.fillRect(X0, Y, 1, 1);
        ctx.fillRect(X0 + w - 1, Y, 1, 1);
      } else {
        // dissolving: deterministic per-pixel dither so the bulk crumbles from the bottom up
        for (let x = x0; x <= x1; x += 1) {
          if (gone(x, y)) continue;
          const X = Math.round(base.x + x - BW / 2);
          const rim = under > 0.6 ? C[4] : under > 0.3 ? C[3] : SH[3];
          px(ctx, X, Y, (x === x0 || x === x1) && under > 0.2 ? rim : SH[(y + x) % 2 ? 2 : 1], 1);
        }
      }
    }
  }
  // the eye sockets smoulder, then flare at EYES (and outlast the body during the fade)
  const eyeZ = rowZ(t, 8);
  if (eyeZ >= 0) {
    const ep = projectWorld(project, { x: center.x, y: center.y, z: eyeZ });
    for (const [ex] of BEAST.eyes) {
      const X = Math.round(base.x + ex - BW / 2);
      const Y = Math.round(ep.y);
      const hot = t > EYES - 0.05;
      const flare = clamp(1 - Math.abs(t - EYES) / 0.3);
      px(ctx, X, Y, hot ? (t < EYES + 0.1 ? "#ffffff" : C[6]) : t > BREAK + 0.5 ? C[2] : SH[0], 1);
      if (hot) glowPx(ctx, X, Y, 4, C[5], 0.4 * (0.6 + 0.4 * Math.sin(t * 13)));
      if (flare > 0.01) {
        const L = Math.round(4 * flare);
        linePx(ctx, X - L, Y, X + L, Y, C[6], flare);
        px(ctx, X, Y, "#ffffff", flare);
      }
    }
    // the light that rakes up its front
    glowPx(ctx, projectWorld(project, { x: center.x, y: center.y, z: 2 }).x, projectWorld(project, { x: center.x, y: center.y, z: 2 }).y, 14, C[4], 0.22 * heat * rise);
  }
}

/** Grit and dust: real z motes thrown by the break, shed off the silhouette, and its landing dust. */
function drawGrit(ctx, project, t, center, seed) {
  for (const g of gritOf(center, seed)) {
    const age = t - g.body.born;
    if (age < 0 || age > g.life) continue;
    const k = 1 - age / g.life;
    const pos = { x: g.body.groundAt(t).x, y: g.body.groundAt(t).y, z: g.body.zAt(t) };
    if (pos.z < 0.3) continue;
    const p = projectWorld(project, pos);
    style(ctx, g.color, k);
    ctx.fillRect(Math.round(p.x), Math.round(p.y), 1, 1);
  }
  for (const s of shedOf(center, seed)) {
    const age = t - s.born;
    if (age < 0 || age > s.life) continue;
    const k = 1 - age / s.life;
    const p = projectWorld(project, {
      x: s.x + s.vx * age,
      y: s.y,
      z: s.z0 + s.vz * age - 0.5 * 260 * age * age,
    });
    if (p.y > 200) continue;
    px(ctx, p.x, p.y, s.color, 0.9 * k);
  }
  for (const puff of dustOf(center, seed)) {
    const age = t - puff.born;
    if (age < 0 || age > puff.life) continue;
    const u = age / puff.life;
    const world = { x: puff.x + puff.vx * age, y: puff.y + puff.vy * age, z: puff.z0 + puff.vz * age - 3 * age * age };
    if (world.z < 0.3) continue;
    dustPuff(ctx, project, world, 1 - u, puff.size * (0.8 + u * 0.9), DUST, { alpha: 0.55 });
  }
}

/** Rubble: closed-form ballistic chunks, depth-bucketed so the host sorts them around the actor. */
function drawRocks(ctx, project, t, rocks, seed) {
  for (const rock of rocks) {
    if (t < rock.body.born) continue;
    debrisChunk(ctx, project, t, rock.body, {
      shape: "rock",
      size: rock.size,
      colors: RUB,
      spin: rock.spin,
      spinV: rock.spinV,
      seed,
      i: Math.round(rock.rest.x + rock.rest.y),
    });
  }
}

/** The cooling tail: the rune scorch, drifting smoke and a few embers until just before the duration. */
function drawTail(ctx, project, t, center, seed) {
  const out = 1 - smooth(FADE + 0.1, DURATION - 0.08, t);
  if (out > 0.02) {
    groundDisc(ctx, project, center, R0 * 1.05, {
      step: 4,
      alphaAt: (u) => 0.13 * out * (1 - u),
      colorAt: () => SOOT,
    });
    glowPx(ctx, projectWorld(project, { x: center.x, y: center.y, z: 0.5 }).x, projectWorld(project, { x: center.x, y: center.y, z: 0.5 }).y, 10, C[3], 0.16 * out);
  }
  const S = sanitizeSeed(seed, defaultSeed);
  for (let i = 0; i < 18; i += 1) {
    const born = FADE + 0.1 + i * 0.055;
    const life = 0.12 + 0.05 * (i % 3);
    const age = t - born;
    if (age < 0 || age > life) continue;
    const u = age / life;
    const a = rand(S, i, 900) * TAU;
    const d = rand(S, i, 901) * R0 * 1.1;
    const p = projectWorld(project, { x: center.x + Math.cos(a) * d, y: center.y + Math.sin(a) * d, z: 0.5 + u * 2 });
    px(ctx, p.x, p.y, rand(S, i, 902) > 0.5 ? C[4] : C[3], (1 - u) * 0.9);
  }
  for (let i = 0; i < 6; i += 1) {
    const born = FADE + 0.05 + i * 0.02;
    const age = t - born;
    if (age < 0 || age > 0.9) continue;
    const u = age / 0.9;
    const p = projectWorld(project, {
      x: center.x + (rand(S, i, 910) - 0.5) * 12,
      y: center.y + (rand(S, i, 911) - 0.5) * 8,
      z: 2 + u * (14 + rand(S, i, 912) * 8),
    });
    smokePuff(ctx, project, p, 1 - u, 3 + u * 3, [SOOT, DUST[1], DUST[2]], { aMul: 0.4 });
  }
}

function rect(ctx, x, y, w, h, color, alpha) {
  if (!(w > 0) || !(h > 0) || alpha <= 0) return;
  style(ctx, color, alpha);
  ctx.fillRect(Math.round(x), Math.round(y), Math.max(1, Math.round(w)), Math.max(1, Math.round(h)));
}

/** Depth buckets for the rubble (same idea as the other ground-area samples). */
function partitionsOf(list, center) {
  const pockets = Array.from({ length: POCKETS }, () => []);
  for (const item of list) {
    const u = clamp((item.rest.y - center.y) / (R0 * 2.4) + 0.5, 0, 1);
    const b = clamp(Math.floor(u * POCKETS), 0, POCKETS - 1);
    pockets[b].push(item);
  }
  return pockets.map((items, b) => ({
    b,
    items,
    groundPoint: { x: center.x, y: center.y - R0 * 1.2 + ((b + 0.5) / POCKETS) * R0 * 2.4 },
  }));
}

// ---- sample contract -----------------------------------------------------------------------------

/**
 * @param {number} t effect-local seconds
 * @param {{seed?:number, facing?:{x:number,y:number}, resolveAnchor?:Function}} [options]
 * @returns {import("../lib/host.mjs").ObliqueItem[]}
 */
export function frameAt(t, options = {}) {
  const time = clamp(Number.isFinite(t) ? t : 0, 0, DURATION);
  if (time >= DURATION) return [];
  const seed = sanitizeSeed(options.seed, defaultSeed);
  const center = centerOf(options.resolveAnchor);
  const groundPoint = { x: center.x, y: center.y };
  const items = [];

  // ---- ground layer: rune circle / cracks / gash / scorch tail ---------------------------------------
  items.push(groundItem("summon-rise-circle", groundPoint, (ctx, project) => drawRuneCircle(ctx, project, time, center, seed)));
  items.push(groundItem("summon-rise-scorch", groundPoint, (ctx, project) => drawTail(ctx, project, time, center, seed)));

  // ---- world layer: the summoned silhouette, grit/dust, rubble ---------------------------------------
  if (riseAt(time) > 0) {
    items.push(worldItem("summon-rise-beast", groundPoint, (ctx, project) => drawBeast(ctx, project, time, center, seed)));
  }
  if (time >= BREAK) {
    items.push(worldItem("summon-rise-grit", groundPoint, (ctx, project) => drawGrit(ctx, project, time, center, seed)));
    const rocks = rocksOf(center, seed);
    for (const part of partitionsOf(rocks.all, center)) {
      if (!part.items.length) continue;
      items.push(
        worldItem(`summon-rise-rocks-${part.b}`, part.groundPoint, (ctx, project) => drawRocks(ctx, project, time, part.items, seed)),
      );
    }
  }
  return items;
}

/** Side-view original player (vendored pixelfx summon-rise, MIT) for the horizontal reference canvas. */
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

/** Test/telemetry hooks (not part of the sample interface). */
export const debug = Object.freeze({
  timeline: Object.freeze({
    ign: IGN,
    runes: RUNES,
    break: BREAK,
    eyes: EYES,
    fade: FADE,
    duration: DURATION,
    outerRing: R0,
    innerRing: R1,
    beastHeight: BH,
    beastWidth: BW,
    gravity: G,
    pockets: POCKETS,
  }),
  centerOf,
  ringReveal,
  riseAt,
  visibleRows,
  heightEnvelope,
  rowZ,
  headPoint,
  heatAt,
  runeSites,
  cracksOf,
  rocksOf,
  gritOf,
  shedOf,
  dustOf,
  beastRows: BEAST.runs,
  beastHorns: BEAST.hornRuns,
  beastEyes: BEAST.eyes,
});