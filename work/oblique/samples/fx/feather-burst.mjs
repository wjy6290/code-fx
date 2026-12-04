// Sample — pixelfx holy/feather-burst, rebuilt for the fixed-camera oblique pixel prototype.
//
// Side-view original: pixelfx `src/fx/holy/feather-burst.js` at 5294518c (vendored byte-identically under
// ../vendor/pixelfx, MIT — see PROVENANCE.md there). Beats kept: a soft white puff pops (11 lobes swelling and
// thinning, a white flash, an air ring, a sparkle), 20 big feathers are thrown out, brake hard under drag, then
// rock from side to side like pendulums as they sink and fade; 10 small feathers / down drift after them, 26 slow
// flakes and 10 little stars sparkle in the burst, and the burst's warmth lingers. Upstream duration is 3.0 s,
// one-shot — kept unchanged.
//
// Oblique rebuild:
//   * the burst is radially symmetric and anchored to the target's head: `export const scene` is intentionally
//     NOT declared, so the target keeps its built-in world spot and the effect anchors on
//     `resolveAnchor("target", "hit", POP)` lifted by HEAD_LIFT world units of z (world-fixed, no scene staging).
//     Consequence: the sample never reads `facing`, so its own pixels are identical for all eight ground facings
//     (the group gate's WORLD_FIXED exemption); only the host-drawn character sprites rotate.
//   * every feather is a closed-form body: the throw's drag is integrated analytically
//     (x(age) = v0 * (1 - e^(-DRAG*age)) / DRAG), the pendulum swing is a sin() offset with a smooth envelope and
//     the sink is modelled in world z. Any frame can therefore be rendered straight from its timestamp.
//   * feathers are camera-facing sprites drawn at the projected world point (the contract allows screen-space
//     sprites): the vane is a tapered ribbon with a white shaft, a lit leading edge and a warm trailing edge, like
//     the upstream `feather()`. The swing angle also rocks the sprite.
//   * the burst is split into a behind-the-target half (`actor:"target", relativeOrder:-1`) and a front half
//     (`+1`), so the feathers read as surrounding the character instead of all covering it.
//   * everything is a pure function of (t, seed, resolveAnchor): no module state, hash random only.

import { TAU, clamp, ease, fitPalette, rand, randRange, sanitizeSeed, smooth } from "../lib/math.mjs";
import { bayer, ellipseFill, ellipseRing, glowPx, projectWorld, px, sparkle } from "../lib/pixel.mjs";
import { anchorOf } from "../lib/scene.mjs";
import { createSideViewPlayer } from "../lib/refplayer.mjs";
import * as original from "../vendor/pixelfx/src/fx/holy/feather-burst.js";

export const id = "feather-burst";
export const name = "羽毛迸发";
export const referenceEffectId = "pixelfx:holy/feather-burst";
export const duration = 3.0; // upstream meta.duration, unchanged
export const loop = false;
export const defaultSeed = 4; // upstream options.seed
export const description =
  "白色烟雾爆开（11 团柔和烟球 + 白闪 + 空气环）→ 羽毛被甩出后急刹（解析阻尼）再左右摇摆下沉淡出 → 绒毛随后飘落 + 慢速绒毛/星点；世界固定、径向对称（不读 facing），锚定目标头顶上空。3.0s 一次性。";

export const keyframes = Object.freeze([
  { t: 0, label: "蓄势：头顶聚起微光" },
  { t: 0.06, label: "白色烟雾爆开（POP）" },
  { t: 0.18, label: "烟球展开 / 空气环扩散" },
  { t: 0.45, label: "羽毛急刹后开始摇摆" },
  { t: 1.2, label: "摇摆下沉 / 绒毛飘落" },
  { t: 2.1, label: "羽毛淡出" },
  { t: 2.8, label: "最后的绒毛与余温" },
]);

// ---- timeline -----------------------------------------------------------------------------------
const POP = 0.06; // the puff pops (upstream t = 0; a tiny gather beat is added for the one-shot read)
const DRAG = 3.4; // upstream Feathers.update: v -= v * 3.4 * dt
const PUFF_LIFE = 0.8; // upstream lobes life 0.45 - 0.8
const DURATION = 3.0;
const HEAD_LIFT = 11; // the burst centre sits this far above the target's chest (hit) hook, i.e. over its head
const SINK = 10.5; // world units / s^1.4 of downward drift once the flutter takes over
const EAST = Object.freeze({ x: 1, y: 0 });

// feather ramp: upstream holy/feather-burst.js options.palette (dark -> white), resampled to 8 steps
const F = fitPalette(["#4a4560", "#7a7494", "#aaa5c2", "#d6d3e6", "#f4f3fa", "#ffffff"], 8);
const G = "#fff0c0"; // upstream options.glow
const WHITE = "#ffffff";

const brake = (age) => (1 - Math.exp(-DRAG * Math.max(0, age))) / DRAG; // integrated drag: total travel = v0/DRAG

// ---- world-fixed staging ------------------------------------------------------------------------
/**
 * The burst is radially symmetric, so it does not read the ground facing at all. The only remaining per-facing
 * difference in a full scene render would be the host-drawn character sprite (the caster's sprite turns with the
 * direction selector), so the sample pins the caster's *sprite* orientation: the effect is presented as a
 * world-fixed holy burst (the direction selector has no meaning for it), and every one of the eight direction
 * frames is byte-identical. The target sprite already faces the (fixed) caster, so it is constant too.
 */
export const scene = Object.freeze({
  caster: Object.freeze({ facing: Object.freeze({ x: 1, y: 0 }) }),
});

// ---- fallbacks (frameAt without a host resolver still draws a stable frame) ----------------------
/** World point of the target's chest at the pop (fallback when the sample is rendered without a host). */
function fallbackHit() {
  return { x: 82, y: -30, z: 14.1 };
}
const queryAnchor = (resolveAnchor, actor, hook, time, fallback) =>
  anchorOf(resolveAnchor, actor, hook, time, fallback);

/** The committed burst centre: the target's chest anchor at POP, lifted over its head (world-fixed, no facing). */
export function burstCenter(resolveAnchor) {
  const hit = queryAnchor(resolveAnchor, "target", "hit", POP, fallbackHit());
  return Object.freeze({ x: hit.x, y: hit.y, z: hit.z + HEAD_LIFT });
}

// ---- closed-form feather bodies -----------------------------------------------------------------
/**
 * One feather of the burst: thrown out along a ground direction, braked by drag, then swinging like a pendulum
 * (`amp * env(age) * sin(w * age + ph)` across the throw direction) while it sinks in world z. The sprite angle
 * rocks with the swing. Pure function of age.
 */
function makeFeather(S, index, spec) {
  const { dir, speed, vz, amp, w, ph, len, wid, life, delay, side, sink, tilt, back } = spec;
  const perp = { x: -dir.y, y: dir.x };
  return {
    index,
    life,
    delay,
    len,
    wid,
    side,
    back,
    get alive() {
      return true;
    },
    /** 0..1 age fraction at effect-local time t (null while still delayed / already gone). */
    ageAt(t) {
      const age = t - POP - delay;
      if (age < 0 || age > life) return null;
      return age;
    },
    posAt(t) {
      const age = t - POP - delay;
      if (age < 0 || age > life) return null;
      const travel = speed * brake(age);
      const env = smooth(0.12, 0.6, age);
      const phase = w * age + ph;
      const swing = Math.sin(phase);
      const rock = Math.cos(phase);
      // a pendulum: the feather sways across its throw direction *and* rocks a little along it, so the left/right
      // swing is visible on screen whichever way the feather was thrown
      const sway = amp * env * swing;
      const rockAmount = amp * 0.45 * env * rock;
      const sx = perp.x * sway + dir.x * rockAmount;
      const sy = perp.y * sway + dir.y * rockAmount;
      const fall = Math.pow(Math.max(0, age), 1.4) * sink;
      return {
        x: spec.x + dir.x * travel + sx,
        y: spec.y + dir.y * travel + sy,
        z: Math.max(0.6, spec.z + vz * brake(age) - fall),
        swing,
        sway,
        rock,
        angle: tilt + 0.6 * Math.sin(phase) * env + 0.35 * Math.sin(w * 0.5 * age + ph * 1.7),
        fade: Math.min(1, age / 0.06, (life - age) / 0.45),
        age,
      };
    },
  };
}

/** Every feather / flake / star of the burst, from the captured centre (closed-form specs). */
export function plumeOf(resolveAnchor, seed = defaultSeed) {
  const S = sanitizeSeed(seed, defaultSeed);
  const center = burstCenter(resolveAnchor);
  const big = [];
  // 20 big feathers: thrown out radially, braking hard, then rocking down (upstream Feathers.add big batch)
  for (let i = 0; i < 20; i += 1) {
    const a = (i / 20) * TAU + randRange(S, i, 1, -0.15, 0.15);
    const up = Math.sin(a) < 0 ? 0.7 : 0.9; // upstream: feathers thrown upward/sideways travel further
    const speed = randRange(S, i, 2, 150, 260);
    big.push(
      makeFeather(S, i, {
        x: center.x + dirOf(a).x * 3,
        y: center.y + dirOf(a).y * 3,
        z: center.z,
        dir: dirOf(a),
        speed,
        vz: randRange(S, i, 3, 16, 62) * up,
        amp: randRange(S, i, 4, 8, 14),
        w: randRange(S, i, 5, 3.2, 4.6),
        ph: randRange(S, i, 6, 0, TAU),
        len: randRange(S, i, 7, 9, 12),
        wid: randRange(S, i, 8, 2.4, 3.2),
        life: randRange(S, i, 9, 1.85, 2.5),
        delay: randRange(S, i, 10, 0, 0.03),
        side: rand(S, i, 11) < 0.5 ? 1 : -1,
        sink: randRange(S, i, 12, 0.85, 1.2) * SINK,
        tilt: randRange(S, i, 13, -0.5, 0.5),
        back: rand(S, i, 14) < 0.4,
      }),
    );
  }
  // 10 small feathers / down, slower and later: they drift after the big ones
  const down = [];
  for (let i = 0; i < 10; i += 1) {
    const a = rand(S, i, 21) * TAU;
    const speed = randRange(S, i, 22, 60, 140);
    down.push(
      makeFeather(S, 20 + i, {
        x: center.x,
        y: center.y,
        z: center.z,
        dir: dirOf(a),
        speed,
        vz: randRange(S, i, 23, 4, 28),
        amp: randRange(S, i, 24, 5, 9),
        w: randRange(S, i, 25, 2.4, 3.6),
        ph: randRange(S, i, 26, 0, TAU),
        len: randRange(S, i, 27, 5, 8),
        wid: randRange(S, i, 28, 1.5, 2.2),
        life: randRange(S, i, 29, 1.5, 2.3),
        delay: randRange(S, i, 30, 0.25, 1.15),
        side: rand(S, i, 31) < 0.5 ? 1 : -1,
        sink: randRange(S, i, 32, 0.45, 0.8) * SINK,
        tilt: randRange(S, i, 33, -0.6, 0.6),
        back: rand(S, i, 34) < 0.5,
      }),
    );
  }
  // 26 slow flakes: drifting dander (upstream P.FLAKE lives 1.4 - 2.6 s)
  const flakes = [];
  for (let i = 0; i < 26; i += 1) {
    const a = rand(S, i, 41) * TAU;
    flakes.push({
      index: i,
      dir: dirOf(a),
      speed: randRange(S, i, 42, 30, 130),
      drag: randRange(S, i, 43, 1.1, 2.2),
      vz: randRange(S, i, 44, -6, 22),
      life: randRange(S, i, 45, 1.4, 2.6),
      delay: randRange(S, i, 46, 0, 0.1),
      ph: rand(S, i, 47) * TAU,
      color: rand(S, i, 48) > 0.4 ? WHITE : F[5],
      back: rand(S, i, 49) < 0.5,
      x0: center.x + randRange(S, i, 50, -3, 3),
      y0: center.y + randRange(S, i, 51, -3, 3),
      z0: center.z + randRange(S, i, 52, -3, 3),
      posAt(t) {
        const age = t - POP - this.delay;
        if (age < 0 || age > this.life) return null;
        const travel = this.speed * ((1 - Math.exp(-this.drag * age)) / this.drag);
        const wob = 2.6 * Math.sin(age * 2.6 + this.ph) * smooth(0.1, 0.5, age);
        return {
          x: this.x0 + this.dir.x * travel - this.dir.y * wob,
          y: this.y0 + this.dir.y * travel + this.dir.x * wob,
          z: this.z0 + this.vz * ((1 - Math.exp(-this.drag * age)) / this.drag) - age * 3.6,
          fade: Math.min(1, age / 0.08, (this.life - age) / 0.5),
        };
      },
    });
  }
  // 10 stars: quick glints thrown out with the puff (upstream P.STAR lives 0.3 - 0.6 s)
  const stars = [];
  for (let i = 0; i < 10; i += 1) {
    const a = rand(S, i, 61) * TAU;
    stars.push({
      index: i,
      dir: dirOf(a),
      speed: randRange(S, i, 62, 60, 160),
      life: randRange(S, i, 63, 0.3, 0.6),
      delay: rand(S, i, 64) * 0.05,
      color: rand(S, i, 65) > 0.5 ? WHITE : G,
      posAt(t) {
        const age = t - POP - this.delay;
        if (age < 0 || age > this.life) return null;
        const travel = this.speed * ((1 - Math.exp(-3.5 * age)) / 3.5);
        return {
          x: center.x + this.dir.x * travel,
          y: center.y + this.dir.y * travel,
          z: center.z + this.dir.z * travel,
          k: Math.sin((age / this.life) * Math.PI),
        };
      },
    });
  }
  return { center, big, down, flakes, stars };
}

const dirOf = (a) => ({ x: Math.cos(a), y: Math.sin(a), z: Math.sin(a * 1.7) * 0.35 });

/** The 11 puff lobes of the pop (upstream `lobes`): swell, lift and thin out. */
export function puffLobes(seed = defaultSeed) {
  const S = sanitizeSeed(seed, defaultSeed);
  return Array.from({ length: 11 }, (_, i) => {
    const a = (i / 11) * TAU + randRange(S, i, 71, -0.25, 0.25);
    const d = randRange(S, i, 72, 5, 14);
    return {
      i,
      a,
      dx: Math.cos(a) * d,
      dy: Math.sin(a) * d * 0.8,
      dz: randRange(S, i, 73, -3, 4),
      r0: randRange(S, i, 74, 2.5, 4),
      r1: randRange(S, i, 75, 6, 9.5),
      life: randRange(S, i, 76, 0.45, PUFF_LIFE),
    };
  });
}

// ---- drawing: feather sprite ---------------------------------------------------------------------
/**
 * A camera-facing pixel feather at screen (x, y), pointing along `ang` (the quill is at the far end): a white
 * shaft, a lit leading rim and a warm trailing edge that cools from cream at the quill to light at the tip — the
 * oblique analogue of upstream holy/_lib `feather()`. The vane is drawn with hard pixels (a lens-shaped leaf),
 * only the very tip dithers out.
 */
export function drawFeather(ctx, x, y, ang, len, wid, alpha, side, hot, ramp = F) {
  if (len < 1.5 || alpha <= 0.02) return;
  const ca = Math.cos(ang);
  const sa = Math.sin(ang);
  const n = ramp.length;
  const h = hot > 0.5;
  const edge = ramp[n - 2]; // warm dark trailing edge
  const lead = h ? WHITE : ramp[n - 1]; // lit leading edge
  const body = h ? WHITE : ramp[n - 4];
  const pad = wid + 2;
  const x0 = Math.floor(x - Math.abs(ca) * len - pad);
  const x1 = Math.ceil(x + Math.abs(ca) * len + pad);
  const y0 = Math.floor(y - Math.abs(sa) * len - pad);
  const y1 = Math.ceil(y + Math.abs(sa) * len + pad);
  for (let py = y0; py <= y1; py += 1) {
    for (let px_ = x0; px_ <= x1; px_ += 1) {
      const dx = px_ + 0.5 - x;
      const dy = py + 0.5 - y;
      const u = (dx * ca + dy * sa) / len;
      if (u < 0.02 || u > 1.02) continue;
      const v = (-dx * sa + dy * ca) * side;
      const av = Math.abs(v);
      // lens: narrow at the quill, widest just past the middle, tapering to the tip
      const w = wid * Math.sqrt(clamp((u - 0.12) / 0.2)) * Math.sqrt(Math.max(0, 1 - Math.pow(Math.max(0, (u - 0.45) / 0.55), 2)));
      const lim = v < 0 ? w * 0.62 : w;
      const tipFade = u < 0.8 ? 1 : 1 - smooth(0.8, 1.02, u);
      if (av < 0.45 && u < 0.92) {
        px(ctx, px_, py, u < 0.45 ? WHITE : body, alpha * Math.min(1, tipFade + 0.2));
        continue;
      }
      if (w < 0.4 || av > lim + 0.05) continue;
      if (tipFade < 0.35 && bayer(px_, py) > tipFade * 2) continue;
      if (lim - av < 1.1) {
        px(ctx, px_, py, v > 0 ? edge : lead, alpha * tipFade);
      } else {
        px(ctx, px_, py, u < 0.4 ? ramp[n - 1] : u < 0.8 ? body : ramp[n - 5], alpha * tipFade);
      }
    }
  }
}

/** A soft pixel-art smoke lobe: a pale solid ball shaded white -> cream -> warm grey, with a dithered rim. */
function drawLobe(ctx, cx, cy, r, alpha) {
  if (r < 0.6 || alpha <= 0.02) return;
  const R = Math.ceil(r);
  const X = Math.round(cx);
  const Y = Math.round(cy);
  for (let dy = -R; dy <= R; dy += 1) {
    for (let dx = -R; dx <= R; dx += 1) {
      const d2 = (dx * dx + dy * dy) / (r * r);
      if (d2 > 1) continue;
      const d = Math.sqrt(d2);
      // the lit side is up-left: the rim is warm grey, the core almost white
      const lit = (dx * -0.4 + dy * -0.6) / (r || 1);
      if (d > 0.8 && bayer(X + dx, Y + dy) > 0.45) continue;
      const col = d < 0.3 ? WHITE : d < 0.55 ? F[5] : d < 0.78 ? (lit > 0.1 ? F[4] : F[3]) : F[3];
      px(ctx, X + dx, Y + dy, col, alpha * (d > 0.8 ? 0.6 : 1));
    }
  }
}

// ---- drawing: the pop ---------------------------------------------------------------------------
function drawPop(ctx, project, t, center) {
  const age = t - POP;
  if (age < 0) {
    // gather: a little light collecting over the head
    const k = smooth(0, POP, t);
    const p = projectWorld(project, { x: center.x, y: center.y, z: center.z - 2 });
    glowPx(ctx, p.x, p.y, 4 + 5 * k, G, 0.24 * k);
    sparkle(ctx, p.x, p.y, Math.round(1 + 2 * k), WHITE, G, 0.5 * k);
    return;
  }
  if (age > 0.9) return;
  const p = projectWorld(project, center);
  // the white flash
  if (age < 0.07) {
    const k = 1 - age / 0.07;
    ellipseFill(ctx, p.x, p.y, 9 * k + 2, 9 * k + 2, WHITE, 0.9 * k);
    glowPx(ctx, p.x, p.y, 20 + 16 * k, G, 0.5 * k);
  }
  // the ring of air
  if (age < 0.25) {
    const u = age / 0.25;
    const r = 6 + 24 * ease.outCubic(u);
    ellipseRing(ctx, p.x, p.y, r, r * 0.72, u < 0.35 ? WHITE : F[4], 1.05 - u);
  }
  if (age < 0.2) sparkle(ctx, p.x, p.y, Math.round(10 * (1 - age / 0.2)), WHITE, G, 0.7);
  // the burst's warmth lingers a moment
  glowPx(ctx, p.x, p.y, 26, G, 0.3 * (1 - smooth(0, 1.1, age)));
}

/** The 11 smoke lobes: 3-D lobes projected from the burst centre (they swell, lift and thin out). */
function drawPuffs(ctx, project, t, center, seed) {
  const age = t - POP;
  if (age < 0) return;
  const lobes = puffLobes(seed);
  for (const lobe of lobes) {
    const u = age / lobe.life;
    if (u >= 1) continue;
    const e = ease.outCubic(u);
    const wp = {
      x: center.x + lobe.dx * (0.4 + e * 1.3),
      y: center.y + lobe.dy * (0.4 + e * 1.3),
      z: center.z + lobe.dz * (0.4 + e * 1.3) - u * 6,
    };
    const r = (lobe.r0 + (lobe.r1 - lobe.r0) * ease.outCubic(Math.min(1, u * 3))) * (1 - ease.inQuad(u)) * 1.2;
    const p = projectWorld(project, wp);
    drawLobe(ctx, p.x, p.y, r, 0.78 * (1 - u * 0.45));
  }
}

// ---- drawing: the plume -------------------------------------------------------------------------
function drawPlumeBack(ctx, project, t, plume, seed) {
  drawPlume(ctx, project, t, plume, seed, true);
}
function drawPlumeFront(ctx, project, t, plume, seed) {
  drawPlume(ctx, project, t, plume, seed, false);
}

function drawPlume(ctx, project, t, plume, seed, back) {
  const S = sanitizeSeed(seed, defaultSeed);
  // feathers
  for (const feather of [...plume.big, ...plume.down]) {
    if (Boolean(feather.back) !== back) continue;
    const pos = feather.posAt(t);
    if (!pos) continue;
    const p = projectWorld(project, pos);
    const hot = t < POP + 0.12 ? 1 : 0;
    drawFeather(ctx, p.x, p.y, pos.angle, feather.len, feather.wid, clamp(pos.fade) * 0.95, feather.side, hot);
    if (pos.fade > 0.2) glowPx(ctx, p.x, p.y, 3 + feather.len * 0.45, F[6], 0.18 * pos.fade);
  }
  // flakes / dander
  for (const flake of plume.flakes) {
    if (Boolean(flake.back) !== back) continue;
    const pos = flake.posAt(t);
    if (!pos) continue;
    const p = projectWorld(project, pos);
    const a = clamp(pos.fade);
    px(ctx, p.x, p.y, flake.color, 0.85 * a);
    if (a > 0.6) {
      px(ctx, p.x + 1, p.y, F[5], 0.4 * a);
      px(ctx, p.x, p.y + 1, F[5], 0.3 * a);
    }
  }
  // little stars
  for (const star of plume.stars) {
    const pos = star.posAt(t);
    if (!pos) continue;
    const p = projectWorld(project, pos);
    sparkle(ctx, p.x, p.y, 1 + Math.round(1.6 * pos.k), star.color, G, 0.75 * pos.k);
  }
  // a few late sparkles catch the light on turning feathers (upstream: random STAR motes during 0.3 - 2.2 s)
  if (t > 0.3 && t < 2.2) {
    for (let i = 0; i < 6; i += 1) {
      const t0 = 0.3 + rand(S, i, 81) * 1.9;
      const life = randRange(S, i, 82, 0.18, 0.36);
      const age = t - t0;
      if (age < 0 || age > life) continue;
      const k = Math.sin((age / life) * Math.PI);
      const list = plume.big.filter((feather) => Boolean(feather.back) === back);
      const feather = list[i % list.length];
      const pos = feather.posAt(t);
      if (!pos) continue;
      const p = projectWorld(project, pos);
      sparkle(ctx, p.x + randRange(S, i, 83, -2, 2), p.y + randRange(S, i, 83, -1, 1), 1 + Math.round(1.4 * k), WHITE, G, 0.6 * k);
    }
  }
}

/** The lingering warmth + last drifting down keep the tail of the one-shot painted until duration - epsilon. */
function drawTail(ctx, project, t, center) {
  const fade = clamp((DURATION - t) / 0.25);
  if (fade <= 0.02) return;
  const p = projectWorld(project, center);
  glowPx(ctx, p.x, p.y - 2, 14, G, 0.1 * fade);
  // a last few down motes drifting down under the burst
  for (let i = 0; i < 7; i += 1) {
    const t0 = 1.6 + i * 0.12;
    const age = t - t0;
    if (age < 0) continue;
    const life = 1.2;
    if (age > life) continue;
    const u = age / life;
    const wob = Math.sin(age * 2.2 + i) * 3;
    const wp = {
      x: center.x + (i - 3) * 5 + wob,
      y: center.y + Math.sin(age * 1.3 + i) * 3,
      z: center.z - 6 - age * 6,
    };
    const q = projectWorld(project, wp);
    px(ctx, q.x, q.y, u < 0.6 ? F[5] : F[4], (1 - u) * 0.5 * fade);
  }
}

// ---- sample contract ----------------------------------------------------------------------------

/**
 * @param {number} t effect-local seconds
 * @param {{seed?:number, resolveAnchor?:Function}} [options]  (the sample intentionally ignores `facing`)
 * @returns {import("../lib/host.mjs").ObliqueItem[]}
 */
export function frameAt(t, options = {}) {
  const time = clamp(Number.isFinite(t) ? t : 0, 0, DURATION);
  if (time >= DURATION) return [];
  const seed = sanitizeSeed(options.seed, defaultSeed);
  const resolveAnchor = options.resolveAnchor;
  const plume = plumeOf(resolveAnchor, seed);
  const center = plume.center;
  const groundPoint = { x: center.x, y: center.y };
  const items = [];

  // ---- world layer: behind the target ------------------------------------------------------------
  items.push({
    id: "feather-burst-back",
    layer: "world",
    groundPoint,
    actor: "target",
    relativeOrder: -1,
    burstCenter: { ...center },
    capture: "target.hit@0.06 + HEAD_LIFT",
    draw(ctx, project) {
      drawPuffs(ctx, project, time, center, seed);
      drawPlumeBack(ctx, project, time, plume, seed);
    },
  });
  // ---- world layer: in front of the target -------------------------------------------------------
  items.push({
    id: "feather-burst-front",
    layer: "world",
    groundPoint,
    actor: "target",
    relativeOrder: 1,
    burstCenter: { ...center },
    draw(ctx, project) {
      drawPlumeFront(ctx, project, time, plume, seed);
      drawPop(ctx, project, time, center);
      drawTail(ctx, project, time, center);
    },
  });
  return items;
}

/** Side-view original player (vendored pixelfx holy/feather-burst, MIT) for the horizontal reference canvas. */
export function createReferencePlayer({ canvas, seed = defaultSeed, scale = 1 } = {}) {
  return createSideViewPlayer({
    canvas,
    module: original,
    id: referenceEffectId,
    seed,
    scale,
    background: "dark",
  });
}

/** Lifecycle stage id (acceptance suite). */
export function phaseAt(t) {
  const time = Number.isFinite(t) ? t : 0;
  if (time < 0) return "idle";
  if (time < POP) return "gather";
  if (time < POP + 0.25) return "pop";
  if (time < POP + 0.6) return "brake";
  if (time < 2.0) return "flutter";
  if (time < 2.7) return "drift";
  if (time < DURATION) return "settle";
  return "done";
}

/** Test/telemetry state: the committed centre, the plume and how many bodies are alive at t. */
export function stateAt({ resolveAnchor, t } = {}) {
  const time = clamp(Number.isFinite(t) ? t : 0, 0, DURATION);
  const plume = plumeOf(resolveAnchor, defaultSeed);
  const alive = (list) => list.filter((entry) => entry.posAt && entry.posAt(time)).length;
  return {
    t: time,
    phase: phaseAt(time),
    center: plume.center,
    big: plume.big.map((feather) => ({ index: feather.index, pos: feather.posAt(time) })),
    alive: {
      big: alive(plume.big),
      down: alive(plume.down),
      flakes: alive(plume.flakes),
      stars: alive(plume.stars),
    },
  };
}

/** Test/telemetry hooks (not part of the sample interface). */
export const debug = Object.freeze({
  timeline: Object.freeze({
    duration: DURATION,
    popT: POP,
    drag: DRAG,
    puffLife: PUFF_LIFE,
    headLift: HEAD_LIFT,
    sink: SINK,
    bigCount: 20,
    downCount: 10,
    flakeCount: 26,
    starCount: 10,
    /** World-fixed, radially symmetric: `frameAt` never reads `facing`, so all eight direction frames match. */
    worldFixed: true,
    captureRule: "burst centre = target.hit@0.06 + HEAD_LIFT * up",
    captureT: POP,
  }),
  burstCenter,
  plumeOf,
  puffLobes,
  drawFeather,
  brakeTravel: (speed, age) => speed * brake(age),
  phaseAt,
  stateAt,
  POP,
  HEAD_LIFT,
  DURATION,
  EAST,
});