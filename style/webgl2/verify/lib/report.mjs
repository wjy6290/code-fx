// Report rendering for the WebGL2 verification runner (zero dependencies).
// Produces both a machine-readable report.json and a human-readable report.md plus perf.json.

import fs from "node:fs";
import path from "node:path";

const S = (v) => (v === null || v === undefined ? "—" : String(v));

function esc(value) {
  return String(value ?? "—")
    .replace(/\r?\n/g, "<br>")
    .replace(/\|/g, "\\|");
}

function fmt(value, digits = 3) {
  if (typeof value !== "number" || !Number.isFinite(value)) return "—";
  const f = 10 ** digits;
  return String(Math.round(value * f) / f);
}

function statusLabel(status) {
  switch (status) {
    case "PASS":
      return "PASS";
    case "FAIL":
      return "FAIL";
    case "UNVERIFIED":
      return "UNVERIFIED";
    default:
      return status ?? "INFO";
  }
}

/** Convert a summary object to median/p95 text. */
function statsRow(summary) {
  if (!summary) return { count: "—", median: "—", p95: "—", min: "—", max: "—" };
  return {
    count: `${S(summary.valid ?? summary.count)}/${S(summary.count)}`,
    median: fmt(summary.median),
    p95: fmt(summary.p95),
    min: fmt(summary.min),
    max: fmt(summary.max),
  };
}

function groupResults(results) {
  /** @type {Map<string, any[]>} */
  const groups = new Map();
  for (const item of results) {
    const key = item.group ?? "其他";
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(item);
  }
  return groups;
}

export function summarizeResults(results) {
  const counts = { PASS: 0, FAIL: 0, UNVERIFIED: 0, INFO: 0, total: results.length };
  for (const item of results) {
    const key = item.status in counts ? item.status : "INFO";
    counts[key] += 1;
  }
  return counts;
}

function resultTable(items) {
  const rows = [
    "| 状态 | 检查项 | 期望 | 实际 |",
    "|---|---|---|---|",
    ...items.map((item) => `| ${statusLabel(item.status)} | ${esc(item.title)} | ${esc(item.expected ?? "")} | ${esc(item.actual ?? "")} |`),
  ];
  return rows.join("\n");
}

function resultsDetail(items) {
  const failing = items.filter((item) => item.status !== "PASS" && item.status !== "INFO");
  if (!failing.length) return "";
  const parts = ["", "**非 PASS 项细节：**", ""];
  for (const item of failing) {
    parts.push(`- \`${item.id}\` **${item.status}** — ${item.title}`);
    if (item.detail) {
      const text = typeof item.detail === "string" ? item.detail : JSON.stringify(item.detail, null, 2);
      parts.push("");
      parts.push("  ```json");
      parts.push(
        text
          .split("\n")
          .slice(0, 40)
          .map((line) => "  " + line)
          .join("\n")
      );
      parts.push("  ```");
    }
  }
  return parts.join("\n");
}

function performanceSection(perf, results) {
  if (!perf) return "_未采集性能数据。_";
  const statusOf = (id) => results?.find((r) => r.id === id)?.status ?? "—";
  const shortOf = (id) => (typeof id === "string" && id.includes(":") ? id.split(":").slice(1).join(":") : String(id));
  const lines = [];
  lines.push(`**协议**：canvas ${S(perf.protocol?.width)}×${S(perf.protocol?.height)}、dpr=${S(perf.protocol?.dpr)}、暖机 ${S(perf.protocol?.warmup)} 帧、紧循环采样 ${S(perf.protocol?.frames)} 帧、rAF 播放 ${S(perf.protocol?.rafFrames)} 帧；GPU timer 样本异步回读，\`GPU_DISJOINT_EXT\` 为真的整帧丢弃。`);
  lines.push("");
  const sampled = Object.entries(perf.effects ?? {}).filter(([, data]) => data && !data.error && data.status);
  if (sampled.length) {
    lines.push("**采样对象**（引擎 status() 回读）：");
    lines.push("");
    lines.push("| 特效 | seed | palette | canvas | HDR | timerQuery | renderer |");
    lines.push("|---|---|---|---|---|---|---|");
    for (const [id, data] of sampled) {
      const s = data.status ?? {};
      lines.push(`| ${esc(id)} | ${S(s.seed)} | ${esc(s.palette)} | ${S(s.width)}×${S(s.height)} | ${S(s.hdr)} | ${S(s.timerQuery)} | ${esc(s.renderer)} |`);
    }
    lines.push("");
  }
  lines.push("| 状态 | 特效 | 指标 | 样本(有效/总) | median | p95 | min | max | 备注 |");
  lines.push("|---|---|---|---|---|---|---|---|---|");
  for (const [id, data] of Object.entries(perf.effects ?? {})) {
    if (!data || data.error) {
      lines.push(`| FAIL | ${esc(id)} | 性能采样 | — | — | — | — | — | ${esc(data?.error ?? "失败")} |`);
      continue;
    }
    const short = shortOf(id);
    const cpuStatus = statusOf(`perf.${short}.cpu`);
    const rafStatus = statusOf(`perf.${short}.raf`);
    const gpuStatus = statusOf(`perf.${short}.gpu`);
    const cpu = statsRow(data.tight?.cpu);
    lines.push(`| ${cpuStatus} | ${esc(id)} | CPU 提交 tight-loop (ms) | ${cpu.count} | ${cpu.median} | ${cpu.p95} | ${cpu.min} | ${cpu.max} | 300 帧固定时间步进 |`);
    const rafCpu = statsRow(data.raf?.cpu);
    lines.push(`| ${rafStatus} | ${esc(id)} | CPU 提交 rAF (ms) | ${rafCpu.count} | ${rafCpu.median} | ${rafCpu.p95} | ${rafCpu.min} | ${rafCpu.max} | rAF 播放 |`);
    const interval = statsRow(data.raf?.frameInterval);
    lines.push(`| ${rafStatus} | ${esc(id)} | rAF 间隔 (ms) | ${interval.count} | ${interval.median} | ${interval.p95} | ${interval.min} | ${interval.max} | 实际帧间隔（≈${fmt(data.raf?.fps, 1)} fps） |`);
    const gpu = data.tight?.gpu ?? null;
    if (gpu && gpu.available) {
      lines.push(
        `| ${gpuStatus} | ${esc(id)} | GPU timer (ms) | ${S(gpu.samples)}/${S(gpu.totalSamples)} | ${fmt(gpu.medianMs)} | ${fmt(gpu.p95Ms)} | — | — | disjoint 丢弃 ${S(gpu.disjointSamples)}（引擎滑动窗口 ≤240 样本） |`
      );
    } else {
      lines.push(`| ${gpuStatus} | ${esc(id)} | GPU timer | unmeasurable | — | — | — | — | ${esc(gpu?.reason ?? data.gpuReason ?? "unknown")} |`);
    }
    lines.push(`| — | ${esc(id)} | 紧循环 ${S(data.tight?.frames)} 帧总耗时 (ms) | — | ${fmt(data.tight?.loopMs, 1)} | — | — | — | 提交吞吐 ${fmt(data.tight?.effectiveFps, 1)} 帧/秒 |`);
  }
  return lines.join("\n");
}

function screenshotSection(screenshots) {
  if (!screenshots?.length) return "_未抓取关键帧截图。_";
  const slash = (p) => String(p ?? "").replace(/\\/g, "/");
  const lines = [];
  lines.push("| 状态 | 特效 | t (s) | 文件 | 字节 | alpha>0 占比 | 平均亮度 | max RGB | hashFrame | 契约阶段 |");
  lines.push("|---|---|---|---|---|---|---|---|---|---|");
  for (const shot of screenshots) {
    lines.push(
      `| ${shot.ok ? "PASS" : "FAIL"} | ${esc(shot.effect)} | ${fmt(shot.t, 2)} | \`${esc(slash(shot.relativePath ?? shot.path))}\` | ${S(shot.bytes)} | ${fmt(shot.stats?.alphaGt0Ratio, 3)} | ${fmt(shot.stats?.meanLuma, 1)} | ${esc((shot.stats?.maxRGB ?? []).join(","))} | ${S(shot.hash)} | ${esc(shot.stage)} |`
    );
  }
  return lines.join("\n");
}

function crossRendererSection(cross) {
  if (!cross) return "_未做跨渲染器对比。_";
  if (cross.status === "UNVERIFIED") {
    return `**UNVERIFIED** — ${esc(cross.reason)}`;
  }
  const slash = (p) => String(p ?? "").replace(/\\/g, "/");
  const lines = [];
  lines.push(`SwiftShader renderer: \`${esc(cross.renderer)}\`；对比口径：忽略参考图中 alpha=0 的像素，对 RGBA 四通道求绝对差；阈值 mean ≤ 3/255、p99 ≤ 24/255。`);
  lines.push("");
  lines.push("| 状态 | 特效 | t (s) | 可见像素 | mean | mean(归一化) | p99 | p99(归一化) | max | 软件渲染截图 |");
  lines.push("|---|---|---|---|---|---|---|---|---|---|");
  for (const row of cross.frames ?? []) {
    lines.push(
      `| ${row.ok ? "PASS" : "FAIL"} | ${esc(row.effect)} | ${fmt(row.t, 2)} | ${S(row.samples)} | ${fmt(row.mean, 3)} | ${fmt(row.meanNormalized, 5)} | ${fmt(row.p99, 3)} | ${fmt(row.p99Normalized, 5)} | ${S(row.max)} | ${row.softwareScreenshot ? `\`${esc(slash(row.softwareScreenshot))}\`` : "—"} |`
    );
  }
  lines.push("");
  lines.push(`**总体：${cross.pass ? "PASS" : "FAIL"}**${cross.note ? ` — ${esc(cross.note)}` : ""}`);
  return lines.join("\n");
}

function previewSection(preview) {
  if (!preview) return "_预览页未就绪/未验证。_";
  const lines = [];
  if (preview.skipped) return `_跳过：${esc(preview.reason)}_`;
  lines.push("| 页面/参数 | 状态 | 实际 | 证据 |");
  lines.push("|---|---|---|---|");
  for (const row of preview.checks ?? []) {
    lines.push(`| ${esc(row.title)} | ${statusLabel(row.status)} | ${esc(row.actual)} | ${esc(row.evidence ?? "")} |`);
  }
  return lines.join("\n");
}

/**
 * Build the machine-readable report object.
 * @param {any} ctx
 */
export function buildReportJson(ctx) {
  return {
    schema: "style/webgl2/verify-report@1",
    meta: {
      startedAt: ctx.startedAt,
      endedAt: ctx.endedAt,
      durationMs: ctx.durationMs,
      command: ctx.command,
      node: ctx.nodeVersion,
      platform: ctx.platform,
      exitCode: ctx.exitCode,
      result: ctx.summary?.FAIL ? "FAIL" : ctx.summary?.UNVERIFIED ? "PASS_WITH_UNVERIFIED" : "PASS",
    },
    environment: ctx.environment,
    capabilities: ctx.capabilities,
    catalog: ctx.catalog,
    summary: ctx.summary,
    results: ctx.results,
    performance: ctx.perf,
    screenshots: ctx.screenshots,
    crossRenderer: ctx.crossRenderer,
    preview: ctx.preview,
    console: {
      unexpectedErrors: ctx.unexpectedConsoleErrors,
      expectedErrorsFromNegativeTests: ctx.expectedConsoleErrors,
      pageErrors: ctx.pageErrors,
      harnessPageErrors: ctx.harnessPageErrors,
    },
    notes: ctx.notes,
    limitations: ctx.limitations ?? [],
  };
}

/**
 * Render the human-readable markdown report.
 * @param {any} ctx
 */
export function renderMarkdown(ctx) {
  const lines = [];
  const counts = ctx.summary ?? summarizeResults(ctx.results ?? []);
  const verdict = counts.FAIL > 0 ? "FAIL" : counts.UNVERIFIED > 0 ? "PASS（含未验证项）" : "PASS";
  lines.push("# style/webgl2 · WebGL2 浏览器验证报告");
  lines.push("");
  lines.push(`- 生成时间：${ctx.endedAt ?? S(new Date().toISOString())}（耗时 ${fmt((ctx.durationMs ?? 0) / 1000, 1)}s）`);
  lines.push(`- 命令：\`${S(ctx.command)}\``);
  lines.push(`- Node：${S(ctx.nodeVersion)}；平台：${S(ctx.platform)}`);
  lines.push(`- **结论：${verdict}**（exit ${S(ctx.exitCode)}）；PASS ${counts.PASS} / FAIL ${counts.FAIL} / UNVERIFIED ${counts.UNVERIFIED}${counts.INFO ? ` / INFO ${counts.INFO}` : ""}（共 ${counts.total} 项）`);
  if (ctx.notes?.length) {
    lines.push("");
    for (const note of ctx.notes) lines.push(`> ${esc(note)}`);
  }
  lines.push("");

  // 1. Environment
  lines.push("## 1. 环境与能力");
  lines.push("");
  const env = ctx.environment ?? {};
  lines.push("| 项 | 值 |");
  lines.push("|---|---|");
  lines.push(`| OS | ${esc(env.os)} |`);
  lines.push(`| Node | ${esc(env.node)} |`);
  lines.push(`| Chrome | ${esc(env.chromeVersion)} |`);
  lines.push(`| Chrome 路径 | \`${esc(env.chromePath)}\` |`);
  if (env.dependencies) {
    lines.push(`| style/webgl2 依赖摘要 | \`${esc(env.dependencies.digest)}\`（${S(env.dependencies.fileCount)} 个文件，verify/ 除外） |`);
    if (env.dependencies.changedDuringRun?.length) {
      lines.push(`| 运行期间依赖变更 | **${env.dependencies.changedDuringRun.length} 个文件被修改（本次结果可能过期，建议重跑）** |`);
    }
  }
  lines.push(`| User-Agent | ${esc(env.userAgent)} |`);
  lines.push(`| GPU renderer (unmasked) | ${esc(env.unmaskedRenderer ?? env.renderer)} |`);
  lines.push(`| GPU vendor (unmasked) | ${esc(env.unmaskedVendor ?? env.vendor)} |`);
  lines.push(`| GL_VERSION | ${esc(env.glVersion)} |`);
  lines.push(`| GLSL | ${esc(env.shadingLanguageVersion)} |`);
  lines.push(`| dpr | ${esc(env.dpr)} |`);
  lines.push(`| 画布（设计/报告） | ${esc(env.width)}×${esc(env.height)} |`);
  lines.push(`| 默认 seed / palette | ${esc(env.seed)} / ${esc(env.palette)} |`);
  lines.push("");
  const caps = ctx.capabilities ?? {};
  lines.push("| 能力 | 结果 |");
  lines.push("|---|---|");
  lines.push(`| WebGL2 | ${caps.webgl2 ? "可用" : "不可用"} |`);
  lines.push(`| EXT_color_buffer_float | ${caps.capabilities?.colorBufferFloat ? "可用" : "缺失"} |`);
  lines.push(`| EXT_color_buffer_half_float | ${caps.capabilities?.colorBufferHalfFloat ? "可用" : "缺失"} |`);
  lines.push(`| EXT_disjoint_timer_query_webgl2 | ${caps.capabilities?.timerQuery ? "可用" : "缺失"} |`);
  lines.push(`| WEBGL_lose_context | ${caps.capabilities?.loseContext ? "可用" : "缺失"} |`);
  lines.push(`| WEBGL_debug_renderer_info | ${caps.capabilities?.debugRenderer ? "可用" : "缺失"} |`);
  lines.push("");

  // 2..N test result groups (groups with dedicated evidence sections are rendered below instead)
  const groups = groupResults(ctx.results ?? []);
  const dedicatedGroups = new Set(["截图", "性能", "跨渲染器", "预览页"]);
  let index = 2;
  const groupTitles = {
    "目录契约": "目录契约（catalog.js）",
    "能力探测": "能力探测",
    "状态接口": "实例状态接口（status / readPixels / hashFrame）",
    "确定性": "确定性（render/hashFrame）",
    "帧语义": "帧语义（透明空帧 / 尺寸映射）",
    "生命周期": "生命周期（create/dispose）",
    "上下文丢失": "上下文丢失与恢复",
    "降级": "强制降级（LDR / 无 timer / 无 WebGL2）",
    "截图": "关键帧截图（harness 页面）",
    "性能": "性能",
    "跨渲染器": "跨渲染器容差（SwiftShader）",
    "预览页": "预览页（preview.html）",
    "控制台": "控制台与页面异常",
    "内部": "验证脚本内部异常",
  };
  for (const [group, items] of groups) {
    if (dedicatedGroups.has(group)) continue;
    lines.push(`## ${index}. ${groupTitles[group] ?? group}`);
    lines.push("");
    lines.push(resultTable(items));
    const detail = resultsDetail(items);
    if (detail) lines.push(detail);
    lines.push("");
    index += 1;
  }

  // Screenshots detail (paths + auto checks + visual review)
  lines.push(`## ${index}. 关键帧截图明细`);
  lines.push("");
  lines.push(screenshotSection(ctx.screenshots));
  lines.push("");
  if (ctx.visualReview) {
    lines.push("### 人工目视复核（read_image 逐张查看）");
    lines.push("");
    lines.push(ctx.visualReview.trim());
    lines.push("");
  }
  index += 1;

  // Performance
  lines.push(`## ${index}. 性能`);
  lines.push("");
  lines.push(performanceSection(ctx.perf, ctx.results));
  lines.push("");
  index += 1;

  // Cross renderer
  lines.push(`## ${index}. 跨渲染器容差（SwiftShader）`);
  lines.push("");
  lines.push(crossRendererSection(ctx.crossRenderer));
  lines.push("");
  index += 1;

  // Preview
  lines.push(`## ${index}. 预览页验证`);
  lines.push("");
  lines.push(previewSection(ctx.preview));
  lines.push("");

  // Unverified / limitations
  const unverified = (ctx.results ?? []).filter((r) => r.status === "UNVERIFIED");
  lines.push("## 未验证项与限制");
  lines.push("");
  if (!unverified.length && !ctx.notes?.length && !ctx.limitations?.length) lines.push("- 无。");
  for (const item of unverified) lines.push(`- \`${item.id}\`：${item.title} — ${esc(item.actual ?? "")}`);
  if (ctx.limitations?.length) for (const item of ctx.limitations) lines.push(`- ${esc(item)}`);
  lines.push("");

  // Console
  lines.push("## 附录：控制台与页面异常明细");
  lines.push("");
  const unexpected = ctx.unexpectedConsoleErrors ?? [];
  const expected = ctx.expectedConsoleErrors ?? [];
  lines.push(`- 非预期 console.error / uncaught exception：**${unexpected.length}**`);
  for (const err of unexpected.slice(0, 40)) lines.push(`  - \`${esc(err.kind)}\` ${esc(err.text)}${err.url ? ` (${esc(err.url)})` : ""}`);
  lines.push(`- 负向测试期间（预期内的 create 失败）记录：${expected.length}`);
  for (const err of expected.slice(0, 20)) lines.push(`  - \`${esc(err.kind)}\` ${esc(err.text)}`);
  if (ctx.pageErrors?.length) {
    lines.push(`- 页面 window.onerror/unhandledrejection：${ctx.pageErrors.length}`);
    for (const err of ctx.pageErrors.slice(0, 20)) lines.push(`  - \`${esc(err.kind)}\` ${esc(err.message)}`);
  }
  lines.push("");

  lines.push("## 复现方式");
  lines.push("");
  lines.push("```powershell");
  lines.push("node style/webgl2/verify/run.mjs");
  lines.push("```");
  lines.push("");
  lines.push("证据目录：`work/tmp/fx-webgl2/`（gitignored）；截图：`work/tmp/fx-webgl2/shots/`。");
  lines.push("");
  return lines.join("\n");
}

/** Write report.json / report.md / perf.json into `evidenceDir`. */
export function writeReports(evidenceDir, ctx) {
  const reportJson = buildReportJson(ctx);
  const reportMd = renderMarkdown(ctx);
  const jsonPath = path.join(evidenceDir, "report.json");
  const mdPath = path.join(evidenceDir, "report.md");
  const perfPath = path.join(evidenceDir, "perf.json");
  fs.writeFileSync(jsonPath, JSON.stringify(reportJson, null, 2), "utf8");
  fs.writeFileSync(mdPath, reportMd, "utf8");
  if (ctx.perf) fs.writeFileSync(perfPath, JSON.stringify(ctx.perf, null, 2), "utf8");
  return { jsonPath, mdPath, perfPath: ctx.perf ? perfPath : null };
}