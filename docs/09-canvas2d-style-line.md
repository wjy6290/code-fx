# 09 · Canvas2D 卡通风格线：技术方案与立项建议

> **任务**：把 [docs/06 §3 路线 B](../../docs/06-effect-asset-expansion.md)（Canvas2D 矢量卡通 PoC）落成一条**可持续的第二风格线 spike**，用实物判断「是否正式立项」。
> **交付**：`style/canvas2d/`——零依赖渲染器 + 1 个完整卡通技能特效 + 像素/卡通同屏对照 demo + 自检 + 证据截图。
> **日期**：2026-12-02 · **分支**：`feat/canvas2d-style-line`（不合并 main）

---

## 0. 结论（TL;DR）

**建议立项**，定位为「**卡通技能特效**线」，与像素线**并行、不替换**。理由：

1. **质量**：同一套纯代码生成能力下，Canvas2D 版已经能读出「起手 → 斩击 → 命中冲击 → 余烬」的完整表演，接近商用 2D 技能特效的简化版（见 [`shots/02-slash.png`](../style/canvas2d/shots/02-slash.png)、[`shots/03-impact.jpg`](../style/canvas2d/shots/03-impact.jpg)）；这是 1x 像素内核（整数网格/无 AA/抖动 alpha/离散 ramp）在结构上做不出来的。
2. **性能**：960×540 单帧 JS draw **0.26–0.30 ms**（紧循环 150 帧、含背景），约为 60fps 预算的 1.7%；像素/卡通同屏时整页 rAF 在 headless 不锁帧下 ~240fps，正常浏览器 vsync 锁 60fps，余量充足。
3. **工程成本**：渲染器 498 行、样板特效 405 行、demo 561 行，**零依赖、无构建、无第三方库**；换色/换 seed/seek/循环预览全部实测通过。
4. **代价与风险明确**：美术调参是主要成本；`shadowBlur` 移动端是慢路径；**没有现成的机器美术验收**（必须新建），这是立项前最该补的一块。

建议的立项方式：**先补验收工具 + 3–5 个同线样板，再谈批量生产**；不急于扩到 20+ 个。

---

## 1. 背景：为什么需要第二风格线

[docs/06 §3](../../docs/06-effect-asset-expansion.md) 已给出三条非像素路线的实测结论：

| 路线 | 实测 | 结论 |
|---|---|---|
| A 超采样 HD | k=3 时单特效 7.85ms/帧，是「更柔的像素」 | 正解是离线烘焙，不是第二风格线 |
| **B Canvas2D 卡通** | PoC 960×540 单帧 0.37–0.41ms；质量接近商用 2D 技能的简化版 | **性价比最高，先做这条** |
| C WebGL2 写实 | GPU 0.06–0.50ms 但工程 1–2 周起、与现有工具链不兼容 | 搁置（2026-12-02 决策） |

[docs/06 §5](../../docs/06-effect-asset-expansion.md) 的决策是「双线并行、卡通线启动、写实搁置、act 后置、序列帧只留档」。
本次 spike 就是把第 2 条从 PoC 变成**可按同一方法论继续生产的风格线**：不是再写一个 demo，而是定契约、拆模块、补自检、留证据。

---

## 2. 技术方案

### 2.1 为什么是 Canvas2D（而不是超采样/WebGL）

| 维度 | 1x 像素内核 | 超采样 A | **Canvas2D B** | WebGL2 C |
|---|---|---|---|---|
| 连续色调 / AA | 无 | 无（色板命中率不变） | **原生** | 原生 |
| 光 | 整数像素 additive buffer | 像素光变柔 | **多层加色描边 + 径向渐变** | per-pixel bloom |
| 每帧成本 | ~0.5ms @320×216 | k=3 约 7.9ms | **~0.3ms @960×540** | GPU 0.06–0.5ms |
| 依赖 | 零 | 零 | **零**（浏览器自带 API） | 零（但框架/工具自建） |
| 与现有像素代码复用 | — | 高（同 fx） | 低（新渲染层） | 低 |
| 与现有验收工具复用 | — | 高 | **低（需新建）** | 低（需新建） |
| 移动端 | 好 | 差 | **中**（shadowBlur 慢） | 未知（未测） |
| 适合的风格 | 像素 | HD 像素 | **精致卡通 / 2D 技能** | 写实 |

选 B 的本质：**「纯代码生成 + 确定性 seed + 参数化换色」的哲学不变，只换渲染层**。A/C 在本次目标（第二风格、快速出可评审实物）上性价比都不如 B。

### 2.2 分层与文件职责

```
style/canvas2d/
├─ renderer.js            零依赖渲染器（498 行）：画布/DPR/混合/图元/粒子/palette/统计
├─ effects/ember-slash.js 样板特效（405 行）：时间轴编排 + 只依赖 renderer 的纯函数 draw
├─ demo.html              演示 + 自检 + 像素并排（561 行，单页 ES module）
├─ serve.mjs              静态服务器（36 行，服务仓库根目录）
├─ pixel-core/            pixelfx core 的只读副本（MIT）—— 让浏览器不依赖 gitignored 的 work/ 沙箱
└─ shots/                 6 张证据截图（每张 <500KB）
```

**关键边界**：renderer 不知道「剑光」是什么；effect 不知道 canvas 多大（用 `r.w/r.h` 等比适配）；demo 负责背景、控件、统计与自检。
这样新增特效只写 `effects/<name>.js`，主题色只换 ramp，不需要动渲染器。

### 2.3 确定性契约（与像素线一致的核心资产）

```js
// 特效模块
export const meta = { duration, fps, marks, options: { palette, accent, seed } };
export function create(o) {
  // 创建期：seed/palette 一次性展开为几何 + 粒子表（这里可用 mulberry32 随机）
  return { duration, draw(r, t) { /* 绘制期：只读 t，不写任何跨帧状态 */ } };
}
```

四条硬约定：

1. **纯函数**：同 `(palette, accent, seed, t)` → 同构图；任意 seek 与逐帧播放一致。
2. **出生时间显式**：粒子/冲击的绘制都传 `born`（例如命中 0.46s），而不是「上一帧的 t」，保证 seek 可复现。
3. **超时长即空**：`t < 0 || t >= duration` 时 `draw` 直接返回；页面自检会验证这条契约。
4. **换色只换数据**：特效只从 `main`/`accent` 两条 hex ramp 取色；换 palette 重建实例即可，代码零改动。

> 注意：浏览器光栅化（尤其 GPU 路径）会有 1–7/255 级抗锯齿噪声，**逐字节相等不可靠**。
> 自检因此改为「差异像素占比 + 最大通道差」阈值判定（本项目 32400 px 中 1–6 px、最大 2–7/255 视为 PASS）。

### 2.4 渲染图元（这次真正被复用起来的部分）

- **贝塞尔 ribbon**：`ribbonPath(curve, u0, u1, width(u))` 生成「沿曲线变宽」的多边形——斩击月牙、火舌、气刃都靠它；
  再叠「暗描边 → 宽 bloom → 渐变主体 → 白热刃芯」四层，就得到卡通剪影 + 发光。
- **缓存光晕**：同色 64×64 径向渐变贴图只光栅化一次，粒子/光球用 `drawImage` 缩放（这是 0.3ms 的关键）。
- **多层 additive 描边**：`glowStroke` 用 2–3 层递减宽度/递增 alpha 模拟 bloom，`shadowBlur` 只在少量关键帧用。
- **粒子**：创建期预生成（mulberry32），绘制期按 age 闭式求位置（含 drag/gravity/streak/flicker），天然可 seek。
- **冲击环 / 卡通星 / 放射线 / 闪白 / 确定性震动**：命中帧的标准件。
- **3 套 palette + 统计**：`PALETTES.{ember,frost,toxic}` + `r.stats()`（最近 N 帧 avg/p90/max）。

---

## 3. 实测数据（Chrome 160 headless / Windows / 2026-12-02 / dpr=1）

### 3.1 单帧成本

| 场景 | 数值 | 口径 |
|---|---|---|
| 卡通 960×540 单帧 draw（含背景） | **0.26–0.30 ms** | 页面紧循环 bench ×150（每帧 clear） |
| 卡通 effect-only 960×540 | 0.30 ms | 独立 probe（attached canvas，clear each） |
| 同上，关 `shadowBlur` | 0.22–0.25 ms | 说明本特效的大部分光晕不依赖慢路径 |
| 卡通 640×432（并排页） | 0.36–0.41 ms | 页面 rAF 实测（draw+背景） |
| 像素 320×216 draw+composite（并排页） | 1.8–2.1 ms | `composite()` 是 JS 逐像素循环；`putImageData` 仅 0.007ms |
| 像素 update+draw+composite（紧循环） | 1.43 ms | 同上，含无对象更新的空 update |

> 结论：**在浏览器里，像素线每帧比卡通线更贵**（同屏对比时约 2.0ms vs 0.4ms）。
> 原因是像素线要把 `Uint32Array` 双缓冲逐像素 composite 成 RGBA；卡通线交给浏览器光栅器。

### 3.2 帧率

- 并排视图（两条线同时画）整页 rAF：**239.9 fps / 4.2ms 间隔**（headless 不锁帧；正常浏览器 vsync 锁 60）。
- 带 `--disable-gpu` 的软件光栅环境：rAF 47–60fps 波动——这是 headless 合成 960×540 画布的开销，JS draw 仍为 0.3ms；
  不作为「能否 60fps」的判据。截图页里同时给出「紧循环 draw」与「60fps 预算占用」，跨机器应比前者。

### 3.3 页面自检（截图可证）

`● 无 JS 错误 · 自检 4/4 PASS`：

| 检查 | 结果 |
|---|---|
| 同 seed / 同 t 两次渲染一致 | PASS（32400 px 中 1–6 px 差异，最大 2–7/255，光栅化噪声） |
| 换 palette 输出不同 | PASS（帧哈希不同且非空） |
| t 超出 duration 输出为空 | PASS（0/32400 px） |
| 换 seed 输出不同 | PASS（帧哈希不同） |

---

## 4. 与像素管线的对比

| 维度 | 像素线（pixelfx + gallery + runtime/） | 卡通线（本 spike） |
|---|---|---|
| 画质语言 | 像素网格、硬边、离散色板、有限光 | 连续曲线、AA、渐变、多层加色发光、卡通剪影 |
| 单帧成本 | ~0.5ms @320×216（浏览器 JS） | ~0.3ms @960×540（浏览器光栅器） |
| 分辨率自由度 | 固定画布，放大即糊（或超采样烘焙） | 任意分辨率/DPR，矢量重绘 |
| 换色 | palette ramp（`fit` 重采样），已成熟 | 同样用 hex ramp，运行时重建即换色 |
| 确定性/seek | 纯函数 + seed（已成熟） | 同契约（本次实测） |
| 自动质检 | `check --strict`、联系表、精灵表逐像素自检（成熟） | **无**；目前只有确定性/换色/空帧自检（本次新建） |
| 工具链 | setup、render、check、sprite-sheets、gallery | 仅 demo + serve；离线联系表/导出工具**待建** |
| 与游戏运行时 | `runtime/`（HTML 运行时，另一会话）直接 import fx | 需要新的 Canvas2D 适配器（宿主画背景 + 调 effect） |
| 引擎移植 | 精灵表/三图烘焙成熟 | 只能运行时跑 JS，或导出序列帧（成本高） |
| 移动端 | 好（纯 JS + 小画布） | 中（shadowBlur 慢；可降级） |
| 主要风险 | 美术上限固定（像素风） | 无机器验收；调参成本；与像素线语言分裂 |

**共存判断**：两条线是**不同的美术语言**，服务不同需求（像素：复古/轻量/大量小特效；卡通：技能演出/主角技/宣传）。
不应试图用同一套参数同时覆盖两种风格；应共用上层契约（effect `create/draw`、palette/seed、duration、marks）与游戏侧调度。

---

## 5. 局限（诚实清单）

1. **没有自动美术验收**：能证明「同输入同输出、换色生效、超时长空」，证明不了「好看、剪影清楚、不糊」。
   像素线的 `check --strict`/联系表/精灵表在卡通线没有等价物；这是立项后第一优先要补的。
2. **shadowBlur 移动端慢**：本 renderer 已把大部分光晕改为缓存渐变贴图，但 `glowStroke`/`ring` 的 blur 层仍是慢路径；
   真机未测。计划提供 `shadow:false` + 低配 profile（已支持开关）。
3. **无 per-pixel bloom / HDR**：发光是多层加色描边「骗」出来的，极端高亮会顶到 255 后丢层次（截图中冲击星核心可见）。
4. **确定性只到「阈值内一致」**：GPU 光栅化的抗锯齿噪声让逐字节比较不可靠；跨机器不能再用哈希当唯一验收。
5. **美术调参是主要成本**：没有离散色板兜底，透明多层叠一个 alpha 就要整帧重看；AI 批量生成后仍需人挑。
6. **未测移动端/不同 GPU/不同浏览器**：只在 Chrome 160 headless（软件 + GPU 两种路径）实测；Safari/Firefox 未测。
7. **和像素线的作者语言不同**：同一特效做两版风格是两份代码，不能共享动画数据（除 `marks` 这类关键时刻约定）。

---

## 6. 若立项：下一步（按优先级）

| 阶段 | 内容 | 验收 |
|---|---|---|
| **P0 验收工具（1–2 天）** | ① 离线**联系表**：node + CDP 渲染 N 帧拼图（复用 `tools/cdp-shot.mjs` 的 CDP 思路）；② **金帧阈值回归**：关键帧 + 差异占比/最大差阈值；③ **性能门**：紧循环 bench ≤1ms @960×540（shadow on）、≤0.7ms（shadow off）；④ 空帧/换色/同 seed 自检进 CI（本次 demo 里已有原型） | 任意新特效一条命令出联系表 + 金帧报告 + 性能数字 |
| **P1 渲染器完善（2–3 天）** | DPR 自适应与 resize、低配 profile（shadow 关闭/粒子上限）、时间轴工具（marks/相位标尺）、更多图元（法阵、闪电、软烟）、离屏缓存策略 | 960×540 单帧 ≤1ms；移动端模拟（4× CPU 降速）可用 |
| **P2 样板库与模板（1 周）** | 按 docs/06 §2.4 地图先做 3–5 个：火球、冰锥/霜爆、雷击、治疗光环、法阵；统一模板 + 参数规范 + 命名规范 | 每个：自检通过 + 联系表评审 + 换 3 套 palette；单帧 ≤1ms |
| **P3 游戏接入（1 周）** | 与 `runtime/`（像素线）并列的 Canvas2D 适配器：背景/合成/调度/暂停/seek/调色板；`<script type=module>` 直接 import effect | 在游戏 demo 里按 id 播放、可换色/换 seed、可暂停/seek |
| **P4 批量生产（视需求）** | 5–8 个/周为一个批次；每批 3–5 个候选交人评审后打磨 | 评审通过率、返工轮次、单帧性能 |

> 关键判断点：**P0 验收工具完成后再决定是否扩产**。没有机器验收，AI 生成的卡通特效无法收敛，这一点和像素线完全一样。

---

## 7. 与 `runtime/`（像素线）如何共存

> `runtime/**` 由另一会话并行开发（`feat/html-runtime`），本 spike **不改动任何 runtime 文件**，分支独立、目录零重叠。

- **目录边界**：卡通线全部在 `style/canvas2d/**`；像素运行时在 `runtime/**`。两者不互相 import。
- **契约共存**：像素线 effect 是 `create(o) → { draw(painter, t), update? }`；卡通线是 `create(o) → { draw(renderer, t) }`。
  上层游戏调度可以统一为「按 id 创建 → 每帧 `draw(ctx, t)`」，由适配器负责把像素缓冲 `putImageData`、把卡通直接画到目标 canvas。
- **共享资产**：`seed`/`palette`（hex ramp）/`duration`/`marks`（关键时刻）/标签体系可以共用；特效 id 建议统一 `<style>/<category>/<name>`。
- **不混用**：同一特效不要一半像素一半卡通；风格由美术决定，运行时只负责播放。
- **像素线不受影响**：本 spike 没有改 `README.md`、`docs/06`、`gallery/`、`fx/`、`runtime/`；`pixel-core/` 只是内核副本，不参与画廊构建。

---

## 8. 验收证据索引

![像素线 vs 卡通线（同一动作时刻）](../style/canvas2d/shots/05-compare.png)

| 验收项 | 证据 |
|---|---|
| demo 在 Chrome 正常播放 | [`shots/01-charge.png`](../style/canvas2d/shots/01-charge.png) … [`shots/06-end-empty.png`](../style/canvas2d/shots/06-end-empty.png)（均为页面实拍）+ 页面右栏自检/错误/性能 |
| 单帧 draw ≤2ms（960×540） | 截图右栏「紧循环 bench ×150 ≈0.26–0.30ms」「60fps 预算占用 ~1.7%」 |
| 像素/卡通并排仍 60fps 可跑 | [`shots/05-compare.png`](../style/canvas2d/shots/05-compare.png)（fps 239.9 headless 不锁帧；draw 0.37 / 1.84ms） |
| 换色 | [`shots/04-frost.png`](../style/canvas2d/shots/04-frost.png)（frost）对比 [`shots/02-slash.png`](../style/canvas2d/shots/02-slash.png)（ember）；自检「换 palette 输出不同 PASS」 |
| seed 不同输出不同 | 自检「换 seed 输出不同 PASS」；页面「换 seed」按钮 |
| 像素 vs 卡通同一时刻 | [`shots/05-compare.png`](../style/canvas2d/shots/05-compare.png)（卡通 0.52s ↔ 像素 1.18s，按命中时刻对齐） |
| 页面无 JS 错误 | 所有截图右栏「JS 错误 0（无）」，顶部 `● 无 JS 错误 · 自检 4/4 PASS` |
| 单次特效契约 | [`shots/06-end-empty.png`](../style/canvas2d/shots/06-end-empty.png)（t=duration，画面为空；自检 0/32400px） |
| 可复现 | `node style/canvas2d/serve.mjs` → 打开 demo；URL 参数可冻结任意 t/palette/seed |

---

## 9. 决策建议

| 问题 | 建议 |
|---|---|
| 是否立项第二风格线（卡通） | **是**（有条件：先做 P0 验收工具，再做 P2 样板库） |
| 与像素线关系 | 并行、不替换；共用上层契约与调色/seed 约定 |
| 写实（WebGL2） | 维持 docs/06 §5 决策：搁置，等明确需求 |
| act 层（角色表演） | 维持后置：本 spike 只做纯特效，未引入角色 |
| 序列帧导出 | 维持「只留档」：卡通线若需导出，先评估离线逐帧渲染成本（矢量重绘，比像素导出贵） |
| 资源归属 | 本分支 `feat/canvas2d-style-line` 独立评审；**不合并 main**，待决策后再定合并顺序 |

---

*相关文档：[`06` 资产池扩充可行性](06-effect-asset-expansion.md) · [`07` 参考项目清单](07-vfx-reference-projects.md) · [`01` 像素内核拆解](01-pixelfx-core-architecture.md) · [`style/canvas2d/README.md`](../style/canvas2d/README.md)*