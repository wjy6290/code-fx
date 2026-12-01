#!/usr/bin/env node
// Fetch reference projects on demand (docs/07). Nothing here is vendored into the repo:
// everything lands in work/reference/ (gitignored) and can be deleted at any time.
//
//   node tools/fetch-references.mjs --list
//   node tools/fetch-references.mjs --only pixelfx jeff-fx-forge
//   node tools/fetch-references.mjs --category pixel
//   node tools/fetch-references.mjs --all --depth 1
//   node tools/fetch-references.mjs --only pixi --proxy http://127.0.0.1:11047   # flaky network
//
// Shallow clones by default; re-run with --update to `git pull --ff-only` existing checkouts.

import { existsSync, mkdirSync } from "node:fs";
import { join, relative } from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { dirname } from "node:path";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const OUT = join(ROOT, "work", "reference");

/** Curated in docs/07: key -> { repo, category, license, note } */
export const REFS = {
  // ---- pixel / code-driven VFX (our main line)
  pixelfx:            { repo: "patch-gg/pixelfx",                    category: "pixel", license: "MIT",        note: "上游：244 个代码特效 + 内核/工具链" },
  "jeff-fx-forge":    { repo: "jeffstudio-dev/Jeff-FX-forge",        category: "pixel", license: "MIT",        note: "武侠风 31 个纯 JS 像素战斗特效（最贴我们方向）" },
  "pixel-composer":   { repo: "Ttanasart-pt/Pixel-Composer",         category: "pixel", license: "MIT",        note: "节点式像素 VFX 编辑器" },
  "pixel-vfx-codex":  { repo: "888wing/pixel-vfx-codex",             category: "pixel", license: "NOASSERTION", note: "138 个像素 VFX（含 28 终极技），只参考思路" },
  spritefx:           { repo: "HoangLong256/spritefx",               category: "pixel", license: "MIT",        note: "JSON 规格 → 精灵表 + 规则审查" },
  beanfx:             { repo: "baenv/beanfx",                        category: "pixel", license: "MIT",        note: "AI 生成像素 VFX 的插件管线" },
  "pixelbolt":        { repo: "skulitom/Pixelbolt",                  category: "pixel", license: "MIT",        note: "JSON recipe → PNG/APNG/图集" },
  "sprite-glow":      { repo: "elringus/sprite-glow",                category: "pixel", license: "MIT",        note: "HDR outline 精灵发光（Unity）" },
  "pixelforge-ai":    { repo: "Suturobery/pixelforge-ai",                category: "pixel", license: "AGPL-3.0",   note: "本地像素工作室 + 244 个 pixelfx 特效（只参考思路）" },
  "pixel-water-demo": { repo: "winkidney/pixel-art-water-vfx-demo",  category: "pixel", license: "-",          note: "Godot 4 像素水特效 demo" },

  // ---- 2D cartoon / particles (web)
  pixi:               { repo: "pixijs/pixijs",                       category: "2d",    license: "MIT",        note: "2D WebGL 渲染引擎" },
  phaser:             { repo: "phaserjs/phaser",                     category: "2d",    license: "MIT",        note: "HTML5 游戏框架（粒子发射器）" },
  tsparticles:        { repo: "tsparticles/tsparticles",             category: "2d",    license: "MIT",        note: "可配置 Web 粒子" },
  "canvas-confetti":  { repo: "catdad/canvas-confetti",              category: "2d",    license: "ISC",        note: "高性能 Canvas 粒子范本" },
  proton:             { repo: "drawcall/Proton",                     category: "2d",    license: "MIT",        note: "轻量 JS 粒子库" },
  phenomenon:         { repo: "vaneenige/phenomenon",                category: "2d",    license: "MIT",        note: "2kB 低级 WebGL 粒子 API" },
  "pixi-filters":     { repo: "pixijs/filters",                      category: "2d",    license: "MIT",        note: "PixiJS 滤镜（发光/模糊/置换）" },
  "pixi-particles":   { repo: "pixijs-userland/particle-emitter",    category: "2d",    license: "MIT",        note: "PixiJS 粒子系统" },

  // ---- 3D / realistic web
  three:              { repo: "mrdoob/three.js",                     category: "3d",    license: "MIT",        note: "Web 3D 事实标准" },
  babylon:            { repo: "BabylonJS/Babylon.js",                category: "3d",    license: "Apache-2.0", note: "完整 3D 引擎" },
  playcanvas:         { repo: "playcanvas/engine",                   category: "3d",    license: "MIT",        note: "WebGPU/WebGL2 引擎" },
  postprocessing:     { repo: "pmndrs/postprocessing",               category: "3d",    license: "Zlib",       note: "three.js 后处理（Bloom/色调映射）" },
  regl:               { repo: "regl-project/regl",                   category: "3d",    license: "MIT",        note: "函数式 WebGL" },
  ogl:                { repo: "oframe/ogl",                          category: "3d",    license: "-",          note: "极简 WebGL 库" },
  "rive-react":       { repo: "rive-app/rive-react",                   category: "anim",  license: "MIT",        note: "Rive 的 React/Web 运行时" },
  "three-nebula":     { repo: "creativelifeform/three-nebula",       category: "3d",    license: "MIT",        note: "three.js 粒子系统" },
  "three-quarks":     { repo: "Alchemist0823/three.quarks",          category: "3d",    license: "MIT",        note: "three.js VFX/粒子引擎" },
  "vfx-js":           { repo: "fand/vfx-js",                         category: "3d",    license: "MIT",        note: "WebGL 特效封装" },

  // ---- editors / toolchain
  effekseer:          { repo: "effekseer/Effekseer",                 category: "tools", license: "MIT",        note: "粒子编辑器 + 多引擎运行时" },
  "particle-editor":  { repo: "pixijs-userland/particle-emitter-editor",  category: "tools", license: "MIT",        note: "PIXI 粒子编辑器" },
  "phaser-particle-editor": { repo: "koreezgames/phaser3-particle-editor", category: "tools", license: "MIT",      note: "Phaser 粒子编辑器" },

  // ---- cartoon character / UI animation pipeline
  lottie:             { repo: "airbnb/lottie-web",                   category: "anim",  license: "MIT",        note: "AE → JSON → 运行时" },
  spine:              { repo: "EsotericSoftware/spine-runtimes",     category: "anim",  license: "-",          note: "2D 骨骼动画运行时" },
  rive:               { repo: "rive-app/rive-flutter",               category: "anim",  license: "MIT",        note: "Rive 运行时（矢量交互动画）" },

  // ---- learning / collections / Unity GPU VFX
  "thebookofshaders": { repo: "patriciogonzalezvivo/thebookofshaders", category: "learn", license: "-",      note: "着色器入门" },
  "3d-shaders":       { repo: "lettier/3d-game-shaders-for-beginners", category: "learn", license: "-",      note: "SSAO/DOF/光照教学" },
  "awesome-creative": { repo: "terkelg/awesome-creative-coding",     category: "learn", license: "-",          note: "创意编程合集" },
  "keijiro-skinner":  { repo: "keijiro/Skinner",                     category: "learn", license: "MIT",        note: "Unity 骨骼特效" },
  "keijiro-kino":     { repo: "keijiro/Kino",                        category: "learn", license: "MIT",        note: "Unity 后处理特效集" },
  "keijiro-noise":    { repo: "keijiro/NoiseShader",                 category: "learn", license: "MIT",        note: "噪声着色器库" },
  "keijiro-kino-glitch": { repo: "keijiro/KinoGlitch",               category: "learn", license: "MIT",        note: "Unity 故障风特效" },
  shaders:            { repo: "shader-effects-inc/shaders",          category: "learn", license: "MIT",        note: "面向 agent 的 shader 集合（相关性待评估）" },
  "awesome-unity-shader": { repo: "QianMo/Awesome-Unity-Shader",     category: "learn", license: "-",          note: "Unity shader 合集" },
  "the-forge":        { repo: "ConfettiFX/The-Forge",                category: "learn", license: "Apache-2.0", note: "跨平台渲染框架" },
};

const args = process.argv.slice(2);
const opt = { depth: "1", update: false, proxy: null, out: OUT, list: false, all: false, only: [], categories: [] };
for (let i = 0; i < args.length; i++) {
  const a = args[i];
  if (a === "--list") opt.list = true;
  else if (a === "--all") opt.all = true;
  else if (a === "--depth") opt.depth = args[++i];
  else if (a === "--update") opt.update = true;
  else if (a === "--proxy") opt.proxy = args[++i];
  else if (a === "--out") opt.out = join(process.cwd(), args[++i]);
  else if (a === "--only") while (args[i + 1] && !args[i + 1].startsWith("-")) opt.only.push(args[++i]);
  else if (a === "--category") while (args[i + 1] && !args[i + 1].startsWith("-")) opt.categories.push(args[++i]);
  else if (a === "-h" || a === "--help") {
    console.log("usage: node tools/fetch-references.mjs [--list] [--all] [--only key...] [--category pixel|2d|3d|tools|anim|learn] [--depth 1] [--update] [--proxy URL] [--out DIR]");
    process.exit(0);
  } else { console.error("unknown option " + a); process.exit(2); }
}

if (opt.list) {
  const byCat = {};
  for (const [key, r] of Object.entries(REFS)) (byCat[r.category] ??= []).push({ key, ...r });
  for (const [cat, list] of Object.entries(byCat)) {
    console.log(`\n# ${cat}`);
    for (const r of list) console.log(`  ${r.key.padEnd(22)} ${r.repo.padEnd(48)} ${r.license.padEnd(12)} ${r.note}`);
  }
  console.log(`\n${Object.keys(REFS).length} references. clone target: ${relative(ROOT, opt.out)}/`);
  process.exit(0);
}

let keys = opt.all ? Object.keys(REFS)
  : opt.only.length ? opt.only
  : Object.entries(REFS).filter(([, r]) => opt.categories.includes(r.category)).map(([k]) => k);
if (!keys.length) { console.error("nothing selected; use --list / --all / --only / --category"); process.exit(2); }
const unknown = keys.filter((k) => !REFS[k]);
if (unknown.length) { console.error("unknown reference key(s): " + unknown.join(", ")); process.exit(2); }

mkdirSync(opt.out, { recursive: true });
const gitArgs = (extra) => (opt.proxy ? ["-c", "http.proxy=" + opt.proxy, ...extra] : extra);

let failed = 0;
for (const key of keys) {
  const { repo } = REFS[key];
  const dir = join(opt.out, key);
  if (existsSync(dir)) {
    if (opt.update) {
      const r = spawnSync("git", ["-C", dir, "pull", "--ff-only"], { stdio: "inherit" });
      console.log(`[refs] updated ${key}` + (r.status ? " (pull failed)" : ""));
      if (r.status) failed++;
    } else {
      console.log(`[refs] exists, skipped: ${relative(ROOT, dir)}  (use --update to pull)`);
    }
    continue;
  }
  console.log(`[refs] cloning ${repo} -> ${relative(ROOT, dir)}`);
  const r = spawnSync("git", gitArgs(["clone", "--depth", opt.depth, `https://github.com/${repo}.git`, dir]), { stdio: "inherit" });
  if (r.status) {
    failed++;
    console.error(`[refs] FAILED ${repo}` + (opt.proxy ? "" : "  — network flaky? retry with: --proxy http://127.0.0.1:11047"));
  }
}
console.log(`\n[refs] done: ${keys.length - failed}/${keys.length} ok -> ${relative(ROOT, opt.out)}/`);
process.exit(failed ? 1 : 0);