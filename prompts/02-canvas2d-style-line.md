# 任务：为 code-fx 做 Canvas2D 卡通风格线 spike（第二风格线）

你是 code-fx 项目的开发 agent。工作区：`E:\AIProject\code-fx`（Windows / PowerShell 5.1 / Node v24 在 PATH）。

## 0. 先读这些（必须）

1. `AGENTS.md`：项目强制规则（改动前 fetch/pull，改动后 commit + push；不强推 main）。
2. `README.md`、`docs/06-effect-asset-expansion.md`（重点 §3：非像素风格可行性实验结论；§5 决策：**双线并行、卡通线启动、写实搁置、act 后置、序列帧只留档**）。
3. `docs/07-vfx-reference-projects.md`：参考项目（pixi/phaser/tsparticles/three 等只借鉴思路；GPL/AGPL 只参考不抄代码）。

## 1. 现状与本次目标

已有实验结论（docs/06 §3，可复现思路）：Canvas2D 画一张「渐变斩击 + 加色光晕 + 火星 + 冲击环」的卡通风特效，单文件 494 行、**JS 提交 0.37–0.41ms/帧**、60fps 富余，质量约为商用 2D 技能特效的简化版。本次目标不是再写一个 demo，而是**把卡通风落成一条可持续的风格线 spike**：

- 一个零依赖的 Canvas2D 小渲染器（可作者化、可换色、确定性可 seek）；
- 一个完整的卡通技能特效（作为第一条样板资产）；
- 与像素版同屏对比，用来判断「是否正式立项第二条风格线」。

## 2. 并行冲突约定（重要）

另一个会话正在并行开发 `runtime/**`（HTML 运行时，`feat/html-runtime` 分支）。你必须：

- 从最新 `origin/main` 创建并切换到分支 **`feat/canvas2d-style-line`**。
- **只写**：`style/canvas2d/**`、`docs/09-canvas2d-style-line.md`（新建）。
- **不要改**：`README.md`、`docs/06-effect-asset-expansion.md`、`gallery/`、`fx/`、`runtime/**`、`work/pixelfx-sandbox/src/core`。
- 完成后 push 自己的分支（`git push -u origin feat/canvas2d-style-line`），**不要合并 main**。
- 最终回复：分支名、commit hash、文件清单、性能数据、截图路径、结论（是否建议立项）。

## 3. 交付物（全部零依赖，不 npm install）

### 3.1 `style/canvas2d/renderer.js` —— 小渲染器

要求（保持小而清晰，目标 300–500 行）：

- 画布管理：DPR/缩放、`imageSmoothingEnabled` 可配；
- 混合模式：normal + additive（`ctx.globalCompositeOperation = "lighter"`）；
- 常用图元封装：贝塞尔笔触（可沿曲线变宽/变色）、径向渐变光晕、发光描边（多层 additive 描边，`shadowBlur` 可选）、粒子系统（位置/速度/寿命/颜色曲线）、屏幕闪光/震动；
- 确定性 RNG（mulberry32 或等价）与时间驱动接口：`create(o)` → `{ draw(ctx, t, opts) }`（纯函数、可 seek）；
- 调色板：main + accent 两套 ramp（hex 数组），运行时换色；
- 帧耗时统计（最近 N 帧均值）。

### 3.2 `style/canvas2d/effects/ember-slash.js` —— 卡通风技能特效样板

- 一个完整的「剑光斩击」技能：起手蓄势 → 弧形剑光（渐变+亮边）→ 命中闪光/冲击环 → 火星与余烬飘散；
- 时长 1.2–1.6s、60fps 可播放、一次性（也支持循环预览）；
- 参数：`palette`（主色 ramp）、`accent`（强调色 ramp）、`seed`；确定性；可 seek 到任意 t；
- 代码量 250–500 行，注释写清阶段与参数含义（作为后续批量生产的模板）。

### 3.3 `style/canvas2d/demo.html` —— 演示 + 自检页

- 单页演示：卡通特效播放；控件含 3 套 palette、seed 重掷、play/pause、时间滑杆（seek）、循环开关；
- **像素 vs 卡通并排**：左侧画一个 pixelfx 像素特效（例如 `melee/sword-slash` 或 `moves/thousand-swords`），右侧画卡通版。
  - 像素侧不要在浏览器依赖 `work/` 沙箱：把需要的 core 文件复制到 `style/canvas2d/pixel-core/`（保留 MIT 头、在文档注明来源），再 import 它 + 直接 import `../../fx/...` 的特效。
- 页面显示：两者的 `draw+composite` ms/帧、fps、canvas 尺寸；捕获并显示 JS 错误（红字），保证截图可证明无报错；
- 页面内做自检并把结果打在页面上（可截图证明）：同 seed/t 两帧一致、换 palette 输出不同、t 超出 duration 为空（适用于卡通特效）。

### 3.4 `style/canvas2d/serve.mjs` —— 静态服务器

- `node style/canvas2d/serve.mjs [port=8124]`，服务**仓库根目录**（这样 demo 能 import `../../fx/...` 与 `./pixel-core/...`）。40 行内，零依赖。

### 3.5 `style/canvas2d/shots/` —— 证据截图

至少 4 张，压缩到每张 < 500KB：

1. 卡通特效：蓄势/斩击瞬间；
2. 卡通特效：冲击+火星；
3. 卡通特效：另一套 palette（证明换色）；
4. 像素版 vs 卡通版并排对比图（同一时刻，最能说明两种风格差异）。

用无头 Chrome 截图（示例）：

```powershell
$chrome = 'C:\Program Files\Google\Chrome\Application\chrome.exe'
& $chrome --headless=new --disable-gpu --hide-scrollbars --user-data-dir=$env:TEMP\cr-canvas2d --window-size=1600,900 --virtual-time-budget=5000 --screenshot="$PWD\style\canvas2d\shots\01-slash.png" "http://127.0.0.1:8124/style/canvas2d/demo.html?t=0.47"
```

并**用 read_image 亲眼确认**截图非空白、画面完整。

### 3.6 `style/canvas2d/README.md` + `docs/09-canvas2d-style-line.md`

- README：怎么跑（serve + 打开 demo）、renderer API、特效参数、截图、性能数据；
- docs/09：技术方案（为什么 Canvas2D 而不是超采样/WebGL）、与像素管线的对比表（画质/性能/工具/复用/风险）、局限（`shadowBlur` 移动端慢、无 per-pixel bloom、无自动验收）、若立项的下一步（渲染器完善、特效库与模板、游戏接入、机器验收工具）、以及与 `runtime/`（像素线）如何共存。

### 3.7 可选：`style/canvas2d/notes.md`

记录 2–3 条「做卡通特效比像素特效更贵/更便宜的地方」，给后续产能评估用（真实感受，不要空话）。

## 4. 验收（缺一不可，最终回复贴证据）

1. demo 页在 Chrome 里正常播放；截图 4 张（read_image 验证过）。
2. 性能：卡通特效 960×540 单帧 `draw` ≤ 2ms（目标；贴页面实测数据）；像素/卡通并排时整页仍 60fps 可跑（贴 rAF/ms 数据）。
3. 换色：3 套 palette 截图对比；seed 不同输出不同（页面自检显示 PASS）。
4. 像素 vs 卡通并排对比图（同一时刻）。
5. 页面无 JS 错误（截图里可见错误区域为空/绿色 PASS）。
6. 分支 push 成功（贴 commit hash 与 push 输出）。

## 5. 硬性约束

- 零依赖：不 `npm install`、不引 pixi/three 等第三方库（只可借鉴思路）。
- 不改 `README.md` / `docs/06` / `gallery/` / `fx/` / `runtime/` / 沙箱 core；不要提交 `work/` 产物。
- 不合并 main、不强推。
- 动作/角色表演（act 层）不做，只做单特效。
- PowerShell 5.1 注意：npm 用 `.cmd`；命令行避免复杂 JSON 引号（写脚本文件/NODE_OPTIONS 替代）。
- 网络抖动时：`git -c http.proxy=http://127.0.0.1:11047 push ...`（本机代理）。

完成后用中文回复：分支名、commit、文件清单、性能数据、截图路径、结论（是否建议立项第二条风格线 + 理由）、下一步建议。