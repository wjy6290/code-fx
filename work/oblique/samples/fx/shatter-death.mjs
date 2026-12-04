// Sample — pixelfx spawn/shatter-death, rebuilt for the fixed-camera oblique pixel prototype.
//
// Side-view original: pixelfx `src/fx/spawn/shatter-death.js` at 5294518c (vendored byte-identically under
// ../vendor/pixelfx, MIT — see PROVENANCE.md). Beats kept from the original (`act.onBody`, `actorAlpha =
// t < BURST ? 1 : 0`): frost races up the body and seals it in faceted ice, a glint sweeps the shell, cracks
// spread from the chest, then at BURST the shell bursts into its own facets that tumble, bounce and melt away,
// leaving a floor of rime.
//
// Oblique rebuild:
//   * the victim is the built-in `target`. Upstream keeps the stock actor visible until BURST (`actorAlpha` hides
//     it from BURST on), so this sample is a two-phase takeover: **before** BURST there is no `replaceActor` item
//     (the host keeps drawing the target) and the ice encasement is an actor-relative `relativeOrder: +1` layer
//     that seals the sprite from the feet up; **after** BURST one `replaceActor: "target"` world item owns the
//     target depth slot (drawing the vanishing ground shadow) and every facet flies as its own world item with its
//     own ground point, so the shards sort against the pillar/caster instead of being glued to the sprite;
//   * the shattered body model comes from `ctx.characterPixels("target", SNAPSHOT_T)`: the pose is committed at
//     0.4 s (upstream freezes the pose when the ice locks at 0.5 s) and every facet carries the *actual* recorded
//     pixels. Each facet's burst frame starts exactly at its own character pixels: the screen-space burst starts
//     from the committed pixel positions, then a ballistic arc (up with real z, gravity, bounce, rest) drops every
//     shard onto the floor; the z altitude reported by `debug.fragmentsAt` is the host-projection lift of the shard
//     above the ground plane, so "landed" means z == 0 (the same observable the brief's acceptance asks for);
//   * the frost that crawls up the body, the rime spikes, the diagonal glint and the chest cracks are drawn on the
//     front layer over the host sprite (the body stays visible through nothing: they are crisp pixel overlays);
//   * a world-layer vapour/mist column plus the ground frost give the fixed camera real height and depth, and the
//     whole frame is a pure function of (t, seed, facing, resolveAnchor, characterPixels) — shard motion is
//     re-integrated from t = 0 each call, so seeking straight to 2.4 s matches a linear replay.
//
// Fallback (host without `characterPixels`): no body takeover and no facet shards — the floor frost, the burst
// flash and the vapour column carry the effect alone (`debug.snapshotOf(...).source === "fallback"`).

import { TAU, clamp, ease, mixHex, rand, randRange, sanitizeSeed, smooth } from "../lib/math.mjs";
import { bayer, ellipseFill, glowPx, groundRing, pixel, px, style } from "../lib/pixel.mjs";
import { anchorOf } from "../lib/scene.mjs";
import { createSideViewPlayer } from "../lib/refplayer.mjs";
import * as original from "../vendor/pixelfx/src/fx/spawn/shatter-death.js";

export const id = "shatter-death";
export const name = "碎冰之死";
export const referenceEffectId = "pixelfx:spawn/shatter-death";
export const duration = 3.3;
export const loop = false;
export const defaultSeed = 14;
export const description =
  "目标脚底起霜：寒霜沿身体向上封成多面冰壳，斜向流光扫过冰面、胸口裂纹扩开；1.4s 冰壳炸成自身像素大小的碎面，每个碎面带着真实的 z 弧线飞出、弹跳落地后融成地面霜痕。";

export const keyframes = Object.freeze([
  { t: 0.12, label: "寒霜爬升" },
  { t: 0.5, label: "冰壳封死" },
  { t: 0.82, label: "流光扫过" },
  { t: 1.16, label: "胸口裂纹" },
  { t: 1.4, label: "冰壳炸裂" },
  { t: 2.15, label: "碎片落地/融化" },
  { t: 3.1, label: "地面霜痕" },
]);

// ---- timeline (seconds; mirrors the upstream effect) ---------------------------------------------
const LOCK = 0.5; // the ice seals here (upstream LOCK)
const CRACK = 1.05; // cracks start spreading (upstream CRACK)
const BURST = 1.4; // the shell bursts (upstream BURST); from here the host sprite must be replaced
/** The body pose is committed here (upstream freezes the pose while locking, LOCK = 0.5 s). */
const SNAPSHOT_T = 0.4;
const CLEAR = duration;

// ---- palette (upstream pixelfx spawn/shatter-death default palette, MIT) --------------------------
const RAMP = Object.freeze(["#0e1636", "#1a2f66", "#2557a3", "#3488d6", "#5fc0f0", "#a2e6ff", "#dcf8ff", "#ffffff"]);
const WHITE = "#ffffff";
const SHADOW = "#0a0e18";
const FACETS = 16; // upstream uses 22 facet seeds over body + shell; a slightly coarser cut reads better at 320x180
const GRAVITY = 900; // design px/s^2 (upstream `q.vy += 900 * dt`)
const DRAG = 0.5; // upstream `q.vx -= q.vx * 0.5 * dt`
const RESTITUTION = 0.32;
const SKID_DRAG = 9; // extra floor friction once a shard has stopped bouncing
const FLIGHT_DT_LIMIT = 8; // analytic bounce segments are capped (never reached in practice)

const easeInOutSine = (u) => (1 - Math.cos(Math.PI * clamp(u))) / 2;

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
    pixels.push({ x, y, color: typeof point.color === "string" && point.color ? point.color : RAMP[5] });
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

/** Frost line: 1 at the crown (nothing frozen) -> 0 at the feet (fully sealed) as the cold climbs (upstream `level`). */
export const frostLevel = (t) => 1 - ease.outCubic(clamp(t / LOCK));

// ---- the encasement + shard model ----------------------------------------------------------------

/**
 * Build the faceted ice shell and (after BURST) the shard model from the committed body pixels.
 * Pure function of (seed, snapshot): facet seeds are hash picks, every cell keeps the exact pixel it covers.
 */
export function buildModel(options = {}) {
  const snapshot = snapshotOf(options);
  if (!snapshot.pixels.length) return null;
  const seed = sanitizeSeed(options.seed, defaultSeed);
  const { minX, minY, maxX, maxY, width: W, height: H } = snapshot.bounds;
  const bodyCell = new Map(snapshot.pixels.map((point) => [`${point.x},${point.y}`, point.color]));

  // the ice: the body grown by one pixel (but never below the feet), same as upstream's `ice` mask
  const cells = [];
  const cellAt = new Map();
  const addCell = (x, y, own) => {
    if (cellAt.has(`${x},${y}`)) return;
    const cell = { x, y, own, facet: -1, color: RAMP[3], glass: RAMP[3], solid: false, d1: 0, d2: 0 };
    cellAt.set(`${x},${y}`, cell);
    cells.push(cell);
  };
  for (const point of snapshot.pixels) addCell(point.x, point.y, point.color);
  for (const point of snapshot.pixels) {
    const bottom = point.y >= maxY;
    if (bottom) continue; // keep the shell above the feet so the boot line stays readable
    addCell(point.x - 1, point.y, null);
    addCell(point.x + 1, point.y, null);
    addCell(point.x, point.y - 1, null);
    addCell(point.x, point.y + 1, null);
  }

  // facet seeds: hash picks over the body pixels (upstream picks 22 random ice cells)
  const seeds = [];
  for (let i = 0; i < FACETS; i += 1) {
    const point = snapshot.pixels[Math.min(snapshot.pixels.length - 1, Math.floor(rand(seed, i, 101) * snapshot.pixels.length))];
    seeds.push({ x: point.x + 0.5, y: point.y + 0.5 });
  }
  const spanX = Math.max(1, W);
  const spanY = Math.max(1, H);
  for (const cell of cells) {
    let d1 = Infinity;
    let d2 = Infinity;
    let facet = 0;
    seeds.forEach((seedPoint, index) => {
      const d = Math.hypot(cell.x + 0.5 - seedPoint.x, (cell.y + 0.5 - seedPoint.y) * 0.85);
      if (d < d1) {
        d2 = d1;
        d1 = d;
        facet = index;
      } else if (d < d2) d2 = d;
    });
    cell.facet = facet;
    cell.d1 = d1;
    cell.d2 = d2;
    // each facet catches the light by where it faces (up/left bright, down/right deep) — upstream formula
    const seedPoint = seeds[facet];
    const lit = clamp(0.55 + 0.35 * (rand(seed, facet, 41) - 0.5) - 0.5 * ((seedPoint.x - (minX + W / 2)) / spanX) - 0.55 * ((seedPoint.y - (minY + H / 2)) / spanY));
    cell.lit = lit;
    cell.color = cell.own ? mixHex(cell.own, RAMP[4], 0.36) : RAMP[3];
    cell.glass = RAMP[3 + Math.min(2, Math.floor(lit * 3))];
    // seams between facets in the shell, faint where they cross the body (upstream rules)
    if (d2 - d1 < 0.42 && !cell.own) {
      cell.color = lit > 0.5 ? RAMP[6] : RAMP[5];
      cell.solid = true;
    } else if (d2 - d1 < 0.42) {
      cell.color = mixHex(cell.color, RAMP[6], 0.45);
    }
    // lit outer rim top/left, shaded rim bottom/right (upstream)
    if (!cellAt.has(`${cell.x - 1},${cell.y}`) || !cellAt.has(`${cell.x},${cell.y - 1}`)) {
      cell.color = RAMP[6];
      cell.solid = true;
    }
    if (!cellAt.has(`${cell.x + 1},${cell.y}`) || (!cellAt.has(`${cell.x},${cell.y + 1}`) && cell.y < maxY)) {
      cell.color = RAMP[3];
      cell.solid = true;
    }
  }

  // rime spikes: pushed-out crystals on the shoulders/head and around the feet (upstream `spikes`)
  const spikes = [];
  for (let i = 0; i < 7; i += 1) {
    const x = Math.round(minX + randRange(seed, i, 103, 2, W - 3));
    let y = Math.round(minY + randRange(seed, i, 107, 2, H - 4));
    let guard = 0;
    while (guard < H && !cellAt.has(`${x},${y}`) && guard < 8) {
      y += 1;
      guard += 1;
    }
    guard = 0;
    while (guard < H && cellAt.has(`${x},${y - 1}`)) {
      y -= 1;
      guard += 1;
    }
    if (!cellAt.has(`${x},${y}`)) continue;
    spikes.push({ x: x + 0.5, base: y + 1, h: randRange(seed, i, 109, 3, 6), w: randRange(seed, i, 111, 2.5, 3.5), lean: randRange(seed, i, 113, -2.5, 2.5), at: LOCK + randRange(seed, i, 117, -0.02, 0.08) });
  }
  for (const side of [-1, 1]) {
    for (let i = 0; i < 2; i += 1) {
      const h = i ? randRange(seed, side + 3, 119, 5, 7) : randRange(seed, side + 5, 121, 8, 11);
      spikes.push({ x: minX + W / 2 + side * (i ? randRange(seed, side + 7, 123, 9, 12) : randRange(seed, side + 9, 125, 5, 8)), base: maxY + 1, h, w: i ? 3.5 : 4.5, lean: side * h * randRange(seed, side + 11, 127, 0.25, 0.45), at: randRange(seed, side + 13, 129, 0.08, 0.2) });
    }
  }

  // cracks: ragged walks from the chest through the ice (upstream `cracks`)
  const impactX = Math.round(minX + W * 0.48);
  const impactY = Math.round(minY + H * 0.42);
  const cracks = [];
  let walkSalt = 0;
  const walk = (startX, startY, angle, length) => {
    const points = [[startX, startY]];
    let x = startX;
    let y = startY;
    let a = angle;
    for (let step = 0; step < length; step += 1) {
      walkSalt += 1;
      a += rand(seed, walkSalt, 131) - 0.5;
      x += Math.cos(a) * randRange(seed, walkSalt, 133, 1.4, 2.4);
      y += Math.sin(a) * randRange(seed, walkSalt, 135, 1.4, 2.4);
      if (!cellAt.has(`${Math.round(x)},${Math.round(y)}`) || points.length > 26) break;
      points.push([x, y]);
    }
    cracks.push(points);
  };
  for (let i = 0; i < 7; i += 1) walk(impactX, impactY, (i / 7) * TAU + randRange(seed, i, 137, -0.3, 0.3), 18);

  // shards: one per facet, carrying that facet's own pixels (upstream `shatter()`)
  const groups = new Map();
  for (const cell of cells) {
    if (!groups.has(cell.facet)) groups.set(cell.facet, []);
    groups.get(cell.facet).push(cell);
  }
  const facets = [];
  for (const [facetId, members] of [...groups.entries()].sort((a, b) => a[0] - b[0])) {
    let cx = 0;
    let cy = 0;
    for (const cell of members) {
      cx += cell.x + 0.5;
      cy += cell.y + 0.5;
    }
    cx /= members.length;
    cy /= members.length;
    // the burst frame must start exactly on the committed character pixels: anchor the facet on the integer
    // pixel centroid and keep every member pixel as an integer offset from it
    const spawnX = Math.round(cx);
    const spawnY = Math.round(cy);
    const pixels = members.map((cell, index) => ({
      index,
      ox: cell.x - spawnX,
      oy: cell.y - spawnY,
      red: Math.round(cell.x),
      green: Math.round(cell.y),
      color: cell.solid ? cell.color : mixHex(cell.color, cell.glass, 0.3),
    }));
    const radius = Math.max(...members.map((cell) => Math.hypot(cell.x - spawnX, cell.y - spawnY))) + 1;
    const index = facets.length;
    const dx = cx - impactX;
    const dy = cy - impactY;
    const d = Math.hypot(dx, dy) || 1;
    const speed = randRange(seed, index, 141, 20, 45);
    const life = randRange(seed, index, 143, 1.3, 1.85);
    facets.push({
      id: facetId,
      index,
      cx: spawnX,
      cy: spawnY,
      r: radius,
      pixels,
      // burst frame starts exactly at the committed centroid; the ballistic arc drops it to the floor
      vx: (dx / d) * speed + randRange(seed, index, 145, -9, 9),
      vy: (dy / d) * speed * 0.5 - randRange(seed, index, 147, 90, 170),
      wy: randRange(seed, index, 149, -7, 7), // small world-depth spread for the depth sort
      life,
      max: life,
      hot: rand(seed, index, 151) < 0.5,
    });
  }

  return {
    source: snapshot.source,
    actorId: snapshot.actorId,
    snapshotTime: SNAPSHOT_T,
    bounds: snapshot.bounds,
    seed,
    cells,
    cellKeys: cellAt,
    bodyCell,
    spikes,
    cracks,
    impact: { x: impactX, y: impactY },
    facets,
    hasFragments: true,
  };
}

// ---- screen-space shard flight (analytic segments, bounce + skid + rest) -------------------------

/**
 * Where one shard is at `age` seconds after BURST. The vertical channel is a design-space ballistic arc
 * (v0 up, gravity 900 px/s^2), bouncing with restitution 0.32 and skidding to rest at the fragment's ground row;
 * the horizontal channel is exponential drag (`vx -= vx*0.5*dt`). `groundPx` is the projected ground point of the
 * shard's world anchor; `liftScale` is |design px per world z| from the host projection, used to report the real
 * altitude above the floor (z == 0 once the shard has landed).
 */
export function shardState(facet, age, groundPx, liftScale) {
  const scale = Number.isFinite(liftScale) && liftScale > 1e-6 ? liftScale : 0.85;
  let x = facet.cx;
  let y = facet.cy;
  let vx = facet.vx;
  let vy = facet.vy;
  let remaining = Math.max(0, age);
  let bounces = 0;
  let rest = false;
  for (let guard = 0; guard < FLIGHT_DT_LIMIT; guard += 1) {
    if (remaining <= 0) break;
    // next floor hit: y + vy*t + 0.5*G*t^2 = ground
    const a = 0.5 * GRAVITY;
    const b = vy;
    const c = y - groundPx.y;
    const discriminant = b * b - 4 * a * c;
    let hit = Infinity;
    if (discriminant >= 0) {
      const root = Math.sqrt(discriminant);
      const t1 = (-b - root) / (2 * a);
      const t2 = (-b + root) / (2 * a);
      for (const candidate of [t1, t2]) if (candidate > 1e-9 && candidate < hit) hit = candidate;
    }
    if (!(hit < remaining)) {
      // free flight for the rest of the age
      const decay = 1 - Math.exp(-DRAG * remaining);
      x += vx * (decay / DRAG);
      vx *= Math.exp(-DRAG * remaining);
      y += vy * remaining + a * remaining * remaining;
      vy += GRAVITY * remaining;
      remaining = 0;
      break;
    }
    const decay = 1 - Math.exp(-DRAG * hit);
    x += vx * (decay / DRAG);
    vx *= Math.exp(-DRAG * hit);
    y = groundPx.y;
    vy += GRAVITY * hit;
    remaining -= hit;
    bounces += 1;
    if (vy > 90) {
      vy = -vy * RESTITUTION;
      vx *= 0.65;
    } else if (Math.abs(vx) > 12) {
      vy = 0;
      vx *= 0.9;
      // skid along the floor with much stronger friction, then rest
      const skid = 1 - Math.exp(-SKID_DRAG * remaining);
      x += vx * (skid / SKID_DRAG);
      vx *= Math.exp(-SKID_DRAG * remaining);
      y = groundPx.y;
      remaining = 0;
      break;
    } else {
      rest = true;
      vx = 0;
      vy = 0;
      remaining = 0;
      break;
    }
  }
  const z = (groundPx.y - y) / scale;
  return { x, y, vx, vy, rest, bounces, landed: y >= groundPx.y - 0.02, z: z > 0 ? z : 0 };
}

/** Projection information derived from the host's own `project` (no projection constants are duplicated here). */
function projectionInfo(project, feetWorld) {
  const origin = project({ x: 0, y: 0, z: 0 });
  const xScale = Math.abs(project({ x: 1, y: 0, z: 0 }).x - origin.x) || 1;
  const depth = Math.abs(project({ x: 0, y: 1, z: 0 }).y - origin.y) || 0.55;
  const lift = Math.abs(project({ x: 0, y: 0, z: 1 }).y - origin.y) || 0.85;
  const feet = project(feetWorld);
  return { xScale, depth, lift, feet };
}

// ---- drawing: the ice encasement (front layer over the live host sprite) --------------------------

function drawCrystal(ctx, x, baseY, height, halfWidth, lean, cold, alpha = 1) {
  const rows = Math.max(1, Math.round(height));
  for (let row = 0; row <= rows; row += 1) {
    const u = row / rows;
    const half = halfWidth * Math.pow(1 - u, 0.85);
    if (half < 0.3) continue;
    const cx = Math.round(x + lean * u);
    const y = Math.round(baseY - row);
    const color = row === 0 ? RAMP[0] : u > 0.8 ? cold[6] : u > 0.45 ? cold[5] : cold[3];
    for (let dx = -Math.round(half); dx <= Math.round(half); dx += 1) {
      if (row > 1 && bayer(cx + dx, y) > 0.86) continue;
      px(ctx, cx + dx, y, color, alpha);
    }
  }
}

function drawIceShell(ctx, model, t, seed) {
  const level = frostLevel(t) * Math.max(1, model.bounds.height - 1);
  const shake = t > CRACK ? (Math.floor(t * 50) % 2 ? 1 : -1) * (t > BURST - 0.15 ? 1 : 0.5) : 0;
  const glint = t > LOCK ? ((t - LOCK) * 0.9) % 1.6 : -1;
  const frozenRow = Math.floor(model.bounds.minY + level - model.bounds.minY);
  const inBody = model.bodyCell;
  const { minX, minY, maxY, width, height } = model.bounds;

  // the sealed ice: every shell cell below the frost line
  const has = (x, y) => model.cellKeys.has(`${x},${y}`);
  for (const cell of model.cells) {
    const local = cell.y - minY;
    if (local < frozenRow) continue;
    let color = cell.color;
    if (local === frozenRow && t < LOCK) color = rand(cell.x, 5) < 0.6 ? WHITE : RAMP[6];
    else if (t >= LOCK && t < LOCK + 0.05) color = WHITE;
    // a diagonal glint runs across the sealed ice
    const g = Math.abs((cell.x - minX + (maxY - cell.y) * 0.6) / Math.max(1, width + height * 0.6) - glint);
    if (glint >= 0 && glint <= 1) {
      if (g < 0.035) color = WHITE;
      else if (g < 0.07 && color !== RAMP[3]) color = RAMP[6];
    }
    style(ctx, color, 1);
    pixel(ctx, cell.x + shake, cell.y);
    if (!cell.solid && color === cell.color) px(ctx, cell.x + shake, cell.y, mixHex(cell.color, cell.glass, 0.3), 0.3);
  }
  // dark rim that holds the ice together against the floor and the dark
  for (const cell of model.cells) {
    const local = cell.y - minY;
    if (local < frozenRow - 1) continue;
    if (!has(cell.x, cell.y)) continue;
    const below = has(cell.x, cell.y + 1) && cell.y + 1 >= minY + frozenRow;
    if (!has(cell.x - 1, cell.y) || !has(cell.x + 1, cell.y) || !has(cell.x, cell.y - 1) || (!has(cell.x, cell.y + 1) && cell.y < maxY && below)) {
      style(ctx, RAMP[0], 1);
      pixel(ctx, cell.x + shake, cell.y + 1);
    }
  }
  // the white rime edge rides the frost line while it climbs
  if (t < LOCK) {
    const row = minY + frozenRow;
    for (let x = minX - 1; x <= minX + width; x += 1) {
      if (rand(x, 7) > 0.55) continue;
      px(ctx, x + shake, row, rand(x, 9) < 0.5 ? WHITE : RAMP[6], 1);
    }
    // cold vapour rolls off the feet while it freezes
    for (let i = 0; i < 5; i += 1) {
      const age = (t * 1.6 + rand(seed, i, 153)) % 1;
      px(ctx, minX + width * rand(seed, i, 155) + Math.sin(age * 6 + i) * 3, maxY - 2 - age * 10, RAMP[6], 0.5 * (1 - age));
    }
  }
  // spikes pop out one by one
  for (const spike of model.spikes) {
    const grow = ease.outBack(clamp((t - spike.at) / 0.12), 2.4);
    if (grow > 0) drawCrystal(ctx, spike.x + shake, spike.base, spike.h * grow, spike.w, spike.lean * grow, RAMP, 1);
  }
  // cracks spread from the chest, the newest points white-hot
  if (t >= CRACK) {
    const k = clamp((t - CRACK) / 0.25);
    for (const points of model.cracks) {
      const count = Math.floor(points.length * k);
      for (let i = 0; i < count; i += 1) {
        const [x, y] = points[i];
        const fresh = i > count - 3 && t - CRACK < 0.3;
        px(ctx, Math.round(x) + shake, Math.round(y), fresh ? WHITE : RAMP[7]);
        if (!fresh) px(ctx, Math.round(x) + shake, Math.round(y) + 1, RAMP[1]);
      }
    }
    // splinters flicked off the cracks
    for (let i = 0; i < 5; i += 1) {
      const age = (t - CRACK) * 3 + rand(seed, i, 157) * 0.4;
      if (age > 1) continue;
      const a = rand(seed, i, 159) * TAU;
      const sp = randRange(seed, i, 161, 60, 150);
      px(ctx, model.impact.x + Math.cos(a) * sp * age, model.impact.y + Math.sin(a) * sp * age * 0.6 - 60 * age + 40 * age * age, RAMP[6], 1 - age);
    }
  }
  // cold light from the ice and a white flash as it seals
  const cx = minX + width / 2;
  glowPx(ctx, cx + shake, minY + height / 2, 24, RAMP[4], 0.16 * smooth(0, LOCK, t));
  if (t > LOCK && t < LOCK + 0.18) {
    const fade = 1 - (t - LOCK) / 0.18;
    glowPx(ctx, cx + shake, minY + height * 0.3, 30, RAMP[5], 0.5 * fade);
    glowPx(ctx, cx + shake, minY + height * 0.3, 12, WHITE, 0.4 * fade);
  }
  // a cold breath that darkens the living body above the frost line very slightly
  if (t < LOCK) {
    for (const [key, bodyColor] of inBody) {
      const comma = key.indexOf(",");
      const y = Number(key.slice(comma + 1));
      if (y - minY < frozenRow - 2) continue;
      if (rand(Number(key.slice(0, comma)), y, 163) < 0.35) px(ctx, Number(key.slice(0, comma)) + shake, y, mixHex(bodyColor, RAMP[4], 0.3), 0.35);
    }
  }
}

// ---- drawing: the shard burst + shadow ------------------------------------------------------------

function drawShadowOnly(ctx, project, t, feetWorld) {
  const fade = 1 - smooth(BURST + 0.6, BURST + 1.3, t);
  if (fade <= 0.02) return;
  const p = project({ x: feetWorld.x, y: feetWorld.y, z: 0 });
  ellipseFill(ctx, p.x, p.y, 8, 4, SHADOW, 0.5 * fade);
  ellipseFill(ctx, p.x, p.y, 5, 2, SHADOW, 0.3 * fade);
}

function drawShard(ctx, project, t, facet, feetWorld, liftScale, groundCache) {
  const age = t - BURST;
  if (age < 0) return;
  const remaining = facet.max - age;
  if (remaining <= 0) return;
  const groundPx = groundCache(facet);
  const state = shardState(facet, age, groundPx, liftScale);
  const fade = remaining < 0.5 ? remaining / 0.5 : 1;
  // melting pieces lose pixels at random rather than dithering away (upstream)
  const melt = age > facet.max - 0.5 ? (facet.max - age) / 0.5 : 1;
  for (const point of facet.pixels) {
    const skip = melt < 1 && rand(facet.index, point.index, 167) > melt;
    if (skip) continue;
    const x = state.x + point.ox;
    const y = state.y + point.oy;
    if (age < 0.05) px(ctx, x, y, WHITE, 1);
    else px(ctx, x, y, point.color, fade);
  }
  if (facet.r > 6 && state.z > 1) glowPx(ctx, state.x, state.y, 5, RAMP[5], 0.16 * fade);
  // a white-hot spark trails the bigger pieces while they are airborne
  if (facet.r > 7 && age < 0.4) sparklePx(ctx, state.x, state.y, 2, WHITE, RAMP[6], 0.5 * (1 - age / 0.4));
}

function drawBurstFlash(ctx, project, t, model, feetWorld) {
  if (t < BURST) return;
  const age = t - BURST;
  const k = clamp(1 - age / 0.3);
  if (k <= 0.02) return;
  const { minX, minY, width, height } = model.bounds;
  const cx = minX + width / 2;
  const cy = minY + height * 0.45;
  glowPx(ctx, cx, cy, 22, RAMP[5], 0.6 * k);
  glowPx(ctx, cx, cy, 9, WHITE, 0.5 * k);
  sparklePx(ctx, cx, cy - 3, Math.max(1, Math.round(6 * k)), WHITE, RAMP[4], 0.8 * k);
  // shard bits thrown off the shell (2-frame streaks)
  for (let i = 0; i < 26; i += 1) {
    const life = randRange(model.seed, i, 171, 0.24, 0.5);
    if (age > life) continue;
    const angle = rand(model.seed, i, 173) * TAU;
    const speed = randRange(model.seed, i, 175, 40, 110);
    const x = cx + Math.cos(angle) * speed * age;
    const y = cy + Math.sin(angle) * speed * 0.7 * age - 25 * age + 220 * age * age;
    px(ctx, x, y, age / life < 0.4 ? WHITE : age / life < 0.75 ? RAMP[6] : RAMP[5], 1 - age / life);
  }
}

function sparklePx(ctx, x, y, size, core, tip, alpha) {
  const S = Math.max(0, Math.round(size));
  style(ctx, tip, alpha);
  if (S >= 1) {
    ctx.fillRect(Math.round(x) - S, Math.round(y), 1, 1);
    ctx.fillRect(Math.round(x) + S, Math.round(y), 1, 1);
    ctx.fillRect(Math.round(x), Math.round(y) - S, 1, 1);
    ctx.fillRect(Math.round(x), Math.round(y) + S, 1, 1);
  }
  style(ctx, core, alpha);
  ctx.fillRect(Math.round(x), Math.round(y), 1, 1);
}

/** The world-layer vapour column: a handful of z-arc puffs rising off the shattered shell (real world z). */
function drawMist(ctx, project, t, seed, feetWorld) {
  if (t < BURST) return;
  const age = t - BURST;
  for (let i = 0; i < 16; i += 1) {
    const delay = rand(seed, i, 181) * 0.5;
    const at = age - delay;
    if (at < 0) continue;
    const life = randRange(seed, i, 183, 0.9, 1.7);
    if (at > life) continue;
    const u = at / life;
    const angle = rand(seed, i, 185) * TAU;
    const radius = randRange(seed, i, 187, 2, 12) + u * 10;
    const x = feetWorld.x + Math.cos(angle) * radius;
    const y = feetWorld.y + Math.sin(angle) * radius * 0.8;
    const z = randRange(seed, i, 189, 2, 10) + u * randRange(seed, i, 191, 20, 42);
    const p = project({ x, y, z });
    const fade = (1 - u) * (u < 0.2 ? u / 0.2 : 1);
    px(ctx, p.x, p.y, u < 0.35 ? RAMP[6] : RAMP[5], 0.55 * fade);
    if (i % 3 === 0) px(ctx, p.x + 1, p.y, RAMP[4], 0.35 * fade);
  }
}

/** Impact shock ring on the floor + the cold pool that lingers. */
function drawFrostFloor(ctx, project, t, seed, feetWorld, model) {
  const { feet } = projectionInfo(project, feetWorld);
  // the frost patch spreads from the feet while the ice locks, and melts away after the burst
  const spread = smooth(0.1, LOCK, t);
  const melt = 1 - smooth(BURST + 0.6, BURST + 1.55, t);
  const k = spread * (0.35 + 0.65 * melt);
  const reach = 6 + 12 * smooth(0, LOCK + 0.3, t);
  if (k > 0.02) {
    for (let x = Math.floor(-reach); x <= Math.ceil(reach); x += 1) {
      const h = rand(seed, x, 17);
      const edge = 1 - Math.abs(x) / (reach + 1);
      if (edge <= 0) continue;
      if (h < 0.3) px(ctx, feet.x + x, feet.y, WHITE, k * Math.min(1, edge * 2));
      if (h < 0.5) px(ctx, feet.x + x, feet.y + 1, RAMP[5], k * edge);
      if (h < 0.35 && edge > 0.3) px(ctx, feet.x + x, feet.y - 1, RAMP[6], k * edge);
    }
  }
  if (k > 0.02) glowPx(ctx, feet.x, feet.y - 2, 26, RAMP[4], 0.22 * k);
  // the burst shock ring
  const ringK = (t - BURST) / 0.45;
  if (ringK > 0 && ringK < 1) {
    const radius = 5 + 24 * ease.outCubic(ringK);
    groundRing(ctx, project, feetWorld, { radius, color: ringK < 0.4 ? WHITE : RAMP[5], alpha: 1.05 - ringK, thickness: Math.max(1, 2 * (1 - ringK)) });
  }
  // rime left where the pieces hit the floor: sparse frost clusters around the landing spots
  const rimeK = clamp((t - BURST - 0.25) / 0.2) * (0.9 - 0.55 * smooth(CLEAR - 0.75, CLEAR, t));
  if (model && rimeK > 0) {
    for (const facet of model.facets) {
      const groundPx = { x: facet.cx, y: feet.y + facet.wy * 0.55 };
      const state = shardState(facet, Math.min(2.4, facet.max), groundPx, 0.85);
      const hx = clamp(state.x, feet.x - 16, feet.x + 16);
      const w = Math.max(1, Math.round(facet.r * 0.3));
      for (let dx = -w; dx <= w; dx += 1) {
        const x = Math.round(hx) + dx;
        const h = rand(seed, x, 23);
        if (h < 0.45) continue;
        const row = h > 0.82 ? feet.y + 2 : h > 0.6 ? feet.y + 1 : feet.y;
        px(ctx, x, row, h > 0.75 ? WHITE : RAMP[6], rimeK * 0.7);
      }
    }
  }
  // after everything is gone a last few cold sparks still settle
  const tailK = clamp((t - (CLEAR - 0.6)) / 0.3) * (1 - smooth(CLEAR - 0.08, CLEAR, t));
  if (tailK > 0) {
    for (let i = 0; i < 8; i += 1) {
      const x = feet.x + randRange(seed, i, 193, -14, 14);
      const y = feet.y + randRange(seed, i, 195, -4, 4);
      px(ctx, x, y, i % 3 ? RAMP[5] : WHITE, Math.max(0.12, 0.6 * tailK));
    }
  }
}

/** Fallback (no characterPixels): the burst as a pure particle shower around the target chest. */
function drawFallbackBurst(ctx, project, t, seed, feetWorld) {
  const p = project(feetWorld);
  const k = t < BURST ? 0 : clamp(1 - (t - BURST) / 0.6);
  if (k > 0.02) {
    glowPx(ctx, p.x, p.y - 12, 30, RAMP[5], 0.5 * k);
    glowPx(ctx, p.x, p.y - 12, 14, WHITE, 0.3 * k);
  }
  const front = clamp((t - 0.1) / (BURST + 0.3));
  for (let i = 0; i < 70; i += 1) {
    const start = 0.15 + rand(seed, i, 201) * (BURST - 0.1);
    const age = t - start;
    const life = randRange(seed, i, 203, 0.4, 1.2);
    if (age < 0 || age > life) continue;
    const angle = rand(seed, i, 205) * TAU;
    const speed = randRange(seed, i, 207, 10, 50);
    const x = p.x + Math.cos(angle) * speed * age;
    const y = p.y - 12 + Math.sin(angle) * speed * 0.7 * age - 30 * age + 70 * age * age;
    const u = age / life;
    px(ctx, x, y, u < 0.3 ? WHITE : u < 0.7 ? RAMP[6] : RAMP[5], 1 - u);
  }
  if (front > 0 && front < 1) {
    groundRing(ctx, project, feetWorld, { radius: 6 + 26 * ease.outCubic(front), color: RAMP[5], alpha: 1.05 - front, thickness: Math.max(1, 3 * (1 - front)) });
  }
}

// ---- target anchors ------------------------------------------------------------------------------

export function resolveWorlds(options = {}) {
  const resolveAnchor = options.resolveAnchor;
  const fallbackFeet = { x: 82, y: -30, z: 0 };
  const feet = anchorOf(resolveAnchor, "target", "feet", SNAPSHOT_T, fallbackFeet);
  const hit = anchorOf(resolveAnchor, "target", "hit", SNAPSHOT_T, { x: feet.x, y: feet.y, z: 13 });
  return { feet, hit };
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
  const { feet } = resolveWorlds(options);
  const model = buildModel({ characterPixels: options.characterPixels, seed });
  const groundPoint = { x: feet.x, y: feet.y };
  const items = [];

  // ---- ground layer: the frost patch / shock ring / rime left by the shards -------------------------
  items.push({
    id: "shatter-death-frost",
    layer: "ground",
    groundPoint,
    draw(ctx, project) {
      drawFrostFloor(ctx, project, time, seed, feet, model);
    },
  });

  if (time < BURST) {
    // ---- while the stock sprite is still visible: the ice seals the body from the feet up -------------
    if (model) {
      items.push({
        id: "shatter-death-ice",
        layer: "world",
        actor: "target",
        relativeOrder: 1,
        draw(ctx) {
          drawIceShell(ctx, model, time, seed);
        },
      });
    } else {
      items.push({
        id: "shatter-death-ice-fallback",
        layer: "world",
        groundPoint,
        draw(ctx, project) {
          drawFallbackBurst(ctx, project, Math.min(time, BURST), seed, feet);
        },
      });
    }
  } else if (model) {
    // ---- from BURST on the host stops drawing the target: this item owns its depth slot ---------------
    items.push({
      id: "shatter-death-body",
      layer: "world",
      replaceActor: "target",
      draw(ctx, project) {
        drawShadowOnly(ctx, project, time, feet);
      },
    });
    // ---- every facet is its own world item with its own ground point (real depth sort by the host) ----
    items.push({
      id: "shatter-death-burst",
      layer: "world",
      groundPoint,
      draw(ctx, project) {
        drawBurstFlash(ctx, project, time, model, feet);
      },
    });
    for (const facet of model.facets) {
      items.push({
        id: `shatter-death-shard-${facet.id}`,
        layer: "world",
        groundPoint: { x: feet.x, y: feet.y + facet.wy },
        draw(ctx, project) {
          const info = projectionInfo(project, feet);
          const groundPx = project({ x: feet.x, y: feet.y + facet.wy, z: 0 });
          drawShard(ctx, project, time, facet, feet, info.lift, () => groundPx);
        },
      });
    }
  } else {
    // ---- legacy host: no body pixels -> a pure particle burst, the sprite is left to the host ---------
    items.push({
      id: "shatter-death-burst-fallback",
      layer: "world",
      groundPoint,
      draw(ctx, project) {
        drawFallbackBurst(ctx, project, time, seed, feet);
      },
    });
  }

  // ---- world-layer mist with real z (sorted against the pillar/caster instead of glued to the sprite) --
  items.push({
    id: "shatter-death-mist",
    layer: "world",
    groundPoint,
    draw(ctx, project) {
      drawMist(ctx, project, time, seed, feet);
    },
  });

  return items;
}

/** Side-view original player (vendored pixelfx spawn/shatter-death, MIT) for the horizontal reference canvas. */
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
  return buildModel({ ...options, seed });
}

/** Frost-line progress in body rows [0..1] at time t (1 = nothing frozen, 0 = sealed). */
function frostRowAt(t, options = {}) {
  const model = reproduceModel(options);
  if (!model) return { source: "fallback", level: frostLevel(clamp(t, 0, CLEAR)), frozenRow: null };
  const level = frostLevel(clamp(t, 0, CLEAR));
  return {
    source: model.source,
    level,
    frozenRow: Math.round(model.bounds.minY + level * Math.max(1, model.bounds.height - 1)),
    minY: model.bounds.minY,
    maxY: model.bounds.maxY,
  };
}

/** Design-pixel fills the ice encasement paints at t (needs the host projection for nothing; screen space). */
function icePaintAt(t, options = {}) {
  const model = reproduceModel(options);
  if (!model) return [];
  const calls = [];
  const ctx = {
    fillStyle: "#000000",
    globalAlpha: 1,
    globalCompositeOperation: "source-over",
    fillRect(x, y, w, h) {
      calls.push({ x, y, w, h, color: this.fillStyle, alpha: this.globalAlpha });
    },
  };
  drawIceShell(ctx, model, clamp(t, 0, CLEAR), model.seed);
  return calls;
}

/**
 * The shard model at time t: screen position/altitude/photometric state of every facet. `project` is the host
 * projection (the shards keep their metrics in design space; z is derived from the host's own height scale).
 */
function fragmentsAt(t, options = {}, project) {
  const model = reproduceModel(options);
  if (!model || typeof project !== "function") return [];
  const { feet } = resolveWorlds(options);
  const info = projectionInfo(project, feet);
  const time = clamp(t, 0, CLEAR);
  return model.facets.map((facet) => {
    const groundPx = project({ x: feet.x, y: feet.y + facet.wy, z: 0 });
    const state = time >= BURST ? shardState(facet, time - BURST, groundPx, info.lift) : null;
    return {
      id: facet.id,
      index: facet.index,
      pixels: facet.pixels.length,
      wy: facet.wy,
      groundPoint: { x: feet.x, y: feet.y + facet.wy },
      groundPx: { x: groundPx.x, y: groundPx.y },
      spawnPx: { x: facet.cx, y: facet.cy },
      spawnZ: facet.cy < groundPx.y ? (groundPx.y - facet.cy) / info.lift : 0,
      x: state ? state.x : facet.cx,
      y: state ? state.y : facet.cy,
      z: state ? state.z : 0,
      rest: state ? state.rest : false,
      landed: state ? state.landed : false,
      age: time - BURST,
      life: facet.max,
      alive: time >= BURST && time - BURST < facet.max,
    };
  });
}

/** Every shard pixel painted at t (screen x/y/colour/alpha) — proves the burst starts at the body pixels. */
function fragmentPaintAt(t, options = {}, project) {
  const model = reproduceModel(options);
  if (!model || typeof project !== "function") return [];
  const { feet } = resolveWorlds(options);
  const info = projectionInfo(project, feet);
  const time = clamp(t, 0, CLEAR);
  const out = [];
  for (const facet of model.facets) {
    const age = time - BURST;
    if (age < 0 || age > facet.max) continue;
    const groundPx = project({ x: feet.x, y: feet.y + facet.wy, z: 0 });
    const state = shardState(facet, age, groundPx, info.lift);
    for (const point of facet.pixels) {
      out.push({ facetId: facet.id, red: point.red, green: point.green, x: state.x + point.ox, y: state.y + point.oy, color: point.color, z: state.z });
    }
  }
  return out;
}

export const debug = Object.freeze({
  timeline: Object.freeze({
    duration: CLEAR,
    lock: LOCK,
    crack: CRACK,
    burst: BURST,
    snapshotTime: SNAPSHOT_T,
    facets: FACETS,
  }),
  snapshotTime: SNAPSHOT_T,
  frostLevel,
  snapshotOf,
  buildModel,
  resolveWorlds,
  frostRowAt,
  icePaintAt,
  fragmentsAt,
  fragmentPaintAt,
  shardState,
  /** Number of crack segments painted at t (0 before CRACK). */
  crackCountAt(t, options = {}) {
    const model = reproduceModel(options);
    if (!model) return 0;
    const time = clamp(t, 0, CLEAR);
    if (time < CRACK) return 0;
    const k = clamp((time - CRACK) / 0.25);
    return model.cracks.reduce((sum, points) => sum + Math.floor(points.length * k), 0);
  },
});