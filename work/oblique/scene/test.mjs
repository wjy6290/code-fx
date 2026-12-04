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
  CHARACTER_PALETTES,
  DEBUG_LEGEND,
  DESIGN,
  DIRECTIONS,
  PILLAR,
  PROJECTION,
  SCENE_COLORS,
  WATER_DEFAULTS,
  actorFacing,
  assertSampleContract,
  bootBottomY,
  clampToWater,
  normalizeWater,
  waterAt,
  characterPose,
  createFixtureReferencePlayer,
  createObliqueScene,
  createReferenceView,
  createScene,
  createScenePlayer,
  createActorRegistry,
  actorFacingAt,
  recordCharacterPixels,
  drawCharacter,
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
    this.path = [];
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

  beginPath() {
    this.path = [];
    this.ops.push({ op: "beginPath" });
  }

  rect(x, y, w, h) {
    this.path.push({ x, y, w, h });
    this.ops.push({ op: "rect", x, y, w, h });
  }

  isPointInPath(x, y) {
    return this.path.some((item) => x >= item.x && x <= item.x + item.w && y >= item.y && y <= item.y + item.h);
  }

  fill() {
    this.ops.push({ op: "fill", path: this.path.map((item) => ({ ...item })), style: this.fillStyle });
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

function fillOpsOfStyle(ops, style) {
  return ops.filter((op) => op.op === "fillRect" && op.style === style);
}

function hasFillAt(ops, style, x, y, slack = 0) {
  return fillOpsOfStyle(ops, style).some(
    (op) => x >= op.x - slack && x <= op.x + op.w - 1 + slack && y >= op.y - slack && y <= op.y + op.h - 1 + slack,
  );
}

function bottomOfStyle(ops, style) {
  const rects = fillOpsOfStyle(ops, style);
  if (rects.length === 0) return -1;
  return Math.max(...rects.map((op) => op.y + op.h - 1));
}

function deferred() {
  let resolve;
  let reject;
  const promise = new Promise((resolvePromise, rejectPromise) => {
    resolve = resolvePromise;
    reject = rejectPromise;
  });
  return { promise, resolve, reject };
}

function makeAsyncReferenceSample(id, color, options = {}) {
  const state = { created: 0, players: [] };
  const gates = [];
  const sample = {
    id,
    name: id,
    referenceEffectId: "pixelfx:test",
    duration: 2,
    frameAt() {
      return [];
    },
    createReferencePlayer({ canvas: targetCanvas }) {
      const gate = deferred();
      gates.push(gate);
      state.created += 1;
      let playerDisposed = false;
      let disposeCalls = 0;
      let lastT = -1;
      const targetCtx = targetCanvas.getContext("2d");
      const player = {
        ready: options.rejectImmediately ? Promise.reject(new Error(options.rejectMessage ?? "ready-boom")) : gate.promise,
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
  return {
    sample,
    state,
    gates,
    get gate() {
      return gates[gates.length - 1];
    },
  };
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
const tests = [];

function test(name, fn) {
  tests.push({ name, fn });
}

async function runAllTests() {
  for (const { name, fn } of tests) {
    try {
      await fn();
      results.passed += 1;
      console.log(`ok ${results.passed} - ${name}`);
    } catch (error) {
      results.failed += 1;
      results.failures.push({ name, error });
      console.error(`FAIL - ${name}\n${error?.stack ?? error}`);
    }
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
// 9. 姿态共享 / 历史帧 / 路径隔离 / 原版播放器生命周期（任务 22 返修）
// ---------------------------------------------------------------------------

test("八方向 × 多时刻：绘制的手部/胸口像素与挂点投影对齐（≤1px）", () => {
  const times = [0, 0.38, 0.9, 1.6, 2.3];
  for (const actorId of ["caster", "target"]) {
    const palette = CHARACTER_PALETTES[actorId];
    for (const direction of DIRECTIONS) {
      const facing = actorId === "caster" ? direction.facing : actorFacing("target", direction.facing);
      for (const time of times) {
        const ctx = new MockCtx();
        drawCharacter(ctx, { actorId, facing, time });
        const pose = characterPose(actorId, facing, time);
        assert.ok(
          hasFillAt(ctx.ops, palette.hand, pose.handPx.x, pose.handPx.y, 1) ||
            hasFillAt(ctx.ops, palette.handLight, pose.handPx.x, pose.handPx.y, 1),
          `${actorId}/${direction.id}/t=${time}: 手部像素应落在挂点投影 (${pose.handPx.x},${pose.handPx.y}) ±1px`,
        );
        assert.ok(
          hasFillAt(ctx.ops, palette.chest, pose.hitPx.x, pose.hitPx.y, 1),
          `${actorId}/${direction.id}/t=${time}: 胸口像素应落在受击挂点投影 (${pose.hitPx.x},${pose.hitPx.y}) ±1px`,
        );
        // 手部挂点投影 == 武器握点（同一份 pose 数据）
        assert.deepEqual(pose.weaponGripPx, pose.handPx);
        const projectedAnchor = project(pose.anchors.hand);
        assert.ok(
          Math.abs(pose.hand.x - projectedAnchor.x) < 1e-9 && Math.abs(pose.hand.y - projectedAnchor.y) < 1e-9,
          "characterPose.hand 应由 resolveAnchor 的世界挂点投影得到",
        );
      }
    }
  }
});

test("呼吸只动上身：任意时刻靴底与脚点投影对齐", () => {
  const times = [0, 0.05, 0.15, 0.3, 0.45, 0.9, 1.6, 2.3];
  for (const actorId of ["caster", "target"]) {
    const palette = CHARACTER_PALETTES[actorId];
    for (const direction of DIRECTIONS) {
      const facing = actorId === "caster" ? direction.facing : actorFacing("target", direction.facing);
      let expectedBottom = null;
      for (const time of times) {
        const ctx = new MockCtx();
        drawCharacter(ctx, { actorId, facing, time });
        const pose = characterPose(actorId, facing, time);
        const expected = pose.feetPx.y - 1;
        if (expectedBottom === null) expectedBottom = expected;
        assert.equal(expected, expectedBottom, `${actorId}/${direction.id}: 脚点投影不应随时间/呼吸移动`);
        assert.equal(bottomOfStyle(ctx.ops, palette.boot), expected, `${actorId}/${direction.id}/t=${time}: 靴底应与脚点对齐`);
        assert.equal(bootBottomY(actorId, facing, time), expected);
      }
    }
  }
});

test("历史帧重绘：切换场景现行朝向前后同一 plan 像素一致，调试用帧内挂点", () => {
  const scene = createScene({ facing: EAST });
  const plan = scene.buildPlan(FIREBALL_SAMPLE, 0.9, { seed: 5, debug: true });
  const anchorsBefore = JSON.stringify(plan.anchors);
  const first = makeCanvas();
  scene.renderPlan(first.ctx, plan);
  const hashEast = hashOps(first.ctx.ops);
  const west = DIRECTIONS.find((direction) => direction.id === "w").facing;
  scene.setFacing(west);
  const second = makeCanvas();
  scene.renderPlan(second.ctx, plan);
  const hashWest = hashOps(second.ctx.ops);
  assert.equal(hashWest, hashEast, "旧 plan 在场景切朝向后重绘应逐像素一致");
  assert.equal(JSON.stringify(plan.anchors), anchorsBefore, "plan 内挂点快照不应被当前朝向改写");
  const handAnchor = plan.anchors.find((entry) => entry.actor === "caster" && entry.hook === "hand");
  const handScreen = project(handAnchor.world);
  assert.ok(
    hasFillAt(second.ctx.ops, SCENE_COLORS.debugHand, Math.round(handScreen.x), Math.round(handScreen.y), 1),
    "调试手部标记应使用帧内保存的挂点",
  );
});

test("Canvas 路径隔离：后续 fill() 不重复填充上一项路径（Node mock）", () => {
  let secondSawPreviousPath = false;
  const pathSample = {
    id: "path-isolation",
    name: "path-isolation",
    referenceEffectId: "pixelfx:test",
    duration: 10,
    frameAt() {
      return [
        {
          layer: "ground",
          draw(ctx) {
            ctx.beginPath();
            ctx.rect(8, 8, 24, 24);
          },
        },
        {
          layer: "ground",
          draw(ctx) {
            if (ctx.isPointInPath(20, 20)) secondSawPreviousPath = true;
            ctx.beginPath();
            ctx.rect(80, 8, 24, 24);
            ctx.fillStyle = "#123456";
            ctx.fill();
          },
        },
      ];
    },
    createReferencePlayer() {
      return { render() {}, dispose() {} };
    },
  };
  const { ctx } = play(pathSample, 0.5);
  assert.equal(secondSawPreviousPath, false, "第二项不应读到上一项留下的路径");
  const fills = ctx.ops.filter((op) => op.op === "fill");
  assert.equal(fills.length, 1);
  assert.equal(fills[0].path.length, 1);
  assert.equal(fills[0].path[0].x, 80, "fill() 只应填充第二项自己的矩形");
  assert.ok(ctx.ops.filter((op) => op.op === "beginPath").length >= 5, "宿主应在每项前后清理路径");
  assert.equal(ctx.path.length, 0, "渲染结束后不应留下路径");
});

test("plan.ground 公开 groundPoint 字段，同时保留 item.groundPoint 访问方式", () => {
  const { plan } = play(FIREBALL_SAMPLE, 0.3, { facing: EAST });
  const withGroundPoint = plan.ground.find((entry) => entry.groundPoint);
  assert.ok(withGroundPoint, "plan.ground 应公开 groundPoint");
  assert.deepEqual(withGroundPoint.groundPoint, withGroundPoint.item.groundPoint);
  assert.equal(plan.ground.every((entry) => entry.item && typeof entry.item.draw === "function"), true);
});

test("夹具地面椭圆经宿主 project 投影：不同纵深压缩得到不同屏幕高度", () => {
  const args = {
    seed: 1,
    facing: EAST,
    resolveAnchor: (actor, hook, time) => resolveAnchor(actor, hook, time, { facing: EAST }),
  };
  const items = FIREBALL_SAMPLE.frameAt(0.3, args);
  const groundItem = items.find((item) => item.layer === "ground");
  assert.ok(groundItem, "蓄力阶段应有贴地椭圆");
  const ellipseColor = "rgba(255,190,90,0.10)";
  function renderWith(projectFn) {
    const ctx = new MockCtx();
    groundItem.draw(ctx, projectFn);
    return ctx.ops;
  }
  const bounds = (ops) => {
    const rects = fillOpsOfStyle(ops, ellipseColor);
    assert.ok(rects.length > 0, "应绘制地面椭圆填充");
    return {
      minX: Math.min(...rects.map((op) => op.x)),
      maxX: Math.max(...rects.map((op) => op.x + op.w - 1)),
      minY: Math.min(...rects.map((op) => op.y)),
      maxY: Math.max(...rects.map((op) => op.y + op.h - 1)),
    };
  };
  const shallow = bounds(renderWith((point) => ({ x: PROJECTION.originX + point.x, y: PROJECTION.originY + point.y * 0.3 - (point.z ?? 0) * PROJECTION.heightZ })));
  const normal = bounds(renderWith((point) => project(point)));
  const heightRatio = (shallow.maxY - shallow.minY + 1) / (normal.maxY - normal.minY + 1);
  const widthRatio = (shallow.maxX - shallow.minX + 1) / (normal.maxX - normal.minX + 1);
  assert.ok(Math.abs(heightRatio - 0.3 / PROJECTION.depthY) < 0.12, `屏幕高度比例应随纵深压缩变化，实际 ${heightRatio}`);
  assert.ok(Math.abs(widthRatio - 1) < 0.1, `x 方向宽度不随纵深压缩改变，实际 ${widthRatio}`);
});

test("倒序/乱序拖时间轴：同一时间、朝向、角色的挂点结果可复现", () => {
  const scene = createScene({ facing: DIRECTIONS.find((direction) => direction.id === "nw").facing });
  const times = [2.1, 0.38, 1.7, 0, 0.38, 2.1];
  const seen = new Map();
  for (const time of times) {
    const key = String(time);
    const value = JSON.stringify({
      hand: scene.resolveAnchor("caster", "hand", time),
      hit: scene.resolveAnchor("target", "hit", time),
    });
    if (seen.has(key)) assert.equal(value, seen.get(key), `t=${time} 重复查询应一致`);
    else seen.set(key, value);
  }
});

test("异步原版播放器生命周期：单次创建 / 快速切换 / 过期 ready / 加载期间无旧帧 / 共享时间轴", async () => {
  const { canvas, ctx } = makeCanvas();
  canvas.width = 64;
  canvas.height = 36;
  const statuses = [];
  const view = createReferenceView({ canvas, onStatus: (status) => statuses.push(status) });
  const fillCount = () => ctx.ops.filter((op) => op.op === "fillRect").length;

  const sampleA = makeAsyncReferenceSample("mock-a", "#ff0000");
  const loadA = view.load(sampleA.sample, { seed: 1, time: 0.4 });
  assert.equal(view.status, "loading");
  assert.equal(view.ready, false);
  const fillsBeforeReady = fillCount();
  view.render(0.7); // 加载中拖时间轴：只记录共享时间，不画旧帧
  assert.equal(fillCount(), fillsBeforeReady, "加载期间不应绘制原版帧");
  assert.equal(ctx.ops.at(-1)?.op, "clearRect", "进入 loading 时应先清空旧帧");
  sampleA.gate.resolve();
  await loadA;
  assert.equal(view.ready, true);
  assert.equal(view.status, "ready");
  assert.equal(sampleA.state.created, 1, "首次加载应只创建一次播放器");
  assert.equal(sampleA.state.players[0].lastT, 0.7, "就绪后应使用加载期间最终共享时间补渲染");
  assert.equal(view.lastTime, 0.7);

  const sampleB = makeAsyncReferenceSample("mock-b", "#00ff00");
  const loadB = view.load(sampleB.sample, { seed: 1, time: 0.2 });
  const playerB = sampleB.state.players[0];
  assert.equal(playerB.disposed, false);
  assert.equal(view.status, "loading");
  const fillsAfterSwitch = fillCount();
  assert.equal(ctx.ops.at(-1)?.op, "clearRect", "切换样板时应立即清空旧帧");
  const sampleC = makeAsyncReferenceSample("mock-c", "#0000ff");
  const loadC = view.load(sampleC.sample, { seed: 1, time: 0.2 });
  const playerC = sampleC.state.players[0];
  assert.equal(playerB.disposed, true, "快速切换后旧播放器应立即释放");
  assert.equal(playerB.disposeCalls, 1, "旧播放器只应释放一次");
  assert.equal(fillCount(), fillsAfterSwitch, "旧 ready 之前不应绘制任何一帧");
  view.render(1.05);
  sampleC.gate.resolve();
  await loadC;
  assert.equal(view.ready, true);
  assert.equal(playerC.lastT, 1.05, "就绪后应补渲染共享时间 1.05");
  const statusCountBeforeStale = statuses.length;
  const fillsBeforeStale = fillCount();
  const opsLengthBeforeStale = ctx.ops.length;
  sampleB.gate.resolve();
  await loadB; // 过期 ready
  assert.equal(view.ready, true, "过期 ready 不应改变当前播放器状态");
  assert.equal(view.status, "ready");
  assert.equal(view.error, null, "过期 ready 不应写当前错误");
  assert.equal(statuses.length, statusCountBeforeStale, "过期 ready 不应产生状态通知");
  assert.equal(fillCount(), fillsBeforeStale, "过期 ready 不应重绘");
  assert.equal(ctx.ops.length, opsLengthBeforeStale, "过期 ready 不应产生任何 Canvas 操作（含 clearRect）");
  assert.equal(view.player, playerC, "当前播放器仍应是最新样板");
  assert.equal(playerB.disposed, true, "过期播放器应被释放");
  assert.equal(playerB.disposeCalls, 1, "迟到 ready 不应重复释放旧播放器");
  assert.equal(playerC.lastT, 1.05, "过期 ready 不应覆盖最新样板帧");
  view.render(0.6);
  assert.equal(playerC.lastT, 0.6, "两栏共享时间轴应恢复同步");
  assert.equal(view.creates, 3);
  view.dispose();
  assert.equal(view.status, "disposed");
  assert.equal(playerC.disposed, true, "dispose 应释放当前播放器");
  assert.equal(playerC.disposeCalls, 1);
  assert.equal(view.disposes, 3, "A/B/C 各释放一次（迟到 ready 不再重复释放）");
  assert.ok(statuses.includes("loading") && statuses.at(-1) === "disposed");
});

test("当前 ready 拒绝：状态/原因一致，切换可用样板后恢复", async () => {
  const { canvas, ctx } = makeCanvas();
  canvas.width = 64;
  canvas.height = 36;
  const statuses = [];
  const errors = [];
  const view = createReferenceView({
    canvas,
    onStatus: (status, detail) => {
      statuses.push(status);
      if (detail?.error) errors.push(detail.error.message);
    },
  });
  const bad = makeAsyncReferenceSample("bad-current", "#ff0000", { rejectImmediately: true, rejectMessage: "ready-current-boom" });
  const fillsBefore = ctx.ops.filter((op) => op.op === "fillRect").length;
  await view.load(bad.sample, { seed: 1, time: 0.3 });
  assert.equal(view.status, "error");
  assert.equal(view.ready, false);
  assert.equal(view.player, null);
  assert.match(view.errorMessage, /ready-current-boom/);
  assert.equal(errors.at(-1), "ready-current-boom", "onStatus 应携带失败原因");
  assert.equal(bad.state.players[0].disposeCalls, 1, "失败实例应释放一次");
  assert.equal(ctx.ops.filter((op) => op.op === "fillRect").length, fillsBefore, "失败时不应绘制原版帧");
  assert.equal(ctx.ops.at(-1)?.op, "clearRect", "失败时应保持已清空的画布");

  const good = makeAsyncReferenceSample("good-after-fail", "#0000ff");
  const loadGood = view.load(good.sample, { seed: 1, time: 0.3 });
  good.gate.resolve();
  await loadGood;
  assert.equal(view.status, "ready");
  assert.equal(view.ready, true);
  assert.equal(view.error, null);
  assert.ok(ctx.ops.filter((op) => op.op === "fillRect").length > fillsBefore, "恢复后应绘制新样板");
  view.dispose();
});

test("过期 ready 拒绝：不改变当前画布/状态/错误，旧播放器只释放一次", async () => {
  const { canvas, ctx } = makeCanvas();
  canvas.width = 64;
  canvas.height = 36;
  const statuses = [];
  const view = createReferenceView({ canvas, onStatus: (status) => statuses.push(status) });
  const slowReject = makeAsyncReferenceSample("slow-reject", "#ff0000");
  const good = makeAsyncReferenceSample("good-b", "#00ff00");
  const loadSlow = view.load(slowReject.sample, { seed: 1, time: 0.1 });
  const loadGood = view.load(good.sample, { seed: 1, time: 0.2 });
  good.gate.resolve();
  await loadGood;
  view.render(0.71);
  const statusCountBefore = statuses.length;
  const fillsBefore = ctx.ops.filter((op) => op.op === "fillRect").length;
  const opsLengthBefore = ctx.ops.length;
  slowReject.gate.reject(new Error("stale-ready-boom"));
  await loadSlow;
  assert.equal(view.status, "ready", "过期 ready 拒绝不应改变当前状态");
  assert.equal(view.error, null, "过期 ready 拒绝不应写当前错误");
  assert.equal(statuses.length, statusCountBefore, "过期 ready 拒绝不应产生状态通知");
  assert.equal(ctx.ops.filter((op) => op.op === "fillRect").length, fillsBefore, "过期 ready 拒绝不应重绘/清屏");
  assert.equal(ctx.ops.length, opsLengthBefore, "过期 ready 拒绝不应产生任何 Canvas 操作（含 clearRect）");
  assert.equal(slowReject.state.players[0].disposeCalls, 1, "过期播放器只应释放一次");
  assert.equal(view.disposes, 1, "只应释放被切走的 slow 样板一次");
  view.dispose();
});

// ---------------------------------------------------------------------------
// 首批共用能力：多目标 / 角色位移 / 道具锚点 / screen 层 / replaceActor / characterPixels
// ---------------------------------------------------------------------------

test("场景注册表：样板声明的额外目标与道具锚点都能 resolveAnchor 查询", () => {
  const registry = createActorRegistry({
    actors: [
      { id: "target2", name: "二号", world: { x: 20, y: -70 }, palette: "target2" },
      { id: "target3", name: "三号", world: { x: 60, y: 50 }, palette: "target3", facing: { x: -1, y: 0 } },
    ],
    props: [{ id: "post", name: "光柱", world: { x: -40, y: -50 }, halfWidth: 5, height: 40 }],
  });
  assert.deepEqual(registry.actorIds, ["caster", "target", "target2", "target3"]);
  assert.deepEqual(registry.propIds, ["pillar", "post"]);
  const t2 = resolveAnchor("target2", "hit", 1.2, { registry });
  assert.ok(t2.z > 12 && t2.z < 15, "target2 hit 在胸口高度");
  const t3a = resolveAnchor("target3", "hit", 0.2, { registry });
  const t3b = resolveAnchor("target3", "hit", 0.2, { registry });
  assert.deepEqual(t3a, t3b, "同一时刻挂点可复现");
  assert.ok(t3a.x < 60, "固定朝向的角色 hit 朝其 facing 方向偏移");
  assert.deepEqual(resolveAnchor("post", "base", 0, { registry }), { x: -40, y: -50, z: 0 });
  assert.equal(resolveAnchor("post", "top", 0, { registry }).z, 40);
  assert.equal(resolveAnchor("pillar", "top", 0, { registry }).z, PILLAR.height);
  assert.throws(() => resolveAnchor("post", "hit", 0, { registry }), /hook/);
  assert.throws(() => resolveAnchor("nope", "feet", 0, { registry }), /actor\/prop/);
  assert.throws(() => createActorRegistry({ actors: [{ id: "caster", world: { x: 0, y: 0 } }] }), /内置角色/);
  assert.throws(() => createActorRegistry({ props: [{ id: "pillar", world: { x: 0, y: 0 } }] }), /重复/);
  assert.equal(CHARACTER_PALETTES.target2.cloth === CHARACTER_PALETTES.target3.cloth, false, "额外目标色板可区分");
});

test("样板声明角色位移/跳跃：脚点与排序锚点随 moveAt 变化、影子留在地面", () => {
  const sample = syntheticSample([], 10);
  sample.scene = {
    caster: {
      moveAt: (t) => ({ x: -70 + 40 * Math.min(1, t), y: 34, z: t > 0.6 && t < 1.4 ? 20 : 0 }),
    },
  };
  const registry = createActorRegistry(sample.scene);
  const start = resolveAnchor("caster", "feet", 0, { registry });
  const end = resolveAnchor("caster", "feet", 1, { registry });
  assert.equal(end.x - start.x, 40, "脚点随 moveAt 前移 40 世界单位");
  assert.equal(resolveAnchor("caster", "hand", 1, { registry }).x > resolveAnchor("caster", "hand", 0, { registry }).x, true);
  const poseJump = characterPose("caster", EAST, 1, project, registry);
  assert.ok(poseJump.feetPx.y < poseJump.groundPx.y - 10, "跳跃时角色本体高于地面投影（z 抬升）");
  assert.equal(poseJump.groundPx.y, Math.round(project({ x: start.x + 40, y: 34, z: 0 }).y), "影子仍在地面脚点投影");
  const { plan } = play(sample, 0.5);
  const entry = plan.entries.find((item) => item.actorId === "caster");
  const expected = projectGround({ x: -70 + 40 * 0.5, y: 34 });
  assert.equal(entry.sortY, expected.y, "角色排序锚点用当前地面脚点投影");
  assert.equal(plan.counts.scene, 3, "默认场景仍为 2 角色 + 石柱");
});

test("场景道具：宿主按同一投影绘制并参与深度排序", () => {
  const sample = syntheticSample([], 10);
  sample.scene = { props: [{ id: "post", name: "光柱", world: { x: -60, y: -60 }, halfWidth: 5, height: 44 }] };
  const { ctx, plan } = play(sample, 0.5);
  const entry = plan.entries.find((item) => item.propId === "post");
  assert.ok(entry, "道具进入 world 层排序");
  assert.equal(entry.kind, "prop");
  assert.equal(entry.sortY, projectGround({ x: -60, y: -60 }).y);
  assert.equal(plan.counts.scene, 4, "2 角色 + 默认石柱 + 声明道具");
  const top = project({ x: -60, y: -60, z: 44 });
  assert.ok(hasFillAt(ctx.ops, SCENE_COLORS.stoneLight, Math.round(top.x) - 6, Math.round(top.y) + 1, 1), "柱头画在投影顶端");
  const ordered = plan.entries.filter((item) => item.propId);
  assert.equal(ordered[0].propId, "post", "世界远端的 post 先于默认石柱绘制");
});

test("screen 层：在 world 层之后按数组顺序绘制，且不参与地面排序校验", () => {
  const items = [
    groundMarker("#010203", { x: 0, y: 0 }),
    worldMarker({ color: "#111111", groundPoint: { x: 0, y: 0 } }),
    { id: "ui", layer: "screen", draw(ctx) { ctx.fillStyle = "#abcdef"; ctx.fillRect(10, 20, 3, 3); } },
  ];
  const { ctx, plan } = play(syntheticSample(items), 0.5);
  assert.deepEqual(plan.screenOrder, ["ui"]);
  assert.equal(plan.counts.effectScreen, 1);
  const worldIndex = ctx.ops.findIndex((op) => op.op === "fillRect" && op.style === "#111111");
  const screenIndex = ctx.ops.findIndex((op) => op.op === "fillRect" && op.style === "#abcdef");
  assert.ok(worldIndex >= 0 && screenIndex > worldIndex, "screen 项在 world 项之后绘制");
  assert.ok(hasFillAt(ctx.ops, "#abcdef", 10, 20, 0));
  assert.throws(() => play(syntheticSample([{ layer: "screen", groundPoint: { x: 0, y: 0 }, draw() {} }]), 0.5), /groundPoint/);
  assert.throws(() => play(syntheticSample([{ layer: "screen", actor: "caster", relativeOrder: 1, draw() {} }]), 0.5), /actor/);
});

test("replaceActor：宿主不再画角色精灵，改由样板项在世界层该角色深度槽绘制", () => {
  const normal = syntheticSample([], 10);
  const normalFrame = play(normal, 0.5);
  const replacedItems = [
    {
      id: "dissolve",
      layer: "world",
      replaceActor: "caster",
      draw(ctx) {
        ctx.fillStyle = "#ff00ff";
        ctx.fillRect(100, 100, 2, 2);
      },
    },
  ];
  const replaced = syntheticSample(replacedItems, 10);
  const replacedFrame = play(replaced, 0.5);
  const casterEntry = replacedFrame.plan.entries.find((item) => item.actorId === "caster");
  assert.equal(casterEntry.replaced, true);
  assert.ok(
    hasFillAt(normalFrame.ctx.ops, CHARACTER_PALETTES.caster.cloth, Math.round(ACTORS.caster.world.x) + PROJECTION.originX, 0, 0) ||
      normalFrame.ctx.ops.some((op) => op.op === "fillRect" && op.style === CHARACTER_PALETTES.caster.cloth),
    "普通帧会画施法者布料像素",
  );
  assert.equal(replacedFrame.ctx.ops.some((op) => op.op === "fillRect" && op.style === CHARACTER_PALETTES.caster.cloth), false, "替换帧不再画施法者本体");
  assert.ok(hasFillAt(replacedFrame.ctx.ops, "#ff00ff", 100, 100, 0), "替换项自己的内容被绘制");
  assert.throws(
    () =>
      play(
        syntheticSample(
          [
            { id: "a", layer: "world", replaceActor: "caster", draw() {} },
            { id: "b", layer: "world", replaceActor: "caster", draw() {} },
          ],
          10,
        ),
        0.5,
      ),
    /多个 replaceActor/,
  );
});

test("characterPixels：与宿主实际绘制的角色像素逐像素一致（含朝向/位移）", () => {
  const sample = syntheticSample([], 10);
  sample.scene = { caster: { moveAt: (t) => ({ x: -70 + 18 * t, y: 34 }) } };
  const registry = createActorRegistry(sample.scene);
  for (const directionId of ["e", "n", "sw"]) {
    const facing = DIRECTIONS.find((direction) => direction.id === directionId).facing;
    const time = 0.9;
    const recorded = recordCharacterPixels({ actorId: "caster", facing, time, registry });
    assert.ok(recorded.pixels.length > 100, `caster 可见像素足够（${directionId}）`);
    assert.ok(recorded.bounds && recorded.bounds.height >= 20);
    const { ctx } = makeCanvas();
    drawCharacter(ctx, { actorId: "caster", facing, time, registry, shadow: false });
    const painted = new Map();
    for (const op of ctx.ops) {
      if (op.op !== "fillRect") continue;
      for (let dy = 0; dy < op.h; dy += 1) {
        for (let dx = 0; dx < op.w; dx += 1) painted.set(`${op.x + dx},${op.y + dy}`, op.style);
      }
    }
    assert.equal(recorded.pixels.length, painted.size, `记录像素数与实画一致（${directionId}）`);
    for (const point of recorded.pixels) assert.equal(painted.get(`${point.x},${point.y}`), point.color, "像素颜色与位置一致");
  }
  // 影子默认不记录：加 shadow 才多出像素
  const body = recordCharacterPixels({ actorId: "caster", facing: EAST, time: 0.4, registry });
  const withShadow = recordCharacterPixels({ actorId: "caster", facing: EAST, time: 0.4, registry, shadow: true });
  assert.ok(withShadow.pixels.length > body.pixels.length, "shadow:true 记录影子像素");
});

test("宿主动态上下文：frameAt 收到 characterPixels，任意时刻可查询且未知角色报错", () => {
  let seen = null;
  const sample = syntheticSample([], 10);
  sample.frameAt = (t, context) => {
    seen = context;
    return [];
  };
  play(sample, 0.5);
  assert.equal(typeof seen.characterPixels, "function");
  const snapshot = seen.characterPixels("caster", 1.25);
  assert.ok(Array.isArray(snapshot.pixels) && snapshot.pixels.length > 0);
  assert.equal(snapshot.time, 1.25);
  assert.throws(() => seen.characterPixels("target9", 0), /没有角色/);
  assert.equal(typeof seen.resolveAnchor("pillar", "top", 0).z, "number");
});

test("样板契约：loop 必须是布尔、scene 必须是对象", () => {
  const base = { id: "x", name: "x", referenceEffectId: "pixelfx:test/x", duration: 1, frameAt() { return []; }, createReferencePlayer() {} };
  assert.ok(assertSampleContract({ ...base, loop: true }));
  assert.ok(assertSampleContract({ ...base, loop: false, scene: {} }));
  assert.throws(() => assertSampleContract({ ...base, loop: "yes" }), /loop/);
  assert.throws(() => assertSampleContract({ ...base, scene: 3 }), /scene/);
});

test("样板 facing-relative moveAt：八方向位移/挂点随场景朝向旋转", () => {
  const sample = syntheticSample([], 10);
  sample.scene = {
    caster: {
      moveAt: (t, ctx) => {
        const f = ctx.facing;
        const k = Math.min(1, Math.max(0, t));
        return { x: -70 + f.x * 30 * k, y: 34 + f.y * 30 * k, z: 0 };
      },
    },
    target: {
      moveAt: (t, ctx) => {
        const f = ctx.facing;
        const k = Math.min(1, Math.max(0, t));
        return { x: -70 + f.x * (20 + 12 * k), y: 34 + f.y * (20 + 12 * k), z: 0 };
      },
    },
  };
  const registry = createActorRegistry(sample.scene);
  const seen = new Set();
  for (const direction of DIRECTIONS) {
    const feet = resolveAnchor("caster", "feet", 1, { facing: direction.facing, registry });
    assert.ok(Math.abs(feet.x - (-70 + direction.facing.x * 30)) < 1e-9, `${direction.id}: caster x 随朝向`);
    assert.ok(Math.abs(feet.y - (34 + direction.facing.y * 30)) < 1e-9, `${direction.id}: caster y 随朝向`);
    const targetFeet = resolveAnchor("target", "feet", 1, { facing: direction.facing, registry });
    assert.ok(Math.abs(targetFeet.x - (-70 + direction.facing.x * 32)) < 1e-9, `${direction.id}: target x 随朝向击退`);
    assert.ok(Math.abs(targetFeet.y - (34 + direction.facing.y * 32)) < 1e-9, `${direction.id}: target y 随朝向击退`);
    const { plan } = play(sample, 1, { facing: direction.facing });
    const entry = plan.entries.find((item) => item.actorId === "caster");
    const expected = projectGround({ x: -70 + direction.facing.x * 30, y: 34 + direction.facing.y * 30 });
    assert.ok(Math.abs(entry.sortY - expected.y) < 1e-9, `${direction.id}: 排序锚点用当前朝向下的脚点`);
    seen.add(`${feet.x.toFixed(3)},${feet.y.toFixed(3)}`);
  }
  assert.equal(seen.size, 8, "八方向得到 8 个不同脚点");
});

test("真实目标像素与命中挂点对齐：场景施法朝向与精灵朝向分离（facing-relative moveAt）", () => {
  const sample = syntheticSample([], 10);
  // 受击者精灵面向施法者（≈ -facing），但它的 moveAt 使用场景施法朝向；两者必须分开，否则真实像素会镜像错位。
  sample.scene = {
    caster: { moveAt: (t, ctx) => ({ x: -70 + ctx.facing.x * 20 * t, y: 34 + ctx.facing.y * 20 * t, z: 0 }) },
    target: {
      moveAt: (t, ctx) => ({ x: -70 + ctx.facing.x * (32 + 6 * t), y: 34 + ctx.facing.y * (32 + 6 * t), z: 0 }),
    },
  };
  const registry = createActorRegistry(sample.scene);
  for (const direction of DIRECTIONS) {
    const t = 0.5;
    const { ctx, plan } = play(sample, t, { facing: direction.facing });
    const hit = resolveAnchor("target", "hit", t, { registry, facing: direction.facing });
    const hitPx = project(hit);
    // 胸口标记像素：palette.chest 的 2×2 方块，中心必须落在命中挂点投影上（≤1px）。
    const chestFills = ctx.ops.filter((op) => op.op === "fillRect" && op.style === CHARACTER_PALETTES.target.chest);
    assert.ok(chestFills.length > 0, `${direction.id}: 目标胸口像素缺失`);
    let best = Infinity;
    for (const fill of chestFills) {
      const d = Math.hypot(fill.x + fill.w / 2 - hitPx.x, fill.y + fill.h / 2 - hitPx.y);
      if (d < best) best = d;
    }
    assert.ok(best <= 1.5, `${direction.id}: 目标胸口像素与命中挂点距离 ${best.toFixed(2)}px > 1.5px`);
    // 目标排序锚点 = 当前场景朝向下的脚点投影（不是精灵朝向镜像的位置）。
    const feet = resolveAnchor("target", "feet", t, { registry, facing: direction.facing });
    const entry = plan.entries.find((item) => item.actorId === "target");
    assert.ok(Math.abs(entry.sortY - projectGround(feet).y) < 1e-9, `${direction.id}: 目标排序锚点用当前场景朝向脚点`);
    // 施法者手部像素同样必须落在手部挂点上（精灵朝向=场景朝向）。
    const hand = resolveAnchor("caster", "hand", t, { registry, facing: direction.facing });
    const handPx = project(hand);
    const handFills = ctx.ops.filter((op) => op.op === "fillRect" && op.style === CHARACTER_PALETTES.caster.hand);
    let handBest = Infinity;
    for (const fill of handFills) {
      const d = Math.hypot(fill.x + fill.w / 2 - handPx.x, fill.y + fill.h / 2 - handPx.y);
      if (d < handBest) handBest = d;
    }
    assert.ok(handBest <= 2.5, `${direction.id}: 施法者手部像素与 hand 挂点距离 ${Number.isFinite(handBest) ? handBest.toFixed(2) : "∞"}px > 2.5px`);
  }
});

// ---------------------------------------------------------------------------
// NEW-1 水下体积（water volume）：API 校验 / waterAt 边界 / ctx 注入 / 三层渲染 / 排序
// ---------------------------------------------------------------------------

const WATER_RAW = Object.freeze({
  volume: Object.freeze({ x0: -150, y0: -120, x1: 150, y1: 120, z0: 0, z1: 70 }),
  surfaceZ: 70,
  tint: "#2f7f9f",
});

function waterSample(items = [], water = WATER_RAW) {
  const sample = syntheticSample(items, 10);
  sample.id = "water-sample";
  sample.scene = water ? { water } : {};
  return sample;
}

test("NEW-1 水体：normalizeWater 校验体积字段并给 tint/caustics/bubbles 默认值", () => {
  const water = normalizeWater(WATER_RAW);
  assert.deepEqual({ ...water.volume }, { x0: -150, y0: -120, x1: 150, y1: 120, z0: 0, z1: 70 });
  assert.equal(water.surfaceZ, 70);
  assert.equal(water.tint, WATER_DEFAULTS.tint);
  assert.equal(water.caustics, true);
  assert.equal(water.bubbles, true);
  assert.ok(Object.isFrozen(water) && Object.isFrozen(water.volume), "归一化结果应冻结，避免跨帧改写");
  assert.equal(normalizeWater({ ...WATER_RAW, tint: "#123456", caustics: false, bubbles: false }).tint, "#123456");
  assert.throws(() => normalizeWater(null), /水体描述必须是对象/);
  assert.throws(() => normalizeWater({}), /\.volume/);
  const base = { volume: { x0: 0, y0: 0, x1: 10, y1: 10, z0: 0, z1: 10 }, surfaceZ: 10 };
  assert.throws(() => normalizeWater({ ...base, volume: { x0: 0, y0: 0, x1: 10, y1: 10, z0: 0 } }), /volume\.z1.*缺失/);
  assert.throws(() => normalizeWater({ ...base, volume: { ...base.volume, z1: Number.POSITIVE_INFINITY } }), /volume\.z1.*有限数字/);
  assert.throws(() => normalizeWater({ ...base, volume: { ...base.volume, x0: 10, x1: 10 } }), /x0 < x1/);
  assert.throws(() => normalizeWater({ ...base, volume: { ...base.volume, y0: 10, y1: 10 } }), /y0 < y1/);
  assert.throws(() => normalizeWater({ ...base, volume: { ...base.volume, z0: 10, z1: 0 } }), /z0 < z1/);
  assert.throws(() => normalizeWater({ ...base, surfaceZ: 11 }), /surfaceZ.*\[z0/);
  assert.throws(() => normalizeWater({ ...base, tint: "" }), /tint/);
  assert.throws(() => normalizeWater({ ...base, caustics: "yes" }), /caustics/);
  assert.throws(() => normalizeWater({ ...base, bubbles: 1 }), /bubbles/);
  // 契约入口同样校验水体：注册样板时就能拿到带字段路径的错误
  assert.throws(() => assertSampleContract({ ...syntheticSample([]), scene: { water: { ...base, surfaceZ: 99 } } }), /scene\.water/);
});

test("NEW-1 水体：waterAt 边界包含、体积外仍有限、非法世界点报错", () => {
  const water = normalizeWater({ volume: { x0: -10, y0: -20, x1: 30, y1: 40, z0: 2, z1: 50 }, surfaceZ: 50 });
  assert.deepEqual(waterAt(water, { x: -10, y: -20, z: 2 }), { inside: true, depth: 48, surfaceDistance: 48 });
  assert.deepEqual(waterAt(water, { x: 30, y: 40, z: 50 }), { inside: true, depth: 0, surfaceDistance: 0 });
  assert.deepEqual(waterAt(water, { x: 30.001, y: 0, z: 20 }), { inside: false, depth: 30, surfaceDistance: 30 });
  assert.deepEqual(waterAt(water, { x: 0, y: 0, z: 50.5 }), { inside: false, depth: 0, surfaceDistance: 0.5 });
  assert.equal(waterAt(water, { x: 0, y: 0, z: 1 }).inside, false, "低于 z0 不在水里");
  assert.deepEqual(waterAt(water, { x: 0, y: 0 }), waterAt(water, { x: 0, y: 0, z: 0 }), "省略 z 按地平面处理");
  assert.equal(waterAt(water, { x: 0, y: 0 }).inside, false, "z=0 低于该水体的 z0=2");
  const outside = waterAt(water, { x: 999, y: -999, z: 0 });
  assert.equal(outside.inside, false);
  assert.ok(Number.isFinite(outside.depth) && Number.isFinite(outside.surfaceDistance));
  assert.throws(() => waterAt(water, { x: Number.NaN, y: 0, z: 0 }), /有限数字/);
  assert.throws(() => waterAt(water, null), /世界点/);
  assert.throws(() => waterAt({}, { x: 0, y: 0, z: 0 }), /normalizeWater/);
  const clamped = clampToWater(water, { x: 999, y: -999, z: 999 });
  assert.equal(waterAt(water, clamped).inside, true, "clampToWater 的降级结果必须在水体内");
});

test("NEW-1 水体：仅声明 scene.water 的样板会在 frameAt 上下文里拿到 ctx.waterAt", () => {
  const sample = waterSample();
  let captured = null;
  sample.frameAt = (t, context) => {
    captured = context;
    return [];
  };
  play(sample, 0.5);
  assert.ok(captured, "frameAt 应被调用");
  assert.equal(typeof captured.waterAt, "function", "声明水体时应注入 ctx.waterAt");
  assert.deepEqual(captured.waterAt({ x: 0, y: 0, z: 30 }), { inside: true, depth: 40, surfaceDistance: 40 });
  assert.equal(captured.waterAt({ x: 500, y: 0, z: 30 }).inside, false);
  // 未声明水体的样板上下文没有 waterAt（向后兼容）
  const dry = syntheticSample([]);
  let dryContext = null;
  dry.frameAt = (t, context) => {
    dryContext = context;
    return [];
  };
  play(dry, 0.5);
  assert.equal(dryContext.waterAt, undefined);
  // 注册期就拒绝非法水体
  assert.throws(() => createScene().buildPlan(waterSample([], { volume: { x0: 0, y0: 0, x1: 0, y1: 1, z0: 0, z1: 1 }, surfaceZ: 1 }), 0.1), /x0 < x1/);
});

test("NEW-1 水体：ground（水底/焦散）/ world（体块/水面）/ screen（近景水色/气泡）三层归属与渲染顺序", () => {
  const items = [
    { id: "marker-ground", layer: "ground", groundPoint: { x: 0, y: 20 }, draw(ctx) { ctx.fillStyle = "#00ff00"; ctx.fillRect(4, 4, 2, 2); } },
    { id: "marker-world", layer: "world", groundPoint: { x: 60, y: 60 }, draw(ctx) { ctx.fillStyle = "#0000ff"; ctx.fillRect(200, 20, 2, 2); } },
    { id: "marker-screen", layer: "screen", draw(ctx) { ctx.fillStyle = "#ff00ff"; ctx.fillRect(300, 170, 2, 2); } },
  ];
  const scene = createScene();
  const plan = scene.buildPlan(waterSample(items), 0.5, { seed: 2 });
  assert.deepEqual(plan.counts.water, { ground: 2, world: 2, screen: 2 });
  assert.deepEqual(plan.water.ground.map((entry) => entry.id), ["water-basin", "water-caustics"]);
  assert.deepEqual(plan.water.world.map((entry) => entry.id), ["water-volume", "water-surface"]);
  assert.deepEqual(plan.water.screen.map((entry) => entry.id), ["water-tint", "water-bubbles"]);
  assert.ok(plan.order.includes("water-volume") && plan.order.includes("water-surface"), "水体 world 项参与统一排序");
  const v = WATER_RAW.volume;
  for (const entry of plan.water.world) {
    assert.equal(entry.sortY, projectGround({ x: (v.x0 + v.x1) / 2, y: v.y0 }).y, "水按体积远边缘的地面投影 Y 排序");
  }
  const planDry = scene.buildPlan(syntheticSample(items), 0.5, { seed: 2 });
  assert.equal(planDry.water, null);
  assert.deepEqual(planDry.counts.water, { ground: 0, world: 0, screen: 0 });

  const fillIndex = (ops, style, x, y) => ops.filter((op) => op.op === "fillRect").findIndex((op) => op.style === style && op.x === x && op.y === y);
  const renderPlan = (target) => {
    const ctx = new MockCtx();
    scene.renderPlan(ctx, target);
    return ctx.ops;
  };
  const opsDry = renderPlan(planDry);
  const opsWet = renderPlan(plan);
  const waterGroundCtx = new MockCtx();
  for (const entry of plan.water.ground) entry.draw(waterGroundCtx, (point) => scene.project(point));
  const waterGroundFills = waterGroundCtx.ops.filter((op) => op.op === "fillRect").length;
  const waterWorldCtx = new MockCtx();
  for (const entry of plan.water.world) entry.draw(waterWorldCtx, (point) => scene.project(point));
  const waterWorldFills = waterWorldCtx.ops.filter((op) => op.op === "fillRect").length;
  assert.ok(waterGroundFills > 20 && waterWorldFills > 10, `水体三层应绘制真实内容（ground ${waterGroundFills} px / world ${waterWorldFills} px）`);
  const dryGround = fillIndex(opsDry, "#00ff00", 4, 4);
  const wetGround = fillIndex(opsWet, "#00ff00", 4, 4);
  assert.equal(wetGround - dryGround, waterGroundFills, "水底/焦散在背景之后、普通 ground 项之前绘制");
  const dryScreen = fillIndex(opsDry, "#ff00ff", 300, 170);
  const wetScreen = fillIndex(opsWet, "#ff00ff", 300, 170);
  assert.equal(wetScreen - dryScreen, waterGroundFills + waterWorldFills, "水体 world 项（远边缘）在特效 world 项之前绘制");
  const wetFills = opsWet.filter((op) => op.op === "fillRect");
  assert.ok(wetFills.length > wetScreen + 30, "近景水色/气泡在普通 screen 项之后绘制（画面最后）");
  assert.equal(nonIntegerOps(opsWet), 0, "水体绘制坐标必须是整数像素");
  // 关闭焦散/气泡后对应层消失
  const togglePlan = scene.buildPlan(waterSample(items, { ...WATER_RAW, caustics: false, bubbles: false }), 0.5, { seed: 2 });
  assert.deepEqual(togglePlan.counts.water, { ground: 1, world: 2, screen: 1 });
  assert.ok(!togglePlan.water.ground.some((entry) => entry.id === "water-caustics"));
  assert.ok(!togglePlan.water.screen.some((entry) => entry.id === "water-bubbles"));
});

function nonIntegerOps(ops) {
  return ops.filter((op) => op.op === "fillRect" && !(Number.isInteger(op.x) && Number.isInteger(op.y) && Number.isInteger(op.w) && Number.isInteger(op.h))).length;
}

test("NEW-1 水体：世界项仍按地面接触点排序（z 只抬高度），水体排在最远层", () => {
  const items = [
    worldMarker({ color: "#111111", groundPoint: { x: 0, y: -110 }, z: 0 }),
    worldMarker({ color: "#222222", groundPoint: { x: 0, y: 100 }, z: 40 }),
  ];
  const scene = createScene();
  const plan = scene.buildPlan(waterSample(items), 0.5, { seed: 2 });
  const sortYs = plan.entries.map((entry) => entry.sortY);
  for (let i = 1; i < sortYs.length; i += 1) assert.ok(sortYs[i] >= sortYs[i - 1], "world 层必须按 sortY 升序");
  const worldEntries = plan.entries.filter((entry) => entry.kind === "world");
  assert.equal(worldEntries.length, 2);
  assert.equal(worldEntries[0].sortY, projectGround({ x: 0, y: -110 }).y, "z=0 项用地面接触点投影");
  assert.equal(worldEntries[1].sortY, projectGround({ x: 0, y: 100 }).y, "z=40 项排序锚点仍是地面接触点（z 只影响绘制高度）");
  const waterWorld = plan.entries.filter((entry) => entry.kind === "water");
  assert.equal(waterWorld.length, 2);
  assert.ok(waterWorld.every((entry) => entry.sortY <= worldEntries[0].sortY), "水体在全部世界内容之后（最远层）");
  assert.ok(plan.order.indexOf("water-volume") < plan.order.indexOf("world#0"), "plan.order 中水体先画");
});

// ---------------------------------------------------------------------------
// 汇总
// ---------------------------------------------------------------------------

await runAllTests();

console.log("");
if (results.failed > 0) {
  console.error(`✗ ${results.failed} failed, ${results.passed} passed`);
  for (const failure of results.failures) console.error(`  - ${failure.name}`);
  process.exitCode = 1;
} else {
  console.log(`ok ${results.passed} checks, 0 failures`);
}