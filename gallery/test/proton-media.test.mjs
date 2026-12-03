#!/usr/bin/env node
// Proton（https://github.com/drawcall/Proton，MIT）离线动画媒体自检。
//
//   node gallery/test/proton-media.test.mjs
//   node gallery/test/proton-media.test.mjs --checkout "<共享 refs 父目录或 proton 目录>"
//   PROTON_CHECKOUT="D:\shared\code-fx\work\reference" node gallery/test/proton-media.test.mjs
//
// 覆盖：catalog 的 36 条 Proton effects 每条都必须有结论（media 帧条或 blocked 候选），且：
//   * media：PNG 尺寸 = frames×宽 × 高、bytes、colorType 3/2/6、逐帧 frameHashes 重算、
//     ≥2 帧非空且互异、每帧宽 ≤200、fps 8-15、loop/duration、sourcePath/name 与 catalog 一致；
//   * 许可/固定版本：project.repo/commit(40 位)/license=MIT/licenseText(MIT 全文)/attribution，
//     且 commit 与 catalog 固定版本一致；checkout 可用时再校验 sourceSha256 与 LICENSE 全文；
//   * blocked：reason 具体 + checkedInputs（path/exists/bytes/sha256）+ previewUrl；
//   * 优先资产 proton:attraction1 必须已离线烘焙；
//   * OGL + Proton 44 条新增 PNG 合计 ≤6 MiB。
// 任一失败退出码 1；检查过程只读（不改任何产物）。

import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

import { MODULE_ROOT } from "../tools/bake-browser-media.mjs";
import { CONFIG, INDEX_FILE, PINNED_COMMIT, PROJECT_ID } from "../tools/bake-proton-media.mjs";
import { checkProjectMedia, runReport } from "./media-artifacts.mjs";

const PRIORITY_UIDS = ["proton:attraction1"];

export function parseArgs(argv) {
  const opts = { checkoutDir: undefined, help: false };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "--checkout") {
      const value = argv[++i];
      if (!value || value.startsWith("--")) throw new Error("--checkout 需要一个目录参数");
      opts.checkoutDir = value;
    } else if (arg === "--help" || arg === "-h") opts.help = true;
    else if (arg.startsWith("--")) throw new Error(`未知参数：${arg}（可用：--checkout <dir>）`);
  }
  return opts;
}

export function main(argv = process.argv.slice(2)) {
  const startedAt = performance.now();
  let opts;
  try {
    opts = parseArgs(argv);
  } catch (error) {
    console.error(`[proton-media.test] ${error.message}`);
    process.exitCode = 2;
    return;
  }
  if (opts.help) {
    console.log("用法：node gallery/test/proton-media.test.mjs [--checkout <共享 refs 父目录或 proton 目录>]");
    return;
  }
  const { problems, summary } = checkProjectMedia(CONFIG, {
    root: MODULE_ROOT,
    checkoutDir: opts.checkoutDir,
  });
  if (CONFIG.pinnedCommit !== PINNED_COMMIT) problems.push("CONFIG.pinnedCommit 与 PINNED_COMMIT 不一致");

  // 优先资产必须离线烘焙（Codex 已用固定上游实测出帧，不能退化为 blocked）。
  const indexPath = join(MODULE_ROOT, INDEX_FILE);
  if (!existsSync(indexPath)) {
    problems.push(`缺少 ${INDEX_FILE}`);
  } else {
    const index = JSON.parse(readFileSync(indexPath, "utf8"));
    const uids = new Set((index.assets || []).map((asset) => asset.uid));
    for (const uid of PRIORITY_UIDS) if (!uids.has(uid)) problems.push(`优先资产 ${uid} 必须离线烘焙（当前不在 media index）`);
    const inputAssets = (index.assets || []).filter((asset) => asset.input && asset.input.type === "synthetic-mouse");
    if (inputAssets.length < 5) problems.push(`合成鼠标输入的资产过少（${inputAssets.length}），需要交互的示例应记录 input 方案`);
  }
  runReport({ name: "proton-media.test", problems, summary, startedAt });
}

main();