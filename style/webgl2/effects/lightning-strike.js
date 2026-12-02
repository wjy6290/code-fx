// webgl2:lightning-strike — realistic targeted lightning strike, pure visual (no actor).
//
// Reference: pixelfx `lightning/lightning-strike` (MIT) for the staged rhythm (sigil charge on the floor ->
// stepped leader from above -> first stroke at 0.76s -> two restrikes at 1.04/1.26 -> cracks/arcs/scorch cool
// down over a 3s one-shot). This implementation is our own: no pixelfx code, no pixel buffers, no sprites —
// the channel and the Lichtenberg cracks are generated procedurally from the seed, lit as HDR additive strokes,
// and the environment is a procedural storm (fbm clouds, wet ground, rain, wet-ground reflection) with a
// two-mip bloom + ACES composite from the shared base.
//
// Anchors are frozen in API.md §6.1: ground lock / strike point / crack + scorch centre all at (480, 442).

import { GLSL_HASH, GLSL_NOISE, GLSL_UTIL, DESIGN_FRAG_HELPERS } from "../base/glsl.js";
import { buildRamp, hexToLinear, rampAt } from "../base/palette.js";
import { Rng, hashU32, hash01 } from "../base/rand.js";
import { TAU, clamp, lerp, smoothstep, easeOutCubic, easeOutQuad } from "../base/math.js";

const DESIGN = [960, 540];
const DURATION = 3;
const G = [480, 442]; // ground lock / strike point / crack + scorch centre
const TOP_Y = -110;
const MEET_Y = G[1] - 46;
const REACH = 132; // crack reach in design px
const SIG_RX = 126;
const SIG_RY = 27;

// Same stroke rhythm as the reference: first stroke 0.76s, restrikes 1.04 / 1.26. `k` = relative intensity.
const STROKES = [
  { t: 0.76, k: 1 },
  { t: 1.04, k: 0.8 },
  { t: 1.26, k: 0.55 },
];
const FLICKER = [1, 0.72, 0.3, 0.95, 0.5, 0.8, 0.22];
const LEAD_START = 0.48;
const LEAD_STEPS = 9;

const WARM_HEX = ["#140806", "#3c1409", "#8e2a09", "#dd5a12", "#ffa63c", "#ffe7b4"];
const WARM = buildRamp(WARM_HEX, 6); // linear ramp, fixed warm accents (embers/cracks) independent of palette

const PALETTES = {
  storm: ["#05060c", "#101729", "#223258", "#3f63b8", "#7fa6ff", "#c7ddff", "#f2f8ff", "#ffffff"],
  plasma: ["#0b0410", "#1c0e2e", "#3d1a63", "#8a2be2", "#c77dff", "#e9c7ff", "#f8ecff", "#ffffff"],
  toxic: ["#040b06", "#0b1f12", "#174a2a", "#2f8a4a", "#7fe08a", "#c8ffb0", "#efffdc", "#ffffff"],
  solar: ["#0a0703", "#241505", "#5c3208", "#b06a12", "#ffb43d", "#ffe08a", "#fff6d0", "#ffffff"],
};

function flickerLevel(a) {
  if (a < 0) return 0;
  return FLICKER[Math.floor(a * 30 + 1e-4)] ?? 0;
}

/** Active stroke state at time t (the most recent stroke whose flicker train is still running). */
function strokeState(t) {
  for (let i = STROKES.length - 1; i >= 0; i--) {
    const s = STROKES[i];
    if (t >= s.t) return { i, s, a: t - s.t, k: flickerLevel(t - s.t) * s.k };
  }
  return null;
}

/** Ground heat envelope after the strike (drives crack cooling + scorch glow). */
function heatAt(t) {
  let h = 0;
  for (const s of STROKES) {
    if (t < s.t) continue;
    h = Math.max(h, s.k * Math.pow(clamp(1 - (t - s.t) / 2.0), 1.2));
  }
  return h;
}

// ---------------------------------------------------------------- procedural geometry

/** Stepped-leader channel: a jagged trunk from above the frame down to the strike point + recursive forks. */
function makeBolt(seed) {
  const R = new Rng(hashU32(seed, 0x9e3779b1));
  const pts = [];
  let x = G[0] + R.range(-52, 52);
  let y = TOP_Y;
  pts.push([x, y]);
  // irregular descent: small random walk + occasional sharp lateral kicks, drifting toward the target
  while (y < MEET_Y - 6) {
    const step = R.range(5, 16);
    y = Math.min(MEET_Y, y + step);
    const u = clamp((y - TOP_Y) / (MEET_Y - TOP_Y));
    const toward = (G[0] - x) * 0.05;
    const kick = R.chance(0.16) ? R.range(-30, 30) * (0.45 + u) : 0;
    x += R.range(-6, 6) * (0.35 + u) + toward + kick;
    x = clamp(x, 320, 640);
    pts.push([x, y]);
  }
  pts.push([G[0] + R.range(-4, 4), G[1]]);
  const trunk = pts;
  const trunkLength = Math.abs(G[1] - TOP_Y);
  const widths = trunk.map((_, i) => 0.72 + hash01(seed, i, 0x51ed) * 0.75);

  const branches = [];
  const growBranch = (x0, y0, dir, len, width, depth, attachU) => {
    const bpts = [[x0, y0]];
    let bx = x0;
    let by = y0;
    let ang = dir;
    const n = Math.max(3, Math.round(len / 16));
    for (let i = 1; i <= n; i++) {
      ang += R.range(-0.4, 0.4);
      bx += Math.cos(ang) * R.range(8, 18);
      by += Math.abs(Math.sin(ang)) * R.range(4, 12) + 5;
      bx = clamp(bx, 70, 890);
      by = clamp(by, TOP_Y + 8, G[1] - 18);
      bpts.push([bx, by]);
      if (depth < 2 && i > 1 && R.chance(0.24)) {
        growBranch(bx, by, ang + R.sign() * R.range(0.4, 1.0), len * R.range(0.3, 0.55), width * 0.6, depth + 1, attachU);
      }
    }
    branches.push({ pts: bpts, width, attachU });
  };
  for (let i = 3; i < pts.length - 4; i += 2) {
    if (!R.chance(0.4)) continue;
    const [x0, y0] = pts[i];
    const attachU = (y0 - TOP_Y) / trunkLength;
    const dir = R.range(0.75, 2.35) * (R.chance(0.75) ? 1 : -1);
    growBranch(x0, y0, dir, R.range(35, 130), R.chance(0.35) ? 1.0 : 0.72, 0, attachU);
  }

  // crumble order: the spent channel breaks up from the top down after the last stroke
  const gone = trunk.map(([, y], i) => {
    const v = (y - TOP_Y) / trunkLength;
    return STROKES[STROKES.length - 1].t + 0.28 + 0.85 * (0.55 * hash01(seed, i, 5) + 0.45 * v);
  });
  return { pts: trunk, branches, gone, widths };
}

/** Lichtenberg ground cracks radiating from the strike point; points stored in screen space with perspective squash. */
function makeCracks(seed) {
  const R = new Rng(hashU32(seed, 0x51ed270b));
  const out = [];
  const grow = (cx, cz, angle, len, weight, depth) => {
    const pts = [[G[0] + cx, G[1] + cz, 0]];
    let d = 0;
    while (d < len) {
      angle += R.range(-0.34, 0.34);
      const step = R.range(7, 12);
      cx += Math.cos(angle) * step;
      cz += Math.sin(angle) * step * 0.42;
      d += step;
      pts.push([G[0] + cx, G[1] + cz, d]);
      if (depth < 2 && d > 20 && R.chance(0.15)) {
        grow(cx, cz, angle + R.sign() * R.range(0.5, 1.2), (len - d) * R.range(0.4, 0.7), weight * 0.62, depth + 1);
      }
    }
    out.push({ pts, weight });
  };
  for (let i = 0; i < 7; i++) {
    const baseAngle = (i / 7) * TAU + R.range(-0.35, 0.35);
    grow(R.range(-4, 4), R.range(-2, 2), baseAngle, REACH * R.range(0.62, 1.05), 1, 0);
  }
  return out;
}

/** Pre-generated particle set: everything is a closed-form function of birth time + age (seek-safe). */
function makeParticles(seed) {
  const R = new Rng(hashU32(seed, 0x27d4eb2f));
  const sparks = [];
  const embers = [];
  const dust = [];
  const smoke = [];
  const motes = [];
  const crumble = [];
  const flames = [];

  for (const s of STROKES) {
    const k = s.k;
    const nSparks = Math.round(46 * k);
    for (let j = 0; j < nSparks; j++) {
      const ang = -Math.PI / 2 + R.range(-1.35, 1.35);
      const sp = R.range(120, 360) * (0.6 + 0.4 * k);
      sparks.push({
        birth: s.t + R.range(0, 0.02),
        life: R.range(0.25, 0.75),
        x: G[0] + R.range(-4, 4),
        y: G[1] - R.range(0, 8),
        vx: Math.cos(ang) * sp,
        vy: Math.sin(ang) * sp - 40,
        grav: 640,
        size: R.range(1.3, 2.7),
        seed: R.next(),
        hot: R.chance(0.35),
      });
    }
    const nEmbers = Math.round(7 * k);
    for (let j = 0; j < nEmbers; j++) {
      embers.push({
        birth: s.t + R.range(0, 0.08),
        life: R.range(0.9, 1.8),
        x: G[0] + R.range(-6, 6),
        y: G[1] - R.range(2, 8),
        vx: R.range(-34, 34),
        vy: -R.range(40, 95),
        seed: R.next(),
        size: R.range(1.0, 2.0),
      });
    }
    const nDust = Math.round(10 * k);
    for (let j = 0; j < nDust; j++) {
      const dir = R.sign();
      dust.push({
        birth: s.t + R.range(0, 0.06),
        life: R.range(1.1, 2.2),
        x: G[0] + R.range(-10, 10),
        y: G[1] - R.range(1, 7),
        vx: dir * R.range(30, 130),
        vy: -R.range(6, 34),
        size: R.range(9, 22),
        grow: R.range(12, 30),
        seed: R.next(),
      });
    }
    const nSmoke = Math.round(9 * k);
    for (let j = 0; j < nSmoke; j++) {
      smoke.push({
        birth: s.t + R.range(0.02, 1.1),
        life: R.range(1.6, 2.7),
        x: G[0] + R.range(-24, 24),
        y: G[1] - R.range(2, 26),
        vx: R.range(-34, 34),
        vy: -R.range(28, 78),
        size: R.range(12, 24),
        grow: R.range(28, 66),
        seed: R.next(),
      });
    }
  }

  // static rising off the charging sigil
  for (let j = 0; j < 30; j++) {
    const ang = R.range(0, TAU);
    const r = R.range(0.55, 1.05);
    motes.push({
      birth: 0.1 + j * 0.021,
      life: R.range(0.45, 0.95),
      x: G[0] + Math.cos(ang) * SIG_RX * r,
      y: G[1] + Math.sin(ang) * SIG_RY * r,
      vx: R.range(-8, 8),
      vy: -R.range(18, 52),
      seed: R.next(),
      size: R.range(1.0, 2.4),
    });
  }

  // motes shed by the crumbling channel
  for (let i = 0; i < 28; i++) crumble.push({ seed: R.next() });

  // persistent rising column after the last stroke (aftermath keeps living)
  for (let j = 0; j < 16; j++) {
    smoke.push({
      birth: STROKES[2].t + 0.3 + j * 0.12,
      life: R.range(1.5, 2.6),
      x: G[0] + R.range(-16, 16),
      y: G[1] - R.range(4, 20),
      vx: R.range(-20, 20),
      vy: -R.range(36, 88),
      size: R.range(14, 26),
      grow: R.range(30, 70),
      seed: R.next(),
    });
  }

  // residual fire licks at the strike point after the third stroke (aftermath keeps living)
  for (let j = 0; j < 12; j++) {
    flames.push({
      birth: STROKES[2].t + 0.18 + j * 0.10,
      life: R.range(0.5, 1.0),
      x: G[0] + R.range(-13, 13),
      y: G[1] - R.range(1, 8),
      vx: R.range(-10, 10),
      vy: -R.range(18, 42),
      size: R.range(3.5, 7),
      seed: R.next(),
    });
  }
  return { sparks, embers, dust, smoke, motes, crumble, flames };
}

// ---------------------------------------------------------------- background shader

const BG_FRAG = /* glsl */ `
in vec2 vUv;
out vec4 fragColor;
uniform float uTime;
uniform float uSigil;
uniform float uBurn;
uniform float uDark;
uniform float uFlash;
uniform float uHeat;
uniform float uScorch;
uniform float uFade;
uniform vec3 uPal[8];
uniform vec3 uWarm[6];
${GLSL_HASH}
${GLSL_NOISE}
${GLSL_UTIL}
${DESIGN_FRAG_HELPERS}

const float GX = 480.0;
const float GY = 442.0;
const float HZ = 336.0;
const float SIG_RX = 126.0;
const float SIG_RY = 27.0;

float sigilMask(vec2 d) {
  vec2 q = (d - vec2(GX, GY)) / vec2(SIG_RX, SIG_RY);
  float r = length(q);
  float ang = atan(q.y, q.x);
  float spin = uTime * 0.75;
  float dashes = step(0.5, fract((ang / 6.2831853) * 22.0 + spin));
  float ring = smoothstep(0.05, 0.0, abs(r - 1.0));
  float ring2 = smoothstep(0.035, 0.0, abs(r - 0.78)) * step(0.45, fract((ang / 6.2831853) * 11.0 - spin * 1.4));
  float inner = smoothstep(0.04, 0.0, abs(r - 0.34)) * smoothstep(0.25, 0.5, uSigil);
  float ticks = smoothstep(0.045, 0.0, abs(r - 0.9)) * step(0.5, fract((ang / 6.2831853) * 8.0 + 0.25)) * smoothstep(0.5, 0.8, uSigil);
  float centre = exp(-r * r * 150.0) * smoothstep(0.05, 0.6, uSigil);
  float fill = smoothstep(1.0, 0.1, r) * 0.035;
  float reveal = smoothstep(0.0, 0.22, uSigil);
  return (ring * dashes * 0.85 + ring2 * 0.45 + inner * 0.5 + ticks * 0.75 + centre * 0.9 + fill) * reveal;
}

void main() {
  vec2 d = fxDesignCoord();
  float ground = smoothstep(HZ - 4.0, HZ + 6.0, d.y);
  float up = smoothstep(HZ + 40.0, -80.0, d.y);
  float boltDist = abs(d.x - GX);

  // ---------------- night sky: dark storm deck, cloud structure only visible where the bolt lights it
  vec3 zenith = uPal[0] * 0.55 + vec3(0.0008, 0.0012, 0.0028);
  vec3 horizon = uPal[1] * 1.15 + uPal[2] * 0.35;
  vec3 sky = mix(horizon, zenith, pow(up, 0.7));

  vec2 cuv = vec2(d.x * 0.0019, d.y * 0.0038);
  float c = fxWarpFbm(cuv * 2.6 + vec2(uTime * 0.006, uTime * 0.002), 5, 1.1);
  float cMask = smoothstep(0.38, 0.75, c) * smoothstep(HZ + 30.0, -90.0, d.y);
  vec3 cloudShadow = uPal[0] * 0.6 + uPal[1] * 0.55;
  vec3 cloudLit = uPal[1] * 1.1 + uPal[2] * 0.55;
  vec3 cloud = mix(cloudShadow, cloudLit, smoothstep(0.35, 0.85, c));
  float lit = uFlash * (0.55 * exp(-boltDist / 150.0) + 0.05);
  cloud += (uPal[5] * 2.6 + uPal[6] * 0.6) * lit * smoothstep(0.15, 0.7, c);
  cloud += (uPal[4] * 0.9 + uPal[3] * 0.4) * uSigil * (0.35 + 0.65 * fxNoise(vec2(uTime * 0.7, c * 3.0))) * smoothstep(0.3, 0.8, c) * 0.55;
  sky = mix(sky, cloud, cMask * 0.95);
  // distant sheet-lightning glow hugging the horizon
  sky += (uPal[3] * 0.8 + uPal[2] * 0.7) * exp(-abs(d.y - HZ) / 18.0) * (0.03 + 0.10 * uSigil + 0.38 * uFlash);
  sky *= 1.0 - uDark * 0.5;
  sky += uPal[4] * uDark * 0.03 * exp(-boltDist / 420.0);

  // ---------------- distant hills: two dark silhouette ridges just above the horizon (sells depth)
  float ridge1 = HZ - (10.0 + 20.0 * fxNoise(vec2(d.x * 0.0028, 9.1)) + 9.0 * fxNoise(vec2(d.x * 0.009, 3.3)));
  float ridge2 = HZ - (4.0 + 12.0 * fxNoise(vec2(d.x * 0.0045, 21.7)));
  float skyMask = 1.0 - smoothstep(HZ - 1.0, HZ + 2.0, d.y);
  vec3 hillFar = uPal[0] * 0.7 + uPal[1] * 0.3;
  vec3 hillNear = uPal[0] * 0.5;
  float m1 = smoothstep(ridge1 - 1.2, ridge1 + 0.6, d.y) * skyMask;
  float m2 = smoothstep(ridge2 - 1.0, ridge2 + 0.6, d.y) * skyMask;
  hillFar += uPal[2] * 0.11 * exp(-abs(d.y - ridge1) / 2.4) * (0.3 + 0.4 * uSigil + 0.7 * uFlash);
  sky = mix(sky, hillFar, m1 * 0.85);
  sky = mix(sky, hillNear, m2 * 0.9);

  // ---------------- wet asphalt / stone ground (perspective-warped procedural texture)
  float depth = clamp((d.y - HZ) / (540.0 - HZ), 0.0, 1.0);
  float z = 1.0 / (depth + 0.055);
  vec2 world = vec2((d.x - 480.0) * z * 0.085, z * 1.05);
  vec3 gfar = uPal[1] * 0.95 + uPal[2] * 0.3;
  vec3 gnear = uPal[0] * 0.75 + uPal[1] * 0.3;
  vec3 gcol = mix(gfar, gnear, smoothstep(0.0, 0.9, depth));
  vec2 gp = vec2(d.x * 0.0042, d.y * 0.024);
  float n1 = fxWarpFbm(gp + vec2(0.0, uTime * 0.012), 4, 0.95);
  float n2 = fxNoise(vec2(d.x * 0.018, d.y * 0.07) + 17.0);
  gcol *= 0.5 + 0.75 * n1 + 0.14 * (n2 - 0.5);
  float pud = smoothstep(0.53, 0.63, fxWarpFbm(vec2(d.x * 0.008 + 7.0, d.y * 0.028), 3, 1.1));
  vec3 skyRef = uPal[2] * 0.5 + uPal[3] * 0.12;
  gcol = mix(gcol, gcol * 0.4 + skyRef * 0.45, pud * 0.85);
  float refl = (0.30 * uFlash + 0.14 * uSigil + 0.07) * exp(-boltDist / 85.0) * smoothstep(HZ, 540.0, d.y);
  gcol += (uPal[4] * 1.4 + uPal[3] * 0.5) * refl;
  gcol += uPal[2] * 0.22 * exp(-abs(d.y - HZ) / 26.0) * smoothstep(HZ, HZ + 40.0, d.y);

  // scorch ring + ember rim (same centre as the strike point)
  vec2 sq = (d - vec2(GX, GY)) / vec2(52.0, 15.0);
  float sr = length(sq);
  float soot = smoothstep(1.05, 0.35, sr) * uScorch;
  gcol = mix(gcol, gcol * 0.15 + uPal[0] * 0.05, soot * 0.92);
  float ember = exp(-sr * sr * 1.6) * uHeat;
  gcol += uWarm[3] * ember * 0.9 + uWarm[2] * exp(-sr * 2.2) * uHeat * 0.6 + uWarm[4] * exp(-sr * 0.7) * uHeat * 0.08;

  vec3 col = mix(sky, gcol, ground);

  // volumetric-ish light scattering around the channel (what makes a bolt read as *bright air*, not a decal)
  float air = exp(-boltDist / 170.0) * smoothstep(HZ - 10.0, -60.0, d.y);
  col += (uPal[4] * 1.1 + uPal[3] * 0.55) * air * (0.015 + 0.42 * uFlash + 0.10 * uSigil);

  // ---------------- the floor sigil: charge-up telegraph, burnt away by the first stroke
  float sig = sigilMask(d) * ground;
  vec3 sigCol = mix(uPal[4], uPal[6], 0.5 + 0.5 * sin(uTime * 9.0));
  col += sigCol * sig * (0.42 + 1.0 * uSigil);
  col += uPal[3] * exp(-length((d - vec2(GX, GY)) / vec2(155.0, 58.0)) * 2.3) * uSigil * 0.48 * ground;
  col += uPal[2] * exp(-length((d - vec2(GX, GY)) / vec2(260.0, 100.0)) * 1.6) * uSigil * 0.14 * ground;
  col += (uPal[6] * 0.42 + uWarm[4] * 0.22) * uBurn * exp(-length((d - vec2(GX, GY)) / vec2(26.0, 10.0)) * 3.8) * ground;

  // ---------------- mist around the horizon + rain
  float mistN = fxNoise(vec2(d.x * 0.01 + uTime * 0.05, d.y * 0.03));
  float mist = exp(-abs(d.y - (HZ + 6.0)) / 24.0) * (0.5 + 0.5 * mistN);
  col = mix(col, uPal[2] * 0.7, mist * 0.15);
  float colId = floor(d.x / 6.0);
  float rs = fxHash11(colId + 13.0);
  float ry = fract((d.y - uTime * (520.0 + 380.0 * fxHash11(colId + 7.0)) + rs * 540.0) / 540.0);
  float rain = smoothstep(0.996, 1.0, ry) * smoothstep(0.55, 0.0, abs(fract(d.x / 6.0) - 0.5)) * step(0.7, rs);
  col += uPal[3] * rain * 0.16 * up;

  col *= uFade;
  fragColor = vec4(col, 1.0);
}
`;

// ---------------------------------------------------------------- effect definition

function pal(ramp, i) {
  return rampAt(ramp, i / 7);
}

function warm(w, i) {
  return rampAt(w, i / 5);
}

export const LIGHTNING_DEF = {
  id: "webgl2:lightning-strike",
  name: "Lightning Strike",
  category: "lightning",
  duration: DURATION,
  design: DESIGN,
  origin: [G[0], G[1]],
  defaultSeed: 5,
  defaultPalette: "storm",
  palettes: PALETTES,
  build(engine) {
    const ramp = engine.ramp(8);
    const P = Array.from({ length: 8 }, (_, i) => pal(ramp, i));
    const W = Array.from({ length: 6 }, (_, i) => warm(WARM, i));
    const bg = engine.createPass(BG_FRAG, "lightning/bg");
    const bolt = makeBolt(engine.seed);
    const cracks = makeCracks(engine.seed);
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
    const white = [1.0, 1.06, 1.22];
    const leaderCore = [1.0, 1.1, 1.3];
    const soot = [0.012, 0.009, 0.01];

    // ---- geometry helpers (no allocation in the hot path beyond segment writes)
    const addChannel = (L, t, st, leaderReach, dartHead) => {
      const trunk = bolt.pts;
      const fadeEnd = 1 - smoothstep(2.55, 2.95, t);
      const last = STROKES[STROKES.length - 1];
      const heat = heatAt(t);
      const cooling = !st && t >= last.t;
      const strokeK = st ? st.k : 0;
      const coreCol = st ? [white[0] * (0.7 + 0.55 * st.k), white[1] * (0.7 + 0.55 * st.k), white[2] * (0.7 + 0.55 * st.k)] : null;

      for (let i = 0; i < trunk.length - 1; i++) {
        const [x0, y0] = trunk[i];
        const [x1, y1] = trunk[i + 1];
        const midY = (y0 + y1) * 0.5;
        if (leaderReach !== null && midY > leaderReach) continue;
        if (cooling && t >= bolt.gone[i]) continue;
        const crumbleK = cooling ? clamp(1 - (t - last.t - 0.28) / Math.max(0.001, bolt.gone[i] - last.t - 0.28)) : 1;
        const live = st ? st.k : clamp(0.25 + heat * 0.75) * crumbleK;
        const wf = bolt.widths[i] || 1;
        if (live <= 0.01) continue;

        if (st) {
          // wide atmospheric glow, mid halo, hot core, two offset "thickness" copies
          L.add(x0, y0, x1, y1, (32 + 12 * st.k) * wf, P[3], 0.018 * st.k, 0, 1);
          L.add(x0, y0, x1, y1, (20 + 8 * st.k) * wf, P[3], 0.05 * st.k, 0.15, 1);
          L.add(x0, y0, x1, y1, (9 + 3 * st.k) * wf, P[4], 0.075 * st.k, 0.1, 1);
          L.add(x0, y0, x1, y1, 24 * wf, P[4], 0.05 * st.k, 0.15, 1);
          L.add(x0, y0, x1, y1, (3.2 + 1.2 * st.k) * wf, coreCol, 0.95 * st.k, 2.2, 0.3);
          const sway = Math.sin((y0 - TOP_Y) * 0.031 + t * 3.1);
          L.add(x0 + sway * 2.4, y0, x1 + sway * 2.4, y1, 1.5 * wf, P[5], 0.34 * st.k, 1.8, 0.35);
          L.add(x0 - sway * 1.6, y0, x1 - sway * 1.6, y1, 0.9 * wf, P[6], 0.3 * st.k, 1.4, 0.2);
        } else if (cooling) {
          const T = heat * crumbleK;
          const cool = T > 0.5 ? W[4] : T > 0.25 ? W[3] : T > 0.08 ? W[2] : P[2] * 0.7;
          L.add(x0, y0, x1, y1, 2.6 * wf, cool, 0.6 * live * fadeEnd, 1.6, 0.8);
          if (i % 3 === 0) L.add(x0, y0, x1, y1, 12, cool, 0.07 * live, 0, 1);
        } else {
          // stepped leader: bright young segments, dimmer trail behind
          const young = midY > leaderReach - 50;
          L.add(x0, y0, x1, y1, (young ? 2.0 : 1.2) * wf, young ? leaderCore : P[5], young ? 0.92 : 0.45, 3.0, 0.6);
          if (i % 2 === 0) L.add(x0, y0, x1, y1, young ? 9 : 5, P[4], young ? 0.1 : 0.05, 0, 1);
        }
      }

      // forks: lit with the stroke, cool with the channel (not drawn during the leader descent)
      if (leaderReach === null) {
        for (const br of bolt.branches) {
          const w = br.width;
          for (let i = 0; i < br.pts.length - 1; i++) {
            const [x0, y0] = br.pts[i];
            const [x1, y1] = br.pts[i + 1];
            if (st) {
              L.add(x0, y0, x1, y1, 5 * w, P[3], 0.03 * st.k * w, 0, 1);
              L.add(x0, y0, x1, y1, 1.2 * w, P[5], 0.3 * st.k * w, 1.8, 0.4);
              L.add(x0, y0, x1, y1, 0.7 * w, P[6], 0.24 * st.k * w, 1.2, 0.2);
            } else if (cooling) {
              const T = heat * clamp(1 - (t - last.t - 0.28) / 1.1);
              if (T <= 0.02) continue;
              L.add(x0, y0, x1, y1, 1.2 * w, T > 0.3 ? W[3] : P[2] * 0.7, 0.4 * T * fadeEnd, 1, 0.6);
            }
          }
        }
      }

      // downward dart that runs the channel just before each restrike
      if (dartHead !== null) {
        const headCol = [white[0], white[1], white[2]];
        const head = Math.floor(dartHead * (trunk.length - 1));
        for (let i = 0; i < head; i++) {
          const [x0, y0] = trunk[i];
          const [x1, y1] = trunk[i + 1];
          L.add(x0, y0, x1, y1, 1.6, P[5], 0.5, 2.4, 0.5);
        }
        const [hx, hy] = trunk[Math.min(head, trunk.length - 1)];
        L.add(hx - 7, hy, hx + 7, hy, 9, P[6], 0.9, 2.4, 1);
        L.add(hx, hy - 7, hx, hy + 7, 9, P[6], 0.9, 2.4, 1);
        L.add(hx - 18, hy, hx + 18, hy, 26, headCol, 0.16, 0, 1);
      }
    };

    const addCracks = (L, LA, t) => {
      if (t < STROKES[0].t) return;
      const front = REACH * easeOutCubic(clamp((t - STROKES[0].t) / 0.35));
      const T0 = heatAt(t);
      const fade = 1 - smoothstep(2.3, 2.95, t);
      const dim = 1 - 0.65 * smoothstep(1.3, 2.4, t);
      const s = strokeState(t);
      const elec = s && s.a < 0.14 ? s.k * (1 - s.a / 0.14) : 0;
      for (const br of cracks) {
        const w = br.weight;
        for (let i = 0; i < br.pts.length - 1; i++) {
          const a = br.pts[i];
          const b = br.pts[i + 1];
          if (b[2] > front) break;
          const q = b[2] / REACH;
          const n = hash01(Math.round(a[0] * 2), Math.round(a[1] * 2), 9);
          const T = T0 * (1.2 - q * 0.55) * (w < 1 ? 0.8 : 1) - n * 0.22;
          const fresh = b[2] > front - 9 && front < REACH - 2;
          LA.add(a[0], a[1] + 1, b[0], b[1] + 1, 2.4 * w, soot, 0.5 * fade, 1, 0.5);
          if (fresh || (elec > 0.3 && n < 0.85)) {
            const c = q < 0.5 ? P[6] : P[5];
            L.add(a[0], a[1], b[0], b[1], 1.8 * w, c, (fresh ? 0.95 : 0.6 * elec) * fade, 2.8, 1);
            if ((Math.round(b[2]) & 3) === 0) L.add(a[0], a[1], b[0], b[1], 10 * w, P[4], 0.22 * fade, 0, 1);
          } else if (T > 0.04) {
            const c = T > 0.72 ? W[3] : T > 0.4 ? W[2] : W[1];
            L.add(a[0], a[1], b[0], b[1], 1.7 * w, c, fade * dim * (0.45 + 0.4 * Math.min(1, T * 1.6)), 1.5, 0.9);
            if ((Math.round(b[2]) & 3) === 0) L.add(a[0], a[1], b[0], b[1], 8 * w, c, 0.065 * T * fade * dim, 0, 1);
          }
        }
      }
      // ground contact ember glow
      if (T0 > 0) {
        L.add(G[0] - 26, G[1] + 1, G[0] + 26, G[1] + 1, 7, W[3], 0.28 * T0 * fade * dim, 1, 1);
        L.add(G[0] - 14, G[1] - 2, G[0] + 14, G[1] - 2, 4, W[4], 0.24 * T0 * fade * dim, 1, 1);
      }
    };

    const addShockRings = (L, t) => {
      for (const s of STROKES) {
        const a = t - s.t;
        if (a < 0 || a > 0.5) continue;
        const k = s.k * (1 - a / 0.5);
        const r = 26 + 300 * easeOutCubic(a / 0.45);
        const alpha = 0.55 * k * (1 - a / 0.5);
        const sy = 0.2;
        const n = 30;
        for (let i = 0; i < n; i++) {
          const a0 = (i / n) * TAU;
          const a1 = ((i + 1) / n) * TAU;
          L.add(G[0] + Math.cos(a0) * r, G[1] + Math.sin(a0) * r * sy, G[0] + Math.cos(a1) * r, G[1] + Math.sin(a1) * r * sy, 2.2, P[5], alpha, 1.2, 0.8);
        }
      }
    };

    const addReflection = (L, t) => {
      const s = strokeState(t);
      const last = STROKES[STROKES.length - 1];
      if (!s && (t < last.t || heatAt(t) < 0.05)) return;
      const k = s ? s.k : heatAt(t) * 0.7;
      const fade = 1 - smoothstep(2.3, 2.95, t);
      if (k <= 0.01) return;
      const trunk = bolt.pts;
      for (let i = 0; i < trunk.length - 1; i++) {
        const [x0, y0] = trunk[i];
        const [x1, y1] = trunk[i + 1];
        if (y1 > G[1] - 4) continue;
        const r0 = G[1] + (G[1] - y0) * 0.42;
        const r1 = G[1] + (G[1] - y1) * 0.42;
        if (r1 > 552) continue;
        const depth = clamp((G[1] - y0) / 500, 0, 1);
        const wob = Math.sin(y0 * 0.04 + t * 5.0) * (3 + 7 * depth);
        L.add(x0 + wob, r0, x1 + wob, r1, 9 + 10 * depth, P[3], 0.05 * k * (1 - depth) * fade, 0.6, 1);
        L.add(x0 + wob * 0.6, r0, x1 + wob * 0.6, r1, 4, P[5], 0.04 * k * (1 - depth) * fade, 0.8, 1);
      }
    };

    const addStreamer = (L, t) => {
      const u = clamp((t - 0.62) / (STROKES[0].t - 0.62));
      if (u <= 0 || u >= 1) return;
      const h = (G[1] - MEET_Y) * easeOutQuad(u);
      const R = new Rng(hashU32(engine.seed, 1234, Math.floor(t * 30)));
      let x = G[0] + R.range(-3, 3);
      let y = G[1];
      const n = 7;
      for (let i = 0; i < n; i++) {
        const ny = G[1] - (h * (i + 1)) / n;
        const nx = G[0] + R.range(-9, 9) * (1 - i / n);
        L.add(x, y, nx, ny, i === n - 1 ? 2.4 : 1.6, i > n - 3 ? P[6] : P[4], 0.35 + 0.5 * (i / n), 1.8, 0.8);
        x = nx;
        y = ny;
      }
      L.add(G[0] + R.range(-14, 14), G[1] - h, G[0] + R.range(-14, 14), G[1] - h, 8, P[6], 0.6 * (1 - u) + 0.2, 2, 1);
    };

    // ---- particle emission (closed form, pre-generated)
    const emitParticles = (P2, t, tGlobalFade) => {
      const charge = clamp(t / STROKES[0].t) ** 1.5;
      for (const p of fx.motes) {
        const age = t - p.birth;
        if (age < 0 || age > p.life) continue;
        const a = age / p.life;
        const alpha = Math.sin(Math.PI * a) * (0.25 + 0.75 * charge) * tGlobalFade;
        if (alpha <= 0.01) continue;
        P2.glint(p.x + p.vx * age, p.y + p.vy * age, p.size * (1 + a * 0.6), P[6], alpha * 0.8, p.seed);
      }
      for (const p of fx.sparks) {
        const age = t - p.birth;
        if (age < 0 || age > p.life) continue;
        const a = age / p.life;
        const x = p.x + p.vx * age;
        const y = p.y + p.vy * age + 0.5 * p.grav * age * age;
        if (y > 560) continue;
        const vy = p.vy + p.grav * age;
        const sp = Math.hypot(p.vx, vy) || 1;
        const alpha = (1 - a) * (1 - a) * tGlobalFade;
        const col = p.hot ? P[6] : W[4];
        P2.spark(x, y, p.size, col, alpha, p.seed, Math.atan2(vy, p.vx), 3.2 + sp * 0.012);
        if (p.hot && a < 0.3) P2.glint(x, y, p.size * 2.4, P[5], alpha * 0.5, p.seed);
      }
      for (const p of fx.embers) {
        const age = t - p.birth;
        if (age < 0 || age > p.life) continue;
        const a = age / p.life;
        const alpha = (1 - a) * 0.9 * tGlobalFade;
        const x = p.x + p.vx * age + Math.sin(age * 7 + p.seed * 20) * 6;
        const y = p.y + p.vy * age;
        P2.ember(x, y, p.size * (1 - a * 0.35), W[4], alpha, p.seed);
      }
      for (const p of fx.dust) {
        const age = t - p.birth;
        if (age < 0 || age > p.life) continue;
        const a = age / p.life;
        const drag = 0.62;
        const dist = (p.vx * (1 - Math.exp(-age * drag))) / drag;
        const x = p.x + dist;
        const y = p.y + p.vy * age - 10 * age * age;
        const size = p.size + p.grow * easeOutCubic(a);
        const alpha = 0.3 * Math.pow(1 - a, 1.35) * tGlobalFade;
        const c = [W[1][0] * 0.4 + P[1][0] * 0.6, W[1][1] * 0.4 + P[1][1] * 0.6, W[1][2] * 0.4 + P[1][2] * 0.6];
        P2.smokePuff(x, y, size, c, alpha, p.seed, p.seed * 6);
      }
      for (const p of fx.smoke) {
        const age = t - p.birth;
        if (age < 0 || age > p.life) continue;
        const a = age / p.life;
        const x = p.x + p.vx * age;
        const y = p.y + p.vy * age;
        const size = p.size + p.grow * easeOutCubic(a);
        const alpha = 0.34 * Math.pow(1 - a, 1.3) * tGlobalFade;
        const c = [0.05 + P[2][0] * 0.5, 0.052 + P[2][1] * 0.55, 0.058 + P[2][2] * 0.5];
        P2.smokePuff(x, y, size, c, alpha, p.seed, p.seed * 6);
      }
      // residual fire licks: flickering tongues around the scorch after the last stroke
      for (const p of fx.flames) {
        const age = t - p.birth;
        if (age < 0 || age > p.life) continue;
        const a = age / p.life;
        const flick = 0.62 + 0.38 * Math.sin(t * 31 + p.seed * 37);
        const x = p.x + p.vx * age + Math.sin(age * 9 + p.seed * 12) * 3.5;
        const y = p.y + p.vy * age;
        const alpha = Math.pow(1 - a, 1.2) * flick * 0.85 * tGlobalFade;
        P2.fire(x, y, p.size * (1 - a * 0.45), W[4], alpha, p.seed, p.seed * 6);
        P2.fire(x, y + 2, p.size * 0.6 * (1 - a * 0.6), W[3], alpha * 0.8, p.seed + 0.5, p.seed * 3);
      }
      // motes shed while the channel crumbles (emission time = per-segment crumble time)
      const last = STROKES[STROKES.length - 1];
      if (t > last.t + 0.28) {
        let idx = 0;
        for (let i = 0; i < bolt.pts.length; i += 2) {
          const b = bolt.gone[i];
          if (t < b || idx >= fx.crumble.length) continue;
          const p = fx.crumble[idx++];
          const age = t - b;
          if (age > 0.55) continue;
          const x = bolt.pts[i][0];
          const y = bolt.pts[i][1];
          const alpha = (1 - age / 0.55) * 0.7 * tGlobalFade;
          P2.glint(x + Math.sin(age * 9 + p.seed * 20) * 5, y + age * (18 + p.seed * 30), 1.1 + p.seed * 1.4, P[4], alpha, p.seed);
        }
      }
    };

    return {
      draw(t, view, frame) {
        const charge = clamp(t / STROKES[0].t) ** 1.5;
        const dark = 0.5 * smoothstep(0.46, 0.66, t) * (1 - smoothstep(0.75, 0.78, t));
        const heat = heatAt(t);
        const s = strokeState(t);
        let flash = 0;
        for (const st of STROKES) {
          const a = t - st.t;
          if (a >= 0) flash += st.k * Math.exp(-a / 0.08) * 0.5;
        }
        flash += 0.12 * smoothstep(0.66, 0.755, t) * (1 - smoothstep(0.755, 0.775, t)) * 0.2;
        flash = clamp(flash, 0, 1.4);
        const fade = 1 - smoothstep(2.55, 2.95, t);
        const alphaEnv = smoothstep(0, 0.1, t) * (1 - smoothstep(2.78, 3.0, t));

        // camera shake on each stroke (deterministic; shared by background + geometry)
        let shakeX = 0;
        let shakeY = 0;
        for (const st of STROKES) {
          const a = t - st.t;
          if (a < 0 || a > 0.4) continue;
          const amp = 5.5 * st.k * Math.exp(-a * 9);
          shakeX += amp * Math.sin(a * 84 + st.t * 30);
          shakeY += amp * 0.55 * Math.cos(a * 66 + st.t * 20);
        }
        const v = shakeX || shakeY ? { ...view, x: view.x + shakeX * view.scale, y: view.y + shakeY * view.scale } : view;

        // ---- background / environment / sigil / scorch
        engine.drawPass(bg, v, {
          setup(p) {
            p.set3fv("uPal", palUniform);
            p.set3fv("uWarm", warmUniform);
            p.set1f("uTime", t);
            p.set1f("uSigil", charge * (1 - smoothstep(0.76, 0.82, t)));
            p.set1f("uBurn", smoothstep(0.76, 0.785, t) * (1 - smoothstep(0.8, 1.1, t)));
            p.set1f("uDark", dark);
            p.set1f("uFlash", flash);
            p.set1f("uHeat", heat);
            p.set1f("uScorch", t >= STROKES[0].t ? 0.85 : 0);
            p.set1f("uFade", fade);
          },
        });

        // ---- soot / cracks (alpha) first, then additive light strokes
        const LA = engine.linesAlpha.begin();
        const L = engine.lines.begin();
        addCracks(L, LA, t);
        addChannel(L, t, s, t >= LEAD_START && t < STROKES[0].t ? leaderReach(t) : null, dartHead(t));
        addReflection(L, t);
        addShockRings(L, t);
        addStreamer(L, t);
        LA.end();
        L.end();
        LA.draw(v);
        L.draw(v);

        // ---- particles: smoke first, then additive fire/sparks/embers
        const Pp = engine.particles.begin();
        emitParticles(Pp, t, fade);
        engine.particles.end();
        engine.particles.draw(v, t);

        frame.alpha = alphaEnv;
        frame.flash = [P[6][0] * 0.85 + 0.15, P[6][1] * 0.9 + 0.15, P[6][2]];
        frame.flashAmount = Math.min(0.16, flash * 0.08);
        frame.exposure = 1 + flash * 0.62;
        frame.bloom = 0.16 + flash * 0.18;
        frame.vignette = 0.62;
        frame.grain = 0.028;
        frame.saturation = 1.06;
      },
    };
  },
};

/** Leader reach (design y) during the descent, quantised into LEAD_STEPS so it reads as stepped. */
function leaderReach(t) {
  const u = clamp((t - LEAD_START) / (STROKES[0].t - LEAD_START));
  const st = Math.min(LEAD_STEPS, Math.floor(u * LEAD_STEPS) + 1);
  return TOP_Y + (MEET_Y - TOP_Y) * Math.pow(st / LEAD_STEPS, 1.2);
}

/** Before a restrike a bright dart runs down the channel; returns progress 0..1 (null = no dart). */
function dartHead(t) {
  for (let i = 1; i < STROKES.length; i++) {
    const next = STROKES[i];
    if (t >= next.t - 0.06 && t < next.t) {
      return clamp((t - (next.t - 0.06)) / 0.06);
    }
  }
  return null;
}











