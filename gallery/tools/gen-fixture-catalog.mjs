#!/usr/bin/env node
// Generate the contract fixture used while the reference-intake session has not been merged yet:
//   gallery/fixtures/references.fixture.json
//
// It follows catalog/references.json exactly (projects[] with id/repo/commit/status/effects[]; effects with
// id/name/style/sourcePath and optional previewUrl). Project metadata for the remaining external repos comes
// from docs/07-vfx-reference-projects.md; effect entries for pixelfx / Jeff FX / Pixel VFX Codex come from the
// same pinned checkouts the gallery build uses.
//
//   node gallery/tools/gen-fixture-catalog.mjs --reference-dir ../work/reference
//
// Re-run it after changing the pinned versions; commit the generated JSON. When the real catalogue is merged,
// gallery/build.mjs automatically prefers catalog/references.json and this fixture stops being used.

import { existsSync, readFileSync, readdirSync, statSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const ROOT = resolve(join(dirname(fileURLToPath(import.meta.url)), "..", ".."));
const args = process.argv.slice(2);
const arg = (name, def) => {
  const i = args.indexOf(name);
  return i >= 0 ? args[i + 1] : def;
};
const REF = resolve(arg("--reference-dir", join(ROOT, "work", "reference")));
const OUT = resolve(arg("--out", join(ROOT, "gallery", "fixtures", "references.fixture.json")));
const JEFF_SHA = "692db658bed853ffb4258f47852253ffcd51c8a9";
const CODEX_SHA = "7636ee640563ecdb018e3afb6e8a92f260e4f4bc";

const read = (f) => readFileSync(f, "utf8");

// ---- pixelfx: every effect the gallery already plays (upstream + our own fx) ---------------------------
const sandboxFx = join(ROOT, "work", "pixelfx-sandbox", "src", "fx");
const ourFx = join(ROOT, "fx");
const pixelfxEffects = [];
const ourEffects = [];
if (existsSync(sandboxFx)) {
  for (const cat of readdirSync(sandboxFx).filter((c) => !c.startsWith("_") && statSync(join(sandboxFx, c)).isDirectory())) {
    for (const file of readdirSync(join(sandboxFx, cat)).sort()) {
      if (!file.endsWith(".js") || file.startsWith("_")) continue;
      const id = cat + "/" + file.slice(0, -3);
      const ours = existsSync(join(ourFx, cat, file));
      const entry = {
        id,
        name: id,
        style: "pixel",
        sourcePath: "src/fx/" + id + ".js",
        tags: ["pixelfx"],
      };
      (ours ? ourEffects : pixelfxEffects).push(entry);
    }
  }
} else {
  console.warn("[fixture] work/pixelfx-sandbox missing; pixelfx entries omitted (run node tools/setup.mjs first)");
}

// ---- Jeff FX: 31 presets from the pinned checkout ------------------------------------------------------
const jeffDir = join(REF, "jeff-fx-forge");
if (!existsSync(jeffDir)) throw new Error(`missing Jeff FX checkout: ${jeffDir} (git clone + checkout ${JEFF_SHA})`);
const jeffApi = await import(pathToFileURL(join(jeffDir, "src", "index.js")).href);
const jeffEffects = jeffApi.EFFECTS.map((e) => ({
  id: e.id,
  name: e.name,
  style: "pixel",
  sourcePath: "src/presets/" + e.category + ".js",
  tags: ["jeff-fx", e.category],
}));

// ---- Pixel VFX Codex: 138 definitions, official demo as preview link ----------------------------------
const codexDir = join(REF, "pixel-vfx-codex");
if (!existsSync(codexDir)) throw new Error(`missing Pixel VFX Codex checkout: ${codexDir} (git clone + checkout ${CODEX_SHA})`);
const codexMeta = JSON.parse(read(join(codexDir, "data", "meta.json")));
const CODEX_SITE = "https://888wing.github.io/pixel-vfx-codex/";
const codexEffects = codexMeta.map((m) => ({
  id: m.id,
  name: m.zh || m.en || m.id,
  style: "pixel",
  sourcePath: "fx/" + m.id + ".js",
  previewUrl: CODEX_SITE,
  tags: [m.category, ...(m.schools || []), ...(m.pack ? [m.pack] : [])].filter(Boolean),
}));

// ---- remaining external reference projects (project-level entries, no audited per-effect data yet) -----
const doc = read(join(ROOT, "docs", "07-vfx-reference-projects.md"));
const integrated = new Set(["patch-gg/pixelfx", "jeffstudio-dev/Jeff-FX-forge", "888wing/pixel-vfx-codex"]);
const projectRows = [];
const rowRe = /^\|\s*\[([^\]]+)\]\((https:\/\/github\.com\/[^)]+)\)\s*\|\s*([\d,]+)\s*\|\s*([^|]+?)\s*\|/gm;
let m;
while ((m = rowRe.exec(doc))) {
  const [, label, url, stars, licenseCell] = m;
  const slug = url.replace(/^https:\/\/github\.com\//, "").replace(/\.git$/, "");
  if (integrated.has(slug) || projectRows.some((p) => p.repo === url)) continue;
  const license = licenseCell.trim().replace(/\s+/g, " ");
  projectRows.push({
    id: slug.toLowerCase().replace(/[^a-z0-9]+/g, "-"),
    repo: url,
    commit: null,
    status: "reference-only",
    license: license === "—" || license === "" ? null : license,
    licenseEvidence: "docs/07-vfx-reference-projects.md 清单记录；完整许可正文待参考目录会话核验",
    notes: `参考项目（${label}，★${stars}）；尚未审计到可逐项接入的独立特效，先保留项目级入口。`,
    effects: [],
  });
}

const projects = [
  {
    id: "code-fx",
    repo: "https://github.com/wjy6290/code-fx",
    commit: null,
    status: "available",
    license: "MIT",
    effects: ourEffects,
    notes: "本仓库自研像素特效；卡通/写实条目由 style 注册表交付，构建时自动并入。",
  },
  {
    id: "pixelfx",
    repo: "https://github.com/patch-gg/pixelfx",
    commit: null,
    status: "available",
    license: "MIT",
    effects: pixelfxEffects,
    notes: "上游固定检出的 244 个特效 + 本仓库 fx/ 覆盖的 3 个自研特效（本条目只列上游部分）。",
  },
  {
    id: "jeff-fx-forge",
    repo: "https://github.com/jeffstudio-dev/Jeff-FX-forge",
    commit: JEFF_SHA,
    status: "available",
    license: "MIT",
    licenseEvidence: "LICENSE 全文 + NOTICE.md（hero atlas CC0、straw target MIT、pixelfx/Sprite Fusion/Hollow Crown 方法致敬）",
    effects: jeffEffects,
    notes: "31 个武侠/忍术、重火力、烟花 preset；画廊用 makeJob() 原生帧实时播放。",
  },
  {
    id: "pixel-vfx-codex",
    repo: "https://github.com/888wing/pixel-vfx-codex",
    commit: CODEX_SHA,
    status: "available",
    license: "MIT",
    licenseEvidence: "LICENSE 全文（含 00GameDevs MIT、pixel-plays MIT 第三方声明）；代表条目预渲染为离线预览帧。",
    effects: codexEffects,
    notes: "138 个 PXFX.define 条目；画廊为代表性条目打包离线预览，其余提供官方预览链接/源码索引。",
  },
  ...projectRows,
];

const fixture = {
  fixture: true,
  note:
    "契约夹具：参考目录会话（codex/fx-reference-intake）合入前用于验证多来源读取与统计。" +
    "结构、字段与 catalog/references.json 相同；真实目录合入后 gallery/build.mjs 自动优先使用真实文件。",
  generatedBy: "gallery/tools/gen-fixture-catalog.mjs",
  projects,
};
writeFileSync(OUT, JSON.stringify(fixture, null, 1) + "\n");
const count = projects.reduce((n, p) => n + p.effects.length, 0);
console.log(`[fixture] ${projects.length} projects · ${count} effects -> ${OUT}`);