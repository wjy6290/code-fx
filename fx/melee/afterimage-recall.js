// Afterimage recall — 残影回锋.
// One diagonal cut leaves six crescent afterimages hanging in the air around the hand. After a beat
// the swing is unstitched from its oldest end: a crescent flares white, a bead of light runs from its
// middle back into the palm, and that crescent is gone — six times — until the fist closes on the
// last of its own light. Pure function of t (seeded rand only), so every frame is repeatable.
import { clamp, ease, fit, rand, smooth, TAU, WHITE } from "../../core/index.js";

export const meta = {
  name: "Afterimage recall",
  desc: "One cut freezes six crescent afterimages in the air; each flares white as a bead of light pulls it back into the palm, until the fist closes on a small burst.",
  tags: ["melee", "slash", "afterimage", "recall", "reverse", "ghost", "void", "one-shot"],
  size: [240, 152],
  origin: [50, 116],
  duration: 1.6,
  loop: false,
  fps: 30,
  bg: "sky",
  options: {
    palette: ["#0a0712", "#1d1233", "#34205c", "#52348f", "#7c55c8", "#a884ec", "#dcc8ff", "#ffffff"],
    seed: 3,
  },
};

// ---- timeline, seconds ------------------------------------------------------------------------
const CHARGE = 0.12; //  0.00-0.12  the palm drinks in light
const SW0 = 0.12; //     0.12-0.22  the cut sweeps from the arc's far tip down to the palm
const SW1 = 0.22;
const HIT_T = 0.2; //    the edge bites at the middle of the arc
const HOLD = 0.45; //    0.22-0.45  the six crescents hang, frozen
const R0 = 0.45; //      0.45-1.25  six recalls, oldest end first
const RSTEP = 0.1333;
const N = 6;
const FLASH = 0.065; //  a recalled crescent flares white for this long, then is gone
const RUN = 0.075; //    the bead of light runs back to the palm
const BURST = 1.25; //   the last bead lands, the fist closes
const CLEAR = 1.5; //    nothing is drawn after this

const HX = 2; // the palm
const HY = -30;

// ---- the cut's arc: a squashed circle around the hand, sweeping from overhead down to the right --
const AR = 84; //    radius
const ASY = 0.72; // squash across
const A_FAR = (-100 * Math.PI) / 180; // where the cut starts
const A_NEAR = (-8 * Math.PI) / 180; //   where it comes home
const sweepPoint = (t, dr = 0) => {
  const a = A_FAR + (A_NEAR - A_FAR) * t;
  const r = AR + dr;
  return { x: HX + r * Math.cos(a), y: HY + r * ASY * Math.sin(a) };
};
// arc length along the sweep, so the crescents can be spaced with real gaps
const TRACK = (() => {
  const n = 240,
    pts = [];
  let len = 0,
    px = 0,
    py = 0;
  for (let i = 0; i <= n; i++) {
    const p = sweepPoint(i / n);
    if (i) len += Math.hypot(p.x - px, p.y - py);
    px = p.x;
    py = p.y;
    pts.push({ t: i / n, s: len });
  }
  return { pts, len };
})();
const AL = TRACK.len;
function tAt(s) {
  s = clamp(s, 0, AL);
  const P = TRACK.pts;
  let lo = 0,
    hi = P.length - 1;
  while (lo + 1 < hi) {
    const m = (lo + hi) >> 1;
    if (P[m].s <= s) lo = m;
    else hi = m;
  }
  const a = P[lo],
    b = P[hi],
    f = (s - a.s) / (b.s - a.s || 1);
  return a.t + (b.t - a.t) * f;
}
const pointAtS = (s, dr = 0) => sweepPoint(tAt(s), dr);

// ---- the edge: fast out of the far tip, a beat on the mark, then the last of the arc in one whip -
const HT_POW = 2.8;
const headRaw = (t) => Math.pow(clamp((t - SW0) / (SW1 - SW0)), HT_POW);
const HIT_P = headRaw(HIT_T);
const headT = (t) => {
  if (t <= HIT_T) return headRaw(t);
  return HIT_P + (1 - HIT_P) * ease.inCubic(clamp((t - HIT_T) / 0.018));
};
const headS = (t) => headT(t) * AL;
const MARK = (() => {
  const p = sweepPoint(HIT_P);
  return { x: p.x, y: p.y, a: A_FAR + (A_NEAR - A_FAR) * HIT_P };
})();
// when the edge passes a given t along the sweep (numeric: the head is not a clean curve)
const APPT = Array.from({ length: 241 }, (_, i) => ({ t: (i * SW1) / 240, h: headT((i * SW1) / 240) }));
function appearT(tt) {
  for (const e of APPT) if (e.t >= SW0 - 1e-9 && e.h >= tt) return e.t;
  return SW1;
}

// ---- six crescent afterimages, oldest end first ------------------------------------------------
// Solid crescents of the arc, each with a bright outer edge, a mid body and a dark inner lip, laid
// out with air between them. Brightness climbs from the oldest (far) tip to the newest (near) one.
const CW = 8.2; //   half thickness of a crescent (screen thickness ~6-8 px)
const GAPFX = 6.5; // air between crescents
const SEGLEN = (AL - GAPFX * (N - 1)) / N;
const GHOSTS = Array.from({ length: N }, (_, j) => {
  const s0 = j * (SEGLEN + GAPFX),
    s1 = s0 + SEGLEN;
  const b = 0.2 + j * 0.07; // brightness: far dim -> near bright
  return {
    j,
    s0,
    s1,
    t0: tAt(s0),
    t1: tAt(s1),
    b,
    ap: appearT(tAt(s0)) + 0.006, // it freezes as the edge passes its far tip
    r: R0 + j * RSTEP,
    mid: sweepPoint(tAt(s0 + SEGLEN / 2), -CW * 0.5),
  };
});

// ---- helpers ----------------------------------------------------------------------------------
/** Paint one solid crescent of the swing between t0 and t1. */
function crescentBand(p, t0, t1, hot, C, b) {
  if (t1 - t0 < 0.004) return;
  const wide = hot > 0.1 ? 1.15 : 1,
    CWH = CW * wide;
  let x0 = Infinity,
    y0 = Infinity,
    x1 = -Infinity,
    y1 = -Infinity;
  for (const tt of [t0, (t0 + t1) / 2, t1])
    for (const dr of [-CWH - 2, CWH + 2]) {
      const q = sweepPoint(tt, dr);
      x0 = Math.min(x0, q.x);
      y0 = Math.min(y0, q.y);
      x1 = Math.max(x1, q.x);
      y1 = Math.max(y1, q.y);
    }
  const rim = hot > 0.1 ? WHITE : b > 0.37 ? C[7] : C[6];
  const body = hot > 0.1 ? C[7] : C[4];
  const dark = hot > 0.1 ? C[5] : b > 0.37 ? C[2] : C[1];
  p.shade(x0 - 3, y0 - 3, x1 + 3, y1 + 3, (x, y, o) => {
    const dx = x - HX,
      ly = (y - HY) / ASY;
    const r = Math.hypot(dx, ly);
    const ang = Math.atan2(ly, dx);
    const tt = (ang - A_FAR) / (A_NEAR - A_FAR);
    if (tt < t0 || tt > t1) return;
    const u = (tt - t0) / (t1 - t0);
    const hw = CWH * Math.pow(Math.sin(Math.PI * Math.pow(u, 0.95)), 0.5); // solid body, pointed tips
    if (hw < 0.7) return;
    const d = AR - r;
    if (d > hw || d < -1.6) return;
    if (d < -0.4) {
      o.c = hot > 0.1 ? C[6] : rim; // a hair of haze just off the edge
      o.a = hot > 0.1 ? 0.4 : 0.14 + 0.1 * b;
    } else if (d < 1.5) {
      o.c = rim;
      o.a = 1;
    } else if (d < hw - 1.2) {
      o.c = body;
      o.a = 1;
    } else {
      o.c = dark;
      o.a = 1;
    }
  });
  // light on the bright edge, stronger for the newer crescents
  for (let k = 1; k <= 3; k++) {
    const q = sweepPoint(t0 + (t1 - t0) * (k / 4), 0.5);
    p.glow(q.x, q.y, hot > 0.1 ? 7 : 4.5, hot > 0.1 ? C[6] : C[5], hot > 0.1 ? 0.55 : 0.08 + 0.14 * b);
  }
}

/** State of one afterimage: null when it is not on screen at all. */
function ghostState(gh, t) {
  if (t < gh.ap || t >= gh.r + FLASH) return null;
  return { hot: t >= gh.r ? 1 : 0 };
}

/** A bead of light on its slightly bowed way from a crescent's middle back into the palm. */
function beadAt(gh, q) {
  const mx = gh.mid.x,
    my = gh.mid.y;
  const dx = HX - mx,
    dy = HY - my,
    d = Math.hypot(dx, dy) || 1;
  let bx = -dy / d,
    by = dx / d;
  if (by > 0) (bx = -bx), (by = -by); // bow up, away from the floor
  const sag = Math.min(11, d * 0.14);
  const cx = (mx + HX) * 0.5 + bx * sag,
    cy = (my + HY) * 0.5 + by * sag;
  const v = 1 - q;
  return { x: v * v * mx + 2 * v * q * cx + q * q * HX, y: v * v * my + 2 * v * q * cy + q * q * HY };
}

// ---- charge: light is drawn into the palm, and the cut's own start glints ----------------------
function drawCharge(p, t, C, S) {
  if (t >= CHARGE + 0.06) return;
  const k = smooth(0, CHARGE, t) * (1 - smooth(CHARGE, CHARGE + 0.05, t));
  if (k > 0.02) {
    p.glow(HX, HY, 7 + 10 * k, C[4], 0.4 * k);
    p.glow(HX, HY, 3.5, C[6], 0.5 * k);
    p.circle(HX, HY, 1.2, (d) => (d < 0.5 ? WHITE : C[6]), 0.55 * k);
    if (k > 0.3) p.ring(HX, HY, 3 + 8 * (1 - k), 1.2, C[5], 0.65 * k);
  }
  if (t < CHARGE) {
    // four short streaks pulled in from the lower right
    for (let i = 0; i < 4; i++) {
      const t0 = 0.008 + i * 0.014,
        dur = 0.055 + rand(S, i, 1) * 0.02,
        q = clamp((t - t0) / dur);
      if (q <= 0 || q >= 1) continue;
      const ang = 0.34 + rand(S, i, 2) * 0.7,
        dist = 14 + rand(S, i, 3) * 22;
      const sx = HX + Math.cos(ang) * dist,
        sy = HY + Math.sin(ang) * dist;
      const e = ease.inCubic(q);
      const x = sx + (HX - sx) * e,
        y = sy + (HY - sy) * e;
      const dirx = (HX - sx) / dist,
        diry = (HY - sy) / dist;
      const tail = 4.5 + 5.5 * q;
      p.line(x - dirx * tail, y - diry * tail, x, y, C[5], 0.75 * (1 - q * 0.35));
      p.dot(x, y, q > 0.55 ? WHITE : C[6], 0.85);
      p.glow(x, y, 3.5, C[5], 0.16);
    }
  }
  // a glint marks where the cut will start
  const g = Math.sin(Math.PI * clamp((t - 0.012) / 0.1));
  if (g > 0.02) {
    const q = sweepPoint(0);
    const arm = 2 + 3 * g;
    p.line(q.x - arm, q.y, q.x + arm, q.y, WHITE, g);
    p.line(q.x, q.y - arm, q.x, q.y + arm, WHITE, g);
    p.dot(q.x, q.y, WHITE, 1);
    p.glow(q.x, q.y, 6, C[6], 0.5 * g);
  }
}

// ---- the cut: a white-hot 1-2 px edge whips along the arc, shedding short trails -----------------
function drawSweep(p, t, C, S) {
  if (t < SW0 || t > SW1 + 0.05) return;
  const fade = 1 - smooth(SW1, SW1 + 0.045, t);
  const sHead = headS(t);
  if (sHead < 1 || fade <= 0.02) return;
  // the leading edge itself: a hot sliver on the arc
  const a = pointAtS(sHead - 8),
    b = pointAtS(sHead);
  p.beam(a.x, a.y, b.x, b.y, 1.8, WHITE, fade);
  p.beam(a.x, a.y, b.x, b.y, 3.6, C[6], fade * 0.45);
  p.dot(b.x, b.y, WHITE, fade);
  p.glow(b.x, b.y, 9, C[5], 0.6 * fade);
  p.glow(b.x, b.y, 4, WHITE, 0.85 * fade);
  // three or four short dashes of wake behind the edge
  for (let k = 1; k <= 4; k++) {
    const sk = sHead - 14 - k * 9;
    if (sk < 1) break;
    const q0 = pointAtS(sk),
      q1 = pointAtS(sk + 3.5 - k * 0.4);
    const lf = 1 - (k - 1) / 4;
    p.line(q0.x, q0.y, q1.x, q1.y, k < 2 ? C[6] : k < 3 ? C[5] : C[4], fade * 0.7 * lf);
    if (k < 3) p.glow(q1.x, q1.y, 3, C[5], 0.16 * fade * lf);
  }
  // a few sparks shaken off the edge as it goes (they are part of the cut, not the recall)
  if (t < SW1) {
    for (let i = 0; i < 4; i++) {
      const life = 0.1 + rand(S, 60 + i, 1) * 0.1;
      const t0 = SW0 + 0.02 + i * 0.018;
      const age = t - t0;
      if (age < 0 || age > life) continue;
      const dir = A_FAR + rand(S, 60 + i, 2) * 1.6 + (A_NEAR - A_FAR) * 0.9;
      const sp = 30 + rand(S, 60 + i, 3) * 50;
      const x = b.x + Math.cos(dir) * sp * age,
        y = b.y + Math.sin(dir) * sp * age * 0.7 + 90 * age * age;
      p.dot(x, y, age < life * 0.5 ? C[6] : C[4], 1 - age / life);
    }
  }
}

// ---- the mark: one hit, white-hot X, at the middle of the arc ---------------------------------
function drawHit(p, t, C, S) {
  const age = t - HIT_T;
  if (age < 0 || age > 0.42) return;
  const hot = 1 - smooth(0, 0.1, age);
  const ca = Math.cos(MARK.a),
    sa = Math.sin(MARK.a);
  if (hot > 0.02) {
    // the X cut: two hot blades crossed
    for (const sgn of [1, -1]) {
      const c1 = ca - sa * 0.62 * sgn,
        c2 = sa + ca * 0.62 * sgn,
        n = Math.hypot(c1, c2) || 1;
      const ux = c1 / n,
        uy = c2 / n;
      const L1 = 10 + 6 * hot;
      p.beam(MARK.x - ux * L1, MARK.y - uy * L1, MARK.x + ux * L1, MARK.y + uy * L1, 2.8, WHITE, hot);
      p.beam(MARK.x - ux * L1, MARK.y - uy * L1, MARK.x + ux * L1, MARK.y + uy * L1, 5.6, C[6], hot * 0.35);
      p.dot(MARK.x + ux * L1, MARK.y + uy * L1, WHITE, hot);
      p.dot(MARK.x - ux * L1, MARK.y - uy * L1, WHITE, hot);
    }
    // the white point the two cuts cross on
    p.circle(MARK.x, MARK.y, 1.2 + 2.2 * hot, (d) => (d < 0.55 ? WHITE : C[6]), 1);
    p.dot(MARK.x, MARK.y, WHITE, 1);
    p.glow(MARK.x, MARK.y, 18, C[5], 0.8 * hot);
    p.glow(MARK.x, MARK.y, 8, WHITE, 0.9 * hot);
    p.glow(MARK.x, MARK.y, 3.5, WHITE, 0.95 * hot);
  }
  // the cut's own thin ring
  const rq = clamp(age / 0.2);
  if (rq < 1) p.ring(MARK.x, MARK.y, 2 + 12 * ease.outCubic(rq), 1.4 * (1 - rq) + 0.6, rq < 0.35 ? WHITE : C[6], 1 - rq);
  // six to eight sparks off the edge, falling through the hold
  for (let i = 0; i < 8; i++) {
    const t0 = HIT_T + rand(S, i, 11) * 0.014,
      life = 0.14 + rand(S, i, 12) * 0.18,
      a = age - (t0 - HIT_T);
    if (a <= 0 || a > life) continue;
    const dir = MARK.a + (rand(S, i, 13) - 0.5) * 2.4;
    const sp = 45 + rand(S, i, 14) * 75;
    const vx = Math.cos(dir) * sp,
      vy = Math.sin(dir) * sp * 0.6 - 10;
    const x = MARK.x + vx * a,
      y = MARK.y + vy * a + 230 * a * a;
    const p0 = Math.max(0, a - 0.028);
    const x0 = MARK.x + vx * p0,
      y0 = MARK.y + vy * p0 + 230 * p0 * p0;
    const lf = a / life;
    const c = lf < 0.34 ? (i % 2 ? WHITE : C[6]) : lf < 0.68 ? C[5] : C[3];
    p.line(x0, y0, x, y, c, 1 - lf * lf);
    p.dot(x, y, c, 1 - lf);
  }
}

// ---- the recall: a white flare, then a bead of light runs home ---------------------------------
function drawRecall(p, t, C) {
  for (let j = 0; j < N; j++) {
    const gh = GHOSTS[j];
    const q = (t - gh.r) / RUN;
    if (q < 0 || q > 1) continue;
    const head = beadAt(gh, ease.inQuad(q));
    for (let k = 1; k <= 4; k++) {
      const qq = q - k * 0.055;
      if (qq < 0) break;
      const b = beadAt(gh, ease.inQuad(qq));
      p.dot(b.x, b.y, k <= 2 ? C[7] : C[6], (1 - k * 0.18) * 0.85);
    }
    p.dot(head.x, head.y, WHITE, 1);
    p.dot(head.x + 1, head.y, C[7], 0.8);
    p.dot(head.x, head.y - 1, C[7], 0.8);
    p.glow(head.x, head.y, 5, C[6], 0.65);
    p.glow(head.x, head.y, 2.5, WHITE, 0.6);
  }
}

// ---- the palm ---------------------------------------------------------------------------------
function drawPalm(p, t, C, S) {
  if (t >= BURST + 0.02) return;
  const absorbed = clamp((t - R0) / (BURST - R0));
  let base;
  if (t < CHARGE) base = 0.55 * smooth(0, CHARGE, t);
  else if (t < HOLD) base = 0.2 + 0.35 * (1 - smooth(CHARGE, CHARGE + 0.1, t));
  else base = 0.22 + 0.6 * absorbed;
  if (base > 0.02) {
    p.glow(HX, HY, 6 + 7 * absorbed, C[4], 0.4 * base);
    p.glow(HX, HY, 3.2, C[6], 0.5 * base);
    p.dot(HX, HY, t < CHARGE ? C[7] : C[6], 0.45 + 0.55 * base);
  }
  // one little jump for every afterimage that lands in the fist, each brighter than the last
  for (let j = 0; j < N; j++) {
    const arrive = GHOSTS[j].r + RUN;
    const b = Math.sin(Math.PI * clamp((t - arrive) / 0.08));
    if (b <= 0.02) continue;
    const arm = Math.round(1 + b * (1.7 + j * 0.5));
    p.glow(HX, HY, 4.5 + j * 0.8, C[6], 0.68 * b);
    p.dot(HX, HY, WHITE, b);
    p.line(HX - arm - 1, HY, HX + arm + 1, HY, b > 0.6 ? WHITE : C[6], 0.95 * b);
    p.line(HX, HY - arm - 1, HX, HY + arm + 1, b > 0.6 ? WHITE : C[6], 0.95 * b);
    p.line(HX - arm, HY - arm, HX + arm, HY + arm, b > 0.6 ? WHITE : C[6], 0.7 * b);
    p.line(HX - arm, HY + arm, HX + arm, HY - arm, b > 0.6 ? WHITE : C[6], 0.7 * b);
    if (b > 0.55) p.ring(HX, HY, 2 + arm, 1, C[5], 0.45 * b);
  }
}

// ---- the fist closes: a white point, a short ring, then it is sucked away ----------------------
function drawBurst(p, t, C, S) {
  if (t < BURST - 0.08) return;
  if (t < BURST) {
    const u = clamp((t - (BURST - 0.08)) / 0.08);
    p.circle(HX, HY, 3.2 - 1.8 * u, (d) => (d < 0.5 ? WHITE : C[6]), 0.95);
    p.glow(HX, HY, 7 + 7 * u, C[5], 0.45 + 0.4 * u);
    p.glow(HX, HY, 3, WHITE, 0.9 * u);
    for (let i = 0; i < 4; i++) {
      const an = (i / 4) * TAU + rand(S, i, 51) * 0.6,
        d = 12 - 5 * u;
      p.line(HX + Math.cos(an) * d, HY + Math.sin(an) * d, HX + Math.cos(an) * (d - 4), HY + Math.sin(an) * (d - 4), C[6], 0.75 * (0.35 + 0.65 * u));
    }
    return;
  }
  const age = t - BURST;
  // 1: the white point
  if (age < 0.075) {
    const k = 1 - age / 0.075;
    p.circle(HX, HY, 1.1 + 2.4 * k, (d) => (d < 0.5 ? WHITE : C[6]), 1);
    p.dot(HX - 1, HY, WHITE, 1);
    p.dot(HX + 1, HY, WHITE, 1);
    p.dot(HX, HY - 1, WHITE, 1);
    p.dot(HX, HY + 1, WHITE, 1);
    p.glow(HX, HY, 13, C[5], 0.8 * k);
    p.glow(HX, HY, 5.5, WHITE, 0.95 * k);
  }
  // 2: a short ring snaps open, then is drawn back into the fist
  if (age >= 0.02 && age < 0.12) {
    if (age < 0.04) p.ring(HX, HY, 2 + 4 * ease.outCubic((age - 0.02) / 0.02), 1.7, WHITE, 1);
    else {
      const u = clamp((age - 0.04) / 0.08),
        r = 6 * (1 - ease.inCubic(u));
      if (r > 1) {
        p.ring(HX, HY, r, 1.6, u < 0.3 ? WHITE : C[6], 1);
        p.glowRing(HX, HY, r, 2.5, C[5], 0.4 * (1 - u));
        // the light left inside is being swallowed too
        p.dot(HX, HY, C[7], (1 - u) * 0.9);
        p.glow(HX, HY, 3, C[6], 0.5 * (1 - u));
      }
    }
  }
  // 3: three sparks thrown off the fist, cooling
  for (let i = 0; i < 3; i++) {
    const life = 0.16 + rand(S, i, 21) * 0.1;
    if (age > life) continue;
    const dir = -Math.PI * 0.95 + rand(S, i, 22) * TAU * 0.5 + i * TAU * 0.33;
    const sp = 22 + rand(S, i, 23) * 34;
    const x = HX + Math.cos(dir) * sp * age,
      y = HY + Math.sin(dir) * sp * age * 0.8 + 80 * age * age;
    const lf = age / life;
    p.dot(x, y, lf < 0.4 ? WHITE : lf < 0.75 ? C[6] : C[3], 1 - lf * lf);
    p.line(x - Math.cos(dir) * 2, y - Math.sin(dir) * 2, x, y, lf < 0.5 ? WHITE : C[5], 0.9 * (1 - lf * lf));
    if (lf < 0.45) p.glow(x, y, 3, C[5], 0.2 * (1 - lf));
  }
  // 4: the palm cools away, then goes dark
  const cool = 1 - smooth(0, 0.26, age);
  if (cool > 0.02) {
    p.glow(HX, HY, 8, C[4], 0.3 * cool);
    p.glow(HX, HY, 3, C[6], 0.4 * cool);
    p.dot(HX, HY, C[6], cool * 0.8);
  }
  // 5: two last embers drifting up the last of the light
  for (let i = 0; i < 2; i++) {
    const t0 = BURST + 0.09 + i * 0.07,
      life = 0.14 + rand(S, i, 31) * 0.08;
    const a = t - t0;
    if (a < 0 || a > life) continue;
    const u = a / life;
    const x = HX + (i ? 3 : -2) + Math.sin(a * 18 + i) * 1.5 + u * (i ? 4 : -3);
    const y = HY - 2 - u * (9 + i * 4);
    p.dot(x, y, u < 0.5 ? C[6] : C[4], (1 - u) * 0.8);
    if (u < 0.4) p.glow(x, y, 3, C[5], 0.12 * (1 - u));
  }
}

// ---- main -------------------------------------------------------------------------------------
export function draw(p, t, o) {
  // the runtime adds 1/30 six times to reach 0.2, landing a hair under it: absorb the drift so
  // key frames land exactly on their tick
  t += 1e-4;
  if (t >= CLEAR) return;
  const C = fit(o.palette, 8);
  const S = o.seed ?? 3;
  // six crescents, oldest tip first; the one being recalled flares white over the others
  let flashing = -1;
  for (let j = 0; j < N; j++) {
    const st = ghostState(GHOSTS[j], t);
    if (!st) continue;
    if (st.hot) {
      flashing = j;
      continue;
    }
    crescentBand(p, GHOSTS[j].t0, GHOSTS[j].t1, 0, C, GHOSTS[j].b);
  }
  if (flashing >= 0) crescentBand(p, GHOSTS[flashing].t0, GHOSTS[flashing].t1, 1, C, GHOSTS[flashing].b);
  drawCharge(p, t, C, S);
  drawSweep(p, t, C, S);
  drawHit(p, t, C, S);
  drawRecall(p, t, C);
  drawPalm(p, t, C, S);
  drawBurst(p, t, C, S);
}