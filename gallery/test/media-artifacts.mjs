#!/usr/bin/env node
// 共享测试逻辑：校验 gallery/sources/media-<project>.json + gallery/media/<project>/*.png 与
// gallery/coverage/candidates-<project>.json 是否完整、真实、可再分发。
// 供 gallery/test/ogl-media.test.mjs 与 gallery/test/proton-media.test.mjs 调用；本身不是测试入口。
//
// 断言范围（任一失败即 exit 1）：
//   1. catalog 项目全部 effects 都有结论：media 资产或 blocked 候选，二者不重不漏；
//   2. media index 契约字段齐全，project.repo/commit/license/licenseText/attribution 与固定版本一致；
//   3. 每个 PNG：文件存在、bytes 与索引一致、尺寸 = frames×宽 × 高、colorType 3/2/6 且与索引一致、
//      无 tEXt/tIME/tRNS、逐帧 frameHashes 重算一致、≥2 帧非空且互异、每帧宽 ≤200、fps 8-15、≤48 帧；
//   4. blocked 候选：outcome=blocked、reason 具体（非“本轮未烘焙/画廊未内置运行时”）、
//      checkedInputs 每项含 path/exists/bytes/sha256、previewUrl 合法（可空）；
//   5. 固定版本 checkout 可用时：sourceSha256 与 checkout 源文件一致、licenseText 与 checkout 许可全文一致；
//   6. 两个项目（OGL + Proton）44 条新增媒体的 PNG 合计 ≤6 MiB。

import { existsSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

import {
  MAX_FRAME_HEIGHT,
  MAX_FRAMES,
  MIN_FRAMES,
  MODULE_ROOT,
  analyzeFrames,
  decodePng,
  extractStripFrames,
  hashRgbaFrames,
  normalizeLf,
  readCatalogProject,
  sha256Hex,
  verifyCheckout,
} from "../tools/bake-browser-media.mjs";

export const TOTAL_BUDGET_BYTES = 6 * 1024 * 1024;
export const BANNED_BLOCKED_PHRASES = ["本轮未烘焙", "画廊未内置运行时", "未接入画廊"];

const CHUNK = { walk(buffer) {
  const types = [];
  let pos = 8;
  while (pos + 8 <= buffer.length) {
    const length = buffer.readUInt32BE(pos);
    const type = buffer.toString("ascii", pos + 4, pos + 8);
    types.push(type);
    pos += 12 + length;
    if (type === "IEND") break;
  }
  return types;
} };

/** 解析 checkout（显式参数 > 环境变量 > 默认 work/reference）；显式给了但无效算失败，否则跳过。 */
export function resolveCheckout(config, { root = MODULE_ROOT, checkoutDir } = {}) {
  try {
    return { checkout: verifyCheckout(config, { root, checkoutDir }), error: null };
  } catch (error) {
    if (checkoutDir) return { checkout: null, error };
    return { checkout: null, error: null };
  }
}

function validHttpUrl(value) {
  if (typeof value !== "string" || !value) return false;
  try {
    const url = new URL(value);
    return url.protocol === "http:" || url.protocol === "https:";
  } catch {
    return false;
  }
}

/**
 * 运行一个项目的产物校验。
 * @returns {{problems:string[], summary:object}}
 */
export function checkProjectMedia(config, { root = MODULE_ROOT, checkoutDir, totalBudgetBytes = TOTAL_BUDGET_BYTES } = {}) {
  const problems = [];
  const note = (message) => problems.push(message);
  const catalogProject = readCatalogProject(root, config.projectId);
  const catalogById = new Map(catalogProject.effects.map((effect) => [effect.id, effect]));
  const indexPath = join(root, config.indexFile);
  const coveragePath = join(root, config.coverageFile);
  const summary = { projectId: config.projectId, assets: 0, blocked: 0, frames: 0, bytes: 0 };
  if (!existsSync(indexPath)) {
    note(`缺少 media index：${config.indexFile}`);
    return { problems, summary };
  }
  const index = JSON.parse(readFileSync(indexPath, "utf8"));
  if (!existsSync(coveragePath)) {
    note(`缺少 blocked 覆盖文件：${config.coverageFile}`);
    return { problems, summary };
  }
  const coverage = JSON.parse(readFileSync(coveragePath, "utf8"));

  // ---- media index 契约 ----
  if (index.projectId !== config.projectId) note(`index.projectId=${index.projectId}，期望 ${config.projectId}`);
  if (index.generator !== config.generatorRel) note(`index.generator=${index.generator}，期望 ${config.generatorRel}`);
  if (!index.project || typeof index.project !== "object") note("index.project 缺失");
  const project = index.project || {};
  if (project.repo !== config.repo) note(`project.repo=${project.repo}，期望 ${config.repo}`);
  if (project.commit !== config.pinnedCommit) note(`project.commit=${project.commit}，期望固定版本 ${config.pinnedCommit}`);
  if (!/^[0-9a-f]{40}$/.test(project.commit || "")) note(`project.commit 不是 40 位 SHA：${project.commit}`);
  if (project.license !== config.licenseId) note(`project.license=${project.license}，期望 ${config.licenseId}`);
  if (catalogProject.commit !== config.pinnedCommit) note(`catalog 的 commit=${catalogProject.commit} 与工具固定版本不一致`);
  if (typeof project.licenseText !== "string" || project.licenseText.trim().length < 40) note("project.licenseText 缺失或过短");
  const licenseMarkers = {
    Unlicense: ["This is free and unencumbered software released into the public domain.", "unlicense.org"],
    MIT: ["MIT License", "Permission is hereby granted"],
  };
  const markers = licenseMarkers[config.licenseId];
  if (markers && typeof project.licenseText === "string" && !markers.every((marker) => project.licenseText.includes(marker))) {
    note(`project.licenseText 不是完整的 ${config.licenseId} 文本（缺少 ${markers.filter((m) => !project.licenseText.includes(m)).join(" / ")}）`);
  }
  if (typeof project.attribution !== "string" || project.attribution.trim().length < 40) note("project.attribution 缺失或过短");
  if (!index.generation || typeof index.generation !== "object") note("index.generation 缺失");
  else {
    if (index.generation.fps !== config.fps) note(`generation.fps=${index.generation.fps}，期望 ${config.fps}`);
    if (index.generation.maxFrames !== MAX_FRAMES) note(`generation.maxFrames=${index.generation.maxFrames}，期望 ${MAX_FRAMES}`);
    if (index.generation.width !== config.targetWidth) note(`generation.width=${index.generation.width}，期望 ${config.targetWidth}`);
    if (index.generation.paletteSize !== config.paletteSize) note(`generation.paletteSize=${index.generation.paletteSize}，期望 ${config.paletteSize}`);
  }
  const checkoutInfo = resolveCheckout(config, { root, checkoutDir });
  if (checkoutInfo.error) note(`显式 checkout 无效：${checkoutInfo.error.message}`);
  const checkout = checkoutInfo.checkout;
  if (checkout) {
    if (normalizeLf(project.licenseText) !== normalizeLf(config.readLicense(checkout.dir))) note("index.project.licenseText 与固定版本许可全文不一致");
  }

  // ---- assets ----
  if (!Array.isArray(index.assets)) note("index.assets 不是数组");
  const assets = Array.isArray(index.assets) ? index.assets : [];
  const mediaIds = new Set();
  const seenUids = new Set();
  for (const asset of assets) {
    const uid = asset && asset.uid;
    if (!uid || seenUids.has(uid)) note(`重复/缺失 media uid：${uid}`);
    seenUids.add(uid);
    const effect = catalogById.get(asset.sourceId);
    if (!effect) {
      note(`${uid}: sourceId 不在 catalog`);
      continue;
    }
    mediaIds.add(asset.sourceId);
    if (uid !== `${config.projectId}:${effect.id}`) note(`${uid}: uid 与 catalog id 不一致`);
    if (asset.sourcePath !== effect.sourcePath) note(`${uid}: sourcePath=${asset.sourcePath} 与 catalog ${effect.sourcePath} 不一致`);
    if (asset.name !== effect.name) note(`${uid}: name=${asset.name} 与 catalog ${effect.name} 不一致`);
    if (!asset.file || !asset.file.startsWith(`${config.mediaDir}/`)) note(`${uid}: file=${asset.file} 不在 ${config.mediaDir}/`);
    if (!Number.isInteger(asset.frames) || asset.frames < MIN_FRAMES || asset.frames > MAX_FRAMES) note(`${uid}: frames=${asset.frames} 非法（应 ${MIN_FRAMES}-${MAX_FRAMES}）`);
    if (!(asset.fps >= 8 && asset.fps <= 15)) note(`${uid}: fps=${asset.fps} 非法（应 8-15）`);
    if (Math.abs(asset.duration - asset.frames / asset.fps) > 1e-9) note(`${uid}: duration=${asset.duration} 与 frames/fps 不一致`);
    if (asset.loop !== true) note(`${uid}: loop 必须为 true`);
    if (!Number.isInteger(asset.width) || asset.width < 1 || asset.width > 200) note(`${uid}: width=${asset.width} 非法（应 ≤200）`);
    if (!Number.isInteger(asset.height) || asset.height < 1 || asset.height > MAX_FRAME_HEIGHT) note(`${uid}: height=${asset.height} 非法`);
    if (![3, 2, 6].includes(asset.colorType)) note(`${uid}: colorType=${asset.colorType} 非法（应 3/2/6）`);
    if (!/^[0-9a-f]{64}$/.test(asset.sourceSha256 || "")) note(`${uid}: sourceSha256 非法`);
    if (!Array.isArray(asset.frameHashes) || asset.frameHashes.length !== asset.frames) note(`${uid}: frameHashes 数量不等于 frames`);
    if (!asset.sampling || typeof asset.sampling !== "object") note(`${uid}: 缺少 sampling 证据`);
    else {
      if (!Number.isFinite(asset.sampling.intervalMs)) note(`${uid}: sampling.intervalMs 非法`);
      if (!Number.isFinite(asset.sampling.settleMs)) note(`${uid}: sampling.settleMs 非法`);
      if (!Array.isArray(asset.sampling.captureTimesMs) || asset.sampling.captureTimesMs.length !== asset.frames) {
        note(`${uid}: sampling.captureTimesMs 数量不等于 frames（采样时点证据缺失）`);
      }
    }
    if (checkout) {
      const sourceAbs = join(checkout.dir, asset.sourcePath);
      if (!existsSync(sourceAbs)) note(`${uid}: 固定版本缺少源文件 ${asset.sourcePath}`);
      else if (sha256Hex(readFileSync(sourceAbs)) !== asset.sourceSha256) note(`${uid}: sourceSha256 与固定版本源文件不一致`);
    }
    const abs = join(root, asset.file || "");
    if (!existsSync(abs)) {
      note(`${uid}: 缺少 PNG ${asset.file}`);
      continue;
    }
    const buf = readFileSync(abs);
    if (statSync(abs).size !== asset.bytes) note(`${uid}: bytes=${asset.bytes} 与实际文件大小 ${buf.length} 不一致`);
    summary.bytes += buf.length;
    summary.frames += asset.frames;
    const chunkTypes = CHUNK.walk(buf);
    for (const banned of ["tEXt", "tIME", "tRNS"]) {
      if (chunkTypes.includes(banned)) note(`${uid}: PNG 不应包含 ${banned} 块`);
    }
    let decoded;
    try {
      decoded = decodePng(buf);
    } catch (error) {
      note(`${uid}: PNG 解码失败：${error.message}`);
      continue;
    }
    if (decoded.colorType !== asset.colorType) note(`${uid}: PNG colorType=${decoded.colorType} 与索引 ${asset.colorType} 不一致`);
    if (decoded.width !== asset.frames * asset.width) note(`${uid}: PNG 宽 ${decoded.width} != frames×width ${asset.frames * asset.width}`);
    if (decoded.height !== asset.height) note(`${uid}: PNG 高 ${decoded.height} != height ${asset.height}`);
    if (decoded.width !== asset.frames * asset.width || decoded.height !== asset.height) continue;
    const frames = extractStripFrames(decoded.rgba, asset.width, asset.height, asset.frames);
    const recomputed = hashRgbaFrames(frames);
    if (!Array.isArray(asset.frameHashes) || recomputed.join(",") !== asset.frameHashes.join(",")) {
      note(`${uid}: frameHashes 与 PNG 解码内容不一致`);
    }
    const analysis = analyzeFrames(frames, asset.width, asset.height);
    if (analysis.nonEmptyFrames < 2) note(`${uid}: 非空帧只有 ${analysis.nonEmptyFrames}/${asset.frames}（契约要求 ≥2）`);
    if (analysis.distinctHashes < 2) note(`${uid}: 不同帧只有 ${analysis.distinctHashes}/${asset.frames}（契约要求 ≥2）`);
    summary.assets++;
  }

  // ---- blocked 覆盖结论 ----
  if (coverage.projectId !== config.projectId) note(`coverage.projectId=${coverage.projectId}，期望 ${config.projectId}`);
  if (!coverage.project || coverage.project.commit !== config.pinnedCommit) note("coverage.project.commit 与固定版本不一致");
  const blockedIds = new Set();
  const candidates = Array.isArray(coverage.candidates) ? coverage.candidates : [];
  for (const candidate of candidates) {
    const uid = candidate && candidate.uid;
    if (!uid) note("blocked 候选缺少 uid");
    if (candidate.outcome !== "blocked") note(`${uid}: outcome 必须为 blocked`);
    if (typeof candidate.reason !== "string" || candidate.reason.trim().length < 20) note(`${uid}: blocked reason 缺失或过短`);
    if (BANNED_BLOCKED_PHRASES.some((phrase) => String(candidate.reason).includes(phrase))) note(`${uid}: blocked reason 使用了禁止的笼统说法`);
    if (!Array.isArray(candidate.checkedInputs) || !candidate.checkedInputs.length) note(`${uid}: blocked 缺少 checkedInputs`);
    for (const input of candidate.checkedInputs || []) {
      if (!input || typeof input.path !== "string" || !input.path) note(`${uid}: checkedInputs 缺少 path`);
      if (typeof input.exists !== "boolean") note(`${uid}: checkedInputs.exists 必须是布尔值`);
      if (input.exists === true && (!Number.isInteger(input.bytes) || !/^[0-9a-f]{64}$/.test(input.sha256 || ""))) {
        note(`${uid}: checkedInputs 存在文件的 bytes/sha256 非法`);
      }
    }
    if (candidate.previewUrl !== null && candidate.previewUrl !== undefined && !validHttpUrl(candidate.previewUrl)) {
      note(`${uid}: previewUrl=${candidate.previewUrl} 不是合法 HTTP(S) URL`);
    }
    const effect = catalogById.get(candidate.sourceId);
    if (!effect) note(`${uid}: blocked sourceId 不在 catalog`);
    else {
      if (blockedIds.has(effect.id)) note(`${uid}: blocked 重复`);
      blockedIds.add(effect.id);
      if (mediaIds.has(effect.id)) note(`${uid}: 同时出现在 media 与 blocked`);
    }
    summary.blocked++;
  }

  // ---- 覆盖完整性 ----
  for (const effect of catalogProject.effects) {
    const inMedia = mediaIds.has(effect.id);
    const inBlocked = blockedIds.has(effect.id);
    if (!inMedia && !inBlocked) note(`${config.projectId}:${effect.id} 既没有 media 也没有 blocked 结论`);
    if (inMedia && inBlocked) note(`${config.projectId}:${effect.id} 同时出现在 media 与 blocked`);
  }
  for (const sourceId of mediaIds) if (!catalogById.has(sourceId)) note(`${config.projectId}:${sourceId} 不在 catalog`);

  // ---- 两项目合计预算（OGL + Proton 共 44 条 ≤6 MiB）----
  const combined = summarizeCombinedMedia(root);
  if (combined.error) note(combined.error);
  else if (combined.bytes > totalBudgetBytes) note(`两项目帧条合计 ${combined.bytes} 字节 > 预算 ${totalBudgetBytes}（≤6 MiB）`);
  summary.combinedBytes = combined.bytes;
  summary.combinedAssets = combined.assets;

  return { problems, summary };
}

/** 汇总所有已烘焙项目的 media 字节（用于 44 条合计 ≤6 MiB 的契约）。 */
export function summarizeCombinedMedia(root = MODULE_ROOT) {
  const dir = join(root, "gallery", "sources");
  const targets = [
    { projectId: "ogl", file: join(dir, "media-ogl.json") },
    { projectId: "proton", file: join(dir, "media-proton.json") },
  ];
  let bytes = 0;
  let assets = 0;
  for (const target of targets) {
    if (!existsSync(target.file)) return { error: `缺少 ${target.file}（44 条合计预算需要两个项目的 media index）`, bytes, assets };
    const index = JSON.parse(readFileSync(target.file, "utf8"));
    for (const asset of index.assets || []) {
      const abs = join(root, asset.file);
      if (!existsSync(abs)) return { error: `缺少 ${asset.file}`, bytes, assets };
      bytes += statSync(abs).size;
      assets++;
    }
  }
  return { error: null, bytes, assets };
}

/** 简单的断言汇总器：收集问题并以 exit code 1 退出。 */
export function runReport({ name, problems, summary, startedAt }) {
  const elapsed = ((performance.now() - startedAt) / 1000).toFixed(2);
  if (problems.length) {
    for (const problem of problems) console.error(`[${name}] FAIL ${problem}`);
    console.error(`[${name}] 失败：${problems.length} 个问题（${elapsed}s）`);
    process.exitCode = 1;
    return false;
  }
  console.log(
    `[${name}] ok：${summary.assets} 个 media 资产 / ${summary.frames} 帧 / ${(summary.bytes / 1024).toFixed(1)} KB；` +
      `blocked ${summary.blocked} 条；两项目合计 ${summary.combinedAssets} 个资产 / ${(summary.combinedBytes / 1024).toFixed(1)} KB（≤6 MiB）；${elapsed}s`
  );
  return true;
}