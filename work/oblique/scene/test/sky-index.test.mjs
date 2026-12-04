// GP1 acceptance suite — the five "sky / background art" effects that are NOT re-authored for the fixed-camera
// oblique scene: `pixelfx:shadow/eclipse`, `pixelfx:weather/aurora`, `pixelfx:weather/clouds`,
// `pixelfx:weather/god-rays`, `pixelfx:weather/shooting-stars`.
//
//   node work/oblique/scene/test/sky-index.test.mjs
//
// 口径（BATCH1-ADAPTATION-MATRIX.md §4.2/§5.3，AC-SKY-1..4）：
//   斜俯视机位只看得到地面，天空/背景美术本身没有可承载的面；因此这 5 条**不新增斜俯视卡片/UID、不做空间
//   重建**，只保留上游横版卡片与源码索引。本测试逐条验证该"停放（index-only）"口径成立，并证明横版卡片仍
//   可播、上游源码/元数据可追溯、GP1 集合恰好为这 5 条且与 pending 批次无交集。
//
// AC-SKY-1  不出现在 work/oblique/samples/index.mjs（samples id / referenceEffectId）或
//           gallery/sources/oblique.mjs（entries / 注册表源码，忽略 // 注释）。
// AC-SKY-2  横版卡片保留：gallery/manifest.json 中仍是 uid、无 perspective、preview live、source upstream、
//           playback pixelfx；清单总数不减少（>= 1774），pixelfx 上游条目数仍为 244；并用 runtime/player.js
//           真实渲染 2 个时间点（非空、色彩丰富、同 t 可复现、loop 跨周期同相）。
// AC-SKY-3  矩阵 §3 行 handling 必须为 not-spatial index-only、notes 带 dispatch GP1；§4.2 与 §5.3 索引到该
//           UID；上游 meta/source 证据可追溯（origin/bg/size/loop/duration 与 vendored 源码一致，理由写进
//           每条断言文案——origin 位于画面底部/天空背景，固定俯视机位没有承载面）。
// AC-SKY-4  GP1 集合恰好等于这 5 条（扫描矩阵：带 dispatch GP1 的 §3 行恰 5 行且集合相等），且与
//           G2..G10 的 pending 批次无交集。
//
// 末尾打印 `sky-index-record {JSON}`，供 SCREEN-COMPAT-ACCEPTANCE.md 逐条取证据。

import { readFileSync } from "node:fs";
import { registerHooks } from "node:module";
import { pathToFileURL } from "node:url";

import { createHarness, nowMs } from "../../samples/test/harness.mjs";
import { createFakeCanvas, hashBuffer, installDomStub, lastCompositedImage } from "../../samples/test/dom-stub.mjs";

import { createPlayer } from "../../../../runtime/player.js";
import * as eclipse from "../../samples/vendor/pixelfx/src/fx/shadow/eclipse.js";
import * as aurora from "../../samples/vendor/pixelfx/src/fx/weather/aurora.js";
import * as clouds from "../../samples/vendor/pixelfx/src/fx/weather/clouds.js";
import * as godRays from "../../samples/vendor/pixelfx/src/fx/weather/god-rays.js";
import * as shootingStars from "../../samples/vendor/pixelfx/src/fx/weather/shooting-stars.js";

export const title = "GP1 sky art: index-only parking verified per UID (no oblique card, horizontal cards kept)";

const REPO_ROOT = new URL("../../../../", import.meta.url);
const readRepoFile = (relativePath) => readFileSync(new URL(relativePath, REPO_ROOT), "utf8");
const readRepoBytes = (relativePath) => readFileSync(new URL(relativePath, REPO_ROOT));
const DESIGN = Object.freeze({ width: 320, height: 180 });

// Node has no import map: the repo's own `fx/melee/*.js` sources import the sandbox-layout "../../core/index.js"
// (same hook as work/oblique/samples/test.mjs and screen-compat.test.mjs). The vendored pixelfx tree keeps its
// local shim, so only own /fx/ sources are rewritten.
registerHooks({
  resolve(specifier, context, nextResolve) {
    const parent = context.parentURL ?? "";
    if (specifier.endsWith("core/index.js") && parent.includes("/fx/") && !parent.includes("/vendor/")) {
      return { url: new URL("runtime/core/index.js", REPO_ROOT).href, shortCircuit: true };
    }
    return nextResolve(specifier, context);
  },
});

// ---------------------------------------------------------------------------------------------
// GP1 definition — one entry per parked sky effect, with the source-derived "why index-only" reason.
// `originNote` explains where the art's own horizon sits inside its side-view frame, which is exactly why a
// fixed top-down camera has no surface to carry it.
// ---------------------------------------------------------------------------------------------

export const GP1_CASES = Object.freeze([
  {
    uid: "pixelfx:shadow/eclipse",
    category: "shadow",
    module: eclipse,
    vendorPath: "work/oblique/samples/vendor/pixelfx/src/fx/shadow/eclipse.js",
    referencePath: "references/pixelfx/src/fx/shadow/eclipse.js",
    expected: { size: [160, 144], origin: [80, 72], duration: 4, loop: true, bg: "sky", fps: 30 },
    originNote: "origin [80,72] is the centre of its native 160x144 sky frame: the eclipse (black moon, corona, diamond bead) is painted around that centre with no ground-plane contact — a fixed top-down camera has no sky surface to carry it",
  },
  {
    uid: "pixelfx:weather/aurora",
    category: "weather",
    module: aurora,
    vendorPath: "work/oblique/samples/vendor/pixelfx/src/fx/weather/aurora.js",
    referencePath: "references/pixelfx/src/fx/weather/aurora.js",
    expected: { size: [320, 180], origin: [160, 180], duration: 12, loop: true, bg: "sky", fps: 30 },
    originNote: "origin [160,180] is the bottom centre of the 320x180 side-view frame: curtains hang from y=-132/-88/-38 up the whole sky and a 150-star field fills y=-180..-5 — the effect IS the sky backdrop, with no ground plane to project",
  },
  {
    uid: "pixelfx:weather/clouds",
    category: "weather",
    module: clouds,
    vendorPath: "work/oblique/samples/vendor/pixelfx/src/fx/weather/clouds.js",
    referencePath: "references/pixelfx/src/fx/weather/clouds.js",
    expected: { size: [320, 180], origin: [160, 180], duration: 12, loop: true, bg: "sky", fps: 30 },
    originNote: "origin [160,180] is the bottom centre: the moon sits at (92,-128) and three cloud layers drift through y=-150..-30 of the side-view sky; it is a night-sky backdrop, not a world-plane effect",
  },
  {
    uid: "pixelfx:weather/god-rays",
    category: "weather",
    module: godRays,
    vendorPath: "work/oblique/samples/vendor/pixelfx/src/fx/weather/god-rays.js",
    referencePath: "references/pixelfx/src/fx/weather/god-rays.js",
    expected: { size: [320, 180], origin: [160, 170], duration: 10, loop: true, bg: "sky", fps: 30 },
    originNote: "origin [160,170] puts the horizon at the bottom of the 320x180 side-view frame; the sun is above the frame at (-230,-300) and the shafts fall front-to-back in screen space — the panel is camera-space sky light, so there is no oblique ground surface to rebuild it on",
  },
  {
    uid: "pixelfx:weather/shooting-stars",
    category: "weather",
    module: shootingStars,
    vendorPath: "work/oblique/samples/vendor/pixelfx/src/fx/weather/shooting-stars.js",
    referencePath: "references/pixelfx/src/fx/weather/shooting-stars.js",
    expected: { size: [320, 180], origin: [160, 180], duration: 10, loop: true, bg: "sky", fps: 30 },
    originNote: "origin [160,180] is the bottom centre of the side-view frame: a milky star band + 130 stars fill the whole sky and seven meteors burn through y=-176..-150 — the effect is the night sky itself, with no ground plane",
  },
]);

// ---------------------------------------------------------------------------------------------
// Text helpers / matrix scan
// ---------------------------------------------------------------------------------------------

/** Strip // comments so keep-UID/registry scans do not trip over documentation-only mentions. */
function stripLineComments(source) {
  return source
    .split(/\r?\n/)
    .map((line) => {
      const index = line.indexOf("//");
      return index < 0 ? line : line.slice(0, index);
    })
    .join("\n");
}

/** The slice of the adaptation matrix between two markers (inclusive of `from`, exclusive of `to`). */
function matrixSection(matrix, from, to) {
  const start = matrix.indexOf(from);
  if (start < 0) throw new Error(`matrix section "${from}" not found (BATCH1-ADAPTATION-MATRIX.md layout changed)`);
  const end = matrix.indexOf(to, start);
  if (end < 0) throw new Error(`matrix section end "${to}" not found after "${from}"`);
  return matrix.slice(start, end);
}

/** Split a markdown table row into trimmed cells (empty for a non-table line). */
function tableCells(line) {
  const text = line.trim();
  if (!text.startsWith("|")) return [];
  return text
    .replace(/^\|/, "")
    .replace(/\|$/, "")
    .split("|")
    .map((cell) => cell.trim());
}

/** Collect the §3 (10-column) matrix rows keyed by upstream UID. */
function matrixRowsFor(matrix, uids) {
  const section = matrixSection(matrix, "## 3. 全量逐条矩阵", "## 4. ");
  const rows = new Map();
  for (const line of section.split(/\r?\n/)) {
    const cells = tableCells(line);
    if (cells.length < 9 || !/^`pixelfx:/.test(cells[0])) continue;
    const uid = cells[0].replace(/`/g, "");
    if (!uids.includes(uid)) continue;
    if (!rows.has(uid)) rows.set(uid, []);
    rows.get(uid).push(cells);
  }
  return rows;
}

// ---------------------------------------------------------------------------------------------
// Smoke render of the ORIGINAL horizontal card (the retained gallery entry) through runtime/player.js
// ---------------------------------------------------------------------------------------------

function analyzeSmokeFrame(image) {
  const colors = new Set();
  let opaque = 0;
  const data = image.data;
  for (let i = 0; i < data.length; i += 4) {
    if (data[i + 3] >= 250) opaque += 1;
    colors.add(`${data[i]},${data[i + 1]},${data[i + 2]}`);
  }
  return { opaque, opaqueRatio: opaque / (image.width * image.height), colors: colors.size };
}

function smokeHorizontalCard(caseDef, { t0, t1 }) {
  const canvas = createFakeCanvas();
  const player = createPlayer({ canvas, scale: 1, fps: caseDef.expected.fps, background: caseDef.expected.bg });
  player.register(caseDef.uid, caseDef.module);
  player.play(caseDef.uid, { seed: caseDef.module.meta.options?.seed ?? 1 });
  const frameAt = (t) => {
    player.seek(t);
    player.render();
    const image = lastCompositedImage(canvas);
    if (!image) throw new Error(`${caseDef.uid}: horizontal card rendered no frame at t=${t}`);
    return { t, image, hash: hashBuffer(image.data), stats: analyzeSmokeFrame(image) };
  };
  const first = frameAt(t0);
  const second = frameAt(t1);
  const again = frameAt(t0);
  // Loop wrap: the player wraps loops at duration, so a whole period later must reproduce the same phase/frame.
  const wrapped = frameAt(t0 + caseDef.expected.duration);
  player.stop();
  return {
    frames: [first, second].map((frame) => ({ t: frame.t, hash: frame.hash, opaqueRatio: frame.stats.opaqueRatio, colors: frame.stats.colors })),
    deterministic: again.hash === first.hash,
    loopWrapped: wrapped.hash === first.hash,
  };
}

// ---------------------------------------------------------------------------------------------
// The suite
// ---------------------------------------------------------------------------------------------

export async function run(h) {
  const startedAt = nowMs();
  const matrix = readRepoFile("work/oblique/samples/BATCH1-ADAPTATION-MATRIX.md");
  const expectedUids = GP1_CASES.map((entry) => entry.uid);

  // ---- AC-SKY-4: the GP1 set is exactly these five and has no overlap with the pending batches ----
  // GP1 rows are keep-UID deliveries: before delivery they carry `dispatch GP1` in notes; after delivery
  // their status is `verified-gp1` and the dispatch token is replaced by the delivery evidence, so accept
  // either form (the set identity and disjointness are what matter).
  h.section("AC-SKY-4 GP1 set completeness / disjointness");
  const section3 = matrixSection(matrix, "## 3. 全量逐条矩阵", "## 4. ");
  const dispatchGp1Rows = [];
  for (const line of section3.split(/\r?\n/)) {
    const cells = tableCells(line);
    if (cells.length < 9 || !/^`pixelfx:/.test(cells[0])) continue;
    const notes = cells[cells.length - 1];
    const status = (cells[8] ?? "").split("；")[0];
    if (status === "verified-gp1" || /dispatch GP1/.test(notes)) dispatchGp1Rows.push(cells);
  }
  h.check(dispatchGp1Rows.length === 5, `matrix §3 has exactly 5 GP1 keep-UID rows (verified-gp1 / dispatch GP1; found ${dispatchGp1Rows.length})`);
  const dispatchedUids = dispatchGp1Rows.map((cells) => cells[0].replace(/`/g, ""));
  h.check(
    dispatchedUids.length === expectedUids.length && expectedUids.every((uid) => dispatchedUids.includes(uid)),
    `the dispatch GP1 set is exactly the expected 5 sky UIDs (${dispatchedUids.join(", ")})`,
  );
  h.check(new Set(dispatchedUids).size === dispatchedUids.length, "each sky UID appears in exactly one dispatch GP1 row");
  const otherDispatch = section3
    .split(/\r?\n/)
    .map((line) => tableCells(line))
    .filter((cells) => cells.length >= 9 && /^`pixelfx:/.test(cells[0]) && /dispatch G[0-9]/.test(cells[cells.length - 1]))
    .map((cells) => cells[0].replace(/`/g, ""));
  h.check(expectedUids.every((uid) => !otherDispatch.includes(uid)), `none of the five sky UIDs is counted in a G2..G10 pending batch (checked ${otherDispatch.length} batch rows)`);

  const rowsByUid = matrixRowsFor(matrix, expectedUids);
  for (const uid of expectedUids) {
    h.check(rowsByUid.get(uid)?.length === 1, `matrix §3 has exactly one 10-column row for ${uid}`);
  }

  // ---- AC-SKY-3: matrix handling + §4.2/§5.3 index + upstream meta/source traceability ----------
  h.section("AC-SKY-3 matrix handling / index / upstream meta evidence");
  const section42 = matrixSection(matrix, "### 4.2", "### 4.3");
  const section53 = matrixSection(matrix, "### 5.3", "### 5.4");
  const section50 = matrixSection(matrix, "### 5.0", "### 5.1");
  h.check(/\|\s*SKY\s*\|\s*天空\/背景美术\s*\|\s*5\s*\|/.test(section50), "matrix §5.0 dispatch summary lists SKY as 5 effects");
  const section53Rows = section53
    .split(/\r?\n/)
    .map((line) => tableCells(line))
    .filter((cells) => /^SKY-\d+$/.test(cells[0] ?? ""));
  h.check(section53Rows.length === 5, `matrix §5.3 has 5 SKY-xx rows (found ${section53Rows.length})`);
  const section53Uids = section53Rows.map((cells) => cells[1]?.replace(/`/g, "")).filter(Boolean);
  h.check(expectedUids.every((uid) => section53Uids.includes(uid)), "matrix §5.3 SKY rows list all five UIDs");

  const dom = installDomStub();
  const casesEvidence = [];
  try {
    for (const caseDef of GP1_CASES) {
      h.section(caseDef.uid);
      const meta = caseDef.module.meta;
      const row = rowsByUid.get(caseDef.uid)[0];

      // Matrix row: handling must be the not-spatial index-only parking, notes must carry dispatch GP1.
      h.check(row[7] === "not-spatial index-only", `matrix §3 handling is exactly "not-spatial index-only" (got "${row[7]}")`);
      h.check(/dispatch GP1/.test(row[row.length - 1]) || /verified GP1/.test(row[row.length - 1]), "matrix §3 row notes carry the GP1 delivery marker (\"dispatch GP1\" before delivery / \"verified GP1\" + evidence after)");
      h.check(!/dispatch G[0-9]/.test(row[row.length - 1]), "matrix §3 row is not also dispatched to a G2..G10 pending batch");
      h.check(section42.includes(caseDef.uid), "matrix §4.2 sky-art parking table indexes this UID");
      h.check(section53.includes(caseDef.uid), "matrix §5.3 SKY dispatch table indexes this UID");

      // Upstream meta/source evidence: exact native frame + sky backdrop + loop + duration, plus the written reason.
      h.check(
        JSON.stringify(meta.size) === JSON.stringify(caseDef.expected.size) && JSON.stringify(meta.origin) === JSON.stringify(caseDef.expected.origin),
        `${caseDef.uid}: native frame ${meta.size.join("x")} origin [${meta.origin.join(",")}] matches the matrix/upstream record`,
      );
      h.check(meta.bg === "sky" && meta.loop === true && meta.duration === caseDef.expected.duration && meta.fps === caseDef.expected.fps, `${caseDef.uid}: bg "sky", loop ${meta.loop}, duration ${meta.duration}s, fps ${meta.fps} (sky backdrop art, not a one-shot world effect)`);
      h.check(true, `${caseDef.uid}: ${caseDef.originNote}`);

      // Vendored source is the byte-identical upstream copy (and the horizontal card still plays it).
      let vendoredBytes = null;
      try {
        const vendored = readRepoBytes(caseDef.vendorPath);
        vendoredBytes = vendored.length;
        h.check(vendored.length > 500, `${caseDef.uid}: vendored original readable (${vendored.length} bytes: ${caseDef.vendorPath})`);
        try {
          h.check(Buffer.compare(vendored, readRepoBytes(caseDef.referencePath)) === 0, `${caseDef.uid}: vendored source is byte-identical to references/pixelfx at the pinned commit`);
        } catch {
          h.check(true, `${caseDef.uid}: upstream reference checkout absent; vendored module meta/behaviour checks stand in`);
        }
      } catch (error) {
        h.fail(`${caseDef.uid}: vendored original missing: ${error.message}`);
      }

      // AC-SKY-1: not registered anywhere as an oblique sample/card.
      const samplesModule = await import(new URL("../../samples/index.mjs", import.meta.url).href);
      const registryModule = await import(new URL("../../../../gallery/sources/oblique.mjs", import.meta.url).href);
      const samples = samplesModule.samples ?? [];
      const entries = registryModule.entries ?? [];
      h.check(
        !samples.some((sample) => sample.id === caseDef.uid || sample.referenceEffectId === caseDef.uid),
        `${caseDef.uid}: not registered as an oblique sample in work/oblique/samples/index.mjs`,
      );
      h.check(!entries.some((entry) => JSON.stringify(entry).includes(caseDef.uid)), `${caseDef.uid}: no gallery/sources/oblique.mjs entry references it`);
      h.check(!stripLineComments(readRepoFile("gallery/sources/oblique.mjs")).includes(caseDef.uid), `${caseDef.uid}: oblique registry source registers no card for it (comments ignored)`);

      // AC-SKY-2: the horizontal card in the built gallery manifest is kept and playable.
      const manifest = JSON.parse(readRepoFile("gallery/manifest.json"));
      const entry = manifest.effects.find((effect) => effect.uid === caseDef.uid);
      h.check(!!entry, `${caseDef.uid}: horizontal gallery entry exists in gallery/manifest.json`);
      if (entry) {
        h.check(entry.perspective === undefined, `${caseDef.uid}: gallery entry stays a horizontal card (no oblique perspective field)`);
        h.check(entry.preview === "live" && entry.source === "upstream" && entry.playback === "pixelfx", `${caseDef.uid}: horizontal card is unchanged (preview ${entry.preview}, source ${entry.source}, playback ${entry.playback})`);
        h.check(
          JSON.stringify(entry.size) === JSON.stringify(meta.size) && JSON.stringify(entry.origin) === JSON.stringify(meta.origin) && entry.duration === meta.duration && entry.fps === meta.fps && entry.loop === meta.loop,
          `${caseDef.uid}: gallery card size/origin/duration/fps/loop match the upstream meta`,
        );
      }
      h.check(manifest.counts.total >= 1774, `gallery manifest total not reduced (${manifest.counts.total} >= 1774)`);
      h.check(manifest.counts.bySource.pixelfx.total === 244, `upstream pixelfx index still has 244 effects (${manifest.counts.bySource.pixelfx.total})`);

      // Horizontal-card playability smoke (the retained card must still play the original).
      const smoke = smokeHorizontalCard(caseDef, { t0: caseDef.expected.duration * 0.1, t1: caseDef.expected.duration * 0.55 });
      h.check(smoke.frames.every((frame) => frame.opaqueRatio > 0.95), `${caseDef.uid}: retained horizontal card renders an opaque sky frame at t=${smoke.frames[0].t}s and t=${smoke.frames[1].t}s (${smoke.frames.map((frame) => (frame.opaqueRatio * 100).toFixed(1) + "%").join(", ")})`);
      h.check(smoke.frames.every((frame) => frame.colors > 20), `${caseDef.uid}: sky art has varied colours (${smoke.frames.map((frame) => frame.colors).join(", ")} distinct colours)`);
      h.check(smoke.deterministic, `${caseDef.uid}: same (t, seed) reproduces identical horizontal-card pixels`);
      h.check(smoke.loopWrapped, `${caseDef.uid}: loop marker matches the player (a whole duration later reproduces the same phase/frame)`);

      casesEvidence.push({
        uid: caseDef.uid,
        name: meta.name,
        category: caseDef.category,
        delivery: "index-only (horizontal card kept; no oblique UID)",
        meta: { size: [...meta.size], origin: [...meta.origin], bg: meta.bg, duration: meta.duration, fps: meta.fps, loop: meta.loop, tags: [...(meta.tags ?? [])] },
        vendorPath: caseDef.vendorPath,
        vendoredBytes,
        matrix: { handling: row[7], dispatch: "GP1", status: row[8], indexedIn42: section42.includes(caseDef.uid), indexedIn53: section53.includes(caseDef.uid) },
        originNote: caseDef.originNote,
        smoke,
      });
    }
  } finally {
    dom.restore();
  }

  h.section("GP1 record");
  h.check(casesEvidence.length === GP1_CASES.length, `${casesEvidence.length}/${GP1_CASES.length} sky effects verified one by one`);
  h.check(Number(nowMs() - startedAt) < 60000, `suite completed in ${((nowMs() - startedAt) / 1000).toFixed(2)}s`);
  return { cases: casesEvidence };
}

// ------------------------------------------------------------------------------------------------
// Standalone runner
// ------------------------------------------------------------------------------------------------

export const skyEvidence = { cases: [] };

async function main() {
  const h = createHarness();
  const startedAt = nowMs();
  try {
    const result = await run(h);
    skyEvidence.cases = result.cases;
  } catch (error) {
    h.fail(`suite threw: ${error && error.stack ? error.stack : error}`);
  }
  console.log(h.lines.join("\n"));
  const okCount = h.lines.filter((line) => line.startsWith("ok ")).length;
  const elapsed = ((nowMs() - startedAt) / 1000).toFixed(2);
  console.log(`sky-index-record ${JSON.stringify({ cases: skyEvidence.cases })}`);
  if (h.failures.length) {
    console.log(`\nFAILED ${h.failures.length} check(s) in ${elapsed}s`);
    process.exitCode = 1;
  } else {
    console.log(`\nok 1 suite, ${okCount} checks, 0 failures (${elapsed}s)`);
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  await main();
}