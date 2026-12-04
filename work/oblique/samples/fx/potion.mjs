// Sample — pixelfx pickups/potion, rebuilt for the fixed-camera oblique pixel prototype.
//
// Side-view original: pixelfx `src/fx/pickups/potion.js` at 5294518c (vendored byte-identically under
// ../vendor/pixelfx, MIT — see PROVENANCE.md). Beats kept: a round glass flask of glowing magenta brew rocks in
// the air; the brew sloshes (its surface stays roughly level and lags the rock); bubbles rise through it, grow,
// and pop at the surface in a little arc of light with two flecks; light glows through the glass and is thrown on
// the floor; thin curled wisps rise off the cork; a glint now and then runs on the glass. Every beat is an integer
// number of cycles per loop.
//
// Oblique rebuild:
//   * the flask is a *fixed world point*: `site = target feet at t=0 + a fixed offset`, anchored once at t=0 so a
//     walking actor can never drag the pickup;
//   * the flask body hovers at a real world height and is a screen-facing billboard drawn at
//     `project({x: site.x, y: site.y, z})`; the z bob lifts the whole sprite, while the floor keeps a contact
//     shadow (shrinks and fades as the flask rises) and the brew's light pool on exactly the same (x, y);
//   * the bubbles / brew surface / glass glints live in the flask's own billboard frame (they are *inside* the
//     glass), but the cork wisps are real world points: they start at the cork's world height and rise in world z
//     with a widening sway, projected through the host camera;
//   * the 2.4 s loop is the upstream cycle, unchanged. Frame time is quantised to whole milliseconds and reduced
//     modulo the cycle, so `frameAt(t)` === `frameAt(t + k*duration)` bit-identically; the rock, hover, slosh and
//     floor pulse are integer cycles, and exactly ten bubbles + seven wisps are born per loop, never at phase 0.

import { TAU, clamp, fitPalette, mixHex, rand, randRange, sanitizeSeed } from "../lib/math.mjs";
import { ellipseFill, glowPx, groundDisc, px } from "../lib/pixel.mjs";
import { anchorOf } from "../lib/scene.mjs";
import { createSideViewPlayer } from "../lib/refplayer.mjs";
import * as original from "../vendor/pixelfx/src/fx/pickups/potion.js";

export const id = "potion";
export const name = "发光药水瓶";
export const referenceEffectId = "pixelfx:pickups/potion";
export const duration = 2.4;
export const loop = true;
export const defaultSeed = 5;
export const description =
  "固定世界点的圆玻璃药水瓶悬浮摇晃：药水晃荡、气泡上升并在液面破裂、光透过玻璃、软木塞冒出卷曲薄雾；同点地面影随高度缩小 + 品红光池，2.4s 无缝循环。";

export const keyframes = Object.freeze([
  { t: 0.3, label: "药水瓶向左摇晃" },
  { t: 0.72, label: "气泡升到液面" },
  { t: 1.14, label: "破裂的弧光与飞沫" },
  { t: 1.5, label: "软木塞薄雾卷起" },
  { t: 1.98, label: "玻璃受光一闪" },
  { t: 2.34, label: "回摇到循环起点" },
]);

// ---- loop clock -----------------------------------------------------------------------------------

const DUR = duration;
const DUR_MS = Math.round(DUR * 1000);

/** Loop-safe frame time: quantised to whole milliseconds, reduced modulo the cycle. */
export function loopTime(t) {
  const ms = Number.isFinite(t) ? Math.round(t * 1000) : 0;
  const q = ((ms % DUR_MS) + DUR_MS) % DUR_MS;
  return { time: q / 1000, phase: q / DUR_MS };
}

const wrapPhase = (phase) => ((phase % 1) + 1) % 1;
const inWindow = (phase, p0, len) => p0 <= phase && phase < p0 + len;

// ---- palettes (upstream defaults) -----------------------------------------------------------------

const REF_PALETTE = Array.isArray(original.meta.options?.palette)
  ? original.meta.options.palette
  : ["#1a0516", "#3d0a33", "#701560", "#b0228f", "#f53cd1", "#ff86e6", "#ffd2f6", "#ffffff"];
const BREW = fitPalette(REF_PALETTE, 8);
const CORK = fitPalette(["#2a160c", "#4e2c16", "#7a4a26", "#a8703a", "#d09a5a"], 5);
const INK = "#120d1a";
const GLASS = "#2a2236";
const WHITE = "#ffffff";
const SHADOW = "#0b0810";

// ---- fixed world site -----------------------------------------------------------------------------

/** The flask hangs this far (world units) from the target's feet *at t=0* — a fixed world point. */
export const SITE_OFFSET = Object.freeze({ x: 28, y: 16 });

/** World ground point of the pickup. Only queries the anchor at t=0, so a moving actor cannot drag it. */
export function siteOf(resolveAnchor) {
  const feet = anchorOf(resolveAnchor, "target", "feet", 0, { x: 0, y: 0, z: 0 });
  return { x: feet.x + SITE_OFFSET.x, y: feet.y + SITE_OFFSET.y, z: 0 };
}

// ---- flask geometry (upstream local units, scaled into design pixels) ------------------------------

const SCALE = 1.8;
const BODY_Z = 33; // world height of the bulb centre above the floor
const BOB = 3.2; // world z bob amplitude (one cycle per loop)
const TILT_AMP = 0.13; // upstream `tilt = 0.13*sin(TAU*ph + 0.4)` (one cycle per loop)
const TILT_PHASE = 0.4;
const RB = 7; // bulb radius (upstream units)
const NECK = 2;
const LIP = -12;
const CORK_TOP = -16;
const BODY_R = RB * SCALE; // bulb radius in design px
const BODY_TOP = -(CORK_TOP - 1) * SCALE; // sprite extent above the centre, design px
const BODY_BOTTOM = (RB + 1) * SCALE;
const BUBBLES = 10;
const WISPS = 7;
const BUBBLE_POP = 0.25; // seconds the little pop arc lives after the bubble reaches the surface
const WISP_TRAIL = 9;

/** Upstream `surface(x, ph)`: the brew's sloshing surface height in local units (y down). 3 sloshes/loop. */
export function surfaceAt(xUp, phase) {
  return -0.5 + 0.17 * Math.sin(phase * TAU - 0.9) * xUp + 0.45 * Math.sin(xUp * 0.85 + phase * TAU * 3);
}

/** Complete pure state of the flask at a loop phase — the single source of truth for draw and tests. */
export function poseAt(phase) {
  const p = wrapPhase(phase);
  const z = BODY_Z + BOB * Math.sin(p * TAU);
  const tilt = TILT_AMP * Math.sin(p * TAU + TILT_PHASE);
  const hNorm = clamp((z - (BODY_Z - BOB)) / (2 * BOB));
  const rx = 6.8 - 1.6 * hNorm;
  return {
    phase: p,
    z,
    tilt,
    hNorm,
    shadow: { rx, ry: rx * 0.42, alpha: 0.48 - 0.16 * hNorm },
    glint: (() => {
      const g = ((p + 0.2) % 0.5) / 0.5; // two glass glints per loop
      return g < 0.16 ? { g, k: Math.sin((g / 0.16) * Math.PI) } : null;
    })(),
  };
}

/** Projected sprite centre of the flask at this phase (integer design pixel, same rounding as the raster). */
export function centreOf(site, pose, project) {
  const p = project({ x: site.x, y: site.y, z: pose.z });
  return { x: Math.round(p.x), y: Math.round(p.y) };
}

/** World height of the cork's top, derived from the sprite's local offset and the host's height scale. */
export function corkTopZOf(site, pose, project) {
  const zPx = project({ x: site.x, y: site.y, z: 0 }).y - project({ x: site.x, y: site.y, z: 1 }).y;
  return pose.z + (-(CORK_TOP - 1) * SCALE) / zPx;
}

// ---- bubbles (closed-form "cycle": 10 births per loop, evenly spaced) ------------------------------

/** The ten bubbles: each is born at its own fixed phase (i + 0.5)/10 and pops before the loop wraps. */
export function bubblesOf(seed = defaultSeed) {
  const S = sanitizeSeed(seed, defaultSeed);
  return Array.from({ length: BUBBLES }, (_, i) => {
    const vy = randRange(S, i, 20, 7, 13); // upstream units / s
    const x0 = randRange(S, i, 21, -4, 4);
    const reach = (5.5 - surfaceAt(x0, (i + 0.5) / BUBBLES)) / vy; // seconds to the surface
    return {
      i,
      born: (i + 0.5) / BUBBLES, // loop phase
      vy,
      x0,
      sway: randRange(S, i, 22, 5, 9),
      swayPhase: rand(S, i, 23) * TAU,
      r0: randRange(S, i, 24, 0.6, 1.7),
      reach,
      life: reach + BUBBLE_POP,
    };
  });
}

/**
 * Pure state of one bubble at a loop phase. `local` is in the flask's own (upstream) frame; when `popped` the
 * bubble is above the brew's surface and draws the little pop arc instead of the bubble body.
 */
export function bubbleAt(site, bubble, phase) {
  const p = wrapPhase(phase);
  const age = (((p - bubble.born) % 1) + 1) % 1 * DUR; // seconds since birth
  const life = bubble.life;
  const active = age < life;
  const sway = Math.sin(age * bubble.sway + bubble.swayPhase) * 0.7;
  const x = bubble.x0 + sway;
  const y = 5.5 - bubble.vy * age;
  const top = surfaceAt(x, wrapPhase(p + age / DUR));
  const popped = active && y <= top + 0.8;
  const popK = popped ? clamp((top + 0.8 - y) / 3) : 0;
  return {
    active,
    age,
    life,
    u: age / life,
    local: { x, y },
    surface: top,
    popped,
    popK,
    popEnded: active && popped && popK >= 1,
  };
}

/** All ten bubbles' state at a loop phase. */
export function bubblesAt(site, phase, seed = defaultSeed) {
  return bubblesOf(seed).map((bubble) => ({ bubble, ...bubbleAt(site, bubble, phase) }));
}

// ---- cork wisps (real world points rising in z) ----------------------------------------------------

/** The seven wisps curling off the cork: each born at its own fixed phase, lives < one loop. */
export function wispsOf(seed = defaultSeed) {
  const S = sanitizeSeed(seed, defaultSeed) + 1;
  return Array.from({ length: WISPS }, (_, i) => ({
    i,
    born: (i + 0.5) / WISPS,
    life: randRange(S, i, 20, 1.2, 1.8),
    side: rand(S, i, 21) < 0.5 ? -1 : 1,
    f: randRange(S, i, 22, 3, 4.5),
    phase0: rand(S, i, 23) * TAU,
    rise: randRange(S, i, 24, 13, 19), // world z units / s
    x0: randRange(S, i, 25, -1, 1),
  }));
}

/** One point of a wisp's trail, `age` seconds after its birth, in world coordinates. */
export function wispPointAt(site, corkTopZ, wisp, age) {
  const lateral = (wisp.x0 + Math.sin(age * wisp.f + wisp.phase0) * (0.8 + age * 2.4)) * wisp.side;
  return { x: site.x + lateral, y: site.y, z: corkTopZ + age * wisp.rise };
}

/** All live wisps' trails at a loop phase (oldest point first, head last). */
export function wispsAt(site, corkTopZ, phase, seed = defaultSeed) {
  const p = wrapPhase(phase);
  return wispsOf(seed).map((wisp) => {
    const age = (((p - wisp.born) % 1) + 1) % 1 * DUR;
    const alive = age < wisp.life;
    const trail = [];
    if (alive) {
      for (let k = 0; k < WISP_TRAIL; k += 1) {
        const a = age - k * 0.04;
        if (a < 0) break;
        trail.push({ k, age: a, world: wispPointAt(site, corkTopZ, wisp, a) });
      }
    }
    return { wisp, age, alive, trail };
  });
}

// ---- drawing: the flask billboard ----------------------------------------------------------------

/** The flask sprite in its own local frame (upstream units, scaled by SCALE), shaded like upstream. */
function drawFlaskSprite(ctx, project, site, pose, seed) {
  const centre = centreOf(site, pose, project);
  const cx = centre.x;
  const cy = centre.y;
  const ct = Math.cos(pose.tilt);
  const st = Math.sin(pose.tilt);
  const halfW = Math.ceil((RB + 3) * SCALE) + 2;
  const halfH = Math.ceil(-CORK_TOP * SCALE) + 3;
  const w = halfW * 2 + 1;
  const h = halfH * 2 + 1;
  const mask = new Uint8Array(w * h);
  const colors = new Array(w * h);
  for (let j = 0; j < h; j += 1) {
    const dy = j - halfH;
    for (let i = 0; i < w; i += 1) {
      const dx = i - halfW;
      const fx = (dx * ct + dy * st) / SCALE;
      const fy = (-dx * st + dy * ct) / SCALE;
      const wx = dx / SCALE;
      const wy = dy / SCALE;
      const d = Math.hypot(fx, fy);
      let color = null;
      // the cork, the lip, the neck and the bulb, in the flask's own frame
      if (fy < LIP - 0.5 && fy >= CORK_TOP && Math.abs(fx) <= NECK + 0.2) {
        color = CORK[fy < CORK_TOP + 1 ? 4 : fx < -0.6 ? 3 : fx > 1 ? 1 : 2];
      } else if (fy >= LIP - 0.5 && fy < LIP + 1 && Math.abs(fx) <= NECK + 1.4) {
        color = fx < 0 ? mixHex(WHITE, BREW[6], 0.4) : mixHex(GLASS, BREW[5], 0.45);
      } else {
        const inNeck = fy >= LIP + 1 && fy < -RB + 2 && Math.abs(fx) <= NECK + 0.6;
        if (d > RB && !inNeck) {
          mask[j * w + i] = 0;
          continue;
        }
        const wall = inNeck ? Math.abs(fx) > NECK - 0.5 : d > RB - 1;
        // the brew: below its sloshing surface, glowing from within, a bright skin on top
        const s = surfaceAt(wx, pose.phase);
        const depth = wy - s;
        if (!wall && !inNeck && depth > 0) {
          const core = 1 - Math.hypot(wx * 0.85, wy - 1.8) / RB;
          if (depth < 0.9) {
            color = wx < -1.5 && wx > -4.5 ? WHITE : BREW[6];
          } else {
            let k = core > 0.62 ? 5 : core > 0.38 ? 4 : core > 0.18 ? 3 : 2;
            if (depth < 1.9 && k < 5) k += 1;
            if (wx > 1.5 && wy > 2) k -= 1;
            color = BREW[Math.max(2, Math.min(6, k))];
          }
        } else if (wall) {
          // the glass: catching light on its left, showing the brew through its lower half
          const lit = (-fx * 0.75 - fy * 0.66) / Math.max(1, d);
          if (inNeck) color = fx < 0 ? mixHex(GLASS, BREW[6], 0.55) : mixHex(GLASS, BREW[5], 0.3);
          else if (lit > 0.82) color = mixHex(WHITE, BREW[6], 0.3);
          else if (lit > 0.3) color = mixHex(GLASS, BREW[6], 0.5);
          else color = depth > 0 ? BREW[3] : mixHex(GLASS, BREW[5], 0.28);
        } else {
          color = GLASS; // empty glass above the brew
        }
      }
      if (color) {
        mask[j * w + i] = 1;
        colors[j * w + i] = color;
      }
    }
  }
  // 1 px ink outline around everything drawn. The outline is written back into the same mask (value 2) and only
  // *filled* pixels (value 1) count as neighbours, otherwise the rim would keep growing and fill the whole box.
  for (let j = 0; j < h; j += 1) {
    for (let i = 0; i < w; i += 1) {
      const idx = j * w + i;
      if (mask[idx]) continue;
      const near =
        (i > 0 && mask[idx - 1] === 1) ||
        (i < w - 1 && mask[idx + 1] === 1) ||
        (j > 0 && mask[idx - w] === 1) ||
        (j < h - 1 && mask[idx + w] === 1);
      if (near) {
        mask[idx] = 2;
        colors[idx] = INK;
      }
    }
  }
  for (let j = 0; j < h; j += 1) {
    for (let i = 0; i < w; i += 1) {
      const idx = j * w + i;
      if (mask[idx]) px(ctx, cx + (i - halfW), cy + (j - halfH), colors[idx]);
    }
  }
  // a curved streak of light on the glass and a pin-point (upstream)
  for (let a = 3.45; a < 4.35; a += 0.04) {
    const lx = Math.cos(a + pose.tilt) * (RB - 2.2) * SCALE;
    const ly = Math.sin(a + pose.tilt) * (RB - 2.2) * SCALE;
    px(ctx, cx + lx, cy + ly, a > 3.7 && a < 4.1 ? WHITE : mixHex(WHITE, BREW[6], 0.5));
  }
  px(ctx, cx + (2 * Math.cos(pose.tilt) + 3 * Math.sin(pose.tilt)) * SCALE, cy - 3 * SCALE, WHITE);
  void seed;
}

/** Bubbles rising inside the brew and popping at its surface (drawn in the flask's own frame). */
function drawBubbles(ctx, project, site, pose, seed) {
  const centre = centreOf(site, pose, project);
  for (const state of bubblesAt(site, pose.phase, seed)) {
    if (!state.active) continue;
    const { x, y } = state.local;
    const sx = centre.x + x * SCALE;
    const sy = centre.y + y * SCALE;
    if (state.popped) {
      // the pop: a little arc of light and two flecks thrown up
      const k = state.popK;
      if (k >= 1) continue;
      const topPx = centre.y + state.surface * SCALE;
      for (let a = Math.PI; a < TAU; a += 0.6) {
        const rr = (1 + k * 2) * SCALE;
        px(ctx, sx + Math.cos(a) * rr, topPx - 0.5 * SCALE + Math.sin(a) * rr * 0.5, k < 0.5 ? WHITE : BREW[6], 1 - k);
      }
      const bubble = state.bubble;
      px(ctx, sx - 1, topPx - 1.5 * SCALE - k * 3, BREW[6], 1 - k);
      px(ctx, sx + 1.5, topPx - 2 * SCALE - k * 4, WHITE, 1 - k);
      void bubble;
      continue;
    }
    const r = state.bubble.r0 * (0.7 + 0.5 * state.u) * SCALE;
    if (r < 0.95) {
      px(ctx, sx, sy, BREW[6]);
    } else {
      px(ctx, sx, sy, BREW[3]);
      px(ctx, sx + 1, sy, BREW[6]);
      px(ctx, sx, sy - 1, WHITE);
      px(ctx, sx + 1, sy - 1, BREW[6]);
      if (r > 1.4 * SCALE) {
        px(ctx, sx - 1, sy, BREW[5]);
        px(ctx, sx, sy + 1, BREW[4]);
      }
      glowPx(ctx, sx + 0.5, sy, 3, BREW[6], 0.15);
    }
  }
}

/** The flask item: glow through the glass, the bottle, bubbles, glint. */
function drawFlask(ctx, project, site, pose, seed) {
  const centre = centreOf(site, pose, project);
  glowPx(ctx, centre.x, centre.y + 2, 20, BREW[4], 0.22);
  drawFlaskSprite(ctx, project, site, pose, seed);
  drawBubbles(ctx, project, site, pose, seed);
  glowPx(ctx, centre.x, centre.y + 2, 10, BREW[5], 0.38 + 0.08 * Math.sin(pose.phase * TAU * 2));
  if (pose.glint) {
    glowPx(ctx, centre.x - 4 * SCALE, centre.y - 4 * SCALE, 4, WHITE, 0.3 * pose.glint.k);
    px(ctx, centre.x - 4 * SCALE, centre.y - 4 * SCALE, WHITE, pose.glint.k);
  }
}

/** Floor light thrown through the brew pulses twice per loop (integer cycles, seamless). */
export function poolBreatheAt(phase) {
  return 0.85 + 0.15 * Math.sin(wrapPhase(phase) * TAU * 2);
}

/** Wisps curling up off the cork: real world points projected through the host camera. */
function drawWisps(ctx, project, site, pose, seed) {
  const corkTopZ = corkTopZOf(site, pose, project);
  for (const wisp of wispsAt(site, corkTopZ, pose.phase, seed)) {
    if (!wisp.alive) continue;
    for (const point of wisp.trail) {
      const p = project(point.world);
      const k = (1 - point.age / wisp.wisp.life) * Math.min(1, point.age / 0.15) * (1 - point.k / WISP_TRAIL);
      if (k <= 0) continue;
      px(ctx, p.x, p.y, point.k === 0 ? WHITE : point.k < 3 ? BREW[6] : BREW[5], k * 1.4);
      if (point.k === 0) glowPx(ctx, p.x, p.y, 4, BREW[5], 0.3 * k);
    }
  }
}

// ---- drawing: the floor --------------------------------------------------------------------------

function drawShadow(ctx, project, site, pose) {
  const p = project({ x: site.x, y: site.y, z: 0 });
  ellipseFill(ctx, p.x, p.y, pose.shadow.rx, pose.shadow.ry, SHADOW, pose.shadow.alpha);
  ellipseFill(ctx, p.x, p.y, pose.shadow.rx * 0.55, pose.shadow.ry * 0.55, "#05040a", pose.shadow.alpha * 0.7);
}

function drawPool(ctx, project, site, pose) {
  // light thrown on the floor through the brew, pulsing twice a loop
  const breathe = poolBreatheAt(pose.phase);
  groundDisc(ctx, project, site, 17, {
    step: 2,
    alphaAt: (u) => 0.3 * (1 - u) * (1 - u) * breathe,
    colorAt: () => BREW[5],
  });
  groundDisc(ctx, project, site, 8, {
    step: 1,
    alphaAt: (u) => 0.34 * (1 - u) * breathe,
    colorAt: () => BREW[4],
  });
  groundDisc(ctx, project, site, 4, {
    step: 1,
    alphaAt: (u) => 0.5 * (1 - u),
    colorAt: () => BREW[6],
  });
}

// ---- sample contract ------------------------------------------------------------------------------

/**
 * @param {number} t effect-local seconds (looped: any t is reduced modulo `duration`)
 * @param {{seed?:number, facing?:{x:number,y:number}, resolveAnchor?:Function}} [options]
 */
export function frameAt(t, options = {}) {
  const { phase } = loopTime(t);
  const seed = sanitizeSeed(options.seed, defaultSeed);
  const site = siteOf(options.resolveAnchor);
  const pose = poseAt(phase);
  const groundPoint = { x: site.x, y: site.y };
  return [
    {
      id: "potion-shadow",
      layer: "ground",
      groundPoint,
      draw(ctx, project) {
        drawShadow(ctx, project, site, pose);
      },
    },
    {
      id: "potion-pool",
      layer: "ground",
      groundPoint,
      draw(ctx, project) {
        drawPool(ctx, project, site, pose);
      },
    },
    {
      id: "potion-flask",
      layer: "world",
      groundPoint,
      height: pose.z,
      draw(ctx, project) {
        drawFlask(ctx, project, site, pose, seed);
      },
    },
    {
      id: "potion-wisps",
      layer: "world",
      groundPoint,
      height: pose.z + 30,
      draw(ctx, project) {
        drawWisps(ctx, project, site, pose, seed);
      },
    },
  ];
}

/** Side-view original player (vendored pixelfx potion, MIT) for the horizontal reference canvas. */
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

/** Test/telemetry hooks (non-interface). */
export const debug = Object.freeze({
  timeline: Object.freeze({
    duration: DUR,
    durationMs: DUR_MS,
    scale: SCALE,
    bodyZ: BODY_Z,
    bob: BOB,
    tiltAmp: TILT_AMP,
    bubbles: BUBBLES,
    bubblePop: BUBBLE_POP,
    wisps: WISPS,
    siteOffset: SITE_OFFSET,
  }),
  loopTime,
  siteOf,
  poseAt,
  poolBreatheAt,
  centreOf,
  corkTopZOf,
  surfaceAt,
  bubblesOf,
  bubbleAt,
  bubblesAt,
  wispsOf,
  wispPointAt,
  wispsAt,
});