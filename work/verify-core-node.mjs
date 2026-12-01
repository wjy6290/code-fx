import { performance } from "node:perf_hooks";
import { createFrame, clearFrame, createFx, composite } from "../references/pixelfx/src/core/index.js";
import * as frostNova from "../references/pixelfx/src/fx/ice/frost-nova.js";
import * as torch from "../references/pixelfx/src/fx/fire/torch.js";
import * as slash from "../references/pixelfx/src/fx/melee/sword-slash.js";

const out = [];
for (const [name, mod] of [["ice/frost-nova", frostNova], ["fire/torch", torch], ["melee/sword-slash", slash]]) {
  const [w, h] = mod.meta.size;
  const frame = createFrame(w, h);
  const img = new Uint8ClampedArray(w * h * 4);
  const fx = createFx(mod, { x: mod.meta.origin[0], y: mod.meta.origin[1], seed: 1 });
  const ms = []; let nz = 0;
  for (let i = 0, n = Math.round(mod.meta.duration * 60) + 1; i < n; i++) {
    if (i) fx.update(1 / 60);
    clearFrame(frame);
    const t0 = performance.now();
    fx.draw(frame, "back"); fx.draw(frame, "front");
    composite(frame, img, null);
    ms.push(performance.now() - t0);
    if (i % 6 === 0) for (const c of frame.color) if (c) { nz++; break; }
  }
  ms.sort((a, b) => a - b);
  out.push({ effect: name, size: [w, h], frames: ms.length, median_ms: +ms[ms.length >> 1].toFixed(2), p90_ms: +ms[Math.floor(ms.length * 0.9)].toFixed(2), hasPixels: nz > 0 });
}

// determinism: same seed, two instances, compare buffers
const f1 = createFrame(288, 192), f2 = createFrame(288, 192);
const a = createFx(frostNova, { x: 144, y: 150, seed: 7 }), b = createFx(frostNova, { x: 144, y: 150, seed: 7 });
for (let i = 0; i < 90; i++) { a.update(1 / 60); b.update(1 / 60); }
a.draw(f1); b.draw(f2);
const same = f1.color.every((c, i) => c === f2.color[i]) && f1.light.every((c, i) => c === f2.light[i]);
out.push({ determinism_same_seed_identical: same });
out.push({ node: process.version, dom_globals: { document: typeof document, window: typeof window } });
console.log(JSON.stringify(out, null, 1));

