// 固定镜头 2D 斜俯视原型 · 预览页
//
//  · 左：横版原版（样板 createReferencePlayer）；右：斜俯版本（本仓库场景宿主）
//  · 两边用同一个秒数 render(t)
//  · 样板切换 / 八方向 / 播放暂停 / 重播 / 拖时间轴 / seed / 调试叠层 / 整数倍缩放
//  · 23 的 samples 分支合入后自动出现：从 ../samples/index.mjs 读取 samples 数组
//  · URL 参数 + <pre id="state-json"> 供 headless Chrome 复现与断言（verify-preview.mjs）

import {
  DEBUG_LEGEND,
  DESIGN,
  DIRECTIONS,
  FIXTURE_TIMELINE,
  PROJECTION,
  SCENE_COLORS,
  assertSampleContract,
  createObliqueScene,
  createScenePlayer,
  fixtureSamples,
  project,
} from "./index.mjs";

// ---------------------------------------------------------------------------
// 错误面板 / 徽标
// ---------------------------------------------------------------------------

const errors = [];
const errorPanel = document.getElementById("error-panel");
const errorsBadge = document.getElementById("errors-badge");

function recordError(error, where) {
  const message = `${where}: ${error?.message ?? error}`;
  errors.push(message);
  // eslint-disable-next-line no-console
  console.error(message, error);
  errorPanel.hidden = false;
  errorPanel.textContent = errors.slice(-8).join("\n");
  errorsBadge.textContent = `JS errors: ${errors.length}`;
  errorsBadge.dataset.previewErrors = String(errors.length);
  errorsBadge.classList.toggle("bad", errors.length > 0);
  errorsBadge.classList.toggle("ok", errors.length === 0);
}

window.addEventListener("error", (event) => recordError(event.error ?? event.message, "window.error"));
window.addEventListener("unhandledrejection", (event) => recordError(event.reason, "unhandledrejection"));

// ---------------------------------------------------------------------------
// 小工具
// ---------------------------------------------------------------------------

const params = new URLSearchParams(location.search);

function clamp(value, min, max) {
  return value < min ? min : value > max ? max : value;
}

function hashCanvas(canvas) {
  try {
    const ctx = canvas.getContext("2d");
    const { data } = ctx.getImageData(0, 0, canvas.width, canvas.height);
    let hash = 2166136261;
    for (let i = 0; i < data.length; i += 1) {
      hash ^= data[i];
      hash = Math.imul(hash, 16777619);
    }
    return (hash >>> 0).toString(16).padStart(8, "0");
  } catch (error) {
    recordError(error, "hashCanvas");
    return null;
  }
}

function canvasHasPixels(canvas) {
  try {
    const ctx = canvas.getContext("2d");
    const { data } = ctx.getImageData(0, 0, canvas.width, canvas.height);
    for (let i = 3; i < data.length; i += 4) {
      if (data[i] !== 0) return true;
    }
    return false;
  } catch {
    return false;
  }
}

function formatPoint(point, digits = 2) {
  return `(${point.x.toFixed(digits)}, ${point.y.toFixed(digits)}, ${point.z.toFixed(digits)})`;
}

// ---------------------------------------------------------------------------
// 样板来源：夹具 + 可选 ../samples/index.mjs（23 的 samples 分支）
// ---------------------------------------------------------------------------

const loadNotes = [];
let samplesBranch = null;

async function tryLoadSamplesBranch() {
  const url = new URL("../samples/index.mjs", import.meta.url);
  try {
    const head = await fetch(url, { method: "HEAD", cache: "no-store" });
    if (!head.ok) {
      loadNotes.push(`../samples/index.mjs 未检出（HTTP ${head.status}），使用独立夹具`);
      return null;
    }
    const module = await import(url.href);
    if (!Array.isArray(module.samples) || module.samples.length === 0) {
      loadNotes.push("../samples/index.mjs 没有导出非空 samples 数组");
      return null;
    }
    const valid = [];
    for (const sample of module.samples) {
      try {
        assertSampleContract(sample, "samples 分支");
        valid.push(sample);
      } catch (error) {
        loadNotes.push(error.message);
      }
    }
    if (valid.length === 0) {
      loadNotes.push("samples 分支样板全部不满足共同接口");
      return null;
    }
    return { id: "samples", label: "samples 分支（23）", samples: valid };
  } catch (error) {
    loadNotes.push(`加载 ../samples/index.mjs 失败：${error?.message ?? error}（使用独立夹具）`);
    return null;
  }
}

samplesBranch = await tryLoadSamplesBranch();

const sourceGroups = [];
if (samplesBranch) sourceGroups.push(samplesBranch);
sourceGroups.push({ id: "fixture", label: "独立夹具（standalone）", samples: fixtureSamples });

const allSamples = [];
const sampleSource = new Map();
const sampleById = new Map();
for (const group of sourceGroups) {
  for (const sample of group.samples) {
    if (sampleById.has(sample.id)) {
      loadNotes.push(`样板 id 重复被跳过：${sample.id}（${group.label}）`);
      continue;
    }
    allSamples.push(sample);
    sampleById.set(sample.id, sample);
    sampleSource.set(sample.id, group.id);
  }
}

if (allSamples.length === 0) {
  throw new Error("没有可用样板（夹具/ samples 分支均为空）");
}

const sourceLabel = (id) => (sampleSource.get(id) === "samples" ? "samples 分支" : "独立夹具");

// ---------------------------------------------------------------------------
// 状态 / 场景 / 播放器
// ---------------------------------------------------------------------------

const directionById = new Map(DIRECTIONS.map((direction) => [direction.id, direction]));

function initialSampleId() {
  const requested = params.get("sample");
  if (requested && sampleById.has(requested)) return requested;
  return allSamples[0].id;
}

function initialFacingId() {
  const requested = params.get("facing");
  if (requested && directionById.has(requested)) return requested;
  return "e";
}

const parsedSeed = Number.parseInt(params.get("seed") ?? "1", 10);
const parsedScale = params.get("scale") ?? "auto";
const state = {
  sampleId: initialSampleId(),
  facingId: initialFacingId(),
  t: clamp(Number.parseFloat(params.get("t") ?? "0") || 0, 0, sampleById.get(initialSampleId()).duration),
  playing: params.get("paused") !== "1",
  seed: Number.isFinite(parsedSeed) ? clamp(parsedSeed, 1, 999999) : 1,
  debug: params.get("debug") === "1",
  scale: ["auto", "1", "2", "3"].includes(parsedScale) ? parsedScale : "auto",
  forceHash: params.get("hash") === "1",
  wantSelftest: params.get("selftest") === "1",
  renderedScale: 1,
};

const canvas = document.getElementById("oblique-canvas");
const referenceCanvas = document.getElementById("reference-canvas");
const scene = createObliqueScene({ samples: allSamples });
const player = scene.createPlayer({
  canvas,
  sampleId: state.sampleId,
  seed: state.seed,
  facing: directionById.get(state.facingId).facing,
  debug: state.debug,
});

let referencePlayer = null;
let lastPlan = null;
let obliqueHash = null;
let referenceHash = null;
let selftestResults = null;
let selftestRan = false;
let dirty = true;
let sliderWasPlaying = false;

const duration = () => scene.getSample(state.sampleId).duration;

function disposeReference() {
  if (!referencePlayer) return;
  try {
    referencePlayer.dispose?.();
  } catch (error) {
    recordError(error, "reference.dispose");
  }
  referencePlayer = null;
}

function recreateReference() {
  disposeReference();
  const sample = scene.getSample(state.sampleId);
  let created = null;
  try {
    created = sample.createReferencePlayer({ canvas: referenceCanvas, seed: state.seed });
    referencePlayer = created;
  } catch (error) {
    recordError(error, "createReferencePlayer");
    referencePlayer = null;
  }
  syncScale();
  // 23 的 samples 原版播放器会异步加载 runtime/player.js：ready 之后重新测量画布尺寸并补一帧
  if (created && created.ready && typeof created.ready.then === "function") {
    Promise.resolve(created.ready)
      .then(() => {
        if (referencePlayer !== created) return;
        syncScale();
        dirty = true;
        if (!state.playing) renderAll();
      })
      .catch((error) => {
        if (referencePlayer === created) recordError(error, "reference.ready");
      });
  }
}

// ---------------------------------------------------------------------------
// 缩放：设计分辨率 + 整数倍最近邻
// ---------------------------------------------------------------------------

function autoScaleFor(targetCanvas) {
  const width = Math.max(1, targetCanvas.width);
  const height = Math.max(1, targetCanvas.height);
  const availableWidth = Math.max(260, (window.innerWidth - 130) / 2);
  const availableHeight = Math.max(180, window.innerHeight - 360);
  return clamp(Math.floor(Math.min(availableWidth / width, availableHeight / height)), 1, 3);
}

function syncScale() {
  const explicit = state.scale === "auto" ? null : Number(state.scale);
  const scale = explicit ?? autoScaleFor(canvas);
  player.setScale(scale);
  state.renderedScale = scale;
  const refScale = explicit ?? autoScaleFor(referenceCanvas);
  if (referenceCanvas.width > 0 && referenceCanvas.height > 0) {
    referenceCanvas.style.width = `${referenceCanvas.width * refScale}px`;
    referenceCanvas.style.height = `${referenceCanvas.height * refScale}px`;
    referenceCanvas.style.imageRendering = "pixelated";
  }
  // 面板宽度跟画布显示尺寸走（而不是被 caption 最大内容宽度撑开），保证两块并排等宽、可预测
  const obliquePanel = canvas.closest(".panel");
  if (obliquePanel) obliquePanel.style.width = `${DESIGN.width * scale + 18}px`;
  const refPanel = referenceCanvas.closest(".panel");
  if (refPanel && referenceCanvas.width > 0) {
    refPanel.style.width = `${referenceCanvas.width * refScale + 18}px`;
  }
  document.getElementById("oblique-scale").textContent = `${scale}× (${DESIGN.width * scale}×${DESIGN.height * scale} 屏幕像素)`;
}

// ---------------------------------------------------------------------------
// 渲染 / HUD / 状态 JSON
// ---------------------------------------------------------------------------

const timeLabel = document.getElementById("time-label");
const timeSlider = document.getElementById("time-slider");
const sampleMeta = document.getElementById("sample-meta");
const sampleSelect = document.getElementById("sample-select");
const playButton = document.getElementById("play-btn");
const refCaption = document.getElementById("ref-caption");
const sourceBadge = document.getElementById("source-badge");
const stateJson = document.getElementById("state-json");
const debugPanel = document.getElementById("debug-panel");
const selftestPanel = document.getElementById("selftest-panel");
const selftestList = document.getElementById("selftest-list");

function updateControls() {
  const sample = scene.getSample(state.sampleId);
  playButton.textContent = state.playing ? "暂停" : "播放";
  timeLabel.textContent = `${state.t.toFixed(2)}s / ${sample.duration.toFixed(2)}s`;
  if (document.activeElement !== timeSlider) timeSlider.value = String(state.t);
  timeSlider.max = String(sample.duration);
  const group = sampleSource.get(sample.id);
  sampleMeta.textContent = `${sample.name} · ${sample.referenceEffectId} · ${sourceLabel(sample.id)} · 时长 ${sample.duration.toFixed(2)}s`;
  refCaption.textContent = `${sample.name} · ${sample.referenceEffectId}`;
  sourceBadge.textContent = samplesBranch
    ? `数据源：samples 分支 ${samplesBranch.samples.length} 个 + 夹具 ${fixtureSamples.length} 个`
    : `数据源：独立夹具 ${fixtureSamples.length} 个（samples 分支未检出）`;
  for (const button of document.querySelectorAll("#facing-grid button")) {
    button.classList.toggle("active", button.dataset.facing === state.facingId);
  }
  sampleSelect.value = sample.id;
}

function updateDebugPanel() {
  debugPanel.hidden = !state.debug;
  if (!state.debug) return;

  const legend = document.getElementById("debug-legend");
  if (legend.childElementCount === 0) {
    for (const entry of DEBUG_LEGEND) {
      const item = document.createElement("li");
      const swatch = document.createElement("span");
      swatch.className = "swatch";
      swatch.style.background = entry.color;
      item.append(swatch, document.createTextNode(entry.label));
      legend.append(item);
    }
  }

  const order = document.getElementById("order-list");
  order.replaceChildren();
  if (lastPlan) {
    lastPlan.entries.forEach((entry, index) => {
      const li = document.createElement("li");
      const kind = document.createElement("span");
      kind.className = "kind";
      kind.textContent = entry.kind;
      const label = document.createElement("span");
      label.textContent = `${index + 1}. ${entry.label}`;
      const sorty = document.createElement("span");
      sorty.className = "sorty";
      sorty.textContent = ` y=${entry.sortY.toFixed(1)}`;
      li.append(kind, label, sorty);
      if (entry.tier !== 0) {
        const attach = document.createElement("span");
        attach.className = "attach";
        attach.textContent = entry.tier < 0 ? " 前一层(-1)" : " 后一层(+1)";
        li.append(attach);
      }
      order.append(li);
    });
  }

  const anchors = document.getElementById("anchor-list");
  anchors.textContent = scene
    .anchorSnapshot(state.t)
    .map((entry) => `${entry.actor.padEnd(6)} ${entry.hook.padEnd(4)} ${formatPoint(entry.world)}`)
    .join("\n");

  const projection = document.getElementById("projection-list");
  projection.textContent = [
    `origin = (${PROJECTION.originX}, ${PROJECTION.originY})`,
    `depthY = ${PROJECTION.depthY}   heightZ = ${PROJECTION.heightZ}`,
    `project({0,0,0})  = (${project({ x: 0, y: 0, z: 0 }).x}, ${project({ x: 0, y: 0, z: 0 }).y.toFixed(1)})`,
    `project({0,0,40}) = (${project({ x: 0, y: 0, z: 40 }).x}, ${project({ x: 0, y: 0, z: 40 }).y.toFixed(1)})`,
    `z=40 -> 屏幕上抬 ${(40 * PROJECTION.heightZ).toFixed(1)}px；排序锚点不变`,
  ].join("\n");
}

function updateSelftestPanel() {
  selftestPanel.hidden = !selftestResults;
  if (!selftestResults) return;
  selftestList.replaceChildren();
  for (const check of selftestResults) {
    const li = document.createElement("li");
    li.className = check.ok ? "pass" : "fail";
    li.textContent = `${check.ok ? "PASS" : "FAIL"} · ${check.name}${check.detail ? ` — ${check.detail}` : ""}`;
    selftestList.append(li);
  }
}

function updateStatePayload() {
  const sample = scene.getSample(state.sampleId);
  const payload = {
    ok: errors.length === 0,
    page: "oblique-scene-preview",
    errorsCount: errors.length,
    errorMessages: errors.slice(-8),
    sampleId: sample.id,
    sampleName: sample.name,
    sampleSource: sampleSource.get(sample.id),
    referenceEffectId: sample.referenceEffectId,
    facingId: state.facingId,
    facing: player.facing,
    t: Number(state.t.toFixed(4)),
    duration: sample.duration,
    seed: state.seed,
    debug: state.debug,
    playing: state.playing,
    scale: state.renderedScale,
    worldOrder: lastPlan?.order ?? [],
    groundCount: lastPlan?.counts.effectGround ?? 0,
    worldEffectCount: lastPlan?.counts.effectWorld ?? 0,
    sceneEntries: lastPlan?.counts.scene ?? 0,
    debugMarkers: lastPlan?.debugMarkers ?? null,
    anchors: scene.anchorSnapshot(state.t).map((entry) => ({
      actor: entry.actor,
      hook: entry.hook,
      world: {
        x: Number(entry.world.x.toFixed(3)),
        y: Number(entry.world.y.toFixed(3)),
        z: Number(entry.world.z.toFixed(3)),
      },
    })),
    projection: { ...PROJECTION },
    design: { ...DESIGN },
    hash: obliqueHash,
    referenceHash,
    selftest: selftestResults,
    availableSamples: allSamples.map((item) => ({
      id: item.id,
      source: sampleSource.get(item.id),
      referenceEffectId: item.referenceEffectId,
      duration: item.duration,
    })),
    samplesBranch: samplesBranch ? { loaded: true, count: samplesBranch.samples.length } : { loaded: false, count: 0 },
    loadNotes,
    fixtureTimeline: FIXTURE_TIMELINE,
    sceneColors: { debugFoot: SCENE_COLORS.debugFoot, debugHand: SCENE_COLORS.debugHand, debugHit: SCENE_COLORS.debugHit },
  };
  stateJson.textContent = JSON.stringify(payload);
  document.documentElement.dataset.previewOk = String(payload.ok);
  document.documentElement.dataset.previewErrors = String(errors.length);
  window.__OBLIQUE_PREVIEW__ = {
    payload,
    scene,
    player,
    renderAt(t) {
      state.t = clamp(t, 0, duration());
      state.playing = false;
      renderAll();
      return window.__OBLIQUE_PREVIEW__.payload;
    },
  };
}

function renderAll() {
  try {
    const sample = scene.getSample(state.sampleId);
    state.t = clamp(state.t, 0, sample.duration);
    const plan = player.render(state.t);
    lastPlan = plan;

    if (referencePlayer) {
      try {
        referencePlayer.render(state.t);
      } catch (error) {
        recordError(error, "reference.render");
        disposeReference();
      }
    }

    const wantHash = state.forceHash || state.playing === false || selftestRan;
    obliqueHash = wantHash ? hashCanvas(canvas) : null;
    referenceHash = wantHash && referencePlayer ? hashCanvas(referenceCanvas) : null;

    updateControls();
    updateDebugPanel();
    updateStatePayload();
  } catch (error) {
    recordError(error, "render");
  }
  dirty = false;
}

// ---------------------------------------------------------------------------
// 浏览器自检（?selftest=1 或点「自检」按钮）
// ---------------------------------------------------------------------------

function runBrowserSelftest() {
  const checks = [];
  const check = (name, fn) => {
    try {
      const detail = fn();
      checks.push({ name, ok: true, detail: detail === undefined ? "" : String(detail) });
    } catch (error) {
      checks.push({ name, ok: false, detail: error?.message ?? String(error) });
    }
  };

  const offscreen = document.createElement("canvas");
  const host = createScenePlayer({
    canvas: offscreen,
    samples: fixtureSamples,
    sampleId: "fixture-fireball",
    seed: 7,
    facing: directionById.get("se").facing,
    debug: false,
  });
  const fireballAt = (t, options = {}) => {
    if (options.sampleId) host.setSample(options.sampleId);
    if (options.facing) host.setFacing(options.facing);
    if (options.debug !== undefined) host.setDebug(options.debug);
    const plan = host.render(t);
    return { plan, hash: hashCanvas(offscreen) };
  };

  check("同 t / seed / facing 稳定重现", () => {
    const first = fireballAt(1.05);
    const second = fireballAt(1.05);
    if (!first.hash || first.hash !== second.hash) throw new Error(`两次渲染 hash 不一致：${first.hash} vs ${second.hash}`);
    if (JSON.stringify(first.plan.order) !== JSON.stringify(second.plan.order)) throw new Error("排序不一致");
    return `hash=${first.hash} order=${first.plan.order.length}`;
  });

  check("任意时间跳转稳定（0.2 → 1.7 → 0.2）", () => {
    const first = fireballAt(0.2);
    fireballAt(1.7);
    const back = fireballAt(0.2);
    if (!first.hash || back.hash !== first.hash) throw new Error(`跳帧后 hash 改变：${first.hash} vs ${back.hash}`);
    return `hash=${back.hash}`;
  });

  check("八方向产生 8 个不同画面", () => {
    host.setSample("fixture-direction");
    const hashes = new Set();
    for (const direction of DIRECTIONS) {
      host.setFacing(direction.facing);
      host.render(0.75);
      hashes.add(hashCanvas(offscreen));
    }
    host.setSample("fixture-fireball");
    host.setFacing(directionById.get("se").facing);
    if (hashes.size !== 8) throw new Error(`只有 ${hashes.size} 个不同画面`);
    return `${hashes.size} 个方向 / ${hashes.size} 个画面`;
  });

  check("调试开关不改变排序", () => {
    const plain = fireballAt(1.2, { debug: false });
    const debug = fireballAt(1.2, { debug: true });
    if (JSON.stringify(plain.plan.order) !== JSON.stringify(debug.plan.order)) throw new Error("排序改变");
    if (!debug.plan.debugMarkers.sortAnchors || !debug.plan.debugMarkers.worldProjections) {
      throw new Error("缺少顺序锚点或飞行地面投影标记");
    }
    return `${debug.plan.debugMarkers.sortAnchors} 个排序锚点 / ${debug.plan.debugMarkers.worldProjections} 个地面投影`;
  });

  check("一次性样板结束后为空、场景仍绘制", () => {
    const end = fireballAt(1e9, { debug: false });
    // 1e9 超出 duration，frameAt 返回空数组（播放器不 clamp，宿主仍绘制场景）
    if (end.plan.counts.effectWorld !== 0 || end.plan.counts.effectGround !== 0) {
      throw new Error(`结束后仍有特效项 ground=${end.plan.counts.effectGround} world=${end.plan.counts.effectWorld}`);
    }
    if (end.plan.entries.length !== 3) throw new Error(`场景应有 3 个条目，实际 ${end.plan.entries.length}`);
    return "0 特效项 / 3 场景项";
  });

  check("石柱前后遮挡顺序切换", () => {
    host.setSample("fixture-occlusion");
    host.setFacing(directionById.get("s").facing);
    const behind = host.render(0.1).order;
    const front = host.render(1.6).order;
    const pillarBehind = behind.indexOf("pillar");
    const wispBehind = behind.indexOf("world#3");
    const pillarFront = front.indexOf("pillar");
    const wispFront = front.indexOf("world#3");
    host.setSample("fixture-fireball");
    host.setFacing(directionById.get("se").facing);
    if (!(wispBehind >= 0 && wispBehind < pillarBehind)) throw new Error(`t=0.1 灵体应在石柱后方：${JSON.stringify(behind)}`);
    if (!(wispFront > pillarFront && pillarFront >= 0)) throw new Error(`t=1.6 灵体应在石柱前方：${JSON.stringify(front)}`);
    return `柱后 order=${wispBehind}<${pillarBehind} / 柱前 order=${pillarFront}<${wispFront}`;
  });

  check("z 改变绘制高度但脚点/排序锚点稳定", () => {
    const ground = project({ x: 3, y: 5, z: 0 });
    const elevated = project({ x: 3, y: 5, z: 40 });
    if (Math.abs(elevated.y - (ground.y - 40 * PROJECTION.heightZ)) > 1e-9) throw new Error("z 投影高度不符合 heightZ");
    const feetA = host.scene.resolveAnchor("caster", "feet", 0.3);
    const feetB = host.scene.resolveAnchor("caster", "feet", 2.7);
    if (JSON.stringify(feetA) !== JSON.stringify(feetB)) throw new Error("脚点随时间移动");
    return `z=40 上抬 ${(40 * PROJECTION.heightZ).toFixed(2)}px，脚点不变`;
  });

  check("横版原版播放器同 t 可复现", () => {
    const refCanvas = document.createElement("canvas");
    const reference = fixtureSamples[0].createReferencePlayer({ canvas: refCanvas, seed: 11 });
    reference.render(0.9);
    const first = hashCanvas(refCanvas);
    reference.render(0.2);
    reference.render(0.9);
    const second = hashCanvas(refCanvas);
    reference.dispose();
    if (!first || first !== second) throw new Error(`原版帧不可复现：${first} vs ${second}`);
    return `hash=${first}`;
  });

  check("斜俯视画布有实际像素", () => {
    fireballAt(1.1);
    if (!canvasHasPixels(offscreen)) throw new Error("画布为空");
    return "非空画布";
  });

  check("夹具样板满足共同接口", () => {
    for (const sample of fixtureSamples) assertSampleContract(sample);
    return `${fixtureSamples.length} 个夹具样板`;
  });

  return checks;
}

// ---------------------------------------------------------------------------
// UI 构建
// ---------------------------------------------------------------------------

function buildSampleSelect() {
  sampleSelect.replaceChildren();
  for (const group of sourceGroups) {
    const optgroup = document.createElement("optgroup");
    optgroup.label = group.label;
    for (const sample of group.samples) {
      if (!sampleById.has(sample.id)) continue;
      const option = document.createElement("option");
      option.value = sample.id;
      option.textContent = `${sample.name}（${sample.id}）`;
      optgroup.append(option);
    }
    if (optgroup.childElementCount > 0) sampleSelect.append(optgroup);
  }
  sampleSelect.value = state.sampleId;
}

function buildFacingGrid() {
  const grid = document.getElementById("facing-grid");
  grid.replaceChildren();
  for (const direction of DIRECTIONS) {
    const button = document.createElement("button");
    button.type = "button";
    button.dataset.facing = direction.id;
    button.textContent = direction.symbol;
    button.title = `${direction.label}（${direction.id}）`;
    button.setAttribute("aria-label", `${direction.label}方向`);
    button.addEventListener("click", () => setFacing(direction.id));
    grid.append(button);
  }
}

function selectSample(sampleId, options = {}) {
  if (!sampleById.has(sampleId)) return;
  const previousDuration = duration();
  state.sampleId = sampleId;
  player.setSample(sampleId);
  if (options.reset !== false) {
    state.t = 0;
    state.playing = false;
  }
  if (Number.isFinite(previousDuration)) state.t = clamp(state.t, 0, duration());
  timeSlider.max = String(duration());
  recreateReference();
  updateControls();
  dirty = true;
  renderAll();
  syncUrl();
}

function setFacing(facingId) {
  if (!directionById.has(facingId)) return;
  state.facingId = facingId;
  player.setFacing(directionById.get(facingId).facing);
  updateControls();
  dirty = true;
  if (!state.playing) renderAll();
  syncUrl();
}

function setPlaying(playing) {
  state.playing = playing;
  updateControls();
  if (!playing) dirty = true;
  syncUrl();
}

function syncUrl() {
  const url = new URL(location.href);
  url.searchParams.set("sample", state.sampleId);
  url.searchParams.set("facing", state.facingId);
  url.searchParams.set("t", state.t.toFixed(3));
  url.searchParams.set("seed", String(state.seed));
  if (state.playing) url.searchParams.delete("paused");
  else url.searchParams.set("paused", "1");
  if (state.debug) url.searchParams.set("debug", "1");
  else url.searchParams.delete("debug");
  if (state.scale !== "auto") url.searchParams.set("scale", state.scale);
  else url.searchParams.delete("scale");
  history.replaceState(null, "", url);
}

function runSelftestAndShow() {
  selftestResults = runBrowserSelftest();
  selftestRan = true;
  updateSelftestPanel();
  dirty = true;
  renderAll();
}

// ---------------------------------------------------------------------------
// 事件绑定 / 初始化
// ---------------------------------------------------------------------------

sampleSelect.addEventListener("change", () => selectSample(sampleSelect.value));

document.getElementById("play-btn").addEventListener("click", () => {
  if (state.playing) {
    setPlaying(false);
  } else {
    if (state.t >= duration() - 1e-6) state.t = 0;
    setPlaying(true);
  }
});

document.getElementById("replay-btn").addEventListener("click", () => {
  state.t = 0;
  setPlaying(true);
  dirty = true;
  syncUrl();
});

document.getElementById("selftest-btn").addEventListener("click", runSelftestAndShow);

timeSlider.addEventListener("input", () => {
  if (state.playing) {
    sliderWasPlaying = true;
    state.playing = false;
  }
  state.t = clamp(Number.parseFloat(timeSlider.value) || 0, 0, duration());
  updateControls();
  dirty = true;
  renderAll();
});

timeSlider.addEventListener("change", () => {
  if (sliderWasPlaying) {
    sliderWasPlaying = false;
    state.playing = true;
    updateControls();
  }
  syncUrl();
});

document.getElementById("seed-input").addEventListener("change", (event) => {
  const next = Number.parseInt(event.target.value, 10);
  state.seed = Number.isFinite(next) ? clamp(next, 1, 999999) : 1;
  event.target.value = String(state.seed);
  player.setSeed(state.seed);
  recreateReference();
  dirty = true;
  if (!state.playing) renderAll();
  syncUrl();
});

document.getElementById("debug-toggle").addEventListener("change", (event) => {
  state.debug = event.target.checked;
  player.setDebug(state.debug);
  updateDebugPanel();
  dirty = true;
  if (!state.playing) renderAll();
  syncUrl();
});

document.getElementById("scale-select").addEventListener("change", (event) => {
  state.scale = event.target.value;
  syncScale();
  dirty = true;
  if (!state.playing) renderAll();
  syncUrl();
});

window.addEventListener("resize", () => {
  if (state.scale !== "auto") return;
  syncScale();
  dirty = true;
  if (!state.playing) renderAll();
});

let lastFrame = performance.now();
function tick(now) {
  const dt = Math.min(0.1, Math.max(0, (now - lastFrame) / 1000));
  lastFrame = now;
  if (state.playing) {
    state.t += dt;
    if (state.t >= duration()) {
      state.t = duration();
      state.playing = false;
      updateControls();
      syncUrl();
    }
    dirty = true;
  }
  if (dirty) renderAll();
  requestAnimationFrame(tick);
}

// 初始顺序：建 UI -> 选择样板 -> 建原版播放器 -> 需要时跑自检 -> 首帧 -> 循环
document.getElementById("seed-input").value = String(state.seed);
document.getElementById("debug-toggle").checked = state.debug;
document.getElementById("scale-select").value = state.scale;
buildSampleSelect();
buildFacingGrid();
recreateReference();
selectSample(state.sampleId, { reset: false });
state.t = clamp(state.t, 0, duration());
syncScale();
updateControls();

if (state.wantSelftest) runSelftestAndShow();
else {
  dirty = true;
  renderAll();
}

requestAnimationFrame(tick);