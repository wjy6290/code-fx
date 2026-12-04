// Sample — pixelfx lightning/chain-lightning, rebuilt for the fixed-camera oblique pixel prototype.
//
// Side-view original: pixelfx `src/fx/lightning/chain-lightning.js` at 5294518c (see ../vendor/pixelfx/PROVENANCE.md).
// Beats kept: a charge gathers at the hand (WIND), the bolt leaps out and lands on three targets in turn, each
// target flashes / sparks / grounds itself to the floor while the links hum, then the chain snaps link by link
// (HOLD + BREAK per link), the spent channels cool as dotted traces, and the scorch + smoke die out.
//
// Oblique rebuild:
//   * the bolt starts at the caster hand *captured at the fixed cast time* (`resolveAnchor("caster","hand",CAST_T)`),
//     exactly like upstream's fixed HAND point; the pre-cast charge follows the live hand instead;
//   * the three impact points are the fixed-time hit anchors of the three targets: `resolveAnchor("target",
//     "hit",HIT0)` / `resolveAnchor("target2","hit",HIT1)` / `resolveAnchor("target3","hit",HIT2)`. The last point
//     of every jagged bolt segment is copied verbatim from those anchors, so a jump to any time re-lands exactly on
//     the same world point; target2/target3 exist only through this module's exported `scene` descriptor;
//   * links are authored as 3D world polylines (jagged perpendicular offsets in world space), projected per segment
//     and inked as halo/body/core pixel lines; everything stays true world geometry, so depth sorting with the
//     target sprites and the pillar is the host's job;
//   * the host sorts world items by their ground point's projected depth, so every bolt polyline is cut into
//     contiguous *depth runs* at the scene pillar's ground depth (world y = -6): a run whose points are behind the
//     pillar (world y < -6) becomes a world item that is drawn before the pillar sprite and is occluded by it,
//     while a run in front (world y > -6) is drawn after it and covers it. Before this split one bolt item used its
//     midpoint depth, so a trunk that crossed the pillar's depth plane painted over the stone;
//   * each target grounds itself with a jagged arc from its hit anchor down to its feet anchor, a dithered scorch
//     disc on the floor, floor sparks while the channel holds, and a smoke column after it pops.
//
// Timeline deviation (documented in the report): upstream hops land every 0.075 s (roughly two 30 Hz frames per
// hop). The oblique field spreads the three targets over ~150 world units, so the hop cadence is stretched to
// 0.11 s (LEAP 0.07 s); HOLD/BREAK/pop times and the 1.8 s duration are unchanged. Impact times are 0.19/0.30/0.41 s.

import { clamp, ease, fitPalette, len3, rand, randRange, sanitizeSeed, scale3, seg, smooth, sub3, add3, TAU, lerp3 } from "../lib/math.mjs";
import { disc, glowPx, groundDisc, groundRing, linePx, projectWorld, px, sparkle } from "../lib/pixel.mjs";
import { anchorOf } from "../lib/scene.mjs";
import { createSideViewPlayer } from "../lib/refplayer.mjs";
import * as original from "../vendor/pixelfx/src/fx/lightning/chain-lightning.js";

export const id = "chain-lightning";
export const name = "连锁闪电";
export const referenceEffectId = "pixelfx:lightning/chain-lightning";
export const duration = 1.8;
export const loop = false;
export const defaultSeed = 3;
export const description = "手部蓄力 → 闪电从出手手部依次击中三个目标（受击点精确对齐）→ 链条保持并逐段崩解 → 焦痕与余烟消散。";

export const keyframes = Object.freeze([
  { t: 0.06, label: "蓄力汇聚" },
  { t: 0.12, label: "出手（取手部挂点）" },
  { t: 0.19, label: "命中一号目标（受击点）" },
  { t: 0.3, label: "连锁二号目标" },
  { t: 0.41, label: "命中三号目标" },
  { t: 0.78, label: "链条开始崩解" },
  { t: 1.35, label: "余烟 / 焦痕渐隐" },
]);

// 额外目标：目标只通过本样板导出的 scene 注册（宿主负责画角色与色板）。
export const scene = Object.freeze({
  actors: Object.freeze([
    Object.freeze({ id: "target2", name: "二号目标", world: Object.freeze({ x: 34, y: -90 }), palette: "target2" }),
    Object.freeze({
      id: "target3",
      name: "三号目标",
      world: Object.freeze({ x: 120, y: 48 }),
      palette: "target3",
      facing: Object.freeze({ x: -1, y: 0 }),
    }),
  ]),
});

// ---- timeline (seconds, upstream beats with the hop cadence stretched) -----------------------------
const WIND = 0.12; // charge; the bolt leaves the hand here
const CAST_T = WIND;
const GAP = 0.11; // upstream 0.075 — stretched so each hop is readable across the wider oblique field
const LEAP = 0.07;
const HOLD = 0.78; // links start to give out
const BREAK = 0.16;
const DURATION = 1.8;
const SCORCH_FADE0 = 1.35;
const SCORCH_FADE1 = 1.75;
const FLICK_HZ = 15; // upstream re-shapes the bolt every other 30 Hz frame

/** When link i lands on its target (world "on" in upstream). */
export const on = (i) => WIND + i * GAP + LEAP;
/** When link i leaves the hand / previous node. */
export const leapStart = (i) => WIND + i * GAP;
/** When link i starts to give out. */
export const off = (i) => HOLD + i * 0.05;
/** When link i pops (the spent channel + smoke). */
export const popAt = (i) => off(i) + BREAK;

const TARGET_IDS = Object.freeze(["target", "target2", "target3"]);

// ---- depth-correct ink ----------------------------------------------------------------------------
// Ground depth of the scene pillar (world y = -6; documented scene constant — samples do not import the host).
// The host sorts world items by project(groundPoint).y, therefore an item anchored deeper than the pillar
// (world y < -6) is drawn before the pillar sprite and is occluded by it, while a shallower item (world y > -6)
// is drawn after it and covers it.
export const PILLAR_DEPTH = -6;
const DEPTH_EPS = 1e-9;

/**
 * Split a world polyline into contiguous depth runs relative to the pillar's ground depth.
 *
 * Each run is `{ side: "back" | "front", points }`; crossing segments are cut at the interpolated point that lies
 * exactly on the plane and that point is shared by both neighbouring runs, so the projected ink stays continuous.
 * `interpolate: false` groups points without inserting boundary points (used for dotted spent channels).
 */
export function splitDepthRuns(points, options = {}) {
  const depth = Number.isFinite(options.depth) ? options.depth : PILLAR_DEPTH;
  const interpolate = options.interpolate !== false;
  const sideAt = (point) => (point.y < depth - DEPTH_EPS ? "back" : "front");
  const runs = [];
  let current = null;
  const startRun = (side) => {
    current = { side, points: [] };
    runs.push(current);
  };
  for (let i = 0; i < points.length; i += 1) {
    const point = points[i];
    const side = sideAt(point);
    if (i === 0) {
      startRun(side);
      current.points.push(point);
      continue;
    }
    const previous = points[i - 1];
    const previousSide = sideAt(previous);
    if (previousSide === side) {
      current.points.push(point);
      continue;
    }
    if (!interpolate) {
      startRun(side);
      current.points.push(point);
      continue;
    }
    const span = point.y - previous.y;
    const s = span === 0 ? 0 : (depth - previous.y) / span;
    const crossing = {
      x: previous.x + (point.x - previous.x) * s,
      y: depth,
      z: (previous.z ?? 0) + ((point.z ?? 0) - (previous.z ?? 0)) * s,
    };
    current.points.push(crossing);
    startRun(side);
    current.points.push(crossing, point);
  }
  return runs;
}

/**
 * Sort anchor for one depth run: the average of its points. A run's interior points all lie strictly on the run's
 * side of the plane (only the cut points sit on it), so the average keeps the sign — a "back" run anchors at
 * world y < -6 (drawn before the pillar) and a "front" run at y > -6 (drawn after it) — while staying close to the
 * run's visual middle for the relative order against actors.
 */
function runGroundPoint(run) {
  let x = 0;
  let y = 0;
  for (const point of run.points) {
    x += point.x;
    y += point.y;
  }
  return { x: x / run.points.length, y: y / run.points.length };
}

// ---- palettes ------------------------------------------------------------------------------------
// Upstream VOLT / PLASMA palettes (see lightning/_lib.js), plus a magenta ramp so the three targets read apart.
const VOLT = ["#120a33", "#2a1b78", "#4630c0", "#5a62f0", "#58a6ff", "#9ed8ff", "#e4f6ff", "#ffffff"];
const PLASMA = ["#062a36", "#0d5b74", "#1ab8e6", "#4ad3f0", "#7ff3ff", "#b8f8ff", "#e8fdff", "#ffffff"];
const MAGENTA = ["#1c0a24", "#3c1246", "#6e1d7d", "#a62cb4", "#dd55e8", "#ff9cf7", "#ffd9ff", "#ffffff"];
const FIRE = ["#4a1712", "#c9281f", "#f2561d", "#ff8a2a", "#ffc23d", "#ffe26b", "#fff3a6", "#ffffff"];
// Upstream `FIRE_RAMP` runs white-hot -> soot; PALETTES.fire above is dark -> bright, so the heat lookup uses the
// reverse ramp with upstream's `(1 - T)` index formula.
const FIRE_HOT = Object.freeze([...FIRE].reverse());
const SOOT = "#110c16";
const SOOT2 = "#1c1522";

const CHAIN_RAMP = fitPalette(VOLT, 8);
const ACCENTS = Object.freeze([fitPalette(VOLT, 8), fitPalette(PLASMA, 8), fitPalette(MAGENTA, 8)].map((ramp) => Object.freeze(ramp)));

// ---- deterministic geometry ----------------------------------------------------------------------

const fallbackHand = (facing) => ({ x: facing.x * 6, y: facing.y * 6, z: 10 });
const fallbackHit = (facing, i) => ({ x: facing.x * (70 + i * 30), y: facing.y * (70 + i * 30), z: 13 });
const fallbackFeet = (facing, i) => ({ x: facing.x * (70 + i * 30), y: facing.y * (70 + i * 30), z: 0 });

/**
 * Everything the cast commits to at fixed times: the launch hand (0.12 s) and the three hit/feet anchors
 * (0.19 / 0.30 / 0.41 s). Querying fixed times is what makes any seek land on the same chain.
 */
export function castAnchors(resolveAnchor, facing = { x: 1, y: 0 }) {
  const f = facing ?? { x: 1, y: 0 };
  return {
    hand: anchorOf(resolveAnchor, "caster", "hand", CAST_T, fallbackHand(f)),
    hits: TARGET_IDS.map((targetId, i) => anchorOf(resolveAnchor, targetId, "hit", on(i), fallbackHit(f, i))),
    feet: TARGET_IDS.map((targetId, i) => anchorOf(resolveAnchor, targetId, "feet", on(i), fallbackFeet(f, i))),
  };
}

/** The three chain links: hand -> hit0 -> hit1 -> hit2, with their leap/land times. */
export function linksOf(anchors) {
  const nodes = [anchors.hand, ...anchors.hits];
  return Object.freeze(
    [0, 1, 2].map((i) =>
      Object.freeze({
        index: i,
        targetId: TARGET_IDS[i],
        from: nodes[i],
        to: nodes[i + 1],
        start: leapStart(i),
        land: on(i),
      }),
    ),
  );
}

function unitOrZero(v) {
  const l = len3(v);
  return l > 1e-9 ? scale3(v, 1 / l) : { x: 1, y: 0, z: 0 };
}

const cross = (a, b) => ({ x: a.y * b.z - a.z * b.y, y: a.z * b.x - a.x * b.z, z: a.x * b.y - a.y * b.x });

/** Two orthonormal axes perpendicular to the world direction a -> b (jitter lives in this plane). */
function perpendicularFrame(a, b) {
  const d = unitOrZero(sub3(b, a));
  const ref = Math.abs(d.z) < 0.9 ? { x: 0, y: 0, z: 1 } : { x: 1, y: 0, z: 0 };
  const u = unitOrZero(cross(d, ref));
  const v = unitOrZero(cross(d, u));
  return { d, u, v };
}

/**
 * A deterministic jagged 3D bolt polyline from a to b. Only the interior points are displaced; the final point is
 * the exact `b` object values, so the bolt tip equals the fixed-time hit anchor bit for bit.
 * `flick` re-seeds the interior every other 30 Hz frame (upstream re-strikes the link every other frame).
 */
export function jaggedPath(a, b, { seed = defaultSeed, salt = 0, flick = 0, amp = 1 } = {}) {
  const { u, v } = perpendicularFrame(a, b);
  const delta = sub3(b, a);
  const length = Math.max(1e-6, len3(delta));
  const n = Math.max(3, Math.min(24, Math.ceil(length / 5)));
  const swing = Math.min(length * 0.15, 11) * amp;
  const points = [{ x: a.x, y: a.y, z: a.z ?? 0 }];
  for (let k = 1; k < n; k += 1) {
    const s = k / n;
    const taper = Math.sin(Math.PI * s);
    const j1 = rand(seed, salt + k * 7, flick * 13 + 5) * 2 - 1;
    const j2 = rand(seed, salt + k * 7 + 3, flick * 13 + 9) * 2 - 1;
    const o1 = j1 * swing * taper;
    const o2 = j2 * swing * taper;
    points.push({
      x: a.x + delta.x * s + u.x * o1 + v.x * o2,
      y: a.y + delta.y * s + u.y * o1 + v.y * o2,
      z: (a.z ?? 0) + delta.z * s + u.z * o1 + v.z * o2,
    });
  }
  // Exact endpoint: the anchor object values (no arithmetic touches them).
  points.push({ x: b.x, y: b.y, z: b.z ?? 0 });
  return points;
}

/** Jagged path of one link, re-seeded by the current 15 Hz flicker frame. */
export function boltPathOf(link, seed = defaultSeed, flick = 0) {
  return jaggedPath(link.from, link.to, { seed, salt: 500 + link.index * 37, flick, amp: 1 });
}

/** Prefix of a polyline up to arc-length fraction u (1 returns the whole path, including the exact endpoint). */
export function pathPrefix(points, u) {
  if (u >= 1) return points.slice();
  if (u <= 0) return points.slice(0, 2);
  const lengths = [];
  let total = 0;
  for (let i = 0; i < points.length - 1; i += 1) {
    const l = len3(sub3(points[i + 1], points[i]));
    lengths.push(l);
    total += l;
  }
  let remain = total * u;
  const out = [points[0]];
  for (let i = 0; i < lengths.length; i += 1) {
    if (remain >= lengths[i]) {
      remain -= lengths[i];
      out.push(points[i + 1]);
      continue;
    }
    const s = lengths[i] > 1e-9 ? remain / lengths[i] : 0;
    out.push(lerp3(points[i], points[i + 1], s));
    break;
  }
  return out;
}

/**
 * Test/telemetry hook: the full chain polyline at time t, built from the fixed-time anchors. Links land exactly on
 * their target's hit anchor at their impact time, so `chainPathAt(resolveAnchor, facing, impactTime).at(-1)` is the
 * target's `resolveAnchor(<id>, "hit", impactTime)` point (bit-identical).
 */
export function chainPathAt(resolveAnchor, facing = { x: 1, y: 0 }, t = 0, seed = defaultSeed) {
  const anchors = castAnchors(resolveAnchor, facing);
  const links = linksOf(anchors);
  const flick = Math.floor(t * FLICK_HZ);
  const points = [{ x: anchors.hand.x, y: anchors.hand.y, z: anchors.hand.z }];
  for (const link of links) {
    if (t < link.land) break;
    const bolt = boltPathOf(link, sanitizeSeed(seed, defaultSeed), flick);
    for (let i = 1; i < bolt.length; i += 1) points.push(bolt[i]);
  }
  return points;
}

/** Test hook: per-target impact records (fixed times, exact hit/feet anchors, distinct accent ramps). */
export function impactsOf(resolveAnchor, facing = { x: 1, y: 0 }) {
  const anchors = castAnchors(resolveAnchor, facing);
  return TARGET_IDS.map((targetId, i) => ({
    targetId,
    targetIndex: i,
    t: on(i),
    hit: anchors.hits[i],
    feet: anchors.feet[i],
    accent: ACCENTS[i],
  }));
}

/** The pre-cast charge follows the live hand anchor at the queried time. */
export function chargeHand(resolveAnchor, t, facing = { x: 1, y: 0 }) {
  return anchorOf(resolveAnchor, "caster", "hand", t, fallbackHand(facing));
}

/** Upstream link strength: hard first flash, restless hum, then a stuttering break. */
export function level(i, t) {
  const a = t - on(i);
  if (a < 0) return 0;
  const hum = a < 0.1 ? [1, 0.55, 1][Math.floor(a * 30)] ?? 1 : 0.78 + 0.22 * Math.sin(t * 61 + i) * Math.sin(t * 23 + i * 2);
  const b = t - off(i);
  return b < 0 ? hum : b < BREAK ? hum * (1 - b / BREAK) * (Math.floor(b * 60) % 3 === 1 ? 0.5 : 1) : 0;
}

// ---- drawing helpers ------------------------------------------------------------------------------

/** Screen-space jagged arc (midpoint displacement) used for crawl arcs / grounding arcs / hand crackles. */
function crackle(ctx, x0, y0, x1, y1, color, alpha, seed, salt, frame, jag = 0.28) {
  if (alpha <= 0.02) return;
  let points = [
    [x0, y0],
    [x1, y1],
  ];
  for (let depth = 0; depth < 2; depth += 1) {
    const next = [points[0]];
    for (let i = 0; i < points.length - 1; i += 1) {
      const [ax, ay] = points[i];
      const [bx, by] = points[i + 1];
      const l = Math.hypot(bx - ax, by - ay) || 1;
      const off = (rand(seed, salt + i + depth * 7, frame) - 0.5) * 2 * l * jag;
      next.push([(ax + bx) / 2 - ((by - ay) / l) * off, (ay + by) / 2 + ((bx - ax) / l) * off], [bx, by]);
    }
    points = next;
  }
  for (let i = 0; i < points.length - 1; i += 1) {
    linePx(ctx, points[i][0], points[i][1], points[i + 1][0], points[i + 1][1], color, alpha);
  }
}

/**
 * Ink a projected bolt: a wide dim halo (dithered alpha), a pale body, then a white-hot 1 px core, plus a few
 * point glows and joint sparks. Width drops at low strength, matching upstream's thinning trunk / dropped forks.
 */
function drawBolt(ctx, project, worldPoints, k, ramp, opts = {}) {
  if (k <= 0.02 || worldPoints.length < 2) return;
  const { thin = false, light = true } = opts;
  const screen = worldPoints.map((point) => projectWorld(project, point));
  const haloWidth = thin ? 0 : k > 0.7 ? 2 : 1;
  // halo
  for (let i = 0; i < screen.length - 1; i += 1) {
    const a = screen[i];
    const b = screen[i + 1];
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const l = Math.hypot(dx, dy) || 1;
    const nx = -dy / l;
    const ny = dx / l;
    for (let w = -haloWidth; w <= haloWidth; w += 1) {
      if (w === 0) continue;
      linePx(ctx, a.x + nx * w * 0.9, a.y + ny * w * 0.9, b.x + nx * w * 0.9, b.y + ny * w * 0.9, ramp[2], 0.5 * k * (1 - Math.abs(w) / (haloWidth + 1)));
    }
  }
  // body
  for (let i = 0; i < screen.length - 1; i += 1) {
    linePx(ctx, screen[i].x, screen[i].y, screen[i + 1].x, screen[i + 1].y, ramp[4], 0.9 * k);
  }
  // core
  for (let i = 0; i < screen.length - 1; i += 1) {
    linePx(ctx, screen[i].x, screen[i].y, screen[i + 1].x, screen[i + 1].y, k > 0.8 ? ramp[7] : ramp[6], k);
  }
  if (!light) return;
  const stride = Math.max(3, Math.floor(screen.length / 6));
  for (let i = 2; i < screen.length - 1; i += stride) {
    glowPx(ctx, screen[i].x, screen[i].y, thin ? 5 : 8, ramp[4], 0.14 * k);
  }
}

/** Hot head of a bolt that is still in flight (upstream `upTo`): white node + accent glow. */
function drawLeapTip(ctx, project, worldPoint, linkIndex) {
  const tip = projectWorld(project, worldPoint);
  disc(ctx, tip.x, tip.y, 2, "#ffffff", 0.95);
  glowPx(ctx, tip.x, tip.y, 12, ACCENTS[linkIndex][5], 0.55);
}

/**
 * Everything one link paints at time `t`, as flat drawing pieces: the trunk (leap prefix or held bolt), the fresh
 * forks, or the dotted spent trace. `frameAt` cuts each piece into depth runs and emits one world item per run.
 */
function linkInkPieces(link, time, seed, flick) {
  const k = level(link.index, time);
  if (time < link.land) {
    // the leap: the bolt races from the previous node with a hot head (upstream `upTo`)
    const u = ease.outQuad(seg(time, link.start, link.land));
    const partial = pathPrefix(boltPathOf(link, seed, flick), u);
    return [
      Object.freeze({
        points: partial,
        tip: true,
        draw(ctx, project, points) {
          drawBolt(ctx, project, points, 0.85, CHAIN_RAMP, { light: false });
        },
      }),
    ];
  }
  if (k > 0.02) {
    const pieces = [
      Object.freeze({
        points: boltPathOf(link, seed, flick),
        draw(ctx, project, points) {
          drawBolt(ctx, project, points, k, CHAIN_RAMP);
        },
      }),
    ];
    // forks split off the trunk (upstream draws thinner forks while the link is fresh)
    if (k > 0.5) {
      for (let j = 0; j < 2; j += 1) {
        if (rand(seed, 3000 + link.index * 20 + j, flick) > 0.55) continue;
        const u = 0.25 + rand(seed, 3100 + link.index * 20 + j, flick) * 0.5;
        const base = lerp3(link.from, link.to, u);
        const dir = unitOrZero({
          x: rand(seed, 3200 + link.index * 20 + j, flick) * 2 - 1,
          y: rand(seed, 3300 + link.index * 20 + j, flick) * 2 - 1,
          z: rand(seed, 3400 + link.index * 20 + j, flick) * 2 - 1,
        });
        const length = len3(sub3(link.to, link.from)) * (0.16 + rand(seed, 3500 + link.index * 20 + j, flick) * 0.24);
        const end = add3(base, scale3(dir, length));
        const fork = jaggedPath(base, end, { seed, salt: 3600 + link.index * 20 + j, flick, amp: 0.8 });
        pieces.push(
          Object.freeze({
            points: fork,
            draw(ctx, project, points) {
              drawBolt(ctx, project, points, k * 0.7, CHAIN_RAMP, { thin: true, light: false });
            },
          }),
        );
      }
    }
    return pieces;
  }
  // spent channel: a dotted trace that cools and goes (upstream `trace`)
  const spentAge = time - popAt(link.index);
  if (spentAge >= 0 && spentAge < 0.35) {
    const g = 1 - spentAge / 0.35;
    const bolt = boltPathOf(link, seed, flick);
    const dots = [];
    for (let i = 0; i < bolt.length; i += 2) dots.push(bolt[i]);
    return [
      Object.freeze({
        points: dots,
        interpolate: false,
        draw(ctx, project, points) {
          for (const point of points) {
            const q = projectWorld(project, point);
            px(ctx, q.x, q.y, g > 0.5 ? CHAIN_RAMP[4] : CHAIN_RAMP[2], g * 0.9);
          }
        },
      }),
    ];
  }
  return [];
}

/**
 * Emit one world item per contiguous depth run of one link. Back runs anchor behind the pillar (the host draws them
 * before the pillar sprite, so the stone occludes their ink); front runs anchor in front (drawn after the pillar, so
 * their ink covers the stone). The piece's last run also paints the in-flight bolt head when the piece has a tip.
 */
function pushLinkInkRuns(items, link, time, seed, flick) {
  const counter = { value: 0 };
  for (const piece of linkInkPieces(link, time, seed, flick)) {
    const runs = splitDepthRuns(piece.points, { interpolate: piece.interpolate !== false });
    runs.forEach((run, runIndex) => {
      const isLast = runIndex === runs.length - 1;
      items.push({
        id: `chain-link-${link.index}-${run.side}-${counter.value}`,
        layer: "world",
        groundPoint: runGroundPoint(run),
        linkIndex: link.index,
        targetId: link.targetId,
        depthSide: run.side,
        draw(ctx, project) {
          piece.draw(ctx, project, run.points);
          if (piece.tip === true && isLast) drawLeapTip(ctx, project, run.points[run.points.length - 1], link.index);
        },
      });
      counter.value += 1;
    });
  }
}

function drawChargeNode(ctx, project, t, hand, seed) {
  const p = projectWorld(project, hand);
  const k = clamp(t / WIND);
  // streaks drawn into the hand (upstream: STREAK particles accelerating inwards)
  for (let j = 0; j < 10; j += 1) {
    const phase = ((t / WIND) * 1.7 + j / 10) % 1;
    const distance = 8 + 16 * (1 - phase);
    const a = rand(seed, 700 + j, 2) * TAU + phase * 1.5;
    const x = p.x + Math.cos(a) * distance;
    const y = p.y + Math.sin(a) * distance * 0.8;
    const x2 = p.x + Math.cos(a) * (distance + 4);
    const y2 = p.y + Math.sin(a) * (distance + 4) * 0.8;
    linePx(ctx, x2, y2, x, y, j % 2 ? ACCENTS[0][5] : ACCENTS[0][4], 0.32 * (1 - phase * 0.5));
    px(ctx, x, y, ACCENTS[0][6], 0.85);
  }
  const r = (1.2 + 2.4 * k + Math.sin(t * 53) * 0.4) * Math.min(1, k * 1.5);
  if (r > 0.4) {
    disc(ctx, p.x, p.y, r + 1.4, ACCENTS[0][3], 0.85);
    disc(ctx, p.x, p.y, r + 0.7, ACCENTS[0][5], 0.95);
    disc(ctx, p.x, p.y, r * 0.5, "#ffffff", 1);
    glowPx(ctx, p.x, p.y, 13 + 7 * k, ACCENTS[0][4], 0.4);
    if (t > WIND * 0.5) {
      const frame = Math.floor(t * 30);
      const a = rand(seed, 5, frame) * TAU;
      const d = 4 + rand(seed, 6, frame) * 4;
      crackle(ctx, p.x, p.y, p.x + Math.cos(a) * d, p.y + Math.sin(a) * d, ACCENTS[0][5], 0.6, seed, 40, frame, 0.3);
    }
  }
}

function drawHandNode(ctx, project, t, capturedHand, seed) {
  const k = level(0, t);
  if (k <= 0.02) return;
  const p = projectWorld(project, capturedHand);
  const frame = Math.floor(t * 30);
  const r = (1.2 + 1.6 * k + Math.sin(t * 53) * 0.4) * Math.min(1, k * 1.5);
  disc(ctx, p.x, p.y, r + 1.2, ACCENTS[0][4], 0.85 * k);
  disc(ctx, p.x, p.y, r, ACCENTS[0][6], 0.95 * k);
  disc(ctx, p.x, p.y, r * 0.5, "#ffffff", k);
  glowPx(ctx, p.x, p.y, 16, ACCENTS[0][4], 0.5 * k);
  const a = rand(seed, 9, frame) * TAU;
  const d = 5 + rand(seed, 10, frame) * 4;
  crackle(ctx, p.x, p.y, p.x + Math.cos(a) * d, p.y + Math.sin(a) * d, ACCENTS[0][5], 0.7 * k, seed, 70, frame, 0.35);
}

function drawHitNode(ctx, project, t, impact, seed) {
  const idx = impact.targetIndex;
  const accent = impact.accent;
  const p = projectWorld(project, impact.hit);
  const age = t - impact.t;
  const frame = Math.floor(t * 30);

  // landing flash: a white core collapse, exactly upstream's 0.09 s flash
  if (age >= 0 && age < 0.09) {
    const q = age / 0.09;
    disc(ctx, p.x, p.y, 6 * (1 - q) + 1.5, accent[5], 0.95);
    disc(ctx, p.x, p.y, 5 * (1 - q), "#ffffff", 0.95);
    sparkle(ctx, p.x, p.y, Math.round(9 * (1 - q)), accent[6], accent[4], 0.7);
    glowPx(ctx, p.x, p.y, 14 + 10 * (1 - q), accent[5], 0.35);
  }

  // the held node: a humming ball with arcs crawling over it and a grounding arc to the floor
  const k = level(idx, t);
  if (k > 0.05) {
    const r = (2.6 + Math.sin(t * 47 + idx) * 0.7) * k;
    disc(ctx, p.x, p.y, r + 1.7, accent[3], 0.7 * k);
    disc(ctx, p.x, p.y, r + 0.8, accent[5], 0.9 * k);
    disc(ctx, p.x, p.y, r * 0.6, "#ffffff", k);
    glowPx(ctx, p.x, p.y, 20, accent[4], 0.4 * k);
    glowPx(ctx, p.x, p.y, 8, accent[6], 0.45 * k);
    // arcs crawling over the target as if it were caught in the current
    const arcs = age < 0.12 ? 2 : 1;
    for (let j = 0; j < arcs; j += 1) {
      const a0 = rand(seed, 800 + idx * 10 + j, frame) * TAU;
      const sign = rand(seed, 900 + idx * 10 + j, frame) < 0.5 ? -1 : 1;
      const a1 = a0 + sign * randRange(seed, 1000 + idx * 10 + j, frame, 0.5, 1);
      const d0 = randRange(seed, 1100 + idx * 10 + j, frame, 4, 6);
      const d1 = randRange(seed, 1200 + idx * 10 + j, frame, 5, 8);
      crackle(
        ctx,
        p.x + Math.cos(a0) * d0,
        p.y + Math.sin(a0) * d0,
        p.x + Math.cos(a1) * d1,
        p.y + Math.sin(a1) * d1,
        accent[5],
        0.65 * k,
        seed,
        1300 + idx * 20 + j,
        frame,
        0.35,
      );
    }
    // grounding arc: the target discharges into the floor below it
    if (rand(seed, 1400 + idx, frame) < 0.8) {
      const feet = projectWorld(project, impact.feet);
      crackle(ctx, p.x + randRange(seed, 1500 + idx, frame, -2, 2), p.y + 2, feet.x, feet.y, accent[5], 0.7 * k, seed, 1600 + idx, frame, 0.4);
      glowPx(ctx, feet.x, feet.y, 10, accent[4], 0.35 * k);
      px(ctx, feet.x, feet.y, "#ffffff", 0.85 * k);
    }
  }

  // sparks shed while the channel holds
  if (age >= 0 && t < off(idx)) {
    for (let j = 0; j < 3; j += 1) {
      if (rand(seed, 1700 + idx * 10 + j, frame) > 0.5) continue;
      const a = rand(seed, 1800 + idx * 10 + j, frame) * TAU;
      const speed = randRange(seed, 1900 + idx * 10 + j, frame, 20, 70);
      const travel = randRange(seed, 2000 + idx * 10 + j, frame, 0.05, 0.2);
      const x = p.x + Math.cos(a) * speed * travel;
      const y = p.y + Math.sin(a) * speed * travel + 120 * travel * travel;
      linePx(ctx, p.x, p.y, x, y, accent[4], 0.5);
      px(ctx, x, y, accent[6], 0.8);
    }
  }

  // the snap: one last pop, then the spent channel smokes and cools
  const popAge = t - popAt(idx);
  if (popAge >= 0) {
    const pop = clamp(1 - popAge / 0.35);
    if (pop > 0.02) {
      for (let j = 0; j < 7; j += 1) {
        const life = 0.12 + rand(seed, 2100 + idx * 20 + j, 11) * 0.18;
        if (popAge > life) continue;
        const a = rand(seed, 2200 + idx * 20 + j, 11) * TAU;
        const speed = randRange(seed, 2300 + idx * 20 + j, 11, 40, 140);
        const travel = popAge;
        const x = p.x + Math.cos(a) * speed * travel;
        const y = p.y + Math.sin(a) * speed * travel - 30 * travel + 150 * travel * travel;
        px(ctx, x, y, pop > 0.5 ? accent[6] : accent[4], pop);
      }
      sparkle(ctx, p.x, p.y, Math.round(7 * pop), accent[6], accent[4], 0.8 * pop);
      glowPx(ctx, p.x, p.y, 12, accent[5], 0.4 * pop);
    }
    // smoke column, closed-form puffs that outlive the last pop and carry the sample to its duration
    for (let j = 0; j < 11; j += 1) {
      const spawn = popAt(idx) + j * 0.045;
      const life = 0.62 + rand(seed, 2400 + idx * 20 + j, 7) * 0.22;
      const a = t - spawn;
      if (a < 0 || a > life) continue;
      const u = a / life;
      const world = {
        x: impact.hit.x + (rand(seed, 2500 + idx * 20 + j, 7) - 0.5) * 14 + Math.sin(a * 3 + j) * 2,
        y: impact.hit.y + (rand(seed, 2600 + idx * 20 + j, 7) - 0.5) * 10,
        z: impact.hit.z + 5 + a * (16 + j * 1.6),
      };
      const q = projectWorld(project, world);
      // a small dithered puff that swells as it rises (upstream spawns 2.5-3.5 px smoke discs at the pop)
      const radius = 1 + Math.round(2 * Math.min(1, u * 2.5));
      disc(ctx, q.x, q.y, radius, u < 0.35 ? "#5a4f7a" : "#2a2430", (1 - u) * (u < 0.12 ? u / 0.12 : 1) * 0.62);
      if (u < 0.3) px(ctx, q.x, q.y, "#7a6a9a", (1 - u / 0.3) * 0.5);
    }
    // cooling ash flakes drifting down from the spent channel
    for (let j = 0; j < 5; j += 1) {
      const spawn = popAt(idx) + 0.04 + j * 0.09;
      const life = 0.5 + rand(seed, 3000 + idx * 20 + j, 13) * 0.35;
      const a = t - spawn;
      if (a < 0 || a > life) continue;
      const u = a / life;
      const world = {
        x: impact.hit.x + (rand(seed, 3100 + idx * 20 + j, 13) - 0.5) * 10 + Math.sin(a * 2.2 + j) * 3,
        y: impact.hit.y + (rand(seed, 3200 + idx * 20 + j, 13) - 0.5) * 8,
        z: Math.max(1, impact.hit.z + 8 - a * (22 + j * 3)),
      };
      const q = projectWorld(project, world);
      px(ctx, q.x, q.y, u < 0.4 ? accent[3] : "#5b5566", (1 - u) * 0.75);
      if (u < 0.25) px(ctx, q.x + 1, q.y, accent[5], (1 - u) * 0.5);
    }
  }
}

function drawScorchLayer(ctx, project, t, impact, seed) {
  const idx = impact.targetIndex;
  const accent = impact.accent;
  const age = t - impact.t;
  if (age < 0) return;
  const fade = 1 - smooth(SCORCH_FADE0, SCORCH_FADE1, t);
  if (fade <= 0.02) return;
  const feet = impact.feet;
  const heat = Math.min(1, age / 0.2) * Math.pow(clamp(1 - (t - off(idx)) / 0.7), 1.3) * 0.9;
  const grow = ease.outCubic(Math.min(1, age / 0.25));
  const radius = 7 + 4 * grow;
  // heat scorch: white-hot centre cooling through the fire ramp to soot (upstream `scorch`)
  groundDisc(ctx, project, feet, radius, {
    step: 1,
    alphaAt(u, wx, wy) {
      const n = rand(seed, Math.round(wx) * 131 + Math.round(wy) + idx * 977, 41);
      const T = heat * (1.25 - u) - n * 0.35;
      return T > 0.06 ? fade * 0.9 : u < 0.9 ? fade * 0.55 : 0;
    },
    colorAt(u, wx, wy) {
      const n = rand(seed, Math.round(wx) * 131 + Math.round(wy) + idx * 977, 41);
      const T = heat * (1.25 - u) - n * 0.35;
      if (T > 0.06) {
        // FIRE_HOT: index 0 = white-hot ... index n-1 = cold ember (upstream FIRE_RAMP order)
        const step = Math.min(FIRE_HOT.length - 1, Math.floor((1 - Math.min(1, T)) * (FIRE_HOT.length - 1)));
        return FIRE_HOT[step];
      }
      return n > 0.5 ? SOOT2 : SOOT;
    },
  });
  // the floor light under a held node (accent-tinted, so the three targets stay distinguishable on the ground too)
  const k = level(idx, t);
  if (k > 0.05) {
    groundDisc(ctx, project, feet, 15, {
      step: 2,
      alphaAt: (u) => 0.13 * k * (1 - u),
      colorAt: () => accent[4],
    });
    groundRing(ctx, project, feet, { radius: 10 + 3 * Math.sin(t * 21 + idx), color: accent[5], alpha: 0.18 * k, segments: 40 });
  }
  // cooling ember cracks in the scorch
  const emberHeat = Math.max(0, heat - 0.15);
  if (emberHeat > 0.02) {
    for (let i = 0; i < 7; i += 1) {
      const a = rand(seed, 2700 + idx * 10 + i, 9) * TAU;
      const d = radius * Math.sqrt(rand(seed, 2800 + idx * 10 + i, 9));
      const q = projectWorld(project, { x: feet.x + Math.cos(a) * d, y: feet.y + Math.sin(a) * d, z: 0 });
      px(ctx, q.x, q.y, emberHeat > 0.5 ? FIRE[4] : FIRE[2], emberHeat * (0.4 + 0.6 * rand(seed, 2900 + idx * 10 + i, 9)));
    }
  }
}

// ---- sample contract ------------------------------------------------------------------------------

/**
 * @param {number} t effect-local seconds
 * @param {{seed?:number, facing?:{x:number,y:number}, resolveAnchor?:Function}} [options]
 * @returns {import("../lib/host.mjs").ObliqueItem[]}
 */
export function frameAt(t, options = {}) {
  // Negative times clamp to the first frame; the one-shot timeline is empty by contract from `duration` on.
  const time = clamp(Number.isFinite(t) ? t : 0, 0, DURATION);
  if (time >= DURATION) return [];
  const seed = sanitizeSeed(options.seed, defaultSeed);
  const facing = options.facing ?? { x: 1, y: 0 };
  const resolveAnchor = options.resolveAnchor;

  const anchors = castAnchors(resolveAnchor, facing);
  const links = linksOf(anchors);
  const impacts = impactsOf(resolveAnchor, facing);
  const flick = Math.floor(time * FLICK_HZ);
  const items = [];

  // ---- ground layer: scorch + floor light for every target that has been hit ----------------------
  for (const impact of impacts) {
    if (time < impact.t) continue;
    items.push({
      id: `chain-scorch-${impact.targetId}`,
      layer: "ground",
      groundPoint: { x: impact.feet.x, y: impact.feet.y },
      draw(ctx, project) {
        drawScorchLayer(ctx, project, time, impact, seed);
      },
    });
  }

  // ---- world layer: pre-cast charge at the live hand --------------------------------------------
  if (time < WIND) {
    const hand = chargeHand(resolveAnchor, time, facing);
    items.push({
      id: "chain-charge",
      layer: "world",
      groundPoint: { x: hand.x, y: hand.y },
      actor: "caster",
      relativeOrder: 1,
      draw(ctx, project) {
        drawChargeNode(ctx, project, time, hand, seed);
      },
    });
  }

  // ---- world layer: the captured hand holds the chain -------------------------------------------
  if (time >= WIND && time < popAt(0) + 0.05) {
    items.push({
      id: "chain-hand",
      layer: "world",
      groundPoint: { x: anchors.hand.x, y: anchors.hand.y },
      actor: "caster",
      relativeOrder: 1,
      draw(ctx, project) {
        drawHandNode(ctx, project, time, anchors.hand, seed);
      },
    });
  }

  // ---- world layer: the three links, cut into depth runs (leap / held bolt / spent trace) ----------
  for (const link of links) {
    if (time < link.start) continue;
    pushLinkInkRuns(items, link, time, seed, flick);
  }

  // ---- world layer: per-target impact nodes (flash / arcs / grounding / pop / smoke) ---------------
  for (const impact of impacts) {
    if (time < impact.t) continue;
    items.push({
      id: `chain-hit-${impact.targetId}`,
      layer: "world",
      groundPoint: { x: impact.feet.x, y: impact.feet.y },
      targetId: impact.targetId,
      targetIndex: impact.targetIndex,
      hitWorld: impact.hit,
      draw(ctx, project) {
        drawHitNode(ctx, project, time, impact, seed);
      },
    });
  }

  return items;
}

/** Side-view original player (vendored pixelfx chain-lightning, MIT) for the horizontal reference canvas. */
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
    wind: WIND,
    castTime: CAST_T,
    gap: GAP,
    leap: LEAP,
    hold: HOLD,
    break: BREAK,
    flickHz: FLICK_HZ,
    popTimes: Object.freeze([popAt(0), popAt(1), popAt(2)]),
    impactTimes: Object.freeze([on(0), on(1), on(2)]),
    scorchFade: Object.freeze([SCORCH_FADE0, SCORCH_FADE1]),
    duration: DURATION,
  }),
  targetIds: TARGET_IDS,
  accents: ACCENTS,
  ramp: CHAIN_RAMP,
  pillarDepth: PILLAR_DEPTH,
  castAnchors,
  linksOf,
  boltPathOf,
  jaggedPath,
  pathPrefix,
  chainPathAt,
  impactsOf,
  chargeHand,
  level,
  on,
  off,
  popAt,
  leapStart,
  splitDepthRuns,
});