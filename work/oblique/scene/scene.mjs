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
  project,
  resolveAnchor,
} from "./layout.mjs";
import { drawCharacter, drawDebugOverlay, drawGroundBackground, drawPillar, recordCharacterPixels } from "./art.mjs";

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
    throw new TypeError(`${label}: 可选字段 scene 必须是对象（额外角色/道具/运动声明）`);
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
    // 每个样板可选声明额外目标 / 道具锚点 / 角色位移（`export const scene = {...}`），默认帧与首轮一致。
    const registry = createActorRegistry(sample.scene ?? {});
    const anchorFn = (actorId, hook, time) =>
      resolveAnchor(actorId, hook, time, { facing: facingSnapshot, registry });
    const facingAt = (actorId, time) => actorFacingAt(actorId, time, { facing: facingSnapshot, registry });

    /** 角色可见像素（角色瓦解等逐像素样板用）：任意时刻可查询，含该时刻移动/朝向。 */
    const characterPixels = (actorId, time = t) => {
      if (!registry.actors[actorId]) {
        throw new TypeError(`characterPixels: 场景里没有角色 ${String(actorId)}（actors: ${registry.actorIds.join("/")}）`);
      }
      const at = Number.isFinite(time) ? time : t;
      return recordCharacterPixels({ actorId, facing: facingAt(actorId, at), sceneFacing: facingSnapshot, time: at, registry });
    };

    let rawItems;
    try {
      rawItems = sample.frameAt(t, {
        seed,
        facing: { ...facingSnapshot },
        resolveAnchor: anchorFn,
        characterPixels,
      });
    } catch (error) {
      const wrapped = new Error(`[oblique] 样板 ${sample.id} frameAt(${Number(t).toFixed(3)}) 抛错：${error?.message ?? error}`);
      wrapped.cause = error;
      throw wrapped;
    }
    if (!Array.isArray(rawItems)) {
      throw new TypeError(`[oblique] 样板 ${sample.id} frameAt(${Number(t).toFixed(3)}) 必须返回数组，收到 ${typeof rawItems}`);
    }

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
      const position = actorDef.positionAt(t, facingSnapshot);
      const foot = projectFn({ x: position.x, y: position.y, z: 0 });
      const actorFace = facingAt(actorId, t);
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
          else drawCharacter(ctx, { actorId, facing: actorFace, sceneFacing: facingSnapshot, time: t, registry });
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
        entry.groundPoint = { ...registry.actors[item.actor].positionAt(t, facingSnapshot) };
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

    // 该帧的挂点快照：调试叠层/历史帧重绘只用这里的数据，不再按当前场景朝向重算。
    const anchors = [];
    for (const actorId of registry.actorIds) {
      for (const hook of HOOKS) {
        anchors.push({ actor: actorId, hook, world: anchorFn(actorId, hook, t) });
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
      anchors,
      order: entries.map((entry) => entry.label),
      screenOrder: screen.map((entry) => entry.label),
      items: { all: rawItems, ground: groundItems, world: worldItems, screen: screenItems },
      counts: {
        effectGround: groundItems.length,
        effectWorld: worldItems.length,
        effectScreen: screenItems.length,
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
      for (const entry of plan.ground) {
        withIsolatedState(ctx, () => entry.draw(ctx, projectFn));
      }
      for (const entry of plan.entries) {
        withIsolatedState(ctx, () => entry.draw(ctx, projectFn));
      }
      for (const entry of plan.screen ?? []) {
        withIsolatedState(ctx, () => entry.draw(ctx, projectFn));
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