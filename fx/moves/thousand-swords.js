// prototype v3: 万剑归宗 — a wall of swords gathers in the sky, dives one by one, plants in a ring,
// streams its qi into the centre, then the giant sword slams down and the steel burns into rising light.
// Pure function of t (stateless rand): deterministic and seekable.
import { clamp, ease, fit, rand, smooth, TAU, WHITE } from "../../core/index.js";

export const meta = {
  name: "Ten thousand swords",
  desc: "A wall of blades gathers overhead, dives one by one into a ring of planted steel, streams its qi to the centre, then the giant sword slams down.",
  tags: ["swords", "formation", "ultimate", "rain", "impact", "sky", "one-shot"],
  size: [320, 216],
  origin: [160, 150],
  duration: 1.8,
  loop: false,
  fps: 30,
  bg: "ground",
  options: {
    palette: ["#070b1c", "#101a38", "#1b2f5c", "#2c4d8c", "#4a7cc4", "#86b8ea", "#d8eeff", "#ffffff"],
    accent: ["#2a1505", "#5c3008", "#9a5a0e", "#d48e18", "#f5b92c", "#ffde5e", "#fff4bc", "#ffffff"],
    count: 16,
    seed: 5,
  },
};

const FORM = 0.30;        // formation finished materialising
const DIVE0 = 0.34, STAGGER = 0.030;
const BIG0 = 1.02, SLAM = 1.14;
const FADE0 = 1.20, FADE1 = 1.62;

// ---------- per-sword stats (stateless: pure function of index + seed)
function spec(i, o) {
  const S = o.seed ?? 1, n = Math.max(8, o.count ?? 16);
  const row = i % 3, col = Math.floor(i / 3), per = Math.ceil(n / 3);
  const span = 128 - row * 24;                                  // far rows span wider
  const fx = (col / Math.max(1, per - 1) - 0.5) * 2 * span + (rand(S, i, 1) - 0.5) * 7;
  const fy = -70 - row * 28 + (rand(S, i, 2) - 0.5) * 5;         // near row -70, far row -126
  const len = 19 - row * 2.6 + rand(S, i, 3) * 3;                // near blades read bigger
  const lx = (i / (n - 1) - 0.5) * 2 * 64 + (rand(S, i, 4) - 0.5) * 12;
  return {
    fx, fy, len, lx,
    delay: DIVE0 + i * STAGGER + rand(S, i, 5) * 0.012,
    dur: 0.20 + rand(S, i, 6) * 0.06,
    bow: (rand(S, i, 7) - 0.5) * 28,
    appear: 0.06 + (i / n) * 0.16 + rand(S, i, 8) * 0.03,
    lean: clamp(lx / 90, -1, 1) * 0.5,
    wob: rand(S, i, 9) * TAU,
    row,
  };
}

/** A sword at (x, y) pointing along ang: dark outline, lit rim, white-hot core, guard and hilt. R is its ramp. */
function sword(p, x, y, ang, len, R, a = 1, hot = 0) {
  if (a <= 0.03) return;
  const dx = Math.cos(ang), dy = Math.sin(ang), h = len * 0.5;
  const tx = x - dx * h, ty = y - dy * h, bx = x + dx * h, by = y + dy * h;
  p.beam(tx, ty, bx, by, 3.4, R[0], a * 0.95);
  p.beam(tx, ty, bx, by, 2.0, R[2], a);
  p.beam(tx, ty, bx, by, 1.0, (u) => (u < 0.22 + hot * 0.3 ? WHITE : u < 0.62 ? R[7] : R[6]), a);
  p.dot(tx, ty, WHITE, a);
  const gx = bx - dx * len * 0.12, gy = by - dy * len * 0.12, gw = Math.max(2.4, len * 0.18);
  p.line(gx + dy * gw, gy - dx * gw, gx - dy * gw, gy + dx * gw, R[0], a);
  p.line(gx + dy * gw * 0.8, gy - dx * gw * 0.8, gx - dy * gw * 0.8, gy + dx * gw * 0.8, R[4], a);
  p.line(gx, gy, gx + dx * len * 0.16, gy + dy * len * 0.16, R[1], a);
  p.dot(gx + dx * len * 0.2, gy + dy * len * 0.2, R[5], a);
  p.glowLine(tx, ty, bx, by, 5, R[4], 0.22 * a);
}

/** Flat oval ring on the ground (the ground plane is squashed). */
function groundRing(p, cx, cy, r, w, c, a, sy = 0.42) {
  if (r <= w || a <= 0.02) return;
  const r0 = Math.max(0, r - w);
  p.shade(cx - r - 1, cy - r * sy - 1, cx + r + 1, cy + r * sy + 1, (x, y, o) => {
    const d = Math.hypot(x - cx, (y - cy) / sy);
    if (d > r || d < r0) return;
    o.c = c; o.a = a;
  });
}

function impact(p, x, k, C) {
  groundRing(p, x, 0, 4 + ease.outCubic(k) * 22, 2.4 * (1 - k) + 0.8, C[5], 1 - k);
  for (let j = 0; j < 4; j++) {
    const a = -Math.PI / 2 + (j / 3 - 0.5) * 2.2, sp = 24 + j * 8;
    p.line(x, -1, x + Math.cos(a) * sp * k, -1 + Math.sin(a) * sp * k + 26 * k * k, j === 0 ? WHITE : C[5], (1 - k) * 0.9);
  }
  p.glow(x, -2, 10 + 16 * k, C[4], 0.55 * (1 - k));
  p.disc(x, -1, 5 + 13 * k, (d) => (d > 0.6 ? C[2] : C[3]), (d) => 0.20 * (1 - k) * (1 - d));
}

export function create(o) {
  const C = fit(o.palette, 8), A = fit(o.accent ?? meta.options.accent, 8);
  const S = o.seed ?? 1, n = Math.max(8, o.count ?? 16);
  const specs = Array.from({ length: n }, (_, i) => spec(i, o));
  const D = o.duration ?? meta.duration;
  const giantLen = 44;
  const giantRestY = -giantLen * 0.62;      // planted giant sword: tip a little into the ground

  return {
    draw(p, t) {
      if (t >= D) return;

      // ---- summoning: the sigil on the ground, light shafts slanting down from the sky
      const rune = smooth(0, 0.22, t);
      if (t < 0.7) {
        const r = 40 + rune * 12, k = rune * (1 - smooth(0.48, 0.7, t));
        groundRing(p, 0, 0, r, 2.2, C[3], 0.7 * k);
        groundRing(p, 0, 0, r * 0.7, 1.4, C[2], 0.5 * k);
        for (let i = 0; i < 22; i++) {
          const a = (i / 22) * TAU + rand(S, i, 40) * 0.2, x = Math.cos(a) * r, y = Math.sin(a) * r * 0.42;
          p.dot(x, y, i % 4 ? C[5] : C[7], 0.7 * k * (0.45 + 0.55 * Math.sin(t * 10 + rand(S, i, 41) * 6)));
        }
      }
      p.glow(0, -30, 60, C[3], 0.32 * smooth(0.04, 0.4, t) * (1 - smooth(0.66, 1.02, t)));

      // ---- the formation: three rows, drawn down one by one from a shaft of light
      for (let i = 0; i < specs.length; i++) {
        const s = specs[i], u = clamp((t - s.delay) / s.dur);
        if (u <= 0) {
          const k = smooth(s.appear, s.appear + 0.12, t);
          if (k > 0.03) {
            const bob = Math.sin(t * 2.6 + s.wob) * 1.4;
            p.beam(s.fx, -148, s.fx, s.fy + bob - 8, 1.6, C[1], k * 0.30);
            p.glow(s.fx, s.fy + bob - 6, 13, C[4], 0.45 * k * Math.max(0, 1 - (t - s.appear) / 0.28));
            sword(p, s.fx, s.fy + bob, Math.PI / 2 + Math.sin(t * 1.7 + s.wob) * 0.04, s.len, C, k * (1 - s.row * 0.1));
          }
          continue;
        }
        if (u < 1) {
          // diving: accelerating down a bowed path, a sword at the head of a light trail
          const e = u * u, u2 = Math.max(0, u - 0.15), e2 = u2 * u2;
          const x0 = s.fx, y0 = s.fy, x1 = s.lx, y1 = -2;
          const cx = (x0 + x1) / 2 + s.bow, cy = (y0 + y1) / 2 + s.bow * 0.15;
          const bx = (1 - e2) * (1 - e2) * x0 + 2 * (1 - e2) * e2 * cx + e2 * e2 * x1;
          const by = (1 - e2) * (1 - e2) * y0 + 2 * (1 - e2) * e2 * cy + e2 * e2 * y1;
          const x = (1 - e) * (1 - e) * x0 + 2 * (1 - e) * e * cx + e * e * x1;
          const y = (1 - e) * (1 - e) * y0 + 2 * (1 - e) * e * cy + e * e * y1;
          const ang = Math.atan2(y - by, x - bx) || Math.PI / 2;
          for (let g = 1; g <= 3; g++) {
            const q = clamp(u - g * 0.05), qe = q * q;
            p.glow((1 - qe) * (1 - qe) * x0 + 2 * (1 - qe) * qe * cx + qe * qe * x1,
                   (1 - qe) * (1 - qe) * y0 + 2 * (1 - qe) * qe * cy + qe * qe * y1,
                   10 + g * 3, C[4], 0.16 * (1 - g / 4));
          }
          p.line(bx, by, x, y, C[3], 0.55);
          sword(p, x, y, ang, s.len, C, 1, 1);
          continue;
        }
        // ---- planted: leans out, takes its impact, and resonates as the flow builds
        const landT = s.delay + s.dur, tl = t - landT;
        const fade = smooth(FADE0, FADE1, t), a = 1 - fade;
        if (a > 0.03) {
          const quiver = Math.sin(t * 34 + s.wob) * 0.02 * smooth(SLAM - 0.16, SLAM, t) * (1 - smooth(SLAM + 0.1, SLAM + 0.3, t));
          const ang = -Math.PI / 2 + s.lean + quiver;
          sword(p, s.lx, -s.len * 0.42, ang, s.len, C, a);
        }
        if (tl < 0.24) impact(p, s.lx, tl / 0.24, C);
      }

      // ---- 归宗: the qi of every planted blade streams into a growing orb at the centre
      const charge = smooth(0.82, 1.13, t) * (1 - smooth(SLAM, SLAM + 0.02, t));
      if (charge > 0.02) {
        const or = 3.5 + charge * 7;
        p.circle(0, -12, or * 1.45, (d) => (d < 0.5 ? A[5] : 0), 0.55 * charge);
        p.circle(0, -12, or, (d) => (d < 0.32 ? WHITE : A[5]), 0.95 * charge);
        p.glow(0, -12, 16 + 26 * charge, A[4], 0.85 * charge);
        p.glow(0, -12, 9 + 13 * charge, WHITE, 0.6 * charge);
      }
      const flow = smooth(0.92, 1.12, t) * (1 - smooth(SLAM, SLAM + 0.015, t));
      if (flow > 0.02) {
        for (let i = 0; i < specs.length; i++) {
          const s = specs[i], sx = s.lx, sy = -s.len * 0.55, segs = 4;
          // a curved thread from the blade into the orb, brightest at the orb end
          let px = sx, py = sy;
          for (let j = 1; j <= segs; j++) {
            const q = j / segs, x = sx * (1 - q), y = sy * (1 - q) - 10 * Math.sin(q * Math.PI * 0.9);
            p.beam(px, py, x, y, 1.4, j === segs ? WHITE : A[5], flow * (0.35 + q * 0.65));
            px = x; py = y;
          }
          // the qi packet racing along it
          const q = (t * 2.2 + rand(S, i, 130)) % 1;
          p.dot(sx * (1 - q), sy * (1 - q) - 10 * Math.sin(q * Math.PI * 0.9), WHITE, flow);
          p.glowLine(sx, sy, sx * 0.2, -12, 5, A[4], 0.35 * flow);
        }
      }

      // ---- the giant sword: a pillar of light, then the slam
      if (t >= BIG0 - 0.06) {
        if (t < SLAM) {
          const u = clamp((t - BIG0) / (SLAM - BIG0)), y = -104 + 74 * u * u;
          p.glow(0, y, 44, A[4], 0.45 + 0.35 * u);
          p.glowLine(0, y - 2, 0, y - 26, 9, A[5], 0.3 + 0.45 * u);
          p.beam(0, y - 2, 0, y - 26, 7, A[2], 0.4 + 0.3 * u);
          sword(p, 0, y, Math.PI / 2, giantLen, A, 1, 1);
        } else {
          const k = clamp((t - SLAM) / 0.34);
          // the giant blade lands and stands for a beat, then burns away with the rest
          const gFade = smooth(SLAM + 0.18, SLAM + 0.46, t);
          if (gFade < 0.98) {
            sword(p, 0, giantRestY, -Math.PI / 2 + Math.sin(t * 40) * 0.01 * (1 - gFade), giantLen, A, 1 - gFade, 0.6);
            p.glowLine(0, giantRestY + 16, 0, giantRestY - 18, 8, A[4], 0.5 * (1 - gFade));
          }
          // flash, rays, light column
          if (k < 0.4) {
            const f = 1 - k / 0.4;
            for (let j = 0; j < 12; j++) {
              const a = (j / 12) * TAU + 0.26, L = 26 + rand(S, j, 50) * 52;
              p.beam(0, -8, Math.cos(a) * L, -8 + Math.sin(a) * L * 0.6, j % 3 ? 1.8 : 2.8, j % 2 ? WHITE : A[6], f);
            }
            p.glow(0, -10, 60, A[5], 1.1 * f);
            p.glow(0, -10, 26, WHITE, 0.95 * f);
            p.glowLine(0, -16, 0, -126, 14, A[4], 0.75 * f);
          }
          // shockwave: solid ground rings (blue outside, gold inside), the light smoothed along their edge
          const fadeRing = 1 - smooth(0.62, 1, k);
          groundRing(p, 0, 0, 10 + ease.outCubic(k) * 122, 5 * (1 - k) + 1, C[5], fadeRing);
          groundRing(p, 0, 0, 5 + ease.outCubic(k) * 88, 3.4 * (1 - k) + 0.8, A[5], 0.95 * fadeRing);
          if (k < 0.5) groundRing(p, 0, 0, 8 + ease.outCubic(k) * 60, 2.2, WHITE, 0.9 * (1 - k * 2));
          for (let i = 0; i < 26; i++) {
            const a = (i / 26) * TAU + rand(S, i, 51) * 0.24, rr = 12 + ease.outCubic(k) * (48 + rand(S, i, 52) * 66);
            p.glow(Math.cos(a) * rr, Math.sin(a) * rr * 0.42 - 2, 13, i % 3 ? C[4] : A[4], 0.22 * fadeRing);
          }
          if (k < 0.75) for (let j = 0; j < 8; j++) {
            const a = (j / 8) * TAU + rand(S, j, 60) * 0.5, L = 18 + rand(S, j, 61) * 46;
            let px = 0, py = 0;
            for (let q = 1; q <= 4; q++) {
              const nx = Math.cos(a) * L * (q / 4) + (rand(S, j, 62 + q) - 0.5) * 6;
              const ny = Math.sin(a) * L * (q / 4) * 0.42 + (rand(S, j, 70 + q) - 0.5) * 2.5;
              p.line(px, py, nx, ny, C[2], (1 - k) * 0.85);
              px = nx; py = ny;
            }
          }
          if (k < 0.85) {
            p.disc(0, -2, 18 + 28 * k, (d) => (d > 0.5 ? C[2] : C[3]), (d) => 0.26 * (1 - k) * (1 - d));
            for (let j = 0; j < 16; j++) {
              const a = -Math.PI / 2 + (rand(S, j, 80) - 0.5) * 2.7, sp = 26 + rand(S, j, 81) * 60;
              p.dot(Math.cos(a) * sp * k, -2 + Math.sin(a) * sp * k + 40 * k * k, j % 3 ? C[3] : C[5], 0.85 * (1 - k));
            }
          }
        }
      }

      // ---- dissolve: each blade goes out from the tip and sends light motes up
      if (t > FADE0) {
        for (let i = 0; i < specs.length; i++) {
          const s = specs[i];
          for (let j = 0; j < 4; j++) {
            const ph = rand(S, i, 100 + j), u = clamp((t - FADE0 - ph * 0.10) / 0.46);
            if (u <= 0 || u >= 1) continue;
            const x = s.lx + (rand(S, i, 110 + j) - 0.5) * 3 + Math.sin(u * 7 + ph * 6) * 1.4;
            const y = -3 - u * (s.len * 0.55 + 16);
            p.dot(x, y, j === 1 ? A[5] : C[5], Math.sin(Math.PI * u) * 0.9);
            if (j === 0) p.glow(x, y, 6, A[4], 0.18 * Math.sin(Math.PI * u));
          }
        }
        // one last warm pulse on the ground as the steel goes
        const pulse = smooth(FADE0, FADE0 + 0.14, t) * (1 - smooth(FADE0 + 0.14, FADE0 + 0.4, t));
        if (pulse > 0.02) {
          groundRing(p, 0, 0, 18 + 44 * smooth(FADE0, FADE0 + 0.38, t), 2, A[5], pulse);
          p.glow(0, -6, 34, A[4], 0.5 * pulse);
        }
      }
    },
  };
}