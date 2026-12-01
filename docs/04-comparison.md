# 04 · 纯代码像素特效：横向技术路线对比

> 调研日期：2026-12-01 ｜ 范围：pixelfx 及 6 条替代路线 ｜ 视角：code-fx 研究选型
>
> **证据等级**：✅ 已核实（本机抓取/本地源码计数） ｜ ◐ 推断（由已核实事实推导） ｜ ○ 未核实（无法访问或未逐条核对条文）
>
> **取证环境限制（影响结论可信度，先说明）**：
> 1. `https://www.spritefusion.com/*` 在本机 **DNS 可解析但 TCP 连接超时**，因此 B 路线的一手材料取自 Internet Archive 快照：
>    [VFX 页（2026-10-28）](https://web.archive.org/web/20261028180545/https://www.spritefusion.com/pixel-art-vfx)、
>    [同名博文（2026-10-29）](http://web.archive.org/web/20261029191042/https://www.spritefusion.com/blog/how-to-make-good-pixel-art-effects-with-claude)。
>    线上页面若有改版，本文不覆盖。
> 2. GitHub API 返回 403（限流），star/license 统计改用 shields.io JSON，仓库内容用 `raw.githubusercontent.com` 与 HTML 页面。
> 3. 本地一手证据为 `references/pixelfx` 全量源码 + `docs/AUTHORING.md` + `skills/pixelfx/SKILL.md`。

---

## 0. 结论速览

1. **路线 A（pixelfx）目前是"纯代码像素特效"这一细分里最完整的一档**：244 个特效、21 个分类、15 个 core 文件 / 2541 行、以及一套 `render → 看 contact sheet → 修 → check` 的作者闭环。它的稀缺性不在"像素特效"，而在**把特效变成可参数化、可确定性重放、可导出、可被 agent 审核的工程对象**（✅ 本地计数）。
2. **路线 B（Sprite Fusion / Hugo Duprez）是品味与代码基准，不是可复用的库工程**：25 个 MIT 特效以**站点内嵌的单文件 TypeScript + 每特效 recipe/prompt + MCP** 形式发布，**未找到收录这 25 个特效的独立开源仓库**（✅ 归档页 + 其 GitHub 公开仓库列表）。它对 pixelfx 的价值是"质量 bar + sim 层代码来源"。
3. **路线 C（Hollow Crown）是"代码演出 + 烘焙"的混合范式，不是特效库**：MIT、23★、Unity 6 + Canvas 2D 原型、Claude Code 全程生成；pixelfx 只借了它的**演出时序手法**（12fps 姿态步进 / hit-stop / 震动 / 弹性草靶），不是代码库（✅ NOTICE.md + act.js 头注释 + 实现）。
4. **单纯的 shader 路线（D1）在"1px 控制 + 确定性"上最强，但作者成本与 agent 友好度最差**；**引擎粒子（D2）成熟度最高但把美术风格和引擎一起锁死**；**骨骼/帧动画（D3）品质上限最高但必须有人工美术资产**。
5. 对 code-fx 的判断：**要自研的不是"渲染器"，而是"契约 + 工具链"**。MVP 内核 ~1.1–1.3k 行（frame/composite + painter + rng/noise + palette + 粒子子集），演出层（act/rig）可以后置；没有 `check` 与 `render` 这类质量门，AI 生成的特效无法收敛（详见 §7）。

---

## 1. 路线 A — pixelfx（本仓库 / 对照组）

### 它是什么

纯 JS/ESM 的像素特效库：每个特效是 `src/fx/<category>/<name>.js` 一个文件，**无图片素材、运行时零依赖**，向两块缓冲区绘制——`color`（不透明 / 抖动 / 真半透明像素）与 `light`（叠加光）。特效分两类：**纯函数型**（`draw(p, t, o)`，帧只由时间决定，循环无缝）与**模拟型**（`create(o)`，以 120Hz 固定步长步进粒子/碎片/光），全部随机数来自 seed。另有 `act` 演出层（角色起手/命中冻结/收招）、`moves` 动作编排、调色板 ramp 换色、精灵表导出。

### 代表实现与链接

- 仓库：[patch-gg/pixelfx](https://github.com/patch-gg/pixelfx) ✅ ｜ 画廊：[patch-gg.github.io/pixelfx](https://patch-gg.github.io/pixelfx/) ✅ ｜ 约 **10k star**（[shields](https://img.shields.io/github/stars/patch-gg/pixelfx.json) ✅）
- 许可证 **MIT**（[LICENSE](references/pixelfx/LICENSE)、`package.json` 中 `"license": "MIT"` ✅；著作权行为 Patch + Hugo Duprez）
- 本地源码统计（✅ 实测）：
  | 指标 | 数值 |
  |---|---|
  | 特效文件（`export const meta`） | **244** |
  | 分类（`src/fx/categories.js`） | 21 |
  | 纯函数型 / 模拟型 / 编排型（moves） | 112 / 120 / 12 |
  | 带 `export const act` 的特效 | 73（README 称 61 个带角色 + 12 个 moves） |
  | `src/core` | 15 文件 / **2541 行** |
  | `src/fx/**/_lib.js` | 20 文件 / 4967 行 |
  | `tools/` | 12 文件 / 679 行 |

### 优点

- **帧契约极简且与 B 同构**：`{ w, h, ox, oy, color, light }`，color/light 均为 `Uint32Array`（[fx.js:12-14](references/pixelfx/src/core/fx.js)），与 Sprite Fusion 的帧格式一致，因此两个库可以画进同一帧（✅ README「how it works」+ fx.js 注释）。
- **确定性可复现**：所有随机来自 `Rng(seed)`；`core` 与 `fx` 中 **`Math.random` 出现次数 = 0**（✅ grep）；模拟以 120Hz 或更细粒度步进，与宿主帧率解耦（[fx.js:66-68](references/pixelfx/src/core/fx.js)）。
- **参数化不是补丁而是机制**：任意 palette 为暗→亮 ramp，`fit(o.palette, n)` 重采样到固定步数，换色不改代码（[color.js:34-44](references/pixelfx/src/core/color.js)）；`seed / flip / angle / light / size` 为保留项。
- **像素风味有硬机制**：4×4 有序 Bayer 阈值抖动（[painter.js:9-10](references/pixelfx/src/core/painter.js)），ramp 取步而不混色（"pixel art picks a color, it doesn't fade between two"）。
- **可移植**：`core` 不调用 DOM / canvas / `window`（✅ grep 仅见颜色注释提到 `ImageData` 字节序），因此同一份代码可在浏览器、Node 渲染器、导出工具中跑。
- **落地路径双轨**：canvas 直跑（`createFx` / `createAct`）或 `node tools/render.mjs <id> --sheet` 导出透明 PNG 网格 + Aseprite 风格 JSON（含 `meta.pixelfx` 的 fps/loop/pivot）。
- **质量可机器验收**：`tools/check.mjs` 覆盖画布溢出、一次性特效没画干净、循环接缝、未播种随机、慢帧，以及 act 的键序/未知姿态字段/手部瞬移（✅ 源码注释）；作者预算「< 2 ms/帧」（[AUTHORING.md](references/pixelfx/docs/AUTHORING.md) 第 196 行）。
- **AI/Agent 友好**：`skills/pixelfx/SKILL.md`（158 行）+ Claude Code 插件市场清单，把「找现成特效 → 换 options → 新建 → 渲染 → 判断 → check」写成可执行流程。

### 缺点

- **CPU 光栅**：粒子量大或画布大时是单线程瓶颈；`< 2 ms/帧` 是对 320×180 级画布成立的经验值，不是硬保证（◐ 推断）。
- **只对"像素风 + 2D 画布"友好**：3D 场景内嵌、需要深度/后处理的场合不适用。
- **演出层是自研角色骨架**：`rig.js`(503) + `actor.js`(110) + `poses.js`(23) + `act.js`(474) 共约 1110 行，只为"替身小人"服务；接入真实角色只能消费 `actTiming` 的时序数据（✅ act.js:451-463 提供 `actTiming`）。
- **无运行时 UI/编辑器**：调参靠 CLI + 重渲染，对不写代码的美术不友好。

### 与 pixelfx 的关系

它就是本文的基准与对照组；其余路线都以「能否替代 / 补齐 pixelfx 的某个缺口」来评价。

---

## 2. 路线 B — Sprite Fusion / Hugo Duprez 的开源像素 VFX

### 它是什么

Hugo Duprez 在 Sprite Fusion 站点上发布的 **25 个开源像素特效**（爆炸、弹着、刀光、枪口焰、血、冲刺/闪现、火、雷、冰、毒、能量、护盾、黑洞、圣光、治疗、强化、拾取、闪星、雨、雪、雾、余烬、萤火、落叶、气泡），每个是**一个无依赖的 TypeScript 文件**，在游戏运行时绘制像素与粒子；配套**每特效的 recipe/prompt** 与 **Sprite Fusion MCP server**，供 Claude Code / Codex 等 agent 直接取用。Hugo 同时是 pixelfx 明确声明的**审美与代码基准**（[README](references/pixelfx/README.md) 第 22-26 行、[AUTHORING.md](references/pixelfx/docs/AUTHORING.md) 第 7-11 行）。

### 代表实现与链接（✅ 均来自归档快照）

- VFX 库页：[spritefusion.com/pixel-art-vfx](https://www.spritefusion.com/pixel-art-vfx)（线上不可达，见文首说明；引用快照 [web.archive.org/…/20261028180545](https://web.archive.org/web/20261028180545/https://www.spritefusion.com/pixel-art-vfx)）
- 方法论文：[How to make (good) pixel art effects with Claude](https://www.spritefusion.com/blog/how-to-make-good-pixel-art-effects-with-claude)（作者 Hugo，2026-10-28；快照 [web.archive.org/…/20261029191042](http://web.archive.org/web/20261029191042/https://www.spritefusion.com/blog/how-to-make-good-pixel-art-effects-with-claude)）
- 许可证：页面 FAQ 原文——**"Yes. They're open source under the MIT license: use them in free and commercial games, and change them as much as you want."** ✅
- 交付形态：页面内每个特效有 **"Download code"**，FAQ 提到可 **下载单个特效的 ZIP** 交给 agent；MCP 一键接入：`claude mcp add --transport http spritefusion https://www.spritefusion.com/mcp` ✅
- 作者 GitHub：[github.com/Hugo-Dz](https://github.com/Hugo-Dz) ✅

### 关于「有没有独立仓库」的结论（重点核实项）

**结论：未找到收录这 25 个 VFX 的独立开源仓库；它们以站点内嵌代码（单文件 TS + recipe）形式发布，MIT 授权，并由站点/MCP/ZIP 交付。** 证据链：

1. 归档的 VFX 页面上**唯一的 GitHub 链接**是 [Hugo-Dz/spritefusion-pixel-snapper](https://github.com/Hugo-Dz/spritefusion-pixel-snapper)（像素吸附工具），不是特效库 ✅；
2. 逐条核对 `github.com/Hugo-Dz?tab=repositories` 的公开仓库列表（本次抓到 30 个），**没有**收录 25 个特效的仓库；与 Sprite Fusion 相关的仅有产品工具/插件：
   - [spritefusion-unity](https://github.com/Hugo-Dz/spritefusion-unity) —— Unity 编辑器插件（连账号、prompt 生成 sprite），**MIT、4★**，README 自述是「AI 像素美术生成器的原生插件」✅
   - [spritefusion-godot](https://github.com/Hugo-Dz/spritefusion-godot) —— Godot 4.x 插件，**MIT、11★** ✅
   - `spritefusion-pixel-snapper` / `spritefusion-palette-snapper` / `spritefusion-sprite-normals` / `bevy_spritefusion`（编辑/工具类）✅
   - ⚠️ 容易误认：上面两个引擎插件**不是** VFX 移植，是"生成 sprite"的编辑器集成；VFX 的引擎落地方式按 FAQ 是「让你的 agent 把 TS 文件移植过去」。
3. **不排除**存在私有/未公开仓库；25 个 `.ts` 的具体源码本次**未抓取**（站点不可达），"单文件 TS" 依据 FAQ 原文与页面数据 ✓。

### 优点

- **品味天花板**：线与光而非色块、体积感烟雾、分阶段编排——这是 pixelfx 直接对标的 bar（✅ AUTHORING「the bar」十条）。
- **作者成本极低**：每特效自带 recipe（timings/layers/colors 的解释），agent 读 recipe + 源码即可改造。
- **分发即文档**：页面把「是什么 / 何时用 / 让 agent 怎么问 / 一行调用」写在一起，是 AI 时代的产品形态。
- **MIT + 明确商用**：无商业限制（✅ FAQ 原文）。

### 缺点

- **数量少（25 个）**：覆盖面是"游戏常用"，不是"家具齐全"；pixelfx 的 244 个正是对它的规模补位。
- **不是可安装的库**：无 npm 包、无版本号、无 CI、无 `check` 工具；每个特效是否仍兼容要靠人工。
- **站点依赖**：本项目实测该域名不可达（◐ 可能是网络/地域/站点状态；不代表普遍不可用），而代码本体没有 GitHub 镜像——**单点可用性风险**。
- **无精灵表**：FAQ 明确「它们以代码形式提供，不是图片；需要 sheet 就让 agent 烘焙」→ 对不支持运行时绘制的引擎多一道工序。
- **无内置确定性承诺**：文档未见 seed/固定步长约定（◐ 其 sim 代码风格被 pixelfx `sim.js` 继承，pixelfx 侧才把"seed 化 + 120Hz"写成契约）。

### 与 pixelfx 的关系

- **代码来源**：pixelfx `src/core/sim.js` 与"文件头声明了出处的特效"改编自 Hugo 的 MIT 效果；`NOTICE.md` 明确署名 ✅。
- **坐标换算约定**：Hugo 的代码用 world unit（2 unit = 1 px），pixelfx 侧注明「速度、距离、重力减半」（✅ AUTHORING 第 147 行）——这是跨库移植的真实摩擦点。
- **定位差异**：B 是"25 个好到能当基准的特效"，A 是"244 个 + 工具链 + 契约"的库化尝试（✅ A 的 README 自述 "our take on the idea at library scale"）。

---

## 3. 路线 C — Hollow Crown（代码演出 + 烘焙的混合范式）

### 它是什么

[rehan-remade/hollow-crown](https://github.com/rehan-remade/hollow-crown) 是一个 **MapleStory 风格、Kingdom Two Crowns 世界观的像素 RPG**：浏览器可直接玩（WebGL 构建）+ Windows 版；技术上是 **Unity 6 / C#（原生 192×108 → 320×180）** + **Canvas 2D 原型**：`prototype/` 里 6 个独立 HTML「技能循环」，每个技能击中一个**会反应的草靶**，带 hitstop、逐行剪切抖动、堆叠伤害数字、技能喊话、背景压暗；再由无头 Chrome 把原型逐帧烘焙成 sprite sheet + atlas，交给 Unity 播放。**全程由 Claude Code 生成**（美术、音效、bake 管线、Unity 工程）。

### 代表实现与链接

- 仓库：[github.com/rehan-remade/hollow-crown](https://github.com/rehan-remade/hollow-crown) ✅ ｜ 在线版 [rehan-remade.github.io/hollow-crown](https://rehan-remade.github.io/hollow-crown/) ✅
- 许可证：**MIT**，`Copyright (c) 2026 rehan-remade`（[LICENSE](https://raw.githubusercontent.com/rehan-remade/hollow-crown/main/LICENSE) ✅；[shields](https://img.shields.io/github/license/rehan-remade/hollow-crown.json) ✅）｜ **23★**（[shields](https://img.shields.io/github/stars/rehan-remade/hollow-crown.json) ✅）
- README 一手材料：6 个 `prototype/NN-skill.html`；"Every loop has hitstop, per-row shear wobble on the dummy, stacked damage numbers, skill callouts and a screen that darkens while the effects stay bright"；"The prototype is the source of truth"（✅ raw README）

### pixelfx 具体借鉴了什么（逐条对得上）

`NOTICE.md`：「`src/core/act.js` adapts how Hollow Crown plays its skills (poses on 12 fps steps, hit-stops, the springy straw target)」；`act.js` 头注释同样署名。落到实现（✅ 本地源码）：

| 借鉴点 | pixelfx 中的落点 |
|---|---|
| 姿态按 **12 fps 步进**（"held drawings"手感） | `act.js:43` `Math.floor((t - t0) * 12 + 1e-6) / 12`，四肢步进、脚/身体位移仍平滑（`act.js:34-48`） |
| **hit-stop 命中冻结** | `stop` 计时器：冻结期间整个 act（含特效与目标）不再推进（`act.js:248-267`） |
| **屏幕震动** | `shake` 随剩余时间线性衰减、按 60Hz 抖动（`act.js:239-249`） |
| **弹性草靶**（弹簧摆动/闪光/skin/发抖/掉草屑） | `Target`：`theta/omega` 弹簧 + `flashT/skin/shiver` + 种子化草屑粒子（`act.js:110-160`） |
| **演出时序数据化**（给"有自己角色"的游戏） | `actTiming()` 导出 `windup/recovery/hits{t,freeze,shake,amp,push}`（`act.js:451-463`），并被写进精灵表 JSON 的 `meta.pixelfx.act` |

**没有借的**：Hollow Crown 是游戏工程（Unity 资源、bake 管线、Headless Chrome 捕获），pixelfx 没有复用其代码或资产，只把"演出手感"重实现成库内 API（◐ 由 NOTICE 措辞 + 两仓库无代码交叉引用推断）。

### 优点

- **证明"纯代码 → 引擎"整条管线可行**，而且质量能到可发行的游戏水准（✅ 有 playable build + release）。
- **原型即真源**：同一份 Canvas 绘制代码既做浏览器 loop，又烘焙成 Unity 资产，避免美术风格漂移（✅ README）。
- **确定性可录片**：Unity 侧固定 60Hz tick + seeded randomness + 脚本输入，可逐帧导出预告片（✅ README）。
- **"演出"比"特效"更值钱**：wind-up / hit-stop / 目标反应让同一套特效的可感知质量上一个台阶（这也是 pixelfx act 层存在的理由）。

### 缺点

- **不是可复用库**：技能循环嵌在游戏原型目录里，没有包、没有 API 契约、没有测试；复用只能抄手法。
- **烘焙管线重**：需要 Node 22+、headless Chrome、ffmpeg、Unity 6000.4.1f1；改一个像素要重跑 bake（✅ README「Build from source」）。
- **烘焙后失去参数化**：sheet 是定帧定尺寸，换色/换尺寸要重烘。
- **AI 友好但不可控地"全生成"**：README 自述全部由 Claude Code 生成；对想逐步接管的人类团队，缺少中间层抽象。

### 与 pixelfx 的关系

**手法来源之一（演出层）**，且许可证兼容（MIT → MIT）。两者构成互补：pixelfx 提供"特效 + 参数化 + 契约"，Hollow Crown 提供"演出 + 烘焙落地"的端到端证明。pixelfx 的 `createAct` / `actTiming` / sprite-sheet 里的 act 元数据，本质是把 Hollow Crown 的这套手感**产品化**。

---

## 4. 路线 D — 其他纯代码 / 程序化路线

### D1. GPU shader 路线（GLSL / WebGL 片元着色器）

**是什么**：特效不是 CPU 逐像素画，而是用片元着色器按 `uv + time` 计算出每个像素颜色；全屏后处理或 per-sprite 材质。代表：Shadertoy（社区 GLSL 试验场）、[lygia](https://github.com/patriciogonzalezvivo/lygia)（自称 "the biggest shader library"，多语言、跨引擎集成 ✅）、[The Book of Shaders](https://thebookofshaders.com/)（教材 ✅）。

| 维度 | 结论 |
|---|---|
| 1px 级控制 | **可以做到最强**：渲染到低分辨率 RT 再整数放大 + nearest 过滤 = 真像素网格；每个像素都能任意计算 |
| 确定性 | 同一 GPU 上同输入同输出（帧是 `uv/time` 的纯函数）；**跨厂商浮点/插值可能有差异**，且 GPU 粒子状态（ping-pong FBO）不可回读（◐） |
| 分辨率无关性 | 天然支持任意输出分辨率——**但对像素艺术恰恰是坏事**：必须主动锁死内部分辨率，否则像素格大小随分辨率漂移 |
| 作者成本 | **高**：GLSL 无断点、无即时画布；只能靠"改代码→截图→看"；agent 同样受此限（需要外挂截图回路） |
| 擅长 / 不擅长 | 擅长全屏场（等离子、极光、水、雾气、CRT、溶解/过渡）；不擅长需要"多个粒子各自有历史状态"的爆炸/碎片 |
| 与 pixelfx 的关系 | pixelfx 的 `light` 缓冲（叠加光）天然适合做成 shader pass；反向地，pixelfx 的 CPU 模拟粒子不适合直接 GPU 化（状态回读困难） |

- 链接：[Shadertoy](https://www.shadertoy.com/)（对本机自动抓取返回 403，站点本身存在 ○ 正文未核实）、[lygia](https://github.com/patriciogonzalezvivo/lygia) ✅、[lygia.xyz](https://lygia.xyz/) ✅、[Book of Shaders](https://thebookofshaders.com/) ✅
- ⚠️ 许可：lygia 的许可证 **GitHub 未能识别为某个标准协议**（[shields](https://img.shields.io/github/license/patriciogonzalezvivo/lygia.json) ✅ 返回 "not identifiable by github"），商用前需人工确认 ○；Shadertoy 上每个 shader 的许可随作者而定，站点默认条款本次未核实 ○。

### D2. 引擎原生粒子系统

**是什么**：引擎自带的声明式粒子：Godot `GPUParticles2D` / `CPUParticles2D`、Unity Particle System（Shuriken，CPU 模拟）/ VFX Graph（GPU + 节点图）、Unreal Niagara、Phaser ParticleEmitter、PixiJS `@pixi/particle-emitter`。

- 链接（均 ✅ 200）：[Godot GPUParticles2D](https://docs.godotengine.org/en/stable/classes/class_gpuparticles2d.html)、[Godot CPUParticles2D](https://docs.godotengine.org/en/stable/classes/class_cpuparticles2d.html)、[Unity Particle System](https://docs.unity3d.com/Manual/ParticleSystems.html)、[Unity VFX Graph](https://docs.unity3d.com/Manual/VFXGraph.html)、[Unreal Niagara](https://dev.epicgames.com/documentation/en-us/unreal-engine/niagara-visual-effects-system-in-unreal-engine)、[Phaser 粒子](https://docs.phaser.io/phaser/concepts/gameobjects/particles)、[PixiJS particle-emitter](https://github.com/pixijs-userland/particle-emitter)
- 优点：**成熟、量大、性能好**（GPU 粒子万级起步）；编辑器可视化调节曲线/颜色随时间/发射器形状，美术能自己动手；和引擎渲染管线（深度、混合、后处理）天然整合。
- 缺点：**默认审美是"平滑软粒子"**，与 1px 硬边 + 抖动 + ramp 的像素风相反，要压出像素味需自定义 material + 低分辨率渲染；**状态不可回读**（GPU 粒子几乎无法做确定性快照/回读）；**参数化在代码侧弱**（参数是编辑器资源，不是函数入参）；**完全绑定引擎**，跨引擎重做；对 agent 不友好（场景/资源格式、节点图都不是"一个文件 + 契约"）。
- 与 pixelfx 的关系：pixelfx 的 `Particles`（SPARK/MOTE/VAPOUR/SMOKE/FIRE/EMBER/BLADE…）本质是**为像素风手写的极简引擎粒子系统**，区别是：画进 1px 缓冲、按 ramp 取色、Bayer 抖动透明、seed 化、120Hz 固定步长（✅ `sim.js` / `particles.js`）。可以把 pixelfx 的粒子参数当作"引擎粒子系统的像素风预设"来抄。
- ⚠️ 许可：Godot MIT；Unity 专有许可（个人版有收入门槛）；Unreal 免费 + 分成 —— 条文未逐条核实 ○。

### D3. 骨骼 / 帧动画路线

**是什么**：用美术资产驱动：Aseprite 逐帧动画、Spine / DragonBones 骨骼（可运行时变形/换装）、Godot `AnimatedSprite2D` / Unity Animator。

- 链接（均 ✅ 200）：[Spine](https://esotericsoftware.com/spine-in-depth)、[Spine Runtimes License](https://esotericsoftware.com/spine-runtimes-license)、[DragonBones](https://github.com/DragonBones/DragonBonesJS)（**MIT**，LICENSE 原文 ✅）、[Aseprite](https://www.aseprite.org/)、[Godot AnimatedSprite2D](https://docs.godotengine.org/en/stable/classes/class_animatedsprite2d.html)
- 优点：**品质上限最高**（专业像素美术逐像素推）；美术流程成熟、可评审、可外包；Spine/DragonBones 的骨骼能运行时变形、换肤、混动画。
- 缺点：**必须有美术资产**（人工或 AI 生成后人工修）；**不可参数化**——换色要靠 shader/调色板替换，"同一个文件生成小爆炸和大爆炸"做不到；**体量大**（帧数 × 尺寸）；**许可复杂**：Spine 是付费编辑器 + 独立 Runtimes License（商用需持证 ○）、Aseprite 为付费软件（源码公开但**采用自有 EULA，不是 MIT** ○）、DragonBones 才是 MIT ✅。
- 与 pixelfx 的关系：**pixelfx 刻意反着走这条路**（"no images"），但它的精灵表导出（透明 PNG 网格 + Aseprite 风格 JSON + pivot）**正是这条路的入口**——即 pixelfx 用代码生成，用 D3 的格式落地。Hugo 的 blog 与 Sprite Fusion FAQ 都点名批评"effects pack = 固定帧/固定尺寸/固定调色板"，这是 D3 的本质约束（✅ 归档页 FAQ）。

### D4. AI / Agent 辅助创作路线

**是什么**：把"做特效"变成 agent 可执行的流程：契约文档 + 参考库 + 渲染/截图工具 + 自动检查 + skill/MCP 封装。

| 实现 | 形态 | 许可 / 规模 | 与 pixelfx 的关系 |
|---|---|---|---|
| **pixelfx skill** | Claude Code skill（`skills/pixelfx/SKILL.md`，158 行）+ 插件市场清单 + 12 个 Node 工具 + 244 个参考特效 | MIT ✅；10k★ | **本条路线最成熟的实现**：把"找 → 用 → 做 → 检查 → 导出 → 发布"全流程写成文档 + 可执行工具 |
| **Sprite Fusion VFX + MCP** | 每特效 recipe/prompt + `claude mcp add --transport http` MCP server + ZIP 下载 | MIT ✅；25 个特效 | pixelfx 的上游；**主张"MCP 给 agent 直接取用"**，但没有本地渲染/检查闭环 |
| **Codixel**（[mankidev/codixel](https://github.com/mankidev/codixel)） | Claude Code skill：用参考图 + 骨骼 + 像素化步骤做 sprite/动画/特效（fire、smoke、beams），强调"Claude Code 不是画师，只写代码" | **MIT** ✅；**307★** ✅ | 同类思路（先建骨骼再像素化），但面向**整张 sprite 资产**、非特效库工程；无 1px 图元库与自动 check |
| **iprop-asset-effects-skill**（[jCzachor6/…](https://github.com/jCzachor6/iprop-asset-effects-skill)） | 特效类 Claude skill（仓库名直指 asset effects） | **0BSD** ✅；规模/内容未核实 ○ | 同类但成熟度不明 |
| 其他（GitHub 搜索 `claude skill pixel art effects`） | 7 个仓库中 3 个是 pixelfx 本体/镜像，其余为小型实验 | — | ◐ 结论：**除 pixelfx 外未找到同等成熟（库 + 工具链 + 质量门 + 规模）的同类** |

- 优点：**迭代速度**是最大红利——"一次生成 5–10 个草案 → 渲染成图/视频 → 人眼挑"（Hugo 的方法论 ✅）；agent 还能顺手做移植（TS → GDScript）、烘焙 sheet、跑 check。
- 缺点：**没有反馈回路就没有质量**。Hugo blog 原文批评"给个 skill.md / 抄个 prompt 就能一发入魂"的幻想；pixelfx 之所以能规模化成 244 个，靠的是 `render`（contact sheet / 逐帧 / mp4）+ `check`（溢出/接缝/未播种/慢帧）这套**机器可判的验收**，而不只是提示词。
- 与 pixelfx 的关系：pixelfx 本身就是"AI 辅助创作"路线的产物与载体；对 code-fx 的启示是——**先造验收工具，再造生成能力**。

---

## 5. E · 对比矩阵（核心）

> 缩写：✅✅ 强 ｜ ✅ 好 ｜ ◐ 有条件 ｜ ❌ 弱/不适用。带 ⚠️ 的许可项为**未逐条核实**。

| 路线 | 1px 级可控性 | 需美术素材 | 确定性/可复现 | 参数化（换色/镜像/seed/尺寸） | 运行时开销 | 跨引擎可移植 | 导出/落地路径 | authoring 成本 | AI/agent 友好度 | 许可证与商用 |
|---|---|---|---|---|---|---|---|---|---|---|
| **A pixelfx** | ✅✅ 逐像素 Painter + 4×4 Bayer 抖动 | ❌ 无 | ✅✅ seed 化 + 120Hz 固定步长 + 零 `Math.random` | ✅✅ palette ramp/`fit` 重采样、flip、angle、seed、light、各特效 options | ✅ 低（CPU 光栅；目标 < 2 ms/帧 @320×180） | ✅✅ 纯 ESM、无 DOM/引擎依赖 | canvas 直跑；sprite sheet + Aseprite 风格 JSON（含 pivot/fps/act） | ◐ 低–中（需渲染→看→改闭环，但工具齐全） | ✅✅ skill + 契约 + check + catalog | MIT ✅（字体除外） |
| **B Sprite Fusion VFX** | ✅✅ 同上（pixelfx 的基准） | ❌ 无 | ✅ 源码绘制；未见显式 seed/步长契约 ◐ | ✅ 尺寸/颜色/时序（FAQ 明确） | ✅ 低–中 | ✅ TS 单文件可跑任意 JS/TS 宿主；其他引擎需 agent 移植 | 站点 Download code / ZIP / MCP；sheet 需自行烘焙 | ✅ 低（25 个成品 + recipe） | ✅✅ MCP + recipe + prompt | MIT ✅ |
| **C Hollow Crown 式混合** | ✅✅ 代码逐像素 + 烘焙 | ❌ 无（全代码生成） | ✅ 固定 60Hz tick + seed + 可逐帧录制 | ◐ 烘焙前强、烘焙后只剩定帧 | ✅ 低（播放 sheet） | ◐ 产物是 atlas，但 bake 管线绑定 Chrome/Node/Unity | sprite sheet + atlas → Unity | ✅ 高（管线重、改一像素要重烘） | ✅ 全程 Claude Code 生成 | MIT ✅ |
| **D1 GPU shader** | ✅✅ 低分辨率 RT 即像素网格 | ❌ 无 | ◐ 单卡内确定；跨 GPU 浮点/插值差异；粒子状态不可回读 | ✅ uniform 参数 | ✅✅ 全屏很便宜；粒子 ping-pong 状态昂贵 | ◐ GLSL/HLSL/WebGL2/GLES 需翻译/条件编译 | 引擎内 shader；或离线烘成贴图 | ❌ 高（无断点、靠截图迭代） | ◐ 需外挂截图回路 | Shadertoy 逐作者 ○；lygia 许可未识别 ⚠️ |
| **D2 引擎原生粒子** | ◐ 默认平滑软粒子，需自定义 material 才硬边 | ◐ 通常需贴图/材质 | ◐ GPU 粒子状态不可回读；确定性强依赖引擎 seed 设置 | ◐ 编辑器参数强、代码参数弱 | ✅✅ GPU 粒子万级 | ❌ 引擎绑定、跨引擎重做 | 引擎内原生资源/场景 | ◐ 中（美术可调，但像素风需二次设计） | ◐ 场景/资源/节点图，非"一文件一契约" | Godot MIT；Unity 专有 ⚠️；Unreal 分成 ⚠️ |
| **D3 骨骼/帧动画** | ✅✅ 美术手推像素 | ✅✅ 必须有资产 | ✅ 回放确定 | ❌ 换色靠 shader；无 seed/尺寸参数化 | ✅ 低 | ◐ 格式 + 运行时许可绑定 | Aseprite/Spine 资产 → 引擎 | ✅✅ 高（人工或 AI 生成后精修） | ❌ 资产形态对 agent 不友好 | DragonBones MIT ✅；Spine 付费+运行时许可 ⚠️；Aseprite 付费 EULA ⚠️ |

**矩阵读法（三条判据）**

1. **想同时拿到"1px 控制 + 参数化 + 确定性"的，只有 A/B/C 这一族（CPU 光栅 + 代码绘制）**；GPU 单独用会丢"参数化粒子的历史状态"，D3 会丢"参数化"，D2 会丢"像素风格"。
2. **跨引擎可移植性与运行时开销是一对反向约束**：A 的"可在任何宿主跑"靠的是 CPU；D2/D1 的性能靠的是 GPU + 引擎。真实项目常是**A 生成 + D2/D3 承载**的混合。
3. **AI/agent 友好度与"契约 + 工具链"强相关，与"技术先进性"几乎无关**：A 在技术上最朴素，却因为 `SKILL.md + render + check + catalog` 成为 agent 最可用的一档。

---

## 6. F · 路线选择建议表

| 需求场景 | 推荐路线 | 为什么 | 备选 |
|---|---|---|---|
| **HTML5 小游戏内即时特效**（canvas / Phaser / PixiJS / Kaplay） | **A：pixelfx 直跑**（copy `src/core` + 需要的特效） | 纯 ESM 无依赖；`createFx/update/draw/composite` 四步接入；可换色换 seed，包体只有一个 core | B（25 个精品 + MCP）；D2（Phaser/Pixi 发射器做背景天气） |
| **Godot 桌面游戏** | **A 的 sprite sheet 导出**（Aseprite 风格 JSON + pivot）→ Godot AnimatedSprite2D；需要跟随时再用 agent 移植 `sim.js` 到 GDScript | 免运行时依赖、像素完美可控；导出物直接进引擎资产管线 | D3（Aseprite 帧动画做主视觉）+ D2（GPUParticles2D 做氛围） |
| **需要 100+ 个特效的团队** | **A 的"库 + 契约 + 质量门"模式**（不是抄代码，是抄组织方式）：catalog + skill + render/check + CI | 244 个已证明可规模化；`check.mjs` 把"画布溢出/接缝/未播种随机/慢帧/act 键序"变成 CI 可拦的问题 | B（作为质量基准与灵感来源，25 个对标逐个比） |
| **程序化美术研究 / 生成艺术** | **D1：shader（lygia + Shadertoy）** | 帧是 `uv/time` 的纯函数，数学表达力最强，改一行看全局 | A（CPU 侧更易调试，且能导出 GIF/MP4 做数据集） |
| **少量招牌大招 / 电影感演出** | **C/D3 混合**：代码原型 + bake（C）或骨骼（D3） | 演出质量 > 数量时，手工/骨骼的自由度更高；bake 可保留代码原型的像素精度 | A 的 `act` 层（windup/freeze/shake 数据） |
| **Unity/Unreal 大团队、海量 3D 粒子** | **D2：引擎原生粒子/VFX Graph/Niagara**，用 A 的调参原则校正像素感 | 引擎整合、性能、美术工作流都是现成的；像素风靠材质 + 低分辨率 RT 约束 | D1（自定义后处理保证硬边 + palette） |
| **极低端设备 / 需要零运行时计算** | **A 的 sheet 导出**（或 C 的 bake） | 播放序列帧的开销可预测、无 GC/物理 | D3（人工美术资产：运行时最省、制作最贵） |

---

## 7. G · 对 code-fx 的启示

### 7.1 该吸收（技术点 + 流程 + 契约）

| # | 吸收项 | 具体做法（可执行） |
|---|---|---|
| 1 | **双缓冲帧契约** | `{ w, h, ox, oy, color: Uint32Array, light: Uint32Array }` + `composite()`（color 覆盖、light 相加）。它是"像素风 + 发光"的最小完备表示，且已被 B 兼容，未来可与 B 的 25 个特效互画 |
| 2 | **确定性三件套** | ① 所有随机走 `Rng(seed)`；② 模拟用 120Hz 或更细固定步长，与宿主帧率解耦；③ `check` 里禁止 `Math.random`/`Date`（pixelfx core+fx 实测 0 次） |
| 3 | **调色板 ramp + `fit()`** | 颜色不是 RGB 字面量而是"暗→亮步进"，任意长度 palette 重采样到固定步数；换色、火焰变蓝、治疗变粉都不改代码 |
| 4 | **Painter 图元集** | 1px `px/dot/blend`、`line/beam/ring/disc/arc`、`shade`（逐像素回调当"CPU shader"）、4×4 Bayer 抖动、字符串 sprite、像素字体。**不要**用 canvas path/渐变 |
| 5 | **演出层数据化** | `act` 作为**纯数据**导出（poses 关键帧 + hits{t, stop, shake, push, straw}），宿主能读 `actTiming` 自接角色；12fps 姿态步进 + hit-stop + 弹性靶 = 廉价但巨大的"打击感"来源（借鉴自 C） |
| 6 | **导出契约** | 透明 PNG 网格 + Aseprite 风格 JSON + `meta.pixelfx`（fps/loop/columns/pivot/act）；这是"任何引擎都能落地"的唯一通用货币 |
| 7 | **质量门（最关键）** | `check` 自动拦：画布溢出、一次性特效未画干净、循环接缝、未播种随机、慢帧、act 键序/未知字段/手部瞬移；外加 `< 2 ms/帧` 预算。**没有这一层，AI 生成的特效无法收敛** |
| 8 | **作者闭环** | `new`（起手文件）→ `render --all/--gif/--mp4`（看清运动，不只看采样帧）→ 人眼判"最差的一点"→ 修 → `check`；至少 3 轮。方法论三条：code is clay（一次 5–10 个草案）、trust your eyes、喂参考 |
| 9 | **文档即契约** | AUTHORING.md 那种清单式文档（坐标/时间/选项/层级/质量 bar 十条）是 agent 稳定产出的前提；比"示例代码"更重要 |

### 7.2 该避免

- **只做播放器**：没有 `palette/seed/flip/angle/size` 的"纯代码"会退化成不可复用的动画文件，等于 D3 的缺点 + 更差的工具。
- **core 泄漏宿主依赖**：一旦 core 调用 DOM/引擎 API，就失去 Node 端渲染、导出、CI 的能力（pixelfx core 零 DOM 调用是其可工具化的根因）。
- **把演出时序写死在特效里**：必须像 `actTiming` 一样可被外部读取，否则接入自研角色就废。
- **放过帧率相关步长与未播种随机**：这会直接摧毁"同 seed 同画面"的承诺，进而摧毁回归测试与视频录制。
- **用渐变/模糊代替 dither 与 ramp**：像素风味会立刻崩塌（B 的 FAQ 与 A 的 quality bar 都在反复强调）。
- **以单一引擎资源格式做主存储**：会锁死导出；应以"代码 + 中立帧契约"为主，引擎格式为派生产物。
- **把 25 个精品当规模**：B 的质量值得学，但"只做少量精品、不做目录/工具"在团队规模下不可持续。

### 7.3 如果要自研，最小可行内核该多大

以 pixelfx `src/core` 的 15 文件 / 2541 行为标尺（✅ 本地行数），按"是否 MVP 必需"拆解：

| 文件 | 行数 | MVP | 作用 / 取舍 |
|---|---:|---|---|
| `math.js` | 146 | ✅ 必需 | clamp/lerp/ease/`Rng`/noise/fbm；确定性的根 |
| `color.js` | 80 | ✅ 必需 | 32bit color、ramp、`fit()`、mix/luma |
| `painter.js` | 340 | ✅ 必需 | 全部 1px 图元 + Bayer 抖动 + layer/light 累加 |
| `fx.js` | 123 | ✅ 必需 | frame/`createFx`/`composite`/options 合并/120Hz 步进 |
| `particles.js` | 86 | ✅ 必需 | `Particles`/`Lights` 容器 |
| `shapes.js` | 49 | ✅ 必需 | bolt/forks/star/ngon/trail 等常用形状 |
| `sim.js` | 430 | ✅ 简化 | 粒子"种类"可先做 4–6 种（SPARK/SMOKE/FIRE/MOTE/DUST），其余按需求长 |
| `act.js` | 474 | ➖ P1 | 演出层（12fps 步进/hit-stop/震动/弹性靶）；无角色与打击感需求可后置 |
| `rig.js` + `actor.js` + `poses.js` | 636 | ➖ P1 | 3D 骨架降维到像素、替身遮罩/换色、姿态字段表；只在需要"替身小人"时才写 |
| `chain.js` | 43 | ➕ P2 | 特效编排（moves 由特效组合成连招） |
| `font.js` + `scene.js` | 119 | ➖ 可砍 | 像素文字（仅 UI 特效需要）、演示背景 |

**结论（可直接当立项基线）**：

- **核心渲染层 MVP ≈ 1.1–1.3k 行**（math + color + painter + fx + particles + shapes ≈ 824 + 简化 sim 子集 300–500）；
- **加作者工具链 ≈ +0.2k 行**（`render` 接触表/GIF/sheet + `check` 冒烟检查 + `new` 模板；pixelfx 全量 tools 实测 **1,025 行** = 11 个命令 714 行 + `lib/` 311 行，MVP 可裁到 150–250）；
- **演出层（act/rig/actor/poses）≈ +1.1k 行，属于第二阶段**——它的价值很高（命中感），但依赖"角色"这一产品决策，不宜放进第一版内核；
- 参照点：pixelfx **完整内核 2,541 行（非空行口径；含空行 2,646）+ 工具 1,025 行**支撑了 **244 个特效、每特效约 100–200 行**（244 个特效文件不含 `_lib` 的体量级）。即 **"内核 < 3k 行 / 每特效百行级"** 是这类库的合理量级；超过这个量级，多半是把引擎/资产系统的职责也吞进来了。

---

## 8. 参考链接（已核实 / 未核实）

### 已核实（本机抓取成功或本地源码计数）

**本仓库 / 一手材料**
- [pixelfx README](references/pixelfx/README.md) ｜ [AUTHORING.md](references/pixelfx/docs/AUTHORING.md) ｜ [NOTICE.md](references/pixelfx/NOTICE.md) ｜ [SKILL.md](references/pixelfx/skills/pixelfx/SKILL.md) ｜ [LICENSE](references/pixelfx/LICENSE) ｜ [package.json](references/pixelfx/package.json)
- 源码抽样：[src/core/fx.js](references/pixelfx/src/core/fx.js)、[src/core/act.js](references/pixelfx/src/core/act.js)、[src/core/painter.js](references/pixelfx/src/core/painter.js)、[src/core/color.js](references/pixelfx/src/core/color.js)、[src/core/index.js](references/pixelfx/src/core/index.js)、[src/fx/categories.js](references/pixelfx/src/fx/categories.js)、[tools/check.mjs](references/pixelfx/tools/check.mjs)、[tools/render.mjs](references/pixelfx/tools/render.mjs)
- 统计口径：`src/core` 15 文件 2,541 行（非空行；含空行 2,646、纯代码行 2,410，脚本 `work/count-lines.mjs`）；244 个特效文件含 `export const meta`；21 个分类；112 纯函数 + 132 模拟（其中 12 个是 `moves`，由 `chain` 组合别的特效）；73 个 `export const act`；`src/core`+`src/fx` 中 `Math.random` 0 次；tools 1,025 行

**A 路线**
- <https://github.com/patch-gg/pixelfx> ｜ <https://patch-gg.github.io/pixelfx/> ｜ star：<https://img.shields.io/github/stars/patch-gg/pixelfx.json>（"10k"）

**B 路线**
- 归档 VFX 页：<https://web.archive.org/web/20261028180545/https://www.spritefusion.com/pixel-art-vfx>
- 归档博文：<http://web.archive.org/web/20261029191042/https://www.spritefusion.com/blog/how-to-make-good-pixel-art-effects-with-claude>
- 作者 GitHub：<https://github.com/Hugo-Dz> ｜ 仓库列表：<https://github.com/Hugo-Dz?tab=repositories>
- 引擎插件（非 VFX）：<https://github.com/Hugo-Dz/spritefusion-unity>（MIT、4★）、<https://github.com/Hugo-Dz/spritefusion-godot>（MIT、11★）
- 工具：<https://github.com/Hugo-Dz/spritefusion-pixel-snapper>
- star/license JSON：<https://img.shields.io/github/stars/Hugo-Dz/spritefusion-unity.json>、<https://img.shields.io/github/license/Hugo-Dz/spritefusion-unity.json>、<https://img.shields.io/github/stars/Hugo-Dz/spritefusion-godot.json>、<https://img.shields.io/github/license/Hugo-Dz/spritefusion-godot.json>

**C 路线**
- <https://github.com/rehan-remade/hollow-crown> ｜ 在线版 <https://rehan-remade.github.io/hollow-crown/>
- README：<https://raw.githubusercontent.com/rehan-remade/hollow-crown/main/README.md> ｜ LICENSE：<https://raw.githubusercontent.com/rehan-remade/hollow-crown/main/LICENSE>
- star/license：<https://img.shields.io/github/stars/rehan-remade/hollow-crown.json>（23）、<https://img.shields.io/github/license/rehan-remade/hollow-crown.json>（MIT）

**D 路线**
- shader：<https://github.com/patriciogonzalezvivo/lygia>、<https://lygia.xyz/>、<https://thebookofshaders.com/>
- 引擎粒子：<https://docs.godotengine.org/en/stable/classes/class_gpuparticles2d.html>、<https://docs.godotengine.org/en/stable/classes/class_cpuparticles2d.html>、<https://docs.unity3d.com/Manual/ParticleSystems.html>、<https://docs.unity3d.com/Manual/VFXGraph.html>、<https://dev.epicgames.com/documentation/en-us/unreal-engine/niagara-visual-effects-system-in-unreal-engine>、<https://docs.phaser.io/phaser/concepts/gameobjects/particles>、<https://github.com/pixijs-userland/particle-emitter>
- 骨骼/帧动画：<https://esotericsoftware.com/spine-in-depth>、<https://esotericsoftware.com/spine-runtimes-license>、<https://github.com/DragonBones/DragonBonesJS>（LICENSE 为 MIT）、<https://www.aseprite.org/>、<https://docs.godotengine.org/en/stable/classes/class_animatedsprite2d.html>
- AI/Agent：<https://github.com/mankidev/codixel>（MIT、307★）、<https://github.com/jCzachor6/iprop-asset-effects-skill>（0BSD）
- 许可查询 JSON：<https://img.shields.io/github/license/mankidev/codixel.json>、<https://img.shields.io/github/license/jCzachor6/iprop-asset-effects-skill.json>、<https://img.shields.io/github/license/patriciogonzalezvivo/lygia.json>（"not identifiable by github"）

### 未核实 / 无法核实
- `https://www.spritefusion.com/*` **线上页面本次不可达**（连接超时），所有 B 路线正文均转引自 2026-10-28/29 的 Internet Archive 快照 ○；25 个 VFX 的**具体 `.ts` 源码**未抓取（站点不可达），"单文件 TS + 无依赖" 依据 FAQ 原文 ◐。
- Shadertoy 正文未抓取（自动请求 403）；其**站点默认内容许可条款**未核实 ○（各 shader 许可随作者）。
- lygia 许可证未被 GitHub 识别，**具体协议未核实** ○。
- Spine Runtimes License、Aseprite EULA、Unity/Unreal 商用条款：**仅核实链接可达，条文未逐条核对** ○。
- `iprop-asset-effects-skill` 的**内容与成熟度未核实**（仅核实仓库存在、0BSD 许可）○。
- Hollow Crown 与 pixelfx 之间**是否存在过任何代码/资产层面的复用**：两仓库无交叉引用记录，本文按 NOTICE 措辞判定为"仅手法借鉴" ◐；各仓库 star 数为 shields.io 读数（pixelfx "10k"、Hollow Crown 23、codixel 307、spritefusion-unity 4、spritefusion-godot 11），**非精确整数** ◐。