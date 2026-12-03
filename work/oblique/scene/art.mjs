// 场景美术：地面网格、两个像素角色、石柱、调试叠层。
// 所有绘制都走整数 fillRect / 扫描线（见 pixel.mjs），保持像素边缘清晰。
// 贴地形状按世界点投影；角色/石柱等有高度的图元在投影后的地面接触点向上绘制。

import {
  ACTORS,
  DESIGN,
  PILLAR,
  WORLD_GROUND,
  normalizeFacing,
  project,
  projectGround,
  resolveAnchor,
  spriteFacing,
} from "./layout.mjs";
import {
  fillEllipsePx,
  fillRectPx,
} from "./pixel.mjs";

const rect = fillRectPx;

export const SCENE_COLORS = Object.freeze({
  void: "#070b10",
  groundBase: "#122028",
  groundAlt: "#162831",
  gridMinor: "#1b323c",
  gridMajor: "#264852",
  groundEdge: "#2c505c",
  groundLip: "#0b1318",
  stone: "#5f7079",
  stoneLight: "#8598a1",
  stoneDark: "#3f4e56",
  stoneLine: "#4d5f68",
  moss: "#3f6b46",
  shadow: "rgba(4,7,11,0.55)",
  shadowSoft: "rgba(4,7,11,0.32)",
  debugFoot: "#63f2d0",
  debugHand: "#ffd95a",
  debugHit: "#ff6fa8",
  debugProjection: "#ff9d4a",
  debugSortActor: "#63f2d0",
  debugSortPillar: "#c9d6dd",
  debugSortWorld: "#ff9d4a",
  debugSortAttach: "#ffd95a",
});

export const CHARACTER_PALETTES = Object.freeze({
  caster: Object.freeze({
    outline: "#0b1017",
    hair: "#26313f",
    hairLight: "#3b4c61",
    hood: "#2f4a63",
    hoodLight: "#41657f",
    skin: "#e7b98c",
    skinDark: "#c38f63",
    cloth: "#3d7fb8",
    clothDark: "#2a5a86",
    clothLight: "#69abdc",
    belt: "#d9b45a",
    beltDark: "#a8842f",
    boot: "#33281f",
    weapon: "#7a5230",
    weaponLight: "#a97a45",
    metal: "#8ff2ff",
    eye: "#f4fbff",
  }),
  target: Object.freeze({
    outline: "#0b1017",
    hair: "#2b241f",
    hairLight: "#463a30",
    hood: "#5a3b33",
    hoodLight: "#7a5145",
    skin: "#e7b98c",
    skinDark: "#c38f63",
    cloth: "#c05a4a",
    clothDark: "#8c3f36",
    clothLight: "#e0816b",
    belt: "#d9b45a",
    beltDark: "#a8842f",
    boot: "#2f2620",
    weapon: "#9aa7b0",
    weaponLight: "#d5dee3",
    metal: "#ffe08a",
    eye: "#fff6e0",
  }),
});

// ---------------------------------------------------------------------------
// 地面（静态缓存：投影固定，初始化时算好网格/装饰）
// ---------------------------------------------------------------------------

function mulberry32(seed) {
  let a = seed >>> 0;
  return function next() {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

let groundCache = null;

function buildGroundCache() {
  const { minX, maxX, minY, maxY, tile, majorEvery } = WORLD_GROUND;
  const cornerA = projectGround({ x: minX, y: minY });
  const cornerB = projectGround({ x: maxX, y: maxY });
  const x0 = Math.round(Math.min(cornerA.x, cornerB.x));
  const x1 = Math.round(Math.max(cornerA.x, cornerB.x));
  const y0 = Math.round(Math.min(cornerA.y, cornerB.y));
  const y1 = Math.round(Math.max(cornerA.y, cornerB.y));

  const tiles = [];
  for (let wx = minX, i = 0; wx < maxX; wx += tile, i += 1) {
    for (let wy = minY, j = 0; wy < maxY; wy += tile, j += 1) {
      if ((i + j) % 2 !== 0) continue;
      const a = projectGround({ x: wx, y: wy });
      const b = projectGround({ x: wx + tile, y: wy + tile });
      tiles.push({
        x: Math.round(a.x),
        y: Math.round(a.y),
        w: Math.max(1, Math.round(b.x - a.x)),
        h: Math.max(1, Math.round(b.y - a.y)),
      });
    }
  }

  const vertical = [];
  const horizontal = [];
  let column = 0;
  for (let wx = minX; wx <= maxX; wx += tile, column += 1) {
    const a = projectGround({ x: wx, y: minY });
    const b = projectGround({ x: wx, y: maxY });
    vertical.push({
      x: Math.round(a.x),
      y0: Math.round(Math.min(a.y, b.y)),
      y1: Math.round(Math.max(a.y, b.y)),
      major: column % majorEvery === 0,
    });
  }
  let row = 0;
  for (let wy = minY; wy <= maxY; wy += tile, row += 1) {
    const a = projectGround({ x: minX, y: wy });
    const b = projectGround({ x: maxX, y: wy });
    horizontal.push({
      y: Math.round(a.y),
      x0: Math.round(Math.min(a.x, b.x)),
      x1: Math.round(Math.max(a.x, b.x)),
      major: row % majorEvery === 0,
    });
  }

  const random = mulberry32(0xc0ffee);
  const decorations = [];
  for (let i = 0; i < 22; i += 1) {
    const wx = minX + 10 + random() * (maxX - minX - 20);
    const wy = minY + 10 + random() * (maxY - minY - 20);
    const point = projectGround({ x: wx, y: wy });
    const kind = random() < 0.62 ? "tuft" : "stone";
    decorations.push({ x: Math.round(point.x), y: Math.round(point.y), kind, tone: random() });
  }

  return { x0, x1, y0, y1, tiles, vertical, horizontal, decorations };
}

function ground() {
  if (!groundCache) groundCache = buildGroundCache();
  return groundCache;
}

/** 场景地面层：清屏 + 地面 + 网格 + 静态小装饰（始终最先绘制）。 */
export function drawGroundBackground(ctx) {
  const g = ground();
  const colors = SCENE_COLORS;
  rect(ctx, 0, 0, DESIGN.width, DESIGN.height, colors.void);
  rect(ctx, g.x0, g.y0, g.x1 - g.x0 + 1, g.y1 - g.y0 + 1, colors.groundBase);
  for (const tileRect of g.tiles) {
    rect(ctx, tileRect.x, tileRect.y, tileRect.w, tileRect.h, colors.groundAlt);
  }
  for (const line of g.vertical) {
    rect(ctx, line.x, line.y0, 1, line.y1 - line.y0 + 1, line.major ? colors.gridMajor : colors.gridMinor);
  }
  for (const line of g.horizontal) {
    rect(ctx, line.x0, line.y, line.x1 - line.x0 + 1, 1, line.major ? colors.gridMajor : colors.gridMinor);
  }
  // 地面边缘：上缘加一条暗色边，下缘压一条深色收口
  rect(ctx, g.x0, g.y0, g.x1 - g.x0 + 1, 1, colors.groundEdge);
  rect(ctx, g.x0, g.y0 + 1, 1, g.y1 - g.y0, colors.groundLip);
  rect(ctx, g.x1, g.y0 + 1, 1, g.y1 - g.y0, colors.groundLip);
  rect(ctx, g.x0, g.y1, g.x1 - g.x0 + 1, 1, colors.groundLip);
  // 地面静态小装饰（草簇 / 碎石），确定性生成
  for (const item of g.decorations) {
    if (item.kind === "tuft") {
      rect(ctx, item.x, item.y - 1, 1, 2, "#2a4c3c");
      rect(ctx, item.x + 1, item.y - 2, 1, 3, "#356047");
      rect(ctx, item.x - 1, item.y - 1, 1, 2, "#233f33");
    } else {
      rect(ctx, item.x, item.y, 2, 1, "#3a4c55");
      rect(ctx, item.x + 1, item.y + 1, 1, 1, "#2b3a42");
      if (item.tone > 0.6) rect(ctx, item.x, item.y - 1, 1, 1, "#566b74");
    }
  }
}

// ---------------------------------------------------------------------------
// 像素角色：程序化绘制，脚点固定，body 呼吸微动，朝向由 facing 决定
// ---------------------------------------------------------------------------

function localRect(ctx, originX, mirror, dx, dy, w, h, color) {
  const left = mirror ? originX - (dx + w) : originX + dx;
  rect(ctx, left, dy, w, h, color);
}

/** 2px 粗线段（像素风），用于法杖/长枪。 */
function thickLine(ctx, x0, y0, x1, y1, thickness, color) {
  const steps = Math.max(Math.abs(Math.round(x1 - x0)), Math.abs(Math.round(y1 - y0)), 1);
  for (let i = 0; i <= steps; i += 1) {
    const t = i / steps;
    rect(
      ctx,
      Math.round(x0 + (x1 - x0) * t),
      Math.round(y0 + (y1 - y0) * t),
      thickness,
      thickness,
      color,
    );
  }
}

function drawWeapon(ctx, plan) {
  const { originX, baseY, mirror, view, palette, actorId, facing } = plan;
  // 武器永远画在「世界朝向对应的屏幕一侧」：朝东画在右侧、朝西画在左侧；
  // 正南/正北时退化为角色默认持械侧（镜像后的右手位）。
  const side = Math.abs(facing.x) > 0.2 ? Math.sign(facing.x) : mirror ? -1 : 1;
  // 手的位置（屏幕像素，相对脚点基准）
  const handX = originX + side * 6;
  const handY = baseY - 13;
  if (view === "up" || view === "up-side") {
    // 背对镜头：武器先画（在身体后方），尖端从肩上露出
    thickLine(ctx, handX, handY, handX + side * 4, baseY - 26, 2, palette.weapon);
    if (actorId === "caster") {
      rect(ctx, handX + side * 4, baseY - 29, 3, 3, palette.metal);
      rect(ctx, handX + side * 4 - 1, baseY - 28, 1, 1, palette.bowGlow ?? "#d8fcff");
    } else {
      rect(ctx, handX + side * 4, baseY - 29, 2, 4, palette.weaponLight);
    }
    return;
  }
  // 面向镜头 / 侧向：武器画在身前
  if (view === "down") {
    thickLine(ctx, handX, handY, handX + side * 6, baseY - 30, 2, palette.weapon);
    if (actorId === "caster") {
      rect(ctx, handX + side * 6, baseY - 32, 3, 3, palette.metal);
    } else {
      rect(ctx, handX + side * 6, baseY - 33, 2, 4, palette.weaponLight);
    }
    return;
  }
  // side / down-side：斜向身前
  thickLine(ctx, handX, handY, handX + side * 11, baseY - 25, 2, palette.weapon);
  if (actorId === "caster") {
    rect(ctx, handX + side * 11, baseY - 27, 3, 3, palette.metal);
    rect(ctx, handX + side * 12, baseY - 26, 1, 1, "#ffffff");
  } else {
    rect(ctx, handX + side * 11, baseY - 27, 2, 4, palette.weaponLight);
    rect(ctx, handX + side * 10, baseY - 28, 2, 2, palette.weapon);
  }
}

function drawCharacterHead(ctx, plan) {
  const { originX, baseY, mirror, view, palette } = plan;
  const m = mirror ? -1 : 1;
  const headShift = view === "side" ? m * 1 : 0;
  const headW = view === "down" || view === "up" ? 6 : 5;
  const headH = 6;
  const headTop = baseY - 21;
  const left = originX + headShift - Math.floor(headW / 2);
  // 兜帽 / 头发轮廓
  rect(ctx, left - 1, headTop + 1, headW + 2, 2, palette.outline);
  rect(ctx, left, headTop, headW, 2, palette.hood);
  rect(ctx, left, headTop + 2, headW, headH - 2, palette.hood);
  rect(ctx, left, headTop, headW, 1, palette.hoodLight);
  rect(ctx, left - 1, headTop + 2, 1, headH - 2, palette.outline);
  rect(ctx, left + headW, headTop + 2, 1, headH - 2, palette.outline);

  if (view === "down") {
    // 正脸：露脸 + 双眼；眼睛偏移可再强化朝向
    rect(ctx, left + 1, headTop + 2, headW - 2, 3, palette.skin);
    rect(ctx, left + 1, headTop + 4, headW - 2, 1, palette.skinDark);
    rect(ctx, left + 1, headTop + 2, 1, 1, palette.eye);
    rect(ctx, left + headW - 2, headTop + 2, 1, 1, palette.eye);
    rect(ctx, left + 2, headTop - 0, headW - 4, 1, palette.hair);
  } else if (view === "down-side") {
    // 3/4 前侧：脸偏向朝向侧，只露一侧眼睛
    const faceX = mirror ? left : left + 1;
    rect(ctx, faceX, headTop + 2, headW - 1, 3, palette.skin);
    rect(ctx, faceX, headTop + 4, headW - 1, 1, palette.skinDark);
    const eyeX = mirror ? left + 1 : left + headW - 2;
    rect(ctx, eyeX, headTop + 2, 1, 1, palette.eye);
    rect(ctx, mirror ? left + headW - 2 : left, headTop + 1, 1, 3, palette.hair);
  } else if (view === "side") {
    // 侧脸：一只眼 + 朝向侧鼻尖
    rect(ctx, left + 1, headTop + 2, headW, 3, palette.skin);
    rect(ctx, left + 1, headTop + 4, headW, 1, palette.skinDark);
    const eyeX = mirror ? left + 1 : left + headW - 2;
    rect(ctx, eyeX, headTop + 2, 1, 1, palette.eye);
    const noseX = mirror ? left - 1 : left + headW;
    rect(ctx, noseX, headTop + 3, 1, 1, palette.skinDark);
    rect(ctx, mirror ? left + headW - 3 : left + 2, headTop + 1, 2, 3, palette.hair);
  } else if (view === "up-side") {
    // 3/4 背侧：兜帽 + 侧边露出一点耳/发
    const earX = mirror ? left + 1 : left + headW - 2;
    rect(ctx, earX, headTop + 3, 1, 2, palette.skinDark);
    rect(ctx, left + 1, headTop + 2, headW - 2, 1, palette.hoodLight);
  } else {
    // 背面：兜帽 + 后发
    rect(ctx, left + 1, headTop + 2, headW - 2, 2, palette.hair);
    rect(ctx, left + 2, headTop + 4, headW - 4, 1, palette.hoodLight);
  }
}

function drawCharacterBody(ctx, plan) {
  const { originX, baseY, mirror, view, palette, actorId } = plan;
  const m = mirror ? -1 : 1;
  const shift = view === "side" ? m : 0;
  const torsoW = view === "side" ? 6 : view === "down" || view === "up" ? 8 : 7;
  const torsoTop = baseY - 15;
  const torsoLeft = originX + shift - Math.floor(torsoW / 2);
  const outline = palette.outline;

  // 腿 + 靴（脚点位置固定，呼吸只动上身）
  localRect(ctx, originX, mirror, -3, baseY - 5, 2, 5, palette.clothDark);
  localRect(ctx, originX, mirror, 1, baseY - 5, 2, 5, palette.clothDark);
  localRect(ctx, originX, mirror, -3, baseY - 2, 3, 2, palette.boot);
  localRect(ctx, originX, mirror, 1, baseY - 2, 3, 2, palette.boot);
  rect(ctx, originX - 2, baseY - 5, 1, 3, outline);

  // 披风尾（施法者）
  if (actorId === "caster") {
    localRect(ctx, originX, mirror, -1, baseY - 9, 4, 4, palette.clothDark);
  }

  // 躯干
  rect(ctx, torsoLeft, torsoTop, torsoW, 10, palette.cloth);
  rect(ctx, torsoLeft, torsoTop, torsoW, 1, palette.clothLight);
  rect(ctx, torsoLeft, torsoTop + 8, torsoW, 2, palette.clothDark);
  rect(ctx, torsoLeft, torsoTop + 9, torsoW, 1, palette.outline);
  // 朝向侧阴影：保证 8 方向切换时明暗/轮廓有差异
  if (m > 0) {
    rect(ctx, torsoLeft + torsoW - 2, torsoTop + 1, 2, 8, palette.clothDark);
  } else {
    rect(ctx, torsoLeft, torsoTop + 1, 2, 8, palette.clothDark);
  }
  // 躯干外轮廓（比背景亮一档的像素角色需要清晰剪影）
  rect(ctx, torsoLeft - 1, torsoTop + 1, 1, 8, outline);
  rect(ctx, torsoLeft + torsoW, torsoTop + 1, 1, 8, outline);
  // 腰带
  rect(ctx, torsoLeft, torsoTop + 7, torsoW, 1, palette.belt);
  // 肩甲/衣领
  rect(ctx, torsoLeft - 1, torsoTop, 2, 2, palette.hoodLight);
  rect(ctx, torsoLeft + torsoW - 1, torsoTop, 2, 2, palette.hoodLight);
  rect(ctx, torsoLeft, torsoTop + 1, torsoW, 1, palette.clothLight);

  // 手臂：朝向侧手臂抬到胸前（施法/持械），另一侧自然下垂
  const frontArmX = mirror ? originX - 6 : originX + 4;
  const backArmX = mirror ? originX + 4 : originX - 6;
  rect(ctx, frontArmX, torsoTop + 2, 2, 5, palette.cloth);
  rect(ctx, frontArmX, torsoTop + 6, 2, 1, palette.skin);
  rect(ctx, backArmX, torsoTop + 2, 2, 6, palette.clothDark);
  rect(ctx, backArmX, torsoTop + 7, 2, 1, palette.skin);
}

/** 绘制一个像素角色（脚点由 actor 的世界坐标决定）。 */
export function drawCharacter(ctx, options = {}) {
  const actorId = options.actorId;
  const actor = ACTORS[actorId];
  if (!actor) throw new TypeError(`drawCharacter: 未知 actor ${String(actorId)}`);
  const facing = normalizeFacing(options.facing ?? { x: 1, y: 0 });
  const time = Number.isFinite(options.time) ? options.time : 0;
  const palette = CHARACTER_PALETTES[actor.palette];
  const foot = projectGround(actor.world);
  const baseY = Math.round(foot.y);
  const sf = spriteFacing(facing);
  const mirror = sf.mirror;
  const bob = Math.sin(time * 2.2 + actor.bobPhase) > 0.45 ? -1 : 0;
  const plan = {
    originX: Math.round(foot.x),
    baseY,
    mirror,
    view: sf.view,
    palette,
    actorId,
    facing,
  };

  // 地面投影（脚点处椭圆），在身体下层
  fillEllipsePx(ctx, plan.originX, baseY, 8, 4, SCENE_COLORS.shadow);
  fillEllipsePx(ctx, plan.originX, baseY, 5, 2, SCENE_COLORS.shadowSoft);

  if (sf.view === "up" || sf.view === "up-side") drawWeapon(ctx, plan);

  // 上身整体呼吸平移（脚与影子不动，排序锚点因此稳定）
  plan.baseY = baseY + bob;
  drawCharacterBody(ctx, plan);
  drawCharacterHead(ctx, plan);

  if (sf.view !== "up" && sf.view !== "up-side") drawWeapon(ctx, plan);
}

// ---------------------------------------------------------------------------
// 石柱：用同一投影算落点和屏幕顶端，按地面接触点参与排序
// ---------------------------------------------------------------------------

export const PILLAR_SCREEN = (() => {
  const base = projectGround(PILLAR.world);
  const top = project({ x: PILLAR.world.x, y: PILLAR.world.y, z: PILLAR.height });
  return {
    baseX: Math.round(base.x),
    baseY: Math.round(base.y),
    topY: Math.round(top.y),
    halfWidth: PILLAR.halfWidth,
  };
})();

export function drawPillar(ctx) {
  const { baseX, baseY, topY, halfWidth } = PILLAR_SCREEN;
  const colors = SCENE_COLORS;
  const hw = halfWidth;

  // 落影
  fillEllipsePx(ctx, baseX, baseY, hw + 5, 5, SCENE_COLORS.shadow);
  fillEllipsePx(ctx, baseX, baseY, hw + 2, 3, SCENE_COLORS.shadowSoft);

  // 基座
  rect(ctx, baseX - hw - 2, baseY - 4, (hw + 2) * 2, 4, colors.stoneDark);
  rect(ctx, baseX - hw - 1, baseY - 5, (hw + 1) * 2, 2, colors.stone);
  rect(ctx, baseX - hw, baseY - 5, hw * 2, 1, colors.stoneLight);

  // 柱身
  const columnTop = topY + 4;
  const columnBottom = baseY - 3;
  const columnLeft = baseX - hw + 2;
  const columnW = hw * 2 - 4;
  rect(ctx, columnLeft, columnTop, columnW, columnBottom - columnTop, colors.stone);
  rect(ctx, columnLeft, columnTop, 2, columnBottom - columnTop, colors.stoneLight);
  rect(ctx, columnLeft + columnW - 2, columnTop, 2, columnBottom - columnTop, colors.stoneDark);
  // 砖缝
  let band = 0;
  for (let y = columnTop + 7; y < columnBottom - 2; y += 8) {
    rect(ctx, columnLeft, y, columnW, 1, colors.stoneLine);
    const notch = band % 2 === 0 ? columnLeft + 3 : columnLeft + columnW - 5;
    rect(ctx, notch, y, 2, 1, colors.stoneDark);
    band += 1;
  }
  // 裂纹 / 苔藓
  rect(ctx, columnLeft + 3, columnTop + 18, 1, 5, colors.stoneDark);
  rect(ctx, columnLeft + 4, columnTop + 23, 2, 1, colors.stoneDark);
  rect(ctx, columnLeft, columnBottom - 14, 2, 5, colors.moss);
  rect(ctx, columnLeft + 1, columnBottom - 10, 2, 3, colors.moss);
  rect(ctx, columnLeft + columnW - 3, columnTop + 30, 2, 3, colors.moss);

  // 柱头
  rect(ctx, baseX - hw - 1, topY + 1, (hw + 1) * 2, 4, colors.stone);
  rect(ctx, baseX - hw - 1, topY + 1, (hw + 1) * 2, 1, colors.stoneLight);
  rect(ctx, baseX - hw - 2, topY - 2, (hw + 2) * 2, 3, colors.stoneLight);
  rect(ctx, baseX - hw - 2, topY - 2, (hw + 2) * 2, 1, "#a9bcc4");
  rect(ctx, baseX - hw - 2, topY, (hw + 2) * 2, 1, colors.stoneDark);
  // 顶面四角小装饰
  rect(ctx, baseX - hw - 2, topY - 4, 2, 2, colors.stone);
  rect(ctx, baseX + hw, topY - 4, 2, 2, colors.stone);
}

// ---------------------------------------------------------------------------
// 调试叠层：脚点 / 挂点 / 飞行地面投影 / 排序锚点
// ---------------------------------------------------------------------------

function cross(ctx, x, y, size, color) {
  rect(ctx, x - size, y, size * 2 + 1, 1, color);
  rect(ctx, x, y - size, 1, size * 2 + 1, color);
}

function diamond(ctx, x, y, color) {
  rect(ctx, x, y - 2, 1, 1, color);
  rect(ctx, x - 1, y - 1, 3, 1, color);
  rect(ctx, x - 2, y, 5, 1, color);
  rect(ctx, x - 1, y + 1, 3, 1, color);
  rect(ctx, x, y + 2, 1, 1, color);
}

export function drawDebugOverlay(ctx, plan, context = {}) {
  const projectFn = context.project ?? project;
  const resolve = context.resolveAnchor ?? resolveAnchor;
  const facing = plan.facing;
  const t = plan.t;
  const colors = SCENE_COLORS;

  // 1) 飞行世界项的地面投影（groundPoint）
  for (const entry of plan.entries) {
    if (entry.kind !== "world" || !entry.groundPoint) continue;
    const groundPoint = projectGround(entry.groundPoint);
    const gx = Math.round(groundPoint.x);
    const gy = Math.round(groundPoint.y);
    rect(ctx, gx - 2, gy, 5, 1, colors.debugProjection);
    rect(ctx, gx, gy - 2, 1, 5, colors.debugProjection);
    rect(ctx, gx - 1, gy - 1, 3, 3, "rgba(255,157,74,0.22)");
  }

  // 2) 角色脚点 + 挂点（按当前时间查询）
  for (const actorId of ["caster", "target"]) {
    const feet = project(resolve(actorId, "feet", t, { facing }));
    const fx = Math.round(feet.x);
    const fy = Math.round(feet.y);
    fillEllipsePx(ctx, fx, fy, 3, 2, colors.debugFoot);
    cross(ctx, fx, fy, 1, "#0b1017");
    for (const hook of ["hand", "hit"]) {
      const world = resolve(actorId, hook, t, { facing });
      const screen = projectFn(world);
      const x = Math.round(screen.x);
      const y = Math.round(screen.y);
      const color = hook === "hand" ? colors.debugHand : colors.debugHit;
      diamond(ctx, x, y, color);
      rect(ctx, x, y, 1, 1, "#0b1017");
    }
  }

  // 3) 排序锚点：每个 world 条目一条水平短横线（按排序后的绘制顺序，远 -> 近）
  for (const entry of plan.entries) {
    const anchorX = Math.round(entry.anchorX ?? 0);
    const sortY = Math.round(entry.sortY ?? 0);
    const color =
      entry.tier !== 0
        ? colors.debugSortAttach
        : entry.kind === "actor"
          ? colors.debugSortActor
          : entry.kind === "pillar"
            ? colors.debugSortPillar
            : colors.debugSortWorld;
    rect(ctx, anchorX - 5, sortY, 11, 1, color);
    rect(ctx, anchorX - 5, sortY - 1, 1, 3, color);
    rect(ctx, anchorX + 5, sortY - 1, 1, 3, color);
  }
}

/** 调试图例（预览页 DOM 用，颜色与叠层一致）。 */
export const DEBUG_LEGEND = Object.freeze([
  { color: SCENE_COLORS.debugFoot, label: "脚点 / 地面接触点" },
  { color: SCENE_COLORS.debugHand, label: "手部挂点 resolveAnchor(actor,'hand',t)" },
  { color: SCENE_COLORS.debugHit, label: "命中挂点 resolveAnchor(actor,'hit',t)" },
  { color: SCENE_COLORS.debugProjection, label: "飞行项地面投影（world 项 groundPoint）" },
  { color: SCENE_COLORS.debugSortActor, label: "排序锚点 · 角色" },
  { color: SCENE_COLORS.debugSortPillar, label: "排序锚点 · 石柱" },
  { color: SCENE_COLORS.debugSortWorld, label: "排序锚点 · 普通 world 项" },
  { color: SCENE_COLORS.debugSortAttach, label: "排序锚点 · 贴身层（以角色为基准）" },
]);

/** 供夹具/测试复用的世界->屏幕工具（同一投影）。 */
export function groundPointScreen(point) {
  return projectGround(point);
}