// End-pop analysis: how much is still readable on the LAST frame a game would show (t = duration - 1/fps),
// relative to the effect's peak. Used to tune the `check --strict` rule instead of guessing a threshold.
import { readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { createFrame, clearFrame, createFx, painterFor, resolveOptions, stockActor } from "../work/pixelfx-sandbox/src/core/index.js";

const FX = "../work/pixelfx-sandbox/src/fx";
const rows = [];
for (const cat of readdirSync(FX).sort()) {
  const dir = join(FX, cat);
  if (!statSync(dir).isDirectory() || cat.startsWith("_")) continue;
  for (const f of readdirSync(dir).sort()) {
    if (!f.endsWith(".js") || f.startsWith("_")) continue;
    const id = cat + "/" + f.slice(0, -3);
    const mod = await import(pathToFileURL(join(dir, f)).href);
    const meta = { fps: 30, bg: "dark", loop: false, duration: 1, options: {}, ...(mod.meta || {}) };
    if (meta.loop) continue;
    const [w, h] = meta.size, frame = createFrame(w, h);
    const count = () => frame.color.reduce((n, c) => n + (c >>> 24 ? 1 : 0), 0);
    const n = Math.max(2, Math.round(meta.duration * meta.fps));
    let peak = 0, last = 0;
    const opts = { ...resolveOptions(meta, {}), seed: meta.options?.seed ?? 1 };
    if (meta.actor) opts.actor = stockActor(meta.actor === 2 ? 2 : 1);
    if (mod.create) {
      const inst = createFx(mod, { x: meta.origin[0], y: meta.origin[1], ...opts });
      for (let i = 0; i < n; i++) {
        if (i) inst.update(1 / meta.fps);
        clearFrame(frame);
        inst.draw(frame);
        const c = count();
        peak = Math.max(peak, c);
        if (i === n - 1) last = c;
      }
    } else {
      const p = () => painterFor(clearFrame(frame)).place(meta.origin[0], meta.origin[1]);
      for (let i = 0; i < n; i++) {
        const t = (i / n) * meta.duration;
        const q = p();
        if (mod.drawBack) mod.drawBack(q, t, opts);
        mod.draw(q, t, opts);
        const c = count();
        peak = Math.max(peak, c);
        if (i === n - 1) last = c;
      }
    }
    rows.push({ id, peak, last, ratio: peak ? last / peak : 0, duration: meta.duration, fps: meta.fps });
  }
}
rows.sort((a, b) => b.ratio - a.ratio);
const buckets = { ">50%": 0, "20-50%": 0, "5-20%": 0, "2-5%": 0, "0.5-2%": 0, "<0.5%": 0 };
for (const r of rows) {
  const k = r.ratio > 0.5 ? ">50%" : r.ratio > 0.2 ? "20-50%" : r.ratio > 0.05 ? "5-20%" : r.ratio > 0.02 ? "2-5%" : r.ratio > 0.005 ? "0.5-2%" : "<0.5%";
  buckets[k]++;
}
console.log(JSON.stringify({ oneShots: rows.length, buckets }, null, 1));
console.log("worst 25 (id / last px / peak / ratio):");
for (const r of rows.slice(0, 25)) console.log(`  ${r.id}  ${r.last}/${r.peak}  ${(r.ratio * 100).toFixed(1)}%  ${r.duration}s@${r.fps}`);
const last20 = rows.filter((r) => r.last > 20).length;
const last40 = rows.filter((r) => r.last > 40).length;
console.log(JSON.stringify({ lastPx_gt20: last20, lastPx_gt40: last40, total: rows.length }));