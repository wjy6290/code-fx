// Jeff FX → gallery live player (browser ESM, Canvas2D).
//
// This module is imported by the generated browser entry (gallery/.gen/jeff-entry.js); it must not
// touch the DOM at import time (the same entry is imported by Node during the gallery build).
//
// The entry passes a `jeffApi` object produced from the pinned upstream checkout:
//   {
//     makeJob(effectOrPreset, overrides, opts), // Jeff FX renderer job factory (src/core/renderer.js)
//     presetGroups: [{ category, sourcePath, presets: [presetData, ...] }, ...],
//     presets, modules, license?, repo?, commit?
//   }
// and `makeEntries(jeffApi)` turns the pinned presets into the gallery's uniform player contract
// (see gallery/sources/CONTRACT.md §1).
//
// Upstream: https://github.com/jeffstudio-dev/Jeff-FX-forge (MIT, Copyright (c) 2026 Jeff Studio).
// The palette/seed override plumbing mirrors src/index.js `withOverrides` (MIT); the copy lives in the
// generated entry so this file only contains the browser-side player and metadata mapping.

export const PROJECT_ID = "jeff-fx-forge";

// Upstream preset category → gallery category (CONTRACT.md §4; explicit table, never guessed from names).
export const GALLERY_CATEGORY = {
  wuxia: "moves",
  heavy: "explosions",
  fireworks: "fireworks",
};

// Neutral grey smoke ramp (Jeff FX's built-in "smoke" palette, dark → bright). Smoke keeps a neutral
// tint when the host recolours an effect; main/accent follow the host palette.
export const SMOKE_PALETTE = ["#1a1a24", "#363644", "#5c5c6a", "#8c8c98", "#c2c2ca"];

const HEX6 = /^#[0-9a-fA-F]{6}$/;

function isPalette(value) {
  return Array.isArray(value) && value.length >= 2 && value.every((c) => typeof c === "string" && HEX6.test(c));
}

// 8-step host palette (dark → bright) → Jeff FX `palette_main` / `palette_accent` / `palette_smoke`.
// main = the full ramp; accent = the bright half (e.g. steps 4..7 of an 8-step ramp); smoke = neutral grey.
export function paletteOverrides(palette) {
  if (!isPalette(palette)) return null;
  const main = palette.slice();
  const half = Math.floor(palette.length / 2);
  let accent = palette.slice(Math.min(half, Math.max(palette.length - 2, 0)));
  if (accent.length < 2) accent = palette.slice(-2);
  return {
    palette_main: main,
    palette_accent: accent.slice(),
    palette_smoke: SMOKE_PALETTE.slice(),
  };
}

// Frame weights (durationsFor) → cumulative start time of each frame, in seconds.
function frameStarts(job) {
  const frameCount = job.frameCount;
  const starts = new Float64Array(frameCount);
  let acc = 0;
  for (let i = 0; i < frameCount; i++) {
    starts[i] = acc;
    acc += job.durations[i];
  }
  return { starts, totalSeconds: acc / job.fps };
}

function makePlayer(api, preset, { canvas, seed, palette } = {}) {
  if (!canvas || typeof canvas.getContext !== "function") {
    throw new TypeError("[jeff-fx-forge] create() requires a canvas with getContext()");
  }
  const globals = {};
  if (seed !== undefined && seed !== null) {
    const s = Number(seed);
    if (Number.isFinite(s)) globals.seed = Math.trunc(s);
  }
  const pal = paletteOverrides(palette);
  if (pal) Object.assign(globals, pal);
  const job = api.makeJob(preset, Object.keys(globals).length ? { globals } : undefined);
  const frameCount = job.frameCount;
  const w = job.w;
  const h = job.h;
  if (canvas.width !== w) canvas.width = w;
  if (canvas.height !== h) canvas.height = h;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("[jeff-fx-forge] Canvas2D context is not available");
  const image = ctx.createImageData(w, h);
  const { starts, totalSeconds } = frameStarts(job);
  let lastFrame = -2;
  let disposed = false;

  // t seconds → frame index; -1 = one-shot past the end (draw nothing, leave the last frame to the host).
  function frameIndexAt(t) {
    if (!Number.isFinite(t) || t < 0) t = 0;
    if (job.loop) {
      t = totalSeconds > 0 ? t % totalSeconds : 0;
    } else if (t >= totalSeconds) {
      return -1;
    }
    const u = t * job.fps;
    let lo = 0;
    let hi = frameCount - 1;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (starts[mid] <= u) lo = mid;
      else hi = mid - 1;
    }
    return lo;
  }

  function render(t) {
    if (disposed) return;
    const frame = frameIndexAt(Number(t));
    if (frame < 0 || frame === lastFrame) return;
    const { pixels } = job.frame(frame);
    if (!pixels) return;
    image.data.set(pixels);
    ctx.clearRect(0, 0, w, h);
    ctx.putImageData(image, 0, 0);
    lastFrame = frame;
  }

  function dispose() {
    if (disposed) return;
    disposed = true;
    lastFrame = -2;
  }

  return { render, dispose };
}

function buildTags(preset, jeffCategory) {
  const tags = ["jeff", `jeff:${jeffCategory}`, GALLERY_CATEGORY[jeffCategory], preset.name, preset.name_en];
  tags.push(...(Array.isArray(preset.tags) ? preset.tags : []));
  tags.push(...(Array.isArray(preset.tags_en) ? preset.tags_en : []));
  const seen = new Set();
  const out = [];
  for (const tag of tags) {
    const s = typeof tag === "string" ? tag.trim() : "";
    if (s && !seen.has(s)) {
      seen.add(s);
      out.push(s);
    }
  }
  return out;
}

// Build the gallery entries. Metadata (id/name/category/size/origin/duration/loop/fps/...) is derived
// from the real render job, so the Node build and the browser see exactly the same values.
export function makeEntries(jeffApi) {
  if (!jeffApi || typeof jeffApi.makeJob !== "function") throw new TypeError("[jeff-fx-forge] makeEntries() needs jeffApi.makeJob");
  const groups = Array.isArray(jeffApi.presetGroups) ? jeffApi.presetGroups : [];
  if (!groups.length) throw new Error("[jeff-fx-forge] makeEntries() needs jeffApi.presetGroups");
  const license = jeffApi.license || { id: "MIT", holder: "Jeff Studio" };
  const entries = [];
  const seenIds = new Set();
  for (const group of groups) {
    const jeffCategory = group.category;
    if (!Object.prototype.hasOwnProperty.call(GALLERY_CATEGORY, jeffCategory)) {
      throw new Error(`[jeff-fx-forge] no gallery category mapping for Jeff FX category "${jeffCategory}"`);
    }
    const sourcePath = group.sourcePath;
    for (const preset of group.presets) {
      if (seenIds.has(preset.id)) throw new Error(`[jeff-fx-forge] duplicate preset id: ${preset.id}`);
      seenIds.add(preset.id);
      const job = jeffApi.makeJob(preset, undefined, {});
      const { totalSeconds } = frameStarts(job);
      entries.push({
        id: `${PROJECT_ID}:${preset.id}`,
        sourceId: preset.id,
        name: preset.name,
        nameEn: preset.name_en,
        desc: preset.desc,
        descEn: preset.desc_en,
        category: GALLERY_CATEGORY[jeffCategory],
        tags: buildTags(preset, jeffCategory),
        style: "pixel",
        size: [job.w, job.h],
        origin: [job.origin[0], job.origin[1]],
        duration: totalSeconds,
        loop: !!job.loop,
        fps: job.fps,
        frameCount: job.frameCount,
        frameDurations: Array.from(job.durations, (v) => v),
        sourcePath,
        license,
        capabilities: { seed: true, palette: true },
        create: (options = {}) => makePlayer(jeffApi, preset, options),
      });
    }
  }
  return entries;
}