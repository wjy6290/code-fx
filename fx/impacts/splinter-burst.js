// Splinter burst: a heavy blow cracks a timber post apart. Original design for code-fx.
// The post shudders, the break lights up white-hot along the grain, then the whole thing lets go: heavy
// planks and long splinters tumble out through a billow of sawdust, drop, slide and settle, while the break's
// heat cools off the pieces and the dust thins into the floor.
import { Lights, P, Particles, Rng, fit, clamp, smooth, ease, TAU, WHITE, mix, hex } from "../../core/index.js";

export const meta = {
  name: "Splinter burst",
  desc: "A timber post takes a heavy blow: it shudders, the break glows white-hot, then it bursts into tumbling planks and splinters through a billow of sawdust that settles and thins.",
  tags: ["impact", "hit", "wood", "timber", "splinter", "sawdust", "debris", "prop", "one-shot"],
  size: [200, 136],
  origin: [100, 118],
  duration: 1.5,
  loop: false,
  fps: 30,
  bg: "ground",
  options: {
    palette: ["#120a06", "#241408", "#3e2410", "#5c3616", "#845022", "#b07030", "#d9a457", "#f5e2b0"],
    seed: 4,
  },
};

const REL = 0.22; // the frame the post lets go
const PW = 20, PH = 66, PB = -34; // post width, height, break height above the floor
const SOOT = hex("#0b0705");

export function create(o) {
  const C = fit(o.palette, 8), R = new Rng(o.seed);
  const PALE = mix(C[6], C[7], 0.6), DUST = mix(C[5], C[7], 0.5);
  const floor = () => 0;
  const ps = new Particles({ rng: R, ground: floor, sparks: [C[7], C[6], C[5], C[3]] });
  const lights = new Lights();

  // the post's face: grain, a lit left edge, a worn top; the fracture jags across it at PB
  const jag = (x) => Math.sin(x * 1.7 + 0.6) * 0.7 + Math.sin(x * 0.9 + 2.1) * 0.5;
  const grain = Array.from({ length: 9 }, () => ({ x: R.range(-PW / 2 + 2, PW / 2 - 2), y0: R.range(-PH + 4, -2), len: R.range(3, 12) }));
  // stress whitening at the impact point, and the hairline splits that run off the fracture
  const splits = Array.from({ length: 5 }, (_, i) => ({ x: R.range(-7, 7), up: i % 2 ? 1 : -1, len: R.range(3, 9) }));
  // dust trickling out of the crack as it opens
  const trickle = Array.from({ length: 10 }, () => ({ x: R.range(-8, 8), y0: PB + R.range(-1, 1), v: R.range(6, 16), t0: R.range(0.04, 0.2) }));

  // planks: the post tears in two first (two big halves), then into long pieces
  const planks = Array.from({ length: 8 }, (_, i) => {
    const half = i < 2, top = half ? i === 0 : i % 2 === 0;
    const w = half ? R.range(8, 9.6) : R.range(2.5, 4.5), h = half ? (top ? 32 : 34) : R.range(7, 16);
    const dir = half ? (top ? -0.9 : 2.6) : (top ? -0.75 : 0.55) + R.range(-1.3, 1.3);
    const v = half ? R.range(26, 54) : R.range(30, 105);
    return {
      x: half ? R.range(-1, 1) : R.range(-5, 5),
      y: half ? PB + (top ? -h / 2 : h / 2) : PB + (top ? -R.range(6, 16) : R.range(4, 12)),
      w, h, a: half ? Math.PI / 2 + R.range(-0.05, 0.05) : R.range(0, TAU),
      vx: Math.cos(dir) * v, vy: Math.sin(dir) * v - (top ? R.range(20, 50) : 0),
      spin: half ? (top ? R.range(1.6, 3.4) : -R.range(1.4, 2.6)) : R.range(-7, 7),
      breakEnd: half ? (top ? 1 : -1) : (R.chance(0.5) ? 1 : -1), landed: false, targetA: 0, age: -R.range(0, 0.02), life: half ? R.range(0.95, 1.15) : R.range(0.7, 1),
    };
  });
  // long splinters: thin laths that fly further, stick and fade where they land
  const splinters = Array.from({ length: 16 }, () => {
    const a = R.range(-Math.PI, Math.PI), up = Math.sin(a) < 0;
    return { x: R.range(-6, 6), y: PB + R.range(-3, 3), a: R.range(0, TAU), spin: R.range(-18, 18), len: R.range(6, 17), w: R.range(0.8, 1.7), vx: Math.cos(a) * R.range(45, 165), vy: (up ? -R.range(20, 150) : R.range(10, 90)), age: -R.range(0, 0.03), life: R.range(0.6, 1), c: R.chance(0.6) ? PALE : C[6], dark: R.chance(0.5) ? C[1] : C[2] };
  });
  // sawdust: soft puffs at the break and a kick of it off the floor at the foot
  const puffs = Array.from({ length: 26 }, (_, i) => {
    const foot = i > 18, a = foot ? -Math.PI / 2 + R.range(-1.3, 1.3) : R.range(0, TAU), v = foot ? R.range(20, 70) : R.range(20, 85);
    return { x: foot ? R.range(-7, 7) : R.range(-4, 4), y: foot ? -2 : PB + R.range(-5, 5), vx: Math.cos(a) * v, vy: Math.sin(a) * v * (foot ? 0.5 : 0.7) - (foot ? R.range(12, 34) : R.range(0, 18)), r: foot ? R.range(2.6, 5.4) : R.range(1.8, 4.6), age: -R.range(0, 0.06), life: foot ? R.range(0.6, 1) : R.range(0.5, 0.95) };
  });
  // glints on the fresh break
  const glints = Array.from({ length: 4 }, () => ({ x: R.range(-9, 9), y: PB + R.range(-2, 2), t0: R.range(0, 0.06) }));

  let t = 0, released = false, shock = 0;

  function release() {
    // heat thrown off the break, a spray of hot chips, and a wide warm flash
    for (let i = 0; i < 16; i++) {
      const s = i % 2 ? 1 : -1, a = i < 12 ? s * R.range(0.1, 1) : R.range(-Math.PI, Math.PI), v = R.range(80, 240);
      ps.spawn(P.SPARK, R.range(-3, 3), PB + R.range(-2, 2), Math.cos(a) * v, Math.sin(a) * v * 0.8 - R.range(0, 40), R.range(0.12, 0.4), WHITE, 1, R.chance(0.3) ? R.range(0, 0.04) : 0);
    }
    lights.add(0, PB, 62, C[6], 0.5, 0.38);
    lights.add(0, PB, 18, WHITE, 0.7, 0.08);
    lights.add(0, -3, 44, C[5], 0.25, 0.4);
  }

  return {
    update(dt) {
      t += dt;
      shock = Math.max(0, shock - dt * 6);
      if (!released && t >= REL) (released = true), (shock = 1), release();
      ps.update(dt);
      lights.update(dt);
      if (released)
        for (const q of planks) {
          if ((q.age += dt) < 0) continue;
          q.vy += 760 * dt;
          q.vx -= q.vx * 1.5 * dt;
          q.vy -= q.vy * 1.5 * dt;
          q.x += q.vx * dt;
          q.y += q.vy * dt;
          q.a += q.spin * dt;
          const rest = q.w * 0.5;
          if (q.y > -rest) {
            q.y = -rest;
            if (!q.landed) (q.landed = true), (q.targetA = Math.round(q.a / Math.PI) * Math.PI);
            q.vy *= -0.25;
            q.vx *= 0.78;
            q.spin = 0;
            // a plank comes down flat: it tips the rest of the way over instead of standing on end
            q.a += (q.targetA - q.a) * Math.min(1, dt * 11);
          }
        }
      if (released)
        for (const q of splinters) {
          if ((q.age += dt) < 0) continue;
          q.vy += 700 * dt;
          q.vx -= q.vx * 1.9 * dt;
          q.vy -= q.vy * 1.9 * dt;
          q.x += q.vx * dt;
          q.y += q.vy * dt;
          q.a += q.spin * dt;
          if (q.y > -1.2) (q.y = -1.2), (q.vy = 0), (q.spin *= 0.4);
        }
      if (released)
        for (const q of puffs) {
          if ((q.age += dt) < 0) continue;
          q.vx -= q.vx * 3.2 * dt;
          q.vy -= q.vy * 3.2 * dt - 5 * dt;
          q.x += (q.vx + 7) * dt;
          q.y += q.vy * dt;
        }
    },
    draw(p) {
      const L = lights;
      if (t < REL) post(p);
      else {
        const u = t - REL;
        drawPlanks(p);
        drawSplinters(p);
        ps.draw(p);
        drawDust(p);
        if (u < 0.1) breakCrown(p, u);
        drawGlints(p, u);
        // the floor catches the break's light
        if (u < 0.5) p.glow(0, -2, 34, C[5], 0.22 * Math.pow(1 - u / 0.5, 2));
      }
      L.draw(p);
    },
  };

  // the post, shuddering as the grain lights up and the fracture opens
  function post(p) {
    const u = clamp(t / REL), g = ease.inCubic(clamp((t - 0.01) / 0.19)), sh = Math.round(Math.sin(t * 120) * 1.2 * u * u);
    const hot = clamp((t - REL * 0.45) / (REL * 0.55));
    const x0 = -PW / 2 + sh, x1 = PW / 2 + sh, top = -PH, base = 0, gap = 0.4 + 2 * g;
    p.shade(x0 - 2, top - 2, x1 + 2, base + 2, (x, y, out) => {
      const dx = x - sh, dy = y;
      const inPost = (px, py) => px >= -PW / 2 && px <= PW / 2 && py <= 0 && py >= top;
      if (!inPost(dx, dy)) {
        // a dark outline, so the timber reads against the dark
        if (inPost(dx - 1, dy) || inPost(dx + 1, dy) || inPost(dx, dy - 1) || inPost(dx, dy + 1)) {
          out.c = C[0];
          out.a = 1;
        }
        return;
      }
      const edge = Math.abs(dy - PB) - gap;
      if (edge < 0.5) {
        // the fracture's inside: dark, warming up as it's about to let go
        out.c = mix(C[0], C[4], 0.2 + 0.8 * hot);
        out.a = 1;
        return;
      }
      const tt = (dx + PW / 2) / PW;
      let c = tt < 0.14 ? C[6] : tt < 0.4 ? C[5] : tt < 0.78 ? C[4] : C[2];
      if (tt > 0.93) c = C[1];
      for (const q of grain) if (Math.abs(dx - q.x) < 0.6 && dy > q.y0 - q.len && dy < q.y0) c = mix(c, C[2], 0.75);
      if (dy > top + 1 && dy < top + 3) c = mix(c, C[6], 0.5); // the worn cap catches the light
      if (edge < 2.4 && hot > 0.2) c = mix(c, hot > 0.7 ? C[7] : C[6], (1 - edge / 2.4) * hot);
      out.c = c;
      out.a = 1;
    });
    // the fracture: a jagged line of heat across the post, brightening before it lets go
    for (let x = -PW / 2; x <= PW / 2; x += 0.5) {
      const y = PB + jag(x + sh);
      const c = hot > 0.75 ? WHITE : hot > 0.4 ? C[7] : hot > 0.15 ? C[6] : C[4];
      p.px(x + sh, y, c);
      if (hot > 0.3) p.px(x + sh, y + 1, mix(c, C[5], 0.4));
    }
    for (const s of splits) {
      const L = s.len * g;
      if (L < 1) continue;
      for (let d = 1; d <= L; d++) {
        const x = s.x + sh + (d > L * 0.6 ? (d % 2 ? 1 : 0) : 0);
        p.px(x, PB + s.up * (jag(s.x) + d), hot > 0.5 ? C[6] : C[4]);
      }
    }
    // stress whitening at the impact point
    if (g > 0.35) {
      const rr = 2 + 3.5 * g;
      p.shade(-rr, PB - rr * 0.7, rr, PB + rr * 0.7, (x, y, out) => {
        const d = Math.hypot(x / rr, (y - PB) / (rr * 0.7));
        if (d > 1) return;
        out.c = d < 0.45 ? WHITE : d < 0.8 ? C[7] : C[5];
        out.a = (1 - d) * (0.5 + 0.5 * g);
      });
    }
    // grit trickling out of the crack
    for (const q of trickle) {
      const a = clamp((t - q.t0) / (REL - q.t0));
      if (a <= 0) continue;
      const x = q.x + sh + Math.sin(a * 6 + q.v) * 0.6, y = q.y0 + q.v * a * 3.2;
      p.px(x, y, a > 0.7 ? C[5] : C[4]);
    }
    if (hot > 0.05) {
      p.glow(0, PB, 16 + 22 * hot, mix(C[5], C[7], hot), 0.34 * hot);
      if (hot > 0.55) p.glow(0, PB, 7, WHITE, 0.3 * hot);
    }
  }

  // the post's pieces: rotated planks, a lit face and a dark underside, hot along the fresh break
  function drawPlanks(p) {
    for (const q of planks) {
      if (q.age < 0 || q.age > q.life) continue;
      const hotFace = q.age < 0.18 ? 1 - q.age / 0.18 : 0;
      const al = q.age > q.life - 0.35 ? (q.life - q.age) / 0.35 : 1;
      const ca = Math.cos(q.a), sa = Math.sin(q.a), hw = q.w / 2, hl = q.h / 2;
      const pts = [[-hl, -hw], [hl, -hw], [hl, hw], [-hl, hw]].map(([u, v]) => [q.x + u * ca - v * sa, q.y + u * sa + v * ca]);
      p.poly(pts, C[0], al);
      const inn = [[-hl + 0.9, -hw + 0.9], [hl - 0.9, -hw + 0.9], [hl - 0.9, hw - 0.9], [-hl + 0.9, hw - 0.9]].map(([u, v]) => [q.x + u * ca - v * sa, q.y + u * sa + v * ca]);
      p.poly(inn, C[4], al);
      // grain running the length of the piece, a lit side and a shadowed one
      for (const gv of [-0.28, 0.22]) {
        const g0 = [q.x + (-hl + 1) * ca - gv * q.w * sa, q.y + (-hl + 1) * sa + gv * q.w * ca];
        const g1 = [q.x + (hl - 1) * ca - gv * q.w * sa, q.y + (hl - 1) * sa + gv * q.w * ca];
        p.line(g0[0], g0[1], g1[0], g1[1], C[3], al * 0.9);
      }
      p.line(inn[0][0], inn[0][1], inn[1][0], inn[1][1], C[6], al);
      p.line(inn[2][0], inn[2][1], inn[3][0], inn[3][1], C[2], al);
      p.line(inn[0][0], inn[0][1], inn[3][0], inn[3][1], C[5], al);
      // the torn end glows white for a moment, then chars
      if (hotFace > 0) {
        const [e0, e1] = q.breakEnd > 0 ? [inn[1], inn[2]] : [inn[3], inn[0]];
        p.line(e0[0], e0[1], e1[0], e1[1], hotFace > 0.5 ? WHITE : C[7], hotFace);
      }
      p.line(inn[1][0], inn[1][1], inn[2][0], inn[2][1], C[2], al * 0.8);
    }
  }

  // long pale splinters: a dark underside, a lit face, hot at the torn end while they're new
  function drawSplinters(p) {
    for (const q of splinters) {
      if (q.age < 0 || q.age > q.life) continue;
      const al = q.age > q.life - 0.3 ? (q.life - q.age) / 0.3 : 1;
      const ca = Math.cos(q.a), sa = Math.sin(q.a), L = q.len / 2, nx = -sa * q.w, ny = ca * q.w;
      const tx = q.x + ca * L, ty = q.y + sa * L, bx = q.x - ca * L, by = q.y - sa * L;
      p.poly([[tx, ty], [bx + nx, by + ny], [bx - nx, by - ny]], q.dark, al);
      p.poly([[tx - ca * 1.4, ty - sa * 1.4], [bx + nx * 0.5 - ca * 0.6, by + ny * 0.5 - sa * 0.6], [bx - nx * 0.5 - ca * 0.6, by - ny * 0.5 - sa * 0.6]], q.c, al);
      if (q.age < 0.14) p.px(tx, ty, WHITE);
    }
  }

  // soft sawdust: swelling translucent puffs with a lit crown, thinning to nothing
  function drawDust(p) {
    for (const q of puffs) {
      if (q.age < 0 || q.age > q.life) continue;
      const k = q.age / q.life, r = q.r * (0.7 + 1.5 * Math.sqrt(k)), al = 0.2 * Math.min(1, q.age / 0.05) * Math.pow(1 - k, 1.3);
      if (al <= 0.012) continue;
      p.disc(q.x, q.y, r, DUST, (d) => al * (1 - d * d * 0.8));
      p.disc(q.x - r * 0.2, q.y - r * 0.3, r * 0.62, mix(DUST, WHITE, 0.5), (d) => al * 0.45 * (1 - d * d));
      if (k < 0.35) p.glow(q.x, q.y, r * 1.5, C[5], 0.05);
    }
    // dust that rolls along the floor and settles: low, flat puddles of it, kept inside the canvas
    const k = clamp((t - REL) / 0.9);
    if (k > 0 && k < 1) {
      const al = 0.2 * Math.sin(Math.PI * k), c = mix(DUST, C[2], 0.35);
      for (let i = -2; i <= 2; i++) p.disc(i * 14 + 2 * Math.sin(i * 1.7), -1, (7 + 7 * k) * (i === 0 ? 1.15 : 0.85), c, (d) => al * (1 - d * d));
    }
  }

  // the break itself: a white-hot tear along the fracture, with the broken face pale for a frame
  function breakCrown(p, u) {
    const k = clamp(1 - u / 0.1), sc = 1 + 0.3 * smooth(0, 0.03, u) - 0.3 * smooth(0.03, 0.1, u);
    const w = (PW / 2 + 6 * smooth(0, 0.05, u)) * sc;
    for (let x = -w; x <= w; x += 0.5) {
      const y = PB + jag(x) * (1 - smooth(0.02, 0.1, u));
      p.px(x, y, Math.abs(x) < w * 0.55 ? WHITE : C[7]);
      if (Math.abs(x) < w * 0.4) p.px(x, y + 1, C[6]);
    }
    p.ellipse(0, PB, 8 * sc, 4 * sc, PALE, k);
    p.ellipse(0, PB, 5.5 * sc, 2.4 * sc, C[7], k);
    p.circle(0, PB, 2.6 * sc, WHITE, k);
    p.glow(0, PB, 26 * sc, C[6], 0.4 * k);
  }

  // glints on the fresh break
  function drawGlints(p, u) {
    for (const g of glints) {
      const a = clamp((u - g.t0) / 0.1);
      if (a <= 0 || a >= 1) continue;
      const n = Math.round(3 * Math.sin(Math.PI * a));
      if (n < 1) continue;
      p.line(g.x - n, g.y, g.x + n, g.y, a < 0.5 ? WHITE : C[7], 1);
      p.px(g.x, g.y, WHITE);
    }
  }
}







