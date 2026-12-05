// 场景入口 / 宿主：把「样板 frameAt 返回的绘制项」和场景角色、石柱合成一帧。
//
// 宿主职责（共同接口第 4 条）：
//   - 清屏、按 layer/sort 排序、Canvas 状态隔离；
//   - world 项以地面接触点投影 Y 排序；贴身项以所属 actor 为排序基准；
//   - 样板 draw 只画自己的内容，宿主在每次 draw 前后 save/restore 并重置默认状态。
//
// 对外入口（供预览页 / Codex 集成）：
//   createObliqueScene({ samples })  -> 场景 + 样板注册表
//   createScenePlayer({ canvas, scene, samples }) -> 绑定 canvas 的播放器（render(t) 纯函数式）
//   createScene({ facing }) -> 纯几何/排序场景（无 DOM 依赖）

import {
  ACTORS,
  DEFAULT_REGISTRY,
  DESIGN,
  DIRECTIONS,
  HOOKS,
  PILLAR,
  PROP_HOOKS,
  PROJECTION,
  actorFacingAt,
  createActorRegistry,
  normalizeFacing,
  normalizeWater,
  project,
  resolveAnchor,
  waterAt,
} from "./layout.mjs";
import { drawCharacter, drawDebugOverlay, drawGroundBackground, drawPillar, recordCharacterPixels } from "./art.mjs";

// ---------------------------------------------------------------------------
// NEW-1 水下体积渲染（water volume）。
//
// 水体不是新的渲染器：它被拆成普通的绘制项，分别走既有的 ground / world / screen 管线——
//   * ground 层：`water-basin`（按纵深分带的水底染色 + 边缘）+ `water-caustics`（焦散光斑，可选）；
//   * world 层：`water-volume`（后壁 + 水面平面）与 `water-surface`（水面高光线），按体积远边缘的
//     地面投影 Y 和角色/石柱/特效一起排序；
//   * screen 层：`water-tint`（近景水色）与 `water-bubbles`（近景气泡，可选），在普通 screen 项之后、
//     调试叠层之前绘制（近景水色压在所有内容之上）。
//
// 动画相位按样板周期量化到 240 步，保证 `hash(t) === hash(t + duration)`（循环样板跨周期逐像素一致）。
// ---------------------------------------------------------------------------

const WATER_PHASE_STEPS = 240;
const WATER_BAYER4 = Object.freeze([0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5]);
const waterBayer = (x, y) => (WATER_BAYER4[((y & 3) << 2) | (x & 3)] + 0.5) / 16;

function parseHexColor(hex) {
  let h = String(hex).replace("#", "").trim();
  if (h.length === 3) h = h[0] + h[0] + h[1] + h[1] + h[2] + h[2];
  const n = Number.parseInt(h, 16);
  if (!Number.isFinite(n)) return [255, 255, 255];
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

const hexPad2 = (value) => Math.max(0, Math.min(255, Math.round(value))).toString(16).padStart(2, "0");

/** 颜色混合（k=0 -> a，k=1 -> b）。 */
function mixWaterColor(a, b, k) {
  const A = parseHexColor(a);
  const B = parseHexColor(b);
  const mix = (i) => A[i] + (B[i] - A[i]) * Math.max(0, Math.min(1, k));
  return `#${hexPad2(mix(0))}${hexPad2(mix(1))}${hexPad2(mix(2))}`;
}

/** 整数填充一个设计像素矩形（水体绘制专用；宿主保证绘制项内部状态隔离）。 */
function waterFill(ctx, color, alpha, x, y, w, h) {
  const W = Math.round(w);
  const H = Math.round(h);
  if (!(W > 0) || !(H > 0) || alpha <= 0) return;
  ctx.globalAlpha = Math.min(1, alpha);
  ctx.fillStyle = color;
  ctx.fillRect(Math.round(x), Math.round(y), W, H);
}

/** 水体动画相位：循环样板量化到 1/WATER_PHASE_STEPS 网格（跨周期逐位一致），一次性样板取 0..1 进度。 */
function waterPhase(t, sample) {
  const duration = Number.isFinite(sample?.duration) && sample.duration > 0 ? sample.duration : 1;
  const time = Number.isFinite(t) ? t : 0;
  if (sample?.loop === true) {
    const wrapped = ((time % duration) + duration) % duration;
    // +1e-6 frame 的 snep：避免了 0.5 帧边界上 `t` 与 `t+k*duration` 的浮点噪声把同一相位量化到相邻两帧
    // （例如 duration=4.8 时 t=0.13 正好落在 6.5 帧），保证跨周期逐像素一致。
    const step = Math.round((wrapped / duration) * WATER_PHASE_STEPS + 1e-6) % WATER_PHASE_STEPS;
    return step / WATER_PHASE_STEPS;
  }
  return Math.max(0, Math.min(1, time / duration));
}

/** 稳定的哈希随机 [0,1)（气泡/焦散抖动）；同 (seed,i,salt) 永远同值。 */
function waterRand(seed, i, salt) {
  let h =
    (Math.imul((seed | 0) ^ 0x9e3779b9, 0x85ebca6b) ^
      Math.imul((i | 0) + 0x27d4eb2f, 0xc2b2ae35) ^
      Math.imul((salt | 0) + 0x165667b1, 0x9e3779b1)) >>>
    0;
  h ^= h >>> 16;
  h = Math.imul(h, 0x7feb352d) >>> 0;
  h ^= h >>> 15;
  h = Math.imul(h, 0x846ca68b) >>> 0;
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

const WATER_ITEM_IDS = Object.freeze({
  basin: "water-basin",
  caustics: "water-caustics",
  volume: "water-volume",
  surface: "water-surface",
  tint: "water-tint",
  bubbles: "water-bubbles",
});

/** 体积按仿射投影后的轴对齐屏幕矩形（x0<x1、y0<y1、z0<z1 已由 normalizeWater 保证）。 */
function waterFootprint(projectFn, volume, z = 0) {
  const a = projectFn({ x: volume.x0, y: volume.y0, z });
  const b = projectFn({ x: volume.x1, y: volume.y1, z });
  return {
    left: Math.round(a.x),
    top: Math.round(a.y),
    right: Math.round(b.x),
    bottom: Math.round(b.y),
  };
}

/**
 * 由归一化水体描述生成三层的绘制项描述（world 项的 sortY 由宿主按 groundPoint 统一计算）。
 * @returns {{ground:object[], world:object[], screen:object[], palette:object, footprint:object, surfaceRect:object}}
 */
function createWaterPlan(water, { t, seed, sample, projectFn }) {
  const volume = water.volume;
  const phase = waterPhase(t, sample);
  const tauPhase = phase * Math.PI * 2;
  const palette = {
    deep: mixWaterColor(water.tint, "#03121d", 0.62),
    mid: water.tint,
    light: mixWaterColor(water.tint, "#dffbff", 0.55),
    glow: mixWaterColor(water.tint, "#f2ffff", 0.82),
    rim: mixWaterColor(water.tint, "#ffffff", 0.45),
  };
  const footprint = waterFootprint(projectFn, volume, 0);
  const surfaceTopLeft = projectFn({ x: volume.x0, y: volume.y0, z: water.surfaceZ });
  const surfaceBottomRight = projectFn({ x: volume.x1, y: volume.y1, z: water.surfaceZ });
  const surfaceRect = {
    left: Math.round(surfaceTopLeft.x),
    top: Math.round(surfaceTopLeft.y),
    right: Math.round(surfaceBottomRight.x),
    bottom: Math.round(surfaceBottomRight.y),
  };
  const width = Math.max(1, footprint.right - footprint.left);
  const height = Math.max(1, footprint.bottom - footprint.top);
  const center = (volume.x0 + volume.x1) / 2;
  const groundPoint = { x: center, y: (volume.y0 + volume.y1) / 2 };
  const farGroundPoint = { x: center, y: volume.y0 };

  // ---- ground 层：水底染色 + 焦散 ---------------------------------------------------------------
  const ground = [
    {
      id: WATER_ITEM_IDS.basin,
      label: WATER_ITEM_IDS.basin,
      kind: "water-ground",
      groundPoint: { ...groundPoint },
      draw(ctx) {
        // 从远到近分 6 带加深水底色调（没有额外 renderer：就是普通的整数 fillRect 地面内容）
        const bands = 6;
        for (let i = 0; i < bands; i += 1) {
          const y0 = footprint.top + Math.floor((i * height) / bands);
          const y1 = footprint.top + Math.floor(((i + 1) * height) / bands);
          const k = i / (bands - 1);
          waterFill(ctx, mixWaterColor(palette.deep, palette.mid, 0.25 + 0.45 * k), 0.3 + 0.16 * k, footprint.left, y0, width, Math.max(1, y1 - y0));
        }
        // 水底边缘：远/近边与两侧各 1px 的水色亮边
        waterFill(ctx, palette.light, 0.34, footprint.left, footprint.top, width, 1);
        waterFill(ctx, palette.deep, 0.5, footprint.left, footprint.bottom - 1, width, 1);
        waterFill(ctx, palette.mid, 0.3, footprint.left, footprint.top, 1, height);
        waterFill(ctx, palette.mid, 0.3, footprint.right - 1, footprint.top, 1, height);
      },
    },
  ];
  if (water.caustics) {
    ground.push({
      id: WATER_ITEM_IDS.caustics,
      label: WATER_ITEM_IDS.caustics,
      kind: "water-ground",
      groundPoint: { ...groundPoint },
      draw(ctx) {
        // 世界平面采样 + Bayer 抖动的焦散光斑（与上游 fish-school/jellyfish 的 caustics/bubbles 同源意象）
        const step = 9;
        for (let wy = volume.y0; wy < volume.y1; wy += step) {
          for (let wx = volume.x0; wx < volume.x1; wx += step) {
            const u = wx * 0.16 + 1.9 * Math.sin(wy * 0.12 + tauPhase);
            const v = wy * 0.19 + 1.9 * Math.sin(wx * 0.1 - tauPhase);
            const n = Math.sin(u) + Math.sin(v);
            const fall = Math.max(0, 1 - ((wx - center) / 150) ** 2 - ((wy - (volume.y0 + volume.y1) / 2) / 120) ** 2);
            const f = Math.max(0, 1 - Math.abs(n) * 5) * fall * (0.75 + 0.25 * Math.sin(wx * 0.05 - wy * 0.04 + 2 * tauPhase));
            if (f <= 0.22) continue;
            const p = projectFn({ x: wx, y: wy, z: 0 });
            const X = Math.round(p.x);
            const Y = Math.round(p.y);
            if (waterBayer(X, Y) >= f + 0.12) continue;
            waterFill(ctx, f > 0.55 ? palette.glow : palette.light, f > 0.55 ? 0.55 : 0.3, X, Y, 2, 1);
          }
        }
      },
    });
  }

  // ---- world 层：后壁 + 水面平面 / 水面高光 ------------------------------------------------------
  const world = [
    {
      id: WATER_ITEM_IDS.volume,
      label: WATER_ITEM_IDS.volume,
      kind: "water-world",
      groundPoint: { ...farGroundPoint },
      draw(ctx) {
        // 后壁：体积远边 y0 从水底到水面的水体截面（半透明水色，随深度的分带）
        const wall = waterFootprint(projectFn, volume, 0);
        const backWallTop = Math.round(projectFn({ x: volume.x0, y: volume.y0, z: water.surfaceZ }).y);
        const wallBottom = wall.top;
        const wallHeight = Math.max(1, wallBottom - backWallTop);
        const wallBands = 5;
        for (let i = 0; i < wallBands; i += 1) {
          const y0 = backWallTop + Math.floor((i * wallHeight) / wallBands);
          const y1 = backWallTop + Math.floor(((i + 1) * wallHeight) / wallBands);
          const k = i / (wallBands - 1);
          waterFill(ctx, mixWaterColor(palette.mid, palette.deep, 0.65 - 0.45 * k), 0.1 + 0.1 * (1 - k), wall.left, y0, Math.max(1, wall.right - wall.left), Math.max(1, y1 - y0));
        }
        // 水面平面：整个体积顶面的半透明水色（与水面高光分别成项，方便验收断言）
        const sw = Math.max(1, surfaceRect.right - surfaceRect.left);
        const sh = Math.max(1, surfaceRect.bottom - surfaceRect.top);
        waterFill(ctx, mixWaterColor(palette.mid, palette.light, 0.35), 0.1, surfaceRect.left, surfaceRect.top, sw, sh);
        waterFill(ctx, palette.light, 0.14, surfaceRect.left, surfaceRect.top + Math.floor(sh / 2), sw, Math.max(1, Math.floor(sh / 2)));
      },
    },
    {
      id: WATER_ITEM_IDS.surface,
      label: WATER_ITEM_IDS.surface,
      kind: "water-world",
      groundPoint: { ...farGroundPoint },
      draw(ctx) {
        // 水面线：体积顶面的亮边 + 随相位起伏的水面波纹高光
        const sw = Math.max(1, surfaceRect.right - surfaceRect.left);
        waterFill(ctx, palette.rim, 0.5, surfaceRect.left, surfaceRect.top, sw, 1);
        waterFill(ctx, palette.light, 0.3, surfaceRect.left, surfaceRect.top + 1, sw, 1);
        const points = Math.max(8, Math.floor(sw / 14));
        for (let i = 0; i < points; i += 1) {
          const x = surfaceRect.left + Math.round((i + 0.5) * (sw / points));
          const b = Math.sin(tauPhase * 2 + i * 1.9) * 2;
          waterFill(ctx, palette.glow, 0.5, x, surfaceRect.top + 1 + Math.round(b * 0.5), 3, 1);
        }
      },
    },
  ];

  // ---- screen 层：近景水色 + 近景气泡 ------------------------------------------------------------
  const screen = [
    {
      id: WATER_ITEM_IDS.tint,
      label: WATER_ITEM_IDS.tint,
      kind: "water-screen",
      draw(ctx) {
        // 近景水体色：整屏水色 + 向下渐深的 3 条扫描带（截屏压在所有 world/screen 内容之上）
        waterFill(ctx, mixWaterColor(palette.mid, "#071b28", 0.35), 0.14, 0, 0, DESIGN.width, DESIGN.height);
        waterFill(ctx, palette.deep, 0.1, 0, Math.round(DESIGN.height * 0.55), DESIGN.width, Math.round(DESIGN.height * 0.45));
        waterFill(ctx, palette.deep, 0.08, 0, Math.round(DESIGN.height * 0.78), DESIGN.width, Math.round(DESIGN.height * 0.22));
      },
    },
  ];
  if (water.bubbles) {
    screen.push({
      id: WATER_ITEM_IDS.bubbles,
      label: WATER_ITEM_IDS.bubbles,
      kind: "water-screen",
      draw(ctx) {
        // 近景气泡：确定性哈希起点 + 相位上升，整屏散落的水下气泡（屏幕层，体现「近景」）。
        // 每个气泡的上升速率取整数个「每循环」行程，使 progress 在 phase=0/1 严格闭合；
        // 否则非整数速率会在周期回绕时把所有气泡像素瞬移到另一位置（共享前景气泡接缝）。
        const count = 14;
        for (let i = 0; i < count; i += 1) {
          const cycles = 1 + Math.round(waterRand(seed, i, 1)); // 1 或 2 个完整行程/循环
          const progress = (phase * cycles + waterRand(seed, i, 2)) % 1;
          const x = 8 + Math.round(waterRand(seed, i, 3) * (DESIGN.width - 16));
          const bottom = DESIGN.height - 8;
          const y = Math.round(bottom - progress * (bottom - 26));
          const radius = 1 + Math.round(waterRand(seed, i, 4) * 1.4);
          // 回绕处平滑退场/重生：到达顶端前淡出、从底端淡入，避免整层气泡在周期边界瞬移。
          const edgeFade = Math.min(1, progress * 8, (1 - progress) * 8);
          const alpha = 0.42 * (1 - progress * 0.55) * edgeFade;
          waterFill(ctx, palette.glow, alpha, x, y, 1, 1);
          if (radius > 1) {
            const ring = Math.max(8, Math.round(radius * 12));
            for (let k = 0; k < ring; k += 1) {
              const a = (k / ring) * Math.PI * 2;
              waterFill(ctx, palette.light, alpha * 0.8, x + Math.cos(a) * radius, y + Math.sin(a) * radius, 1, 1);
            }
          }
        }
      },
    });
  }

  return { ground, world, screen, palette, footprint, surfaceRect, phase };
}

const SAMPLE_REQUIRED_FIELDS = Object.freeze([
  ["id", "string"],
  ["name", "string"],
  ["referenceEffectId", "string"],
  ["duration", "positive"],
  ["frameAt", "function"],
  ["createReferencePlayer", "function"],
]);

/** 校验样板是否满足共同接口；不满足时抛 TypeError（附带样板 id）。 */
export function assertSampleContract(sample, where = "样板") {
  if (!sample || typeof sample !== "object") {
    throw new TypeError(`${where}: 必须是对象，收到 ${String(sample)}`);
  }
  const label = typeof sample.id === "string" && sample.id ? `样板 ${sample.id}` : where;
  for (const [field, kind] of SAMPLE_REQUIRED_FIELDS) {
    const value = sample[field];
    if (kind === "string") {
      if (typeof value !== "string" || value.trim() === "") {
        throw new TypeError(`${label}: 字段 ${field} 必须是非空字符串`);
      }
    } else if (kind === "function") {
      if (typeof value !== "function") throw new TypeError(`${label}: 字段 ${field} 必须是函数`);
    } else if (kind === "positive") {
      if (!Number.isFinite(value) || value <= 0) {
        throw new TypeError(`${label}: 字段 duration 必须是正有限秒数，收到 ${String(value)}`);
      }
    }
  }
  if (sample.loop !== undefined && typeof sample.loop !== "boolean") {
    throw new TypeError(`${label}: 可选字段 loop 必须是布尔值，收到 ${String(sample.loop)}`);
  }
  if (sample.scene !== undefined && (sample.scene === null || typeof sample.scene !== "object")) {
    throw new TypeError(`${label}: 可选字段 scene 必须是对象（额外角色/道具/运动/水体声明）`);
  }
  if (sample.scene && sample.scene.water !== undefined) {
    // NEW-1：水体体积描述必须是合法的；不合法时在注册/构建期就抛出带字段路径的错误。
    normalizeWater(sample.scene.water, `${label}: scene.water`);
  }
  return sample;
}

function assertFiniteNumber(value, label) {
  if (!Number.isFinite(value)) throw new TypeError(`${label} 必须是有限数字，收到 ${String(value)}`);
  return value;
}

function assertItemPoint(point, label) {
  if (!point || typeof point !== "object") throw new TypeError(`${label} 必须是 {x,y} 地面点`);
  assertFiniteNumber(point.x, `${label}.x`);
  assertFiniteNumber(point.y, `${label}.y`);
  return { x: point.x, y: point.y };
}

/**
 * 校验 frameAt 返回的单个绘制项。
 * - layer 必须是 ground / world / screen；draw 必须是函数；
 * - world 项需要 groundPoint（贴身项可省略，回退到所属角色脚点）；
 * - 贴身项：actor 必须是该帧场景注册的角色，relativeOrder 必须是 -1 或 +1；
 * - replaceActor：world 项可以顶替某个角色精灵（角色瓦解等逐像素重绘），一个角色每帧至多一项；
 * - screen 项按数组顺序最后绘制，不接受 groundPoint/actor/relativeOrder/replaceActor。
 */
export function validateDrawItem(item, index, sampleId, t, options = {}) {
  const label = `样板 ${sampleId} frameAt(${Number(t).toFixed(3)}) 第 ${index} 项`;
  const actorIds = Array.isArray(options.actorIds) && options.actorIds.length ? options.actorIds : DEFAULT_REGISTRY.actorIds;
  if (!item || typeof item !== "object") throw new TypeError(`${label}: 必须是对象`);
  if (item.layer !== "ground" && item.layer !== "world" && item.layer !== "screen") {
    throw new TypeError(`${label}: layer 必须是 "ground" / "world" / "screen"，收到 ${String(item.layer)}`);
  }
  if (typeof item.draw !== "function") throw new TypeError(`${label}: draw 必须是函数`);
  if (item.layer === "screen") {
    if (item.groundPoint !== undefined) throw new TypeError(`${label}: screen 项不接受 groundPoint（屏幕坐标绘制）`);
    if (item.actor !== undefined || item.relativeOrder !== undefined) {
      throw new TypeError(`${label}: screen 项不接受 actor/relativeOrder（不参与角色深度排序）`);
    }
    if (item.replaceActor !== undefined) throw new TypeError(`${label}: screen 项不接受 replaceActor`);
    return item;
  }
  const attached = item.actor !== undefined;
  if (attached) {
    if (!actorIds.includes(item.actor)) {
      throw new TypeError(`${label}: actor 必须是该帧场景角色 ${actorIds.join("/")}，收到 ${String(item.actor)}`);
    }
    if (item.relativeOrder !== -1 && item.relativeOrder !== 1) {
      throw new TypeError(`${label}: 贴身项 relativeOrder 必须是 -1 或 +1，收到 ${String(item.relativeOrder)}`);
    }
  }
  if (item.replaceActor !== undefined) {
    if (item.layer !== "world") throw new TypeError(`${label}: replaceActor 只能用于 world 项`);
    if (!actorIds.includes(item.replaceActor)) {
      throw new TypeError(`${label}: replaceActor 必须是该帧场景角色 ${actorIds.join("/")}，收到 ${String(item.replaceActor)}`);
    }
    if (attached) throw new TypeError(`${label}: replaceActor 项不能同时声明 actor/relativeOrder`);
  }
  if (item.layer === "world") {
    if (item.groundPoint !== undefined) {
      assertItemPoint(item.groundPoint, `${label}.groundPoint`);
    } else if (!attached && item.replaceActor === undefined) {
      throw new TypeError(`${label}: world 项必须提供 groundPoint {x,y}（贴身项/替换角色项可省略）`);
    }
  }
  return item;
}

function resetCanvasState(ctx) {
  ctx.globalAlpha = 1;
  ctx.globalCompositeOperation = "source-over";
  ctx.imageSmoothingEnabled = false;
  if ("lineWidth" in ctx) ctx.lineWidth = 1;
  if ("lineCap" in ctx) ctx.lineCap = "butt";
  if ("lineJoin" in ctx) ctx.lineJoin = "miter";
  if ("filter" in ctx) ctx.filter = "none";
  if ("shadowBlur" in ctx) {
    ctx.shadowBlur = 0;
    ctx.shadowColor = "rgba(0,0,0,0)";
    ctx.shadowOffsetX = 0;
    ctx.shadowOffsetY = 0;
  }
  if (typeof ctx.setLineDash === "function") ctx.setLineDash([]);
}

/**
 * Canvas 的 save()/restore() 不会隔离「当前路径」。所以每个绘制回调前 beginPath() 给一条干净路径，
 * 回调结束后再 beginPath() 清掉它留下的路径，避免下一次 fill()/stroke() 误用上一个绘制项的路径。
 */
function clearCanvasPath(ctx) {
  if (typeof ctx.beginPath === "function") ctx.beginPath();
}

function withIsolatedState(ctx, fn) {
  ctx.save();
  try {
    resetCanvasState(ctx);
    clearCanvasPath(ctx);
    fn();
  } finally {
    clearCanvasPath(ctx);
    ctx.restore();
  }
}

/** 纯几何/排序场景（无 DOM）。 */
export function createScene(options = {}) {
  let facing = normalizeFacing(options.facing ?? { x: 1, y: 0 });

  function anchorAt(actorId, hook, time) {
    return resolveAnchor(actorId, hook, time, { facing, actors: ACTORS });
  }

  function projectFn(point) {
    return project(point, PROJECTION);
  }

  function projectGroundFn(point) {
    return project({ x: point?.x, y: point?.y, z: 0 }, PROJECTION);
  }

  /**
   * 合成一帧：frameAt -> 校验 -> 与角色/石柱一起排序 -> 返回可渲染的 plan。
   * @param {object} sample 已注册样板
   * @param {number} t 秒
   * @param {{seed?:number, debug?:boolean}} [planOptions]
   */
  function buildPlan(sample, t, planOptions = {}) {
    if (!sample || typeof sample.frameAt !== "function") {
      throw new TypeError("buildPlan: 需要带 frameAt 的样板对象");
    }
    assertFiniteNumber(t, "buildPlan: t");
    const seed = planOptions.seed ?? 1;
    const debug = planOptions.debug === true;
    const facingSnapshot = { ...facing };
    // 每个样板可选声明额外目标 / 道具锚点 / 角色位移 / 水下体积（`export const scene = {...}`），默认帧与首轮一致。
    // 循环样板可按需启用「可连续回绕的姿态时钟」：sample.scene.poseClock === true 时，角色绘制、手部挂点
    // 与效果共用 poseTime = t mod duration（见 layout.mjs）；未启用的循环样板保持原有绝对时间时序，
    // 一次性样板永远走绝对时间。
    const loopPose =
      sample.loop === true && sample.scene && sample.scene.poseClock === true && Number.isFinite(sample.duration) && sample.duration > 0;
    const poseTime = loopPose ? ((t % sample.duration) + sample.duration) % sample.duration : t;
    const registry = createActorRegistry(sample.scene ?? {}, { loop: loopPose, duration: sample.duration });
    // NEW-1：样板可选声明 `scene.water`（水下体积）。非法体积在这里抛带字段路径的 TypeError。
    const waterDescriptor =
      sample.scene && sample.scene.water !== undefined
        ? normalizeWater(sample.scene.water, `样板 ${sample.id}: scene.water`)
        : null;
    const anchorFn = (actorId, hook, time) =>
      resolveAnchor(actorId, hook, time, { facing: facingSnapshot, registry });
    const facingAt = (actorId, time) => actorFacingAt(actorId, time, { facing: facingSnapshot, registry });

    /** 角色可见像素（角色瓦解等逐像素样板用）：任意时刻可查询，含该时刻移动/朝向。 */
    const characterPixels = (actorId, time = poseTime) => {
      if (!registry.actors[actorId]) {
        throw new TypeError(`characterPixels: 场景里没有角色 ${String(actorId)}（actors: ${registry.actorIds.join("/")}）`);
      }
      const at = Number.isFinite(time) ? time : poseTime;
      return recordCharacterPixels({ actorId, facing: facingAt(actorId, at), sceneFacing: facingSnapshot, time: at, registry });
    };

    let rawItems;
    try {
      rawItems = sample.frameAt(t, {
        seed,
        facing: { ...facingSnapshot },
        resolveAnchor: anchorFn,
        characterPixels,
        // NEW-1：只有声明了水体的样板才会拿到 waterAt（世界点 -> {inside, depth, surfaceDistance}）。
        ...(waterDescriptor ? { waterAt: (point) => waterAt(waterDescriptor, point) } : {}),
      });
    } catch (error) {
      const wrapped = new Error(`[oblique] 样板 ${sample.id} frameAt(${Number(t).toFixed(3)}) 抛错：${error?.message ?? error}`);
      wrapped.cause = error;
      throw wrapped;
    }
    if (!Array.isArray(rawItems)) {
      throw new TypeError(`[oblique] 样板 ${sample.id} frameAt(${Number(t).toFixed(3)}) 必须返回数组，收到 ${typeof rawItems}`);
    }

    // NEW-1：水体本身作为真实场景内容生成绘制项（ground / world / screen 三层，仍走既有管线）。
    const waterPlan = waterDescriptor
      ? createWaterPlan(waterDescriptor, { t, seed, sample, projectFn })
      : null;

    const groundItems = [];
    const worldItems = [];
    const screenItems = [];
    const replaceByActor = new Map();
    rawItems.forEach((item, index) => {
      validateDrawItem(item, index, sample.id, t, { actorIds: registry.actorIds });
      if (item.layer === "ground") {
        groundItems.push(item);
        return;
      }
      if (item.layer === "screen") {
        screenItems.push(item);
        return;
      }
      if (item.replaceActor !== undefined) {
        if (replaceByActor.has(item.replaceActor)) {
          throw new TypeError(`[oblique] 样板 ${sample.id} frameAt(${Number(t).toFixed(3)}) 对角色 ${item.replaceActor} 声明了多个 replaceActor 项`);
        }
        replaceByActor.set(item.replaceActor, item);
        return;
      }
      worldItems.push(item);
    });

    let seq = 0;
    const atoms = [];
    const attachments = new Map();
    const actorEntries = new Map();

    for (const actorId of registry.actorIds) {
      const actorDef = registry.actors[actorId];
      const position = actorDef.positionAt(poseTime, facingSnapshot);
      const foot = projectFn({ x: position.x, y: position.y, z: 0 });
      const actorFace = facingAt(actorId, poseTime);
      const replacement = replaceByActor.get(actorId) ?? null;
      const entry = {
        kind: "actor",
        actorId,
        label: actorId,
        seq: seq++,
        anchorX: foot.x,
        sortY: foot.y,
        tier: 0,
        replaced: Boolean(replacement),
        draw(ctx) {
          if (replacement) replacement.draw(ctx, projectFn);
          else drawCharacter(ctx, { actorId, facing: actorFace, sceneFacing: facingSnapshot, time: poseTime, registry });
        },
      };
      atoms.push(entry);
      actorEntries.set(actorId, entry);
      attachments.set(actorId, { before: [], after: [] });
    }

    for (const propId of registry.propIds) {
      const prop = registry.props[propId];
      const foot = projectFn({ x: prop.world.x, y: prop.world.y, z: 0 });
      atoms.push({
        kind: prop.kind === "pillar" ? "pillar" : "prop",
        propId,
        label: propId,
        seq: seq++,
        anchorX: foot.x,
        sortY: foot.y,
        tier: 0,
        draw(ctx) {
          drawPillar(ctx, prop);
        },
      });
    }

    // NEW-1 world 层：water 体块 / 水面高光作为普通 world 原子参与同一套地面投影 Y 排序。
    const waterWorldEntries = [];
    if (waterPlan) {
      for (const waterItem of waterPlan.world) {
        const foot = projectFn({ x: waterItem.groundPoint.x, y: waterItem.groundPoint.y, z: 0 });
        const entry = {
          kind: "water",
          water: true,
          label: waterItem.id,
          id: waterItem.id,
          item: waterItem,
          groundPoint: { ...waterItem.groundPoint },
          seq: seq++,
          tier: 0,
          anchorX: foot.x,
          sortY: foot.y,
          draw(ctx, projectArg) {
            waterItem.draw(ctx, projectArg);
          },
        };
        atoms.push(entry);
        waterWorldEntries.push(entry);
      }
    }

    worldItems.forEach((item, index) => {
      const attached = item.actor !== undefined;
      const baseLabel = typeof item.id === "string" && item.id ? item.id : `world#${index}`;
      const owner = attached ? actorEntries.get(item.actor) : null;
      const entry = {
        kind: "world",
        label: attached ? `${baseLabel}(${item.actor}${item.relativeOrder > 0 ? "+1" : "-1"})` : baseLabel,
        item,
        id: item.id,
        actor: item.actor,
        relativeOrder: item.relativeOrder,
        groundPoint: item.groundPoint
          ? { ...item.groundPoint }
          : attached
            ? { x: owner ? owner.anchorX - PROJECTION.originX : ACTORS[item.actor].world.x, y: owner ? (owner.sortY - PROJECTION.originY) / PROJECTION.depthY : ACTORS[item.actor].world.y }
            : null,
        seq: seq++,
        tier: 0,
        draw(ctx, projectArg) {
          item.draw(ctx, projectArg);
        },
      };
      if (attached) {
        // 贴身项：钉在某角色深度槽，-1 紧贴角色前一层（先画/被角色遮挡），+1 紧贴角色后一层（后画/遮挡角色）
        // 贴身项与角色绘制/挂点共用同一周期时刻（自定义 moveAt 的循环样板不能一半 t、一半 poseTime）。
        entry.groundPoint = { ...registry.actors[item.actor].positionAt(poseTime, facingSnapshot) };
        entry.anchorX = owner.anchorX;
        entry.sortY = owner.sortY;
        entry.tier = item.relativeOrder;
        const group = attachments.get(item.actor);
        (item.relativeOrder < 0 ? group.before : group.after).push(entry);
      } else {
        const screen = projectFn({ x: item.groundPoint.x, y: item.groundPoint.y, z: 0 });
        entry.anchorX = screen.x;
        entry.sortY = screen.y;
        atoms.push(entry);
      }
    });

    // 排序：角色/道具/普通 world 项一起按地面接触点的投影 Y 从远到近（Y 小 = 远 = 先画）；
    // 同一锚点时用创建顺序做稳定 tie-break。贴身项随后插入所属角色的深度槽，保证紧邻角色，
    // 不会被同 Y 的普通项插在中间。
    atoms.sort((a, b) => a.sortY - b.sortY || a.seq - b.seq);
    const entries = [];
    for (const atom of atoms) {
      if (atom.kind !== "actor") {
        entries.push(atom);
        continue;
      }
      const group = attachments.get(atom.actorId);
      if (group) {
        entries.push(...group.before, atom, ...group.after);
        attachments.delete(atom.actorId);
      } else {
        entries.push(atom);
      }
    }

    // ground 层：与 23 的样板约定对齐——带 groundPoint 的贴地项也按投影 Y 从远到近画；
    // 没有 groundPoint 的项保持样板数组顺序（排在带锚点项之后，便于夹具兼容）。
    const ground = groundItems.map((item, index) => {
      const groundPoint = item.groundPoint;
      const hasDepth = groundPoint && Number.isFinite(groundPoint.x) && Number.isFinite(groundPoint.y);
      const screen = hasDepth ? projectFn({ x: groundPoint.x, y: groundPoint.y, z: 0 }) : null;
      return {
        kind: "ground",
        label: typeof item.id === "string" && item.id ? item.id : `ground#${index}`,
        id: item.id,
        item,
        // README 约定的公开字段：plan.ground[].groundPoint；item.groundPoint 仍然可访问
        groundPoint: groundPoint ? { x: groundPoint.x, y: groundPoint.y } : null,
        seq: index,
        hasDepth: Boolean(hasDepth),
        sortY: screen ? screen.y : null,
        draw(ctx, projectArg) {
          item.draw(ctx, projectArg);
        },
      };
    });
    ground.sort((a, b) => {
      if (a.hasDepth && b.hasDepth) return a.sortY - b.sortY || a.seq - b.seq;
      if (a.hasDepth) return -1;
      if (b.hasDepth) return 1;
      return a.seq - b.seq;
    });

    // screen 层：屏幕坐标内容（全屏转场 / 正立数字 / 近景雨幕），按数组顺序最后绘制。
    const screen = screenItems.map((item, index) => ({
      kind: "screen",
      label: typeof item.id === "string" && item.id ? item.id : `screen#${index}`,
      id: item.id,
      item,
      seq: index,
      draw(ctx, projectArg) {
        item.draw(ctx, projectArg);
      },
    }));

    // NEW-1：water 的 ground 项在背景之后、普通 ground 层之前整体绘制；screen 项在普通 screen 层之后绘制。
    const waterGroundEntries = waterPlan
      ? waterPlan.ground.map((item, index) => ({
          kind: "water",
          water: true,
          label: item.id,
          id: item.id,
          item,
          groundPoint: item.groundPoint ? { ...item.groundPoint } : null,
          seq: index,
          draw(ctx, projectArg) {
            item.draw(ctx, projectArg);
          },
        }))
      : [];
    const waterScreenEntries = waterPlan
      ? waterPlan.screen.map((item, index) => ({
          kind: "water",
          water: true,
          label: item.id,
          id: item.id,
          item,
          seq: index,
          draw(ctx, projectArg) {
            item.draw(ctx, projectArg);
          },
        }))
      : [];

    // 该帧的挂点快照：调试叠层/历史帧重绘只用这里的数据，不再按当前场景朝向重算。
    const anchors = [];
    for (const actorId of registry.actorIds) {
      for (const hook of HOOKS) {
        anchors.push({ actor: actorId, hook, world: anchorFn(actorId, hook, poseTime) });
      }
    }
    for (const propId of registry.propIds) {
      for (const hook of PROP_HOOKS) {
        anchors.push({ actor: propId, hook, world: anchorFn(propId, hook, t) });
      }
    }

    return {
      sampleId: sample.id,
      sampleName: sample.name,
      referenceEffectId: sample.referenceEffectId,
      t,
      poseTime,
      seed,
      debug,
      facing: facingSnapshot,
      design: DESIGN,
      projection: PROJECTION,
      actorIds: registry.actorIds,
      propIds: registry.propIds,
      ground,
      entries,
      screen,
      water: waterPlan
        ? {
            // NEW-1 水体快照：归一化描述 + 该帧投影范围 + 三层绘制项（ground/world/screen）+ 世界点查询。
            descriptor: waterDescriptor,
            phase: waterPlan.phase,
            palette: waterPlan.palette,
            footprint: waterPlan.footprint,
            surfaceRect: waterPlan.surfaceRect,
            counts: {
              ground: waterGroundEntries.length,
              world: waterWorldEntries.length,
              screen: waterScreenEntries.length,
            },
            ground: waterGroundEntries,
            world: waterWorldEntries,
            screen: waterScreenEntries,
            at(point) {
              return waterAt(waterDescriptor, point);
            },
          }
        : null,
      anchors,
      order: entries.map((entry) => entry.label),
      screenOrder: screen.map((entry) => entry.label),
      items: { all: rawItems, ground: groundItems, world: worldItems, screen: screenItems },
      counts: {
        effectGround: groundItems.length,
        effectWorld: worldItems.length,
        effectScreen: screenItems.length,
        water: {
          ground: waterGroundEntries.length,
          world: waterWorldEntries.length,
          screen: waterScreenEntries.length,
        },
        scene: registry.actorIds.length + registry.propIds.length,
        ordered: entries.length,
      },
      debugMarkers: {
        worldProjections: worldItems.filter((item) => item.groundPoint).length,
        anchors: registry.actorIds.length * HOOKS.length + registry.propIds.length * PROP_HOOKS.length,
        sortAnchors: entries.length,
      },
    };
  }

  /** 渲染 plan：清屏 -> ground 层 -> 排序后的 world 层 -> screen 层 -> 调试叠层。 */
  function renderPlan(ctx, plan, renderOptions = {}) {
    if (!ctx || typeof ctx.fillRect !== "function" || typeof ctx.save !== "function") {
      throw new TypeError("renderPlan: 需要一个 Canvas 2D 上下文");
    }
    const debug = renderOptions.debug ?? plan.debug;
    ctx.save();
    try {
      resetCanvasState(ctx);
      clearCanvasPath(ctx);
      drawGroundBackground(ctx);
      // NEW-1：水底染色/焦散压在地面背景上、普通 ground 特效之下。
      if (plan.water) {
        for (const entry of plan.water.ground) {
          withIsolatedState(ctx, () => entry.draw(ctx, projectFn));
        }
      }
      for (const entry of plan.ground) {
        withIsolatedState(ctx, () => entry.draw(ctx, projectFn));
      }
      for (const entry of plan.entries) {
        withIsolatedState(ctx, () => entry.draw(ctx, projectFn));
      }
      for (const entry of plan.screen ?? []) {
        withIsolatedState(ctx, () => entry.draw(ctx, projectFn));
      }
      // NEW-1：近景水色/气泡在普通 screen 内容之后（压在所有内容最上层，符合「近景」）。
      if (plan.water) {
        for (const entry of plan.water.screen) {
          withIsolatedState(ctx, () => entry.draw(ctx, projectFn));
        }
      }
      if (debug) {
        withIsolatedState(ctx, () => drawDebugOverlay(ctx, plan, { project: projectFn }));
      }
    } finally {
      clearCanvasPath(ctx);
      ctx.restore();
    }
    return plan;
  }

  const scene = {
    design: DESIGN,
    projection: PROJECTION,
    actors: ACTORS,
    pillar: PILLAR,
    directions: DIRECTIONS,
    get facing() {
      return { ...facing };
    },
    setFacing(next) {
      facing = normalizeFacing(next);
      return scene;
    },
    project: projectFn,
    projectGround: projectGroundFn,
    resolveAnchor: anchorAt,
    /** 当前时间下所有角色挂点的世界坐标快照（预览页调试面板用）。 */
    anchorSnapshot(time = 0) {
      assertFiniteNumber(time, "anchorSnapshot: time");
      const snapshot = [];
      for (const actorId of DEFAULT_REGISTRY.actorIds) {
        for (const hook of HOOKS) {
          snapshot.push({ actor: actorId, hook, world: anchorAt(actorId, hook, time) });
        }
      }
      return snapshot;
    },
    buildPlan,
    renderPlan,
    render(ctx, sample, t, planOptions = {}) {
      const plan = buildPlan(sample, t, planOptions);
      renderPlan(ctx, plan, planOptions);
      return plan;
    },
  };
  return scene;
}

/** 把 samples 注册表 + 场景绑定成可渲染的播放器。 */
export function createScenePlayer(options = {}) {
  const canvas = options.canvas;
  if (!canvas || typeof canvas.getContext !== "function") {
    throw new TypeError("createScenePlayer: 需要 { canvas }（HTMLCanvasElement）");
  }
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("createScenePlayer: 无法获取 Canvas 2D 上下文");
  const scene = options.scene ?? createScene();
  if (options.facing) scene.setFacing(options.facing);
  const samples = [];
  const byId = new Map();
  const register = (list) => {
    for (const sample of list) {
      assertSampleContract(sample);
      if (byId.has(sample.id)) throw new Error(`createScenePlayer: 样板 id 重复：${sample.id}`);
      samples.push(sample);
      byId.set(sample.id, sample);
    }
  };
  if (Array.isArray(options.samples)) register(options.samples);
  if (samples.length === 0) throw new Error("createScenePlayer: 至少需要 1 个样板");

  let sample = null;
  if (typeof options.sampleId === "string") {
    const found = byId.get(options.sampleId);
    if (!found) throw new Error(`createScenePlayer: 找不到样板 ${options.sampleId}（可选 ${[...byId.keys()].join("/")}）`);
    sample = found;
  } else {
    sample = samples[0];
  }

  let seed = Number.isFinite(options.seed) ? options.seed : 1;
  let debug = options.debug === true;
  let scale = Math.max(1, Math.floor(Number(options.scale) || 1));

  canvas.width = DESIGN.width;
  canvas.height = DESIGN.height;

  function applyScale() {
    if (canvas.style) {
      canvas.style.width = `${DESIGN.width * scale}px`;
      canvas.style.height = `${DESIGN.height * scale}px`;
      canvas.style.imageRendering = "pixelated";
    }
    if (canvas.dataset) canvas.dataset.scale = String(scale);
  }
  applyScale();

  const player = {
    canvas,
    ctx,
    scene,
    design: DESIGN,
    get samples() {
      return samples.slice();
    },
    get sample() {
      return sample;
    },
    get sampleId() {
      return sample.id;
    },
    get sampleIds() {
      return samples.map((item) => item.id);
    },
    get seed() {
      return seed;
    },
    get debug() {
      return debug;
    },
    get facing() {
      return scene.facing;
    },
    get scale() {
      return scale;
    },
    getSample(id) {
      const found = byId.get(id);
      if (!found) throw new Error(`player.getSample: 找不到样板 ${String(id)}`);
      return found;
    },
    setSample(next) {
      if (typeof next === "string") {
        const found = byId.get(next);
        if (!found) throw new Error(`player.setSample: 找不到样板 ${next}`);
        sample = found;
      } else {
        assertSampleContract(next);
        if (!byId.has(next.id)) {
          samples.push(next);
          byId.set(next.id, next);
        }
        sample = byId.get(next.id);
      }
      return player;
    },
    setSeed(next) {
      assertFiniteNumber(next, "player.setSeed: seed");
      seed = next;
      return player;
    },
    setDebug(next) {
      debug = next === true;
      return player;
    },
    setFacing(next) {
      scene.setFacing(next);
      return player;
    },
    setScale(next) {
      scale = Math.min(8, Math.max(1, Math.floor(Number(next) || 1)));
      applyScale();
      return player;
    },
    plan(t = 0) {
      return scene.buildPlan(sample, t, { seed, debug });
    },
    render(t = 0) {
      return scene.render(ctx, sample, t, { seed, debug });
    },
  };
  return player;
}

/**
 * 场景入口：接收 samples 数组，提供几何/挂点/渲染能力，并能创建绑定 canvas 的播放器。
 * 预览页只 import 这一个函数即可接入样板（夹具或 23 的 samples 分支）。
 */
export function createObliqueScene(options = {}) {
  const scene = createScene({ facing: options.facing });
  const samples = [];
  const byId = new Map();

  function register(list, where = "samples") {
    if (!Array.isArray(list)) throw new TypeError(`${where}: 必须是数组`);
    for (const sample of list) {
      assertSampleContract(sample, where);
      if (byId.has(sample.id)) throw new Error(`${where}: 样板 id 重复：${sample.id}`);
      samples.push(sample);
      byId.set(sample.id, sample);
    }
  }
  if (options.samples !== undefined) register(options.samples);

  const api = {
    scene,
    design: DESIGN,
    projection: PROJECTION,
    directions: DIRECTIONS,
    get samples() {
      return samples.slice();
    },
    get sampleIds() {
      return samples.map((sample) => sample.id);
    },
    get facing() {
      return scene.facing;
    },
    setFacing(next) {
      scene.setFacing(next);
      return api;
    },
    getSample(id) {
      const found = byId.get(id);
      if (!found) throw new Error(`scene.getSample: 找不到样板 ${String(id)}`);
      return found;
    },
    registerSamples(list) {
      register(list);
      return api;
    },
    project(point) {
      return scene.project(point);
    },
    projectGround(point) {
      return scene.projectGround(point);
    },
    resolveAnchor(actorId, hook, time) {
      return scene.resolveAnchor(actorId, hook, time);
    },
    anchorSnapshot(time) {
      return scene.anchorSnapshot(time);
    },
    buildPlan(sampleOrId, t, planOptions) {
      const sample = typeof sampleOrId === "string" ? api.getSample(sampleOrId) : sampleOrId;
      return scene.buildPlan(sample, t, planOptions);
    },
    renderPlan(ctx, plan, renderOptions) {
      return scene.renderPlan(ctx, plan, renderOptions);
    },
    createPlayer(playerOptions = {}) {
      return createScenePlayer({ ...playerOptions, scene, samples });
    },
  };
  return api;
}