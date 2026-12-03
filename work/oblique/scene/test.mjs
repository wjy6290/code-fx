// 斜俯视场景 / 夹具的 Node 无 DOM 测试。
//
//   node work/oblique/scene/test.mjs
//
// 覆盖：
//   - 投影（x→右、y→下且压缩、z→上）与「z 改变绘制高度但脚点/排序锚点稳定」
//   - resolveAnchor 任意时刻可查询、feet 恒定、纯函数
//   - 八方向 facing / 角色朝向 / 夹具扇形方向
//   - 角色与普通世界项按地面接触点投影 Y 排序
//   - 贴身层 actor + relativeOrder ±1 以角色为排序基准
//   - 石柱前后遮挡可复现（fixture-occlusion 时间轴）
//   - 一次性样板结束后 frameAt 返回空数组
//   - 同 t / seed / facing 确定性、任意时间跳转稳定（无状态泄漏）
//   - ground 层先于 world 层、Canvas 状态隔离、调试图层不改变排序
//   - samples 数组入口 / 播放器 API / 样板契约校验 / 横版原版播放器契约
//   - 像素绘制坐标为整数（边缘清晰）

import assert from "node:assert/strict";
import { createHash } from "node:crypto";

import {
  ACTORS,
  DEBUG_LEGEND,
  DESIGN,
  DIRECTIONS,
  PILLAR,
  PROJECTION,
  SCENE_COLORS,
  assertSampleContract,
  createFixtureReferencePlayer,
  createObliqueScene,
  createScene,
  createScenePlayer,
  fanDirection,
  fixtureSamples,
  normalizeFacing,
  project,
  projectGround,
  resolveAnchor,
  spriteFacing,
} from "./index.mjs";

// ---------------------------------------------------------------------------
// Mock Canvas 2D：记录绘制操作与状态，供无 DOM 测试
// ---------------------------------------------------------------------------

const DEFAULT_STATE = () => ({
  fillStyle: "#000000",
  strokeStyle: "#000000",
  globalAlpha: 1,
  globalCompositeOperation: "source-over",
  lineWidth: 1,
  lineCap: "butt",
  lineJoin: "miter",
  imageSmoothingEnabled: true,
  filter: "none",
  shadowBlur: 0,
  shadowColor: "rgba(0,0,0,0)",
  shadowOffsetX: 0,
  shadowOffsetY: 0,
});

class MockCtx {
  constructor() {
    Object.assign(this, DEFAULT_STATE());
    this.ops = [];
    this.stack = [];
    this.depth = 0;
    this.maxDepth = 0;
  }

  save() {
    this.stack.push({ ...DEFAULT_STATE(), ...this.pickState() });
    this.depth += 1;
    this.maxDepth = Math.max(this.maxDepth, this.depth);
  }

  restore() {
    const state = this.stack.pop();
    if (state) Object.assign(this, state);
    this.depth -= 1;
  }

  pickState() {
    const state = {};
    for (const key of Object.keys(DEFAULT_STATE())) state[key] = this[key];
    return state;
  }

  fillRect(x, y, w, h) {
    this.ops.push({
      op: "fillRect",
      x,
      y,
      w,
      h,
      style: this.fillStyle,
      alpha: this.globalAlpha,
      lineWidth: this.lineWidth,
      smoothing: this.imageSmoothingEnabled,
    });
  }

  clearRect(x, y, w, h) {
    this.ops.push({ op: "clearRect", x, y, w, h });
  }

  setLineDash(values) {
    this.ops.push({ op: "setLineDash", values: [...values] });
  }

  getLineDash() {
    return [];
  }
}

function makeCanvas() {
  const ctx = new MockCtx();
  const canvas = {
    width: 0,
    height: 0,
    style: {},
    dataset: {},
    getContext() {
      return ctx;
    },
  };
  return { canvas, ctx };
}

function hashOps(ops) {
  return createHash("sha256").update(JSON.stringify(ops)).digest("hex");
}

function play(sample, t, options = {}) {
  const { canvas, ctx } = makeCanvas();
  const player = createScenePlayer({
    canvas,
    samples: options.samples ?? [sample],
    sampleId: sample.id,
    seed: options.seed ?? 7,
    facing: options.facing,
    debug: options.debug === true,
  });
  const plan = player.render(t);
  return { ctx, plan, player };
}

function lastFrameOps(ctx, render) {
  const before = ctx.ops.length;
  const plan = render();
  return { plan, ops: ctx.ops.slice(before) };
}

function syntheticSample(items, duration = 10) {
  return {
    id: "synthetic",
    name: "synthetic",
    referenceEffectId: "pixelfx:test",
    duration,
    frameAt(t) {
      return t >= 0 && t < duration ? items : [];
    },
    createReferencePlayer() {
      return { render() {}, dispose() {} };
    },
  };
}

function worldMarker({ color, groundPoint, z = 0, actor, relativeOrder, leak = false }) {
  const item = {
    layer: "world",
    draw(ctx, projectFn) {
      if (leak) {
        ctx.globalAlpha = 0.2;
        ctx.lineWidth = 9;
        ctx.imageSmoothingEnabled = true;
      }
      const screen = projectFn({ x: groundPoint.x, y: groundPoint.y, z });
      ctx.fillStyle = color;
      ctx.fillRect(Math.round(screen.x), Math.round(screen.y), 2, 2);
    },
  };
  if (groundPoint) item.groundPoint = { ...groundPoint };
  if (actor) {
    item.actor = actor;
    item.relativeOrder = relativeOrder;
  }
  return item;
}

function groundMarker(color, groundPoint) {
  const item = {
    layer: "ground",
    draw(ctx) {
      ctx.fillStyle = color;
      ctx.fillRect(1, 1, 1, 1);
    },
  };
  if (groundPoint) item.groundPoint = { ...groundPoint };
  return item;
}

const results = { passed: 0, failed: 0, failures: [] };

function test(name, fn) {
  try {
    fn();
    results.passed += 1;
    console.log(`ok ${results.passed} - ${name}`);
  } catch (error) {
    results.failed += 1;
    results.failures.push({ name, error });
    console.error(`FAIL - ${name}\n${error?.stack ?? error}`);
  }
}

const FIREBALL_SAMPLE = fixtureSamples.find((sample) => sample.id === "fixture-fireball");
const OCCLUSION_SAMPLE = fixtureSamples.find((sample) => sample.id === "fixture-occlusion");
const DIRECTION_SAMPLE = fixtureSamples.find((sample) => sample.id === "fixture-direction");
const EAST = DIRECTIONS.find((direction) => direction.id === "e").facing;

// ---------------------------------------------------------------------------
// 1. 投影
// ---------------------------------------------------------------------------

test("project: 地面 x 向屏幕右、y 向屏幕下且纵深压缩、z 向上", () => {
  const origin = project({ x: 0, y: 0, z: 0 });
  assert.equal(project({ x: 10, y: 0, z: 0 }).x, origin.x + 10);
  assert.ok(Math.abs(project({ x: 0, y: 10, z: 0 }).y - (origin.y + 10 * PROJECTION.depthY)) < 1e-12);
  assert.ok(10 * PROJECTION.depthY < 10, "纵深应被压缩");
  assert.ok(Math.abs(project({ x: 0, y: 0, z: 10 }).y - (origin.y - 10 * PROJECTION.heightZ)) < 1e-12);
  assert.ok(project({ x: 0, y: 0, z: 10 }).y < origin.y, "z 向上应在屏幕上抬");
  assert.deepEqual(projectGround({ x: 7, y: -3 }), project({ x: 7, y: -3, z: 0 }));
});

test("z 改变绘制高度时脚点与排序锚点稳定（排序键不用 z）", () => {
  const ground = { x: -40, y: -60 };
  const sample = syntheticSample([
    worldMarker({ color: "#010101", groundPoint: ground, z: 0 }),
    worldMarker({ color: "#020202", groundPoint: ground, z: 40 }),
  ]);
  const { plan, ctx } = play(sample, 1);
  const effectEntries = plan.entries.filter((entry) => entry.kind === "world");
  assert.equal(effectEntries.length, 2);
  assert.equal(effectEntries[0].sortY, effectEntries[1].sortY, "排序锚点不应随 z 改变");
  assert.deepEqual(plan.order.slice(0, 2), ["world#0", "world#1"]);
  const low = ctx.ops.find((op) => op.op === "fillRect" && op.style === "#010101");
  const high = ctx.ops.find((op) => op.op === "fillRect" && op.style === "#020202");
  assert.ok(low && high, "两个悬浮项都应绘制");
  assert.ok(
    Math.abs(low.y - high.y - 40 * PROJECTION.heightZ) <= 1,
    `z=40 的绘制高度应抬高约 ${40 * PROJECTION.heightZ}px，实际 ${low.y - high.y}`,
  );
});

// ---------------------------------------------------------------------------
// 2. 挂点
// ---------------------------------------------------------------------------

test("resolveAnchor: feet 恒为脚点、任意时刻纯函数可查询、其它挂点离地", () => {
  const scene = createScene({ facing: EAST });
  const feetEarly = scene.resolveAnchor("caster", "feet", 0.31);
  const feetLate = scene.resolveAnchor("caster", "feet", 2.71);
  assert.deepEqual(feetEarly, feetLate);
  assert.equal(feetEarly.z, 0);
  assert.deepEqual(
    { x: feetEarly.x, y: feetEarly.y },
    { x: ACTORS.caster.world.x, y: ACTORS.caster.world.y },
  );
  const handA = scene.resolveAnchor("caster", "hand", 0.4);
  const handB = scene.resolveAnchor("caster", "hand", 0.4);
  assert.deepEqual(handA, handB, "同一时刻重复查询必须一致");
  assert.ok(handA.z > 15, "手部应离地");
  const hit = scene.resolveAnchor("target", "hit", 1.72);
  assert.ok(hit.z > 10, "命中点应在胸口高度");
  assert.notDeepEqual(handA, scene.resolveAnchor("caster", "hand", 1.1), "手部动画应随时间变化");
  assert.throws(() => scene.resolveAnchor("nobody", "feet", 0), /actor/);
  assert.throws(() => scene.resolveAnchor("caster", "nose", 0), /hook/);
  assert.throws(() => scene.resolveAnchor("caster", "hand", Number.NaN), /time/);
});

test("场景向样板提供的 facing 已归一化，seed/resolveAnchor 可用", () => {
  let captured = null;
  const sample = {
    id: "capture",
    name: "capture",
    referenceEffectId: "pixelfx:test",
    duration: 5,
    frameAt(t, context) {
      captured = context;
      return [];
    },
    createReferencePlayer() {
      return { render() {}, dispose() {} };
    },
  };
  play(sample, 0.5, { facing: { x: 3, y: 4 }, seed: 12 });
  assert.ok(captured, "frameAt 应被调用");
  assert.ok(Math.abs(captured.facing.x - 0.6) < 1e-12);
  assert.ok(Math.abs(captured.facing.y - 0.8) < 1e-12);
  assert.equal(captured.seed, 12);
  assert.equal(typeof captured.resolveAnchor, "function");
});

// ---------------------------------------------------------------------------
// 3. 八方向
// ---------------------------------------------------------------------------

test("八方向：facing 决定手部前伸方向与角色像素朝向", () => {
  const scene = createScene({ facing: EAST });
  const expectedSprites = {
    e: { view: "side", mirror: false },
    se: { view: "down-side", mirror: false },
    s: { view: "down", mirror: false },
    sw: { view: "down-side", mirror: true },
    w: { view: "side", mirror: true },
    nw: { view: "up-side", mirror: true },
    n: { view: "up", mirror: false },
    ne: { view: "up-side", mirror: false },
  };
  for (const direction of DIRECTIONS) {
    scene.setFacing(direction.facing);
    const feet = scene.resolveAnchor("caster", "feet", 0.6);
    const hand = scene.resolveAnchor("caster", "hand", 0.6);
    const forward = (hand.x - feet.x) * direction.facing.x + (hand.y - feet.y) * direction.facing.y;
    assert.ok(forward > 4, `${direction.id}: 手部应朝 facing 前方（forward=${forward}）`);
    // 地面方向投影：地面点沿 facing 移动的屏幕方向与 facing 分量同号
    const groundAhead = projectGround({
      x: feet.x + direction.facing.x * 10,
      y: feet.y + direction.facing.y * 10,
    });
    const groundFeet = projectGround({ x: feet.x, y: feet.y });
    if (Math.abs(direction.facing.x) > 0.2) {
      assert.equal(Math.sign(groundAhead.x - groundFeet.x), Math.sign(direction.facing.x));
    }
    if (Math.abs(direction.facing.y) > 0.2) {
      assert.equal(Math.sign(groundAhead.y - groundFeet.y), Math.sign(direction.facing.y));
    }
    const sprite = spriteFacing(direction.facing);
    assert.equal(sprite.view, expectedSprites[direction.id].view, `${direction.id}: sprite view`);
    assert.equal(sprite.mirror, expectedSprites[direction.id].mirror, `${direction.id}: sprite mirror`);
  }
});

test("八方向切换会改变夹具绘制结果（8 个方向 8 个不同帧）", () => {
  const hashes = new Set();
  for (const direction of DIRECTIONS) {
    const { ctx } = play(DIRECTION_SAMPLE, 0.75, { facing: direction.facing });
    hashes.add(hashOps(ctx.ops));
  }
  assert.equal(hashes.size, 8, "8 个方向应产生 8 个不同画面");
  const fan = fanDirection(DIRECTIONS.find((d) => d.id === "ne").facing, 0);
  assert.ok(Math.abs(fan.x - Math.SQRT1_2) < 1e-12 && Math.abs(fan.y + Math.SQRT1_2) < 1e-12);
});

// ---------------------------------------------------------------------------
// 4. 深度排序 / 贴身层 / 石柱遮挡
// ---------------------------------------------------------------------------

test("角色与普通世界项按地面接触点的投影 Y 排序（远 -> 近）", () => {
  const sample = syntheticSample([
    worldMarker({ color: "#111111", groundPoint: { x: 0, y: -110 } }),
    worldMarker({ color: "#222222", groundPoint: { x: 0, y: 100 } }),
  ]);
  const { plan } = play(sample, 1);
  assert.deepEqual(plan.order, ["world#0", "target", "pillar", "caster", "world#1"]);
  const sortYs = plan.entries.map((entry) => entry.sortY);
  for (let i = 1; i < sortYs.length; i += 1) {
    assert.ok(sortYs[i] >= sortYs[i - 1], "world 层必须按 sortY 升序绘制");
  }
  assert.equal(plan.entries.find((entry) => entry.kind === "pillar").sortY, projectGround(PILLAR.world).y);
});

test("贴身层 relativeOrder 以所属角色为排序基准（±1 紧邻角色）", () => {
  // groundPoint 故意选在远处：如果宿主没有用角色基准，排序会完全不同
  const sample = syntheticSample([
    worldMarker({ color: "#aaaaaa", groundPoint: { x: 0, y: -110 }, actor: "caster", relativeOrder: -1 }),
    worldMarker({ color: "#bbbbbb", groundPoint: { x: 0, y: 100 }, actor: "caster", relativeOrder: 1 }),
  ]);
  const { plan } = play(sample, 1);
  const order = plan.order;
  const casterIndex = order.indexOf("caster");
  assert.ok(casterIndex > 0, "caster 应存在");
  assert.equal(order[casterIndex - 1], "world#0(caster-1)", "-1 应紧贴在角色前一层");
  assert.equal(order[casterIndex + 1], "world#1(caster+1)", "+1 应紧贴在角色后一层");
  const attached = plan.entries.filter((entry) => entry.actor === "caster");
  assert.equal(attached.length, 2);
  const casterEntry = plan.entries.find((entry) => entry.actorId === "caster");
  for (const entry of attached) assert.equal(entry.sortY, casterEntry.sortY);
});

test("石柱前后遮挡：fixture-occlusion 时间轴上柱后可复现地切到柱前", () => {
  const behind = play(OCCLUSION_SAMPLE, 0.1, { facing: DIRECTIONS[2].facing });
  const front = play(OCCLUSION_SAMPLE, 1.6, { facing: DIRECTIONS[2].facing });
  const pillarIndexBehind = behind.plan.order.indexOf("pillar");
  const pillarIndexFront = front.plan.order.indexOf("pillar");
  const wispIndexBehind = behind.plan.order.indexOf("world#3");
  const wispIndexFront = front.plan.order.indexOf("world#3");
  assert.ok(pillarIndexBehind > 0 && wispIndexBehind > 0);
  assert.ok(wispIndexBehind < pillarIndexBehind, "t=0.1 灵体在石柱后方（先画，被柱遮挡）");
  assert.ok(wispIndexFront > pillarIndexFront, "t=1.6 灵体在石柱前方（后画，盖住柱）");
  const wispEntryBehind = behind.plan.entries.find((entry) => entry.label === "world#3");
  const wispEntryFront = front.plan.entries.find((entry) => entry.label === "world#3");
  const pillarY = projectGround(PILLAR.world).y;
  assert.ok(wispEntryBehind.sortY < pillarY);
  assert.ok(wispEntryFront.sortY > pillarY);
  // 可复现：同一时刻重复合成排序一致
  assert.deepEqual(behind.plan.order, play(OCCLUSION_SAMPLE, 0.1, { facing: DIRECTIONS[2].facing }).plan.order);
  assert.deepEqual(front.plan.order, play(OCCLUSION_SAMPLE, 1.6, { facing: DIRECTIONS[2].facing }).plan.order);
});

test("贴身层紧邻角色：同投影 Y 的普通 world 项不会插进 ±1 中间", () => {
  const sample = syntheticSample([
    worldMarker({ color: "#aaaaaa", groundPoint: { x: 0, y: -110 }, actor: "caster", relativeOrder: -1 }),
    worldMarker({ color: "#bbbbbb", groundPoint: { x: ACTORS.caster.world.x, y: ACTORS.caster.world.y } }),
    worldMarker({ color: "#cccccc", groundPoint: { x: 0, y: 100 }, actor: "caster", relativeOrder: 1 }),
  ]);
  const { plan } = play(sample, 1);
  const order = plan.order;
  const casterIndex = order.indexOf("caster");
  assert.ok(casterIndex > 0);
  assert.equal(order[casterIndex - 1], "world#0(caster-1)");
  assert.equal(order[casterIndex + 1], "world#2(caster+1)");
  assert.equal(order[casterIndex + 2], "world#1", "同 Y 的普通项排在贴身 +1 之后");
});

// ---------------------------------------------------------------------------
// 5. 一次性样板结束 / 确定性 / 跳帧稳定
// ---------------------------------------------------------------------------

test("一次性夹具样板结束后 frameAt 返回空数组", () => {
  const anchorFn = (actor, hook, time) => resolveAnchor(actor, hook, time, { facing: EAST });
  for (const sample of fixtureSamples) {
    const context = { seed: 1, facing: EAST, resolveAnchor: anchorFn };
    assert.deepEqual(sample.frameAt(sample.duration, context), [], `${sample.id} t=duration 应为空`);
    assert.deepEqual(sample.frameAt(sample.duration + 0.7, context), [], `${sample.id} t>duration 应为空`);
    assert.deepEqual(sample.frameAt(-0.1, context), [], `${sample.id} t<0 应为空`);
    const { plan } = play(sample, sample.duration, { facing: EAST });
    assert.equal(plan.counts.effectGround, 0);
    assert.equal(plan.counts.effectWorld, 0);
    assert.equal(plan.entries.length, 3, "场景角色与石柱仍然绘制");
  }
});

test("同 t/seed/facing 稳定重现；任意时间跳转不改变结果", () => {
  const options = { facing: DIRECTIONS[1].facing, seed: 5 };
  const a = play(FIREBALL_SAMPLE, 1.05, options);
  const b = play(FIREBALL_SAMPLE, 1.05, options);
  assert.equal(hashOps(a.ctx.ops), hashOps(b.ctx.ops), "独立两次渲染应逐帧一致");

  // 同一个播放器先跳去别的时间，再回到 1.05，必须与直接渲染 1.05 相同
  const { canvas, ctx } = makeCanvas();
  const player = createScenePlayer({
    canvas,
    samples: [FIREBALL_SAMPLE],
    sampleId: FIREBALL_SAMPLE.id,
    seed: options.seed,
    facing: options.facing,
  });
  player.render(0.25);
  player.render(2.35);
  const jumped = lastFrameOps(ctx, () => player.render(1.05));
  assert.equal(hashOps(jumped.ops), hashOps(a.ctx.ops), "跳帧后回到同一时刻应得到同一帧");

  // 同 t 的绘制项元数据也必须一致
  const context = {
    seed: options.seed,
    facing: normalizeFacing(options.facing),
    resolveAnchor: (actor, hook, time) => resolveAnchor(actor, hook, time, { facing: options.facing }),
  };
  const meta = (items) =>
    items.map((item) => ({
      layer: item.layer,
      groundPoint: item.groundPoint ?? null,
      actor: item.actor ?? null,
      relativeOrder: item.relativeOrder ?? null,
    }));
  assert.deepEqual(meta(FIREBALL_SAMPLE.frameAt(1.05, context)), meta(FIREBALL_SAMPLE.frameAt(1.05, context)));
});

test("seed 只影响随机细节：同 seed 一致、换 seed 改变画面", () => {
  const sameA = play(FIREBALL_SAMPLE, 2.1, { seed: 3 });
  const sameB = play(FIREBALL_SAMPLE, 2.1, { seed: 3 });
  const other = play(FIREBALL_SAMPLE, 2.1, { seed: 9 });
  assert.equal(hashOps(sameA.ctx.ops), hashOps(sameB.ctx.ops));
  assert.notEqual(hashOps(sameA.ctx.ops), hashOps(other.ctx.ops));
});

// ---------------------------------------------------------------------------
// 6. 宿主职责：分层 / 状态隔离 / 调试
// ---------------------------------------------------------------------------

test("ground 层先于 world 层绘制，world 层按 plan.order 顺序", () => {
  const sample = syntheticSample([
    groundMarker("#0a0a0a"),
    worldMarker({ color: "#0b0b0b", groundPoint: { x: 0, y: -100 } }),
    worldMarker({ color: "#0c0c0c", groundPoint: { x: 0, y: 100 } }),
  ]);
  const { ctx } = play(sample, 1);
  const order = ctx.ops
    .filter((op) => op.op === "fillRect" && ["#0a0a0a", "#0b0b0b", "#0c0c0c"].includes(op.style))
    .map((op) => op.style);
  assert.deepEqual(order, ["#0a0a0a", "#0b0b0b", "#0c0c0c"]);
});

test("ground 层带 groundPoint 时也按投影 Y 从远到近排序（兼容 23 的扩展约定）", () => {
  const sample = syntheticSample([
    groundMarker("#0d0d0d", { x: 0, y: 100 }),
    groundMarker("#0e0e0e", { x: 0, y: -100 }),
    groundMarker("#0f0f0f"),
  ]);
  const { ctx, plan } = play(sample, 1);
  const order = ctx.ops
    .filter((op) => op.op === "fillRect" && ["#0d0d0d", "#0e0e0e", "#0f0f0f"].includes(op.style))
    .map((op) => op.style);
  assert.deepEqual(order, ["#0e0e0e", "#0d0d0d", "#0f0f0f"], "远 -> 近；无锚点项保持数组顺序排在后面");
  assert.equal(plan.ground.find((entry) => entry.label === "ground#0").sortY > 0, true);
});

test("绘制项带 id 时，排序标签使用 id（方便调试/集成对照）", () => {
  const sample = syntheticSample([
    { ...worldMarker({ color: "#010101", groundPoint: { x: 0, y: -100 } }), id: "heal-ring" },
    { ...worldMarker({ color: "#020202", groundPoint: { x: 0, y: 100 } }), id: "impact", actor: "target", relativeOrder: 1 },
  ]);
  const { plan } = play(sample, 1);
  assert.ok(plan.order.includes("heal-ring"));
  assert.ok(plan.order.some((label) => label.startsWith("impact(target+1)")));
});

test("Canvas 状态隔离：样板脏状态不会泄漏给后续绘制项", () => {
  const sample = syntheticSample([
    worldMarker({ color: "#333333", groundPoint: { x: 0, y: -110 }, leak: true }),
    worldMarker({ color: "#444444", groundPoint: { x: 0, y: 100 } }),
  ]);
  const { ctx } = play(sample, 0.5);
  assert.equal(ctx.depth, 0, "save/restore 必须配平");
  assert.ok(ctx.maxDepth >= 2, "宿主应对每个绘制项做隔离");
  const leaked = ctx.ops.find((op) => op.op === "fillRect" && op.style === "#444444");
  assert.ok(leaked, "后续绘制项应被绘制");
  assert.equal(leaked.alpha, 1, "alpha 不应泄漏");
  assert.equal(leaked.lineWidth, 1, "lineWidth 不应泄漏");
  assert.equal(leaked.smoothing, false, "最近邻采样设置不应被样板污染");
});

test("调试开关只加调试叠层，不改变排序", () => {
  const plain = play(FIREBALL_SAMPLE, 1.2, { debug: false });
  const debug = play(FIREBALL_SAMPLE, 1.2, { debug: true });
  assert.deepEqual(debug.plan.order, plain.plan.order);
  assert.ok(debug.ctx.ops.length > plain.ctx.ops.length, "调试层应增加绘制");
  assert.ok(debug.plan.debugMarkers.worldProjections > 0);
  assert.ok(debug.plan.debugMarkers.sortAnchors >= 3);
  const styles = new Set(debug.ctx.ops.filter((op) => op.op === "fillRect").map((op) => op.style));
  const debugColors = [
    SCENE_COLORS.debugFoot,
    SCENE_COLORS.debugHand,
    SCENE_COLORS.debugHit,
    SCENE_COLORS.debugProjection,
    SCENE_COLORS.debugSortWorld,
  ];
  assert.ok(debugColors.filter((color) => styles.has(color)).length >= 4, "脚点/挂点/地面投影/排序锚点都应可见");
  assert.ok(DEBUG_LEGEND.length >= 6);
});

// ---------------------------------------------------------------------------
// 7. 入口 / 播放器 / 契约 / 横版原版
// ---------------------------------------------------------------------------

test("createObliqueScene 接收 samples 数组；播放器 API 正常", () => {
  const app = createObliqueScene({ samples: fixtureSamples });
  assert.deepEqual(app.sampleIds, fixtureSamples.map((sample) => sample.id));
  assert.equal(app.getSample("fixture-fireball"), FIREBALL_SAMPLE);
  assert.throws(() => app.getSample("missing"), /找不到/);
  assert.throws(() => createObliqueScene({ samples: [{ ...FIREBALL_SAMPLE, duration: -1 }] }), /duration/);
  assert.throws(() => createObliqueScene({ samples: [FIREBALL_SAMPLE, FIREBALL_SAMPLE] }), /重复/);

  const { canvas, ctx } = makeCanvas();
  const player = app.createPlayer({ canvas, sampleId: "fixture-direction" });
  assert.equal(canvas.width, DESIGN.width);
  assert.equal(canvas.height, DESIGN.height);
  const plan = player.render(0.6);
  assert.equal(plan.sampleId, "fixture-direction");
  player.setFacing(DIRECTIONS[5].facing).setDebug(true).setSeed(3).setScale(2);
  const before = ctx.ops.length;
  const plan2 = player.render(0.8);
  assert.ok(ctx.ops.length > before);
  assert.equal(plan2.seed, 3);
  assert.equal(plan2.debug, true);
  assert.equal(player.scale, 2);
  assert.equal(canvas.style.width, `${DESIGN.width * 2}px`);
  assert.deepEqual(player.sampleIds, app.sampleIds);
});

test("assertSampleContract 校验共同接口必填字段", () => {
  assert.equal(assertSampleContract(FIREBALL_SAMPLE), FIREBALL_SAMPLE);
  assert.throws(() => assertSampleContract(null), /必须是对象/);
  assert.throws(() => assertSampleContract({ ...FIREBALL_SAMPLE, duration: 0 }), /duration/);
  assert.throws(() => assertSampleContract({ ...FIREBALL_SAMPLE, frameAt: 1 }), /frameAt/);
  assert.throws(() => assertSampleContract({ ...FIREBALL_SAMPLE, name: "" }), /name/);
  const scene = createScene();
  assert.throws(
    () => scene.buildPlan({ ...syntheticSample([]), frameAt: () => null }, 0.1),
    /必须返回数组/,
  );
  assert.throws(
    () =>
      scene.buildPlan(
        syntheticSample([{ layer: "sky", draw() {} }]),
        0.1,
      ),
    /layer/,
  );
  assert.throws(
    () =>
      scene.buildPlan(
        syntheticSample([{ layer: "world", draw() {} }]),
        0.1,
      ),
    /groundPoint/,
  );
});

test("横版原版播放器：render(t) 可重复、dispose 后为空操作", () => {
  const { canvas, ctx } = makeCanvas();
  const reference = createFixtureReferencePlayer({ canvas, seed: 3, kind: "fireball" });
  assert.equal(canvas.width, 320);
  assert.equal(canvas.height, 180);
  reference.render(0.9);
  const first = ctx.ops.slice();
  assert.ok(first.length > 20, "原版播放器应绘制内容");
  ctx.ops.length = 0;
  reference.render(0.2);
  ctx.ops.length = 0;
  reference.render(0.9);
  assert.equal(hashOps(ctx.ops), hashOps(first), "同一 t 的原版帧应可复现");
  reference.dispose();
  reference.dispose();
  const before = ctx.ops.length;
  reference.render(1.4);
  assert.equal(ctx.ops.length, before, "dispose 后 render 不应再绘制");
});

// ---------------------------------------------------------------------------
// 8. 像素边缘：所有绘制坐标必须是整数
// ---------------------------------------------------------------------------

test("夹具与调试图层只产生整数像素绘制（最近邻放大后边缘清晰）", () => {
  for (const sample of fixtureSamples) {
    const times = [0.15, Math.min(0.9, sample.duration - 0.05), Math.max(0.2, sample.duration - 0.15)];
    for (const time of times) {
      const { ctx } = play(sample, time, { debug: true });
      for (const op of ctx.ops) {
        if (op.op !== "fillRect") continue;
        assert.ok(
          Number.isInteger(op.x) && Number.isInteger(op.y) && Number.isInteger(op.w) && Number.isInteger(op.h),
          `${sample.id} t=${time}: fillRect 坐标必须为整数（${op.x},${op.y},${op.w},${op.h}）`,
        );
      }
    }
  }
});

// ---------------------------------------------------------------------------
// 汇总
// ---------------------------------------------------------------------------

console.log("");
if (results.failed > 0) {
  console.error(`✗ ${results.failed} failed, ${results.passed} passed`);
  for (const failure of results.failures) console.error(`  - ${failure.name}`);
  process.exitCode = 1;
} else {
  console.log(`ok ${results.passed} checks, 0 failures`);
}