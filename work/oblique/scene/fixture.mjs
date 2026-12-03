// 独立夹具样板：不依赖 23 的 samples 分支，单检出本分支即可验证
//   贴地形状、离地高度、前后遮挡、挂点（feet/hand/hit）、贴身层 relativeOrder、
//   八方向朝向、一次性样板结束返回空数组、任意时间跳帧稳定。
//
// 每个夹具样板都实现共同接口：
//   { id, name, referenceEffectId, duration, frameAt(t, {seed, facing, resolveAnchor}), createReferencePlayer({canvas, seed}) }
// createReferencePlayer 返回横版原版播放器 { render(t), dispose() }，用于预览页并排对照。

import {
  ACTORS,
  DEFAULT_FACING,
  DIRECTIONS,
  PILLAR,
  PROJECTION,
  normalizeFacing,
  resolveAnchor,
} from "./layout.mjs";
import {
  clamp,
  fillEllipsePx,
  fillPolygonPx,
  fillProjectedGroundEllipse,
  fillRectPx,
  lerp,
  plotPixelsPx,
  rand01,
  randSigned,
  strokePolylinePx,
  withAlpha,
} from "./pixel.mjs";

const TAU = Math.PI * 2;
const PI = Math.PI;

// 横版原版播放器的设计分辨率（与斜俯视场景相同，便于并排看同一秒数）
const SIDE = Object.freeze({ width: 320, height: 180, groundY: 148, centerX: 160 });

const FX = Object.freeze({
  fireGlow: "rgba(255,150,60,0.20)",
  fireShadow: "rgba(255,120,40,0.12)",
  fireBright: "#ffd35a",
  fireMid: "#ff9a3c",
  fireDark: "#e05a2a",
  fireCore: "#fff3b0",
  ember: "#ffb35a",
  emberDark: "#c25a28",
  arcane: "#8fe6ff",
  arcaneMid: "#4fb4e8",
  arcaneDeep: "#2b6f9e",
  rune: "#ffd86a",
  runeDim: "#b98d3d",
  smoke: "#575966",
  smokeLight: "#7d7f8d",
  smokeDark: "#3c3e48",
  scorch: "#231816",
  scorchEdge: "#3b2721",
  shadow: "rgba(4,7,11,0.5)",
  shadowSoft: "rgba(4,7,11,0.28)",
  wisp: "#9ef2ff",
  wispMid: "#4fc6e8",
  wispDeep: "#1f6f92",
  wispGlow: "rgba(110,230,255,0.16)",
  steel: "#c8d6dd",
  steelDark: "#7d8d96",
  blood: "#ff6f6f",
  dust: "#9a8a70",
});

// ---------------------------------------------------------------------------
// 小工具
// ---------------------------------------------------------------------------

function rect(ctx, x, y, w, h, color) {
  fillRectPx(ctx, x, y, w, h, color);
}

function screenWorld(projectFn, world) {
  return projectFn(world);
}

/** 屏幕朝向图元：火球核心、火星等直接在投影位置绘制。 */
function screenItem({ world, groundPoint, actor, relativeOrder, draw }) {
  const item = {
    layer: "world",
    draw(ctx, projectFn) {
      const screen = screenWorld(projectFn, world);
      draw(ctx, Math.round(screen.x), Math.round(screen.y), projectFn);
    },
  };
  if (groundPoint) item.groundPoint = { x: groundPoint.x, y: groundPoint.y };
  if (actor) item.actor = actor;
  if (relativeOrder) item.relativeOrder = relativeOrder;
  return item;
}

function groundItem(groundPoint, draw) {
  const item = { layer: "ground", draw };
  if (groundPoint) item.groundPoint = { x: groundPoint.x, y: groundPoint.y };
  return item;
}

function pxCircle(ctx, cx, cy, radius, color) {
  fillEllipsePx(ctx, cx, cy, radius, radius, color);
}

/** 地面椭圆（世界 z=0 平面上的椭圆）：采样世界点后经宿主 project 投影，不写死纵深系数。 */
function groundEllipse(ctx, projectFn, center, radiusX, radiusY, color) {
  fillProjectedGroundEllipse(
    ctx,
    (point) => projectFn({ x: point.x, y: point.y, z: 0 }),
    center,
    radiusX,
    radiusY,
    color,
    28,
  );
}

/** 地面圆环/弧：采样世界点 -> 投影 -> 逐像素。 */
function groundRing(ctx, projectFn, center, radius, color, options = {}) {
  const projectGroundFn = (point) => projectFn({ x: point.x, y: point.y, z: 0 });
  // 世界 z=0 平面上，y 方向的半径在屏幕上被 depthY 压缩，采样时把 y 半径单独处理
  const steps = Math.max(12, Math.floor(options.steps ?? 44));
  const from = options.from ?? 0;
  const to = options.to ?? TAU;
  const radiusY = options.radiusY ?? radius;
  const dots = [];
  for (let i = 0; i <= steps; i += 1) {
    const angle = from + ((to - from) * i) / steps;
    dots.push(
      projectGroundFn({
        x: center.x + Math.cos(angle) * radius,
        y: center.y + Math.sin(angle) * radiusY,
      }),
    );
  }
  plotPixelsPx(ctx, dots, color);
}

function drawOrb(ctx, x, y, radius, palette = {}) {
  const colors = {
    glow: palette.glow ?? FX.fireGlow,
    mid: palette.mid ?? FX.fireMid,
    bright: palette.bright ?? FX.fireBright,
    core: palette.core ?? FX.fireCore,
  };
  pxCircle(ctx, x, y, radius + 2, colors.glow);
  pxCircle(ctx, x, y, radius, colors.mid);
  pxCircle(ctx, x, y, Math.max(1, radius - 1), colors.bright);
  rect(ctx, x - 1, y - 1, 2, 2, colors.core);
}

// ---------------------------------------------------------------------------
// 夹具 1：火球飞行（贴地 / 离地 / 挂点 / 石柱遮挡）
// ---------------------------------------------------------------------------

const FIREBALL = Object.freeze({ duration: 2.6, throwAt: 0.62, hitAt: 1.72, arc: 26 });

function fireballPath(u, start, end) {
  const clamped = clamp(u, 0, 1);
  return {
    x: lerp(start.x, end.x, clamped),
    // 前段更快下坠：火球会从石柱「前方」穿到「后方」，同一段里能看到遮挡差异
    y: lerp(start.y, end.y, Math.sqrt(clamped)),
    z: lerp(start.z, end.z, clamped) + FIREBALL.arc * Math.sin(PI * clamped),
  };
}

function fireballFrameAt(t, context) {
  if (!(t >= 0) || t >= FIREBALL.duration) return [];
  const seed = context.seed ?? 1;
  const facing = normalizeFacing(context.facing ?? DEFAULT_FACING);
  const resolve = context.resolveAnchor;
  if (typeof resolve !== "function") throw new TypeError("fixture-fireball.frameAt: 缺少 resolveAnchor");
  const items = [];

  const casterFoot = resolve("caster", "feet", t);
  const targetFoot = resolve("target", "feet", t);
  const throwPoint = resolve("caster", "hand", FIREBALL.throwAt); // 固定时刻查询，跳帧也稳定
  const hitPoint = resolve("target", "hit", FIREBALL.hitAt); // 固定时刻查询，命中位置稳定

  // 蓄力：贴地法阵（ground 层）+ 手部光球（贴身 +1）
  if (t < FIREBALL.throwAt) {
    const progress = clamp(t / FIREBALL.throwAt, 0, 1);
    const radius = 7 + 9 * progress;
    const ringColor = progress > 0.72 ? FX.rune : FX.runeDim;
    items.push(
      groundItem(casterFoot, (ctx, projectFn) => {
        groundEllipse(ctx, projectFn, casterFoot, radius + 2, radius + 2, "rgba(255,190,90,0.10)");
        groundRing(ctx, projectFn, casterFoot, radius, ringColor, { steps: 40 });
        groundRing(ctx, projectFn, casterFoot, radius * 0.55, "rgba(255,190,90,0.35)", { steps: 28 });
        for (let i = 0; i < 8; i += 1) {
          const angle = (i / 8) * TAU + progress * 0.8;
          const inner = radius * 0.6;
          const outer = radius * 0.94;
          const a = projectFn({
            x: casterFoot.x + Math.cos(angle) * inner,
            y: casterFoot.y + Math.sin(angle) * inner,
            z: 0,
          });
          const b = projectFn({
            x: casterFoot.x + Math.cos(angle) * outer,
            y: casterFoot.y + Math.sin(angle) * outer,
            z: 0,
          });
          strokePolylinePx(ctx, [a, b], ringColor);
        }
      }),
    );

    const hand = resolve("caster", "hand", t);
    const pulse = 2 + Math.round(Math.sin(t * 22) * 1);
    items.push(
      screenItem({
        world: hand,
        groundPoint: casterFoot,
        actor: "caster",
        relativeOrder: 1,
        draw(ctx, x, y) {
          drawOrb(ctx, x, y, pulse);
          rect(ctx, x - 2, y - 1, 4, 2, FX.fireCore);
        },
      }),
    );

    // 残影：按过去时刻查询挂点，验证 time 参数可任意跳帧取值
    for (const k of [1, 2]) {
      const past = t - k * 0.085;
      if (past < 0) continue;
      const ghost = resolve("caster", "hand", past);
      items.push(
        screenItem({
          world: ghost,
          groundPoint: casterFoot,
          actor: "caster",
          relativeOrder: 1,
          draw(ctx, x, y) {
            withAlpha(ctx, 0.42 - k * 0.13, () => {
              drawOrb(ctx, x, y, 2);
            });
          },
        }),
      );
    }
  }

  // 飞行：火球本体（屏幕朝向）+ 地面投影（ground 层）+ 尾焰
  if (t >= FIREBALL.throwAt && t < FIREBALL.hitAt) {
    const u = clamp((t - FIREBALL.throwAt) / (FIREBALL.hitAt - FIREBALL.throwAt), 0, 1);
    const pos = fireballPath(u, throwPoint, hitPoint);
    const prev = fireballPath(clamp(u - 0.05, 0, 1), throwPoint, hitPoint);
    const motionAngle = Math.atan2(pos.y - prev.y, pos.x - prev.x);
    const frame = Math.floor(t * 30);

    items.push(
      groundItem(pos, (ctx, projectFn) => {
        const heightK = clamp(1 - pos.z / 60, 0.3, 1);
        groundEllipse(ctx, projectFn, pos, 6 * heightK, 6 * heightK, FX.shadow);
        groundEllipse(ctx, projectFn, pos, 3 * heightK, 3 * heightK, FX.shadowSoft);
      }),
    );

    items.push(
      screenItem({
        world: pos,
        groundPoint: pos,
        draw(ctx, x, y, projectFn) {
          // 尾焰：沿运动反方向直接画屏幕朝向图元
          for (let k = 1; k <= 4; k += 1) {
            const back = k * 3.4;
            const tx = x - Math.cos(motionAngle) * back + randSigned(seed + 11, k + frame) * k;
            const ty = y - Math.sin(motionAngle) * back * 0.75 + randSigned(seed + 17, k + frame) * k;
            withAlpha(ctx, 0.75 - k * 0.15, () => {
              pxCircle(ctx, tx, ty, Math.max(1, 3 - Math.floor(k / 2)), k % 2 ? FX.ember : FX.fireBright);
            });
          }
          drawOrb(ctx, x, y, 4);
          // 火星（seed + 帧号决定，纯函数可复现）
          for (let i = 0; i < 3; i += 1) {
            const angle = rand01(seed + 3, i + frame) * TAU;
            const radius = 4 + rand01(seed + 5, i + frame) * 3;
            const sx = x + Math.cos(angle) * radius;
            const sy = y + Math.sin(angle) * radius;
            rect(ctx, Math.round(sx), Math.round(sy), 1, 1, FX.fireCore);
          }
        },
      }),
    );

    // 尾迹余烬：各自带 groundPoint，会分别参与深度排序（能穿插在石柱/角色之间）
    for (let k = 1; k <= 3; k += 1) {
      const past = fireballPath(clamp(u - k * 0.05, 0, 1), throwPoint, hitPoint);
      items.push(
        screenItem({
          world: past,
          groundPoint: past,
          draw(ctx, x, y) {
            withAlpha(ctx, 0.55 - k * 0.12, () => drawOrb(ctx, x, y, Math.max(1, 4 - k)));
          },
        }),
      );
    }
  }

  // 命中：贴地焦痕 + 屏幕朝向闪光/火星（贴身 +1）+ 角色身后光晕（贴身 -1）+ 烟柱（普通 world 项）
  if (t >= FIREBALL.hitAt) {
    const age = t - FIREBALL.hitAt;
    const flashK = clamp(1 - age / 0.55, 0, 1);
    const scorchK = clamp(age / 0.9, 0, 1);
    const hitGround = { x: hitPoint.x, y: hitPoint.y };

    items.push(
      groundItem(hitGround, (ctx, projectFn) => {
        const radius = 4 + 13 * clamp(age / 0.35, 0, 1);
        groundEllipse(ctx, projectFn, hitGround, radius, radius, FX.scorch);
        groundRing(ctx, projectFn, hitGround, radius * (0.7 + 0.3 * scorchK), FX.scorchEdge, { steps: 40 });
        for (let i = 0; i < 6; i += 1) {
          const angle = (i / 6) * TAU + 0.3;
          const inner = radius * 0.5;
          const outer = radius * (1.1 + rand01(seed + 31, i) * 0.5);
          const a = projectFn({ x: hitGround.x + Math.cos(angle) * inner, y: hitGround.y + Math.sin(angle) * inner, z: 0 });
          const b = projectFn({ x: hitGround.x + Math.cos(angle) * outer, y: hitGround.y + Math.sin(angle) * outer, z: 0 });
          strokePolylinePx(ctx, [a, b], FX.scorchEdge);
        }
        if (age < 0.4) {
          groundEllipse(ctx, projectFn, hitGround, 6 + age * 26, 6 + age * 26, "rgba(255,170,80,0.22)");
        }
      }),
    );

    // 贴身层：命中闪光在受击者身前（+1）
    items.push(
      screenItem({
        world: hitPoint,
        groundPoint: targetFoot,
        actor: "target",
        relativeOrder: 1,
        draw(ctx, x, y) {
          withAlpha(ctx, 0.35 + 0.65 * flashK, () => {
            const ray = Math.round(4 + 12 * flashK);
            for (let i = 0; i < 8; i += 1) {
              const angle = (i / 8) * TAU + 0.2;
              const inner = 3;
              const outer = ray * (i % 2 === 0 ? 1 : 0.6);
              strokePolylinePx(
                ctx,
                [
                  { x: x + Math.cos(angle) * inner, y: y + Math.sin(angle) * inner },
                  { x: x + Math.cos(angle) * outer, y: y + Math.sin(angle) * outer },
                ],
                i % 2 === 0 ? FX.fireCore : FX.fireBright,
              );
            }
            pxCircle(ctx, x, y, Math.max(2, Math.round(5 * flashK)), FX.fireBright);
            pxCircle(ctx, x, y, Math.max(1, Math.round(3 * flashK)), FX.fireCore);
          });
        },
      }),
    );

    // 贴身层：受击者身后（-1）的冲击光环，用于验证 -1 前一层绘制
    items.push(
      screenItem({
        world: hitPoint,
        groundPoint: targetFoot,
        actor: "target",
        relativeOrder: -1,
        draw(ctx, x, y) {
          withAlpha(ctx, 0.5 * (1 - clamp(age / 0.5, 0, 1)), () => {
            for (let i = 0; i < 16; i += 1) {
              const angle = (i / 16) * TAU;
              const radius = 8 + age * 20;
              rect(ctx, Math.round(x + Math.cos(angle) * radius), Math.round(y + Math.sin(angle) * radius * 0.8), 1, 1, FX.blood);
            }
          });
        },
      }),
    );

    // 火星：屏幕朝向图元，纯函数粒子（seed + index），带 time 可跳帧
    items.push(
      screenItem({
        world: hitPoint,
        groundPoint: targetFoot,
        actor: "target",
        relativeOrder: 1,
        draw(ctx, x, y) {
          withAlpha(ctx, clamp(1 - age / 0.7, 0, 1), () => {
            for (let i = 0; i < 12; i += 1) {
              const angle = (i / 12) * TAU + randSigned(seed + 41, i) * 0.25;
              const speed = 26 + rand01(seed + 43, i) * 34;
              const life = 0.25 + rand01(seed + 47, i) * 0.45;
              if (age > life) continue;
              const gravity = 60;
              const sx = x + Math.cos(angle) * speed * age;
              const sy = y + Math.sin(angle) * speed * age * 0.75 + gravity * age * age * 0.5;
              rect(ctx, Math.round(sx), Math.round(sy), 1, 1, i % 3 === 0 ? FX.fireCore : FX.ember);
            }
          });
        },
      }),
    );

    // 烟柱：普通 world 项，各自 groundPoint，z 随时间上升
    for (let i = 0; i < 3; i += 1) {
      const offX = (i - 1) * 7;
      const ground = { x: hitGround.x + offX, y: hitGround.y + 3 };
      const rise = 6 + age * (16 + i * 3) + i * 4;
      const world = { x: ground.x, y: ground.y, z: rise };
      items.push(
        screenItem({
          world,
          groundPoint: ground,
          draw(ctx, x, y) {
            withAlpha(ctx, clamp(0.55 - age * 0.32, 0, 0.55), () => {
              pxCircle(ctx, x, y, 3 + i, i % 2 ? FX.smoke : FX.smokeLight);
              pxCircle(ctx, x + 1, y - 2, 2, FX.smokeDark);
            });
          },
        }),
      );
    }
  }

  // 悬浮符：固定 groundPoint、z 随时间升降 -> 验证「z 改变绘制高度时脚点/排序锚点稳定」
  {
    const hoverZ = 24 + 10 * Math.sin(t * 2.6);
    const ground = { x: targetFoot.x, y: targetFoot.y };
    const world = { x: ground.x, y: ground.y, z: hoverZ };
    items.push(
      screenItem({
        world,
        groundPoint: ground,
        draw(ctx, x, y) {
          const spin = Math.floor(t * 4) % 4;
          const color = spin % 2 === 0 ? FX.rune : FX.arcane;
          rect(ctx, x - 1, y - 3, 2, 6, color);
          rect(ctx, x - 3, y - 1, 6, 2, color);
          rect(ctx, x - 1, y - 1, 2, 2, "#ffffff");
          withAlpha(ctx, 0.28, () => {
            rect(ctx, x - 4, y - 4, 8, 1, color);
            rect(ctx, x - 4, y + 4, 8, 1, color);
            rect(ctx, x - 4, y - 4, 1, 8, color);
            rect(ctx, x + 4, y - 4, 1, 8, color);
          });
        },
      }),
    );
  }

  return items;
}

// ---------------------------------------------------------------------------
// 夹具 2：绕柱遮挡（同一时间轴上先后经过石柱后方 / 前方）
// ---------------------------------------------------------------------------

const OCCLUSION = Object.freeze({ duration: 3.2, radiusX: 34, radiusY: 16, zBase: 24, zSwing: 6 });

function wispAt(theta) {
  return {
    x: PILLAR.world.x + Math.cos(theta) * OCCLUSION.radiusX,
    y: PILLAR.world.y + Math.sin(theta) * OCCLUSION.radiusY,
    z: OCCLUSION.zBase + Math.sin(theta * 2) * OCCLUSION.zSwing,
  };
}

function occlusionFrameAt(t, context) {
  if (!(t >= 0) || t >= OCCLUSION.duration) return [];
  const seed = context.seed ?? 1;
  const theta = -PI / 2 + (t / OCCLUSION.duration) * TAU;
  const items = [];
  const wisp = wispAt(theta);
  const behind = Math.sin(theta) < 0;

  // 贴地：轨道投影 + 当前地面投影
  items.push(
    groundItem(wisp, (ctx, projectFn) => {
      groundRing(ctx, projectFn, PILLAR.world, OCCLUSION.radiusX, "rgba(120,220,255,0.22)", {
        steps: 64,
        radiusY: OCCLUSION.radiusY,
      });
      groundEllipse(ctx, projectFn, wisp, 4, 4, FX.shadow);
      groundRing(ctx, projectFn, wisp, 6, behind ? "rgba(120,220,255,0.35)" : "rgba(160,240,255,0.6)", { steps: 24 });
    }),
  );

  // 尾迹：按过去时刻的轨道位置（time 可跳帧，残影位置可复现）
  for (let k = 1; k <= 3; k += 1) {
    const pastTheta = theta - k * 0.13;
    const past = wispAt(pastTheta);
    items.push(
      screenItem({
        world: past,
        groundPoint: past,
        draw(ctx, x, y) {
          withAlpha(ctx, 0.4 - k * 0.1, () => {
            pxCircle(ctx, x, y, 3 - Math.floor(k / 2), FX.wispMid);
          });
        },
      }),
    );
  }

  // 灵体本体：带 groundPoint 参与和石柱的深度排序；在石柱后方时会被石柱遮挡
  items.push(
    screenItem({
      world: wisp,
      groundPoint: wisp,
      draw(ctx, x, y) {
        const pulse = 1 + Math.round(Math.sin(t * 9 + rand01(seed, 1)) * 1);
        pxCircle(ctx, x, y, 7 + pulse, FX.wispGlow);
        pxCircle(ctx, x, y, 5 + pulse, FX.wispDeep);
        pxCircle(ctx, x, y, 4, FX.wispMid);
        pxCircle(ctx, x, y, 2, "#eaffff");
        for (let i = 0; i < 4; i += 1) {
          const angle = (i / 4) * TAU + t * 1.4;
          rect(
            ctx,
            Math.round(x + Math.cos(angle) * (6 + pulse)),
            Math.round(y + Math.sin(angle) * (5 + pulse)),
            1,
            1,
            FX.wisp,
          );
        }
      },
    }),
  );

  return items;
}

// ---------------------------------------------------------------------------
// 夹具 3：八方向地面扇形 + 贴身层 + 固定 groundPoint 悬浮符
// ---------------------------------------------------------------------------

const DIRECTION = Object.freeze({ duration: 1.8, fanLength: 38, fanSpread: 0.3 });

function rotate(vec, angle) {
  const cos = Math.cos(angle);
  const sin = Math.sin(angle);
  return { x: vec.x * cos - vec.y * sin, y: vec.x * sin + vec.y * cos };
}

function directionFrameAt(t, context) {
  if (!(t >= 0) || t >= DIRECTION.duration) return [];
  const facing = normalizeFacing(context.facing ?? DEFAULT_FACING);
  const resolve = context.resolveAnchor;
  if (typeof resolve !== "function") throw new TypeError("fixture-direction.frameAt: 缺少 resolveAnchor");
  const casterFoot = resolve("caster", "feet", t);
  const targetFoot = resolve("target", "feet", t);
  const hand = resolve("caster", "hand", t);
  const items = [];

  const progress = clamp(t / DIRECTION.duration, 0, 1);
  const fanLength = DIRECTION.fanLength * (0.55 + 0.45 * Math.min(1, t / 0.35));

  items.push(
    groundItem(casterFoot, (ctx, projectFn) => {
      // 扇形：5 个贴地楔形，整体朝向 facing（八方向切换时可见旋转）
      for (let k = -2; k <= 2; k += 1) {
        const dir = rotate(facing, k * DIRECTION.fanSpread);
        const length = fanLength - Math.abs(k) * 5;
        const halfWidth = 4.5;
        const perp = { x: -dir.y, y: dir.x };
        const near = {
          x: casterFoot.x + dir.x * 9,
          y: casterFoot.y + dir.y * 9,
        };
        const far = {
          x: casterFoot.x + dir.x * length,
          y: casterFoot.y + dir.y * length,
        };
        const quad = [
          projectFn({ x: near.x + perp.x * halfWidth, y: near.y + perp.y * halfWidth, z: 0 }),
          projectFn({ x: far.x + perp.x * halfWidth * 0.5, y: far.y + perp.y * halfWidth * 0.5, z: 0 }),
          projectFn({ x: far.x - perp.x * halfWidth * 0.5, y: far.y - perp.y * halfWidth * 0.5, z: 0 }),
          projectFn({ x: near.x - perp.x * halfWidth, y: near.y - perp.y * halfWidth, z: 0 }),
        ];
        const color = Math.abs(k) === 0 ? "rgba(255,214,110,0.44)" : "rgba(150,205,236,0.30)";
        fillPolygonPx(ctx, quad, color);
        strokePolylinePx(ctx, [...quad, quad[0]], Math.abs(k) === 0 ? FX.rune : "rgba(160,220,245,0.55)");
      }
      // 脚边脉冲环
      const ringRadius = 7 + 9 * progress;
      groundRing(ctx, projectFn, casterFoot, ringRadius, "rgba(255,220,120,0.45)", { steps: 30 });
    }),
  );

  // 身前手印（贴身 +1）
  items.push(
    screenItem({
      world: hand,
      groundPoint: casterFoot,
      actor: "caster",
      relativeOrder: 1,
      draw(ctx, x, y) {
        const size = 2 + Math.round(Math.sin(t * 13) * 1);
        rect(ctx, x - size, y - 1, size * 2, 2, FX.rune);
        rect(ctx, x - 1, y - size, 2, size * 2, FX.rune);
        rect(ctx, x - 1, y - 1, 2, 2, "#ffffff");
        withAlpha(ctx, 0.3, () => pxCircle(ctx, x, y, size + 2, FX.rune));
      },
    }),
  );

  // 身后光环（贴身 -1）
  items.push(
    screenItem({
      world: { x: casterFoot.x, y: casterFoot.y, z: 8 },
      groundPoint: casterFoot,
      actor: "caster",
      relativeOrder: -1,
      draw(ctx, x, y) {
        withAlpha(ctx, 0.35, () => {
          for (let i = 0; i < 10; i += 1) {
            const angle = (i / 10) * TAU - t * 2.2;
            rect(ctx, Math.round(x + Math.cos(angle) * 9), Math.round(y + Math.sin(angle) * 6), 1, 1, FX.arcane);
          }
        });
      },
    }),
  );

  // 受击者身侧护符（贴身 -1，验证不同角色作为排序基准）
  items.push(
    screenItem({
      world: { x: targetFoot.x, y: targetFoot.y, z: 14 },
      groundPoint: targetFoot,
      actor: "target",
      relativeOrder: -1,
      draw(ctx, x, y) {
        withAlpha(ctx, 0.4, () => {
          rect(ctx, x - 3, y - 3, 7, 1, FX.arcane);
          rect(ctx, x - 3, y + 3, 7, 1, FX.arcane);
          rect(ctx, x - 4, y - 2, 1, 5, FX.arcane);
          rect(ctx, x + 4, y - 2, 1, 5, FX.arcane);
        });
      },
    }),
  );

  // 悬浮符：固定 groundPoint，z 升降 -> 绘制高度变化但排序锚点不变
  {
    const z = 20 + 12 * Math.sin(t * 2.4);
    const ground = { x: targetFoot.x, y: targetFoot.y };
    items.push(
      screenItem({
        world: { x: ground.x, y: ground.y, z },
        groundPoint: ground,
        draw(ctx, x, y) {
          rect(ctx, x - 1, y - 3, 2, 7, FX.arcane);
          rect(ctx, x - 3, y - 1, 7, 2, FX.arcane);
          rect(ctx, x - 1, y - 1, 2, 2, "#eaffff");
        },
      }),
    );
  }

  return items;
}

// ---------------------------------------------------------------------------
// 横版原版播放器（夹具版）：同一套时间相位，平面侧视，供并排对照
// ---------------------------------------------------------------------------

const SIDE_PALETTES = Object.freeze({
  caster: Object.freeze({
    outline: "#0b1017",
    hair: "#26313f",
    skin: "#e7b98c",
    cloth: "#3d7fb8",
    clothDark: "#2a5a86",
    clothLight: "#69abdc",
    belt: "#d9b45a",
    boot: "#33281f",
    weapon: "#7a5230",
    metal: "#8ff2ff",
  }),
  target: Object.freeze({
    outline: "#0b1017",
    hair: "#2b241f",
    skin: "#e7b98c",
    cloth: "#c05a4a",
    clothDark: "#8c3f36",
    clothLight: "#e0816b",
    belt: "#d9b45a",
    boot: "#2f2620",
    weapon: "#9aa7b0",
    metal: "#ffe08a",
  }),
});

function sideProject(world) {
  return { x: SIDE.centerX + world.x, y: SIDE.groundY - world.z };
}

function drawSideBackdrop(ctx) {
  rect(ctx, 0, 0, SIDE.width, SIDE.height, "#0a1118");
  rect(ctx, 0, 0, SIDE.width, 118, "#0d1720");
  for (let x = 8; x < SIDE.width; x += 32) rect(ctx, x, 0, 1, 118, "#101d26");
  for (let y = 14; y < 118; y += 26) rect(ctx, 0, y, SIDE.width, 1, "#0f1b24");
  rect(ctx, 0, 118, SIDE.width, SIDE.height - 118, "#141f1b");
  rect(ctx, 0, 118, SIDE.width, 1, "#2b4738");
  for (let x = 0; x < SIDE.width; x += 24) rect(ctx, x, 119, 1, SIDE.height - 119, "#18261f");
  for (let y = 130; y < SIDE.height; y += 14) rect(ctx, 0, y, SIDE.width, 1, "#18261f");
}

function drawSideCharacter(ctx, worldX, paletteName, facingRight = true) {
  const pal = SIDE_PALETTES[paletteName];
  const sx = Math.round(SIDE.centerX + worldX);
  const gy = SIDE.groundY;
  const m = facingRight ? 1 : -1;
  fillEllipsePx(ctx, sx, gy, 8, 3, FX.shadow);
  // 腿
  rect(ctx, sx - 3, gy - 5, 2, 5, pal.clothDark);
  rect(ctx, sx + 1, gy - 5, 2, 5, pal.clothDark);
  rect(ctx, sx - 3, gy - 2, 3, 2, pal.boot);
  rect(ctx, sx + 1, gy - 2, 3, 2, pal.boot);
  // 身体
  rect(ctx, sx - 4, gy - 15, 8, 10, pal.cloth);
  rect(ctx, sx - 4, gy - 15, 8, 1, pal.clothLight);
  rect(ctx, sx - 4, gy - 6, 8, 1, pal.belt);
  rect(ctx, sx + m * 2 - 1, gy - 14, 2, 8, pal.clothDark);
  // 手臂 + 武器（朝向右/左）
  rect(ctx, sx + m * 4, gy - 13, 2, 5, pal.clothDark);
  rect(ctx, sx + m * 4, gy - 9, 2, 1, pal.skin);
  strokePolylinePx(
    ctx,
    [
      { x: sx + m * 5, y: gy - 11 },
      { x: sx + m * 10, y: gy - 24 },
    ],
    pal.weapon,
  );
  rect(ctx, sx + m * 10, gy - 26, 2, 3, pal.metal);
  // 头
  rect(ctx, sx - 3, gy - 21, 6, 6, pal.skin);
  rect(ctx, sx - 3, gy - 22, 6, 2, pal.hair);
  rect(ctx, sx + m * 2, gy - 19, 1, 1, "#ffffff");
  rect(ctx, sx + m * 3, gy - 18, 1, 1, pal.skin);
}

function drawSideGroundRing(ctx, worldCenter, radius, color, steps = 28) {
  const screen = sideProject({ x: worldCenter.x, y: worldCenter.y, z: 0 });
  for (let i = 0; i <= steps; i += 1) {
    const angle = (i / steps) * TAU;
    const x = screen.x + Math.cos(angle) * radius;
    const y = screen.y + Math.sin(angle) * radius * 0.35;
    rect(ctx, Math.round(x), Math.round(y), 1, 1, color);
  }
}

function drawSideOrb(ctx, x, y, radius) {
  pxCircle(ctx, x, y, radius + 1, FX.fireGlow);
  pxCircle(ctx, x, y, radius, FX.fireMid);
  pxCircle(ctx, x, y, Math.max(1, radius - 1), FX.fireBright);
  rect(ctx, x - 1, y - 1, 2, 2, FX.fireCore);
}

function drawFireballSide(ctx, t, seed) {
  drawSideBackdrop(ctx);
  drawSideCharacter(ctx, ACTORS.caster.world.x, "caster", true);
  drawSideCharacter(ctx, ACTORS.target.world.x, "target", false);

  const casterFoot = resolveAnchor("caster", "feet", t);
  const targetFoot = resolveAnchor("target", "feet", t);
  const throwPoint = resolveAnchor("caster", "hand", FIREBALL.throwAt);
  const hitPoint = resolveAnchor("target", "hit", FIREBALL.hitAt);

  if (t < FIREBALL.throwAt) {
    const progress = clamp(t / FIREBALL.throwAt, 0, 1);
    drawSideGroundRing(ctx, casterFoot, 7 + 9 * progress, progress > 0.72 ? FX.rune : FX.runeDim, 36);
    const hand = resolveAnchor("caster", "hand", t);
    const handScreen = sideProject(hand);
    drawSideOrb(ctx, Math.round(handScreen.x), Math.round(handScreen.y), 2 + Math.round(Math.sin(t * 22)));
  } else if (t < FIREBALL.hitAt) {
    const u = clamp((t - FIREBALL.throwAt) / (FIREBALL.hitAt - FIREBALL.throwAt), 0, 1);
    const pos = fireballPath(u, throwPoint, hitPoint);
    const screen = sideProject(pos);
    drawSideGroundRing(ctx, pos, 5, FX.shadow, 18);
    for (let k = 1; k <= 4; k += 1) {
      withAlpha(ctx, 0.7 - k * 0.14, () => pxCircle(ctx, screen.x - k * 7, screen.y + k * 2, Math.max(1, 3 - k), k % 2 ? FX.ember : FX.fireBright));
    }
    drawSideOrb(ctx, Math.round(screen.x), Math.round(screen.y), 4);
  } else {
    const age = t - FIREBALL.hitAt;
    const hit = sideProject(hitPoint);
    const flashK = clamp(1 - age / 0.55, 0, 1);
    const radius = 4 + 13 * clamp(age / 0.35, 0, 1);
    drawSideGroundRing(ctx, hitPoint, radius, FX.scorchEdge, 32);
    withAlpha(ctx, 0.35 + 0.65 * flashK, () => {
      for (let i = 0; i < 8; i += 1) {
        const angle = (i / 8) * TAU + 0.2;
        const inner = 3;
        const outer = Math.round(4 + 12 * flashK) * (i % 2 === 0 ? 1 : 0.6);
        strokePolylinePx(
          ctx,
          [
            { x: hit.x + Math.cos(angle) * inner, y: hit.y + Math.sin(angle) * inner },
            { x: hit.x + Math.cos(angle) * outer, y: hit.y + Math.sin(angle) * outer },
          ],
          i % 2 === 0 ? FX.fireCore : FX.fireBright,
        );
      }
      pxCircle(ctx, hit.x, hit.y, Math.max(2, Math.round(5 * flashK)), FX.fireBright);
      pxCircle(ctx, hit.x, hit.y, Math.max(1, Math.round(3 * flashK)), FX.fireCore);
    });
    withAlpha(ctx, clamp(1 - age / 0.7, 0, 1), () => {
      for (let i = 0; i < 12; i += 1) {
        const angle = (i / 12) * TAU + randSigned(seed + 41, i) * 0.25;
        const speed = 26 + rand01(seed + 43, i) * 34;
        const life = 0.25 + rand01(seed + 47, i) * 0.45;
        if (age > life) continue;
        rect(
          ctx,
          Math.round(hit.x + Math.cos(angle) * speed * age),
          Math.round(hit.y + Math.sin(angle) * speed * age * 0.75 + 60 * age * age * 0.5),
          1,
          1,
          i % 3 === 0 ? FX.fireCore : FX.ember,
        );
      }
    });
    for (let i = 0; i < 3; i += 1) {
      withAlpha(ctx, clamp(0.5 - age * 0.3, 0, 0.5), () => {
        pxCircle(ctx, hit.x + (i - 1) * 6, hit.y - age * (18 + i * 4) - i * 3, 3 + i, i % 2 ? FX.smoke : FX.smokeLight);
      });
    }
  }
}

function drawOcclusionSide(ctx, t) {
  drawSideBackdrop(ctx);
  const pillarX = Math.round(SIDE.centerX + PILLAR.world.x);
  const pillarTop = SIDE.groundY - Math.round(PILLAR.height * PROJECTION.heightZ);
  fillEllipsePx(ctx, pillarX, SIDE.groundY, 12, 4, FX.shadow);
  const drawPillar = () => {
    rect(ctx, pillarX - 8, pillarTop, 16, SIDE.groundY - pillarTop - 3, "#5f7079");
    rect(ctx, pillarX - 8, pillarTop, 3, SIDE.groundY - pillarTop - 3, "#8598a1");
    rect(ctx, pillarX + 5, pillarTop, 3, SIDE.groundY - pillarTop - 3, "#3f4e56");
    rect(ctx, pillarX - 10, pillarTop - 3, 20, 4, "#8598a1");
    for (let y = pillarTop + 9; y < SIDE.groundY - 6; y += 10) rect(ctx, pillarX - 8, y, 16, 1, "#4d5f68");
  };
  const theta = -PI / 2 + (t / OCCLUSION.duration) * TAU;
  const behind = Math.sin(theta) < 0;
  const drawWisp = () => {
    for (let k = 3; k >= 1; k -= 1) {
      const past = wispAt(theta - k * 0.13);
      const screen = sideProject(past);
      withAlpha(ctx, 1 - k * 0.22, () => pxCircle(ctx, Math.round(screen.x), Math.round(screen.y), 3 - Math.floor(k / 2), FX.wispMid));
    }
    const wisp = wispAt(theta);
    const screen = sideProject(wisp);
    pxCircle(ctx, screen.x, screen.y, 8, FX.wispGlow);
    pxCircle(ctx, screen.x, screen.y, 5, FX.wispDeep);
    pxCircle(ctx, screen.x, screen.y, 4, FX.wispMid);
    pxCircle(ctx, screen.x, screen.y, 2, "#eaffff");
  };
  // 侧视里「在柱子后面」由后画的柱子盖住，「在前面」则灵体后画
  if (behind) {
    drawWisp();
    drawPillar();
  } else {
    drawPillar();
    drawWisp();
  }
}

function drawDirectionSide(ctx, t) {
  drawSideBackdrop(ctx);
  drawSideCharacter(ctx, ACTORS.caster.world.x, "caster", true);
  drawSideCharacter(ctx, ACTORS.target.world.x, "target", false);
  // 横版原版没有八方向：扇形永远朝右，作为与斜俯视八方向的对照
  const casterScreen = sideProject({ x: ACTORS.caster.world.x, y: ACTORS.caster.world.y, z: 0 });
  const progress = clamp(t / DIRECTION.duration, 0, 1);
  for (let k = -2; k <= 2; k += 1) {
    const length = DIRECTION.fanLength - Math.abs(k) * 5;
    const startX = casterScreen.x + 9;
    const endX = casterScreen.x + 9 + length;
    const offset = k * 4;
    const color = Math.abs(k) === 0 ? FX.rune : "rgba(150,205,236,0.65)";
    strokePolylinePx(
      ctx,
      [
        { x: startX, y: SIDE.groundY + offset },
        { x: endX, y: SIDE.groundY + offset },
      ],
      color,
    );
  }
  drawSideGroundRing(ctx, { x: ACTORS.caster.world.x, y: ACTORS.caster.world.y, z: 0 }, 7 + 9 * progress, FX.rune, 28);
  const hand = resolveAnchor("caster", "hand", t);
  const handScreen = sideProject(hand);
  rect(ctx, Math.round(handScreen.x) - 2, Math.round(handScreen.y) - 1, 5, 2, FX.rune);
  rect(ctx, Math.round(handScreen.x) - 1, Math.round(handScreen.y) - 2, 2, 5, FX.rune);
  const targetFoot = resolveAnchor("target", "feet", t);
  const hoverScreen = sideProject({ x: targetFoot.x, y: targetFoot.y, z: 20 + 12 * Math.sin(t * 2.4) });
  rect(ctx, Math.round(hoverScreen.x) - 1, Math.round(hoverScreen.y) - 3, 2, 7, FX.arcane);
  rect(ctx, Math.round(hoverScreen.x) - 3, Math.round(hoverScreen.y) - 1, 7, 2, FX.arcane);
}

/**
 * 夹具的横版原版播放器：render(t) 每次从零绘制（纯时间函数），dispose 后 render 为空操作。
 * 与共同接口一致：createReferencePlayer({ canvas, seed }) -> { render(t), dispose() }
 */
export function createFixtureReferencePlayer({ canvas, seed = 1, kind = "fireball" } = {}) {
  if (!canvas || typeof canvas.getContext !== "function") {
    throw new TypeError("createFixtureReferencePlayer: 需要 canvas");
  }
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("createFixtureReferencePlayer: 无法获取 2D 上下文");
  canvas.width = SIDE.width;
  canvas.height = SIDE.height;
  let disposed = false;
  return {
    render(t = 0) {
      if (disposed) return;
      const time = Number.isFinite(t) ? t : 0;
      if (kind === "occlusion") drawOcclusionSide(ctx, time);
      else if (kind === "direction") drawDirectionSide(ctx, time);
      else drawFireballSide(ctx, time, seed);
    },
    dispose() {
      disposed = true;
    },
    get disposed() {
      return disposed;
    },
  };
}

// ---------------------------------------------------------------------------
// 导出夹具 samples
// ---------------------------------------------------------------------------

function fixtureReferenceFactory(kind) {
  return function createReferencePlayer({ canvas, seed = 1 } = {}) {
    return createFixtureReferencePlayer({ canvas, seed, kind });
  };
}

export const fixtureSamples = Object.freeze([
  Object.freeze({
    id: "fixture-fireball",
    name: "夹具 · 火球飞行（贴地 / 离地 / 挂点 / 石柱遮挡）",
    referenceEffectId: "pixelfx:moves/fireball-throw",
    duration: FIREBALL.duration,
    frameAt: fireballFrameAt,
    createReferencePlayer: fixtureReferenceFactory("fireball"),
  }),
  Object.freeze({
    id: "fixture-occlusion",
    name: "夹具 · 绕柱遮挡（柱后 -> 柱前）",
    referenceEffectId: "pixelfx:lightning/lightning-strike",
    duration: OCCLUSION.duration,
    frameAt: occlusionFrameAt,
    createReferencePlayer: fixtureReferenceFactory("occlusion"),
  }),
  Object.freeze({
    id: "fixture-direction",
    name: "夹具 · 八方向地面扇形 / 贴身层",
    referenceEffectId: "pixelfx:impacts/ground-slam",
    duration: DIRECTION.duration,
    frameAt: directionFrameAt,
    createReferencePlayer: fixtureReferenceFactory("direction"),
  }),
]);

export const FIXTURE_TIMELINE = Object.freeze({
  "fixture-fireball": Object.freeze({ throwAt: FIREBALL.throwAt, hitAt: FIREBALL.hitAt }),
  "fixture-occlusion": Object.freeze({ behindUntil: OCCLUSION.duration / 2, frontAfter: OCCLUSION.duration / 2 }),
});

/** 供测试复用的几何（八方向扇形中心向量等）。 */
export function fanDirection(facing, index = 0) {
  return rotate(normalizeFacing(facing), index * DIRECTION.fanSpread);
}

export const FIXTURE_META = Object.freeze({
  side: SIDE,
  fireball: FIREBALL,
  occlusion: OCCLUSION,
  direction: DIRECTION,
  directions: DIRECTIONS,
});

// 保留常量导出，便于测试/预览页显示时间轴上关键点
export { SIDE as REFERENCE_DESIGN };