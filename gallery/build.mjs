#!/usr/bin/env node
// Build the single-file gallery.
//
//   node tools/setup.mjs          # first: upstream + sandbox + our fx overlay
//   node gallery/build.mjs        # -> gallery/index.html + gallery/manifest.json
//
// Scans every effect in the working copy (work/pixelfx-sandbox/src/fx, which already has fx/** overlaid), reads
// its meta in Node, bundles core + all effects with esbuild, and inlines the bundle, the app and the template
// into one self-contained HTML file. Add an effect to fx/<category>/<name>.js, rerun this, and it is in the page.

import { existsSync, readdirSync, readFileSync, mkdirSync, writeFileSync, statSync } from "node:fs";
import { join, dirname, relative, posix } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import * as esbuild from "esbuild";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const SANDBOX = join(ROOT, "work", "pixelfx-sandbox");
const FX_DIR = join(SANDBOX, "src", "fx");
const CORE_DIR = join(SANDBOX, "src", "core");
const OUR_FX = join(ROOT, "fx");
const OUT = join(ROOT, "gallery");
const GEN = join(OUT, ".gen");
const args = process.argv.slice(2);
const NO_MIN = args.includes("--no-minify");

const die = (m) => {
  console.error("\n[gallery] " + m + "\n");
  process.exit(1);
};
if (!existsSync(join(CORE_DIR, "index.js"))) die("work/pixelfx-sandbox is missing. run `node tools/setup.mjs` first.");

const p = (f) => pathToFileURL(f).href + "?v=" + Math.round(statSync(f).mtimeMs);
const lines = (f) => readFileSync(f, "utf8").replace(/\n$/, "").split(/\r?\n/).length;

// ---- 1. collect effects -------------------------------------------------
const cats = readdirSync(FX_DIR)
  .filter((c) => !c.startsWith("_") && statSync(join(FX_DIR, c)).isDirectory())
  .sort();
const found = [];
for (const cat of cats) {
  for (const f of readdirSync(join(FX_DIR, cat)).sort()) {
    if (!f.endsWith(".js") || f.startsWith("_")) continue;
    found.push({ id: cat + "/" + f.slice(0, -3), cat, file: join(FX_DIR, cat, f) });
  }
}
if (!found.length) die("no effects found under " + relative(ROOT, FX_DIR));

const effects = [];
for (const e of found) {
  const mod = await import(p(e.file));
  const meta = {
    fps: 30, bg: "dark", loop: false, duration: 1, tags: [], options: {}, ...(mod.meta || {}),
  };
  if (!mod.meta) die(e.id + ": no `meta` export");
  if (!mod.draw && !mod.create) die(e.id + ": exports neither draw nor create");
  effects.push({
    id: e.id,
    cat: e.cat,
    file: e.file,
    mod,
    meta,
    sim: typeof mod.create === "function",
    act: !!mod.act,
    actor: !!meta.actor,
    source: existsSync(join(OUR_FX, e.cat, e.id.split("/")[1] + ".js")) ? "ours" : "upstream",
    lines: lines(e.file),
  });
}

// ---- 2. generate the entry that exposes core + every effect to the page --
mkdirSync(GEN, { recursive: true });
const rel = (from, to) => posix.relative(relative(ROOT, from).split("\\").join("/"), relative(ROOT, to).split("\\").join("/"));
const entry = [
  `import * as core from ${JSON.stringify(rel(GEN, join(CORE_DIR, "index.js")))};`,
  ...effects.map((e, i) => `import * as m${i} from ${JSON.stringify(rel(GEN, e.file))};`),
  "",
  "const effects = [",
  ...effects.map(
    (e, i) =>
      `  { id: ${JSON.stringify(e.id)}, meta: m${i}.meta, mod: m${i}, sim: ${e.sim}, act: ${e.act}, source: ${JSON.stringify(e.source)}, lines: ${e.lines} },`
  ),
  "];",
  "window.__PIXELFX__ = { core, effects };",
  "",
].join("\n");
writeFileSync(join(GEN, "entry.js"), entry);

// ---- 3. bundle ----------------------------------------------------------
const res = await esbuild.build({
  entryPoints: [join(GEN, "entry.js")],
  bundle: true,
  write: false,
  format: "iife",
  target: ["es2020"],
  minify: !NO_MIN,
  charset: "utf8",
  legalComments: "none",
  logLevel: "silent",
});
const bundle = res.outputFiles[0].text;

// ---- 4. inline into one HTML file --------------------------------------
const esc = (js) => js.replace(/<\/script/gi, "<\\/script");
const template = readFileSync(join(OUT, "template.html"), "utf8");
const app = readFileSync(join(OUT, "app.js"), "utf8");
const html = template.replace("/*__BUNDLE__*/", () => esc(bundle)).replace("/*__APP__*/", () => esc(app));
const htmlFile = join(OUT, "index.html");
writeFileSync(htmlFile, html);

// ---- 5. manifest (for scripts / diffs, not needed by the page) ----------
const manifest = {
  generated: new Date().toISOString(),
  upstream: { repo: "https://github.com/patch-gg/pixelfx", license: "MIT" },
  counts: {
    total: effects.length,
    ours: effects.filter((e) => e.source === "ours").length,
    simulated: effects.filter((e) => e.sim).length,
    pure: effects.filter((e) => !e.sim).length,
    loop: effects.filter((e) => e.meta.loop).length,
    act: effects.filter((e) => e.act).length,
    categories: cats.length,
  },
  effects: effects.map((e) => ({
    id: e.id,
    name: e.meta.name,
    desc: e.meta.desc,
    cat: e.cat,
    tags: e.meta.tags || [],
    form: e.sim ? "simulated" : "pure",
    loop: !!e.meta.loop,
    act: e.act,
    actor: e.actor,
    size: e.meta.size,
    origin: e.meta.origin,
    duration: e.meta.duration,
    fps: e.meta.fps,
    source: e.source,
    lines: e.lines,
  })),
};
writeFileSync(join(OUT, "manifest.json"), JSON.stringify(manifest, null, 1) + "\n");

const kb = (n) => (n / 1024).toFixed(0) + " KB";
console.log(
  `[gallery] ${effects.length} effects (${manifest.counts.ours} ours · ${manifest.counts.simulated} sim / ${manifest.counts.pure} pure · ${manifest.counts.loop} loop · ${manifest.counts.act} act)`
);
console.log(`[gallery] bundle ${kb(bundle.length)} + app ${kb(app.length)}  ->  ${relative(ROOT, htmlFile)} ${kb(html.length)}`);
console.log("[gallery] open it directly, or serve the folder: node work/pixelfx-sandbox/tools/serve.mjs");