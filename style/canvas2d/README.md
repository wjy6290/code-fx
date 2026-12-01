# Canvas2D 卡通风格线 spike（第二风格线）

> 结论先行：**技术可行、成本可控，建议立项为第二条风格线**（作为「卡通技能特效」线，与像素线并行、不替换）。
> 证据：1 个样板特效 + 1 个零依赖渲染器 + 像素/卡通同屏对照 + 页面自检 + 性能实测，见下。
> 完整技术方案、与像素管线的对比、局限与下一步见 [`docs/09-canvas2d-style-line.md`](../../docs/09-canvas2d-style-line.md)。

![像素 vs 卡通](shots/05-compare.png)

## 是什么

这是 [docs/06 §3](../../docs/06-effect-asset-expansion.md) 中「路线 B：Canvas2D 矢量卡通」的实验落成一条**可持续风格线**的 spike：

```
style/canvas2d/
├─ renderer.js               零依赖 Canvas2D 小渲染器（498 行）：DPR/平滑/混合/图元/粒子/palette/统计
├─ effects/ember-slash.js    第一条样板特效：剑光斩击「Ember Slash」（405 行，1.45s，60fps 可播放、可 seek）
├─ demo.html                 演示 + 自检 + 像素并排对照页（561 行，单页、无构建）
├─ serve.mjs                 静态服务器（36 行，零依赖，服务仓库根目录）
├─ pixel-core/               像素线内核对 demo 的只读副本（MIT，见该目录 README）
└─ shots/                    证据截图（6 张，每张 < 500KB）
```

没有 npm 依赖、没有构建步骤、没有第三方库；浏览器直接跑 ES module。

## 怎么跑

```bash
node style/canvas2d/serve.mjs          # 默认 8124；也可以用别的端口：node style/canvas2d/serve.mjs 8125
# 打开 http://127.0.0.1:8124/style/canvas2d/demo.html
```

为什么需要服务器：`demo.html` 直接 `import` 仓库里的 `fx/moves/thousand-swords.js` 和 `./pixel-core/`，
`file://` 下 ES module 会被浏览器拦掉。`serve.mjs` 只服务**仓库根目录**（不是本目录），所以路径都成立。

### URL 参数（给截图/复现用）

| 参数 | 作用 | 例子 |
|---|---|---|
| `view` | `solo`（只显示卡通）/ `compare`（只显示像素 vs 卡通）/ 缺省 `full` | `?view=compare` |
| `t` | 冻结在卡通时间轴的某一秒（同时暂停） | `?view=solo&t=0.44` |
| `p` | 冻结在归一化进度（并排对照用） | `?view=compare&p=0.36` |
| `palette` | `ember` / `frost` / `toxic` | `?palette=frost` |
| `seed` | 整数 seed | `?seed=7` |
| `play=0` / `loop=0` | 暂停 / 不循环 | `?play=0&loop=0` |

### 页面控件

3 套 palette（余烬/霜寒/剧毒）、换 seed、播放/暂停、循环开关、时间滑杆（seek）、单看卡通/并排对比/全部三种视图。
页面右侧固定显示：卡通单帧 draw 耗时（avg/p90/max）、紧循环 bench（开/关 shadowBlur）、rAF fps、60fps 预算占用、
**4 项页面自检结果**、**JS 错误列表**（有错会红字并计入顶部状态）。

并排对比的时间不是简单按归一化进度对齐，而是按**关键时刻对齐**：卡通命中 0.46s ↔ 千剑归宗巨剑落地 1.14s
（见 `ember-slash.js` 的 `meta.marks` 与 `thousand-swords.js`），两边才能在同一「动作时刻」比较。

## 截图（均为页面实拍，无后期合成）

| 截图 | 时刻 | 内容 |
|---|---|---|
| ![蓄势](shots/01-charge.png) | t=0.26s | 蓄势：火星螺旋吸入、光球膨胀、强调色弧光旋转 |
| ![斩击](shots/02-slash.png) | t=0.44s | 斩击瞬间：贝塞尔月牙 + 暗描边 + 白热刃芯 + 扫过的亮头 |
| ![冲击](shots/03-impact.jpg) | t=0.56s | 命中：白闪 + 卡通冲击星 + 冲击环 + 放射线 + 火星/余烬 |
| ![换色](shots/04-frost.png) | t=0.44s，frost | 另一套 palette（同一套代码零改动换色） |
| ![对比](shots/05-compare.png) | 卡通 0.52s ↔ 像素 1.18s | 像素线 vs 卡通线，同一动作时刻并排 |
| ![超时长为空](shots/06-end-empty.png) | t=1.45s（=duration） | 单次特效契约：t≥duration 时什么都不画，自检 4/4 PASS、JS 错误 0 |

## 性能（Chrome 160 headless / Windows / 2026-12-02 / dpr=1）

| 项 | 数值 | 说明 |
|---|---|---|
| 卡通 960×540 **单帧 draw**（紧循环 ×150，含背景） | **0.26–0.30 ms** | 页面「紧循环 bench」显示；60fps 预算 16.7ms 的 ~1.7% |
| 同场景 effect-only（无背景） | 0.30 ms | 独立 bench |
| 同场景 **关 shadowBlur** | 0.22–0.25 ms | 本特效里 shadowBlur 只占 ~0.05–0.08ms（大部分光晕用缓存渐变贴图） |
| rAF（headless 不锁帧） | **≈240 fps / 4.2 ms gap** | 正常浏览器 vsync 下锁 60fps；draw 余量约 50× |
| 并排页：卡通 640×432（draw+背景） | 0.36–0.41 ms | 与像素线同屏时 |
| 并排页：像素 320×216（draw+composite） | 1.8–2.1 ms | `composite()` 是 JS 逐像素循环，是像素线的固定成本 |
| 整页 rAF（并排视图） | 239.9 fps（不锁帧） | 两条线同时画仍无压力 |

补充：带 `--disable-gpu` 的软件光栅环境里 rAF 会掉到 47–60fps，这是 headless 合成 960×540 画布的开销，
不是 JS draw（0.3ms 不变）；正常浏览器 vsync 下为 60fps。详见 `docs/09` §4。

## renderer.js API

```js
import { create, createParticles, PALETTES } from "./renderer.js";

const r = create({
  canvas,            // 目标 canvas（缺省新建）
  width: 960, height: 540,   // CSS 尺寸
  dpr: 1,            // 默认 1：截图/性能口径稳定；要清晰可传 devicePixelRatio
  smoothing: true,   // imageSmoothingEnabled
  shadow: true,      // 是否允许 shadowBlur（false = 量移动端慢路径成本）
  alpha: true,       // 画布透明，特效画在透明层上（背景由宿主画）
});
r.resize(960, 540, 1);   // 改尺寸/DPR
r.clear("#07080d");      // 每帧开头：重置变换 + 填背景（null = 清透明）
r.save(); r.translate(x, y); r.rotate(a); r.scale(s); r.restore();
r.blend("add"); r.alpha(0.8); r.setSmoothing(false);

// 颜色 / 渐变
r.rgba("#ffc44a", 0.5);                       // → "rgba(...)"（缓存）
r.grad(x0, y0, x1, y1, [[0, "#ff8a24", 0], [1, "#ffffff", 1]]);
r.radial(x, y, r0, r1, [[0, "#fff0b0", 1], [1, "#2a0d08", 0]]);

// 图元
r.glow(x, y, radius, color, alpha);           // 径向渐变光晕（64×64 缓存贴图，加色用 blend("add")）
r.ribbonPath(curve, u0, u1, widthFn, { inner: 0.55, segments: 26 }); // 沿曲线变宽的月牙/火舌
r.ribbonFill(curve, u0, u1, widthFn, (u) => hex, { segments: 16, inner: 1 }); // 逐段填色：沿曲线变色
r.fill(path, { color | gradient, alpha, blend, blur });
r.stroke(path, { w, color, alpha, cap, blur, blend });   // blur>0 走 shadowBlur
r.glowStroke(path, { width, color, alpha, core, blur }); // 多层 additive 发光描边
r.ring(x, y, radius, { w, color, alpha, squash, blur }); // 冲击环（squash 可压扁成地面椭圆）
r.flash(x, y, radius, stops, { alpha });       // 命中白闪
r.screenFlash(color, alpha);                  // 全屏闪（只用于屏幕空间）
r.shake(t, at, amp, { decay, freq });          // 确定性震动 [dx,dy]
r.line(x0, y0, x1, y1);                        // 直线 Path2D
r.path(points, close);                         // 点列 → Path2D
r.sample(fn); r.push(ms); r.stats();           // 最近 N 帧 avg/p90/max（N=statsWindow, 默认 120）
```

粒子（创建期一次预生成、绘制期按 age 求闭式位置，因此可 seek）：

```js
const sparks = createParticles({
  count: 120, seed: seed + 101,
  at: { x: -78, y: 52 }, spread: 8,
  angle: [-Math.PI * 0.99, -Math.PI * 0.01], speed: [130, 640],
  gravity: 760, drag: 1.6,
  life: [0.36, 1.05], delay: [0, 0.035],
  size: [2.4, 9.5], sizeEnd: 0.16,
  colors: ["#ffc44a", "#ffffff"],   // 离散色：复用光晕贴图
  streak: 0.04, flicker: 0.5, alpha: 1,
});
sparks.draw(r, t, bornTime, { gain: endFade });  // bornTime = 这一批的出生时刻
```

调色板：`PALETTES.ember / frost / toxic = { label, main: hex[8], accent: hex[6], bg: hex[3] }`；
特效只从 `main`/`accent` 取色，换 palette 时重建特效即可，代码零改动。

## 特效契约（`effects/ember-slash.js`）

```js
export const meta = {
  name, desc, tags, size: [960, 540], duration: 1.45, fps: 60, loop: false,
  marks: { chargeEnd: 0.3, impact: 0.46 },   // 关键时刻，供跨风格线同步
  options: { palette, accent, seed },
};
export function create(o = {}) {
  // 一次性把 seed/palette 展开成几何 + 粒子表（确定性）；这里可以随机，draw 里不行
  return { duration, draw(r, t) { /* 只用 t；t<0 或 t>=duration 直接 return */ } };
}
```

参数：`palette`（主色 ramp，hex 数组）、`accent`（强调色 ramp）、`seed`（整数）、`duration`（可选，改总时长会按比例缩放内部时间轴）。
时间轴：0–0.30 蓄势 → 0.30–0.46 扫击 → 0.46 命中 → 0.46–1.24 冲击/余烬 → 1.24–1.45 淡出。
`draw` 不持有跨帧状态，任意 seek 与逐帧播放一致。

## 页面自检（4 项，结果直接上屏）

| 检查 | 判定 |
|---|---|
| 同 seed / 同 t 两次渲染一致 | 允许 1–6/32400 像素、≤16/255 的浏览器光栅化噪声（GPU 路径下逐字节相等不可靠），超出即 FAIL |
| 换 palette 输出不同 | 帧哈希不同且非空 |
| t 超出 duration 输出为空 | 非空像素数 = 0 |
| 换 seed 输出不同 | 帧哈希不同 |

截图里可见 `● 无 JS 错误 · 自检 4/4 PASS`；有 JS 异常会红字列出并计入顶部状态。

## 已知局限

- **无自动美术验收**：像素线有 `check --strict`/联系表/精灵表逐像素自检；卡通线目前只有确定性/换色/空帧自检，**好不好看仍需人看截图**。
- **shadowBlur 是慢路径**（移动端尤其）；本 renderer 已把大部分光晕换成缓存渐变贴图，且可 `shadow:false` 一键降级，但复杂场景仍需逐机型测。
- 无 per-pixel bloom / 真正 HDR；发光靠多层加色描边叠出来。
- 逐字节确定性受浏览器光栅化影响（GPU 路径有 1–7/255 级差异），只能做到「同输入同构图 + 阈值内一致」。
- 美术调参是主要成本：透明多层叠加没有离散色板兜底，改一个 alpha 要整帧重看。

## 许可与来源

- 本目录代码 MIT（与仓库一致）。
- `pixel-core/` 是 [patch-gg/pixelfx](https://github.com/patch-gg/pixelfx) 的 MIT 内核副本（版本与改动见该目录 README），仅为 demo 并排对照。
- 参考项目只借鉴思路、未引入任何第三方依赖（见 [`docs/07`](../../docs/07-vfx-reference-projects.md)）。