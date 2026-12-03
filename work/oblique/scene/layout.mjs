// 固定镜头 2D 斜俯视原型 · 场景几何 / 投影 / 挂点（纯 JS，无 DOM，可在 Node 里直接 import）
//
// 世界点约定（两个会话共同接口，见 README「接口契约」）：
//   { x, y, z }
//   x —— 地面坐标，向屏幕右
//   y —— 地面坐标，向屏幕下（纵深方向，投影时压缩）
//   z —— 离地高度，向上为正（投影时抬升）
//
// 首轮固定斜俯视，project({x,y,z}) -> 设计画布坐标 {x,y}：
//   sx = originX + x
//   sy = originY + y * depthY - z * heightZ
// 纵深压缩（depthY）与高度缩放（heightZ）只在这一层做，样板不重复实现。
// 投影是仿射变换，画面尺寸为设计分辨率 DESIGN（320×180），由宿主做整数倍最近邻放大。

export const DESIGN = Object.freeze({ width: 320, height: 180 });

export const PROJECTION = Object.freeze({
  originX: 160,
  originY: 112,
  // 地面 y 方向的纵深压缩系数（1 世界单位 y = depthY 屏幕像素）
  depthY: 0.55,
  // 离地 z 方向的高度缩放系数（1 世界单位 z = heightZ 屏幕像素，向上）
  heightZ: 0.85,
});

// 地面网格范围（世界单位）。只影响场景美术与夹具落点，不限制样板画到界外。
export const WORLD_GROUND = Object.freeze({
  minX: -150,
  maxX: 150,
  minY: -120,
  maxY: 120,
  tile: 24,
  majorEvery: 4,
});

// 两个像素角色：位置是「地面接触点」（脚点），朝向由 facing / 面向彼此决定。
export const ACTORS = Object.freeze({
  caster: Object.freeze({
    id: "caster",
    name: "施法者",
    world: Object.freeze({ x: -70, y: 34 }),
    palette: "caster",
    bobPhase: 0,
  }),
  target: Object.freeze({
    id: "target",
    name: "受击者",
    world: Object.freeze({ x: 82, y: -30 }),
    palette: "target",
    bobPhase: 1.7,
  }),
});

// 柱子：世界落点 + 世界高度（用同一投影算屏幕顶端），用于验证前后遮挡。
export const PILLAR = Object.freeze({
  id: "pillar",
  name: "石柱",
  world: Object.freeze({ x: 8, y: -6 }),
  halfWidth: 9,
  // 柱身在 z 方向的高度（世界单位）；投影后约为 height * heightZ 屏幕像素
  height: 78,
});

const S = Math.SQRT1_2;

// 八方向（世界地面朝向）：y 正方向是屏幕下（南），x 正方向是屏幕右（东）。
export const DIRECTIONS = Object.freeze([
  Object.freeze({ id: "e", label: "东", symbol: "→", facing: Object.freeze({ x: 1, y: 0 }) }),
  Object.freeze({ id: "se", label: "东南", symbol: "↘", facing: Object.freeze({ x: S, y: S }) }),
  Object.freeze({ id: "s", label: "南", symbol: "↓", facing: Object.freeze({ x: 0, y: 1 }) }),
  Object.freeze({ id: "sw", label: "西南", symbol: "↙", facing: Object.freeze({ x: -S, y: S }) }),
  Object.freeze({ id: "w", label: "西", symbol: "←", facing: Object.freeze({ x: -1, y: 0 }) }),
  Object.freeze({ id: "nw", label: "西北", symbol: "↖", facing: Object.freeze({ x: -S, y: -S }) }),
  Object.freeze({ id: "n", label: "北", symbol: "↑", facing: Object.freeze({ x: 0, y: -1 }) }),
  Object.freeze({ id: "ne", label: "东北", symbol: "↗", facing: Object.freeze({ x: S, y: -S }) }),
]);

export const DEFAULT_FACING = Object.freeze({ x: 1, y: 0 });

export function directionById(id) {
  const found = DIRECTIONS.find((direction) => direction.id === id);
  if (!found) throw new TypeError(`未知方向 id：${String(id)}（可选 ${DIRECTIONS.map((d) => d.id).join("/")}）`);
  return found;
}

export function normalizeFacing(facing = DEFAULT_FACING) {
  if (!facing || typeof facing !== "object" || !Number.isFinite(facing.x) || !Number.isFinite(facing.y)) {
    throw new TypeError(`facing 必须是 {x,y} 有限数字，收到 ${JSON.stringify(facing)}`);
  }
  const length = Math.hypot(facing.x, facing.y);
  if (!(length > 1e-9)) throw new TypeError(`facing 不能是零向量，收到 ${JSON.stringify(facing)}`);
  return { x: facing.x / length, y: facing.y / length };
}

function readCoordinate(point, axis, { optional = false } = {}) {
  const value = point?.[axis];
  if (value === undefined && optional) return 0;
  if (!Number.isFinite(value)) {
    throw new TypeError(`世界点 ${axis} 必须是有限数字，收到 ${JSON.stringify(point)}`);
  }
  return value;
}

/**
 * 世界点 -> 设计画布坐标。
 * @param {{x:number,y:number,z?:number}} point
 * @returns {{x:number,y:number}}
 */
export function project(point, projection = PROJECTION) {
  const x = readCoordinate(point, "x");
  const y = readCoordinate(point, "y");
  const z = readCoordinate(point, "z", { optional: true });
  return {
    x: projection.originX + x,
    y: projection.originY + y * projection.depthY - z * projection.heightZ,
  };
}

/** 只投地面位置（z=0），排序锚点用这个结果。 */
export function projectGround(point, projection = PROJECTION) {
  return project({ x: point?.x, y: point?.y, z: 0 }, projection);
}

export const ACTOR_IDS = Object.freeze(["caster", "target"]);
export const HOOKS = Object.freeze(["feet", "hand", "hit"]);

const TAU = Math.PI * 2;

function actorPhase(actorId) {
  return actorId === "target" ? 1.7 : 0;
}

/** 角色自己的地面朝向：施法者跟随场景 facing；受击者始终面向施法者。 */
export function actorFacing(actorId, facing = DEFAULT_FACING, actors = ACTORS) {
  if (actorId === "caster") return normalizeFacing(facing);
  if (actorId === "target") {
    const caster = actors.caster.world;
    const target = actors.target.world;
    return normalizeFacing({ x: caster.x - target.x, y: caster.y - target.y });
  }
  throw new TypeError(`未知 actor：${String(actorId)}（可选 ${ACTOR_IDS.join("/")}）`);
}

function bump01(x) {
  if (!(x > 0 && x < 1)) return 0;
  return Math.sin(Math.PI * x);
}

/**
 * 场景挂点解析。time = 本次施法开始后的秒数（可查询任意时刻，便于跳帧 / 残影）。
 * 返回世界坐标 {x,y,z}；feet 恒为地面接触点（z=0），保证脚点与排序锚点稳定。
 *
 * @param {"caster"|"target"} actorId
 * @param {"feet"|"hand"|"hit"} hook
 * @param {number} time 秒
 * @param {{facing?:{x:number,y:number}, actors?:object}} [options]
 */
export function resolveAnchor(actorId, hook, time = 0, options = {}) {
  const actors = options.actors ?? ACTORS;
  const facing = normalizeFacing(options.facing ?? DEFAULT_FACING);
  if (!ACTOR_IDS.includes(actorId)) {
    throw new TypeError(`resolveAnchor: actor 必须是 ${ACTOR_IDS.join("/")}，收到 ${String(actorId)}`);
  }
  if (!HOOKS.includes(hook)) {
    throw new TypeError(`resolveAnchor: hook 必须是 ${HOOKS.join("/")}，收到 ${String(hook)}`);
  }
  if (!Number.isFinite(time)) {
    throw new TypeError(`resolveAnchor: time 必须是有限数字，收到 ${String(time)}`);
  }
  const actor = actors[actorId];
  if (!actor) throw new TypeError(`resolveAnchor: 场景里没有 actor ${String(actorId)}`);
  const base = actor.world;
  const direction = actorFacing(actorId, facing, actors);
  const right = { x: -direction.y, y: direction.x };
  const phase = actorPhase(actorId);

  if (hook === "feet") {
    return { x: base.x, y: base.y, z: 0 };
  }

  if (hook === "hand") {
    // 手部：面向前方 + 侧向偏移；轻微呼吸/施法抬手的连续函数，任意时刻可求值。
    // 与 art.mjs 的 drawCharacter 共用：角色手掌/武器握点直接画在这个挂点的投影上。
    const sway = Math.sin(time * 1.9 + phase);
    const reach = 5.6 + 0.9 * sway;
    const side = 2.4;
    const breathe = 1.0 * Math.sin(time * 2.3 + phase * 1.3);
    const cast = 2.4 * bump01(Math.min(1, Math.max(0, time / 0.85)));
    return {
      x: base.x + direction.x * reach + right.x * side,
      y: base.y + direction.y * reach + right.y * side,
      z: 16.2 + breathe + cast,
    };
  }

  // hit：受击点 / 命中点（胸口高度），有轻微呼吸，方便样板按指定时刻取样。
  // art.mjs 的胸口标记直接画在这个挂点的投影上。
  const breath = 0.9 * Math.sin(time * 1.7 + phase);
  return {
    x: base.x + direction.x * 1.2,
    y: base.y + direction.y * 1.2,
    z: 13.2 + breath,
  };
}

const SPRITE_SECTORS = Object.freeze([
  Object.freeze({ index: 0, view: "side", mirror: false }), // 东
  Object.freeze({ index: 1, view: "down-side", mirror: false }), // 东南
  Object.freeze({ index: 2, view: "down", mirror: false }), // 南
  Object.freeze({ index: 3, view: "down-side", mirror: true }), // 西南
  Object.freeze({ index: 4, view: "side", mirror: true }), // 西
  Object.freeze({ index: 5, view: "up-side", mirror: true }), // 西北
  Object.freeze({ index: 6, view: "up", mirror: false }), // 北
  Object.freeze({ index: 7, view: "up-side", mirror: false }), // 东北
]);

/**
 * 世界地面朝向 -> 角色像素朝向（5 个唯一 view + 水平镜像 = 8 方向）。
 * 返回 { index, view, mirror }，view ∈ side/down-side/down/up-side/up。
 */
export function spriteFacing(facing) {
  const f = normalizeFacing(facing);
  const raw = Math.round(Math.atan2(f.y, f.x) / (Math.PI / 4));
  const index = ((raw % 8) + 8) % 8;
  return { ...SPRITE_SECTORS[index] };
}

/** 八方向 id -> 单位 facing（便于 UI / 测试）。 */
export function facingFromDirectionId(id) {
  return { ...directionById(id).facing };
}

/** 方向弧度（tests / art 用），范围 (-π, π]。 */
export function facingAngle(facing) {
  const f = normalizeFacing(facing);
  return Math.atan2(f.y, f.x);
}

export const MATH_TAU = TAU;