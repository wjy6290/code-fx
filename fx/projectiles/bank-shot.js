// Bank shot: a charged round leaves the muzzle and banks off the floor, the right wall and the floor again,
// burning a skid at every bounce, then drives its last rebound into the mark. Original design for code-fx.
// The path is a fixed pre-aimed zig-zag: each leg leaves a surface along the reflection of the leg that
// arrived (billiards, not homing), the three bounces get a short directional report and a spark cone thrown
// along that reflection, and only the fourth hit is a real blast. The round keeps a short comet tail so its
// motion reads frame to frame; what stays behind is the scorch, so the four anchors draw the path on screen.
import { Particles, Bits, Lights, P, PF, B, Rng, fit, clamp, smooth, mix, hex, rand, TAU, WHITE } from "../../core/index.js";

export const meta = {
  name: "Bank shot",
  desc: "A charged round banks off the floor, the wall and the floor again, burning a skid at every bounce, then drives its last rebound into the mark.",
  tags: ["projectile", "bank", "bounce", "ricochet", "trick-shot", "tracer", "ground", "one-shot"],
  size: [288, 160],
  origin: [52, 120],
  duration: 1.6,
  loop: false,
  fps: 30,
  bg: "ground",
  options: {
    palette: ["#120d04", "#2d2008", "#57400e", "#8a6a18", "#c49a2e", "#eec85a", "#fff0b0", "#ffffff"],
    seed: 9,
  },
};

// anchors: the muzzle, the first floor strike, the right wall, the second floor strike, the mark. Spread
// across the canvas so the four hits read as a wide Z: floor (right) -> wall (top right) -> floor (left of
// centre) -> mark (upper left).
const WALL = 208;
const H0 = [0, -36];
const P1 = [148, 0];
const P2 = [208, -58];
const P3 = [82, 0];
const P4 = [58, -46];

// Four legs with a short stop at each anchor. Each leg leaves a surface along the reflection of the leg that
// arrived, then gravity bends it down (or, out of a floor strike, keeps it climbing): the floor strike
// rebounds shallow, the wall strike comes back up and left before the lob falls, the second floor strike is
// met steeply and kicks flat at the mark.
const SEGS = [
  { t0: 0.12, t1: 0.3, a: H0, b: P1, bow: [0, -2] },
  { t0: 0.34, t1: 0.52, a: P1, b: P2, bow: [2, 4] },
  { t0: 0.556, t1: 0.74, a: P2, b: P3, bow: [0, -13] },
  { t0: 0.768, t1: 0.98, a: P3, b: P4, bow: [0, -2] },
];
const HIT = [0.3, 0.52, 0.74, 0.98];
const PUNCH = 1.32; // each leg starts from rest and accelerates out of its bounce
const TRAIL_LIFE = 0.11; // only the round's own comet tail: two or three frames of hot wake
const END = 1.65; // nothing is drawn after this

// the star each bounce throws: [angle, length] pairs round its heart; the wall's runs tall, the floor's flat
const FLOOR_RAYS = [
  [0, 1.55], [Math.PI, 1.3], [-Math.PI / 2, 0.72], [-Math.PI / 2 - 0.5, 0.46], [-Math.PI / 2 + 0.5, 0.46],
  [Math.PI * 0.25, 0.3], [Math.PI * 0.75, 0.3],
];
const WALL_RAYS = [
  [-Math.PI / 2, 1.55], [Math.PI / 2, 1.3], [Math.PI, 1.05], [0, 0.12],
  [-Math.PI / 2 - 0.5, 0.6], [-Math.PI / 2 + 0.5, 0.6], [Math.PI * 1.25, 0.35], [Math.PI * 0.75, 0.35],
];
// the blast's star: evenly spaced spikes, long and short, so it reads as a burst and not a plus sign
const BURST_RAYS = Array.from({ length: 12 }, (_, i) => [(i / 12) * TAU + 0.26, i % 2 ? 0.55 : 1]);

export function create(o) {
  const C = fit(o.palette, 8), R = new Rng(o.seed);
  const DUST = mix(C[4], hex("#7c6a56"), 0.55);
  const SMOKE = mix(C[2], hex("#5c5258"), 0.6);
  const SOOT = mix(C[0], hex("#0e0b09"), 0.45);
  const CHAR = mix(C[1], SOOT, 0.5); // burnt ground: dark, but still a surface and not a hole in the floor
  const CHIP = [mix(C[5], hex("#8a7a66"), 0.45), mix(C[4], hex("#6a5a48"), 0.4), C[3], C[2]];
  const floor = () => 0;
  const ps = new Particles({ rng: R, ground: floor, sparks: [WHITE, C[7], C[6], C[3]], haze: C[4] });
  const bits = new Bits({ ground: floor });
  const lights = new Lights();

  // the whole flight, pre-sampled: every crumb of the comet tail knows when the round passed it
  const trace = [];
  for (const s of SEGS) {
    const n = Math.max(10, Math.round(Math.hypot(s.b[0] - s.a[0], s.b[1] - s.a[1])));
    for (let i = 0; i <= n; i++) {
      const u = i / n, e = Math.pow(u, PUNCH), w = Math.sin(Math.PI * e);
      trace.push({
        x: s.a[0] + (s.b[0] - s.a[0]) * e + s.bow[0] * w,
        y: s.a[1] + (s.b[1] - s.a[1]) * e + s.bow[1] * w,
        t: s.t0 + (s.t1 - s.t0) * u,
      });
    }
  }

  // the scorch each hit leaves: k 0 = floor gouge, 1 = wall crack, 2 = the blast's ground scar
  const marks = [
    { k: 0, x: P1[0], y: 0, w: 14, dir: 1, t: HIT[0], seed: 11, dt: 0.85 },
    { k: 1, x: WALL, y: P2[1], w: 11, dir: 0, t: HIT[1], seed: 12, dt: 0.8 },
    { k: 0, x: P3[0], y: 0, w: 11, dir: -1, t: HIT[2], seed: 13, dt: 0.75 },
    { k: 2, x: P4[0], y: 0, w: 15, dir: 0, t: HIT[3], seed: 14, dt: 0.55 },
  ];

  let t = 0, next = 0, drip = 0;
  const fired = [-1, -1, -1, -1];

  // where the round is: on a leg (accelerating out of the last bounce), or held at an anchor for a beat
  function ballAt() {
    if (t < SEGS[0].t0) return { x: H0[0], y: H0[1], seg: -1, sq: 0 };
    for (let i = 0; i < 4; i++) {
      const s = SEGS[i];
      if (t <= s.t1) {
        const u = clamp((t - s.t0) / (s.t1 - s.t0)), e = Math.pow(u, PUNCH), w = Math.sin(Math.PI * e);
        return { x: s.a[0] + (s.b[0] - s.a[0]) * e + s.bow[0] * w, y: s.a[1] + (s.b[1] - s.a[1]) * e + s.bow[1] * w, seg: i, sq: 0 };
      }
      const nx = i < 3 ? SEGS[i + 1].t0 : Infinity;
      if (t < nx) {
        const h = clamp((t - s.t1) / (nx - s.t1));
        return { x: s.b[0], y: s.b[1], seg: i, sq: Math.sin(Math.PI * h) };
      }
    }
    return { x: P4[0], y: P4[1], seg: 3, sq: 0 };
  }

  // the cooling ramp the comet tail and every scorch walk down: white-hot, gold, ember, dark red, soot
  const hot = (h) =>
    h > 0.88 ? WHITE : h > 0.66 ? C[7] : h > 0.48 ? C[6] : h > 0.32 ? C[5] : h > 0.18 ? C[4] : h > 0.08 ? C[3] : h > 0.025 ? C[2] : SOOT;

  const fade = () => 1 - smooth(1.34, 1.48, t); // clean finish: the scorch is burnt out before 1.50

  // ---- the four hits. The first three are a short directional report; only the last is a blast.
  function boomA() {
    const [x] = P1;
    lights.add(x, -2, 30, C[4], 0.6, 0.16);
    lights.add(x, -1, 10, WHITE, 0.72, 0.055);
    lights.add(x, 0, 20, C[3], 0.2, 0.24);
    // sparks thrown along the floor's reflection (up and to the right), a few skidding flat out ahead
    for (let i = 0; i < 12; i++) {
      const a = -0.24 + R.range(-0.26, 0.17), v = R.range(170, 360);
      ps.spawn(P.SPARK, x + R.range(-1.5, 1.5), -1, Math.cos(a) * v, Math.sin(a) * v, R.range(0.14, 0.32), WHITE, 1, R.range(0, 0.02));
    }
    for (let i = 0; i < 5; i++) {
      const v = R.range(260, 420);
      ps.spawn(P.SPARK, x, -1, v * Math.cos(R.range(-0.09, 0.1)), -R.range(5, 28), R.range(0.1, 0.18), WHITE, 1, R.range(0, 0.02));
    }
    for (let i = 0; i < 6; i++) ps.spawn(P.GRIT, x + R.range(-3, 3), -1, R.range(-20, 90), -R.range(60, 150), R.range(0.42, 0.55), R.pick(CHIP), R.chance(0.4) ? 2 : 1);
    for (let i = 0; i < 5; i++) ps.spawn(P.DUST, x + R.range(-3, 4), -1, R.range(16, 70), -R.range(1, 9), R.range(0.24, 0.42), DUST, R.range(1.5, 2.7));
  }

  function boomB() {
    const [x, y] = P2;
    lights.add(x - 7, y, 26, C[4], 0.6, 0.16);
    lights.add(x - 2, y, 9, WHITE, 0.76, 0.055);
    lights.add(x - 4, y + 8, 16, C[3], 0.18, 0.24);
    // knocked back up and to the left off the wall, with a few chips clattering down it
    for (let i = 0; i < 13; i++) {
      const a = -2.37 + R.range(-0.42, 0.38), v = R.range(150, 330);
      ps.spawn(P.SPARK, x - 2, y + R.range(-3, 3), Math.cos(a) * v, Math.sin(a) * v, R.range(0.16, 0.34), WHITE, 1, R.range(0, 0.02));
    }
    for (let i = 0; i < 4; i++) ps.spawn(P.SPARK, x - 1, y + R.range(-2, 6), R.range(-70, 5), R.range(30, 130), R.range(0.18, 0.32), WHITE, 1);
    for (let i = 0; i < 6; i++) ps.spawn(P.GRIT, x - 2, y + R.range(-4, 4), -R.range(10, 85), R.range(-40, 90), R.range(0.4, 0.55), R.pick(CHIP), R.chance(0.4) ? 2 : 1);
    for (let i = 0; i < 4; i++) ps.spawn(P.VAPOUR, x - 5 + R.range(-2, 2), y + R.range(-6, 6), -R.range(12, 42), R.range(-16, 6), R.range(0.22, 0.4), DUST, R.range(1.6, 2.5));
  }

  function boomC() {
    const [x] = P3;
    lights.add(x, -1, 24, C[4], 0.52, 0.15);
    lights.add(x, -1, 8, WHITE, 0.6, 0.05);
    for (let i = 0; i < 9; i++) {
      const a = -2.71 + R.range(-0.32, 0.28), v = R.range(140, 290);
      ps.spawn(P.SPARK, x + R.range(-1, 1), -1, Math.cos(a) * v, Math.sin(a) * v, R.range(0.12, 0.28), WHITE, 1, R.range(0, 0.02));
    }
    for (let i = 0; i < 4; i++) {
      const v = R.range(200, 340);
      ps.spawn(P.SPARK, x, -1, -v * Math.cos(R.range(-0.09, 0.09)), -R.range(4, 22), R.range(0.09, 0.15), WHITE, 1, R.range(0, 0.02));
    }
    for (let i = 0; i < 4; i++) ps.spawn(P.GRIT, x + R.range(-3, 3), -1, R.range(-85, 15), -R.range(50, 115), R.range(0.4, 0.55), R.pick(CHIP), 1);
    for (let i = 0; i < 3; i++) ps.spawn(P.DUST, x + R.range(-3, 3), -1, R.range(-55, -8), -R.range(1, 7), R.range(0.22, 0.36), DUST, R.range(1.4, 2.3));
  }

  function boomT() {
    const [x, y] = P4;
    lights.add(x, y, 54, C[5], 0.85, 0.4);
    lights.add(x, y, 19, WHITE, 0.9, 0.1);
    lights.add(x, 0, 38, C[4], 0.4, 0.44);
    // the burst's heart: a churning fireball built out of the effect's own ramp. P.FIRE is not used here
    // because it always walks the engine's fixed fire ramp, which would drop orange coals into a cold
    // palette; vapour and motes take their colors from C, so ICE and VOID stay blue and GOLD still burns.
    for (let i = 0; i < 16; i++) {
      const a = R.range(0, TAU), d = R.range(0, 5), sp = R.range(20, 95), pick = R.range(0, 1);
      ps.spawn(
        P.VAPOUR,
        x + Math.cos(a) * d, y + Math.sin(a) * d,
        Math.cos(a) * sp, Math.sin(a) * sp * 0.8 - R.range(10, 34),
        R.range(0.2, 0.42),
        pick > 0.72 ? WHITE : pick > 0.45 ? C[7] : pick > 0.2 ? C[6] : C[5],
        R.range(2.4, 5.4), R.range(0, 0.04), PF.BACK,
      );
    }
    // tongues of flame licking up out of it, the first few white-hot
    for (let i = 0; i < 9; i++) {
      const a = -Math.PI / 2 + R.range(-1.1, 1.1), v = R.range(70, 170);
      ps.spawn(P.MOTE, x + R.range(-3, 3), y + R.range(-2, 3), Math.cos(a) * v * 0.55, Math.sin(a) * v, R.range(0.16, 0.34), i < 3 ? WHITE : i % 2 ? C[7] : C[6], R.range(0.8, 1.5), R.range(0, 0.04), PF.BACK);
    }
    // a white-hot heart that swells for a beat, then is swallowed by the cooling cloud
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * TAU + 0.4;
      ps.spawn(P.VAPOUR, x + Math.cos(a) * R.range(1, 3), y + Math.sin(a) * R.range(1, 3), Math.cos(a) * 12, Math.sin(a) * 12 - 8, R.range(0.14, 0.22), WHITE, R.range(2, 3.2), 0, PF.BACK);
    }
    // a gas cloud in the effect's own ramp swelling over it, so the burst picks up the palette too
    for (let i = 0; i < 10; i++) {
      const a = R.range(0, TAU), d = R.range(2, 7), sp = R.range(16, 70);
      ps.spawn(P.VAPOUR, x + Math.cos(a) * d, y + Math.sin(a) * d, Math.cos(a) * sp, Math.sin(a) * sp * 0.8 - R.range(2, 18), R.range(0.2, 0.36), mix(C[5], C[7], R.range(0.1, 0.6)), R.range(1.8, 3.4), R.range(0, 0.04), PF.BACK);
    }
    // the burst's debris: hot shards that tumble off and settle, grit, embers
    for (let i = 0; i < 6; i++) {
      const a = R.range(-2.9, 0.6), v = R.range(70, 175);
      bits.add({ kind: B.SHARD, x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v - 40, a: R.range(0, TAU), va: R.range(-22, 22), s: R.range(2, 3.6), c: R.chance(0.5) ? WHITE : C[6], life: R.range(0.42, 0.5), g: 0.9, drag: 0.6, bounce: 0.35 });
    }
    for (let i = 0; i < 18; i++) {
      const a = R.range(0, TAU), sp = R.range(100, 300);
      ps.spawn(P.SPARK, x, y, Math.cos(a) * sp, Math.sin(a) * sp + R.range(-30, 20), R.range(0.2, 0.42), WHITE, 1, R.range(0, 0.02));
    }
    for (let i = 0; i < 7; i++) ps.spawn(P.EMBER, x + R.range(-3, 3), y + R.range(-3, 3), R.range(-40, 40), R.range(-70, -10), R.range(0.3, 0.48), C[4]);
    for (let i = 0; i < 6; i++) ps.spawn(P.GRIT, x + R.range(-4, 4), -1, R.range(-70, 70), -R.range(90, 190), R.range(0.42, 0.5), R.pick(CHIP), R.chance(0.35) ? 2 : 1);
    for (let i = 0; i < 8; i++) ps.spawn(P.DUST, x + R.range(-5, 5), -1, R.range(-70, 70), -R.range(2, 20), R.range(0.26, 0.5), DUST, R.range(2.2, 3.8));
    for (let i = 0; i < 9; i++)
      ps.spawn(P.SMOKE, x + R.range(-4, 4), y + R.range(-5, 4), R.range(-26, 26), -R.range(6, 28), R.range(0.34, 0.5), SMOKE, R.range(2.8, 5.2), R.range(0, 0.08));
    // a slow column off the scar that keeps thinning after the fire is out
    for (let i = 0; i < 4; i++)
      ps.spawn(P.SMOKE, x + R.range(-3, 3), 0 - R.range(0, 3), R.range(-14, 14), -R.range(8, 20), R.range(0.48, 0.58), SMOKE, R.range(2.4, 3.6), R.range(0, 0.04));
  }

  const BOOM = [boomA, boomB, boomC, boomT];

  // ---- drawing
  function rays(p, x, y, L, k, spec) {
    for (const [ang, m] of spec) {
      const len = L * m, ca = Math.cos(ang), sa = Math.sin(ang);
      for (let d = 0.5; d <= len; d += 0.5) {
        const u = d / len, c = u < 0.28 ? WHITE : u < 0.62 ? C[6] : C[5];
        p.dot(x + ca * d, y + sa * d, c, u < 0.5 ? k : k * (1.5 - u));
      }
    }
  }

  // the round's comet tail: only the last two or three frames of its flight, brightest at the head
  function drawTracer(p) {
    const G = fade();
    if (G <= 0.01) return;
    for (const q of trace) {
      const age = t - q.t;
      if (age < 0 || age > TRAIL_LIFE) continue;
      const c = age < 0.014 ? WHITE : age < 0.032 ? C[7] : age < 0.052 ? C[6] : age < 0.072 ? C[5] : age < 0.092 ? C[4] : C[3];
      const a = (age < 0.072 ? 1 : 0.9 * (1 - (age - 0.072) / (TRAIL_LIFE - 0.072))) * G;
      if (a <= 0.02) continue;
      p.dot(q.x, q.y, c, a);
      if (age < 0.04) p.dot(q.x + 0.6, q.y - 0.6, c, a * 0.7);
    }
    // one short line of light down the hot part of the tail
    const b = ballAt();
    let i0 = trace.length - 1;
    for (let i = trace.length - 1; i >= 0; i--) if (trace[i].t <= t - 0.055) { i0 = i; break; }
    if (t - trace[i0].t > 0.003) p.glowLine(trace[i0].x, trace[i0].y, b.x, b.y, 5, C[4], 0.18 * G);
  }

  // the round itself: a hot little drum with a white core and orbiting fins, so it reads as a spinning
  // energy ball on every frame of a leg instead of a dot that teleports
  function drawBall(p) {
    if (t >= HIT[3]) return;
    const b = ballAt(), sq = b.sq, floorHit = b.seg === 0 || b.seg === 2, spin = t * 13 + 1.7 * (b.seg + 2);
    const rx = 2.3 + (floorHit ? 1.4 : -0.85) * sq, ry = 2.3 + (floorHit ? -1.05 : 1.4) * sq;
    p.ellipse(b.x, b.y, rx + 0.5, ry + 0.5, C[4]);
    p.ellipse(b.x, b.y, rx - 0.2, ry - 0.2, C[6]);
    p.ellipse(b.x, b.y, rx * 0.42, ry * 0.42, WHITE);
    // the rim: a ring with two gaps that wheels round the ball as it flies
    for (let j = 0; j < 10; j++) {
      const a = spin + (j / 10) * TAU;
      if (j === 0 || j === 5) continue;
      p.dot(b.x + Math.cos(a) * (rx + 0.9), b.y + Math.sin(a) * (ry + 0.9), j === 3 || j === 8 ? WHITE : C[6]);
    }
    p.glow(b.x, b.y, 10, C[4], 0.4);
    p.glow(b.x, b.y, 4, C[7], 0.45);
  }

  // the mark the shot is pre-aimed at: a small, dead-still sigil that lights up as the round closes in
  function drawWard(p) {
    if (t >= HIT[3]) return;
    const [x, y] = P4, b = ballAt();
    const near = 1 - clamp(Math.hypot(b.x - x, b.y - y) / 150);
    const c = near > 0.5 ? mix(C[4], C[6], near) : C[3], a = 0.26 + 0.5 * near;
    p.line(x, y - 4, x + 4, y, c, a);
    p.line(x + 4, y, x, y + 4, c, a);
    p.line(x, y + 4, x - 4, y, c, a);
    p.line(x - 4, y, x, y - 4, c, a);
    p.dot(x - 2, y, c, a * 0.7);
    p.dot(x + 2, y, c, a * 0.7);
    p.dot(x, y - 2, c, a * 0.7);
    p.dot(x, y + 2, c, a * 0.7);
    p.px(x, y, mix(c, WHITE, near * 0.85));
    p.glow(x, y, 7, C[4], 0.06 + 0.24 * near);
  }

  // muzzle: the charge gathering in, then the shot's white star
  function drawCharge(p) {
    if (t >= 0.2) return;
    const [mx, my] = H0;
    if (t < 0.12) {
      const c = clamp(t / 0.12), g = c * c, T = 1 - 0.45 * smooth(0.085, 0.12, t);
      // three streaks pulled into the muzzle, a ball growing at its lip, light pooling on the floor
      for (let i = 0; i < 3; i++) {
        const ph = ((t / 0.12) * 1.9 + i * 0.31) % 1;
        const sx = [-22, -25, 17][i], sy = [-54, -31, -57][i];
        const px = sx + (mx - sx) * ph, py = sy + (my - sy) * ph;
        p.line(px, py, px + (mx - px) * 0.42, py + (my - py) * 0.42, i === 1 ? C[5] : C[4], 0.85 * g);
        p.dot(px, py, i === 1 ? WHITE : C[6], g);
        p.dot(px + (mx - px) * 0.16, py + (my - py) * 0.16, C[5], g * 0.7);
      }
      // two arcs winding round the lip of the muzzle as it charges
      for (let i = 0; i < 2; i++) {
        const r = 9 - 4 * g + i * 3, sp = t * 26 + i * 2.4;
        p.arc(mx, my, r, 1.2, sp, sp + 1.5 + g, i ? C[4] : C[5], 0.45 * g);
      }
      p.circle(mx, my, (1.4 + 2.6 * g) * T, C[5]);
      p.circle(mx, my, (0.7 + 1.4 * g) * T, C[6]);
      p.circle(mx, my, 0.5 + 0.7 * g, WHITE);
      p.glow(mx, my, 9 + 15 * g, C[4], 0.5 * g);
      p.glow(mx, my, 4, C[7], 0.42 * g);
      p.ellipse(0, 0.5, 9 + 6 * g, 2.4, C[4], 0.5 * g);
      p.ellipse(0, 0.5, 6 + 4 * g, 1.5, C[5], 0.35 * g);
      p.glow(0, 0, 26, C[3], 0.2 * g);
      return;
    }
    const u = t - 0.12, k = Math.pow(clamp(1 - u / 0.065), 1.5);
    if (k <= 0.02) return;
    rays(p, mx + 1, my, 4 + 11 * k, k, [
      [0, 1.7], [Math.PI, 0.65], [-Math.PI / 2, 0.6], [Math.PI / 2, 0.42],
      [Math.PI * 0.25, 0.5], [-Math.PI * 0.25, 0.5], [Math.PI * 0.75, 0.22], [Math.PI * 1.25, 0.22],
    ]);
    p.circle(mx + 1, my, 1.2 + 2.2 * k, C[7], k);
    p.circle(mx + 1, my, 0.6 + k, WHITE, k);
    p.glow(mx + 2, my, 24, C[4], 0.8 * k);
    p.glow(mx + 1, my, 9, WHITE, 0.7 * k);
  }

  function drawFlash(p) {
    // the first floor strike: a flat star, a hot splat smeared out along the bounce, a white heart
    const uA = t - fired[0];
    if (uA >= 0 && uA < 0.2) {
      const q = uA / 0.2, k = Math.pow(1 - q, 1.6), L = 3 + 12 * (1 - q * q);
      rays(p, P1[0], -1, L, k, FLOOR_RAYS);
      for (let d = -12; d <= 16; d += 0.5) {
        const u = Math.abs(d) / 16, c = u < 0.2 ? WHITE : u < 0.45 ? C[7] : u < 0.7 ? C[6] : C[5];
        p.dot(P1[0] + d, 0, c, k * (1.1 - u * 0.7));
        if (u < 0.4) p.dot(P1[0] + d, 1, c, k * 0.55);
      }
      p.circle(P1[0], -1, 1.2 + 2 * k, C[7], k);
      p.circle(P1[0], -1, 0.4 + 0.9 * k, WHITE, k);
    }
    // the wall: a tall gash, a short cut smeared into the wall face, a vertical seam of heat
    const uB = t - fired[1];
    if (uB >= 0 && uB < 0.22) {
      const q = uB / 0.22, k = Math.pow(1 - q, 1.5), L = 3 + 13 * (1 - q * q);
      rays(p, WALL - 1, P2[1], L, k, WALL_RAYS);
      for (let d = -13; d <= 1; d += 0.5) {
        const u = Math.abs(d) / 13, c = u < 0.25 ? WHITE : u < 0.55 ? C[7] : C[6];
        p.dot(WALL - 1 + d, P2[1], c, k * (1.1 - u * 0.8));
        if (u < 0.3) p.dot(WALL - 1 + d, P2[1] + 1, c, k * 0.5);
      }
      p.circle(WALL - 1, P2[1], 1.1 + 1.9 * k, C[7], k);
      p.circle(WALL - 1, P2[1], 0.4 + k, WHITE, k);
      p.glowLine(WALL - 1, P2[1] - 13, WALL - 1, P2[1] + 13, 6, C[4], 0.26 * k);
    }
    // the second floor strike: the same shape, smaller, the round running out of steam
    const uC = t - fired[2];
    if (uC >= 0 && uC < 0.18) {
      const q = uC / 0.18, k = Math.pow(1 - q, 1.6), L = 2.5 + 9 * (1 - q * q);
      rays(p, P3[0], -1, L, k, FLOOR_RAYS);
      for (let d = -11; d <= 11; d += 0.5) {
        const u = Math.abs(d) / 11, c = u < 0.2 ? WHITE : u < 0.5 ? C[7] : C[6];
        p.dot(P3[0] + d, 0, c, k * (1.05 - u * 0.75));
      }
      p.circle(P3[0], -1, 1 + 1.6 * k, C[7], k);
      p.circle(P3[0], -1, 0.35 + 0.7 * k, WHITE, k);
    }
    // the mark: one white hero frame with a cross of light, then the blast's rings, flare and broken sigil
    const uT = t - fired[3];
    if (uT >= 0) {
      const [x, y] = P4;
      if (uT < 0.036) {
        p.circle(x, y, 8, C[5]);
        p.circle(x, y, 6.5, WHITE);
        for (let d = -24; d <= 24; d += 0.5) {
          const u = Math.abs(d) / 24;
          p.dot(x + d, y, u < 0.4 ? WHITE : C[7], 1 - u * 0.55);
          p.dot(x, y + d * 0.55, u < 0.4 ? WHITE : C[6], 1 - u * 0.6);
        }
        p.glow(x, y, 27, C[6], 0.8);
        p.glow(x, y, 11, WHITE, 0.7);
      }
      if (uT < 0.26) {
        const q = uT / 0.26, k = Math.pow(1 - q, 1.5);
        rays(p, x, y, 7 + 20 * (1 - q * q), k, BURST_RAYS);
      }
      // the sigil shatters into its four corners
      if (uT < 0.16) {
        const q = uT / 0.16, r = 4 + 18 * (1 - Math.pow(1 - q, 2));
        for (const [cx, cy] of [[0, -4], [4, 0], [0, 4], [-4, 0]]) {
          const d = Math.hypot(cx, cy), ux = cx / d, uy = cy / d;
          p.line(x + ux * r, y + uy * r, x + ux * (r + 2.4), y + uy * (r + 2.4), q < 0.35 ? C[6] : C[4], 1 - q * 0.9);
        }
      }
      // the air ring: short, warm and thick, solid while it is hot so it reads as a shock, not a white bubble
      const qr = uT / 0.19;
      if (qr < 1) {
        const r = 6 + 22 * (1 - Math.pow(1 - qr, 3)), w = Math.max(1.2, 3.8 * (1 - qr)), ph = uT * 41;
        p.ring(x, y, r, w, (v) => (v < 0.4 ? C[3] : v < 0.8 ? C[5] : C[6]), (v, ang) => (qr < 0.45 ? 1 : ((1 - qr) / 0.55) * (Math.sin(ang * 5 + ph) > -0.7 ? 1 : 0.5)));
      }
    }
  }

  // the scorch: floor gouges with a charred base and a hot rim, and a burnt crack up the wall
  function drawMarks(p) {
    const G = fade();
    if (G <= 0.01) return;
    const fr = Math.floor(t * 30);
    for (const m of marks) {
      const u = t - m.t;
      if (u < 0) continue;
      const heat = Math.pow(clamp(1 - u / m.dt), 1.45);
      const h = (v) => heat * v;
      if (m.k === 2) {
        // the blast's ground scar: a wide shallow crater, char at the rim, heat in the middle
        for (let dy = 0; dy <= 3; dy++)
          for (let dx = -m.w; dx <= m.w; dx++) {
            const d = Math.hypot(dx / m.w, dy / 3.4), n = 0.7 + 0.55 * rand(dx * 7 + dy, m.seed, 5);
            if (d > 1) continue;
            const hv = h((1.25 - d) * n);
            // char is dithered into the floor, so it reads as scorched earth and not a black bar
            const a = G * (0.6 + 0.4 * rand(dx + dy * 13, m.seed, 17)) * (d > 0.82 ? 0.6 : 1);
            p.dot(m.x + dx, dy, d > 0.62 ? mix(CHAR, hot(hv), 0.4) : hot(hv), a);
          }
      } else if (m.k === 1) {
        // the wall crack: one jagged hot line that cools to burnt orange and stays put
        for (let dy = -m.w; dy <= m.w; dy++) {
          const q = Math.abs(dy) / m.w, jag = rand(dy * 3, m.seed) > 0.62 ? 1 : 0;
          const core = Math.pow(1 - q * q, 1.1) * (0.75 + 0.55 * rand(dy, m.seed, 2));
          const hv = h(core);
          p.dot(m.x + jag, m.y + dy, hv > 0.03 ? hot(hv) : mix(C[2], SOOT, 0.3), G * (q > 0.9 ? 0.6 : 1));
          if (q < 0.55) p.dot(m.x + 1 + jag, m.y + dy, hot(hv * 0.45), G * 0.7);
          if (rand(dy, m.seed, 21) > 0.78) p.dot(m.x + 2 + jag, m.y + dy, mix(SOOT, C[2], 0.4), G * 0.6);
        }
        // a little soot bloom round the heart of the cut, so the wall reads as a surface
        for (let i = 0; i < 6; i++) {
          const a = rand(i, m.seed, 41) * TAU, r = 1.6 + rand(i, m.seed, 42) * 3.2;
          p.dot(m.x + Math.cos(a) * r, m.y + Math.sin(a) * r, mix(SOOT, C[2], 0.35), G * 0.55);
        }
        if (heat > 0.02) p.glowLine(m.x, m.y - m.w, m.x, m.y + m.w, 5, C[3], 0.24 * heat * G);
      } else {
        // a floor gouge: the char runs longer than the heat, so it reads as a crater and not a light line
        for (let i = -m.w - 4; i <= m.w + 4; i++) {
          const q = Math.abs(i) / (m.w + 4), qh = Math.abs(i) / m.w, n = 0.7 + 0.55 * rand(i * 5 + m.seed, m.seed, 3);
          const core = qh < 1 ? 1 - qh * qh : 0;
          const hv = h(core * n * 1.2);
          const x = m.x + i * m.dir;
          const ca = G * (0.55 + 0.45 * rand(i, m.seed, 23)) * (q < 0.9 ? 1 : 0.55);
          if (qh < 1) {
            p.dot(x, 0, hot(hv), G * (qh > 0.85 ? 0.55 : 1));
            p.dot(x, 1, hot(hv * 0.5), G * 0.95);
            if (qh < 0.6) p.dot(x, 2, mix(CHAR, hot(hv * 0.3), 0.42), ca);
          }
          if (q < 0.92) p.dot(x, 2, CHAR, ca * 0.7);
          if (q < 0.8) p.dot(x, 3, CHAR, ca * 0.55);
          if (rand(i, m.seed, 17) > 0.72) p.dot(x, 1 - rand(i, m.seed, 18), CHAR, G * 0.45);
        }
        if (heat > 0.02) p.glowLine(m.x - m.w * 0.6 * m.dir, 0, m.x + m.w * m.dir, 0, 5, C[3], 0.28 * heat * G);
      }
      // the hottest spot spits a spark of life now and then while it still burns
      if (heat > 0.22 && rand(fr, m.seed, 9) > 0.55) {
        const sx = m.x + (rand(fr, m.seed, 11) - 0.5) * (m.k === 1 ? 2 : m.w * 1.3);
        const sy = m.k === 1 ? m.y + (rand(fr, m.seed, 12) - 0.5) * m.w * 1.2 : 1 - rand(fr, m.seed, 13) * 2;
        p.px(sx, sy, WHITE);
        p.glow(sx, sy, 4, C[4], 0.28 * heat);
      }
    }
  }

  // a soft volume of hot gas behind the flames, so the burst has a body and not just specks
  function blastGas(p) {
    const uT = t - fired[3];
    if (uT <= 0 || uT > 0.34) return;
    const q = uT / 0.34, r = 5 + 15 * (1 - Math.pow(1 - q, 2.2)), a = 0.42 * (1 - q);
    p.disc(P4[0], P4[1], r, (d) => mix(C[6], C[3], d), (d) => a * (1 - d * d * 0.8));
    p.disc(P4[0], P4[1] - 2, r * 0.55, (d) => mix(WHITE, C[5], d), (d) => a * 0.75 * (1 - d));
  }

  // the blast's floor ring: solid light that cools out of existence, the far half behind the shot and the
  // near half in front of it
  function blastRing(p, keep) {
    const uT = t - fired[3];
    if (uT <= 0) return;
    const q = (uT - 0.012) / 0.34;
    if (q <= 0 || q >= 1) return;
    const r = 7 + 30 * (1 - Math.pow(1 - q, 2.4)), th = Math.max(1.4, 4.4 * (1 - q));
    const k = (q < 0.5 ? 1 : (1 - q) / 0.5) * fade();
    if (k <= 0.02) return;
    const m = Math.ceil(r * TAU * 0.95);
    for (let j = 0; j < m; j++) {
      const ang = (j / m) * TAU;
      if (!keep(ang)) continue;
      const ca = Math.cos(ang), sa = Math.sin(ang);
      for (let o = 0; o <= th; o += 0.6) {
        const hh = (1.12 - (o / th) * 0.85) * k;
        p.dot(P4[0] + ca * (r - o), 0.6 + sa * (r - o) * 0.17, hot(hh), hh > 0.2 ? 1 : hh / 0.2);
      }
    }
  }

  return {
    update(dt) {
      t += dt;
      while (next < 4 && t >= HIT[next]) {
        fired[next] = HIT[next];
        BOOM[next]();
        next++;
      }
      // the round sheds a few embers as it flies, so its path has life in it and not just a line
      if (t > SEGS[0].t0 && t < HIT[3]) {
        for (drip += dt; drip > 0.03; drip -= 0.03) {
          const b = ballAt();
          ps.spawn(P.EMBER, b.x + R.range(-1, 1), b.y + R.range(-1, 1), R.range(-20, 20), R.range(-24, 10), R.range(0.16, 0.28), C[4]);
        }
      }
      ps.update(dt);
      bits.update(dt);
      lights.update(dt);
    },
    drawBack(p) {
      if (t >= END) return;
      drawMarks(p);
      blastRing(p, (g) => Math.sin(g) < 0);
      blastGas(p);
      bits.draw(p);
      ps.draw(p, "back");
    },
    draw(p) {
      if (t >= END) return;
      drawTracer(p);
      drawWard(p);
      drawBall(p);
      drawFlash(p);
      blastRing(p, (g) => Math.sin(g) >= 0);
      drawCharge(p);
      ps.draw(p, "front");
      lights.draw(p);
    },
  };
}