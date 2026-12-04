// Probe tool for the G10 screen-compat cases: renders one original overlay through runtime/player.js over the
// REAL oblique scene frame and prints the measurements needed to fill in case expectations (coverage, probes,
// composite stats, row/column profiles). Also used to collect acceptance-doc pixel evidence.
//
//   node work/oblique/scene/tools/screen-compat-probe.mjs pixelfx:transitions/blinds --times 0,0.5,1.0
//   node work/oblique/scene/tools/screen-compat-probe.mjs pixelfx:ui/achievement --rows 110 --cols 36
//
// Defaults: real scene sample sword-combo at t=0.56, seed 6, facing east (same fixed scene as the acceptance
// test). Override with --scene-sample/--scene-t/--scene-seed/--facing.

import { pathToFileURL } from "node:url";

import * as compat from "../screen-compat.mjs";
import { createFakeCanvas, installDomStub, lastCompositedImage, hashBuffer } from "../../samples/test/dom-stub.mjs";
import { createSceneHost } from "../../samples/test/scene-support.mjs";
import * as defaultSceneSample from "../../samples/fx/sword-combo.mjs";

const args = process.argv.slice(2);
const option = (name, fallback) => {
  const index = args.findIndex((arg) => arg === `--${name}` || arg.startsWith(`--${name}=`));
  if (index < 0) return fallback;
  const arg = args[index];
  const value = arg.includes("=") ? arg.slice(arg.indexOf("=") + 1) : args[index + 1];
  return value ?? fallback;
};
const numbers = (text) => String(text).split(",").filter((part) => part.trim() !== "").map((part) => Number(part.trim()));

const uid = args.find((arg) => !arg.startsWith("--")) ?? "pixelfx:transitions/blinds";
const caseDef = compat.caseByUid(uid);
const meta = caseDef.meta;
const sceneSampleId = option("scene-sample", "sword-combo");
const sceneT = Number(option("scene-t", "0.56"));
const sceneSeed = Number(option("scene-seed", "6"));
const facingId = option("facing", "e");
const facing = { e: { x: 1, y: 0 }, w: { x: -1, y: 0 }, s: { x: 0, y: 1 }, n: { x: 0, y: -1 }, se: { x: Math.SQRT1_2, y: Math.SQRT1_2 }, sw: { x: -Math.SQRT1_2, y: Math.SQRT1_2 }, ne: { x: Math.SQRT1_2, y: -Math.SQRT1_2 }, nw: { x: -Math.SQRT1_2, y: -Math.SQRT1_2 } }[facingId];
const times = numbers(option("times", "")).length ? numbers(option("times", "")) : [0, meta.duration * 0.25, meta.duration * 0.5, meta.duration * 0.75, meta.duration * 0.95, meta.duration];
const rowX = option("rows", null) === null ? null : Number(option("rows", null));
const colY = option("cols", null) === null ? null : Number(option("cols", null));
const pixelArgs = option("pixels", null); // design-screen coordinates: "160,90;8,8"
const canvasPixelArgs = option("canvas-pixels", null); // native overlay-canvas coordinates: "110,36;0,0"

const sample = sceneSampleId === "sword-combo" ? defaultSceneSample : await import(new URL(`../../samples/fx/${sceneSampleId}.mjs`, import.meta.url).href);
const sceneHost = createSceneHost();
const sceneFrame = sceneHost.render(sample, sceneT, { seed: sceneSeed, facing });
const sceneImage = compat.rasterizeSceneCalls(sceneFrame.ctx.calls, compat.DESIGN);
const sceneHash = compat.hashImage(sceneImage);

const dom = installDomStub();
try {
  const canvas = createFakeCanvas();
  const player = compat.createOverlayPlayer(caseDef, { canvas });
  const placement = compat.overlayAnchorFor(meta, caseDef.anchor);

  console.log(`# case ${uid} (${caseDef.group})`);
  console.log(`# meta name=${meta.name} size=${meta.size.join("x")} origin=${meta.origin.join(",")} duration=${meta.duration} fps=${meta.fps} bg=${meta.bg} loop=${meta.loop}`);
  console.log(`# real scene sample=${sceneSampleId} t=${sceneT} seed=${sceneSeed} facing=${facingId} pixels=${sceneFrame.fills.length} sceneHash=${sceneHash.toString(16)}`);
  console.log(`# overlay anchor=${placement.rule} at (${placement.x},${placement.y}) design; phases=${caseDef.phases.map((p) => `${p.name}:${p.from.toFixed(3)}-${p.to.toFixed(3)}`).join(" | ")}`);

  for (const t of times) {
    compat.seekOverlay(player, t);
    const overlay = lastCompositedImage(canvas);
    if (!overlay) throw new Error(`no overlay frame at t=${t}`);
    const bundle = compat.compositeFrame(sceneImage, overlay, caseDef);
    const box = (() => {
      let minX = Infinity,
        minY = Infinity,
        maxX = -1,
        maxY = -1;
      const data = overlay.data;
      for (let y = 0; y < overlay.height; y += 1)
        for (let x = 0; x < overlay.width; x += 1) {
          if (data[(y * overlay.width + x) * 4 + 3] > 8) {
            if (x < minX) minX = x;
            if (y < minY) minY = y;
            if (x > maxX) maxX = x;
            if (y > maxY) maxY = y;
          }
        }
      return maxX < 0 ? "empty" : `[${minX},${minY}-${maxX},${maxY}]`;
    })();
    const a = bundle.alpha;
    const s = bundle.stats;
    console.log(`\nt=${t.toFixed(4)} phase=${compat.phaseAt(caseDef, t)} overlay=${overlay.width}x${overlay.height} bbox=${box} hash=${hashBuffer(overlay.data).toString(16)}`);
    console.log(
      `  alpha opaque=${a.opaque} (${(a.opaqueRatio * 100).toFixed(1)}%) translucent=${a.translucent} (${(a.translucentRatio * 100).toFixed(1)}%) transparent=${(a.transparentRatio * 100).toFixed(1)}%`,
    );
    console.log(
      `  composite hidden=${(s.hiddenRatio * 100).toFixed(1)}% partial=${(s.partialRatio * 100).toFixed(1)}% sceneVisible=${(s.sceneVisibleRatio * 100).toFixed(1)}% exactScene=${(s.exactSceneRatio * 100).toFixed(1)}%`,
    );
    const grid = [];
    for (const fy of [0.1, 0.5, 0.9]) {
      for (const fx of [0.1, 0.5, 0.9]) {
        const dx = placement.x + Math.floor(placement.width * fx);
        const dy = placement.y + Math.floor(placement.height * fy);
        const pixel = compat.probe(bundle.placed, dx, dy);
        grid.push(`(${dx},${dy})a=${pixel.a}`);
      }
    }
    console.log(`  grid probes ${grid.join(" ")}`);
    if (rowX !== null) {
      const rows = [];
      for (let y = placement.y; y < placement.y + placement.height; y += 1) rows.push(compat.probe(bundle.placed, rowX, y).a);
      console.log(`  row alpha at x=${rowX}: ${rows.join(",")}`);
    }
    if (colY !== null) {
      const cols = [];
      for (let x = placement.x; x < placement.x + placement.width; x += 1) cols.push(compat.probe(bundle.placed, x, colY).a);
      console.log(`  col alpha at y=${colY}: ${cols.join(",")}`);
    }
    if (pixelArgs) {
      const probes = String(pixelArgs)
        .split(";")
        .filter(Boolean)
        .map((pair) => pair.split(",").map(Number));
      console.log(`  design pixel probes ${probes.map(([x, y]) => `(${x},${y})=rgba(${Object.values(compat.probe(bundle.placed, x, y)).filter((_, i) => i >= 2).join(",")})`).join(" ")}`);
    }
    if (canvasPixelArgs) {
      const probes = String(canvasPixelArgs)
        .split(";")
        .filter(Boolean)
        .map((pair) => pair.split(",").map(Number));
      console.log(`  canvas pixel probes ${probes.map(([x, y]) => `(${x},${y})=rgba(${Object.values(compat.probe(overlay, x, y)).filter((_, i) => i >= 2).join(",")})`).join(" ")}`);
    }
  }
  player.stop();
} finally {
  dom.restore();
}