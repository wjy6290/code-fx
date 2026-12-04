// Sample — pixelfx impacts/ground-slam, rebuilt for the fixed-camera oblique pixel prototype.
//
// Side-view original: pixelfx `src/fx/impacts/ground-slam.js` at 5294518c (vendored byte-identically under
// ../vendor/pixelfx, MIT — see PROVENANCE.md; the rocks/grit/dust recipes are from Sprite Fusion's explosion,
// MIT). Beats kept: something lands hard — the floor flashes and cracks, two crescent shock waves race out along
// it, a dust wave and a tall dust cloud rise, rocks erupt, bounce and settle, and everything fades over the scorch.
//
// Oblique rebuild:
//   * the impact is committed to the caster's `feet` anchor at the hit instant (a fixed world point), so the dent,
//     cracks, both shock rings, the dust wave and every rock/grit landing point are world-plane geometry projected
//     through the host; the pre-impact beat (a 0.12 s energy gather at the feet) makes the hit frame readable when
//     jumping to time;
//   * the two shock fronts are real ground-width annuli (several projected world rings per front), each with a
//     closed-form radius and its own dust crest riding the front;
//   * rocks and grit are closed-form ballistic bodies with a real height z(t), tumble and a floor landing
//     (`debug.rocksOf(...).zAt/landT`); the rocks are split into ground-depth buckets so the host sorts them
//     behind/in front of the caster like the original's `drawBack`/`draw` split;
//   * the floor flash is a projected ground star (long rays lying on the floor) plus hot crack glow; the cracks cool
//     from white-hot through the stone ramp to soot, and the scorch fades out right at the end.

import {
  PAL,
  TAU,
  ballistic,
  clamp,
  debrisChunk,
  ease,
  fitPalette,
  glowPx,
  groundCracks,
  groundDisc,
  groundItem,
  groundNovaBand,
  groundRing,
  groundScorch,
  hotFirst,
  linePx,
  makeR,
  projectWorld,
  px,
  rand,
  randRange,
  sanitizeSeed,
  smooth,
  sparkle,
  style,
  tabulate,
  anchorAt,
  worldItem,
} from "./_g2.mjs";
import { createSideViewPlayer } from "../lib/refplayer.mjs";
import * as original from "../vendor/pixelfx/src/fx/impacts/ground-slam.js";

export const id = "ground-slam";
export const name = "砸地冲击";
export const referenceEffectId = "pixelfx:impacts/ground-slam";
export const duration = 3.2;
export const loop = false;
export const defaultSeed = 5;
export const description =
  "施法者脚点蓄力 0.12s → 砸地瞬间：地面白闪 + 放射星芒、凹陷裂纹外扩、两道新月冲击环先后碾过地面、尘浪与高尘柱升起、碎石带着真实高度喷出并弹跳落定、裂缝余烬冷却；3.2s 清空。";

export const keyframes = Object.freeze([
  { t: 0.06, label: "脚点蓄力 / 地面微光" },
  { t: 0.12, label: "砸地瞬间：白闪 + 星芒" },
  { t: 0.22, label: "裂纹 / 两道冲击环起跑" },
  { t: 0.4, label: "尘浪与高尘柱" },
  { t: 0.72, label: "碎石腾空 / 裂纹余热" },
  { t: 1.5, label: "碎石弹跳落定" },
  { t: 2.6, label: "尘土沉降 / 焦痕渐隐" },
  { t: 3.1, label: "余尘（清尾）" },
]);

// ---- timeline (seconds; upstream impact FX keep their own beats) --------------------------------
const DURATION = 3.2;
const IMPACT = 0.12; // the slam lands (a short visible wind-up makes the hit frame seekable)
const WAVE = 0.6; // the shock fronts run out in this time (upstream WAVE)
const REACH = 90; // world units — upstream options.reach 104 remapped for the 320x180 oblique frame
const G = 300; // world units / s^2 for the rock/grit bodies
const POCKETS = 6; // rock depth buckets

const FIRE = ["#2a1712", "#5e2c1c", "#a4502a", "#e8893a", "#ffc764", "#fff0b4", "#ffffff"];
const C = fitPalette(FIRE, 7); // dark -> bright (upstream ground-slam palette)
const HOT = hotFirst(C);
const STONE = ["#655b7a", "#4a4263", "#342d45", "#8a8094", "#b8b0c6"];
const DUST = ["#8a8496", "#7d7280", "#6e6470", "#5b5566", "#4a4652"];
const GRIT = ["#655b7a", "#4a4263", "#342d45"];
const SOOT = PAL.soot;

/** The impact centre: the caster's feet at the slam instant (host anchor, else the scene fallback). */
export function impactCenter(resolveAnchor) {
  return anchorAt(resolveAnchor, "caster", "feet", IMPACT, { x: -70, y: 34, z: 0 });
}

/** Accept either a resolver or an already-resolved ground point (internal drawing passes the centre). */
const centerOf = (resolveAnchorOrCenter) => {
  if (typeof resolveAnchorOrCenter === "function") return impactCenter(resolveAnchorOrCenter);
  if (resolveAnchorOrCenter && Number.isFinite(resolveAnchorOrCenter.x)) return resolveAnchorOrCenter;
  return impactCenter(resolveAnchorOrCenter);
};

/** Shock front radius (world units) at effect-local time t (upstream `front`). */
export function frontRadius(t) {
  if (t < IMPACT) return 0;
  return 7 + (REACH - 7) * ease.outCubic(clamp((t - IMPACT) / WAVE));
}

/** Heat of the cracks/crater: cools over 0.8 s (upstream `heat`). */
export function heatAt(t) {
  return Math.pow(clamp(1 - (t - IMPACT) / 0.8), 1.4);
}

/** Rocks: heavy chunks with real z, tumble and a one-bounce landing (upstream 20 rocks, remapped). */
export function rocksOf(resolveAnchor, seed = defaultSeed) {
  const S = sanitizeSeed(seed, defaultSeed);
  const center = centerOf(resolveAnchor);
  return tabulate(S, 16, 200, (r, i) => {
    const big = i < 3 ? 4 : r.int(1, 3);
    const a = (i / 16) * TAU + r.range(-0.3, 0.3);
    const speed = big > 3 ? r.range(18, 38) : r.range(28, 66);
    const body = ballistic(IMPACT, {
      x0: center.x + r.range(-7, 7),
      y0: center.y + r.range(-4, 4),
      z0: r.range(0.5, 2.5),
      vx: Math.cos(a) * speed,
      vy: Math.sin(a) * speed * 0.55,
      vz: r.range(100, 250),
      g: G,
      bounce: 1,
      restitution: 0.34,
    });
    const rest = body.groundAt(body.landT + 1e-6);
    return {
      i,
      big,
      body,
      landT: body.landT,
      peakZ: body.peakZ,
      rest,
      size: big > 3 ? 3 : big,
      color: GRIT[i % GRIT.length],
      spin: r.range(0, TAU),
      spinV: r.range(-14, 14),
      heat: r.range(0.3, 0.85),
    };
  });
}

/** Grit: fast low chips, no bounce, with an exact floor landing. */
export function gritOf(resolveAnchor, seed = defaultSeed) {
  const S = sanitizeSeed(seed, defaultSeed);
  const center = centerOf(resolveAnchor);
  return tabulate(S, 34, 260, (r, i) => {
    const a = (i / 34) * TAU + r.range(-0.35, 0.35);
    const speed = r.range(36, 96);
    const body = ballistic(IMPACT + r.range(0, 0.03), {
      x0: center.x + r.range(-6, 6),
      y0: center.y + r.range(-3, 3),
      z0: r.range(0.4, 1.6),
      vx: Math.cos(a) * speed,
      vy: Math.sin(a) * speed * 0.55,
      vz: r.range(50, 160),
      g: G,
    });
    return { i, body, life: r.range(0.8, 1.9), landT: body.landT, color: GRIT[i % GRIT.length] };
  });
}

/** The dust column: core puffs shooting up and spreading, side puffs rolling at the foot. */
export function dustColumnOf(resolveAnchor, seed = defaultSeed) {
  const S = sanitizeSeed(seed, defaultSeed);
  const center = centerOf(resolveAnchor);
  return tabulate(S, 20, 320, (r, i) => {
    const core = i < 12;
    const side = r.sign();
    return {
      i,
      core,
      born: IMPACT + r.range(0, 0.08),
      life: r.range(1.6, 2.6),
      x: center.x + (core ? r.range(-5, 5) : side * r.range(4, 12)),
      y: center.y + (core ? r.range(-4, 5) : side * r.range(2, 8)),
      rise: core ? r.range(44, 92) : r.range(8, 26),
      size: core ? r.range(3.4, 6.2) : r.range(3, 5.4),
      drift: r.range(-10, 10),
    };
  });
}

/** The dust wave riding each front out: puffs at fixed ground offsets with a real height. */
export function dustWaveOf(resolveAnchor, seed = defaultSeed) {
  const S = sanitizeSeed(seed, defaultSeed);
  const center = centerOf(resolveAnchor);
  return tabulate(S, 34, 400, (r, i) => ({
    i,
    a: (i / 34) * TAU + r.range(-0.1, 0.1),
    born: IMPACT + r.range(0.01, 0.5),
    life: r.range(0.5, 1.05),
    billow: r.range(0.4, 1.15),
    rangeK: r.range(0.86, 1.16),
    size: r.range(2.4, 4.6),
    drift: r.range(-9, 9),
    lit: r.chance(0.45),
  }));
}

// ---- drawing -----------------------------------------------------------------------------------

/** Screen-space star of light rays lying on the floor at the impact point (the upstream burst star). */
function drawImpactStar(ctx, project, t, center) {
  const age = t - IMPACT;
  if (age < 0 || age > 0.14) return;
  const k = age < 0.07 ? 1 : 0.5;
  const fade = 1 - age / 0.14;
  const p = projectWorld(project, { x: center.x, y: center.y, z: 0.3 });
  const rays = [
    { a: 0.0, len: 38 },
    { a: Math.PI, len: 38 },
    { a: 0.35, len: 20 },
    { a: Math.PI - 0.35, len: 20 },
    { a: Math.PI / 2, len: 17 },
    { a: -Math.PI / 2, len: 22 },
    { a: 0.9, len: 12 },
    { a: -0.9, len: 12 },
  ];
  for (const ray of rays) {
    const len = ray.len * (0.6 + 0.4 * fade);
    const ex = p.x + Math.cos(ray.a) * len;
    const ey = p.y + Math.sin(ray.a) * len * 0.55;
    linePx(ctx, p.x, p.y, ex, ey, fade > 0.5 ? "#ffffff" : C[5], (0.85 + 0.15 * fade) * fade);
    if (len > 16) linePx(ctx, p.x, p.y + 1, ex, ey + 1, C[3], 0.5 * fade);
  }
  sparkle(ctx, p.x, p.y, Math.round(8 * fade) + 2, "#ffffff", C[5], 0.9 * fade);
  glowPx(ctx, p.x, p.y, 12 + 22 * fade, C[4], 0.5 * fade);
  px(ctx, p.x, p.y, "#ffffff", 1);
}

/** The dent + cracks + scorch: the floor's own scarring, glowing while hot then cooling to soot. */
function drawScar(ctx, project, t, center, seed) {
  const age = t - IMPACT;
  if (age < 0) return;
  const fade = Math.max(0.05, 1 - smooth(DURATION - 0.85, DURATION - 0.08, t));
  const heat = heatAt(t);
  // the shallow dish under the feet, its lips thrown up either side
  groundDisc(ctx, project, center, 13, {
    step: 1,
    alphaAt: (u) => (u < 0.5 ? 0.5 : 0.32) * fade,
    colorAt: (u, wx, wy) => {
      const n = rand(seed, Math.round(wx * 2), Math.round(wy * 2), 41);
      if (u < 0.35) return heat > 0.25 && n < 0.18 ? C[4] : "#16131c";
      return n > 0.6 ? "#4a4652" : "#241f2d";
    },
  });
  groundRing(ctx, project, center, { radius: 12.6, color: STONE[3], alpha: 0.3 * fade });
  groundRing(ctx, project, center, { radius: 9.6, color: STONE[2], alpha: 0.38 * fade });
  // craters' hot heart
  if (heat > 0.03) {
    groundDisc(ctx, project, center, 9, {
      step: 2,
      alphaAt: (u) => 0.55 * heat * (1 - u) * (1 - u),
      colorAt: (u) => (u < 0.4 ? C[6] : C[4]),
    });
    groundRing(ctx, project, center, { radius: 16 * ease.outCubic(clamp(age / 0.25)), color: C[5], alpha: 0.3 * heat, segments: 40 });
  }
  // the Lichtenberg cracks it splits in the floor, cooling from white-hot to soot
  groundCracks(ctx, project, center, {
    reach: Math.max(8, REACH * 0.62 * ease.outCubic(clamp(age / 0.22))),
    count: 10,
    seed,
    alpha: fade * 0.95,
    color: "#2a2432",
    hotColor: heat > 0.04 ? (heat > 0.55 ? "#fff0b4" : heat > 0.3 ? C[4] : C[3]) : null,
    width: 1.6,
    fork: 0.7,
  });
  // embers caught in the cracks, flickering as they cool (upstream `embers`)
  const emberK = Math.max(0, heat - 0.12);
  if (emberK > 0.02) {
    for (let i = 0; i < 10; i += 1) {
      const r = makeR(seed, i, 77);
      const a = r.range(0, TAU);
      const d = r.range(6, 34);
      const p = projectWorld(project, { x: center.x + Math.cos(a) * d, y: center.y + Math.sin(a) * d, z: 0.3 });
      const flick = 0.6 + 0.4 * Math.sin(t * 23 + i * 2.1);
      px(ctx, p.x, p.y, emberK * flick > 0.5 ? C[4] : C[3], emberK * flick * fade);
    }
  }
  groundScorch(ctx, project, center, 24, {
    t,
    t0: IMPACT,
    seed,
    alpha: 0.9,
    fade,
    ramp: SOOT,
    emberRamp: C,
    embers: 1,
    hotLife: 1.3,
  });
}

/** The two shock fronts: projected world-plane annuli (a fast warm dust front and a slightly later stone front). */
function drawShock(ctx, project, t, center, seed) {
  const age = t - IMPACT;
  if (age < 0 || age > WAVE + 0.3) return;
  const S = sanitizeSeed(seed, defaultSeed);
  const FRONTS = [
    { lag: 0, k: 1, reach: 1, layers: [C[6], C[5], C[3]] },
    { lag: 0.1, k: 0.78, reach: 0.94, layers: [STONE[4], STONE[3], STONE[2]] },
  ];
  for (const front of FRONTS) {
    const local = t - front.lag;
    const localAge = local - IMPACT;
    if (localAge < 0 || localAge > WAVE + 0.12) continue;
    const u = clamp(localAge / (WAVE + 0.1));
    const fr = frontRadius(local) * front.reach;
    const k = (u < 0.7 ? 1 : (1 - u) / 0.3) * front.k;
    if (fr > 1.5) {
      groundNovaBand(ctx, project, center, {
        radius: fr,
        thickness: Math.max(1, 4 * Math.pow(1 - u, 0.8)),
        alpha: k,
        hot: false,
        ramp: C,
        layers: [
          { inset: 0, color: front.layers[0], alpha: 0.9 * k },
          { inset: 2, color: front.layers[1], alpha: 0.7 * k },
          { inset: 4, color: front.layers[2], alpha: 0.5 * k },
        ],
        segments: Math.max(40, Math.ceil(fr * 1.7)),
      });
    }
    // the crisp lit leading edge of the fast front
    if (u < 0.55) {
      const a = Math.pow(1 - u / 0.55, 1.2) * 0.5 * front.k;
      groundRing(ctx, project, center, { radius: fr + 2, color: front === FRONTS[0] ? "#fff0b4" : STONE[4], alpha: a });
      groundRing(ctx, project, center, { radius: fr + 1, color: DUST[3], alpha: a * 0.7 });
    }
  }
  const u = clamp(age / (WAVE + 0.1));
  const fr = frontRadius(t);
  // the dust wave riding the front: world point + real height, rolling outward
  const wave = dustWaveOf({ x: center.x, y: center.y, z: 0 }, seed);
  for (const puff of wave) {
    const a = t - puff.born;
    if (a < 0 || a > puff.life) continue;
    const p = pingPong(u);
    const rr = Math.min(REACH + 2, fr * puff.rangeK + 6);
    const z = 1 + puff.billow * (2.5 + 9 * p) + randRange(S, puff.i, 501, 0, 2.5);
    const world = { x: center.x + Math.cos(puff.a) * (rr + puff.drift * (a / puff.life)), y: center.y + Math.sin(puff.a) * rr, z };
    const q = projectWorld(project, world);
    const size = puff.size * (1 + 0.55 * p);
    const alpha = Math.min(1, a / 0.08) * (1 - p) * 0.5;
    if (size < 0.6) continue;
    for (let dy = -Math.round(size); dy <= Math.round(size); dy += 1) {
      const w = Math.floor(size * Math.sqrt(Math.max(0, 1 - (dy * dy) / (size * size))));
      style(ctx, dy < 0 && puff.lit ? "#bdb6cc" : DUST[2], alpha * 0.8);
      ctx.fillRect(Math.round(q.x) - w, Math.round(q.y) + dy, w * 2 + 1, 1);
    }
  }
}

/** A triangular ping-pong 0->1->0 used to fade the dust wave crest in and out. */
const pingPong = (u) => (u < 0.5 ? u * 2 : (1 - u) * 2);

/** Rocks and grit: closed-form bodies with tumble, flight, landing and a rest pose. */
function drawDebris(ctx, project, t, rocks, grit) {
  for (const rock of rocks) {
    if (t < rock.body.born) continue;
    const fade = 1 - smooth(DURATION - 0.7, DURATION - 0.1, t);
    const heat = clamp(rock.heat - (t - IMPACT) * 0.28);
    debrisChunk(ctx, project, t, rock.body, {
      shape: "rock",
      size: rock.size,
      colors: GRIT,
      heat,
      spin: rock.spin,
      spinV: rock.spinV,
      seed: rock.i,
      i: rock.i,
      alpha: fade,
    });
  }
  for (const g of grit) {
    if (t < g.body.born) continue;
    if (t > g.body.born + g.life) continue;
    const fade = 1 - smooth(DURATION - 0.7, DURATION - 0.1, t);
    const pos = g.body.groundAt(t);
    const z = g.body.zAt(t);
    const p = projectWorld(project, { x: pos.x, y: pos.y, z: Math.max(0.2, z) });
    const k = clamp(1 - (t - g.body.born) / g.life);
    style(ctx, g.color, k * fade);
    ctx.fillRect(Math.round(p.x), Math.round(p.y), 1, 1);
    if (z > 2) {
      style(ctx, STONE[4], 0.35 * k * fade);
      ctx.fillRect(Math.round(p.x) - 1, Math.round(p.y) + 1, 1, 1);
    }
  }
}

/** The tall dust column + the low fog bank: soft puffs rising / rolling with a real height. */
function drawDustColumn(ctx, project, t, center, seed) {
  const age = t - IMPACT;
  if (age < 0) return;
  const fade = Math.max(0.06, 1 - smooth(DURATION - 0.75, DURATION - 0.06, t));
  for (const puff of dustColumnOf({ x: center.x, y: center.y, z: 0 }, seed)) {
    const a = t - puff.born;
    if (a < 0 || a > puff.life) continue;
    const u = a / puff.life;
    const rise = puff.rise * ease.outCubic(clamp(a / (puff.life * 0.75)));
    const world = { x: puff.x + puff.drift * a * 0.4, y: puff.y, z: 1.5 + rise };
    const q = projectWorld(project, world);
    const size = puff.size * (0.7 + u * 1.0) * (1 - u * 0.35);
    const alpha = Math.min(1, a * 8) * (1 - u) * 0.4 * fade;
    if (size < 0.5) continue;
    for (let dy = -Math.round(size); dy <= Math.round(size); dy += 1) {
      const w = Math.floor(size * Math.sqrt(Math.max(0, 1 - (dy * dy) / (size * size))));
      style(ctx, dy < -size * 0.2 ? "#a49baa" : DUST[2], alpha * 0.75);
      ctx.fillRect(Math.round(q.x) - w, Math.round(q.y) + dy, w * 2 + 1, 1);
    }
  }
}

// ---- sample contract ---------------------------------------------------------------------------

/**
 * @param {number} t effect-local seconds
 * @param {{seed?:number, facing?:{x:number,y:number}, resolveAnchor?:Function}} [options]
 * @returns {import("../lib/host.mjs").ObliqueItem[]}
 */
export function frameAt(t, options = {}) {
  const time = clamp(Number.isFinite(t) ? t : 0, 0, DURATION);
  if (time >= DURATION) return [];
  const seed = sanitizeSeed(options.seed, defaultSeed);
  const resolveAnchor = options.resolveAnchor;
  const center = impactCenter(resolveAnchor);
  const groundPoint = { x: center.x, y: center.y };
  const items = [];

  // ---- pre-impact: a short energy gather on the floor at the feet --------------------------------
  if (time < IMPACT) {
    items.push(
      groundItem("ground-slam-gather", groundPoint, (ctx, project) => {
        const k = clamp(time / IMPACT);
        groundDisc(ctx, project, center, 4 + 6 * k, { step: 2, alphaAt: (u) => 0.2 * k * (1 - u), colorAt: () => C[3] });
        groundRing(ctx, project, center, { radius: 14 * (1 - k) + 4, color: C[4], alpha: 0.35 * k, segments: 24 });
        const p = projectWorld(project, { x: center.x, y: center.y, z: 0.3 });
        glowPx(ctx, p.x, p.y, 5 + 8 * k, C[3], 0.3 * k);
      }),
    );
  }

  // ---- ground layer: dent/cracks/scorch, the two shock fronts, ember floor ------------------------
  if (time >= IMPACT) {
    items.push(groundItem("ground-slam-scar", groundPoint, (ctx, project) => drawScar(ctx, project, time, center, seed)));
    if (time < IMPACT + WAVE + 0.16) {
      items.push(groundItem("ground-slam-shock", groundPoint, (ctx, project) => drawShock(ctx, project, time, center, seed)));
    }
  }
  // the impact star-flash on the floor
  if (time >= IMPACT && time < IMPACT + 0.14) {
    items.push(groundItem("ground-slam-flash", groundPoint, (ctx, project) => drawImpactStar(ctx, project, time, center)));
  }

  // ---- world layer: the dust column / wave (real z) -----------------------------------------------
  if (time >= IMPACT && time < DURATION) {
    items.push(worldItem("ground-slam-dust", groundPoint, (ctx, project) => drawDustColumn(ctx, project, time, center, seed)));
  }

  // ---- world layer: rocks split into ground-depth buckets so they sort round the caster -----------
  if (time >= IMPACT) {
    const rocks = rocksOf(resolveAnchor, seed);
    const grit = gritOf(resolveAnchor, seed);
    const pockets = Array.from({ length: POCKETS }, () => []);
    for (const rock of rocks) {
      const p = rock.rest;
      const u = clamp(((p.y - center.y) / 46 + 1) / 2, 0, 1);
      const b = clamp(Math.floor(u * POCKETS), 0, POCKETS - 1);
      pockets[b].push(rock);
    }
    for (let b = 0; b < POCKETS; b += 1) {
      if (!pockets[b].length) continue;
      const bandY = -46 + ((b + 0.5) / POCKETS) * 92;
      items.push(
        worldItem(`ground-slam-rocks-${b}`, { x: center.x, y: center.y + bandY }, (ctx, project) => drawDebris(ctx, project, time, pockets[b], [])),
      );
    }
    items.push(worldItem("ground-slam-grit", groundPoint, (ctx, project) => drawDebris(ctx, project, time, [], grit)));
  }

  // ---- world layer: the flash bloom over the dent --------------------------------------------------
  if (time >= IMPACT && time < IMPACT + 0.1) {
    items.push(
      worldItem("ground-slam-bloom", groundPoint, (ctx, project) => {
        const age = time - IMPACT;
        const k = 1 - age / 0.1;
        const p = projectWorld(project, { x: center.x, y: center.y, z: 2 });
        glowPx(ctx, p.x, p.y, 10 + 26 * k, C[4], 0.6 * k);
        glowPx(ctx, p.x, p.y, 6 + 10 * k, "#ffffff", 0.7 * k);
        sparkle(ctx, p.x, p.y, Math.round(12 * k), C[5], C[3], 0.5 * k);
        px(ctx, p.x, p.y, "#ffffff", 1);
      }),
    );
  }

  // ---- world layer: the embers standing over the hot cracks ---------------------------------------
  if (time > IMPACT && time < IMPACT + 1.6) {
    items.push(
      worldItem("ground-slam-embers", groundPoint, (ctx, project) => {
        const S = sanitizeSeed(seed, defaultSeed);
        const heat = heatAt(time);
        if (heat <= 0.03) return;
        for (let i = 0; i < 14; i += 1) {
          const r = makeR(S, i, 900);
          const a = r.range(0, TAU);
          const d = r.range(4, 30);
          const rise = r.range(4, 22) * (1 - heat);
          const world = { x: center.x + Math.cos(a) * d, y: center.y + Math.sin(a) * d, z: 1 + rise };
          const p = projectWorld(project, world);
          const flick = 0.5 + 0.5 * Math.sin(time * 26 + i * 2.3);
          px(ctx, p.x, p.y, flick > 0.6 ? C[5] : C[3], heat * flick);
          if (flick > 0.85) glowPx(ctx, p.x, p.y, 3, C[4], 0.25 * heat);
        }
      }),
    );
  }

  return items;
}

/** Side-view original player (vendored pixelfx ground-slam, MIT) for the horizontal reference canvas. */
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
    impact: IMPACT,
    wave: WAVE,
    reach: REACH,
    gravity: G,
    pockets: POCKETS,
    duration: DURATION,
  }),
  impactCenter,
  frontRadius,
  heatAt,
  rocksOf,
  gritOf,
  dustColumnOf,
  dustWaveOf,
  pingPong,
});