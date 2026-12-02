// webgl2:fireball-throw — realistic charged fireball throw, pure visual (no actor; the host owns the character).
//
// Reference: pixelfx `moves/fireball-throw` (MIT) for the staged timing (charge starts at 0.08s, throw at 0.95s,
// hit at 1.41s) and for the idea of chaining charge -> projectile -> blast. This implementation is our own:
// closed-form projectile + trail, procedural fire/smoke/embers, HDR additive + two-mip bloom + ACES from the
// shared base. The reference tail (HIT + 5.4 = 6.81s) includes actor recovery handled by `act`; the pure-VFX
// version compresses it to HIT + 2.79 = 4.2s (documented in README §timing).
//
// Anchors (API.md §6.2): caster origin (240,430); hand H=(252,322); target ground Tg=(700,430);
// blast centre I=(700,402); flight end === blast centre.

import { GLSL_HASH, GLSL_NOISE, GLSL_UTIL, DESIGN_FRAG_HELPERS } from "../base/glsl.js";
import { buildRamp, rampAt } from "../base/palette.js";
import { Rng, hashU32, hash01 } from "../base/rand.js";
import { TAU, clamp, lerp, smoothstep, easeOutCubic, easeInQuad, easeOutQuad } from "../base/math.js";

const DESIGN = [960, 540];
const DURATION = 4.2;
const H = [252, 322]; // caster hand / charge orb centre
const TG = [700, 430]; // target ground point
const I = [700, 402]; // blast centre (flight end)
const GROUND = [240, 430]; // caster ground anchor (= entry origin)
const IX = I[0];
const IY = I[1];
const TGX = TG[0];
const TGY = TG[1];
const CHARGE_START = 0.08;
const THROW = 0.95;
const FLY = 0.46;
const HIT = THROW + FLY; // 1.41
const ARC = 40; // projectile mid-flight lift (design px)

const WARM_HEX = ["#120804", "#38130a", "#7d2a0c", "#c94f14", "#ff9a38", "#ffe6b4"];
const WARM = buildRamp(WARM_HEX, 6);

const PALETTES = {
  inferno: ["#140a05", "#3a1408", "#7a2410", "#c2410f", "#f07a1d", "#ffb347", "#ffe08a", "#fff6d0"],
  frostfire: ["#050a18", "#0c2240", "#10406e", "#2a7fb8", "#63c8f0", "#a8e8ff", "#dff8ff", "#ffffff"],
  toxic: ["#04120a", "#0a2a14", "#145a24", "#2f9a3a", "#74e05a", "#c4ff8a", "#eaffd0", "#ffffff"],
  holy: ["#141005", "#332508", "#6b4a10", "#b8862a", "#f0c04a", "#ffe08a", "#fff2c0", "#ffffff"],
};

/** Position of the projectile at normalised flight progress u in [0,1]; the flight ends exactly at the blast centre. */
function flightPos(u) {
  const q = clamp(u);
  return [H[0] + (I[0] - H[0]) * q, H[1] + (I[1] - H[1]) * q - ARC * Math.sin(Math.PI * q)];
}

function flightVelocity(u) {
  const e = 1e-3;
  const a = flightPos(clamp(u - e));
  const b = flightPos(clamp(u + e));
  return [(b[0] - a[0]) / (2 * e), (b[1] - a[1]) / (2 * e)];
}

// ---------------------------------------------------------------- pre-generated particles

function makeParticles(seed) {
  const R = new Rng(hashU32(seed, 0x7f4a7c15));
  const motes = [];
  const sparks = [];
  const embers = [];
  const smoke = [];
  const dust = [];
  const burst = [];
  const flames = [];
  const trailEmbers = [];

  // --- charge: motes spiralling into the hand
  for (let i = 0; i < 54; i++) {
    motes.push({
      birth: CHARGE_START + R.range(0, 0.78),
      life: R.range(0.35, 0.75),
      a0: R.range(0, TAU),
      d0: R.range(38, 130),
      spin: R.range(0.8, 2.2),
      size: R.range(1.1, 2.6),
      seed: R.next(),
    });
  }
  // --- charge: escaping sparks / embers
  for (let i = 0; i < 18; i++) {
    sparks.push({
      birth: CHARGE_START + R.range(0, 0.82),
      life: R.range(0.18, 0.5),
      a: R.range(0, TAU),
      sp: R.range(40, 150),
      seed: R.next(),
    });
  }
  // --- flight trail embers shed behind the ball (positions resolved from flight path)
  for (let i = 0; i < 26; i++) {
    trailEmbers.push({
      birth: THROW + R.range(0.02, FLY - 0.02),
      life: R.range(0.25, 0.7),
      vx: -R.range(20, 90),
      vy: R.range(-40, 30),
      size: R.range(1.0, 2.2),
      seed: R.next(),
    });
  }
  // --- impact burst: fire puffs thrown radially, drag + buoyancy, closed form
  for (let i = 0; i < 64; i++) {
    const a = R.range(0, TAU);
    const sp = R.range(90, 420);
    burst.push({
      birth: HIT + R.range(0, 0.06),
      life: R.range(0.5, 1.1),
      vx: Math.cos(a) * sp,
      vy: Math.sin(a) * sp * 0.75 - R.range(20, 90),
      drag: R.range(1.6, 3.2),
      buoy: R.range(14, 70),
      size: R.range(10, 26),
      grow: R.range(20, 55),
      seed: R.next(),
    });
  }
  // --- impact sparks
  for (let i = 0; i < 58; i++) {
    const a = /* upward-biased radial */ -Math.PI / 2 + R.range(-2.2, 2.2);
    const sp = R.range(150, 520);
    sparks.push({
      birth: HIT + R.range(0, 0.04),
      life: R.range(0.3, 0.9),
      a,
      sp,
      seed: R.next(),
      burst: true,
    });
  }
  // --- impact embers
  for (let i = 0; i < 26; i++) {
    const a = -Math.PI / 2 + R.range(-1.6, 1.6);
    const sp = R.range(60, 240);
    embers.push({
      birth: HIT + R.range(0, 0.1),
      life: R.range(1.0, 2.2),
      vx: Math.cos(a) * sp,
      vy: Math.sin(a) * sp - R.range(20, 70),
      buoy: R.range(5, 30),
      size: R.range(1.1, 2.3),
      seed: R.next(),
    });
  }
  // --- impact smoke puffs (alpha), submitted back to front
  for (let i = 0; i < 14; i++) {
    const a = R.range(0, TAU);
    smoke.push({
      birth: HIT + R.range(0, 0.18),
      life: R.range(1.2, 2.2),
      vx: Math.cos(a) * R.range(20, 120),
      vy: Math.sin(a) * R.range(10, 60) - R.range(20, 80),
      size: R.range(10, 22),
      grow: R.range(30, 70),
      seed: R.next(),
    });
  }
  // --- rolling ground dust
  for (let i = 0; i < 16; i++) {
    const dir = R.sign();
    dust.push({
      birth: HIT + R.range(0, 0.12),
      life: R.range(0.8, 1.8),
      vx: dir * R.range(40, 220),
      vy: -R.range(2, 24),
      size: R.range(9, 20),
      grow: R.range(24, 60),
      seed: R.next(),
    });
  }
  // --- persistent smoke column after the blast
  for (let i = 0; i < 22; i++) {
    smoke.push({
      birth: HIT + 0.25 + i * 0.11,
      life: R.range(1.6, 2.8),
      vx: R.range(-18, 18),
      vy: -R.range(45, 110),
      size: R.range(14, 26),
      grow: R.range(30, 78),
      seed: R.next(),
    });
  }
  // --- residual flames licking the scorch
  for (let j = 0; j < 26; j++) {
    flames.push({
      birth: HIT + 0.18 + j * 0.115,
      life: R.range(0.6, 1.2),
      dx: R.range(-26, 26),
      dy: -R.range(0, 12),
      vx: R.range(-14, 14),
      vy: -R.range(24, 74),
      size: R.range(5, 12),
      seed: R.next(),
    });
  }
  // drifting embers falling out of the smoke column
  for (let j = 0; j < 26; j++) {
    embers.push({
      birth: HIT + 0.4 + j * 0.11,
      life: R.range(1.2, 2.6),
      vx: R.range(-30, 30),
      vy: -R.range(30, 90),
      buoy: -R.range(60, 160),
      size: R.range(0.8, 1.8),
      seed: R.next(),
      drift: true,
    });
  }
  return { motes, sparks, embers, smoke, dust, burst, flames, trailEmbers };
}

// ---------------------------------------------------------------- background shader

const BG_FRAG = /* glsl */ `
in vec2 vUv;
out vec4 fragColor;
uniform float uTime;
uniform float uCharge;
uniform float uHand;
uniform float uBallX;
uniform float uBallY;
uniform float uBallGlow;
uniform float uImpact;
uniform float uHeat;
uniform float uScorch;
uniform float uMarker;
uniform float uBurn;
uniform float uFade;
uniform vec3 uPal[8];
uniform vec3 uWarm[6];
${GLSL_HASH}
${GLSL_NOISE}
${GLSL_UTIL}
${DESIGN_FRAG_HELPERS}

const float HZ = 228.0;
const float TGX = 700.0;
const float TGY = 430.0;
const float HX = 252.0;
const float HY = 322.0;
const float IX = 700.0;
const float IY = 402.0;

// The environment is a fixed dusk palette (independent of the fire palette, which only tints the magic light):
// this keeps "inferno" from turning the whole sky red, while frostfire/toxic/holy still recolour the effect.
const vec3 SKY_ZENITH = vec3(0.0045, 0.0068, 0.015);
const vec3 SKY_HORIZON = vec3(0.020, 0.019, 0.026);
const vec3 SKY_WARM = vec3(0.085, 0.030, 0.012);
const vec3 CLOUD_DARK = vec3(0.006, 0.007, 0.012);
const vec3 CLOUD_LIT = vec3(0.030, 0.026, 0.032);
const vec3 HILL_COL = vec3(0.0055, 0.0048, 0.0052);
const vec3 G_FAR = vec3(0.018, 0.0135, 0.011);
const vec3 G_NEAR = vec3(0.009, 0.0068, 0.006);

void main() {
  vec2 d = fxDesignCoord();
  float ground = smoothstep(HZ - 4.0, HZ + 6.0, d.y);
  float up = smoothstep(HZ + 30.0, -70.0, d.y);

  // ---- dusk sky: last light on the horizon, cold blue overhead, a thin moon-glow high left
  vec3 sky = mix(SKY_HORIZON, SKY_ZENITH, pow(up, 0.72));
  sky += SKY_WARM * exp(-abs(d.y - HZ) / 30.0) * 0.9;
  sky += vec3(0.020, 0.025, 0.045) * exp(-length(d - vec2(180.0, 40.0)) / 150.0);
  vec2 cuv = vec2(d.x * 0.0016, d.y * 0.0044);
  float clouds = fxWarpFbm(cuv * 2.4 + vec2(uTime * 0.004, 0.0), 4, 1.0);
  float cMask = smoothstep(0.40, 0.78, clouds) * smoothstep(HZ + 40.0, -60.0, d.y);
  vec3 cloud = mix(CLOUD_DARK, CLOUD_LIT, smoothstep(0.2, 0.9, clouds));
  cloud += uWarm[2] * 0.02 * smoothstep(0.3, 0.9, clouds) * exp(-abs(d.y - HZ) / 90.0);
  sky = mix(sky, cloud, cMask * 0.8);

  // ---- distant hills
  float ridge = HZ - (8.0 + 20.0 * fxNoise(vec2(d.x * 0.003, 7.7)) + 8.0 * fxNoise(vec2(d.x * 0.011, 2.1)));
  float skyMask = 1.0 - smoothstep(HZ - 1.0, HZ + 2.0, d.y);
  float hill = smoothstep(ridge - 1.2, ridge + 0.8, d.y) * skyMask;
  vec3 hillCol = HILL_COL;
  hillCol += uWarm[2] * 0.05 * exp(-abs(d.y - ridge) / 2.4) * (0.35 + 0.65 * uImpact);
  sky = mix(sky, hillCol, hill * 0.95);

  // ---- dry ground / scorched earth (perspective-warped texture)
  float depth = clamp((d.y - HZ) / (540.0 - HZ), 0.0, 1.0);
  float z = 1.0 / (depth + 0.06);
  vec2 world = vec2((d.x - 480.0) * z * 0.07, z * 1.05);
  vec3 gcol = mix(G_FAR, G_NEAR, smoothstep(0.0, 0.95, depth));
  vec2 gp = vec2(d.x * 0.0048, d.y * 0.03);
  float n1 = fxWarpFbm(gp + vec2(0.0, uTime * 0.008), 4, 0.95);
  float n2 = fxNoise(vec2(d.x * 0.02, d.y * 0.085) + 3.1);
  gcol *= 0.55 + 0.65 * n1 + 0.14 * (n2 - 0.5);
  // cool sky sheen on the ground
  gcol += vec3(0.010, 0.011, 0.018) * smoothstep(0.15, 0.95, depth) * (0.5 + 0.5 * n1);
  // warm ground glow under the hand (charge), under the flying ball, and around a fresh blast
  float handPool = exp(-length((d - vec2(HX, TGY)) / vec2(110.0, 34.0)) * 2.6) * uHand;
  gcol += (uPal[4] * 0.9 + uWarm[4] * 0.4) * handPool * 0.34;
  float ballPool = exp(-length((d - vec2(uBallX, TGY)) / vec2(120.0, 30.0)) * 2.4) * uBallGlow;
  gcol += (uPal[4] * 1.1 + uWarm[4] * 0.5) * ballPool * 0.42;
  float blastPool = exp(-length((d - vec2(IX, TGY)) / vec2(190.0, 46.0)) * 2.2) * uImpact;
  gcol += (uPal[4] * 1.2 + uWarm[4] * 0.6) * blastPool * 0.6;
  // scorch + ember rim
  vec2 sq = (d - vec2(IX, TGY)) / vec2(58.0, 18.0);
  float sr = length(sq);
  float soot = smoothstep(1.05, 0.3, sr) * uScorch;
  gcol = mix(gcol, gcol * 0.12 + uPal[0] * 0.03, soot * 0.92);
  float ember = exp(-sr * sr * 1.5) * uHeat;
  gcol += uWarm[3] * ember * 0.62 + uWarm[2] * exp(-sr * 2.4) * uHeat * 0.38 + uWarm[4] * exp(-sr * 0.8) * uHeat * 0.05;

  vec3 col = mix(sky, gcol, ground);

  // ---- target marker: faint ring on the floor, brightening as the ball approaches, burnt at impact
  vec2 tq = (d - vec2(TGX, TGY)) / vec2(34.0, 11.0);
  float tr = length(tq);
  float tang = atan(tq.y, tq.x);
  float tDashes = step(0.55, fract((tang / 6.2831853) * 14.0 + uTime * 0.25));
  float tRing = smoothstep(0.09, 0.0, abs(tr - 1.0));
  float tInner = smoothstep(0.07, 0.0, abs(tr - 0.45));
  vec3 tCol = mix(uPal[4], uPal[6], 0.55 + 0.45 * sin(uTime * 6.0));
  col += tCol * (tRing * tDashes * 0.55 + tInner * 0.3) * uMarker * 0.7 * ground;
  col += (uPal[6] * 1.4 + uWarm[4] * 0.8) * uBurn * exp(-tr * 3.4) * ground;

  // ---- horizon mist
  float mistN = fxNoise(vec2(d.x * 0.012 + uTime * 0.04, d.y * 0.04));
  float mist = exp(-abs(d.y - (HZ + 4.0)) / 22.0) * (0.5 + 0.5 * mistN);
  col = mix(col, SKY_HORIZON * 1.4 + SKY_WARM * 0.25, mist * 0.2);

  // ---- volumetric-ish glow in the air around the orb / ball
  vec2 bp = d - vec2(uBallX, uBallY);
  col += (uPal[4] * 1.2 + uWarm[4] * 0.5) * exp(-length(bp) / 70.0) * uBallGlow * 0.4;
  col += (uPal[5] * 0.9 + uWarm[4] * 0.4) * exp(-length(d - vec2(HX, HY)) / 56.0) * uCharge * 0.35;

  col *= uFade;
  fragColor = vec4(col, 1.0);
}
`;

// ---------------------------------------------------------------- effect definition

function pal(ramp, i) {
  return rampAt(ramp, i / 7);
}

function warmAt(w, i) {
  return rampAt(w, i / 5);
}

export const FIREBALL_DEF = {
  id: "webgl2:fireball-throw",
  name: "Fireball Throw",
  category: "moves",
  duration: DURATION,
  design: DESIGN,
  origin: [GROUND[0], GROUND[1]],
  defaultSeed: 7,
  defaultPalette: "inferno",
  palettes: PALETTES,
  build(engine) {
    const ramp = engine.ramp(8);
    const P = Array.from({ length: 8 }, (_, i) => pal(ramp, i));
    const W = Array.from({ length: 6 }, (_, i) => warmAt(WARM, i));
    const bg = engine.createPass(BG_FRAG, "fireball/bg");
    const fx = makeParticles(engine.seed);
    const palUniform = new Float32Array(8 * 3);
    for (let i = 0; i < 8; i++) {
      palUniform[i * 3] = P[i][0];
      palUniform[i * 3 + 1] = P[i][1];
      palUniform[i * 3 + 2] = P[i][2];
    }
    const warmUniform = new Float32Array(6 * 3);
    for (let i = 0; i < 6; i++) {
      warmUniform[i * 3] = W[i][0];
      warmUniform[i * 3 + 1] = W[i][1];
      warmUniform[i * 3 + 2] = W[i][2];
    }
    const white = [1.0, 1.06, 1.25];
    const smokeCol = [0.07 + P[1][0] * 0.35, 0.066 + P[1][1] * 0.35, 0.062 + P[1][2] * 0.35];

    const rgb = (a) => (Array.isArray(a) ? a : [a, a, a]);
    const lerp3 = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];

    // fire colour by "heat" 0..1: white-hot core -> palette body -> ember red
    const fireColor = (heat) => {
      const h = clamp(heat);
      if (h > 0.82) return lerp3(P[5], white, (h - 0.82) / 0.18);
      if (h > 0.55) return lerp3(P[4], P[5], (h - 0.55) / 0.27);
      if (h > 0.3) return lerp3(P[3], P[4], (h - 0.3) / 0.25);
      return lerp3(P[2], P[3], clamp(h / 0.3));
    };

    const chargeK = (t) => clamp((t - CHARGE_START) / (THROW - CHARGE_START));
    const orbRadius = (t) => 3.2 + 10.5 * Math.pow(chargeK(t), 0.7);

    const addCharge = (L, Pp, t) => {
      const k = chargeK(t) * (t < THROW ? 1 : clamp(1 - (t - THROW) / 0.08));
      if (k <= 0.01) return;
      const pulse = 0.85 + 0.15 * Math.sin(t * 26);
      // hand orb: nested additive billboards (white core -> palette body -> aura)
      const r = orbRadius(t) * pulse;
      Pp.core(H[0], H[1], r * 2.4, P[6], 0.9 * k, 0.31);
      Pp.core(H[0], H[1], r * 4.6, P[4], 0.4 * k, 0.17);
      Pp.fire(H[0] - r * 0.2, H[1] - r * 0.1, r * 3.2, P[5], 0.55 * k, 0.43);
      for (let i = 0; i < 5; i++) {
        const a = t * 3.1 + i * 1.26;
        const rr = r * (1.2 + 0.5 * Math.sin(t * 9 + i * 2.1));
        Pp.fire(H[0] + Math.cos(a) * rr, H[1] + Math.sin(a) * rr, r * (1.1 + 0.35 * i), i % 2 ? P[4] : P[5], (0.26 - i * 0.03) * k, 0.5 + i * 0.13);
      }
      // motes spiralling in
      for (const m of fx.motes) {
        const age = t - m.birth;
        if (age < 0 || age > m.life) continue;
        const q = age / m.life;
        const a = m.a0 + m.spin * q * q * 2.4;
        const dist = m.d0 * (1 - easeInQuad(q)) + r * 0.9;
        const x = H[0] + Math.cos(a) * dist;
        const y = H[1] + Math.sin(a) * dist * 0.92;
        const alpha = Math.sin(Math.PI * Math.min(1, q * 1.1)) * 0.85 * k;
        Pp.glint(x, y, m.size * (1.1 - q * 0.4), m.seed > 0.55 ? P[6] : P[5], alpha, m.seed);
      }
      // crackling arcs around the orb (deterministic per 30fps frame)
      const R = new Rng(hashU32(engine.seed, 0x3c6ef372, Math.floor(t * 30)));
      const arcs = k > 0.25 ? 2 : 1;
      for (let i = 0; i < arcs; i++) {
        const a0 = R.range(0, TAU);
        let x = H[0] + Math.cos(a0) * r;
        let y = H[1] + Math.sin(a0) * r;
        const n = 4;
        for (let j = 0; j < n; j++) {
          const a = a0 + R.range(-0.55, 0.55);
          const len = R.range(6, 13) * (1 + k);
          const nx = x + Math.cos(a) * len;
          const ny = y + Math.sin(a) * len;
          L.add(x, y, nx, ny, 1.3, P[6], 0.5 * k, 2.0, 0.6);
          L.add(x, y, nx, ny, 5, P[4], 0.06 * k, 0, 1);
          x = nx;
          y = ny;
        }
      }
      // sparks crackling off the growing orb
      for (const s of fx.sparks) {
        if (s.burst) continue;
        const age = t - s.birth;
        if (age < 0 || age > s.life) continue;
        const q = age / s.life;
        const x = H[0] + Math.cos(s.a) * s.sp * age;
        const y = H[1] + Math.sin(s.a) * s.sp * age + 60 * age * age;
        Pp.spark(x, y, 1.3, W[4], (1 - q) * 0.8 * k, s.seed, s.a, 2.6);
      }

      // charge rings collapsing onto the orb (two tilted ellipses)
      for (let i = 0; i < 2; i++) {
        const phase = (t * (1.1 + i * 0.25)) % 1;
        const rr = r * 2 + 34 * (1 - phase);
        const alpha = (1 - phase) * 0.5 * k;
        const sx = i === 0 ? 1 : 0.42;
        const sy = i === 0 ? 0.32 : 0.9;
        const n = 26;
        for (let j = 0; j < n; j++) {
          const a0 = (j / n) * TAU;
          const a1 = ((j + 1) / n) * TAU;
          L.add(H[0] + Math.cos(a0) * rr * sx, H[1] + Math.sin(a0) * rr * sy, H[0] + Math.cos(a1) * rr * sx, H[1] + Math.sin(a1) * rr * sy, 1.4, P[5], alpha, 1.2, 0.7);
        }
      }
    };

    const addFlight = (L, Pp, t) => {
      if (t < THROW || t >= HIT) return;
      const u = clamp((t - THROW) / FLY);
      const [bx, by] = flightPos(u);
      const [vx, vy] = flightVelocity(u);
      const dir = Math.atan2(vy, vx);
      const speed = Math.hypot(vx, vy);
      const flick = 0.85 + 0.15 * Math.sin(t * 42);
      const r = 9.5;

      // trail: an additive ribbon along the true flight path (so the arc reads), plus irregular flame puffs
      const segs = 16;
      for (let i = 0; i < segs; i++) {
        const u1 = u - i * 0.028;
        const u0 = u1 - 0.028;
        if (u0 < 0) break;
        const p0 = flightPos(u0);
        const p1 = flightPos(u1);
        const q = i / segs;
        const jitter = Math.sin(i * 2.3 + t * 22) * (1.2 + q * 4.5);
        const col = i < 3 ? lerp3(white, P[5], i / 3) : i < 8 ? lerp3(P[5], P[4], (i - 3) / 5) : lerp3(P[4], P[3], (i - 8) / 8);
        L.add(p0[0] + jitter, p0[1], p1[0] + jitter, p1[1], (16 - i * 0.7) * (0.8 + 0.4 * hash01(i, 3, 7)), col, 0.44 * Math.pow(1 - q, 1.3), 1.6, 1.1);
        if (i % 2 === 0) L.add(p0[0] + jitter * 1.8, p0[1], p1[0] + jitter * 1.8, p1[1], 34 - i, P[4], 0.03 * (1 - q), 0, 1);
      }
      for (let i = 0; i < 12; i++) {
        const back = (i + 1) * 0.017;
        const ut = u - back / FLY;
        if (ut < 0) break;
        const [px, py] = flightPos(ut);
        const q = i / 12;
        Pp.fire(px + Math.sin(i * 3.1 + t * 30) * 4, py + Math.sin(i * 1.7 + t * 17) * (2 + q * 5), r * (1.5 - q * 0.85), fireColor(0.5 + 0.5 * (1 - q)), 0.4 * (1 - q * 0.6), i * 0.17);
      }
      for (let i = 0; i < 6; i++) {
        const back = 0.12 + i * 0.05;
        const ut = u - back / FLY;
        if (ut < 0) break;
        const [px, py] = flightPos(ut);
        Pp.smokePuff(px, py - 8, 10 + i * 5, smokeCol, 0.11, i * 0.31 + 0.7);
      }
      // head: white-hot core, flame body, corona puffs
      Pp.core(bx, by, r * 1.5 * flick, white, 1.0, 0.9);
      Pp.core(bx - vx * 0.004, by - vy * 0.004, r * 3.6, P[5], 0.5, 0.4);
      Pp.fire(bx - 2, by, r * 2.4, P[5], 0.7, 0.2, dir, 1.4);
      Pp.fire(bx - 6, by, r * 2.9, P[4], 0.5, 0.6, dir, 1.6);
      Pp.fire(bx - 11, by, r * 2.4, P[3], 0.3, 0.7, dir, 1.8);
      for (let i = 0; i < 4; i++) {
        const a = t * 7 + i * 1.7;
        const rr = r * (1.1 + 0.5 * Math.sin(t * 13 + i));
        Pp.fire(bx + Math.cos(a) * rr * 1.3, by + Math.sin(a) * rr, r * (0.9 + i * 0.25), i % 2 ? P[4] : P[5], 0.3, i * 0.21 + 0.5);
      }
      // sparks / embers shed by the ball (closed form from flight path)
      for (const e of fx.trailEmbers) {
        const age = t - e.birth;
        if (age < 0 || age > e.life) continue;
        const ue = clamp((e.birth - THROW) / FLY);
        const [px, py] = flightPos(ue);
        const drag = Math.exp(-age * 2.2);
        const x = px + (e.vx / 2.2) * (1 - drag);
        const y = py + (e.vy / 2.2) * (1 - drag) + 60 * age * age * 0.2;
        const alpha = (1 - age / e.life) * 0.85;
        Pp.ember(x, y, e.size * (1 - age * 0.5), W[4], alpha, e.seed);
        if (e.size > 1.7) Pp.spark(x, y, 1.2, W[4], alpha * 0.5, e.seed, Math.atan2(e.vy, e.vx), 3);
      }
      // a short bright motion streak gives the fast ball a readable silhouette
      L.add(bx - vx * 0.012, by - vy * 0.012, bx, by, 2.2, P[6], 0.5, 2.4, 0.4);
      L.add(bx - vx * 0.03, by - vy * 0.03, bx, by, 7, P[4], 0.08, 0, 1);
    };

    const addImpact = (L, LA, Pp, t) => {
      if (t < HIT) return;
      const age = t - HIT;
      // blast flash (HDR billboards): short, bright, then the fire takes over
      if (age < 0.2) {
        const q = age / 0.2;
        Pp.core(IX, I[1], 30 + 64 * q, white, (1 - q) * (1 - q), 0.11);
        Pp.core(IX, I[1], 48 + 96 * q, P[5], 0.75 * (1 - q), 0.23);
        Pp.fire(IX, I[1], 40 + 80 * q, P[6], 0.6 * (1 - q), 0.37);
      }
      // ground shock rings
      for (let i = 0; i < 2; i++) {
        const life = 0.42 + i * 0.14;
        if (age > life) continue;
        const q = age / life;
        const r = 20 + (i === 0 ? 260 : 150) * easeOutCubic(q);
        const alpha = 0.62 * (1 - q) * (i === 0 ? 1 : 0.65);
        const sy = 0.21;
        const n = 40;
        for (let j = 0; j < n; j++) {
          const a0 = (j / n) * TAU;
          const a1 = ((j + 1) / n) * TAU;
          const wob = 1 + (hash01(j, i, 3) - 0.5) * 0.03;
          const segA = alpha * (0.45 + 0.55 * hash01(j, i, 9));
          const col = i === 0 ? lerp3(white, P[4], q) : lerp3(P[5], P[3], q);
          L.add(IX + Math.cos(a0) * r * wob, TG[1] + Math.sin(a0) * r * sy * wob, IX + Math.cos(a1) * r * wob, TG[1] + Math.sin(a1) * r * sy * wob, 3.2 - i * 0.6, col, segA, 1.4, 0.9);
        }
      }
      // fire burst: puffs thrown radially, cooling as they fly (drag + buoyancy closed form)
      for (const p of fx.burst) {
        const a = t - p.birth;
        if (a < 0 || a > p.life) continue;
        const q = a / p.life;
        const travel = (1 - Math.exp(-p.drag * a)) / p.drag;
        const x = IX + p.vx * travel;
        const y = I[1] + p.vy * travel - p.buoy * a * a * 0.5;
        const heat = Math.pow(1 - q, 1.3);
        const size = p.size + p.grow * easeOutCubic(q);
        const alpha = Math.pow(1 - q, 1.1) * 0.75;
        Pp.fire(x, y, size, fireColor(0.16 + 0.62 * heat), alpha, p.seed, p.seed * 9, 0.9 + q * 0.4);
        if (q > 0.3 && q < 0.95) {
          Pp.smokePuff(x, y - 6, size * 1.8, smokeCol, 0.16 * (1 - Math.abs(q - 0.62) / 0.32), p.seed + 0.4, p.seed * 3);
        }
      }
      // sparks
      for (const s of fx.sparks) {
        const a = t - s.birth;
        if (a < 0 || a > s.life) continue;
        const q = a / s.life;
        const drag = 1.8;
        const travel = (1 - Math.exp(-drag * a)) / drag;
        const x = (s.burst ? IX : H[0]) + Math.cos(s.a) * s.sp * travel;
        const y = (s.burst ? I[1] : H[1]) + Math.sin(s.a) * s.sp * travel + 260 * a * a * 0.5;
        const vy = Math.sin(s.a) * s.sp * Math.exp(-drag * a) + 260 * a;
        const alpha = (1 - q) * (1 - q) * 0.9;
        Pp.spark(x, y, 1.4 + s.seed, s.burst && s.seed > 0.6 ? P[6] : W[4], alpha, s.seed, Math.atan2(vy, Math.cos(s.a) * s.sp * Math.exp(-drag * a)), 3.2);
      }
      // embers
      for (const e of fx.embers) {
        const a = t - e.birth;
        if (a < 0 || a > e.life) continue;
        const q = a / e.life;
        const x = IX + e.vx * a * (1 - a * 0.35) + (e.drift ? Math.sin(a * 3.2 + e.seed * 20) * 8 : 0);
        const y = (e.drift ? TG[1] - 40 : I[1]) + e.vy * a + e.buoy * a * a * 0.5;
        const alpha = (1 - q) * (e.drift ? 0.7 : 0.85);
        Pp.ember(x, y, e.size * (1 - q * 0.4), W[4], alpha, e.seed);
      }
      // smoke
      for (const p of fx.smoke) {
        const a = t - p.birth;
        if (a < 0 || a > p.life) continue;
        const q = a / p.life;
        const x = IX + p.vx * a * (1 - a * 0.3);
        const y = (p.birth < HIT + 0.25 ? I[1] : TG[1]) + p.vy * a;
        const size = p.size + p.grow * easeOutCubic(q);
        const alpha = 0.56 * Math.pow(1 - q, 1.15);
        Pp.smokePuff(x, y, size * 1.15, smokeCol, alpha, p.seed, p.seed * 6);
      }
      // ground dust rolling out
      for (const p of fx.dust) {
        const a = t - p.birth;
        if (a < 0 || a > p.life) continue;
        const q = a / p.life;
        const x = IX + p.vx * a * (1 - a * 0.4);
        const y = TG[1] + p.vy * a;
        const size = p.size + p.grow * easeOutCubic(q);
        Pp.smokePuff(x, y, size, lerp3(smokeCol, W[1], 0.35), 0.24 * Math.pow(1 - q, 1.3), p.seed, p.seed * 4);
      }
      // residual flames
      for (const p of fx.flames) {
        const a = t - p.birth;
        if (a < 0 || a > p.life) continue;
        const q = a / p.life;
        const flick = 0.6 + 0.4 * Math.sin(t * 33 + p.seed * 37);
        const x = IX + p.dx + p.vx * a + Math.sin(a * 9 + p.seed * 12) * 2.5;
        const y = TG[1] + p.dy + p.vy * a;
        const alpha = Math.pow(1 - q, 1.2) * flick * 1.1;
        Pp.fire(x, y - 2, p.size * 1.5 * (1 - q * 0.5), W[4], alpha, p.seed, -Math.PI / 2, 1.9);
        Pp.fire(x, y - 1, p.size * 0.9 * (1 - q * 0.6), W[3], alpha * 0.9, p.seed + 0.4, -Math.PI / 2, 1.6);
        Pp.fire(x, y - 3, p.size * 0.55, P[5], alpha * 0.7, p.seed + 0.7, -Math.PI / 2, 1.4);
        Pp.core(x, y - 1, p.size * 0.55, white, alpha * 0.3, p.seed + 0.9);
      }
      // faint soot smear on the floor right at the blast point
      if (age < 0.6) {
        LA.add(IX - 30, TG[1] + 1, IX + 30, TG[1] + 1, 3, [0.02, 0.012, 0.008], 0.35 * (1 - age / 0.6), 1, 0.8);
      }
    };

    return {
      draw(t, view, frame) {
        const k = chargeK(t);
        const flightActive = t >= THROW && t < HIT;
        const u = flightActive ? clamp((t - THROW) / FLY) : 0;
        const ball = flightActive ? flightPos(u) : t >= HIT ? I : H;
        const impactAge = t - HIT;
        const impact = impactAge >= 0 ? Math.pow(clamp(1 - impactAge / 0.5), 1.5) : 0;
        const heat = impactAge >= 0 ? Math.pow(clamp(1 - impactAge / 3.0), 1.1) : 0;
        const scorch = impactAge >= 0 ? clamp(impactAge / 0.1) : 0;
        let flash = 0;
        if (impactAge >= 0) flash = Math.exp(-impactAge / 0.07) * 0.9;
        flash = clamp(flash, 0, 1.2);
        const fade = 1 - smoothstep(3.7, 4.15, t);
        const alphaEnv = smoothstep(0, 0.12, t) * (1 - smoothstep(3.95, 4.2, t));

        // camera shake at the impact
        let shakeX = 0;
        let shakeY = 0;
        if (impactAge >= 0 && impactAge < 0.45) {
          const amp = 4.2 * Math.exp(-impactAge * 9);
          shakeX = amp * Math.sin(impactAge * 92);
          shakeY = amp * 0.6 * Math.cos(impactAge * 71);
        }
        const v = shakeX || shakeY ? { ...view, x: view.x + shakeX * view.scale, y: view.y + shakeY * view.scale } : view;

        // hand charge glow + ball glow, used both by the environment pass and the frame flash
        const hand = clamp((t - CHARGE_START) / (THROW - CHARGE_START)) * (t < THROW ? 1 : clamp(1 - (t - THROW) / 0.18));
        const ballGlow = flightActive ? 0.35 + 0.65 * Math.sin(Math.PI * clamp(u)) : 0;
        const marker = t < HIT ? 0.5 + 0.5 * clamp((t - CHARGE_START) / (HIT - CHARGE_START)) : 0;
        const burn = smoothstep(HIT, HIT + 0.03, t) * (1 - smoothstep(HIT + 0.05, HIT + 0.4, t));

        engine.drawPass(bg, v, {
          setup(p) {
            p.set3fv("uPal", palUniform);
            p.set3fv("uWarm", warmUniform);
            p.set1f("uTime", t);
            p.set1f("uCharge", k * (t < THROW ? 1 : 0));
            p.set1f("uHand", hand);
            p.set1f("uBallX", ball[0]);
            p.set1f("uBallY", ball[1]);
            p.set1f("uBallGlow", ballGlow);
            p.set1f("uImpact", impact);
            p.set1f("uHeat", heat);
            p.set1f("uScorch", scorch);
            p.set1f("uMarker", marker);
            p.set1f("uBurn", burn);
            p.set1f("uFade", fade);
          },
        });

        const LA = engine.linesAlpha.begin();
        const L = engine.lines.begin();
        const Pp = engine.particles.begin();
        if (t < THROW + 0.06) addCharge(L, Pp, t);
        addFlight(L, Pp, t);
        addImpact(L, LA, Pp, t);
        engine.particles.end();
        LA.end();
        L.end();
        LA.draw(v);
        L.draw(v);
        engine.particles.draw(v, t);

        frame.alpha = alphaEnv;
        frame.flash = [white[0], white[1] * 0.92, white[2] * 0.82];
        frame.flashAmount = Math.min(0.012, flash * 0.011);
        frame.exposure = 1 + flash * 0.35;
        frame.bloom = 0.2 + flash * 0.18;
        frame.vignette = 0.58;
        frame.grain = 0.024;
        frame.saturation = 1.04;
      },
    };
  },
};






