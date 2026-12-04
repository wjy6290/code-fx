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
/** 场景道具（柱子等柱状锚点）的挂点：底部 / 顶端。 */
export const PROP_HOOKS = Object.freeze(["base", "top"]);

const TAU = Math.PI * 2;

function assertFiniteWorld(world, label) {
  const x = world?.x;
  const y = world?.y;
  if (!Number.isFinite(x) || !Number.isFinite(y)) {
    throw new TypeError(`${label} 必须是有限数字世界点 {x,y}，收到 ${JSON.stringify(world)}`);
  }
  return { x, y };
}

function readSourcePosition(point, fallback, label) {
  const x = point?.x === undefined ? fallback.x : point.x;
  const y = point?.y === undefined ? fallback.y : point.y;
  const z = point?.z === undefined ? 0 : point.z;
  if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(z)) {
    throw new TypeError(`${label} 返回了非有限世界点 ${JSON.stringify(point)}`);
  }
  return { x, y, z };
}

/**
 * 归一化一个角色定义。
 * - 内置 caster/target 的 world 固定取自 ACTORS，样板只能覆盖 moveAt/facing/phase 等运动与姿态字段；
 * - 样板额外声明的 target2/target3… 可以自定义 world/palette/facing；
 * - `facingMode`: "scene"（跟随场景朝向）/ "caster"（面向施法者当前位置，默认）/ "fixed"。
 */
function normalizeActorDefinition(id, spec = {}, defaults = {}) {
  const world = assertFiniteWorld(spec.world ?? defaults.world ?? { x: 0, y: 0 }, `actor ${id}.world`);
  const moveAt = typeof spec.moveAt === "function" ? spec.moveAt : defaults.moveAt ?? null;
  const fixedFacing = spec.facing ? normalizeFacing(spec.facing) : null;
  const facingMode = fixedFacing ? "fixed" : spec.facingMode ?? defaults.facingMode ?? "caster";
  const palette = typeof spec.palette === "string" && spec.palette ? spec.palette : defaults.palette ?? "target";
  const phase = Number.isFinite(spec.phase) ? spec.phase : Number.isFinite(defaults.phase) ? defaults.phase : 0;
  return {
    id,
    name: typeof spec.name === "string" && spec.name ? spec.name : defaults.name ?? id,
    kind: "actor",
    world,
    palette,
    phase,
    facingMode,
    fixedFacing,
    moveAt,
    positionAt(time, facing) {
      if (!moveAt) return { x: world.x, y: world.y, z: 0 };
      // 第二参数把当前场景地面朝向交给样板（facing-relative 位移/击退/跳跃）。旧样板只声明 (t)，多传参数无影响。
      const f = normalizeFacing(facing ?? DEFAULT_FACING);
      return readSourcePosition(moveAt(time, { facing: f }), world, `actor ${id}.moveAt`);
    },
  };
}

function normalizePropDefinition(spec = {}, index = 0, seen = new Set()) {
  const id = spec.id;
  if (typeof id !== "string" || !id.trim()) {
    throw new TypeError(`sample.scene.props[${index}].id 必须是非空字符串，收到 ${JSON.stringify(spec.id)}`);
  }
  if (seen.has(id)) throw new TypeError(`sample.scene 的 actor/prop id 重复：${id}`);
  seen.add(id);
  const world = assertFiniteWorld(spec.world, `prop ${id}.world`);
  return {
    id,
    name: typeof spec.name === "string" && spec.name ? spec.name : id,
    kind: "prop",
    world,
    halfWidth: Number.isFinite(spec.halfWidth) ? Math.max(1, spec.halfWidth) : 7,
    height: Number.isFinite(spec.height) ? Math.max(1, spec.height) : 56,
    palette: typeof spec.palette === "string" && spec.palette ? spec.palette : "stone",
  };
}

/**
 * 由样板可选导出的 `scene` 描述符构建每帧的角色/道具注册表（默认只有场景内置的 caster/target/石柱）。
 *
 *   export const scene = {
 *     caster: { moveAt(t) -> {x,y,z} },            // 可选：施法者实际位移/跳跃（z 为离地高度）
 *     target: { moveAt(t) -> {x,y,z} },            // 可选
 *     actors: [{ id, name, world, palette, facing?, moveAt? }],  // 额外目标（多目标命中/连线用）
 *     props: [{ id, name, world, halfWidth, height }],           // 场景锚点柱（激光栅栏等）
 *   };
 */
export function createActorRegistry(sampleScene = {}) {
  const spec = sampleScene && typeof sampleScene === "object" ? sampleScene : {};
  const seen = new Set();
  const actors = {};
  const registerActor = (definition) => {
    if (seen.has(definition.id)) throw new TypeError(`sample.scene 的 actor/prop id 重复：${definition.id}`);
    seen.add(definition.id);
    actors[definition.id] = definition;
  };
  registerActor(
    normalizeActorDefinition(
      "caster",
      { ...(spec.caster || {}), world: ACTORS.caster.world, name: ACTORS.caster.name, palette: "caster" },
      { facingMode: "scene", phase: 0 },
    ),
  );
  registerActor(
    normalizeActorDefinition(
      "target",
      { ...(spec.target || {}), world: ACTORS.target.world, name: ACTORS.target.name, palette: "target" },
      { facingMode: "caster", phase: 1.7 },
    ),
  );
  const extras = Array.isArray(spec.actors) ? spec.actors : [];
  extras.forEach((entry, index) => {
    if (!entry || typeof entry.id !== "string" || !entry.id.trim()) {
      throw new TypeError(`sample.scene.actors[${index}].id 必须是非空字符串`);
    }
    if (ACTOR_IDS.includes(entry.id)) {
      throw new TypeError(`sample.scene.actors 不能覆盖场景内置角色 ${entry.id}（用 caster/target 字段覆盖运动）`);
    }
    registerActor(
      normalizeActorDefinition(entry.id, entry, { facingMode: "caster", phase: 2.6 + index * 1.37, palette: "target" }),
    );
  });
  const props = {};
  // 默认石柱作为场景道具保留（与首轮逐像素一致）：样板可用 resolveAnchor("pillar","base"|"top",t) 取锚点。
  seen.add(PILLAR.id);
  props[PILLAR.id] = {
    id: PILLAR.id,
    name: PILLAR.name,
    kind: "pillar",
    world: PILLAR.world,
    halfWidth: PILLAR.halfWidth,
    height: PILLAR.height,
    palette: "stone",
  };
  const propList = Array.isArray(spec.props) ? spec.props : [];
  propList.forEach((entry, index) => {
    const prop = normalizePropDefinition(entry, index, seen);
    props[prop.id] = prop;
  });
  return Object.freeze({ actors: Object.freeze(actors), props: Object.freeze(props), actorIds: Object.freeze(Object.keys(actors)), propIds: Object.freeze(Object.keys(props)) });
}

/** 默认注册表：只有场景内置的 caster / target / 石柱，与首轮行为逐帧一致。 */
export const DEFAULT_REGISTRY = createActorRegistry();

function registryFromOptions(options = {}) {
  if (options.registry) return options.registry;
  const source = options.actors;
  const props = options.props && typeof options.props === "object" ? options.props : {};
  if (!source) return DEFAULT_REGISTRY;
  if (Object.keys(source).length === 0) return DEFAULT_REGISTRY;
  // 已经是归一化注册表（带 positionAt）
  const first = source[Object.keys(source)[0]];
  if (first && typeof first.positionAt === "function") {
    return { actors: source, props, actorIds: Object.keys(source), propIds: Object.keys(props) };
  }
  // 兼容旧的普通角色表（ACTORS 形状）
  const actors = {};
  for (const [id, def] of Object.entries(source)) {
    actors[id] = normalizeActorDefinition(id, def, {
      phase: Number.isFinite(def?.bobPhase) ? def.bobPhase : 0,
      palette: def?.palette ?? (id === "caster" ? "caster" : "target"),
      facingMode: id === "caster" ? "scene" : "caster",
    });
  }
  return { actors, props, actorIds: Object.keys(actors), propIds: Object.keys(props) };
}

function actorFacingFromRegistry(actorId, time, registry, sceneFacing) {
  const actor = registry.actors[actorId];
  if (!actor) throw new TypeError(`未知 actor：${String(actorId)}（可选 ${registry.actorIds.join("/")}）`);
  if (actor.facingMode === "fixed") return { ...actor.fixedFacing };
  if (actor.facingMode === "scene") return { ...sceneFacing };
  const caster = registry.actors.caster;
  const self = actor.positionAt(time, sceneFacing);
  const casterNow = caster.positionAt(time, sceneFacing);
  const dx = casterNow.x - self.x;
  const dy = casterNow.y - self.y;
  if (!(Math.hypot(dx, dy) > 1e-6)) return { ...sceneFacing };
  return normalizeFacing({ x: dx, y: dy });
}

/** 角色自己的地面朝向：施法者跟随场景 facing；其余角色默认面向施法者当前位置（可 fixed 覆盖）。 */
export function actorFacing(actorId, facing = DEFAULT_FACING, actors = ACTORS) {
  return actorFacingAt(actorId, 0, { facing, actors });
}

/** 任意时刻的角色朝向（移动会被考虑；跳帧/拖轴结果一致）。 */
export function actorFacingAt(actorId, time = 0, options = {}) {
  if (!Number.isFinite(time)) throw new TypeError(`actorFacingAt: time 必须是有限数字，收到 ${String(time)}`);
  const registry = registryFromOptions(options);
  const sceneFacing = normalizeFacing(options.facing ?? DEFAULT_FACING);
  return actorFacingFromRegistry(actorId, time, registry, sceneFacing);
}

function bump01(x) {
  if (!(x > 0 && x < 1)) return 0;
  return Math.sin(Math.PI * x);
}

/**
 * 场景挂点解析。time = 本次施法开始后的秒数（可查询任意时刻，便于跳帧 / 残影）。
 * 返回世界坐标 {x,y,z}；feet 是角色当前地面接触点（移动/跳跃时随 moveAt 变化，z 为离地高度）。
 *
 * @param {string} actorId 内置角色 / 样板声明的额外目标 / 场景道具 id
 * @param {"feet"|"hand"|"hit"|"base"|"top"} hook 角色挂点用 feet/hand/hit，道具锚点用 base/top
 * @param {number} time 秒
 * @param {{facing?:{x:number,y:number}, actors?:object, props?:object, registry?:object}} [options]
 */
export function resolveAnchor(actorId, hook, time = 0, options = {}) {
  if (!Number.isFinite(time)) {
    throw new TypeError(`resolveAnchor: time 必须是有限数字，收到 ${String(time)}`);
  }
  const registry = registryFromOptions(options);
  const sceneFacing = normalizeFacing(options.facing ?? DEFAULT_FACING);
  const actor = registry.actors[actorId];
  if (actor) {
    if (!HOOKS.includes(hook)) {
      throw new TypeError(`resolveAnchor: hook 必须是 ${HOOKS.join("/")}（角色挂点），收到 ${String(hook)}`);
    }
    const base = actor.positionAt(time, sceneFacing);
    const baseZ = Number.isFinite(base.z) ? base.z : 0;
    if (hook === "feet") return { x: base.x, y: base.y, z: baseZ };
    const direction = actorFacingFromRegistry(actorId, time, registry, sceneFacing);
    const right = { x: -direction.y, y: direction.x };
    const phase = actor.phase;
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
        z: baseZ + 16.2 + breathe + cast,
      };
    }
    // hit：受击点 / 命中点（胸口高度），有轻微呼吸，方便样板按指定时刻取样。
    const breath = 0.9 * Math.sin(time * 1.7 + phase);
    return {
      x: base.x + direction.x * 1.2,
      y: base.y + direction.y * 1.2,
      z: baseZ + 13.2 + breath,
    };
  }
  const prop = registry.props[actorId];
  if (prop) {
    if (!PROP_HOOKS.includes(hook)) {
      throw new TypeError(`resolveAnchor: hook 必须是 ${PROP_HOOKS.join("/")}（道具锚点），收到 ${String(hook)}`);
    }
    return hook === "base"
      ? { x: prop.world.x, y: prop.world.y, z: 0 }
      : { x: prop.world.x, y: prop.world.y, z: prop.height };
  }
  throw new TypeError(
    `resolveAnchor: 场景里没有 actor/prop ${String(actorId)}（actors: ${registry.actorIds.join("/")}；props: ${registry.propIds.join("/") || "无"}）`,
  );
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