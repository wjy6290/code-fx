// Original effect: a thrown ring blade arcs over its mark, banks in a tight loop at the far end and cuts back
// through the target from behind before snapping into the thrower's hand. The flight is a pure function of t
// (seekable and deterministic); the single hit and the catch add short spark and light bursts.
import { Particles, Lights, P, Rng, fit, clamp, seg, smooth, ease, rand, sparkle, TAU, WHITE } from "../../core/index.js";

export const meta = {
  name: "Chakram return",
  desc: "A thrown ring blade arcs over its mark, banks at the far end and comes back through the target from behind, then snaps back into the thrower's hand with a catch flash.",
  tags: ["move", "chakram", "ring-blade", "boomerang", "return", "thrown", "tracer", "one-shot"],
  size: [272, 164],
  origin: [44, 122],
  duration: 1.6,
  loop: false,
  fps: 30,
  bg: "sky",
  options: {
    palette: ["#070b14", "#101c33", "#1d3357", "#315780", "#4f83b3", "#86b8dd", "#cfe9fa", "#ffffff"],
    seed: 5,
  },
};

const END = 1.45; // everything has cleared by here (one-shots end empty)
// charge, out over the mark, far bank, return through the mark, catch, embers
const OUT0 = 0.16, OUT1 = 0.5, SPIN1 = 0.66, RET1 = 1.04, CATCH = 1.04;

// anchors, local px with the origin at the thrower's feet
const HAND = [2, -30];
const TGT = [124, -16];
const PIV = [186, -66];
const OUT = [[2, -30], [56, -100], [150, -104], [195, -82]];
const SPIN_A0 = -Math.PI / 3, SPIN_SWEEP = (Math.PI * 5) / 3, SPIN_R0 = 18, SPIN_R1 = 11;
const SPIN_END = [PIV[0] + Math.cos(SPIN_A0 + SPIN_SWEEP) * SPIN_R1, PIV[1] + Math.sin(SPIN_A0 + SPIN_SWEEP) * SPIN_R1];
const RET = [SPIN_END, [150, -3], [94, -4], [4, -28]];
const LAUNCH = Math.atan2(OUT[1][1] - OUT[0][1], OUT[1][0] - OUT[0][0]);
const HIT_DIR = Math.PI - 0.28; // the return's heading where it crosses the mark: left and a little down
// the blade's three sickle fins: unequal on purpose (one is longer), so the spin reads
const FIN_A = [0.1, 2.25, 4.3];
const FIN_L = [8.5, 5, 6];

const bez = (P, u) => {
  const v = 1 - u;
  const a = v * v * v, b = 3 * v * v * u, c = 3 * v * u * u, d = u * u * u;
  return [a * P[0][0] + b * P[1][0] + c * P[2][0] + d * P[3][0], a * P[0][1] + b * P[1][1] + c * P[2][1] + d * P[3][1]];
};
// the blade leaves the hand with a whip and keeps accelerating into the bank
const outU = (p) => p * (0.5 + 0.5 * p);
// the return leaves the bank fast and settles into the hand
const retU = (p) => p - 0.03 * Math.sin(Math.PI * p);

/** The chakram's centre at time t: hand, outbound arc, far bank, return arc, then settling into the fist. */
function posAt(t) {
  if (t <= OUT0) return HAND;
  if (t < OUT1) return bez(OUT, outU(seg(t, OUT0, OUT1)));
  if (t < SPIN1) {
    const p = ease.outQuad(seg(t, OUT1, SPIN1));
    const a = SPIN_A0 + SPIN_SWEEP * p, r = SPIN_R0 + (SPIN_R1 - SPIN_R0) * p;
    return [PIV[0] + Math.cos(a) * r, PIV[1] + Math.sin(a) * r];
  }
  if (t < RET1) return bez(RET, retU(seg(t, SPIN1, RET1)));
  const q = smooth(RET1, CATCH + 0.05, t);
  return [RET[3][0] + (HAND[0] - RET[3][0]) * q, RET[3][1] + (HAND[1] - RET[3][1]) * q];
}

/** The path flown so far, sampled once: the faint trace that keeps the closed loop on screen. */
const TRACE = (() => {
  const out = [];
  for (let tt = OUT0; tt <= RET1 + 1e-6; tt += 0.012) out.push([tt, ...posAt(tt)]);
  return out;
})();

/** When the return actually crosses the mark (found once, deterministically). */
const HIT_T = (() => {
  let best = 1e9, bt = 0;
  for (let tt = SPIN1; tt < RET1; tt += 0.002) {
    const [x, y] = posAt(tt);
    const d = Math.hypot(x - TGT[0], y - TGT[1]);
    if (d < best) (best = d), (bt = tt);
  }
  return bt;
})();

/** The blade's own spin, in turns: winds up, holds a steady spin, then stops as it is caught. */
function bladeAngle(t) {
  const R = 1.5; // turns per second while flying
  if (t <= 0) return 0;
  if (t < 0.12) return (0.5 * R * t * t) / 0.12;
  let a = 0.5 * R * 0.12;
  if (t < 1.0) return a + R * (t - 0.12);
  a += R * 0.88;
  const q = clamp((t - 1.0) / 0.1);
  return a + R * 0.1 * (q - q * q * 0.5);
}

const ringAlpha = (t) => smooth(0.01, 0.07, t) * (1 - smooth(1.1, 1.22, t)) * (1 - 0.62 * smooth(CATCH, CATCH + 0.07, t));
function ringRadius(t) {
  let r = 12.5;
  if (t < 0.06) r *= 0.5 + 0.5 * smooth(0, 0.06, t);
  if (t > CATCH) r *= 1 - 0.8 * smooth(CATCH, CATCH + 0.07, t); // swallowed into the fist
  return r;
}

/**
 * The ring blade: a thin hoop whose outer edge has three shallow lobes, three unequal sickle fins (a bright
 * cutting edge over a mid body and a dark inner side), and one white glint riding the rim. Open centre.
 */
function drawRing(p, x, y, ang, r, C, a, hot) {
  if (a <= 0.03) return;
  p.shade(x - r - 2.5, y - r - 2.5, x + r + 2.5, y + r + 2.5, (px, py, o) => {
    const dx = px - x, dy = py - y, d = Math.hypot(dx, dy);
    if (d > r + 1.8) return;
    const th = Math.atan2(dy, dx);
    const rr = r + Math.cos(th * 3 - ang * 3 + 0.6) * 1.0;
    if (d > rr || d < rr - 1.4) return;
    const v = (d - (rr - 1.4)) / 1.4;
    o.c = v > 0.5 ? (hot ? WHITE : C[6]) : C[2];
    o.a = a;
  });
  for (let k = 0; k < 3; k++) {
    const a0 = ang + FIN_A[k], L = FIN_L[k] * 0.62;
    p.arc(x, y, r + 0.8 + L, L, a0, a0 + 0.5,
      (u, v) => (v > 0.82 ? (hot ? WHITE : C[7]) : v > 0.45 ? C[5] : v > 0.2 ? C[3] : C[1]), a);
  }
  p.arc(x, y, r, 1.1, ang + 0.55, ang + 1.25, (u, v) => (v > 0.35 ? WHITE : C[6]), a);
  p.glowRing(x, y, r + 1, 4.5, C[4], (hot ? 0.7 : 0.45) * a);
  p.glow(x, y, 3, C[6], 0.14 * a);
}

/** A cheap echo of the ring, for motion blur. */
function drawGhost(p, x, y, ang, r, C, a) {
  if (a <= 0.02) return;
  p.ring(x, y, r, 1, C[4], a);
  for (let k = 0; k < 2; k++) {
    const a0 = ang + FIN_A[k];
    p.arc(x, y, r + 2.6, 2.2, a0, a0 + 0.5, C[3], a * 0.9);
  }
}

/**
 * The light ribbon behind the blade: short and tapered. The bank gets only the last ~0.05 s (a 40-80 degree
 * arc, never a full ghost circle); fast flight gets ~0.1 s, solid and thick at the head, thinning and cooling
 * towards the tail, and hottest in the frames just before the hit.
 */
function drawTrail(p, t, C, k) {
  const bank = t > OUT1 - 0.02 && t < SPIN1 + 0.05;
  const span = bank ? 0.06 : 0.1;
  const dt = span / 7;
  const boost = t > HIT_T - 0.11 && t < HIT_T + 0.02 ? 1.25 : 1;
  // trim the head back to the hoop's far rim: the hoop is open and a trail through it reads as a spear
  const head = posAt(t), ref = posAt(t - 0.03);
  const rl = Math.hypot(head[0] - ref[0], head[1] - ref[1]) || 1;
  const ux = (head[0] - ref[0]) / rl, uy = (head[1] - ref[1]) / rl, cut = 15;
  const pts = [];
  for (let i = 7; i >= 1; i--) {
    const P = posAt(t - i * dt);
    if ((head[0] - P[0]) * ux + (head[1] - P[1]) * uy > cut) pts.push(P);
  }
  pts.push([head[0] - ux * cut, head[1] - uy * cut]);
  for (let i = 1; i < pts.length; i++) {
    const u = i / (pts.length - 1); // 0 tail, 1 head
    const A = pts[i - 1], B = pts[i];
    const c = u > 0.82 ? C[6] : u > 0.6 ? C[5] : u > 0.4 ? C[4] : C[3];
    if (u > 0.55) p.beam(A[0], A[1], B[0], B[1], u > 0.82 ? 2 : 1.4, c, 1);
    else p.line(A[0], A[1], B[0], B[1], c, (0.16 + 0.6 * u) * k * boost);
  }
  const [bx, by] = posAt(t - Math.min(0.06, span));
  p.glowLine(bx, by, head[0] - ux * cut, head[1] - uy * cut, 6, C[4], 0.3 * k * boost);
  p.glow(head[0], head[1], 10, C[5], 0.38 * k * boost);
}

/** Charge: four light streaks are reeled into the fist, a cold pool builds, a ready flash at 0.12. */
function drawCharge(p, t, C, S) {
  const q = clamp(t / OUT0);
  for (let i = 0; i < 4; i++) {
    const ang = -2.6 + i * 0.78 + rand(S, i, 1) * 0.45;
    const L = 26 + rand(S, i, 2) * 14;
    const ph = clamp((q - i * 0.05) / 0.62);
    if (ph <= 0) continue;
    const e = ease.inQuad(ph), d = L * (1 - e);
    const x = HAND[0] + Math.cos(ang) * d, y = HAND[1] + Math.sin(ang) * d;
    if (d > 1.5) {
      p.line(x, y, HAND[0], HAND[1], ph > 0.75 ? C[5] : C[4], 0.85);
      p.line(x + 1, y + 1, HAND[0] + 1, HAND[1] + 1, C[2], 0.5 * ph);
      p.glowLine(x, y, HAND[0], HAND[1], 3, C[4], 0.18);
    }
    p.dot(x, y, e > 0.82 ? WHITE : C[6], 0.95);
    p.glow(x, y, 6, C[4], 0.34);
  }
  p.glow(HAND[0], HAND[1], 15 + 7 * q, C[4], (0.3 + 0.35 * q) * 0.8);
  p.glow(HAND[0], HAND[1], 6, C[6], 0.5 * q);
  const ready = t - 0.115;
  if (ready > -0.02 && ready < 0.05) {
    const g = ready < 0 ? 1 + ready / 0.02 : 1 - ready / 0.05;
    sparkle(p, HAND[0], HAND[1], 1.5 + 2.5 * Math.max(0.2, g), C[6], C[3], 0.45 * Math.max(0, g));
  }
}

/** The hit on the mark: a white-hot X cut, the spark spray (spawned in update), a thin ring and a short pool. */
function drawHit(p, k, C) {
  if (k < 0) return;
  if (k < 0.1) {
    const f = 1 - k / 0.1, L = 8 + 4 * smooth(0, 0.03, k);
    p.beam(TGT[0] - L, TGT[1] - L, TGT[0] + L, TGT[1] + L, 1.4 * f + 0.6, f > 0.6 ? WHITE : C[6], f);
    p.beam(TGT[0] - L, TGT[1] + L, TGT[0] + L, TGT[1] - L, 1.4 * f + 0.6, f > 0.6 ? WHITE : C[6], f);
    p.glow(TGT[0], TGT[1], 14, C[5], 0.7 * f);
    p.glow(TGT[0], TGT[1], 6, WHITE, 0.75 * f);
  }
  if (k < 0.26) {
    const q = 1 - k / 0.26;
    for (let d = -8; d <= 8; d++)
      p.dot(TGT[0], TGT[1] + d, q > 0.55 ? WHITE : q > 0.25 ? C[6] : C[4], q * (1 - Math.abs(d) / 10));
    for (let d = -5; d <= 5; d++)
      p.dot(TGT[0] + d, TGT[1] + Math.round(d * 0.2), q > 0.4 ? C[5] : C[3], q * 0.7 * (1 - Math.abs(d) / 7));
  }
  if (k < 0.16) {
    const q = k / 0.16, rr = 4 + 11 * ease.outCubic(q);
    p.ring(TGT[0], TGT[1], rr, Math.max(0.8, 1.3 * (1 - q)), q < 0.35 ? WHITE : C[5], 1 - q);
  }
}

/** The catch: the blade stops spinning, is swallowed into the fist and gives one tight, small star. */
function drawCatch(p, k, C) {
  if (k < 0) return;
  if (k < 0.12) {
    const f = 1 - k / 0.12;
    p.glow(HAND[0], HAND[1], 10, C[5], 0.5 * f);
    p.glow(HAND[0], HAND[1], 5, WHITE, 0.55 * f);
  }
  if (k < 0.08) {
    const q = k / 0.08, rr = 2 + 4 * ease.outCubic(q);
    p.ring(HAND[0], HAND[1], rr, 1.1 * (1 - q) + 0.5, q < 0.4 ? WHITE : C[6], 1 - q);
  }
  if (k < 0.13) {
    const f = 1 - k / 0.13;
    sparkle(p, HAND[0], HAND[1], 2.5 + 2.5 * ease.outCubic(Math.min(1, k / 0.04)), C[6], C[4], 0.55 * f);
  }
}

export function create(o) {
  const C = fit(o.palette ?? meta.options.palette, 8);
  const S = o.seed ?? 5;
  const R = new Rng(S);
  const ps = new Particles({ rng: R, ground: () => 0, sparks: [C[7], C[6], C[5], C[3]] });
  const lights = new Lights();
  let t = 0, hit = false, hitT = 0, caught = false;
  const fired = [false, false, false, false];

  // at the mark: sparks spray along the cut, a few kick back, motes drift off the wound
  const spawnHit = () => {
    lights.add(TGT[0], TGT[1], 40, C[5], 0.9, 0.16);
    lights.add(TGT[0], TGT[1], 15, WHITE, 0.75, 0.07);
    for (let i = 0; i < 10; i++) {
      const back = i > 8 ? Math.PI : 0;
      const a = HIT_DIR + back + R.range(-0.55, 0.55), sp = R.range(100, 260);
      ps.spawn(P.SPARK, TGT[0] + R.range(-2, 2), TGT[1] + R.range(-2, 2), Math.cos(a) * sp, Math.sin(a) * sp, R.range(0.16, 0.4));
    }
    for (let i = 0; i < 2; i++) {
      const a = -Math.PI / 2 + R.range(-0.4, 0.4), sp = R.range(70, 150);
      ps.spawn(P.SPARK, TGT[0], TGT[1], Math.cos(a) * sp, Math.sin(a) * sp, R.range(0.2, 0.32));
    }
    for (let i = 0; i < 4; i++)
      ps.spawn(P.MOTE, TGT[0] + R.range(-2, 2), TGT[1] + R.range(-2, 2), R.range(-60, 60), R.range(-55, 15), R.range(0.2, 0.4), C[5], 0.7);
  };
  // in the fist: a short spray of sparks and a little heat; a few drop to the ground and cool
  const spawnCatch = () => {
    lights.add(HAND[0], HAND[1], 16, C[5], 0.6, 0.11);
    lights.add(HAND[0], HAND[1], 7, WHITE, 0.55, 0.05);
    for (let i = 0; i < 4; i++) {
      const a = Math.PI + R.range(-1.0, 0.9), sp = R.range(30, 90);
      ps.spawn(P.SPARK, HAND[0], HAND[1], Math.cos(a) * sp, Math.sin(a) * sp, R.range(0.12, 0.24));
    }
    ps.spawn(P.SPARK, HAND[0], HAND[1], R.range(-20, 20), -R.range(30, 60), R.range(0.14, 0.24));
    for (let i = 0; i < 3; i++)
      ps.spawn(P.SPARK, HAND[0] + R.range(-1, 1), HAND[1], R.range(-22, 22), R.range(10, 44), R.range(0.3, 0.4));
  };
  const spawnEmbers = (n, k) => {
    for (let i = 0; i < n; i++) {
      const a = -Math.PI / 2 + R.range(-1.1, 1.1), sp = R.range(8, 34) * k;
      ps.spawn(P.EMBER, HAND[0] + R.range(-2, 2), HAND[1] + R.range(-2, 2), Math.cos(a) * sp, Math.sin(a) * sp - R.range(6, 18), R.range(0.16, 0.28), C[4]);
    }
  };

  return {
    update(dt) {
      t += dt;
      // the one hit: the return passes through the mark (the outbound deliberately misses)
      if (!hit && t > SPIN1 && t < RET1) {
        const [x, y] = posAt(t);
        if (Math.hypot(x - TGT[0], y - TGT[1]) < 3.5) {
          hit = true;
          hitT = t;
          spawnHit();
        }
      }
      if (!caught && t >= CATCH) {
        caught = true;
        spawnCatch();
      }
      if (!fired[0] && t >= OUT0) {
        fired[0] = true;
        for (let i = 0; i < 5; i++) {
          const a = LAUNCH + Math.PI + R.range(-0.35, 0.35), sp = R.range(40, 90);
          ps.spawn(P.SPARK, HAND[0], HAND[1], Math.cos(a) * sp, Math.sin(a) * sp, R.range(0.12, 0.22));
        }
      }
      if (!fired[1] && t >= 1.06) {
        fired[1] = true;
        spawnEmbers(5, 1);
      }
      if (!fired[2] && t >= 1.14) {
        fired[2] = true;
        spawnEmbers(3, 0.85);
      }
      if (!fired[3] && t >= 1.22) {
        fired[3] = true;
        spawnEmbers(2, 0.7);
      }
      ps.update(dt);
      lights.update(dt);
    },

    draw(p, tt) {
      const T = tt ?? t;
      if (T >= END) return;
      const fade = 1 - smooth(1.32, 1.44, T);
      const traceK = 1 - smooth(0.98, 1.16, T); // the closed loop hangs a beat, then goes
      const hot = (hit && T - hitT < 0.05) || (caught && T - CATCH < 0.05);
      const dim = hit && T - hitT > 0.02 && T - hitT < 0.09 ? 0.6 : 1;

      if (T < OUT0 + 0.07) drawCharge(p, T, C, S);

      // the faint trace of the path flown so far: it is what makes the closed loop read at a glance
      if (T > OUT0 + 0.02 && traceK > 0.02) {
        const n = Math.min(TRACE.length, Math.floor((Math.min(T, RET1) - OUT0) / 0.012) + 1);
        for (let i = 1; i < n; i++) {
          const A = TRACE[i - 1], B = TRACE[i];
          p.line(A[1], A[2], B[1], B[2], C[3], (i > n - 16 ? 0.55 : 0.3) * traceK * fade);
          if (i % 7 === 0) p.dot(B[1], B[2], C[4], 0.55 * traceK * fade);
        }
      }

      if (T > OUT0 + 0.02) drawTrail(p, T, C, fade * dim);

      // motion blur: only the newest sliver of the path, so the bank never leaves a ghost circle
      const banking = T > OUT1 && T < SPIN1;
      const GK = banking ? 2 : 3, GD = banking ? 0.024 : 0.018;
      for (let k = GK; k >= 1; k--) {
        const tk = T - k * GD;
        if (tk < OUT0) continue;
        const [gx, gy] = posAt(tk);
        drawGhost(p, gx, gy, bladeAngle(tk) * TAU, 12.5, C, 0.15 * (1 - (k - 1) / (GK + 1.5)) * fade * dim);
      }

      // the blade
      const [x, y] = posAt(T);
      const ra = ringAlpha(T);
      if (ra > 0.02) drawRing(p, x, y, bladeAngle(T) * TAU, ringRadius(T), C, ra, hot ? 1 : 0);

      // release: a white frame and a stretched streak out of the fist
      if (T >= OUT0 && T < OUT0 + 0.07) {
        const k = (T - OUT0) / 0.07, L = 16 * (1 - k * 0.5);
        p.beam(HAND[0], HAND[1], HAND[0] + Math.cos(LAUNCH) * L, HAND[1] + Math.sin(LAUNCH) * L, 2.2 * (1 - k) + 0.8, k < 0.4 ? WHITE : C[6], 1 - k);
        p.circle(HAND[0], HAND[1], 4 * (1 - k) + 0.6, k < 0.5 ? WHITE : C[7], 1 - k);
        p.glow(HAND[0], HAND[1], 18, C[5], 0.8 * (1 - k));
      }

      if (hit) drawHit(p, T - hitT, C);
      if (caught) drawCatch(p, T - CATCH, C);

      ps.draw(p);
      lights.draw(p);
    },
  };
}