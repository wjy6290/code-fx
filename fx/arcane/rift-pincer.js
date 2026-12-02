// Rift pincer — two shear cracks tear open on either side of the mark, charge together and thrust in
// on the same frame; two straight tapered blade-lights from the rift centres cross just past the mark
// in one white flash, then the blades are drawn back and both cracks seal shut.
// A pure function of time: the same t always draws the same frame, grains included.
import { clamp, ease, fit, mix, rand, seg, smooth, TAU, WHITE } from "../../core/index.js";

export const meta = {
  name: "Rift pincer",
  desc: "Two shear cracks tear open either side of the mark, charge together and thrust in on the same frame; two straight blades cross in one white flash before both seal shut.",
  tags: ["arcane", "rift", "pincer", "dual", "thrust", "symmetric", "crack", "one-shot"],
  size: [256, 160],
  origin: [128, 118],
  duration: 1.6,
  loop: false,
  fps: 30,
  bg: "ground",
  options: {
    palette: ["#070b14", "#101c33", "#1d3357", "#315780", "#4f83b3", "#86b8dd", "#cfe9fa", "#ffffff"],
    seed: 6,
  },
};

const D = 1.6;
const RX = 92, RY = -62, RH = 32;                // crack centre, half height: 64 px tall, x = +-92
const KX = 0, KY = -46;                          // the mark: where the two blades cross
const REACH = Math.hypot(RX, KY - RY);           // rift centre -> crossing point (93.4 px)
const UX = RX / REACH, UY = (KY - RY) / REACH;   // unit vector from a rift centre toward the mark
const OVERSHOOT = 11.5;                          // each blade runs this far past the crossing point
const BLADE_LEN = REACH + OVERSHOOT;
const NR = RH * 2 + 1;

// phases, seconds
const SEAM1 = 0.06;                    // 0.00-0.06  a 1 px light seam is cut across, both sides together
const TEAR0 = 0.08, TEAR1 = 0.26;      // 0.08-0.26  both cracks tear wide
const CHG0 = 0.26, CHG1 = 0.46;        // 0.26-0.46  charge: lips climb, fissures spread, grains are pulled in
const TH0 = 0.46, HIT = 0.52;          // 0.46-0.52  both blades thrust in and arrive together
const REC0 = 0.56, REC1 = 0.80;        // 0.52-0.56  the cross flash; then both blades are drawn back in
const CL0 = 0.80, CL1 = 0.98;          // 0.80-0.98  both cracks seal, ends first, into a line of light
const END0 = 0.98, END1 = 1.42;        // 0.98-1.42  the scorch and a few grains cool and clear

/** Everything the frame needs, from t alone. */
function setup(t, o) {
  const C = fit(o.palette ?? meta.options.palette, 8);
  const S = (o.seed ?? meta.options.seed) | 0;
  const seam = ease.outCubic(seg(t, 0, SEAM1));
  const closeS = Math.pow(seg(t, CL0, CL1), 0.8);
  const eh = RH * (0.15 + 0.85 * seam) * (1 - closeS);
  const openW = ease.outBack(seg(t, TEAR0, TEAR1), 1.15) * (1 - 0.45 * closeS);
  const charge = smooth(CHG0, CHG1, t) * (1 - 0.45 * smooth(REC0, REC1, t));
  const cock = smooth(CHG1 - 0.07, CHG1, t) * (1 - smooth(CHG1, HIT, t));
  const hitFlare = t >= HIT ? 1 - smooth(HIT, HIT + 0.11, t) : 0;
  const seal = smooth(CL0 + 0.02, CL1 - 0.04, t);
  const squeeze = smooth(CL0 + 0.1, CL1 - 0.03, t) * (1 - smooth(CL1 - 0.03, CL1 + 0.01, t));
  const tail = 1 - smooth(END0 + 0.02, END1 - 0.04, t);
  // the thrust: both blades grow from 0 to full on the same frames; then both retract tip-first
  const ext = t < TH0 ? 0 : t < HIT ? ease.outQuad(seg(t, TH0, HIT)) : 1;
  const ret = t > REC0 ? seg(t, REC0, REC1) : 0;
  const frac = clamp(ext - ret, 0, 1);
  const st = { C, S, t, seam, closeS, eh, openW, charge, cock, hitFlare, seal, squeeze, tail, frac, ret };
  st.rows = crackRows(st);
  return st;
}

/**
 * Per-row lips of the right-hand crack; the left one mirrors them, so the silhouette is symmetric.
 * A slit, not a leaf: full width most of its length and a sharp taper to both points, its edges
 * chewed into steps by shards of glass.
 */
function crackRows(st) {
  const { t, S, eh, openW, cock, closeS } = st;
  const rows = new Array(NR).fill(null);
  const breathe = 1 + 0.03 * Math.sin(t * 5.2);
  for (let i = 0; i < NR; i++) {
    const y = RY - RH + i;
    if (Math.abs(y - RY) > eh + 0.5) continue;
    const v = clamp((y - RY) / RH, -1, 1);
    const kink = (rand(S, 17, Math.floor(i / 7), 9) - 0.5) * 1.1;
    const bend = 0.8 * Math.sin(v * 2.6 + 0.7) + 0.4 * Math.sin(v * 6.1 - 1.2) + kink;
    const n1 = rand(S, 17, Math.floor(i / 3), 1), n2 = rand(S, 17, Math.floor(i / 2), 2), n3 = rand(S, 17, i, 3);
    const av = Math.abs(v), edgeT = v < 0 ? 0.6 : 0.82;
    const taper = av <= edgeT ? 1 : Math.pow((1 - av) / (1 - edgeT), 0.8);
    const shard = 0.88 + 0.3 * n1;
    const spike = rand(S, 17, i, 4) < 0.05 ? 1.1 : 0;
    // 8-10 px wide in the middle, sealed to a hairline as closeS -> 1
    const hw = (0.45 + (3.8 + spike) * taper * shard * clamp(openW, 0, 1.14)) *
      (1 - 0.85 * closeS) * (1 - 0.13 * cock) * breathe;
    const jit = 0.25 + 0.75 * clamp(openW);
    const jl = (n2 - 0.5) * 1.6 * jit, jr = (n3 - 0.5) * 1.6 * jit;
    const cx = RX + bend * jit;
    rows[i] = { y, v, taper, cx, xl: cx - hw + jl, xr: cx + hw + jr };
  }
  return rows;
}

/** Light pooling on the floor under the cracks, and the burnt glass the crossing point leaves. */
function drawFloor(p, st) {
  const { C, t, S, charge, tail } = st;
  const h = t - HIT;
  if (h < 0) {
    const k = (0.3 + 0.5 * charge) * (1 - st.closeS);
    for (const sg of [-1, 1]) {
      p.glow(sg * RX, -1, 20, C[4], 0.1 * k);
      for (let i = 0; i < 10; i++) {
        const g = rand(S, sg + 81, i, 1) * TAU, rr = 3 + rand(S, sg + 81, i, 2) * 12;
        p.dot(sg * RX + Math.cos(g) * rr, Math.sin(g) * rr * 0.28, i % 3 ? C[3] : C[4], 0.24 * k * (0.6 + 0.4 * Math.sin(t * 3 + i)));
      }
    }
    return;
  }
  const k = tail, cool = smooth(0, 0.8, h);
  // a burnt, glassy patch under the crossing point
  p.ellipse(0, 0, 16, 4.4, (d) => (d < 0.5 ? C[0] : C[1]), 0.62 * k);
  // hairline cracks run out across the floor, then cool to the deepest colour
  const heat = 1 - smooth(0.02, 1.0, h);
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * TAU + 0.35 + rand(S, i, 91) * 0.5;
    const L = (10 + 13 * rand(S, i, 92)) * (1 - 0.2 * cool);
    const x1 = Math.cos(a) * L, y1 = Math.sin(a) * L * 0.3;
    p.line(0, 0, x1, y1, C[1], 0.42 * k);
    p.line(0, 0, x1, y1, mix(C[2], WHITE, heat), Math.max(0.02, heat * 0.85 * k));
    p.dot(x1, y1, C[5], 0.22 * heat * k);
  }
  // a few embers still caught in the burnt glass, fading
  const rimA = (1 - smooth(0.05, 0.65, h)) * 0.9 * k;
  if (rimA > 0.03) {
    const rimC = mix(C[6], C[2], cool);
    for (let i = 0; i < 9; i++) {
      const g = rand(S, i, 95) * TAU, rr = 5 + 11 * rand(S, i, 96);
      if (rand(S, i, Math.floor(t * 14), 97) < 0.35) continue;
      p.dot(Math.cos(g) * rr, Math.sin(g) * rr * 0.26, rimC, rimA);
    }
  }
  p.glow(0, -1, 30, C[4], 0.3 * (1 - smooth(0.1, 0.9, h)) * k);
}

/**
 * One shear crack: near-black glass inside, a white-hot uneven lip, two or three cold swirls in the
 * dark, and light only on the outside of the lips — the inside of the slit must stay the darkest thing.
 */
function drawCrack(p, st, sg) {
  const { C, t, S, rows, eh, openW, charge, hitFlare, seal, squeeze, closeS } = st;
  if (eh < 0.5) return;
  const rimK = clamp(0.42 + 0.5 * charge + 1.5 * hitFlare + 1.2 * squeeze, 0, 2);
  const lipPhase = t * 6.4 + (sg > 0 ? 0 : 2.0);
  for (let i = 0; i < NR; i++) {
    const r = rows[i];
    if (!r) continue;
    const y = r.y;
    const xl = sg > 0 ? r.xl : -r.xr;
    const xr = sg > 0 ? r.xr : -r.xl;
    const w = xr - xl;
    const hot = clamp(
      0.3 + 0.55 * Math.pow(0.5 + 0.5 * Math.sin(y * 0.24 + lipPhase), 2.4) +
        0.16 * Math.pow(0.5 + 0.5 * Math.sin(y * 0.1 - lipPhase * 0.6 + 1.7), 3) + rimK * 0.36,
      0, 1.8);
    // as it squeezes shut the last of it is a 1 px line of light
    if (closeS > 0.7) {
      p.dot(r.cx * sg, y, seal > 0.45 ? WHITE : C[6], 1);
      continue;
    }
    // a hairline: the seam before it is torn, and the last line as it seals
    if (w < 1.4) {
      p.dot(r.cx * sg, y, seal > 0.3 || openW < 0.18 ? (hot > 1.1 ? WHITE : C[6]) : C[3], 1);
      continue;
    }
    // the very tip of a torn crack is a dark hairline, not a bright capsule end
    if (w < 2.3 && seal < 0.2) {
      p.dot(r.cx * sg, y, C[3], 1);
      continue;
    }
    // near-black glass: a deep core between two darker shear faces; it pales only as it seals
    const core = seal > 0.66 ? C[3] : seal > 0.34 ? C[2] : seal > 0.12 ? C[1] : C[0];
    const face = seal > 0.34 ? C[2] : C[1];
    p.line(xl, y, xr, y, (u) => (Math.min(u, 1 - u) < 0.26 ? face : core), 1);
    // two or three cold, dark-blue swirls turn slowly inside the glass
    if (w > 3 && seal < 0.2) {
      for (let k = 0; k < 3; k++) {
        if (k === 2 && w < 4.6) continue;
        const sw = (xl + xr) * 0.5 + (k === 0 ? 0.3 : k === 1 ? -0.27 : 0.05) * w +
          Math.sin(r.v * 4.6 + t * (1.9 + k * 0.7) + k * 2.4 + sg * 0.5) * 1.1;
        if (sw > xl + 1 && sw < xr - 1) p.dot(sw, y, C[1], 1);
      }
    }
    // the lips: 1 px, white-hot only where the shear runs hottest, dying out at the two points
    const hs = hot * (0.55 + 0.45 * r.taper);
    const tipCool = 1 - smooth(0.0, 0.26, w - 2.3);
    const lipC = seal > 0.3 ? WHITE : tipCool > 0.6 ? C[3] : tipCool > 0.3 ? C[4] : hs > 0.88 ? WHITE : hs > 0.62 ? C[6] : C[5];
    p.px(xl, y, lipC);
    p.px(xr, y, lipC);
  }
  // light sits outside the lips: the slit itself keeps its dark
  const gl = (0.22 + 0.3 * charge + 0.6 * hitFlare + 0.55 * squeeze + 0.3 * seal) * (1 - 0.3 * closeS);
  if (gl > 0.02) {
    for (const s of [-1, 1]) {
      const gx = sg * RX + s * 6.5;
      p.glowLine(gx, RY - eh * 0.8, gx, RY + eh * 0.8, 4, C[4], gl * 0.6);
      p.glow(gx, RY, 10, C[4], gl * 0.3);
    }
  }
  // the last flash of the 1 px seam as the crack vanishes
  if (squeeze > 0.04) {
    for (let y = RY - 2.5; y <= RY + 2.5; y += 0.5) p.dot(sg * RX, y, WHITE, clamp(squeeze, 0, 1));
    p.glow(sg * RX, RY, 4.5, C[6], 0.4 * squeeze);
  }
}

/** The crack tips: a hairline split runs on past each end, and two grains of light where the seam was cut. */
function drawTips(p, st, sg) {
  const { C, t, S, eh, charge, closeS } = st;
  if (closeS > 0.7) return;
  const len = (1 + 4 * smooth(TEAR0, CHG1, t)) * (1 - closeS);
  const bend = (v) => 0.8 * Math.sin(v * 2.6 + 0.7) + 0.4 * Math.sin(v * 6.1 - 1.2);
  for (const sy of [-1, 1]) {
    const y0 = RY + sy * eh;
    for (let d = 1; d <= len; d++) {
      const v = clamp((y0 + sy * d - RY) / RH, -1.3, 1.3);
      const x = sg * (RX + bend(v) + Math.sin(d * 2.1 + t * 3.1) * 0.5);
      const a = (1 - d / (len + 1.5)) * (0.4 + 0.5 * charge);
      p.dot(x, y0 + sy * (d - 0.5), d < 2 ? C[6] : C[4], a);
    }
    if (t < 0.16) {
      const k = 1 - smooth(0.1, 0.16, t);
      p.dot(sg * (RX + bend(sy)), y0, WHITE, k);
      p.glow(sg * RX, y0, 5, C[6], 0.3 * k);
    }
  }
}

/** Fissures spreading sideways off the lip as the crack works open; they are the charge made visible. */
function drawBranches(p, st, sg) {
  const { C, t, S, rows, eh, charge, hitFlare } = st;
  const grow = smooth(TEAR0 + 0.04, CHG1 - 0.02, t) * (1 - smooth(CL0, CL0 + 0.08, t));
  if (grow <= 0.03) return;
  for (let b = 0; b < 2; b++) {
    const by = RY + (b ? 1 : -1) * RH * (0.24 + 0.3 * rand(S, sg + 23, b, 1));
    if (Math.abs(by - RY) > eh - 2) continue;
    const row = rows[clamp(Math.round(by - (RY - RH)), 0, NR - 1)];
    if (!row) continue;
    const out = b ? 1 : -1;
    const x0 = out > 0 ? row.xr : row.xl;
    const len = (2.5 + 5 * grow) * (0.75 + 0.5 * rand(S, sg + 23, b, 2));
    const x1 = x0 + out * len * 0.45, y1 = by + (rand(S, sg + 23, b, 3) - 0.5) * 6;
    const x2 = x1 + out * len * 0.35, y2 = y1 + (rand(S, sg + 23, b, 4) - 0.5) * 7;
    const x3 = x2 + out * len * 0.2, y3 = y2 + (rand(S, sg + 23, b, 5) - 0.5) * 5;
    const mx = (x) => (sg > 0 ? x : -x);
    p.line(mx(x0), by, mx(x1), y1, (u) => (u < 0.5 ? C[6] : C[5]), 0.95 * grow);
    p.line(mx(x1), y1, mx(x2), y2, (u) => (u < 0.5 ? C[5] : C[4]), 0.75 * grow);
    p.line(mx(x2), y2, mx(x3), y3, C[4], 0.55 * grow);
    p.dot(mx(x3), y3, charge + hitFlare > 0.9 ? C[6] : C[5], 0.55 * grow);
  }
}

/** Grains of light pulled into the crack while it charges; they fade before they reach the dark inside. */
function drawInfall(p, st, sg) {
  const { C, t, S } = st;
  const cx = sg * RX;
  for (let i = 0; i < 7; i++) {
    const t0 = 0.16 + rand(S, sg + 51, i, 1) * 0.26;
    const life = 0.16 + rand(S, sg + 51, i, 2) * 0.14;
    const age = t - t0;
    if (age < 0 || age > life) continue;
    const q = age / life;
    const a0 = rand(S, sg + 51, i, 3) * TAU;
    const dd = (10 + rand(S, sg + 51, i, 4) * 12) * Math.pow(1 - q, 1.35) + 5.5;
    const th = a0 + q * 2.8;
    const x = cx + Math.cos(th) * dd * 0.8, y = RY + Math.sin(th) * dd;
    const a = Math.sin(Math.PI * q) * (1 - smooth(0.45, 0.85, q)) * 0.9;
    p.dot(x, y, q > 0.5 ? WHITE : C[6], a);
  }
}

/** A few glass grains thrown off as the seam tears; they are born on the lip, never in the dark. */
function drawTearSparks(p, st, sg) {
  const { C, t, S } = st;
  for (let i = 0; i < 8; i++) {
    const t0 = 0.09 + rand(S, sg + 41, i, 1) * 0.15;
    const life = 0.16 + rand(S, sg + 41, i, 2) * 0.22;
    const age = t - t0;
    if (age < 0.02 || age > life) continue;
    const q = (age - 0.02) / (life - 0.02);
    const y0 = RY - RH * 0.8 + rand(S, sg + 41, i, 3) * RH * 1.6;
    const x0 = sg * (RX + 2.5);
    const vx = sg * (16 + rand(S, sg + 41, i, 4) * 34);
    const vy = (rand(S, sg + 41, i, 5) - 0.5) * 50;
    const x = x0 + vx * age, y = y0 + vy * age + 30 * age * age;
    if (Math.abs(x) < RX + 4) continue;           // never draw a grain inside the dark of the slit
    const age2 = Math.max(0, age - 0.03);
    p.line(x0 + vx * age2, y0 + vy * age2 + 30 * age2 * age2, x, y, q < 0.3 ? WHITE : q < 0.6 ? C[6] : C[4], 1 - q * 0.75);
    if (i % 4 === 0) p.glow(x, y, 3, C[5], 0.12 * (1 - q));
  }
}

/** The mark: a 1 px vertical premonition line that grows as both sides charge. */
function drawOmen(p, st) {
  const { C, t } = st;
  const k = smooth(CHG0 + 0.06, HIT - 0.01, t) * (1 - smooth(HIT, HIT + 0.02, t));
  if (k <= 0.02) return;
  const hh = 3 + 7 * k;
  for (let y = Math.ceil(KY - hh); y <= KY + hh; y++) {
    const f = Math.sin(y * 1.35 + t * 34);
    p.dot(KX, y, f > 0.62 ? WHITE : f > -0.2 ? C[6] : C[5], 1);
  }
  p.dot(KX, KY, WHITE, 0.6 * k);
  p.glow(KX, KY, 7, C[5], 0.4 * k);
}

/**
 * One blade-light: a straight, tapered spear from a rift centre through the mark and past it.
 * 4-6 px wide at the rift, 1-2 px at the point, white core with hot edges, brightest at the point.
 * While it is drawn back the base goes dark first and the rest shortens, then cools.
 */
function drawBlade(p, st, sg) {
  const { C, t, frac, ret } = st;
  if (frac <= 0.03) return;
  const bx = sg * RX, by = RY;
  const dx = -sg * UX, dy = UY;                  // from the rift centre toward the mark
  const px = -dy, py = dx;                       // perpendicular
  const L = BLADE_LEN * frac;
  const tx = bx + dx * L, ty = by + dy * L;
  const n = Math.max(6, Math.round(L));
  const lum = 1 - 0.55 * ret;                    // cools as it is drawn back
  const cCore = lum > 0.72 ? WHITE : C[6];
  const cMid = lum > 0.72 ? C[6] : C[4];
  const cEdge = lum > 0.72 ? C[4] : C[2];
  let prev = [bx, by];
  for (let i = 0; i <= n; i++) {
    const u = (i / n) * frac;                    // 0 at the rift, frac at the point
    const local = u / frac;                      // 0 base .. 1 point
    const x = bx + dx * BLADE_LEN * u, y = by + dy * BLADE_LEN * u;
    // the base of the blade is swallowed first: it turns to dark glass while the point stays lit
    const swallowed = ret > 0.03 && local < ret * 0.85;
    const hw = 2.7 * (1 - local) + 0.75 * local; // 5.4 px wide at the rift -> 1.5 px at the point
    const steps = Math.max(1, Math.round(hw * 1.6));
    for (let j = -steps; j <= steps; j++) {
      const v = Math.abs(j) / steps;
      const c = swallowed ? C[1] : v > 0.66 ? cEdge : v > 0.3 ? cMid : cCore;
      p.px(x + px * hw * (j / steps), y + py * hw * (j / steps), c);
    }
    p.line(prev[0], prev[1], x, y, swallowed ? C[1] : cCore, 1);
    prev = [x, y];
  }
  // a hot edge runs along the upper side of the blade
  p.line(bx + px * 2.1, by + py * 2.1, tx + px * 0.7, ty + py * 0.7,
    (u) => (u > 0.55 ? C[6] : C[5]), Math.max(0.02, 1 - ret * 0.8));
  // the point: the brightest spot of the blade
  const tipK = Math.max(0, 1 - ret * 0.85);
  p.circle(tx, ty, 0.9, WHITE, tipK);
  p.glow(tx, ty, 8, C[6], 0.55 * tipK);
  p.glow(tx, ty, 3, WHITE, 0.85 * tipK);
  // light along the blade and a flare where it leaves the rift; the base dies first
  p.glowLine(bx, by, tx, ty, 6, C[5], 0.16 * (1 - ret * 0.7));
  if (ret < 0.55) {
    p.circle(bx, by, 2 * (1 - ret * 1.8), C[6], 1 - ret * 1.8);
    p.glow(bx, by, 9, C[6], 0.45 * (1 - ret * 1.8));
  }
}

/** A flat ring lying on the floor: a solid 1 px hot line over a 1 px dark edge, cooling as it fades. */
function groundRing(p, cx, cy, rx, hotC, darkC, sy = 0.3) {
  if (rx < 3) return;
  const n = Math.max(30, Math.ceil(rx * 2.6));
  const hot = [], dark = [];
  for (let i = 0; i <= n; i++) {
    const g = (i / n) * TAU, cs = Math.cos(g), sn = Math.sin(g);
    hot.push([cx + cs * (rx - 0.9), cy + sn * (rx - 0.9) * sy]);
    dark.push([cx + cs * rx, cy + sn * rx * sy]);
  }
  p.polyline(dark, darkC, 1);
  p.polyline(hot, hotC, 1);
}

/** The crossing: one white X laid along the two blades, radial short rays, two shock rings and sparks. */
function drawHit(p, st) {
  const { C, t, S } = st;
  const h = t - HIT;
  if (h < 0) return;
  const glowA = 1 - smooth(0.01, 0.3, h);
  const flash = 1 - smooth(0, 0.1, h);
  const A = Math.atan2(UY, UX);                            // the blade line, about 9.9 deg
  const sx = ease.outCubic(seg(h, 0, 1 / 30));
  const strokeA = 1 - smooth(0.03, 0.18, h);
  // the single X: two long strokes laid exactly along the two blades
  if (strokeA > 0.02) {
    const L = (26 + 8 * sx) * (1 - 0.15 * smooth(0.06, 0.18, h));
    for (const av of [A, Math.PI - A]) {
      const ex = Math.cos(av) * L, ey = Math.sin(av) * L;
      p.beam(KX - ex, KY - ey, KX + ex, KY + ey, 3.2, C[6], strokeA);
      p.beam(KX - ex, KY - ey, KX + ex, KY + ey, 1.6, WHITE, strokeA);
    }
    // 9 short rays radiate from the crossing so the shallow X still bursts
    for (let k = 0; k < 9; k++) {
      const av = (k / 9) * TAU + A + 0.2;
      const L2 = (6 + 8 * sx) * (0.55 + 0.8 * rand(S, k, 33));
      p.line(KX + Math.cos(av) * 3, KY + Math.sin(av) * 3, KX + Math.cos(av) * L2, KY + Math.sin(av) * L2, WHITE, strokeA);
    }
  }
  // the core: white, wide, then a shrinking bead
  const r = 1.1 + 2.8 * flash;
  p.circle(KX, KY, r + 2.4, C[5], 0.9 * glowA);
  p.circle(KX, KY, r + 1.1, C[6], 0.95 * glowA);
  p.circle(KX, KY, r * 0.6, WHITE, 0.92 * glowA);
  p.glow(KX, KY, 44, C[5], 0.95 * flash + 0.2 * glowA);
  p.glow(KX, KY, 15, WHITE, 0.95 * flash);
  // a thin ring in the air
  const qa = seg(h, 0, 0.13);
  if (qa > 0 && qa < 1) {
    const rr = 2 + ease.outCubic(qa) * 20;
    p.ring(KX, KY, rr, 1, qa < 0.35 ? WHITE : C[6], qa < 0.55 ? 1 : (1 - qa) / 0.45);
    p.glowRing(KX, KY, rr, 4, C[5], 0.18 * (1 - qa));
  }
  // the ground ring: a solid 1-2 px ellipse that spreads, then cools from white to ember
  const qg = seg(h, 0.01, 0.36);
  if (qg > 0 && qg < 1) {
    const rr = 7 + ease.outCubic(qg) * 30;
    const cool = smooth(0.06, 0.34, h);
    if (cool < 0.9) {
      const hotC = cool < 0.15 ? WHITE : cool < 0.35 ? C[6] : cool < 0.6 ? C[4] : C[2];
      groundRing(p, 0, 0, rr, hotC, C[1]);
    }
  }
  // sparks thrown from the crossing point, falling away
  for (let i = 0; i < 15; i++) {
    const life = 0.16 + rand(S, i, 41) * 0.3;
    if (h > life) continue;
    const q = h / life;
    const ang = (rand(S, i, 42) - 0.5) * Math.PI * 1.7;
    const sp = 60 + rand(S, i, 43) * 150;
    const vx = Math.cos(ang) * sp, vy = Math.sin(ang) * sp;
    const x = KX + vx * h, y = KY + vy * h + 120 * h * h;
    const h2 = Math.max(0, h - 0.035);
    p.line(KX + vx * h2, KY + vy * h2 + 120 * h2 * h2, x, y, q < 0.25 ? WHITE : q < 0.55 ? C[6] : C[4], 1 - q * 0.8);
    if (i % 3 === 0) p.glow(x, y, 3, C[5], 0.18 * (1 - q));
  }
  // a thin afterglow cut at the crossing point
  if (h > 0.02 && h < 0.18) {
    const k = 1 - smooth(0.03, 0.18, h);
    for (let y = KY - 8; y <= KY + 8; y++) p.dot(KX, y, k > 0.55 ? C[6] : C[3], 1);
  }
}

/** What is left after the cracks seal: embers off the burnt floor, a last glint where each sealed. */
function drawTail(p, st) {
  const { C, t, S, tail } = st;
  if (tail <= 0.02) return;
  for (let i = 0; i < 4; i++) {
    const t0 = END0 + rand(S, 73, i, 1) * 0.28;
    const life = 0.2 + rand(S, 73, i, 2) * 0.22;
    const age = t - t0;
    if (age < 0 || age > life) continue;
    const q = age / life;
    const x = (rand(S, 73, i, 3) - 0.5) * 18 + Math.sin(q * 5 + i) * 2.5;
    const y = -1 - rand(S, 73, i, 4) * 3 - q * (16 + rand(S, 73, i, 5) * 22);
    p.dot(x, y, q < 0.3 ? C[5] : q < 0.7 ? C[3] : C[2], Math.sin(Math.PI * q) * tail * 0.85);
    if (i === 0) p.glow(x, y, 3, C[4], 0.06 * Math.sin(Math.PI * q) * tail);
  }
  for (const sg of [-1, 1]) {
    for (let i = 0; i < 2; i++) {
      const t0 = END0 + rand(S, sg + 71, i, 1) * 0.16;
      const life = 0.18 + rand(S, sg + 71, i, 2) * 0.18;
      const age = t - t0;
      if (age < 0 || age > life) continue;
      const q = age / life;
      const x = sg * RX + (rand(S, sg + 71, i, 3) - 0.5) * 10 + Math.sin(q * 4 + i) * 3;
      const y = RY + (rand(S, sg + 71, i, 4) - 0.5) * 20 - q * 26;
      p.dot(x, y, q < 0.35 ? C[6] : q < 0.7 ? C[5] : C[3], Math.sin(Math.PI * q) * tail * 0.7);
    }
    for (let i = 0; i < 2; i++) {
      const t0 = END0 + 0.02 + rand(S, sg + 72, i, 1) * 0.18;
      const life = 0.24 + rand(S, sg + 72, i, 2) * 0.22;
      const age = t - t0;
      if (age < 0 || age > life) continue;
      const q = age / life;
      const x = sg * (RX + (rand(S, sg + 72, i, 3) - 0.5) * 8) - sg * q * 5;
      const y = RY + (rand(S, sg + 72, i, 4) - 0.5) * 22 + q * q * 42;
      p.dot(x, y, q < 0.45 ? C[5] : C[3], (1 - q) * 0.7 * tail);
    }
  }
  const q = seg(t, CL1 - 0.04, CL1 + 0.04);
  if (q > 0 && q < 1) {
    const k = Math.sin(Math.PI * q) * tail;
    for (const sg of [-1, 1]) {
      p.dot(sg * RX, RY, WHITE, k);
      p.glow(sg * RX, RY, 4, C[6], 0.22 * k);
    }
  }
}

export function draw(p, t, o) {
  if (t >= D) return;
  const st = setup(t, o);
  drawFloor(p, st);
  for (const sg of [-1, 1]) {
    drawCrack(p, st, sg);
    drawBranches(p, st, sg);
    drawTips(p, st, sg);
    drawInfall(p, st, sg);
    drawTearSparks(p, st, sg);
  }
  drawOmen(p, st);
  for (const sg of [-1, 1]) drawBlade(p, st, sg);
  drawHit(p, st);
  drawTail(p, st);
}