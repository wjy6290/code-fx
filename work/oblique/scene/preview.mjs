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
  actorFacing,
  assertSampleContract,
  createObliqueScene,
  createScenePlayer,
  fixtureSamples,
  project,
} from "./index.mjs";
import { createReferenceView } from "./reference-view.mjs";
import { CHARACTER_PALETTES, bootBottomY, characterPose, drawCharacter } from "./art.mjs";

// ---------------------------------------------------------------------------
// 错误面板 / 徽标
// ---------------------------------------------------------------------------

const errors = [];
let referenceErrorMessage = null;
const errorPanel = document.getElementById("error-panel");
const errorsBadge = document.getElementById("errors-badge");

function renderErrorPanel() {
  const messages = [...errors];
  if (referenceErrorMessage) messages.push(`[横版原版] ${referenceErrorMessage}`);
  errorPanel.hidden = messages.length === 0;
  errorPanel.textContent = messages.slice(-8).join("\n");
}

function setReferenceError(error) {
  referenceErrorMessage = error ? `${error.message ?? error}` : null;
  renderErrorPanel();
}

function recordError(error, where) {
  const message = `${where}: ${error?.message ?? error}`;
  errors.push(message);
  // eslint-disable-next-line no-console
  console.error(message, error);
  renderErrorPanel();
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
  wantReferenceUiTest: params.get("reftest") === "1",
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

let lastPlan = null;
let obliqueHash = null;
let referenceHash = null;
let selftestResults = null;
let selftestRan = false;
let referenceUiChecks = null;
let referenceInitialCreates = 0;
let dirty = true;
let sliderWasPlaying = false;

const duration = () => scene.getSample(state.sampleId).duration;

// 横版原版播放器生命周期（唯一创建 / 异步 ready / 快速切换 / 清旧帧 / 过期回调释放）
const referenceStatus = document.getElementById("reference-status");
const referenceView = createReferenceView({
  canvas: referenceCanvas,
  onStatus(status, detail = {}) {
    if (status === "loading") {
      referenceStatus.hidden = false;
      referenceStatus.classList.remove("error");
      referenceStatus.textContent = "横版原版加载中…";
      setReferenceError(null);
      dirty = true;
    } else if (status === "error") {
      const message = detail?.error?.message ?? String(detail?.error ?? "未知错误");
      referenceStatus.hidden = false;
      referenceStatus.classList.add("error");
      referenceStatus.textContent = `横版原版加载失败\n${message}`;
      // 覆盖层 / 状态快照 / 页面错误面板三处使用同一个原因；切换到下一条可用样板时会清除
      setReferenceError(detail?.error ?? new Error(message));
      dirty = true;
      renderAll();
    } else {
      referenceStatus.hidden = true;
      referenceStatus.classList.remove("error");
      setReferenceError(null);
    }
    if (status === "ready") {
      // 异步样板就绪：按就绪后的画布尺寸重新布局，并用当前共享时间轴补一帧
      syncScale();
      dirty = true;
      renderAll();
    }
  },
});

function loadReference() {
  const sample = scene.getSample(state.sampleId);
  referenceView.load(sample, { seed: state.seed, time: state.t });
  syncScale();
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
  // 当前帧的 plan.anchors：包含该帧场景注册的所有角色（sample.scene 的额外目标 target2/target3 等）
  // 与道具（pillar / waterfall-cliff / laser-post-* 的 base/top）。不要用 scene.anchorSnapshot()——
  // 它只知道内置 caster/target，看不到样板声明的额外角色/道具。
  anchors.textContent = (lastPlan?.anchors ?? [])
    .map((entry) => `${entry.actor.padEnd(14)} ${entry.hook.padEnd(4)} ${formatPoint(entry.world)}`)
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
    screenEffectCount: lastPlan?.counts.effectScreen ?? 0,
    sceneEntries: lastPlan?.counts.scene ?? 0,
    actorIds: lastPlan?.actorIds ?? [],
    propIds: lastPlan?.propIds ?? [],
    debugMarkers: lastPlan?.debugMarkers ?? null,
    // 当前帧渲染计划的挂点快照（不是 scene.anchorSnapshot）：额外目标 target2/target3、道具 waterfall-cliff 的
    // base/top 都从这里读，headless 断言据此证明多目标/道具确实进入了当前 plan。
    anchors: (lastPlan?.anchors ?? []).map((entry) => ({
      actor: entry.actor,
      hook: entry.hook,
      world: {
        x: Number(entry.world.x.toFixed(3)),
        y: Number(entry.world.y.toFixed(3)),
        z: Number(entry.world.z.toFixed(3)),
      },
    })),
    reference: {
      status: referenceView.status,
      ready: referenceView.ready,
      creates: referenceView.creates,
      initialCreates: referenceInitialCreates || referenceView.creates,
      disposes: referenceView.disposes,
      generation: referenceView.generation,
      lastTime: Number(referenceView.lastTime.toFixed(4)),
      error: referenceView.errorMessage,
    },
    referenceUiChecks,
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

    referenceView.render(state.t);

    const wantHash = state.forceHash || state.playing === false || selftestRan;
    obliqueHash = wantHash ? hashCanvas(canvas) : null;
    referenceHash = wantHash && referenceView.ready ? hashCanvas(referenceCanvas) : null;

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

function hexToRgba(hex) {
  const raw = hex.replace("#", "");
  const full = raw.length === 3 ? raw.split("").map((char) => char + char).join("") : raw;
  return [Number.parseInt(full.slice(0, 2), 16), Number.parseInt(full.slice(2, 4), 16), Number.parseInt(full.slice(4, 6), 16), 255];
}

function pixelEquals(canvas, x, y, hex) {
  const targetCtx = canvas.getContext("2d");
  const data = targetCtx.getImageData(Math.round(x), Math.round(y), 1, 1).data;
  const [r, g, b, a] = hexToRgba(hex);
  return data[0] === r && data[1] === g && data[2] === b && data[3] === a;
}

function findColorWithin(canvas, x, y, hex, radius = 1) {
  const targetCtx = canvas.getContext("2d");
  const [r, g, b, a] = hexToRgba(hex);
  const x0 = Math.max(0, Math.round(x) - radius);
  const y0 = Math.max(0, Math.round(y) - radius);
  const w = Math.min(canvas.width - x0, radius * 2 + 1);
  const h = Math.min(canvas.height - y0, radius * 2 + 1);
  if (w <= 0 || h <= 0) return false;
  const data = targetCtx.getImageData(x0, y0, w, h).data;
  for (let i = 0; i < data.length; i += 4) {
    if (data[i] === r && data[i + 1] === g && data[i + 2] === b && data[i + 3] === a) return true;
  }
  return false;
}

function colorBottomRow(canvas, hex) {
  const targetCtx = canvas.getContext("2d");
  const [r, g, b, a] = hexToRgba(hex);
  const { data } = targetCtx.getImageData(0, 0, canvas.width, canvas.height);
  let bottom = -1;
  for (let y = 0; y < canvas.height; y += 1) {
    for (let x = 0; x < canvas.width; x += 1) {
      const i = (y * canvas.width + x) * 4;
      if (data[i] === r && data[i + 1] === g && data[i + 2] === b && data[i + 3] === a) {
        bottom = y;
        break;
      }
    }
  }
  return bottom;
}

async function runBrowserSelftest() {
  const checks = [];
  const check = async (name, fn) => {
    try {
      const detail = await fn();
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

  // 真实 Canvas 用：可控制 ready 时机 / ready 拒绝 / dispose 清画布，并统计 dispose 次数
  function makeCanvasSample({ id, color, readyMode = "deferred", rejectMessage = "ready-boom", clearOnDispose = false }) {
    const state = { created: 0, players: [], gates: [] };
    const sample = {
      id,
      name: id,
      referenceEffectId: "pixelfx:test",
      duration: 2,
      frameAt() {
        return [];
      },
      createReferencePlayer({ canvas: targetCanvas }) {
        const gate = { resolve: null, reject: null };
        const ready =
          readyMode === "resolved"
            ? Promise.resolve()
            : readyMode === "rejected"
              ? Promise.reject(new Error(rejectMessage))
              : new Promise((resolve, reject) => {
                  gate.resolve = resolve;
                  gate.reject = reject;
                });
        let disabled = false;
        let disposeCalls = 0;
        let lastT = -1;
        const targetCtx = targetCanvas.getContext("2d");
        const player = {
          ready,
          get disposed() {
            return disabled;
          },
          get disposeCalls() {
            return disposeCalls;
          },
          get lastT() {
            return lastT;
          },
          render(t) {
            if (disabled) return;
            lastT = t;
            targetCtx.fillStyle = color;
            targetCtx.fillRect(0, 0, targetCanvas.width, targetCanvas.height);
          },
          dispose() {
            disabled = true;
            disposeCalls += 1;
            if (clearOnDispose) {
              targetCtx.setTransform?.(1, 0, 0, 1, 0, 0);
              targetCtx.clearRect(0, 0, targetCanvas.width, targetCanvas.height);
            }
          },
        };
        state.created += 1;
        state.players.push(player);
        state.gates.push(gate);
        return player;
      },
    };
    return { sample, state };
  }

  function canvasBytes(canvas) {
    return canvas.getContext("2d").getImageData(0, 0, canvas.width, canvas.height).data.slice();
  }

  function bytesEqual(a, b) {
    if (a.length !== b.length) return false;
    for (let i = 0; i < a.length; i += 1) if (a[i] !== b[i]) return false;
    return true;
  }

  await check("同 t / seed / facing 稳定重现", () => {
    const first = fireballAt(1.05);
    const second = fireballAt(1.05);
    if (!first.hash || first.hash !== second.hash) throw new Error(`两次渲染 hash 不一致：${first.hash} vs ${second.hash}`);
    if (JSON.stringify(first.plan.order) !== JSON.stringify(second.plan.order)) throw new Error("排序不一致");
    return `hash=${first.hash} order=${first.plan.order.length}`;
  });

  await check("任意时间跳转稳定（0.2 → 1.7 → 0.2）", () => {
    const first = fireballAt(0.2);
    fireballAt(1.7);
    const back = fireballAt(0.2);
    if (!first.hash || back.hash !== first.hash) throw new Error(`跳帧后 hash 改变：${first.hash} vs ${back.hash}`);
    return `hash=${back.hash}`;
  });

  await check("八方向产生 8 个不同画面", () => {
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

  await check("调试开关不改变排序", () => {
    const plain = fireballAt(1.2, { debug: false });
    const debug = fireballAt(1.2, { debug: true });
    if (JSON.stringify(plain.plan.order) !== JSON.stringify(debug.plan.order)) throw new Error("排序改变");
    if (!debug.plan.debugMarkers.sortAnchors || !debug.plan.debugMarkers.worldProjections) {
      throw new Error("缺少顺序锚点或飞行地面投影标记");
    }
    return `${debug.plan.debugMarkers.sortAnchors} 个排序锚点 / ${debug.plan.debugMarkers.worldProjections} 个地面投影`;
  });

  await check("一次性样板结束后为空、场景仍绘制", () => {
    const end = fireballAt(1e9, { debug: false });
    if (end.plan.counts.effectWorld !== 0 || end.plan.counts.effectGround !== 0) {
      throw new Error(`结束后仍有特效项 ground=${end.plan.counts.effectGround} world=${end.plan.counts.effectWorld}`);
    }
    if (end.plan.entries.length !== 3) throw new Error(`场景应有 3 个条目，实际 ${end.plan.entries.length}`);
    return "0 特效项 / 3 场景项";
  });

  await check("石柱前后遮挡顺序切换", () => {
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

  await check("z 改变绘制高度但脚点/排序锚点稳定", () => {
    const ground = project({ x: 3, y: 5, z: 0 });
    const elevated = project({ x: 3, y: 5, z: 40 });
    if (Math.abs(elevated.y - (ground.y - 40 * PROJECTION.heightZ)) > 1e-9) throw new Error("z 投影高度不符合 heightZ");
    const feetA = host.scene.resolveAnchor("caster", "feet", 0.3);
    const feetB = host.scene.resolveAnchor("caster", "feet", 2.7);
    if (JSON.stringify(feetA) !== JSON.stringify(feetB)) throw new Error("脚点随时间移动");
    return `z=40 上抬 ${(40 * PROJECTION.heightZ).toFixed(2)}px，脚点不变`;
  });

  await check("八方向 × 多时刻：手部/胸口绘制像素与挂点投影对齐 ≤1px", () => {
    const charCanvas = document.createElement("canvas");
    charCanvas.width = DESIGN.width;
    charCanvas.height = DESIGN.height;
    const charCtx = charCanvas.getContext("2d");
    const times = [0, 0.38, 0.9, 1.6, 2.3];
    for (const actorId of ["caster", "target"]) {
      const palette = CHARACTER_PALETTES[actorId];
      for (const direction of DIRECTIONS) {
        const facing = actorId === "caster" ? direction.facing : actorFacing("target", direction.facing);
        for (const time of times) {
          charCtx.clearRect(0, 0, charCanvas.width, charCanvas.height);
          drawCharacter(charCtx, { actorId, facing, time });
          const pose = characterPose(actorId, facing, time);
          const handOk =
            findColorWithin(charCanvas, pose.handPx.x, pose.handPx.y, palette.hand, 1) ||
            findColorWithin(charCanvas, pose.handPx.x, pose.handPx.y, palette.handLight, 1);
          if (!handOk) {
            throw new Error(`${actorId}/${direction.id}/t=${time}：手部挂点 (${pose.handPx.x},${pose.handPx.y}) 附近没有手部像素`);
          }
          if (!findColorWithin(charCanvas, pose.hitPx.x, pose.hitPx.y, palette.chest, 1)) {
            throw new Error(`${actorId}/${direction.id}/t=${time}：受击挂点 (${pose.hitPx.x},${pose.hitPx.y}) 附近没有胸口像素`);
          }
        }
      }
    }
    return "8 方向 × 5 时刻 × 2 角色：手/胸口像素均在挂点投影 ±1px 内";
  });

  await check("呼吸只动上身：逐帧靴底与脚点对齐", () => {
    const charCanvas = document.createElement("canvas");
    charCanvas.width = DESIGN.width;
    charCanvas.height = DESIGN.height;
    const charCtx = charCanvas.getContext("2d");
    const times = [0, 0.15, 0.3, 0.45, 0.9, 1.6, 2.3];
    for (const actorId of ["caster", "target"]) {
      const bootColor = CHARACTER_PALETTES[actorId].boot;
      for (const direction of DIRECTIONS) {
        const facing = actorId === "caster" ? direction.facing : actorFacing("target", direction.facing);
        for (const time of times) {
          charCtx.clearRect(0, 0, charCanvas.width, charCanvas.height);
          drawCharacter(charCtx, { actorId, facing, time });
          const pose = characterPose(actorId, facing, time);
          const expected = pose.feetPx.y - 1;
          const actual = colorBottomRow(charCanvas, bootColor);
          if (actual !== expected) {
            throw new Error(`${actorId}/${direction.id}/t=${time}：靴底=${actual}，脚点=${pose.feetPx.y}（期望 ${expected}）`);
          }
          if (bootBottomY(actorId, facing, time) !== expected) throw new Error("bootBottomY 与姿态数据不一致");
        }
      }
    }
    return "7 个时刻 × 8 方向 × 2 角色：靴底恒为 round(脚点投影Y)-1";
  });

  await check("历史帧重绘：切换当前朝向前后同一 plan 像素一致", () => {
    const historyCanvas = document.createElement("canvas");
    historyCanvas.width = DESIGN.width;
    historyCanvas.height = DESIGN.height;
    const historyHost = createScenePlayer({
      canvas: historyCanvas,
      samples: fixtureSamples,
      sampleId: "fixture-fireball",
      seed: 5,
      facing: directionById.get("e").facing,
      debug: true,
    });
    const historyCtx = historyCanvas.getContext("2d");
    const savedPlan = historyHost.plan(0.9);
    const anchorsBefore = JSON.stringify(savedPlan.anchors);
    historyHost.scene.renderPlan(historyCtx, savedPlan);
    const hashEast = hashCanvas(historyCanvas);
    historyHost.setFacing(directionById.get("w").facing);
    historyHost.scene.renderPlan(historyCtx, savedPlan);
    const hashAfterSwitch = hashCanvas(historyCanvas);
    if (!hashEast || hashEast !== hashAfterSwitch) throw new Error(`旧帧在切换朝向后像素改变：${hashEast} vs ${hashAfterSwitch}`);
    if (JSON.stringify(savedPlan.anchors) !== anchorsBefore) throw new Error("旧 plan 的挂点快照被当前朝向改写");
    return `hash=${hashEast}（east plan 在 scene 切到 west 后重绘一致）`;
  });

  await check("Canvas 路径隔离：后续 fill() 不重复填充上一项路径", () => {
    const pathCanvas = document.createElement("canvas");
    pathCanvas.width = DESIGN.width;
    pathCanvas.height = DESIGN.height;
    let checkedInPath = false;
    const pathSample = {
      id: "path-isolation",
      name: "path-isolation",
      referenceEffectId: "pixelfx:test",
      duration: 10,
      frameAt() {
        return [
          {
            layer: "ground",
            draw(drawCtx) {
              drawCtx.beginPath();
              drawCtx.rect(8, 8, 24, 24); // 只建路径、不填充
            },
          },
          {
            layer: "ground",
            draw(drawCtx) {
              if (drawCtx.isPointInPath(20, 20)) throw new Error("第二项读到了上一项留下的路径");
              checkedInPath = true;
              drawCtx.beginPath();
              drawCtx.rect(80, 8, 24, 24);
              drawCtx.fillStyle = "#123456";
              drawCtx.fill();
            },
          },
        ];
      },
      createReferencePlayer() {
        return { render() {}, dispose() {} };
      },
    };
    const pathHost = createScenePlayer({ canvas: pathCanvas, samples: [pathSample], sampleId: "path-isolation", seed: 1 });
    pathHost.render(0.5);
    if (!checkedInPath) throw new Error("第二项未执行");
    if (pixelEquals(pathCanvas, 20, 20, "#123456")) throw new Error("后续 fill() 重复填充了上一项留下的路径区域");
    if (!pixelEquals(pathCanvas, 92, 20, "#123456")) throw new Error("第二项自身路径没有被填充");
    return "第二项看不到 first item 路径；像素 A 未被染色、B 正常填充";
  });

  await check("异步原版播放器生命周期：单次创建 / 快速切换 / 陈旧 ready / 共享时间轴", async () => {
    function makeMockSample(id, delayMs, color) {
      const state = { created: 0, players: [] };
      const sample = {
        id,
        name: id,
        referenceEffectId: "pixelfx:test",
        duration: 2,
        frameAt() {
          return [];
        },
        createReferencePlayer({ canvas: targetCanvas }) {
          state.created += 1;
          let playerDisposed = false;
          let disposeCalls = 0;
          let lastT = -1;
          const targetCtx = targetCanvas.getContext("2d");
          const ready = new Promise((resolve) => setTimeout(resolve, delayMs));
          const player = {
            ready,
            get disposed() {
              return playerDisposed;
            },
            get disposeCalls() {
              return disposeCalls;
            },
            get lastT() {
              return lastT;
            },
            render(t) {
              if (playerDisposed) return;
              lastT = t;
              targetCtx.fillStyle = color;
              targetCtx.fillRect(0, 0, targetCanvas.width, targetCanvas.height);
            },
            dispose() {
              playerDisposed = true;
              disposeCalls += 1;
            },
          };
          state.players.push(player);
          return player;
        },
      };
      return { sample, state };
    }

    const lifecycleCanvas = document.createElement("canvas");
    lifecycleCanvas.width = 64;
    lifecycleCanvas.height = 36;
    const statuses = [];
    const view = createReferenceView({ canvas: lifecycleCanvas, onStatus: (status) => statuses.push(status) });
    const mockA = makeMockSample("mock-a", 40, "#ff0000");
    const loadA = view.load(mockA.sample, { seed: 1, time: 0.4 });
    if (view.status !== "loading" || view.ready) throw new Error("load 后应处于 loading 且未 ready");
    view.render(0.7); // 加载中拖时间轴：只更新共享时间，不应画旧帧
    if (canvasHasPixels(lifecycleCanvas)) throw new Error("加载期间画布不应残留旧帧");
    await loadA;
    if (!view.ready || view.status !== "ready") throw new Error("第一次 load 的 ready 状态不正确");
    if (!pixelEquals(lifecycleCanvas, 10, 10, "#ff0000")) throw new Error("首次创建的原版帧未绘制");
    if (view.lastTime !== 0.7 || mockA.state.players[0].lastT !== 0.7) {
      throw new Error(`就绪后应用共享时间 0.7，实际 ${view.lastTime}/${mockA.state.players[0].lastT}`);
    }
    if (mockA.state.created !== 1) throw new Error(`首次应只创建一次播放器，实际 ${mockA.state.created}`);

    const mockB = makeMockSample("mock-b", 60, "#00ff00");
    const loadB = view.load(mockB.sample, { seed: 1, time: 0.2 });
    const mockBPlayer = mockB.state.players[0];
    if (canvasHasPixels(lifecycleCanvas)) throw new Error("切换样板时应清除旧帧");
    if (view.status !== "loading") throw new Error("切换后应进入 loading");
    const mockC = makeMockSample("mock-c", 15, "#0000ff");
    const loadC = view.load(mockC.sample, { seed: 1, time: 0.2 });
    const mockCPlayer = mockC.state.players[0];
    if (!mockBPlayer.disposed) throw new Error("快速切换后旧播放器应立即释放");
    view.render(1.05); // 加载中拖到 1.05，就绪后应补渲染这个共享时间
    await loadC;
    if (!view.ready) throw new Error("最新样板应 ready");
    if (!pixelEquals(lifecycleCanvas, 10, 10, "#0000ff")) throw new Error("就绪后未绘制最新样板");
    if (mockCPlayer.lastT !== 1.05) throw new Error(`就绪后应补渲染共享时间 1.05，实际 ${mockCPlayer.lastT}`);
    await loadB; // 过期 ready 不应覆盖最新画面
    if (!pixelEquals(lifecycleCanvas, 10, 10, "#0000ff")) throw new Error("过期 ready 覆盖了最新样板画面");
    if (!mockBPlayer.disposed) throw new Error("过期播放器未释放");
    if (mockBPlayer.disposeCalls !== 1) throw new Error(`过期播放器只应释放一次，实际 ${mockBPlayer.disposeCalls}`);
    if (view.status !== "ready" || view.error !== null) throw new Error("过期 ready 不应改变当前状态/错误");
    if (view.creates !== 3) throw new Error(`creates 应为 3，实际 ${view.creates}`);
    if (view.disposes !== 2) throw new Error(`此时 disposes 应为 2（A/B 各一次），实际 ${view.disposes}`);
    view.render(0.6);
    if (mockCPlayer.lastT !== 0.6) throw new Error("两栏共享时间轴未恢复同步");
    view.dispose();
    if (view.status !== "disposed" || !mockCPlayer.disposed) throw new Error("dispose 后状态不正确");
    if (mockCPlayer.disposeCalls !== 1) throw new Error("当前播放器 dispose 应只调用一次");
    return `creates=${view.creates} disposes=${view.disposes} status=${statuses.join("→")}`;
  });

  await check("真实 Canvas：慢 A 切快 B / A 清屏 dispose 只一次 / 迟到 ready 不改像素", async () => {
    const referenceCanvas = document.createElement("canvas");
    referenceCanvas.width = 64;
    referenceCanvas.height = 36;
    const statuses = [];
    const view = createReferenceView({
      canvas: referenceCanvas,
      onStatus: (status) => statuses.push(status),
    });
    const slowA = makeCanvasSample({ id: "slow-a", color: "#ff0000", clearOnDispose: true });
    const fastB = makeCanvasSample({ id: "fast-b", color: "#00ff00", readyMode: "resolved", clearOnDispose: true });
    const loadA = view.load(slowA.sample, { seed: 1, time: 0.1 });
    if (view.status !== "loading") throw new Error("A 加载中状态不正确");
    const loadB = view.load(fastB.sample, { seed: 1, time: 0.2 });
    const playerB = fastB.state.players[0];
    await loadB;
    if (!view.ready || view.status !== "ready") throw new Error("B 应就绪");
    if (slowA.state.players[0].disposeCalls !== 1) throw new Error(`A 在切换时应只释放一次，实际 ${slowA.state.players[0].disposeCalls}`);
    view.render(0.71);
    if (!pixelEquals(referenceCanvas, 10, 10, "#00ff00")) throw new Error("B 未按共享时间绘制");
    if (playerB.lastT !== 0.71) throw new Error(`B 应绘制 0.71s，实际 ${playerB.lastT}`);
    const before = canvasBytes(referenceCanvas);
    const statusCountBeforeAReady = statuses.length;
    // 让 A 的迟到 ready 成功；期间不调用 render，避免掩盖 A.dispose() 清屏问题
    slowA.state.gates[0].resolve();
    await loadA;
    const after = canvasBytes(referenceCanvas);
    if (!bytesEqual(before, after)) throw new Error("迟到 ready 改变了当前画布像素");
    if (!view.ready || view.status !== "ready") throw new Error("迟到 ready 改变了当前状态");
    if (view.error !== null) throw new Error("迟到 ready 改变了当前错误");
    if (slowA.state.players[0].disposeCalls !== 1) throw new Error(`A 不应重复释放，实际 ${slowA.state.players[0].disposeCalls}`);
    if (statuses.length !== statusCountBeforeAReady) throw new Error("迟到 ready 不应产生新的状态通知");
    view.dispose();
    return `A.disposeCalls=1 B.ready=true pixel=unchanged status=${statuses.join("→")}`;
  });

  await check("真实 Canvas：当前 ready 拒绝显示原因，切换可用样板恢复", async () => {
    const referenceCanvas = document.createElement("canvas");
    referenceCanvas.width = 64;
    referenceCanvas.height = 36;
    const statuses = [];
    const errors = [];
    const view = createReferenceView({
      canvas: referenceCanvas,
      onStatus: (status, detail) => {
        statuses.push(status);
        if (detail?.error) errors.push(detail.error.message);
      },
    });
    const bad = makeCanvasSample({ id: "bad-current", color: "#ff0000", readyMode: "rejected", rejectMessage: "ready-current-boom" });
    await view.load(bad.sample, { seed: 1, time: 0.3 });
    if (view.status !== "error") throw new Error(`当前 ready 拒绝应进入 error，实际 ${view.status}`);
    if (!String(view.errorMessage).includes("ready-current-boom")) throw new Error("error 原因未保留");
    if (canvasHasPixels(referenceCanvas)) throw new Error("失败时不应绘制旧帧");
    if (bad.state.players[0].disposeCalls !== 1) throw new Error("失败实例应释放一次");
    if (errors[errors.length - 1] !== "ready-current-boom") throw new Error("onStatus 未携带失败原因");
    const good = makeCanvasSample({ id: "good-after-fail", color: "#0000ff", readyMode: "resolved" });
    await view.load(good.sample, { seed: 1, time: 0.3 });
    if (!view.ready || view.status !== "ready" || view.error !== null) throw new Error("切换可用样板后应恢复 ready");
    if (!pixelEquals(referenceCanvas, 10, 10, "#0000ff")) throw new Error("恢复后未绘制新样板");
    view.dispose();
    return `status=${statuses.join("→")} error→恢复，画布已重绘`;
  });

  await check("真实 Canvas：过期 ready 拒绝不改变当前画布/状态/错误", async () => {
    const referenceCanvas = document.createElement("canvas");
    referenceCanvas.width = 64;
    referenceCanvas.height = 36;
    const statuses = [];
    const view = createReferenceView({ canvas: referenceCanvas, onStatus: (status) => statuses.push(status) });
    const slowReject = makeCanvasSample({ id: "slow-reject", color: "#ff0000", clearOnDispose: true });
    const good = makeCanvasSample({ id: "good-b", color: "#00ff00", readyMode: "resolved" });
    const loadSlow = view.load(slowReject.sample, { seed: 1, time: 0.1 });
    await view.load(good.sample, { seed: 1, time: 0.2 });
    view.render(0.71);
    const before = canvasBytes(referenceCanvas);
    const statusCountBefore = statuses.length;
    slowReject.state.gates[0].reject(new Error("stale-ready-boom"));
    await loadSlow;
    if (view.status !== "ready" || view.error !== null) throw new Error("过期 ready 拒绝改变了当前状态/错误");
    if (statuses.length !== statusCountBefore) throw new Error("过期 ready 拒绝产生了状态通知");
    if (slowReject.state.players[0].disposeCalls !== 1) throw new Error("过期播放器应只释放一次");
    if (!bytesEqual(before, canvasBytes(referenceCanvas))) throw new Error("过期 ready 拒绝改变了当前画布");
    view.dispose();
    return `status=${statuses.join("→")} pixel=unchanged`;
  });

  await check("plan.ground 公开 groundPoint 且与 item.groundPoint 一致", () => {
    const plan = fireballAt(0.3).plan;
    const withGroundPoint = plan.ground.find((entry) => entry.groundPoint);
    if (!withGroundPoint) throw new Error("plan.ground 中没有公开 groundPoint 的条目");
    if (JSON.stringify(withGroundPoint.groundPoint) !== JSON.stringify(withGroundPoint.item.groundPoint)) {
      throw new Error("plan.ground.groundPoint 与 item.groundPoint 不一致");
    }
    return `${plan.ground.length} 个 ground 项均保留 item.groundPoint 访问方式`;
  });

  await check("倒序/乱序拖时间轴：同一时间的挂点结果一致", () => {
    const facing = directionById.get("nw").facing;
    host.setFacing(facing);
    const order = [2.1, 0.38, 1.7, 0, 0.38, 2.1];
    const seen = new Map();
    for (const time of order) {
      const key = String(time);
      const hand = JSON.stringify(host.scene.resolveAnchor("caster", "hand", time));
      const hit = JSON.stringify(host.scene.resolveAnchor("target", "hit", time));
      if (seen.has(key) && (seen.get(key).hand !== hand || seen.get(key).hit !== hit)) {
        throw new Error(`t=${time} 重复查询结果不一致`);
      }
      seen.set(key, { hand, hit });
    }
    return `时间序列 ${order.join("→")}：手部/受击挂点可复现`;
  });

  await check("横版原版播放器同 t 可复现", () => {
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

  await check("斜俯视画布有实际像素", () => {
    fireballAt(1.1);
    if (!canvasHasPixels(offscreen)) throw new Error("画布为空");
    return "非空画布";
  });

  await check("夹具样板满足共同接口", () => {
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
  loadReference();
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

async function runReferenceUiRegression() {
  const checks = [];
  const check = (name, fn) => {
    try {
      const detail = fn();
      checks.push({ name, ok: true, detail: detail === undefined ? "" : String(detail) });
    } catch (error) {
      checks.push({ name, ok: false, detail: error?.message ?? String(error) });
    }
  };
  const snapshot = () => JSON.parse(stateJson.textContent);
  const failingSample = {
    id: "selftest-reference-failure",
    name: "selftest-reference-failure",
    referenceEffectId: "pixelfx:test",
    duration: 1,
    frameAt() {
      return [];
    },
    createReferencePlayer() {
      return {
        ready: Promise.reject(new Error("reference-ready-boom")),
        render() {},
        dispose() {},
      };
    },
  };

  try {
    await referenceView.load(failingSample, { seed: state.seed, time: state.t });
    check("页面级：当前 ready 拒绝时覆盖层显示原因", () => {
      if (referenceStatus.hidden) throw new Error("覆盖层未显示");
      if (!referenceStatus.textContent.includes("reference-ready-boom")) throw new Error(`覆盖层文案缺少原因：${referenceStatus.textContent}`);
      return referenceStatus.textContent.replace(/\n/g, " ");
    });
    check("页面级：当前 ready 拒绝时错误面板显示原因", () => {
      if (errorPanel.hidden) throw new Error("错误面板未显示");
      if (!errorPanel.textContent.includes("reference-ready-boom")) throw new Error("错误面板缺少原因");
      return "[横版原版] reference-ready-boom";
    });
    check("页面级：当前 ready 拒绝时状态快照 status/error 一致", () => {
      const current = snapshot();
      if (!current) throw new Error("无法读取状态快照");
      if (current.reference.status !== "error") throw new Error(`status=${current.reference.status}`);
      if (!String(current.reference.error).includes("reference-ready-boom")) throw new Error("状态快照缺少错误原因");
      if (current.errorsCount !== 0) throw new Error("横版失败不应计入 JS errors");
      return `status=error error=${current.reference.error}`;
    });
  } finally {
    loadReference();
  }

  check("页面级：切回可用样板后恢复播放并清空当前错误", () => {
    if (!referenceView.ready || referenceView.status !== "ready") throw new Error(`status=${referenceView.status}`);
    if (referenceStatus.hidden !== true) throw new Error("加载遮罩未隐藏");
    if (referenceView.error !== null) throw new Error("当前错误未清空");
    if (errorPanel.textContent.includes("reference-ready-boom")) throw new Error("错误面板仍保留已恢复样板的错误");
    const current = snapshot();
    if (!current || current.reference.status !== "ready" || current.reference.error !== null) throw new Error("状态快照未恢复 ready");
    return `status=${referenceView.status} error=null overlay=hidden`;
  });
  return checks;
}

async function runReferenceUiRegressionAndShow() {
  referenceUiChecks = await runReferenceUiRegression();
  dirty = true;
  renderAll();
}

async function runSelftestAndShow() {
  selftestResults = await runBrowserSelftest();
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

document.getElementById("selftest-btn").addEventListener("click", () => {
  runSelftestAndShow().catch((error) => recordError(error, "selftest"));
});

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
  loadReference();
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
// 只在这里创建一次原版播放器：selectSample 内部 loadReference 会同步清旧帧/进入 loading，
// 异步 ready 后再补渲染；不再在初始化里额外调用一次 recreate，避免同一样板创建两次。
selectSample(state.sampleId, { reset: false });
state.t = clamp(state.t, 0, duration());
syncScale();
updateControls();
referenceInitialCreates = referenceView.creates;

if (state.wantReferenceUiTest) await runReferenceUiRegressionAndShow();
if (state.wantSelftest) await runSelftestAndShow();
else {
  dirty = true;
  renderAll();
}

requestAnimationFrame(tick);