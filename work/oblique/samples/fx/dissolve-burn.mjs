// Sample — pixelfx spawn/dissolve-burn, rebuilt for the fixed-camera oblique pixel prototype.
//
// Side-view original: pixelfx `src/fx/spawn/dissolve-burn.js` at 5294518c (vendored byte-identically under
// ../vendor/pixelfx, MIT — see PROVENANCE.md). Beats kept from the original (upstream `act.onBody`,
// `actorAlpha = () => 0`, actor 2): an ember seam lights at the feet and climbs the body; above it the body
// scorches and smoulders (white-hot seam, charred band, heat-browned band, untouched cloth), at it flames lick
// up, below it there is only falling ash, rising embers and smoke. 3.6 s one-shot, target-relative.
//
// Oblique rebuild:
//   * the victim is the built-in `target`; its visible pixels are fetched through
//     `ctx.characterPixels("target", SNAPSHOT_T)` and a single `replaceActor: "target"` item draws the scorched
//     surviving body (upstream hides the pawn entirely, so the takeover is mandatory rather than optional);
//   * the burn front is the same analytic seam as the original: `front(t) = -0.04 + 1.1 * easeInOutSine(...)`
//     over the body rows, with the rim a beat early and ragged hash noise. Every removed character pixel becomes
//     exactly one closed-form mote (ash / ember / flame / smoke) that starts at that pixel's own design position;
//     the mote states are pure functions of (t, seed, pixel index), so seeking straight to 3 s is identical to
//     playing the burn through;
//   * a world-layer ember column (z arcs above the foot point) plus ground scorch/warm pool/foot glow give the
//     oblique camera real height and depth: the slags sort against the pillar and the other actor instead of
//     being glued to the sprite. Flames lick up at the seam row in screen space where the body still exists;
//   * fallback (host without the capability): no body takeover — the fire column and the particle burn carry the
//     effect alone (`debug.snapshotOf(...).source === "fallback"`).

import { TAU, clamp, ease, luma, mixHex, rand, randRange, sanitizeSeed, smooth } from "../lib/math.mjs";
import { bayer, ellipseFill, glowPx, groundDisc, groundRing, pixel, px, rect, style } from "../lib/pixel.mjs";
import { anchorOf } from "../lib/scene.mjs";
import { createSideViewPlayer } from "../lib/refplayer.mjs";
import * as original from "../vendor/pixelfx/src/fx/spawn/dissolve-burn.js";

export const id = "dissolve-burn";
export const name = "焚烧消散";
export const referenceEffectId = "pixelfx:spawn/dissolve-burn";
export const duration = 3.6;
export const loop = false;
export const defaultSeed = 16;
export const description =
  "以目标脚点为燃点：灼热的灰烬缝从脚底向上爬过身体，缝上沿先是白热、再炭化、再被烤成褐色，缝口不断舔出火舌；缝线以下的身体像素逐个化作下落的灰、上升的余烬与烟，全部烧尽后余烟与地面焦痕慢慢散去。";

export const keyframes = Object.freeze([
  { t: 0.15, label: "脚底点燃" },
  { t: 0.6, label: "灰烬缝爬过小腿" },
  { t: 1.1, label: "腰部炭化/火舌" },
  { t: 1.6, label: "烧到胸口" },
  { t: 2.05, label: "身体烧尽" },
  { t: 2.6, label: "余烬/余烟" },
  { t: 3.4, label: "焦痕与余烟消退" },
]);

// ---- timeline (seconds; mirrors the upstream effect) ---------------------------------------------
const IGNITE = 0.15;
const BURN = 1.9;
const CHAR_SET = [0.025, 0.05, 0.11, 0.16, 0.26];
/** The body pose is committed before the fire takes it (the pawn is hidden by the takeover). */
const SNAPSHOT_T = 0.1;
const CLEAR = duration;

// ---- palette (upstream pixelfx spawn/dissolve-burn default palette, MIT) --------------------------
const RAMP = Object.freeze(["#2a0e08", "#5a1a0c", "#a8320f", "#e8601a", "#ff9a2e", "#ffd25a", "#fff3c0", "#ffffff"]);
const ASH = Object.freeze(["#2a2428", "#4a4248", "#6e6670"]);
const CHAR = Object.freeze(["#100908", "#22130e", "#3a2016"]);
const WHITE = "#ffffff";
const SHADOW = "#0a0806";

// ---- the host's character-pixel snapshot ---------------------------------------------------------

function normalizeSnapshot(snapshot) {
  if (!snapshot || !Array.isArray(snapshot.pixels) || !snapshot.pixels.length) return null;
  const seen = new Set();
  const pixels = [];
  for (const point of snapshot.pixels) {
    if (!point || !Number.isFinite(point.x) || !Number.isFinite(point.y)) continue;
    const x = Math.round(point.x);
    const y = Math.round(point.y);
    const key = `${x},${y}`;
    if (seen.has(key)) continue;
    seen.add(key);
    pixels.push({ x, y, color: typeof point.color === "string" && point.color ? point.color : RAMP[4] });
  }
  if (!pixels.length) return null;
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const point of pixels) {
    if (point.x < minX) minX = point.x;
    if (point.y < minY) minY = point.y;
    if (point.x > maxX) maxX = point.x;
    if (point.y > maxY) maxY = point.y;
  }
  return {
    source: "characterPixels",
    actorId: "target",
    time: Number.isFinite(snapshot.time) ? snapshot.time : SNAPSHOT_T,
    pixels,
    bounds: { minX, minY, maxX, maxY, width: maxX - minX + 1, height: maxY - minY + 1 },
  };
}

/** The committed target body frame; a host without the capability returns a fallback marker. */
export function snapshotOf(options = {}) {
  const capability = options.characterPixels;
  if (typeof capability === "function") {
    try {
      const snapshot = normalizeSnapshot(capability("target", SNAPSHOT_T));
      if (snapshot) return snapshot;
    } catch {
      /* unknown actor / missing capability falls through to the fallback */
    }
  }
  return Object.freeze({ source: "fallback", actorId: "target", time: SNAPSHOT_T, pixels: Object.freeze([]), bounds: null });
}

/** The burn front in body-row space: 0 at the feet, ~1.06 just above the crown (upstream ease.inOutSine). */
const easeInOutSine = (u) => (1 - Math.cos(Math.PI * clamp(u))) / 2;
export const frontAt = (t) => -0.04 + 1.1 * easeInOutSine((t - IGNITE) / BURN);

/** Exact time a pixel with key `key` catches fire (analytic inverse of the sine in-out front). */
export function catchTimeFor(key) {
  const s = clamp((key + 0.04) / 1.1);
  return IGNITE + BURN * (Math.acos(clamp(1 - 2 * s, -1, 1)) / Math.PI);
}

/**
 * The burning body model: every snapshot pixel gets a hash-ragged catch key/time (row by row from the feet, rim a
 * beat early), the burnt colour it shows just above the seam, and the mote kind it becomes.
 */
export function buildBody(options = {}) {
  const snapshot = snapshotOf(options);
  if (!snapshot.pixels.length) return null;
  const seed = sanitizeSeed(options.seed, defaultSeed);
  const { minY, height, width } = snapshot.bounds;
  const spanY = Math.max(1, height - 1);
  const cell = new Set(snapshot.pixels.map((point) => `${point.x},${point.y}`));
  const pixels = snapshot.pixels.map((point, index) => {
    const down = (snapshot.bounds.maxY - point.y) / spanY; // 0 at the feet, 1 at the crown
    const edge =
      !cell.has(`${point.x},${point.y - 1}`) ||
      !cell.has(`${point.x},${point.y + 1}`) ||
      !cell.has(`${point.x - 1},${point.y}`) ||
      !cell.has(`${point.x + 1},${point.y}`);
    const jag = 0.035 * (rand(seed, index, 3) - 0.5) + 0.02 * rand(seed, index, 7);
    const key = clamp(down + jag - (edge ? 0.012 : 0), -0.04, 1.05);
    const catchT = catchTimeFor(key);
    // the die roll decides what the burnt pixel becomes (upstream: 20% ash, 12% ember, 14% flame, 4% smoke,
    // the rest just vanish into the fire with no particle of their own)
    const roll = rand(seed, index, 11);
    const kind = roll < 0.2 ? "ash" : roll < 0.32 ? "ember" : roll < 0.46 ? "flame" : roll < 0.5 ? "smoke" : "none";
    const life = kind === "ash" ? randRange(seed, index, 13, 0.55, 1.25) : kind === "ember" ? randRange(seed, index, 17, 0.6, 1.4) : kind === "flame" ? randRange(seed, index, 19, 0.2, 0.42) : kind === "smoke" ? randRange(seed, index, 23, 1.2, 2) : 0;
    return {
      index,
      x: point.x,
      y: point.y,
      color: point.color,
      down,
      key,
      edge,
      catchT,
      kind,
      life,
      // closed-form launch: ash falls, everything else rises (design pixels per second)
      vx: randRange(seed, index, 27, -12, 12),
      vy: kind === "ash" ? randRange(seed, index, 29, 4, 22) * (down < 0.3 ? 1.6 : 0.6) : -randRange(seed, index, 31, 12, 38),
      sway: randRange(seed, index, 33, 0.5, 2.4),
      phase: randRange(seed, index, 37, 0, TAU),
      ashColor: ASH[Math.floor(rand(seed, index, 41) * ASH.length)],
      flameColor: RAMP[3 + Math.floor(rand(seed, index, 43) * 4)],
      remaining: 1,
    };
  });
  return { source: snapshot.source, snapshotTime: SNAPSHOT_T, bounds: snapshot.bounds, seed, pixels };
}

// ---- jump-safe helpers ---------------------------------------------------------------------------

/** Seam design row (the projected row where the burning front is) for telemetry/assertions. */
export function seamRowAt(model, t) {
  if (!model) return null;
  return Math.round(model.bounds.maxY - clamp(frontAt(t)) * Math.max(1, model.bounds.height - 1));
}

/** Body pixel colour: untouched, heat-browned, charred, live sparks, white-hot seam (mirrors upstream). */
export function survivorColor(point, t, front) {
  const d = point.key - front;
  if (d < 0) return null; // already burnt away
  if (d < CHAR_SET[0]) return rand(point.index, 3, Math.floor(t * 30)) < 0.35 ? WHITE : RAMP[6];
  if (d < CHAR_SET[1]) return rand(point.index, 5, Math.floor(t * 30) + 7) < 0.5 ? RAMP[5] : RAMP[4];
  if (d < CHAR_SET[2]) return rand(point.index, 7, 13) < 0.15 && rand(point.index, Math.floor(t * 30), 9) < 0.6 ? RAMP[3] : CHAR[d < CHAR_SET[1] + 0.02 ? 0 : 1];
  if (d < CHAR_SET[3]) return mixHex(point.color, CHAR[2], 0.6);
  if (d < CHAR_SET[4]) return mixHex(point.color, RAMP[2], 0.18);
  return point.color;
}

/** State of the mote a burnt pixel becomes (position in design space, colour, alpha, size). */
export function moteAt(point, t) {
  const age = t - point.catchT;
  if (age < 0 || age > point.life) return null;
  const drag = point.kind === "smoke" ? 0.9 : 2.2;
  const decay = Math.exp(-drag * age);
  const x = point.x + point.vx * ((1 - decay) / drag) + Math.sin(point.phase + age * 3.2) * point.sway * age * 6;
  const y = point.y + point.vy * ((1 - decay) / drag) * (point.kind === "ash" ? 1 : 1.15);
  const u = age / point.life;
  const alpha = u > 0.72 ? (1 - u) / 0.28 : 1;
  let color;
  if (point.kind === "ash") color = u < 0.25 ? RAMP[4] : point.ashColor;
  else if (point.kind === "ember") color = u < 0.2 ? RAMP[6] : u < 0.5 ? RAMP[5] : RAMP[4];
  else if (point.kind === "flame") color = u < 0.25 ? WHITE : u < 0.6 ? RAMP[6] : point.flameColor;
  else color = mixHex(ASH[1], RAMP[1], 0.3);
  const size = point.kind === "smoke" ? 1 + Math.floor(clamp(age * 1.6, 0, 2)) : 1;
  return { x, y, age, u, alpha, color, size, kind: point.kind };
}

// ---- target anchors ------------------------------------------------------------------------------

export function resolveWorlds(options = {}) {
  const resolveAnchor = options.resolveAnchor;
  const feetFallback = { x: 82, y: -30, z: 0 };
  const feet = anchorOf(resolveAnchor, "target", "feet", SNAPSHOT_T, feetFallback);
  const core = anchorOf(resolveAnchor, "target", "hit", SNAPSHOT_T, { x: feet.x, y: feet.y, z: 14 });
  return { feet, core };
}

// ---- drawing: the burning body (replaceActor: "target") ------------------------------------------

function drawTargetShadow(ctx, project, feet, t, front) {
  const p = project({ x: feet.x, y: feet.y, z: 0 });
  const fade = 1 - smooth(IGNITE + BURN * 0.7, IGNITE + BURN + 0.4, t);
  if (fade <= 0.02) return;
  ellipseFill(ctx, p.x, p.y, 8, 3.5, SHADOW, 0.4 * fade);
  ellipseFill(ctx, p.x, p.y, 5, 2, SHADOW, 0.22 * fade);
  // the glow of the seam on the floor
  const glow = smooth(IGNITE, IGNITE + 0.2, t) * (1 - smooth(IGNITE + BURN * 0.85, IGNITE + BURN + 0.6, t));
  if (glow > 0) glowPx(ctx, p.x, p.y, 26, RAMP[4], 0.22 * glow);
}

function drawFlameTongue(ctx, x0, y0, height, seedIndex, t, emphasis) {
  if (height < 1) return;
  const layers = [
    [1.9, 1, RAMP[3]],
    [1.35, 0.8, RAMP[4]],
    [0.9, 0.6, RAMP[5]],
    [0.5, 0.35, RAMP[6]],
  ];
  for (const [w, hMul, color] of layers) {
    const h = height * hMul;
    const rows = Math.max(1, Math.round(h));
    for (let r = 0; r <= rows; r += 1) {
      const u = r / Math.max(1, rows);
      const sway = Math.sin(t * 9 + r * 0.55 + seedIndex) * 0.8 * u;
      const half = w * Math.pow(1 - u, 0.9);
      if (half < 0.3) continue;
      const y = Math.round(y0 - r);
      const x = Math.round(x0 + sway);
      const from = Math.round(x - half);
      const to = Math.round(x + half);
      for (let px2 = from; px2 <= to; px2 += 1) {
        if (r > 1 && bayer(px2, y) > 0.82) continue; // ragged flame edge
        style(ctx, color, emphasis * (1 - u * 0.25));
        ctx.fillRect(px2, y, 1, 1);
      }
    }
  }
}

function drawBurningBody(ctx, project, t, model, feet) {
  const front = frontAt(t);
  drawTargetShadow(ctx, project, feet, t, front);
  const fire = smooth(IGNITE, IGNITE + 0.08, t);
  // surviving pixels: untouched -> browned -> charred -> white-hot seam (upstream order bottom-up)
  let aliveBottom = null;
  let aliveTop = null;
  for (const point of model.pixels) {
    const color = survivorColor(point, t, front);
    if (color === null) continue;
    if (aliveBottom === null || point.y > aliveBottom) aliveBottom = point.y;
    if (aliveTop === null || point.y < aliveTop) aliveTop = point.y;
    style(ctx, color, 1);
    pixel(ctx, point.x, point.y);
  }
  // the seam itself: white-hot band + light leak, flames licking up where the body still exists
  const seam = seamRowAt(model, t);
  if (fire > 0 && front > -0.02 && front < 1.05) {
    const k = 1 - smooth(0.95, 1.05, front);
    rect(ctx, model.bounds.minX - 2, seam, model.bounds.width + 4, 1, RAMP[5], 0.5 * k);
    rect(ctx, model.bounds.minX - 1, seam - 1, model.bounds.width + 2, 1, RAMP[6], 0.35 * k);
    const cx = model.bounds.minX + model.bounds.width / 2;
    glowPx(ctx, cx, seam, 20, RAMP[4], 0.4 * k);
    glowPx(ctx, cx, seam - 2, 8, RAMP[5], 0.3 * k);
    // six flame tongues across the body width; only where a surviving pixel sits just above the seam
    const rowSet = new Set(model.pixels.filter((p) => p.key >= front && p.y <= seam + 1 && p.y >= seam - 3).map((p) => p.x));
    for (let i = 0; i < 7; i += 1) {
      const tx = Math.round(model.bounds.minX - 1 + ((i + 0.5) / 7) * (model.bounds.width + 2));
      let supported = false;
      for (let dx = -2; dx <= 2; dx += 1) if (rowSet.has(tx + dx)) supported = true;
      if (!supported) continue;
      const h = (7 + rand(model.seed, i, 51) * 8) * k * (0.7 + 0.45 * Math.sin(t * 2.6 + i * 13)) * smooth(0, 0.06, front);
      drawFlameTongue(ctx, tx, seam + 1, h, i * 7, t, 0.95 * k);
    }
    // sparks spitting out of the seam
    for (let i = 0; i < 8; i += 1) {
      const at = seam;
      const age = (t * 1.4 + rand(model.seed, i, 53)) % 1;
      const sx = model.bounds.minX + rand(model.seed, i, 57) * model.bounds.width;
      const sy = at - age * 16 + Math.sin(age * 9 + i) * 2;
      px(ctx, sx, sy, age < 0.3 ? WHITE : age < 0.6 ? RAMP[6] : RAMP[4], 1 - age);
    }
  }
  // the ignition spark at the feet
  const ig = t - IGNITE;
  if (ig >= 0 && ig < 0.25) {
    const p = project({ x: feet.x, y: feet.y, z: 0 });
    glowPx(ctx, p.x, p.y, 20, RAMP[5], 0.5 * (1 - ig / 0.25));
    for (let i = 0; i < 10; i += 1) {
      const a = rand(model.seed, i, 61) * TAU;
      const sp = randRange(model.seed, i, 63, 20, 70);
      px(ctx, p.x + Math.cos(a) * sp * ig, p.y + Math.sin(a) * sp * 0.6 * ig - 40 * ig + 60 * ig * ig, i % 2 ? RAMP[6] : WHITE, 1 - ig / 0.25);
    }
  }
  // the motes: every burnt pixel becomes ash/ember/flame/smoke at its own original pixel
  for (const point of model.pixels) {
    if (point.catchT > t) continue;
    const state = moteAt(point, t);
    if (!state || state.alpha <= 0) continue;
    const size = state.size;
    if (size <= 1) {
      px(ctx, state.x, state.y, state.color, state.alpha);
    } else {
      for (let dy = 0; dy < size; dy += 1) for (let dx = 0; dx < size; dx += 1) px(ctx, state.x + dx - 1, state.y + dy - 1, state.color, state.alpha);
    }
    // glowing embers keep a tiny halo
    if (point.kind === "ember" && state.u < 0.6) glowPx(ctx, state.x, state.y, 2.5, RAMP[5], 0.18 * (1 - state.u));
  }
  // rising smoke in the tail (body is gone, the column keeps climbing)
  if (t > IGNITE + BURN * 0.8) {
    const k = smooth(IGNITE + BURN * 0.8, IGNITE + BURN + 0.4, t) * (1 - smooth(CLEAR - 0.4, CLEAR, t));
    if (k > 0) {
      const cx = model.bounds.minX + model.bounds.width / 2;
      for (let i = 0; i < 14; i += 1) {
        const at = rand(model.seed, i, 71);
        const age = ((t - (IGNITE + BURN * 0.8)) / 1.6 + at) % 1;
        const x = cx + Math.sin(age * 5 + i) * (6 + age * 12);
        const y = model.bounds.minY + 4 - age * 46;
        const size = 1 + Math.floor(age * 2.4);
        for (let dy = 0; dy < size; dy += 1) for (let dx = 0; dx < size; dx += 1) px(ctx, x + dx, y + dy, ASH[1], 0.4 * k * (1 - age));
      }
    }
  }
}

/** Fallback (no characterPixels): a fire column + particle burn around the chest anchor, no body takeover. */
function drawFallbackBurn(ctx, project, t, seed, feet, core) {
  const coreP = project(core);
  const fire = smooth(IGNITE, IGNITE + 0.1, t) * (1 - smooth(IGNITE + BURN, IGNITE + BURN + 0.6, t));
  const front = frontAt(t);
  if (fire > 0.02) {
    const h = 30 * (1 - Math.abs(front - 0.5) * 1.4) * fire;
    glowPx(ctx, coreP.x, coreP.y, 20, RAMP[3], 0.4 * fire);
    drawFlameTongue(ctx, coreP.x, coreP.y + 14, Math.max(1, h), 3, t, 0.9 * fire);
  }
  for (let i = 0; i < 90; i += 1) {
    const catchT = IGNITE + BURN * rand(seed, i, 81);
    const age = t - catchT;
    const life = randRange(seed, i, 83, 0.5, 1.3);
    if (age < 0 || age > life) continue;
    const u = age / life;
    const x = coreP.x + randRange(seed, i, 85, -8, 8) + randRange(seed, i, 87, -12, 12) * age;
    const y = coreP.y + randRange(seed, i, 89, -12, 14) - randRange(seed, i, 91, 8, 34) * age;
    px(ctx, x, y, u < 0.25 ? RAMP[6] : u < 0.6 ? RAMP[5] : u < 0.85 ? RAMP[4] : ASH[1], 1 - u);
  }
  const p = project({ x: feet.x, y: feet.y, z: 0 });
  glowPx(ctx, p.x, p.y, 26, RAMP[4], 0.2 * fire);
}

// ---- drawing: the floor (scorch, warm pool, ash fall) --------------------------------------------

function drawFloor(ctx, project, t, seed, feet) {
  const lit = smooth(IGNITE, IGNITE + 0.3, t) * (1 - smooth(CLEAR - 0.7, CLEAR, t));
  // the scorched footprint stays after the body is gone (it is the only thing left at the end)
  const scorch = smooth(IGNITE + BURN * 0.5, IGNITE + BURN + 0.3, t);
  if (scorch > 0) {
    groundDisc(ctx, project, feet, 15, {
      step: 2,
      alphaAt: (u) => 0.42 * scorch * (1 - u * 0.7),
      colorAt: (u, wx, wy) => (rand(seed, Math.round(wx), Math.round(wy), 93) > 0.55 ? "#1c1210" : "#2a1b15"),
    });
    groundDisc(ctx, project, feet, 7, { step: 2, alphaAt: () => 0.42 * scorch, colorAt: () => "#140b08" });
    groundRing(ctx, project, feet, { radius: 11, color: "#3a2720", alpha: 0.35 * scorch, thickness: 1 });
  }
  // warm light pool while it burns
  if (lit > 0) {
    const p = project({ x: feet.x, y: feet.y, z: 0 });
    glowPx(ctx, p.x, p.y, 30, RAMP[4], 0.24 * lit);
    glowPx(ctx, p.x, p.y, 15, RAMP[5], 0.18 * lit);
  }
  // fine ash settling around the footprint as the body disappears
  const settled = smooth(IGNITE, IGNITE + BURN, t);
  if (settled > 0) {
    for (let i = 0; i < 26; i += 1) {
      const a = rand(seed, i, 101) * TAU;
      const r = randRange(seed, i, 103, 4, 16);
      const q = project({ x: feet.x + Math.cos(a) * r, y: feet.y + Math.sin(a) * r * 0.8, z: 0 });
      px(ctx, q.x, q.y, i % 4 ? ASH[1] : ASH[0], 0.5 * settled);
    }
  }
}

/** The world-layer ember column: a handful of z-arc embers rising above the target, sorted by the host. */
function drawEmberColumn(ctx, project, t, seed, feet) {
  if (t < IGNITE || t > CLEAR - 0.05) return;
  for (let i = 0; i < 14; i += 1) {
    const at = IGNITE + rand(seed, i, 111) * BURN;
    const age = t - at;
    if (age < 0) continue;
    const life = randRange(seed, i, 113, 0.8, 1.5);
    if (age > life) continue;
    const a = rand(seed, i, 115) * TAU;
    const r = randRange(seed, i, 117, 2, 13);
    const x = feet.x + Math.cos(a) * r + Math.cos(a) * age * 8;
    const y = feet.y + Math.sin(a) * r * 0.8 + Math.sin(a) * age * 6;
    const z = randRange(seed, i, 119, 2, 12) + randRange(seed, i, 121, 18, 52) * age;
    const p = project({ x, y, z });
    const fade = age > life - 0.3 ? (life - age) / 0.3 : 1;
    px(ctx, p.x, p.y, age < 0.2 ? WHITE : age < 0.6 ? RAMP[6] : RAMP[4], fade);
    if (age < 0.5) glowPx(ctx, p.x, p.y, 2, RAMP[5], 0.25 * fade);
  }
}

// ---- sample contract -----------------------------------------------------------------------------

/**
 * @param {number} t effect-local seconds
 * @param {{seed?:number, facing?:{x:number,y:number}, resolveAnchor?:Function, characterPixels?:Function}} [options]
 * @returns {import("../lib/host.mjs").ObliqueItem[]}
 */
export function frameAt(t, options = {}) {
  const time = clamp(Number.isFinite(t) ? t : 0, 0, CLEAR);
  if (time >= CLEAR) return [];
  const seed = sanitizeSeed(options.seed, defaultSeed);
  const { feet, core } = resolveWorlds(options);
  const model = buildBody({ ...options, seed });
  const groundPoint = { x: feet.x, y: feet.y };
  const items = [];

  // ---- ground layer: floor scorch / warm pool / settling ash (stays after the burn)
  items.push({
    id: "dissolve-burn-floor",
    layer: "ground",
    groundPoint,
    draw(ctx, project) {
      drawFloor(ctx, project, time, seed, feet);
    },
  });

  // ---- the burning target takeover (upstream hides the pawn: actorAlpha = 0)
  if (model) {
    items.push({
      id: "dissolve-burn-body",
      layer: "world",
      replaceActor: "target",
      draw(ctx, project) {
        drawBurningBody(ctx, project, time, model, feet);
      },
    });
  } else {
    items.push({
      id: "dissolve-burn-ember-column",
      layer: "world",
      groundPoint,
      draw(ctx, project) {
        drawFallbackBurn(ctx, project, time, seed, feet, core);
      },
    });
  }

  // ---- world-layer embers with real height (sort against the pillar/target slots)
  items.push({
    id: "dissolve-burn-embers",
    layer: "world",
    groundPoint,
    draw(ctx, project) {
      drawEmberColumn(ctx, project, time, seed, feet);
    },
  });

  return items;
}

/** Side-view original player (vendored pixelfx spawn/dissolve-burn, MIT) for the horizontal reference canvas. */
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

// ---- test/telemetry hooks (not part of the sample interface) -------------------------------------

function reproduceModel(options) {
  const seed = sanitizeSeed(options.seed, defaultSeed);
  return buildBody({ ...options, seed });
}

/** Per-pixel catch key/time table (telemetry: the seam climbs bottom-up). */
function catchTable(options = {}) {
  const model = reproduceModel(options);
  if (!model) return [];
  return model.pixels.map((point) => ({ index: point.index, x: point.x, y: point.y, down: point.down, key: point.key, catchT: point.catchT, kind: point.kind, life: point.life }));
}

/** Surviving / burnt pixel counts and the surviving screen edges at time t. */
function survivalAt(t, options = {}) {
  const model = reproduceModel(options);
  const time = clamp(Number.isFinite(t) ? t : 0, 0, CLEAR);
  const front = frontAt(time);
  if (!model) return { source: "fallback", t: time, front, count: 0, total: 0, minY: null, maxY: null, seamRow: null };
  const pixels = model.pixels.filter((point) => point.key >= front);
  let minY = Infinity;
  let maxY = -Infinity;
  for (const point of pixels) {
    if (point.y < minY) minY = point.y;
    if (point.y > maxY) maxY = point.y;
  }
  return {
    source: model.source,
    t: time,
    front,
    count: pixels.length,
    total: model.pixels.length,
    minY: pixels.length ? minY : null,
    maxY: pixels.length ? maxY : null,
    seamRow: seamRowAt(model, time),
  };
}

/** Mote states at time t (design space); includes the kind so the ash-down / ember-up assertion can run. */
function motesAt(t, options = {}) {
  const model = reproduceModel(options);
  if (!model) return [];
  const time = clamp(Number.isFinite(t) ? t : 0, 0, CLEAR);
  const out = [];
  for (const point of model.pixels) {
    if (point.catchT > time) continue;
    const state = moteAt(point, time);
    if (!state) continue;
    out.push({ index: point.index, kind: point.kind, x: state.x, y: state.y, age: state.age, u: state.u, spawnX: point.x, spawnY: point.y, spawnT: point.catchT, life: point.life, color: state.color, alpha: state.alpha });
  }
  return out;
}

/** Colours the surviving body paints at time t (surviving pixels only; null entry = already burnt). */
function bodyColorsAt(t, options = {}) {
  const model = reproduceModel(options);
  if (!model) return [];
  const time = clamp(Number.isFinite(t) ? t : 0, 0, CLEAR);
  const front = frontAt(time);
  return model.pixels
    .map((point) => {
      const color = survivorColor(point, time, front);
      return color === null ? null : { index: point.index, x: point.x, y: point.y, key: point.key, color };
    })
    .filter(Boolean);
}

export const debug = Object.freeze({
  timeline: Object.freeze({
    duration: CLEAR,
    ignite: IGNITE,
    burn: BURN,
    char: CHAR_SET,
    snapshotTime: SNAPSHOT_T,
  }),
  snapshotTime: SNAPSHOT_T,
  snapshotOf,
  buildBody,
  frontAt,
  catchTimeFor,
  seamRowAt,
  survivorColor,
  moteAt,
  resolveWorlds,
  catchTable,
  survivalAt,
  motesAt,
  bodyColorsAt,
  /** The exact body pixel a given mote spawned from (checks the "one mote per removed pixel" invariant). */
  spawnOf(options = {}) {
    const model = reproduceModel(options);
    if (!model) return [];
    return model.pixels.map((point) => ({ index: point.index, x: point.x, y: point.y, catchT: point.catchT, kind: point.kind, life: point.life }));
  },
});