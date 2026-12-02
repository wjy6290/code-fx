# 07 · 代码特效参考项目清单与特效目录

> 用途：给「像素 / 卡通 / 写实」三条风格线提供开源参考，并交付一份可复现、可校验的**项目 + 特效目录**。
> 数据：GitHub REST API 实测（星数，2026-12-02）；仓库核查以**官方仓库检出**为准（本机 GitHub API 匿名额度耗尽时，
> 以 git 检出 + LICENSE/NOTICE/registry 文件作为证据，见 §8）。星数会随时间变化；许可以仓库内 LICENSE 正文为准。
>
> 本文对应提交产物：`tools/fetch-references.mjs`（取源）、`tools/verify-reference-catalog.mjs`（目录与样本校验）、
> `catalog/references.json`（目录）、本文档。参考项目源码**不入库**：
> **45 个外部参考检出集中在主仓库 `work/reference/`**（gitignored，本机绝对路径见 §13），
> **Pixelfx 上游单独放在 `references/pixelfx/`**；用 `--pinned` 按目录锁定的 commit 复现。
> 目录共 **46 个参考仓库**（外部 45 + 上游 pixelfx）+ **1 个自研项目 `code-fx`** = **47 个项目条目**。
> 本轮已把此前散落在独立 worktree 的检出安全复制到主仓库共享目录，并恢复 `pixel-water-demo`（稀疏检出，11 条路径齐全）。
>
> 去重口径：以本文各表的 GitHub 仓库 URL 去重；`Ttanasart-pt/Pixel-Composer` 在 §1 与 §4 各出现一次，
> 工具与目录都只保留一个项目条目（`pixel-composer`）。`code-fx` 自研项目单列，工具 `REFS` 不含它。

## 1. 像素风 / 代码驱动 VFX（我们的主赛道）

| 项目 | ★ | 许可 | 看什么 |
|---|---|---|---|
| [patch-gg/pixelfx](https://github.com/patch-gg/pixelfx) | 10,357 | MIT | **我们的上游**：244 个代码特效 + 2.6k 行内核 + 工具链（联系表/check/精灵表） |
| [Ttanasart-pt/Pixel-Composer](https://github.com/Ttanasart-pt/Pixel-Composer) | 1,463 | MIT | Node 版像素 VFX 编辑器：节点式编辑、导出——未来做「特效工作台」的参考形态 |
| [jeffstudio-dev/Jeff-FX-forge](https://github.com/jeffstudio-dev/Jeff-FX-forge) | 103 | MIT | **武侠风 31 个纯 JS 像素战斗特效**，气质最接近「万剑归宗」方向，可对照招式编排 |
| [888wing/pixel-vfx-codex](https://github.com/888wing/pixel-vfx-codex) | 7 | MIT（API SPDX 原始值 NOASSERTION；LICENSE 正文核实） | 138 个像素 VFX：64 游戏特效 + 28 原创终极技 + 10 范围法术（分类/规模参考） |
| [HoangLong256/spritefx](https://github.com/HoangLong256/spritefx) | 28 | MIT | JSON 规格 → 精灵表，带 pixel-art 规则审查（AI 生产 + 导出管线参考） |
| [baenv/beanfx](https://github.com/baenv/beanfx) | 82 | MIT | Claude Code 插件：一句话/参考图生成像素 VFX（AI 批量生产流程） |
| [Suturobery/pixelforge-ai](https://github.com/Suturobery/pixelforge-ai) | 10 | AGPL-3.0 | 本地优先像素工作室 + 244 个 pixelfx 特效 + MCP（注意 AGPL） |
| [winkidney/pixel-art-water-vfx-demo](https://github.com/winkidney/pixel-art-water-vfx-demo) | 94 | — | Godot 4 像素水特效 demo（引擎侧落地参考） |
| [skulitom/Pixelbolt](https://github.com/skulitom/Pixelbolt) | 155 | MIT | JSON recipe → PNG/APNG/图集（导出工具链参考） |
| [elringus/sprite-glow](https://github.com/elringus/sprite-glow) | 2,420 | MIT | HDR outline 精灵发光（Unity shader，发光/卡通边缘参考） |

## 2. 2D 卡通 / 粒子（Canvas2D / WebGL 2D）

| 项目 | ★ | 许可 | 看什么 |
|---|---|---|---|
| [pixijs/pixijs](https://github.com/pixijs/pixijs) | 48,970 | MIT | 2D WebGL 渲染引擎，粒子/滤镜生态成熟（卡通线技术底座候选） |
| [phaserjs/phaser](https://github.com/phaserjs/phaser) | 40,842 | MIT | HTML5 游戏框架，粒子发射器与特效配置思路 |
| [tsparticles/tsparticles](https://github.com/tsparticles/tsparticles) | 9,144 | MIT | 高度可配置的 Web 粒子（烟花/彩带），配置化设计参考 |
| [catdad/canvas-confetti](https://github.com/catdad/canvas-confetti) | 12,875 | ISC | 高性能 Canvas 粒子（小而精的工程范本） |
| [drawcall/Proton](https://github.com/drawcall/Proton) | 2,596 | MIT | 轻量 JS 粒子动画库（API 设计参考） |
| [vaneenige/phenomenon](https://github.com/vaneenige/phenomenon) | 1,847 | MIT | 2kB 低级 WebGL 粒子 API |
| [pixijs/filters](https://github.com/pixijs/filters) | 1,165 | MIT | PixiJS 滤镜集合（发光/模糊/置换，风格化常用） |
| [pixijs-userland/particle-emitter](https://github.com/pixijs-userland/particle-emitter) | 854 | MIT | PixiJS 粒子系统 |

## 3. 3D / 写实 / Web 渲染（写实线搁置中，先收藏）

| 项目 | ★ | 许可 | 看什么 |
|---|---|---|---|
| [mrdoob/three.js](https://github.com/mrdoob/three.js) | 119,988 | MIT | Web 3D 事实标准（写实线技术底座） |
| [BabylonJS/Babylon.js](https://github.com/BabylonJS/Babylon.js) | 26,560 | Apache-2.0 | 完整 3D 引擎，粒子系统/后处理齐备 |
| [playcanvas/engine](https://github.com/playcanvas/engine) | 17,412 | MIT | WebGPU/WebGL2 引擎 |
| [pmndrs/postprocessing](https://github.com/pmndrs/postprocessing) | 3,013 | Zlib | three.js 后处理（Bloom/DOF/色调映射——写实的关键一环） |
| [regl-project/regl](https://github.com/regl-project/regl) | 5,610 | MIT | 函数式 WebGL 封装 |
| [oframe/ogl](https://github.com/oframe/ogl) | 4,773 | Unlicense（README + package.json 声明；API 原始值 NOASSERTION） | 极简 WebGL 库 |
| [creativelifeform/three-nebula](https://github.com/creativelifeform/three-nebula) | 1,256 | MIT | three.js 粒子系统引擎 |
| [Alchemist0823/three.quarks](https://github.com/Alchemist0823/three.quarks) | 1,387 | MIT | three.js VFX/粒子引擎 |
| [fand/vfx-js](https://github.com/fand/vfx-js) | 1,210 | MIT | WebGL 特效封装 |
| [squarefeet/ShaderParticleEngine](https://github.com/squarefeet/ShaderParticleEngine) | 868 | MIT | GLSL 粒子引擎 |

## 4. 特效编辑器 / 工具链

| 项目 | ★ | 许可 | 看什么 |
|---|---|---|---|
| [effekseer/Effekseer](https://github.com/effekseer/Effekseer) | 2,307 | MIT | 粒子特效编辑器 + 多引擎运行时（Godot/Unity/UE/Web）——「编辑器 + 运行时」产品形态参考 |
| [Ttanasart-pt/Pixel-Composer](https://github.com/Ttanasart-pt/Pixel-Composer) | 1,463 | MIT | 像素 VFX 节点编辑器（与 §1 同一条目；工具/目录只保留一份） |
| [pixijs-userland/particle-emitter-editor](https://github.com/pixijs-userland/particle-emitter-editor) | 75 | MIT | PIXI 粒子编辑器 |
| [koreezgames/phaser3-particle-editor](https://github.com/koreezgames/phaser3-particle-editor) | 175 | MIT | Phaser 粒子编辑器 |

## 5. 卡通角色 / UI 动画管线（做精致卡通时的补充）

| 项目 | ★ | 许可 | 看什么 |
|---|---|---|---|
| [airbnb/lottie-web](https://github.com/airbnb/lottie-web) | 32,751 | MIT | After Effects → JSON → 运行时（UI/图标动效） |
| [EsotericSoftware/spine-runtimes](https://github.com/EsotericSoftware/spine-runtimes) | 5,390 | 自定义（Spine Runtimes License） | 2D 骨骼动画运行时（角色/特效绑定） |
| [rive-app/rive-flutter](https://github.com/rive-app/rive-flutter) | 1,542 | MIT | Rive 运行时（交互式矢量动画；Web 有 canvas runtime） |
| [rive-app/rive-react](https://github.com/rive-app/rive-react) | 1,197 | MIT | Rive 的 React/Web 运行时 |

## 6. 学习 / 合集 / Unity GPU VFX 参考

| 项目 | ★ | 许可 | 看什么 |
|---|---|---|---|
| [patriciogonzalezvivo/thebookofshaders](https://github.com/patriciogonzalezvivo/thebookofshaders) | 7,088 | 自定义（All rights reserved；不可托管/分发） | 着色器入门圣经；只放官方章节链接 |
| [lettier/3d-game-shaders-for-beginners](https://github.com/lettier/3d-game-shaders-for-beginners) | 20,179 | BSD-3-Clause（`demonstration/shaders/LICENSE`） | SSAO/DOF/光照教学 |
| [terkelg/awesome-creative-coding](https://github.com/terkelg/awesome-creative-coding) | 15,679 | 无 LICENSE 文件（awesome-list） | 创意编程合集 |
| [keijiro/Skinner](https://github.com/keijiro/Skinner) | 3,595 | MIT | Unity 骨骼特效（GPU 蒙皮 VFX） |
| [keijiro/Kino](https://github.com/keijiro/Kino) | 2,424 | Unlicense（README/package.json；无 LICENSE 文件） | Unity 后处理特效集 |
| [keijiro/KinoGlitch](https://github.com/keijiro/KinoGlitch) | 2,830 | MIT | Unity 故障风特效 |
| [keijiro/NoiseShader](https://github.com/keijiro/NoiseShader) | 1,384 | MIT | 噪声着色器库 |
| [keijiro/Klak](https://github.com/keijiro/Klak) | 2,010 | MIT | Unity 创意编程库；本 pinned commit 是纯 C# 库（无 GPU 粒子/shader），可用的是 Brownian/Constant motion 驱动 |
| [QianMo/Awesome-Unity-Shader](https://github.com/QianMo/Awesome-Unity-Shader) | 4,362 | 无 LICENSE 文件 | Unity shader 合集 |
| [ConfettiFX/The-Forge](https://github.com/ConfettiFX/The-Forge) | 5,869 | Apache-2.0 | 跨平台渲染框架（渲染管线参考） |
| [shader-effects-inc/shaders](https://github.com/shader-effects-inc/shaders) | 6,101 | MIT | 面向 agent 的 shader 集合（相关性待评估） |

## 7. 自研项目（单列）

| 项目 | 许可 | 内容 |
|---|---|---|
| [wjy6290/code-fx](https://github.com/wjy6290/code-fx) | MIT | 本项目：3 个自创 pixel 特效（splinter-burst / cinder-drift / thousand-swords）+ 画廊与运行时；上游为 patch-gg/pixelfx |

## 8. 目录契约（`catalog/references.json`）

顶层：

```jsonc
{
  "schemaVersion": 1,
  "source": {
    "document": "docs/07-vfx-reference-projects.md",
    "tool": "tools/fetch-references.mjs",
    "verifier": "tools/verify-reference-catalog.mjs",
    "toolReferenceCount": 46,
    "selfProject": "code-fx",
    "connectionKeyFormat": "<projectId>:<sourceEffectId>",
    "sharedCheckoutRoot": "work/reference",        // 45 个外部参考检出（主仓库、gitignored）
    "upstreamCheckoutRoot": "references/pixelfx",  // Pixelfx 上游单独检出
    "generatedAt": "YYYY-MM-DD"
  },
  "summary": { /* 项目/特效/分类/检出统计，见 §9 */ },
  "projects": [ /* 47 个项目 */ ]
}
```

项目对象（必填 `id`、`repo`、`commit`、`status`、`effects`）：

| 字段 | 类型 | 说明 |
|---|---|---|
| `id` | string | 稳定项目 ID，与 `tools/fetch-references.mjs` 的 key 一致（`code-fx` 例外，自研单列） |
| `repo` | string\|null | 官方仓库 URL；自研项目为本仓库 |
| `commit` | string\|null | 实际审查的**完整 40 位 commit SHA**；确实无法取得时为 `null` 并在 `reason` 说明 |
| `status` | enum | `available`（可拿可用）/ `reference-only`（仅参考，如 AGPL/许可受限）/ `blocked`（无法取得/核查） |
| `license` | object | `{spdx, path, evidence, verified, apiSpdx?, apiSpdxNote?}`；`evidence` 引 LICENSE/NOTICE 正文摘要；`apiSpdx` 保留 GitHub API 原始值（如 Codex/OGL 的 `NOASSERTION`，仅检索记录，以正文核实 SPDX 为准） |
| `reviewed` | object | `{paths[], method, apiRateLimited, checkedAt}`：实际审查的路径与方法 |
| `localCheckout` | object | 本地共享检出：`{status, root, mode, shallow, commit, sparsePaths?, verifiedBy}`；`root` 相对仓库根，`mode` ∈ `full-shallow` / `blobless-sparse` / `full-history` / `repo` |
| `entryPoints` | string[] | 官方入口（registry/示例/工具/文档锚点） |
| `previewUrl` | string\|null | 项目级官方预览/画廊 |
| `reason` | string\|null | `reference-only`/`blocked`/`commit=null` 的具体原因 |
| `notes` | string\|null | 核查备注（依赖、平台、素材范围等） |
| `dependencies` | array | 已核实的依赖（含 pixelfx 依赖锁定 commit 等） |
| `integration` | object\|null | 接入说明（入口/渲染器/成本） |
| `stats` | object | 由 `effects` 重算的统计（见 §9 字段） |
| `samples` | array | Jeff/Codex 代表样本记录（Jeff: `frame/opaque/rgbaSha`；Codex: `t/changedPixels/sha256`），验证器按记录重渲染比对 |
| `notAdoptedReasons` | object | 按推荐用途说明未采用原因 |

特效对象（必填 `id`、`name`、`style`、`sourcePath`）：

| 字段 | 类型 | 说明 |
|---|---|---|
| `id` | string | 项目内稳定唯一；优先原始 ID（Pixelfx 保留 `分类/名称`，如 `lightning/lightning-strike`） |
| `name` | string | 显示名（可附 `nameZh`/`nameEn`） |
| `style` | enum | `pixel` / `cartoon` / `realistic` / `other` / `unknown` |
| `sourcePath` | string | 相对项目根目录的真实路径（POSIX 斜杠），可追溯到固定 commit；PixelForge 重复条目为 `src/lib/pixelforge/vfx-catalog.ts` |
| `sourceUrl` | string\|null | **本条目的原始来源**固定提交索引：`https://github.com/<repo>/blob/<commit>/<sourcePath>`（重复条目也指向本项目的原始来源） |
| `previewUrl` | string\|null | 官方预览链接（可选）；无则 `null`，用 `sourceUrl` 索引 |
| `previewScope` | enum | `per-effect`（直达该特效）/ `category`（官方分类画廊）/ `none` |
| `recommendedUse` | enum | `native` / `adapt` / `offline-preview` / `official-preview` / `index-only` / `duplicate` / `blocked` |
| `canonicalEffectId` | string | 仅重复条目：`<projectId>:<effectId>` 规范条目的连接键 |
| `canonicalUrl` | string | 仅重复条目：**规范条目来源**的固定提交 URL（如 `https://github.com/patch-gg/pixelfx/blob/<commit>/src/fx/<id>.js`） |
| `tags` | string[] | 可选用标签 |
| 其他 | any | `category`、`durationSec`、`loop`、`fps`、`size`、`pack`、`originKind` 等补充字段 |

**连接键**：`<projectId>:<sourceEffectId>`。目录内已包含两条 Pixelfx 连接键：
`pixelfx:lightning/lightning-strike`、`pixelfx:moves/fireball-throw`。PixelForge 的 244 条重复条目保留
`canonicalEffectId=pixelfx:<id>`，同时用 `sourceUrl`（PixelForge 原始来源）与 `canonicalUrl`（Pixelfx 规范条目）
两个字段区分；项目/条目键均未改变，画廊既有消费不受影响。

**推荐用途**（给画廊实现的建议与理由）：

| 取值 | 含义 | 画廊建议 | 理由 |
|---|---|---|---|
| `native` | 代码驱动、可直接在浏览器/Node 跑 | 直接接入实时渲染，换 palette/seed | 无第三方依赖、确定性出帧、许可证允许 |
| `adapt` | 真特效代码/预设，但绑定引擎或需包装 | 先做适配层（引擎/渲染器/资产），再入画廊 | 输出格式或运行环境不是我们的帧缓冲 |
| `offline-preview` | 许可覆盖预渲染离线预览 | 预生成 GIF/PNG/视频，画廊只播放 | 代码 MIT/Apache 等允许烘焙；展示效果稳定、成本低 |
| `official-preview` | 权利不清/受限（AGPL/GPL/无许可） | 只放官方链接/说明卡 | 不复制代码与素材 |
| `index-only` | 无可运行/可预览产物 | 只登记索引与出处 | 教学/合集/纯库，没有可展示的特效 |
| `duplicate` | 可辨认的重复条目 | 归并到 canonical 条目 | 数据保留原始来源，避免重复入库 |
| `blocked` | 应存在但无法取得/核查 | 挂起并记录原因 | 网络/仓库问题，留有重跑命令 |

## 9. 核查统计

<!-- catalog:summary:start -->
| 指标 | 数量 | 说明 |
|---|---:|---|
| 项目条目 | 47 | 46 个参考（外部 45 + 上游 pixelfx 1）+ 自研 code-fx 1 |
| 已核查项目 | 47 | 全部 `reviewStatus=verified` |
| 共享外部检出 | 45/45 | 主仓库 `work/reference/`：42 完整浅拉 + 3 blobless-sparse（the-forge / playcanvas / pixel-water-demo） |
| Pixelfx 上游检出 | 1 | 单独存放 `references/pixelfx/`：full-history，commit `5294518ce7c72e48b6100a744596e0acf57f2826` |
| 发现特效/示例条目 | 1743 | 官方 registry/preset/example 实际采集 |
| 可原生运行（native） | 290 | 直接接入画廊 |
| 需适配（adapt） | 903 | 需引擎/渲染器包装 |
| 许可覆盖的离线预览（offline-preview） | 132 | 可预渲染播放 |
| 仅官方预览链接（official-preview） | 145 | 只给官方链接 |
| 仅资料索引（index-only） | 29 | 无独立产物 |
| 归并重复（duplicate） | 244 | 全部指向 pixelfx 规范条目 |
| 阻塞（blocked） | 0 | 无 |
| 有官方 `previewUrl` | 1228 | 其余用固定提交 `sourceUrl` 索引 |
| 有固定提交 `sourcePath` / `sourceUrl` | 1743 / 1743 | 全部条目可追溯 |
| PixelForge 规范映射 | 244 | `canonicalEffectId` + `canonicalUrl` 逐条有效 |
| 实际可播放（native + 离线预览） | 422 | 直接播放 290 + 预渲染播放 132 |
| 连接键 | 2/2 | `pixelfx:lightning/lightning-strike`、`pixelfx:moves/fireball-throw` |
| 校验结果 | 完整 401 checks / 三项目子集 114 checks | `node tools/verify-reference-catalog.mjs`：0 错误 / 0 警告（子集模式会列出跳过项） |

> 链接与索引分开汇总：**仅官方链接 145 条**、**仅资料索引 29 条**；
> **实际可播放 422 条**（原生 290 + 离线预渲染 132），
> 另有 903 条需适配后才可播放。
<!-- catalog:summary:end -->

### 9.1 逐项目统计

<!-- catalog:projects:start -->
| 项目 | status | 许可 | 完整 commit | 检出（相对仓库根） | 发现 | native | adapt | offline | links | index | dup | blocked | preview | sourceUrl |
|---|---|---|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| [pixelfx](https://github.com/patch-gg/pixelfx) | available | MIT | `5294518ce7c72e48b6100a744596e0acf57f2826` | `references/pixelfx` (full-history) | 244 | 244 | 0 | 0 | 0 | 0 | 0 | 0 | 244 | 244 |
| [pixel-composer](https://github.com/Ttanasart-pt/Pixel-Composer) | available | MIT | `22dd72652220b8c335bbb56bf11351f2e503c5af` | `work/reference/pixel-composer` (full-shallow) | 40 | 0 | 40 | 0 | 0 | 0 | 0 | 0 | 0 | 40 |
| [jeff-fx-forge](https://github.com/jeffstudio-dev/Jeff-FX-forge) | available | MIT | `692db658bed853ffb4258f47852253ffcd51c8a9` | `work/reference/jeff-fx-forge` (full-shallow) | 31 | 31 | 0 | 0 | 0 | 0 | 0 | 0 | 31 | 31 |
| [pixel-vfx-codex](https://github.com/888wing/pixel-vfx-codex) | available | MIT | `7636ee640563ecdb018e3afb6e8a92f260e4f4bc` | `work/reference/pixel-vfx-codex` (full-shallow) | 138 | 0 | 74 | 64 | 0 | 0 | 0 | 0 | 138 | 138 |
| [spritefx](https://github.com/HoangLong256/spritefx) | available | MIT | `e5867cc05f6e1dc6207b8e1c3c65cef75e6ba51a` | `work/reference/spritefx` (full-shallow) | 34 | 0 | 34 | 0 | 0 | 0 | 0 | 0 | 28 | 34 |
| [beanfx](https://github.com/baenv/beanfx) | available | MIT | `b5b98c6255dcc04c361815e1b6b5070bd44500e5` | `work/reference/beanfx` (full-shallow) | 8 | 2 | 0 | 3 | 0 | 3 | 0 | 0 | 2 | 8 |
| [pixelforge-ai](https://github.com/Suturobery/pixelforge-ai) | reference-only | AGPL-3.0 | `4db32ed4946c00b408ebb8d088d185f6f353be54` | `work/reference/pixelforge-ai` (full-shallow) | 244 | 0 | 0 | 0 | 0 | 0 | 244 | 0 | 0 | 244 |
| [pixel-water-demo](https://github.com/winkidney/pixel-art-water-vfx-demo) | reference-only | — | `d7f625017342c70516c807d7d2530e4ff7aa4b13` | `work/reference/pixel-water-demo` (blobless-sparse) | 11 | 0 | 0 | 0 | 11 | 0 | 0 | 0 | 11 | 11 |
| [pixelbolt](https://github.com/skulitom/Pixelbolt) | available | MIT | `d0c6c810c60f096e781593a2367b703e79162a01` | `work/reference/pixelbolt` (full-shallow) | 76 | 0 | 76 | 0 | 0 | 0 | 0 | 0 | 0 | 76 |
| [sprite-glow](https://github.com/elringus/sprite-glow) | available | MIT | `20b61d978180372726963760cc8be9aa5d9aa16a` | `work/reference/sprite-glow` (full-shallow) | 5 | 0 | 1 | 4 | 0 | 0 | 0 | 0 | 0 | 5 |
| [pixi](https://github.com/pixijs/pixijs) | available | MIT | `5e6694b9b23ba16d0449d3a7a2ff053d8ed9aaa5` | `work/reference/pixi` (full-shallow) | 15 | 0 | 15 | 0 | 0 | 0 | 0 | 0 | 15 | 15 |
| [phaser](https://github.com/phaserjs/phaser) | available | MIT | `0b1f27c2e65607534674d99ee4e46406e450e9e1` | `work/reference/phaser` (full-shallow) | 20 | 0 | 20 | 0 | 0 | 0 | 0 | 0 | 20 | 20 |
| [tsparticles](https://github.com/tsparticles/tsparticles) | available | MIT | `814efd3b661df2e0594168430926331ff753a0e6` | `work/reference/tsparticles` (full-shallow) | 22 | 0 | 22 | 0 | 0 | 0 | 0 | 0 | 21 | 22 |
| [canvas-confetti](https://github.com/catdad/canvas-confetti) | available | ISC | `20eebad51dde793070c373d594099a7ed8d96e22` | `work/reference/canvas-confetti` (full-shallow) | 10 | 10 | 0 | 0 | 0 | 0 | 0 | 0 | 10 | 10 |
| [proton](https://github.com/drawcall/Proton) | available | MIT | `b4fdef5e5416d70a788978bec0fb4a1be26514b4` | `work/reference/proton` (full-shallow) | 36 | 0 | 36 | 0 | 0 | 0 | 0 | 0 | 36 | 36 |
| [phenomenon](https://github.com/vaneenige/phenomenon) | available | MIT | `3cc0ce8908394768f2e9aa07a3afdffcf71d2326` | `work/reference/phenomenon` (full-shallow) | 1 | 0 | 1 | 0 | 0 | 0 | 0 | 0 | 0 | 1 |
| [pixi-filters](https://github.com/pixijs/filters) | available | MIT | `e9d1ca987864f121680bb0d7e9612c05b37748de` | `work/reference/pixi-filters` (full-shallow) | 37 | 0 | 37 | 0 | 0 | 0 | 0 | 0 | 37 | 37 |
| [pixi-particles](https://github.com/pixijs-userland/particle-emitter) | available | MIT | `0fffdd9d18cabd99e5ee1d5dc94136613d5fcb04` | `work/reference/pixi-particles` (full-shallow) | 27 | 0 | 27 | 0 | 0 | 0 | 0 | 0 | 27 | 27 |
| [three](https://github.com/mrdoob/three.js) | available | MIT | `8c808ac855be78ef06f37f28f4ef5465254e03c9` | `work/reference/three` (full-shallow) | 46 | 0 | 46 | 0 | 0 | 0 | 0 | 0 | 46 | 46 |
| [babylon](https://github.com/BabylonJS/Babylon.js) | available | Apache-2.0 | `edbb1cbe3a7035aa888b9b827abc714c1d3a0a08` | `work/reference/babylon` (full-shallow) | 15 | 0 | 15 | 0 | 0 | 0 | 0 | 0 | 0 | 15 |
| [playcanvas](https://github.com/playcanvas/engine) | available | MIT | `3077c94ae933630739f514d009efd64c1743c885` | `work/reference/playcanvas` (blobless-sparse) | 24 | 0 | 24 | 0 | 0 | 0 | 0 | 0 | 24 | 24 |
| [postprocessing](https://github.com/pmndrs/postprocessing) | available | Zlib | `a1f103559d15cf56cbcbb15d4373711b09418f3f` | `work/reference/postprocessing` (full-shallow) | 34 | 0 | 34 | 0 | 0 | 0 | 0 | 0 | 27 | 34 |
| [regl](https://github.com/regl-project/regl) | available | MIT | `581f8071182a8127d37a0cd1d3b035d7e5fef074` | `work/reference/regl` (full-shallow) | 8 | 0 | 8 | 0 | 0 | 0 | 0 | 0 | 7 | 8 |
| [ogl](https://github.com/oframe/ogl) | available | Unlicense | `385ce65c352c70734a36dc98c787fdd1d30ddb3b` | `work/reference/ogl` (full-shallow) | 8 | 0 | 8 | 0 | 0 | 0 | 0 | 0 | 8 | 8 |
| [three-nebula](https://github.com/creativelifeform/three-nebula) | available | MIT | `1264b628eaace16365f6ccd07df174f5544b2a86` | `work/reference/three-nebula` (full-shallow) | 19 | 0 | 19 | 0 | 0 | 0 | 0 | 0 | 0 | 19 |
| [three-quarks](https://github.com/Alchemist0823/three.quarks) | available | MIT | `9d0445c5949c7da570f412ad7007efecd0357886` | `work/reference/three-quarks` (full-shallow) | 17 | 0 | 17 | 0 | 0 | 0 | 0 | 0 | 17 | 17 |
| [vfx-js](https://github.com/fand/vfx-js) | available | MIT | `b0a966a4c4659e7d812b9e3993e124eff145fabd` | `work/reference/vfx-js` (full-shallow) | 37 | 0 | 37 | 0 | 0 | 0 | 0 | 0 | 37 | 37 |
| [shader-particle-engine](https://github.com/squarefeet/ShaderParticleEngine) | available | MIT | `05c3cbfdb44dff33b7b597452f81c0216da96e59` | `work/reference/shader-particle-engine` (full-shallow) | 14 | 0 | 14 | 0 | 0 | 0 | 0 | 0 | 13 | 14 |
| [effekseer](https://github.com/effekseer/Effekseer) | available | MIT | `b5700082b49bc5f919610880dafddc90211a9a4e` | `work/reference/effekseer` (full-shallow) | 90 | 0 | 29 | 61 | 0 | 0 | 0 | 0 | 61 | 90 |
| [particle-editor](https://github.com/pixijs-userland/particle-emitter-editor) | available | MIT | `b61b1e7b66e79ea2002cda514f2fd0609121f40e` | `work/reference/particle-editor` (full-shallow) | 20 | 0 | 20 | 0 | 0 | 0 | 0 | 0 | 19 | 20 |
| [phaser-particle-editor](https://github.com/koreezgames/phaser3-particle-editor) | reference-only | MIT | `a80eb7d043d93792ed0d5fe44a3b1e72124b9943` | `work/reference/phaser-particle-editor` (full-shallow) | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 |
| [lottie](https://github.com/airbnb/lottie-web) | available | MIT | `bede03d25d232826e0c9dca1733d542d8a7754fb` | `work/reference/lottie` (full-shallow) | 8 | 0 | 0 | 0 | 0 | 8 | 0 | 0 | 0 | 8 |
| [spine](https://github.com/EsotericSoftware/spine-runtimes) | reference-only | — | `2086ed6d2cb710e37fb30d9f5fb0539eb2065888` | `work/reference/spine` (full-shallow) | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 |
| [rive](https://github.com/rive-app/rive-flutter) | reference-only | MIT | `5551515e5839ab7081a90dde539862c6e6ed591c` | `work/reference/rive` (full-shallow) | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 |
| [rive-react](https://github.com/rive-app/rive-react) | reference-only | MIT | `e41fe0c960165c353ae24eaadc63f25fddfccfa6` | `work/reference/rive-react` (full-shallow) | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 |
| [thebookofshaders](https://github.com/patriciogonzalezvivo/thebookofshaders) | reference-only | — | `5a537e76d7367dbbcda537723394b5dc03114449` | `work/reference/thebookofshaders` (full-shallow) | 134 | 0 | 0 | 0 | 134 | 0 | 0 | 0 | 134 | 134 |
| [3d-shaders](https://github.com/lettier/3d-game-shaders-for-beginners) | available | BSD-3-Clause | `29700852da7b730ed7c539efc6b31e08cb3ab684` | `work/reference/3d-shaders` (full-shallow) | 21 | 0 | 21 | 0 | 0 | 0 | 0 | 0 | 0 | 21 |
| [awesome-creative](https://github.com/terkelg/awesome-creative-coding) | reference-only | — | `9643124b4a883e20dfb1b79df69505418728dbeb` | `work/reference/awesome-creative` (full-shallow) | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 |
| [keijiro-skinner](https://github.com/keijiro/Skinner) | available | MIT | `4f1b8656985d89c92f31d20e93ca1b1446c4640e` | `work/reference/keijiro-skinner` (full-shallow) | 4 | 0 | 3 | 0 | 0 | 1 | 0 | 0 | 4 | 4 |
| [keijiro-kino](https://github.com/keijiro/Kino) | available | Unlicense | `2e0dff770d98ff1c4df9290d865ef27395d2061c` | `work/reference/keijiro-kino` (full-shallow) | 8 | 0 | 7 | 0 | 0 | 1 | 0 | 0 | 5 | 8 |
| [keijiro-kino-glitch](https://github.com/keijiro/KinoGlitch) | available | MIT | `e102950361c260aba8967d55f14212b5a70f4cce` | `work/reference/keijiro-kino-glitch` (full-shallow) | 2 | 0 | 2 | 0 | 0 | 0 | 0 | 0 | 2 | 2 |
| [keijiro-noise](https://github.com/keijiro/NoiseShader) | available | MIT | `550100d4a74de1ba90eb1b8e90f25f9dbeec28d2` | `work/reference/keijiro-noise` (full-shallow) | 5 | 0 | 5 | 0 | 0 | 0 | 0 | 0 | 0 | 5 |
| [keijiro-klak](https://github.com/keijiro/Klak) | available | MIT | `b38ec4dbc0c614fd6fba08c44ddef80783855c02` | `work/reference/keijiro-klak` (full-shallow) | 5 | 0 | 2 | 0 | 0 | 3 | 0 | 0 | 0 | 5 |
| [awesome-unity-shader](https://github.com/QianMo/Awesome-Unity-Shader) | reference-only | — | `2e37041035cc4708aff39a5b4387cc8f47c728a8` | `work/reference/awesome-unity-shader` (full-shallow) | 13 | 0 | 0 | 0 | 0 | 13 | 0 | 0 | 0 | 13 |
| [the-forge](https://github.com/ConfettiFX/The-Forge) | available | Apache-2.0 | `cd5046893faba2dc7869243873bf01f02a6f0df9` | `work/reference/the-forge` (blobless-sparse) | 8 | 0 | 8 | 0 | 0 | 0 | 0 | 0 | 0 | 8 |
| [shaders](https://github.com/shader-effects-inc/shaders) | available | MIT | `a5a5a33ea70d42497e746e48f640ca5fd34d845b` | `work/reference/shaders` (full-shallow) | 201 | 0 | 201 | 0 | 0 | 0 | 0 | 0 | 201 | 201 |
| [code-fx](https://github.com/wjy6290/code-fx) | available | MIT | `68ba18fe2aa240a0c4358e797582eaccbced67e8` | `.` (repo) | 3 | 3 | 0 | 0 | 0 | 0 | 0 | 0 | 3 | 3 |

> 检出模式：`full-shallow`（常规 `--depth 1` 克隆）、`blobless-sparse`（`--filter=blob:none` +
> `sparse-checkout` 已核查路径）、`full-history`（Pixelfx 上游，为解析 PixelForge 依赖 SHA 做过一次
> `fetch --unshallow`）。逐项目未采用原因见目录各项目 `notAdoptedReasons`。
<!-- catalog:projects:end -->

> 许可列是核实后的 SPDX；`—` 表示无 OSI/SPDX 许可证或自定义许可（GitHub API 的原始值 `NOASSERTION` 记录在
> 对应项目 `license.apiSpdx`）。逐项目未采用原因见目录 `notAdoptedReasons`；检出列括注 `full-shallow` /
> `blobless-sparse` / `full-history` 三种模式。

字段：`discovered` 发现条目 / `native` 可原生运行 / `adapt` 适配候选 / `offline` 离线预览 /
`links` 仅官方预览链接 / `index` 仅索引 / `dup` 归并重复 / `blocked` 阻塞 / `preview` 有官方预览 URL 的条目 /
`source` 有固定提交源码路径的条目。**可实际播放**口径见 §9 汇总；链接与索引条目单独汇总。

## 10. 重点核查记录

### 10.1 pixelfx（上游）

- 固定 commit：`5294518ce7c72e48b6100a744596e0acf57f2826`（`git -C work/reference/pixelfx rev-parse HEAD`）。
- 目录：21 个分类、**244 个特效**；`src/fx/index.js` 的 registry 与 `docs/CATALOG.md` 244 行一一对应，无缺漏/重复；
  文件口径为 `src/fx/**/*.js` 去掉 `_lib.js`、`index.js`、`categories.js`。
- 许可：MIT（`LICENSE`，Copyright (c) 2026 Patch）；`NOTICE.md` 声明 `src/core/sim.js` 与标注特效改编自
  Sprite Fusion（Hugo Duprez, MIT）、`src/core/act.js` 借鉴 Hollow Crown（MIT）；`gallery/fonts` 的 Patch Pixel
  字体**不在 MIT 范围**（画廊未使用）。
- 连接键：`pixelfx:lightning/lightning-strike`、`pixelfx:moves/fireball-throw` 均存在且可溯源。
- 预览：官方画廊 <https://patch-gg.github.io/pixelfx/> 的 hash 只到分类，故条目 `previewScope=category`；
  每条另备固定提交 `sourceUrl`。

### 10.2 Jeff FX forge（31 个 preset）

- 固定 commit：`692db658bed853ffb4258f47852253ffcd51c8a9`；`list()` 全量 31 个 preset，分组
  **武侠与忍术 11 / 重火力 4 / 烟花 16**（`src/presets/{wuxia,heavy,fireworks}.js` + `CATEGORIES`）。
- 渲染契约：`list()` / `get()` / `makeJob()` / `renderAll()`；`makeJob(...).frame(f)` 返回
  `{pixels: Uint8ClampedArray(RGBA), opaque, edge, bbox}`，`job` 带 `w/h/frameCount/fps/loop/origin/durations`。
  `src/index.js` 顶层依赖 `src/stage/demo.js`（`composeDemo/hasDemo/SHOWS`，演示角色 `hero_atlas` CC0、
  `straw_target` MIT）。**去除舞台依赖的入口**：直接 `src/core/renderer.js` 的 `makeJob` + 13 个
  `src/modules/*.js` + 3 个 `src/presets/*.js`（已验证 31 preset 全量加载、无第三方依赖、Node/浏览器均可）；
  需要演示角色时才走 `src/index.js` 的 `renderDemo`。
- 样本实测（由验证工具按目录记录的帧号渲染并逐帧比对；early/mid/late 是目录 `samples[].early/mid/late` 的 `frame`）：

<!-- catalog:jeff:samples:start -->
| 样本 | 尺寸 | 时长 | 帧号 e/m/l | opaque e/m/l | 二次渲染 | 与目录记录（opaque+hash） |
|---|---|---|---|---|---|---|
| `flying_dragon` | 288×280 | 2.467s @ 30fps | 0 / 36 / 70 | 15 / 3242 / 30 | 一致 | 一致 |
| `taiji_formation` | 384×224 | 2s @ 30fps | 1 / 30 / 57 | 10 / 8119 / 64 | 一致 | 一致 |
| `grenade_frost` | 512×240 | 1.767s @ 30fps | 0 / 26 / 50 | 7 / 103 / 37 | 一致 | 一致 |
| `firework_willow` | 176×240 | 4.4s @ 20fps | 0 / 44 / 71 | 13 / 1565 / 6 | 一致 | 一致 |

> 由 `node tools/verify-reference-catalog.mjs` 实跑：**无 stage 入口**
> `src/core/renderer.js` 的 `makeJob` + 13 个 `src/modules/*.js` + 3 个 `src/presets/*.js`（31 preset 全量加载）。
> 验证器读取目录中四个样本的 recorded `frame`、`opaque`、`rgbaSha`，渲染同帧并逐项比对；缺记录、帧号非法、
> opaque 或 SHA 不符都会非零退出（见 §11 的改错哈希回归）。
<!-- catalog:jeff:samples:end -->

- seed / 主色板：`globals.seed` 与 `palette_main` 为官方参数；4 个样本里 3 个 seed 改变出帧、4 个换主色板均改变出帧
  （`grenade_frost` 在该样本中点帧 seed 不改变可见像素——如实记录，不代表无 seed 参数）。
- 素材范围（`NOTICE.md`）：代码/预设/文档 MIT；`dragon_claw_map.js` 维护者原画描出、MIT；演示角色 CC0；
  稻草人代码绘制、MIT；参考 pixelfx / Sprite Fusion / Hollow Crown（均 MIT，未复制文件）；1.x Godot 分支的第三方
  演示素材不属于本 JS 库。**画廊使用独立特效，展示角色/字体/场景素材按上述范围执行**。

### 10.3 Pixel VFX Codex（138 条目 + pack）

- 固定 commit：`7636ee640563ecdb018e3afb6e8a92f260e4f4bc`（`rev-parse HEAD`）；`data/meta.json` **138 条**
  与 `fx/` **138 个定义**一一对应，`PXFX.define` 全量加载成功、无缺漏/重复。
- pack：**game 64**（00GameDevs 再创作）+ **ultimate 28** + **mass 10** + **scale 12** + **twist 12** +
  **armory 12** = 138；原版/再创作区分：64 条再创作、74 条原创（`pack` 字段 + README 说明）。
- 许可：GitHub API 的 SPDX 值 `NOASSERTION` 只是检索线索；固定版本 `LICENSE` 正文核实为 **MIT**
  （Copyright (c) 2026 Pixel VFX Codex contributors），并内嵌第三方声明：
  ① 64 个 00GameDevs 特效为像素再创作，名称/描述/配色/时长来自其目录，原始导出代码 MIT（Copyright (c) 2026
  00GameDevs；其站点 UI/品牌/头像/宣传图不在许可内）；② `engine/pxfx.js` 改编 pixel-plays `engine.js` 的
  4×4 Bayer、hue-shifted ramp、噪声、球体着色/投影/深度缓冲边缘（MIT，Copyright (c) 2026 Amir Mushich；
  pixel-plays 音乐非 MIT 且未使用）。
- `PXFX.define` 与独立渲染器接入成本：`PXFX.define({id, loop, beats, view, stage, palette, timeline, layers,
  params, draw(p,t)})` 是纯函数式定义；`engine/pxfx.js` 是**无 DOM 的软件渲染器**（在 Node `vm` 中加载成功，
  `tools/snap.mjs` 直接输出 PNG），`View(canvas|null,w,h)` + `View.renderAt(def,t,timing)` 得到 Uint32 RGBA
  （3D 240×150 / 2.5D 240×150 / 2D 160×100 三机位）。适配成本 = vendored `engine/pxfx.js`（约
  77.8 KB）+ `engine/kit.js`（约 87.9 KB）+ 单特效 `fx/<id>.js`；无 npm 依赖、无 DOM，
  但输出是带透视/等距舞台的整幅画面，不是透明叠加素材，需要一次封装。
- 可复现样本（Node 直渲 3D 机位、3 帧、每帧 changed pixels 均 > 0，二次渲染 SHA 一致）：

<!-- catalog:codex:samples:start -->
| 样本 | pack | display 时长 | changed pixels early/mid/late | 二次渲染 |
|---|---|---|---|---|
| `fireball` | game | 2.86s | 9077 / 8690 / 8925 | 一致 |
| `impact-frame` | game | 2.36s | 6870 / 1779 / 6803 | 一致 |
| `sword-rain` | mass | 4.71s | 35739 / 27330 / 20589 | 一致 |
| `petal-blade-storm` | ultimate | 4.51s | 6902 / 7181 / 7059 | 一致 |

> 由 `node tools/verify-reference-catalog.mjs` 实跑：`engine/pxfx.js` + `engine/kit.js` 在 Node `vm` 中加载，
> 138 个 `PXFX.define` 与 `data/meta.json` 一一对应；验证器读取目录样本的 recorded `t`、`changedPixels`、`sha256`，
> 在 3D 机位 240×150 下渲染同一时刻并逐帧比对；缺记录或任何一帧像素数/哈希不符都会非零退出。
<!-- catalog:codex:samples:end -->

- 展示建议：64 条再创作 → `offline-preview`（MIT 代码可预渲染，署名 00GameDevs + pixel-plays，不碰其站点 UI/品牌）；
  74 条原创 → `adapt`（接 PXFX 渲染器）或同样离线预览。官方预览为 `https://888wing.github.io/pixel-vfx-codex/#<id>`
  （站点支持 hash 深链，`previewScope=per-effect`）。
- 条目依赖：每个条目自带定义与调色板，共享 `engine/pxfx.js` + `engine/kit.js`；无外部贴图/音乐依赖。

### 10.4 PixelForge AI（AGPL，244 条 pixelfx 重复）

- 固定 commit：`4db32ed4946c00b408ebb8d088d185f6f353be54`；`package.json` 依赖
  `"pixelfx": "github:patch-gg/pixelfx"`，`bun.lock` 解析为短 SHA `a841596`，已核实完整 SHA
  `a84159688af3ca37a4be05a0d422b94451b2e24e`（pixelfx 0.3.0，`src/fx` 与 pinned `5294518` 完全一致、244 个特效）。
- 许可：AGPL-3.0（应用源码）；`LICENSE-ASSETS` 明确 AGPL 只覆盖源码、品牌/宣传图权利保留、第三方依赖（含
  pixelfx）各自许可证。**只作思路/索引参考**。
- 重复处理：244 条全部标记 `recommendedUse=duplicate`，`canonicalEffectId=pixelfx:<id>`；两条 URL 字段分别保留来源：
  - `sourceUrl` ＝ PixelForge 固定版本的**原始来源**：`https://github.com/Suturobery/pixelforge-ai/blob/4db32ed4946c00b408ebb8d088d185f6f353be54/src/lib/pixelforge/vfx-catalog.ts`
    （`src/lib/pixelforge/vfx-catalog.ts` 动态 `import * as index from 'pixelfx/fx/index'`，README 多处声明 244 built-in）。
  - `canonicalUrl` ＝ 固定版本 Pixelfx 的**规范条目来源**：`https://github.com/patch-gg/pixelfx/blob/5294518ce7c72e48b6100a744596e0acf57f2826/src/fx/<id>.js`。
  244 对映射已逐条校验（连接键存在、规范 sourcePath 可追溯），画廊消费的键与 `canonicalEffectId` 均未改变。
- 结论：不新增可展示特效，规范条目指向 pixelfx 的 MIT 版本；没有发现 PixelForge 自有的可辨认特效定义。

### 10.5 code-fx（自研）

- 3 个自创特效：`impacts/splinter-burst`（模拟型 one-shot，200×136，1.5s）、`weather/cinder-drift`（纯函数型
  loop，256×144，8s）、`moves/thousand-swords`（模拟型 one-shot，320×216，1.8s）；均 MIT，全部 `native`。
- 证据：`gallery/manifest.json` 中 `source:"ours"` 的 3 条与 `fx/` 源码一一对应；画廊 <https://wjy6290.github.io/code-fx/>。

### 10.6 枚举差异、降级与未通过项

- **上游声称 vs 实际核对**：pixelfx README 声称 244 → registry 244（一致）；Jeff FX 31 → `list()` 31
  （武侠与忍术 11 / 重火力 4 / 烟花 16，一致）；Pixel VFX Codex 138 → `data/meta.json` + `fx/` 138
  （packs 64/28/10/12/12/12，一致）；PixelForge 声称 244 → 依赖 pixelfx（a841596，244，一致）；
  code-fx 画廊 247 = 上游 244 + 自研 3。**没有发现声称数量与实际 registry 的差异**。
- **共享检出（本轮实测）**：主仓库 `work/reference/` 集中 **45/45 外部参考检出**，逐个核对 `origin`、
  `HEAD`、工作区干净、浅克隆/稀疏状态与目录 `sourcePath`：**42 完整浅拉 + 3 个 blobless-sparse**
  （the-forge、playcanvas、pixel-water-demo）。**Pixelfx 上游单独存放 `references/pixelfx/`**
  （full-history，`5294518…`，为解析 PixelForge 的 pixelfx 依赖 SHA 做过一次 `fetch --unshallow`；
  HEAD 仍为锁定 commit）。
- **pixel-water-demo 已恢复**：审计命令
  `git -c http.version=HTTP/1.1 clone --depth 1 --filter=blob:none --sparse https://github.com/winkidney/pixel-art-water-vfx-demo.git <空目标>`
  在空目标复现固定 SHA `d7f6250…`，再 `sparse-checkout set demo docs media`；HEAD 与目录一致，
  **11 条 `sourcePath` 全部存在**。项目仍无 LICENSE/COPYING，保留 11 条 `official-preview` 官方链接展示方式。
- **网络降级（2/45）**：`The-Forge` 与 `playcanvas` 的完整 `--depth 1` 克隆各重试两次均卡在 0 字节
  （大 pack 传输停滞），改用 `--depth 1 --filter=blob:none` + `sparse-checkout` 已核查路径；commit 仍为官方
  HEAD、所有 `sourcePath` 存在、目录证据完整，重跑命令记录在各项目 `evidenceCommands`/`localCheckout`。
  其余 43 个外部仓库完整浅拉成功（含 pixel-water-demo 的稀疏恢复）。
- **GitHub API 限流**：本机匿名 GitHub REST API 额度耗尽（`103.126.92.85`，HTTP 403）。清单星数沿用 2026-12-02
  API 抓取值；仓库核查改用**官方仓库 git 检出**（同一官方树）+ LICENSE/NOTICE/registry/示例文件作为证据，
  工具用 `git ls-remote/rev-parse/ls-tree` 做等价核验。这是本轮唯一的方法替代，未降低 commit 级可追溯性。
- **Pixel-Composer**：Windows 大小写不敏感文件系统上 `docs/nodes/Iteration` vs `iteration` 等文档路径冲突
  （git 警告）；示例/预设文件齐全，不影响目录。
- **未通过项**：无。最终验收费项（47 项目 / 1743 唯一连接键 / 244 规范映射 / 两条 Pixelfx 连接键 / sourcePath /
  统计 / Jeff 与 Codex 各 4 个样本的三帧帧号·像素数·哈希）以 `node tools/verify-reference-catalog.mjs` 输出为准：
  完整模式本轮 **401 checks、0 错误、0 警告**；三项目子集模式 **114 checks、0 错误**（跳过 43 个检出）。

## 11. 取源与验证命令（可复制运行）

取源（默认浅拉；`--pinned` 从 `catalog/references.json` 读取锁定 SHA 精确检出）：

```bash
node tools/fetch-references.mjs --list                                            # 46 个参考仓库
node tools/fetch-references.mjs --only jeff-fx-forge --pinned --out work/reference
node tools/fetch-references.mjs --only pixelfx jeff-fx-forge pixel-vfx-codex --pinned --out <临时目录>
node tools/fetch-references.mjs --all --pinned --out work/reference               # 全量（较大）
node tools/fetch-references.mjs --only pixi --update                              # 更新已有检出（原有参数）
node tools/fetch-references.mjs --only pixi --proxy http://127.0.0.1:11047        # 网络抖动（原有参数）
```

`--out` 用 `path.resolve(process.cwd(), …)` 解析，Windows 绝对路径、含空格/中文路径、相对路径都可用：

```bash
node tools/fetch-references.mjs --only jeff-fx-forge --pinned --out "D:\refs\code fx\reference"
node tools/fetch-references.mjs --only jeff-fx-forge --pinned --out work/reference
```

`--pinned` 的安全切换规则（不创建 stash / commit；普通切换与回滚都使用
`git checkout --detach --no-overwrite-ignore`，Git 自身也拒绝覆盖 ignored 文件）：

1. `HEAD` 已等于锁定 SHA：**原样保留**（含 ignored 文件），只报告 `local changes kept untouched`。
2. 需要切换：先确认目标 commit 可本地/浅拉取得，再计算目标改动路径与用户改动路径
   （已暂存 + 未暂存 + 未跟踪 + **ignored** 文件），做**同路径、大小写不敏感同路径、文件/目录祖先路径**冲突检测。
   **任一冲突 → 拒绝切换**：检出留在原 commit，逐字节核对用户改动仍保留；输出原/目标 SHA、`user changes verified preserved: yes`
   和 `recovery record created by this run: none`，并给出在空目录复现锁定版本的命令。
3. 无冲突 → `git checkout --detach --no-overwrite-ignore <sha>`；切换前后逐项对比
   `git status --porcelain=v1`、`git diff --cached --binary`、`git diff --binary` 与所有用户文件（含 ignored）的 SHA-256。
   若目标其实仍会覆盖内容、或无法确认用户原始状态/目标改动路径，则在切换前或切换后安全回滚，并报告当前 HEAD、
   用户改动是否核对为保留、是否有恢复记录。
4. **读不到本地文件时禁止切换**：快照对每个已枚举路径做 `lstat` + 读取/`readlink`；`EBUSY`、`EACCES`、`EPERM`、
   枚举为存在的文件意外消失（`ENOENT` 且不在 Git 的暂存/未暂存删除集合中）都会让快照失败并带上相对路径与错误码，
   `--pinned` 在执行任何工作树切换前退出非零。Git 状态中预期的已暂存/未暂存删除允许缺失；符号链接按 `readlink`
   校验链接自身（不跟随目标）。失败输出区分 `original HEAD verified: yes/no` 与 `user changes verified preserved`，
   只有字节与 Git 状态都核对时才报告验证成功。
5. 新检出：`git init + fetch --depth 1 <sha> + checkout --detach`，只含该 commit。

校验（在仓库根目录复制运行，支持指定共享参考根路径；无需 npm 依赖、不联网、不写源文件）：

```bash
# 完整模式：要求全部 46 个参考检出（45 外部 + Pixelfx 上游）
node tools/verify-reference-catalog.mjs \
  --root "G:/personal ai project/code-fx/work/reference" \
  --upstream-root "G:/personal ai project/code-fx/references/pixelfx"

# 另一台设备只拉三个项目时：子集模式仍校验全部 47 项目 / 1743 条目 / 244 映射的目录数据，
# 仅对 --only 列出的项目要求本地检出（origin + HEAD + sourcePath）；其余 43 个检出列为 skipped。
node tools/fetch-references.mjs --only pixelfx jeff-fx-forge pixel-vfx-codex --pinned --out work/reference
node tools/verify-reference-catalog.mjs \
  --root work/reference --upstream-root work/reference/pixelfx \
  --only pixelfx jeff-fx-forge pixel-vfx-codex

# 关闭样本帧渲染 / 写机器可读报告（子集模式同样可用）
node tools/verify-reference-catalog.mjs --root work/reference --upstream-root work/reference/pixelfx \
  --only pixelfx jeff-fx-forge pixel-vfx-codex --no-samples --json-out <已忽略目录>/verify.json
```

全量 vs 子集：完整模式缺任一检出/SHA 不符即报错；子集模式只对 `--only` 项目要求本地检出（origin/HEAD/sourcePath），
但**目录数据始终全量校验**，并输出 `checkouts: N required / M skipped` 与 skipped 列表。
条目的静态 `sourceUrl` 校验**不受子集影响**：始终按各项目官方 `repo` + 固定 `commit` + 条目 `sourcePath` 核对；
`canonicalUrl`（仅重复条目，指向 Pixelfx 规范条目）独立校验。指定项目未检出、SHA 不符、`sourceUrl`/`canonicalUrl`
不符、样本记录缺失或任何一帧像素数/哈希不符都会非零退出。

样本记录格式（目录内已有，无需联网）：Jeff `samples[].early/mid/late = {frame, opaque, rgbaSha}`；
Codex `samples[].frames = [{t, changedPixels, sha256}]`。验证器按这些 recorded 帧号/采样时刻重渲染并逐帧比对。
回归示例（改错一个哈希应当失败）：

```bash
node -e "const fs=require('fs');const c=JSON.parse(fs.readFileSync('catalog/references.json','utf8'));c.projects.find(p=>p.id==='jeff-fx-forge').samples[0].mid.rgbaSha='deadbeefdeadbeef';fs.writeFileSync('<已忽略目录>/bad-catalog.json',JSON.stringify(c));"
node tools/verify-reference-catalog.mjs --root work/reference --upstream-root work/reference/pixelfx \
  --only jeff-fx-forge --catalog <已忽略目录>/bad-catalog.json    # 预期非零：jeff flying_dragon mid frame 36
```

已有工程验证（与本目录无关但交接时一起复验）：

```bash
node tools/setup.mjs                 # 缺少 Pixelfx 沙箱时先准备
node tools/apply-patches.mjs --check
```

### 11.1 本轮返修验收实测（2026-12-02）

| 检查 | 命令 | 结果 |
|---|---|---|
| 清单数量 | `node tools/fetch-references.mjs --list` | 46 references（Codex=MIT、OGL=Unlicense） |
| 完整目录 + 样本校验 | `node tools/verify-reference-catalog.mjs --root <主仓库 work/reference> --upstream-root <主仓库 references/pixelfx>` | **401 checks、0 错误、0 警告**；47 项目 / 1743 条目 / 244 映射 / 2 连接键；Jeff+Codex 各 4 样本三帧帧号·像素数·哈希全部与目录记录一致 |
| 三项目子集校验 | 临时目录只放 pixelfx/jeff/codex 固定检出：`node tools/verify-reference-catalog.mjs --root <临时根> --upstream-root <临时根>/pixelfx --only pixelfx jeff-fx-forge pixel-vfx-codex` | **114 checks、0 错误、0 警告**；`4 required / 43 skipped` 并列出 skipped 项目；两个项目样本仍逐帧比对通过 |
| 子集缺检出 | 移走 `pixel-vfx-codex` 目录后跑上条命令 | 退出 1，报 `required checkout missing` 与该项目的 sourcePath 缺失 |
| 子集错误 SHA | 临时 catalog 把 codex commit 改为错误 SHA 后跑子集 | 退出 1，报 `checkout HEAD ... != catalog commit ...` |
| 代表帧改错哈希 | 临时 catalog 把 Jeff `flying_dragon.mid.rgbaSha` 或 Codex `fireball.frames[0].sha256` 改错后跑对应项目 | 均退出 1，错误定位到 `mid frame 36` / `frame[0] t=0.714s`，其余帧仍通过 |
| 伪造 sourceUrl（未选项目） | 临时 catalog 把 `pixel-composer.effects[0].sourceUrl` 改为 `https://example.test/invalid`，跑三项目子集（pixel-composer 被 skipped） | 退出 1，恰好 1 条错误：`pixel-composer:generator-explosion: sourceUrl is not its own pinned blob (https://example.test/invalid)`；不要求该项目的本地检出 |
| `--pinned` 锁定 ignored 文件（EBUSY） | fixture：base 忽略 `ignored-locked.bin`，target 只改无关跟踪文件；用 `[System.IO.File]::Open(..., 'None')` 独占锁，单独 Node 进程确认 `readFileSync` 返回 `EBUSY`，锁持有期间跑 `--pinned` | 退出 1，HEAD 保持 base；输出 `ignored-locked.bin: read failed (EBUSY)`、`read blocker`、`original HEAD verified: yes`、`user changes verified preserved: no`；解锁后字节哈希、`status --porcelain=v1`、暂存/未暂存 diff、stash 与锁前一致；套件 **12/12 断言通过** |
| `--pinned` 暂存 + 未暂存删除保留 | fixture：`git rm b.txt`（暂存删除）+ 删除 `c.txt`（未暂存），target 只改 `a.txt` | 退出 0，切到目标 SHA；`status` 仍为 `D  b.txt` / ` D c.txt`，diff 字节、stash 前后一致 |
| `--pinned` ignored 文件保护 | 3 个一次性 fixture：ignored 目录/文件/Windows 大小写 与目标文件/目录冲突；另先直接执行 `git checkout --detach --no-overwrite-ignore` | 3/3 退出非 0，HEAD 保持 base，`status`/`diff`/未跟踪/ignored 字节全部不变；直接 Git 命令同样拒绝；消息含冲突类型、`user changes verified preserved: yes`、`recovery record created: none` 与空目录复现命令；fixture 套件 **37/37 断言通过** |
| `--pinned` 正常混合切换 | base/target 本地 fixture：`AM` 文件 + 独立未暂存 + 未跟踪 + 无冲突 ignored 文件 | 退出 0，切到目标 SHA；`status`、暂存/未暂存 diff 字节、未跟踪/ignored 字节、`git stash list` 前后一致，`AM` 仍为 `AM` |
| `--pinned` 同路径冲突回归 | 本地修改目标也会改的 `a.md` | 退出非 0，HEAD/字节不变，消息含 conflict 与“无恢复记录” |
| 主仓库共享检出核对 | 45 个外部项目逐一核对 `origin`/`HEAD`/`sourcePath` | 45/45 可用；42 full-shallow + 3 blobless-sparse；缺失 0；pixelfx 上游单独 `5294518…` |
| 固定 SHA 核对（共享检出） | `--pinned` 对 45 个外部项目执行（`--out` 主仓库 `work/reference`） | 45/45 pinned，HEAD 与 remote 均与目录一致 |
| 目录规模与连接键 | `verify-reference-catalog.mjs` | 47 项目 / 1743 唯一条目 / 244 规范映射 / 2 条 Pixelfx 连接键 |
| 沙箱与补丁 | `node tools/setup.mjs`；`node tools/apply-patches.mjs --check` | 沙箱就绪；补丁 2/2 already in place（exit 0） |

## 12. 许可提醒

- **MIT / Apache-2.0 / ISC / Zlib / CC0**：可安全参考、复用、二次开发（保留版权声明）。
- **AGPL-3.0**（PixelForge AI）：只做思路参考，不复制代码；网络分发传染性注意。
- **NOASSERTION**：不能只看 GitHub API 字段。Pixel VFX Codex 的 API 原始值 `NOASSERTION` 保留在
  `license.apiSpdx` 作为检索记录，固定版本 `LICENSE` 正文核实为 **MIT + 00GameDevs/pixel-plays 第三方声明**；
  OGL 的原始值同为 `NOASSERTION`，按固定版本 README + package.json 核实为 **Unlicense**；
  thebookofshaders 的 `NOASSERTION` 对应自定义 All-rights-reserved（非 OSS，仅链接）。
- **无 LICENSE / 自定义许可**（pixel-water-demo、Spine Runtimes、awesome-creative、awesome-unity-shader、
  thebookofshaders）：只参考思路，不复制代码；Spine Runtimes 为 Esoteric Software 自定义许可，非标准 OSS；
  pixel-water-demo 无 LICENSE/COPYING，仅官方链接展示。
- **素材权利受限**：Jeff FX 的 1.x Godot 分支第三方演示素材、pixelfx 的 Patch Pixel 字体、Pixel VFX Codex 的
  00GameDevs 站点 UI/品牌/宣传图、pixel-plays 音乐，均不在相应代码许可内，未纳入目录的可展示范围。
- 转载/借用美术或代码时，在 [NOTICE.md](../NOTICE.md) 补署名（同 `patches/` 的做法）。

## 13. 交接信息（给画廊 / 样板 / 集成会话）

<!-- catalog:handoff:start -->
- **分支 / 检查点**：`codex/fx-reference-intake`（已合入 `origin/main` 的最新基线）。
  精确 SHA 用 `git rev-parse HEAD` / `git rev-parse origin/codex/fx-reference-intake` 获取（本文件不能自引用所在提交）；
  上一轮审计基线：`2e403492cad79701eda908e253c237e26f9fbb94`；更早基线：`69f551c5310d4eb83fdc6ca59c1fe11352afb8d1`。
- **产物**：`catalog/references.json`（47 项目 / 1743 条，SHA-256 `3dc12ab8e1ee368d7d1097b7b7d097d0f6e02bec30ef09e7a86a7d8bab9e6ef7`）、
  `tools/fetch-references.mjs`、`tools/verify-reference-catalog.mjs`、本文档。
- **共享检出（本机绝对路径）**：外部 45 份 `G:\personal ai project\code-fx\work\reference\`；
  Pixelfx 上游 `G:\personal ai project\code-fx\references\pixelfx\`（commit `5294518ce7c72e48b6100a744596e0acf57f2826`）。
  独立 worktree 的忽略目录不共享；主仓库 `work/reference/` 已集中 45/45 外部项目，同机其他会话可直接读取。
  其中 3 个 sparse 检出：the-forge、playcanvas、pixel-water-demo（后者 11 条 sourcePath 全部存在）。
- **最先可接入的固定版本与入口**：
  1. pixelfx `5294518ce7c72e48b6100a744596e0acf57f2826` → `src/fx/index.js` (244) + `src/core/index.js`（画廊已接入）。
  2. Jeff FX `692db658bed853ffb4258f47852253ffcd51c8a9` → **无 stage 入口** `src/core/renderer.js` + `src/modules/*.js` + `src/presets/*.js`。
  3. Codex `7636ee640563ecdb018e3afb6e8a92f260e4f4bc` → `engine/pxfx.js` + `engine/kit.js` + `fx/<id>.js`（Node vm 可直渲；64 条再创作建议先离线预览）。
- **另一台设备只重现所需项目**（仓库内，先 `git fetch origin && git checkout codex/fx-reference-intake`）：
  ```bash
  node tools/fetch-references.mjs --only pixelfx jeff-fx-forge pixel-vfx-codex --pinned --out work/reference
  node tools/verify-reference-catalog.mjs \
    --root work/reference --upstream-root work/reference/pixelfx \
    --only pixelfx jeff-fx-forge pixel-vfx-codex
  ```
  子集模式仍全量校验 47 项目 / 1743 条目 / 244 映射，只对 `--only` 项目要求本地检出；输出 `4 required / 43 skipped`
  与 skipped 列表。指定项目缺检出或 SHA 不符会非零退出。主仓库共享目录（45 外部 + 上游单列）用完整模式：
  ```bash
  node tools/verify-reference-catalog.mjs \
    --root "G:/personal ai project/code-fx/work/reference" \
    --upstream-root "G:/personal ai project/code-fx/references/pixelfx"
  ```
- **进度**：47/47 项目已核查；外部 45/45 检出可用
  （42 完整浅拉 + 3 sparse），Pixelfx 上游单独 full-history 核对；无 blocked。
- **需画廊确认**：① 离线预览的产量/分辨率与存放位置（不入库）；② Codex 三机位是否只取 2D/2.5D；
  ③ AGPL/许可受限项目是否只放链接卡片；④ 自研 3 个特效与上游 244 个的展示分组。
<!-- catalog:handoff:end -->

---

*相关文档：[`06` 资产池扩充可行性](06-effect-asset-expansion.md) · [`02` 平台接入](02-platform-integration.md)*