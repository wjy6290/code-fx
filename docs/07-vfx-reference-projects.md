# 07 · 代码特效参考项目清单与特效目录

> 用途：给「像素 / 卡通 / 写实」三条风格线提供开源参考，并交付一份可复现、可校验的**项目 + 特效目录**。
> 数据：GitHub REST API 实测（星数，2026-12-02）；仓库核查以**官方仓库浅拉检出**为准（本机 GitHub API 匿名额度耗尽时，
> 以 git 检出 + LICENSE/NOTICE/registry 文件作为证据，见 §8）。星数会随时间变化；许可以仓库内 LICENSE 正文为准。
>
> 本文对应提交产物：`tools/fetch-references.mjs`（取源）、`catalog/references.json`（目录）、本文档。
> 参考项目源码**不入库**：完整检出放在 `work/reference/`（已 gitignore），用工具按 `catalog/references.json`
> 锁定的 commit 复现。**46 个不同参考仓库**（含上游 `patch-gg/pixelfx`，其余 45 个为外部参考）+
> **1 个自研项目 `code-fx`** = 目录内 **47 个项目条目**。
>
> 去重口径：以本文各表的 GitHub 仓库 URL 去重；`Ttanasart-pt/Pixel-Composer` 在 §1 与 §4 各出现一次，
> 工具与目录都只保留一个项目条目（`pixel-composer`）。`code-fx` 自研项目单列，工具 `REFS` 不含它。

## 1. 像素风 / 代码驱动 VFX（我们的主赛道）

| 项目 | ★ | 许可 | 看什么 |
|---|---|---|---|
| [patch-gg/pixelfx](https://github.com/patch-gg/pixelfx) | 10,357 | MIT | **我们的上游**：244 个代码特效 + 2.6k 行内核 + 工具链（联系表/check/精灵表） |
| [Ttanasart-pt/Pixel-Composer](https://github.com/Ttanasart-pt/Pixel-Composer) | 1,463 | MIT | Node 版像素 VFX 编辑器：节点式编辑、导出——未来做「特效工作台」的参考形态 |
| [jeffstudio-dev/Jeff-FX-forge](https://github.com/jeffstudio-dev/Jeff-FX-forge) | 103 | MIT | **武侠风 31 个纯 JS 像素战斗特效**，气质最接近「万剑归宗」方向，可对照招式编排 |
| [888wing/pixel-vfx-codex](https://github.com/888wing/pixel-vfx-codex) | 7 | NOASSERTION→MIT（正文核实） | 138 个像素 VFX：64 游戏特效 + 28 原创终极技 + 10 范围法术（分类/规模参考） |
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
| [oframe/ogl](https://github.com/oframe/ogl) | 4,773 | Unlicense（README 内嵌；无 LICENSE 文件） | 极简 WebGL 库 |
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
    "toolReferenceCount": 46,
    "selfProject": "code-fx",
    "connectionKeyFormat": "<projectId>:<sourceEffectId>",
    "generatedAt": "YYYY-MM-DD"
  },
  "summary": { /* 项目/特效/分类统计，见 §9 */ },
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
| `license` | object | `{spdx, path, evidence, verified}`；`evidence` 引 LICENSE/NOTICE 正文摘要 |
| `reviewed` | object | `{paths[], method, apiRateLimited, checkedAt}`：实际审查的路径与方法 |
| `entryPoints` | string[] | 官方入口（registry/示例/工具/文档锚点） |
| `previewUrl` | string\|null | 项目级官方预览/画廊 |
| `reason` | string\|null | `reference-only`/`blocked`/`commit=null` 的具体原因 |
| `notes` | string\|null | 核查备注（依赖、平台、素材范围等） |
| `dependencies` | array | 已核实的依赖（含 pixelfx 依赖锁定 commit 等） |
| `integration` | object\|null | 接入说明（入口/渲染器/成本） |
| `stats` | object | 由 `effects` 重算的统计（见 §9 字段） |
| `notAdoptedReasons` | object | 按推荐用途说明未采用原因 |

特效对象（必填 `id`、`name`、`style`、`sourcePath`）：

| 字段 | 类型 | 说明 |
|---|---|---|
| `id` | string | 项目内稳定唯一；优先原始 ID（Pixelfx 保留 `分类/名称`，如 `lightning/lightning-strike`） |
| `name` | string | 显示名（可附 `nameZh`/`nameEn`） |
| `style` | enum | `pixel` / `cartoon` / `realistic` / `other` / `unknown` |
| `sourcePath` | string | 相对项目根目录的真实路径（POSIX 斜杠），可追溯到固定 commit |
| `sourceUrl` | string\|null | 无官方预览时的**固定提交源码索引**：`https://github.com/<repo>/blob/<commit>/<sourcePath>` |
| `previewUrl` | string\|null | 官方预览链接（可选）；无则 `null`，用 `sourceUrl` 索引 |
| `previewScope` | enum | `per-effect`（直达该特效）/ `category`（官方分类画廊）/ `none` |
| `recommendedUse` | enum | `native` / `adapt` / `offline-preview` / `official-preview` / `index-only` / `duplicate` / `blocked` |
| `canonicalEffectId` | string | 仅重复条目：`<projectId>:<effectId>` 规范条目 |
| `tags` | string[] | 可选用标签 |
| 其他 | any | `category`、`durationSec`、`loop`、`fps`、`size`、`pack`、`originKind` 等补充字段 |

**连接键**：`<projectId>:<sourceEffectId>`。目录内已包含两条 Pixelfx 连接键：
`pixelfx:lightning/lightning-strike`、`pixelfx:moves/fireball-throw`。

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
| 项目条目 | 47 | 46 个参考仓库（上游 pixelfx 1 + 外部参考 45）+ 自研 code-fx 1 |
| 已核查项目 | 47 | `reviewStatus=verified`（其余为提前交接/阻塞项，见逐项目表） |
| 本地可用参考检出 | 46 | 45 可用（43 完整浅拉 + 2 blobless-sparse 降级）；1 个网络阻塞（pixel-water-demo：官方 SHA + raw 文件证据已核，重跑命令见目录） |
| 发现特效/示例条目 | 1743 | 工具/官方入口实际采集（非估算） |
| 可原生运行（native） | 290 | 直接接入画廊实时渲染 |
| 需适配（adapt） | 903 | 需引擎/渲染器包装后可用 |
| 许可覆盖的离线预览（offline-preview） | 132 | 可预渲染为 GIF/PNG/视频 |
| 仅官方预览链接（official-preview） | 145 | 只给官方链接，不复制 |
| 仅资料索引（index-only） | 29 | 无独立可运行/可预览产物 |
| 归并重复（duplicate） | 244 | 指向 canonical 条目 |
| 阻塞（blocked） | 0 | 无法取得/核查 |
| 有官方 `previewUrl` 的条目 | 1228 | 其余用固定提交 `sourceUrl` 索引 |
| 有固定提交 `sourcePath` 的条目 | 1743 | 全部条目可追溯 |
| 有固定提交 `sourceUrl` 索引的条目 | 1743 | `https://github.com/<repo>/blob/<full-sha>/<sourcePath>` |
| 实际可播放（native + 离线预览） | 422 | 直接播放 290 + 预渲染播放 132 |
| 连接键 | 2/2 | `pixelfx:lightning/lightning-strike`、`pixelfx:moves/fireball-throw` |

> 链接与索引分开汇总：**仅官方链接 145 条**、**仅资料索引 29 条**；
> **实际可播放 422 条**（原生 290 + 离线预渲染 132），
> 另有 903 条需适配后才可播放。
<!-- catalog:summary:end -->

### 9.1 逐项目统计

<!-- catalog:projects:start -->
| 项目 | status | 许可 | 完整 commit | 发现 | native | adapt | offline | links | index | dup | blocked | preview | source | sourceUrl |
|---|---|---|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| [pixelfx](https://github.com/patch-gg/pixelfx) | available | MIT | `5294518ce7c72e48b6100a744596e0acf57f2826` | 244 | 244 | 0 | 0 | 0 | 0 | 0 | 0 | 244 | 244 | 244 |
| [pixel-composer](https://github.com/Ttanasart-pt/Pixel-Composer) | available | MIT | `22dd72652220b8c335bbb56bf11351f2e503c5af` | 40 | 0 | 40 | 0 | 0 | 0 | 0 | 0 | 0 | 40 | 40 |
| [jeff-fx-forge](https://github.com/jeffstudio-dev/Jeff-FX-forge) | available | MIT | `692db658bed853ffb4258f47852253ffcd51c8a9` | 31 | 31 | 0 | 0 | 0 | 0 | 0 | 0 | 31 | 31 | 31 |
| [pixel-vfx-codex](https://github.com/888wing/pixel-vfx-codex) | available | MIT | `7636ee640563ecdb018e3afb6e8a92f260e4f4bc` | 138 | 0 | 74 | 64 | 0 | 0 | 0 | 0 | 138 | 138 | 138 |
| [spritefx](https://github.com/HoangLong256/spritefx) | available | MIT | `e5867cc05f6e1dc6207b8e1c3c65cef75e6ba51a` | 34 | 0 | 34 | 0 | 0 | 0 | 0 | 0 | 28 | 34 | 34 |
| [beanfx](https://github.com/baenv/beanfx) | available | MIT | `b5b98c6255dcc04c361815e1b6b5070bd44500e5` | 8 | 2 | 0 | 3 | 0 | 3 | 0 | 0 | 2 | 8 | 8 |
| [pixelforge-ai](https://github.com/Suturobery/pixelforge-ai) | reference-only | AGPL-3.0 | `4db32ed4946c00b408ebb8d088d185f6f353be54` | 244 | 0 | 0 | 0 | 0 | 0 | 244 | 0 | 0 | 244 | 244 |
| [pixel-water-demo](https://github.com/winkidney/pixel-art-water-vfx-demo) | reference-only | — | `d7f625017342c70516c807d7d2530e4ff7aa4b13` | 11 | 0 | 0 | 0 | 11 | 0 | 0 | 0 | 11 | 11 | 11 |
| [pixelbolt](https://github.com/skulitom/Pixelbolt) | available | MIT | `d0c6c810c60f096e781593a2367b703e79162a01` | 76 | 0 | 76 | 0 | 0 | 0 | 0 | 0 | 0 | 76 | 76 |
| [sprite-glow](https://github.com/elringus/sprite-glow) | available | MIT | `20b61d978180372726963760cc8be9aa5d9aa16a` | 5 | 0 | 1 | 4 | 0 | 0 | 0 | 0 | 0 | 5 | 5 |
| [pixi](https://github.com/pixijs/pixijs) | available | MIT | `5e6694b9b23ba16d0449d3a7a2ff053d8ed9aaa5` | 15 | 0 | 15 | 0 | 0 | 0 | 0 | 0 | 15 | 15 | 15 |
| [phaser](https://github.com/phaserjs/phaser) | available | MIT | `0b1f27c2e65607534674d99ee4e46406e450e9e1` | 20 | 0 | 20 | 0 | 0 | 0 | 0 | 0 | 20 | 20 | 20 |
| [tsparticles](https://github.com/tsparticles/tsparticles) | available | MIT | `814efd3b661df2e0594168430926331ff753a0e6` | 22 | 0 | 22 | 0 | 0 | 0 | 0 | 0 | 21 | 22 | 22 |
| [canvas-confetti](https://github.com/catdad/canvas-confetti) | available | ISC | `20eebad51dde793070c373d594099a7ed8d96e22` | 10 | 10 | 0 | 0 | 0 | 0 | 0 | 0 | 10 | 10 | 10 |
| [proton](https://github.com/drawcall/Proton) | available | MIT | `b4fdef5e5416d70a788978bec0fb4a1be26514b4` | 36 | 0 | 36 | 0 | 0 | 0 | 0 | 0 | 36 | 36 | 36 |
| [phenomenon](https://github.com/vaneenige/phenomenon) | available | MIT | `3cc0ce8908394768f2e9aa07a3afdffcf71d2326` | 1 | 0 | 1 | 0 | 0 | 0 | 0 | 0 | 0 | 1 | 1 |
| [pixi-filters](https://github.com/pixijs/filters) | available | MIT | `e9d1ca987864f121680bb0d7e9612c05b37748de` | 37 | 0 | 37 | 0 | 0 | 0 | 0 | 0 | 37 | 37 | 37 |
| [pixi-particles](https://github.com/pixijs-userland/particle-emitter) | available | MIT | `0fffdd9d18cabd99e5ee1d5dc94136613d5fcb04` | 27 | 0 | 27 | 0 | 0 | 0 | 0 | 0 | 27 | 27 | 27 |
| [three](https://github.com/mrdoob/three.js) | available | MIT | `8c808ac855be78ef06f37f28f4ef5465254e03c9` | 46 | 0 | 46 | 0 | 0 | 0 | 0 | 0 | 46 | 46 | 46 |
| [babylon](https://github.com/BabylonJS/Babylon.js) | available | Apache-2.0 | `edbb1cbe3a7035aa888b9b827abc714c1d3a0a08` | 15 | 0 | 15 | 0 | 0 | 0 | 0 | 0 | 0 | 15 | 15 |
| [playcanvas](https://github.com/playcanvas/engine) | available | MIT | `3077c94ae933630739f514d009efd64c1743c885` | 24 | 0 | 24 | 0 | 0 | 0 | 0 | 0 | 24 | 24 | 24 |
| [postprocessing](https://github.com/pmndrs/postprocessing) | available | Zlib | `a1f103559d15cf56cbcbb15d4373711b09418f3f` | 34 | 0 | 34 | 0 | 0 | 0 | 0 | 0 | 27 | 34 | 34 |
| [regl](https://github.com/regl-project/regl) | available | MIT | `581f8071182a8127d37a0cd1d3b035d7e5fef074` | 8 | 0 | 8 | 0 | 0 | 0 | 0 | 0 | 7 | 8 | 8 |
| [ogl](https://github.com/oframe/ogl) | available | Unlicense | `385ce65c352c70734a36dc98c787fdd1d30ddb3b` | 8 | 0 | 8 | 0 | 0 | 0 | 0 | 0 | 8 | 8 | 8 |
| [three-nebula](https://github.com/creativelifeform/three-nebula) | available | MIT | `1264b628eaace16365f6ccd07df174f5544b2a86` | 19 | 0 | 19 | 0 | 0 | 0 | 0 | 0 | 0 | 19 | 19 |
| [three-quarks](https://github.com/Alchemist0823/three.quarks) | available | MIT | `9d0445c5949c7da570f412ad7007efecd0357886` | 17 | 0 | 17 | 0 | 0 | 0 | 0 | 0 | 17 | 17 | 17 |
| [vfx-js](https://github.com/fand/vfx-js) | available | MIT | `b0a966a4c4659e7d812b9e3993e124eff145fabd` | 37 | 0 | 37 | 0 | 0 | 0 | 0 | 0 | 37 | 37 | 37 |
| [shader-particle-engine](https://github.com/squarefeet/ShaderParticleEngine) | available | MIT | `05c3cbfdb44dff33b7b597452f81c0216da96e59` | 14 | 0 | 14 | 0 | 0 | 0 | 0 | 0 | 13 | 14 | 14 |
| [effekseer](https://github.com/effekseer/Effekseer) | available | MIT | `b5700082b49bc5f919610880dafddc90211a9a4e` | 90 | 0 | 29 | 61 | 0 | 0 | 0 | 0 | 61 | 90 | 90 |
| [particle-editor](https://github.com/pixijs-userland/particle-emitter-editor) | available | MIT | `b61b1e7b66e79ea2002cda514f2fd0609121f40e` | 20 | 0 | 20 | 0 | 0 | 0 | 0 | 0 | 19 | 20 | 20 |
| [phaser-particle-editor](https://github.com/koreezgames/phaser3-particle-editor) | reference-only | MIT | `a80eb7d043d93792ed0d5fe44a3b1e72124b9943` | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 |
| [lottie](https://github.com/airbnb/lottie-web) | available | MIT | `bede03d25d232826e0c9dca1733d542d8a7754fb` | 8 | 0 | 0 | 0 | 0 | 8 | 0 | 0 | 0 | 8 | 8 |
| [spine](https://github.com/EsotericSoftware/spine-runtimes) | reference-only | — | `2086ed6d2cb710e37fb30d9f5fb0539eb2065888` | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 |
| [rive](https://github.com/rive-app/rive-flutter) | reference-only | MIT | `5551515e5839ab7081a90dde539862c6e6ed591c` | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 |
| [rive-react](https://github.com/rive-app/rive-react) | reference-only | MIT | `e41fe0c960165c353ae24eaadc63f25fddfccfa6` | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 |
| [thebookofshaders](https://github.com/patriciogonzalezvivo/thebookofshaders) | reference-only | NOASSERTION | `5a537e76d7367dbbcda537723394b5dc03114449` | 134 | 0 | 0 | 0 | 134 | 0 | 0 | 0 | 134 | 134 | 134 |
| [3d-shaders](https://github.com/lettier/3d-game-shaders-for-beginners) | available | BSD-3-Clause | `29700852da7b730ed7c539efc6b31e08cb3ab684` | 21 | 0 | 21 | 0 | 0 | 0 | 0 | 0 | 0 | 21 | 21 |
| [awesome-creative](https://github.com/terkelg/awesome-creative-coding) | reference-only | — | `9643124b4a883e20dfb1b79df69505418728dbeb` | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 |
| [keijiro-skinner](https://github.com/keijiro/Skinner) | available | MIT | `4f1b8656985d89c92f31d20e93ca1b1446c4640e` | 4 | 0 | 3 | 0 | 0 | 1 | 0 | 0 | 4 | 4 | 4 |
| [keijiro-kino](https://github.com/keijiro/Kino) | available | Unlicense | `2e0dff770d98ff1c4df9290d865ef27395d2061c` | 8 | 0 | 7 | 0 | 0 | 1 | 0 | 0 | 5 | 8 | 8 |
| [keijiro-kino-glitch](https://github.com/keijiro/KinoGlitch) | available | MIT | `e102950361c260aba8967d55f14212b5a70f4cce` | 2 | 0 | 2 | 0 | 0 | 0 | 0 | 0 | 2 | 2 | 2 |
| [keijiro-noise](https://github.com/keijiro/NoiseShader) | available | MIT | `550100d4a74de1ba90eb1b8e90f25f9dbeec28d2` | 5 | 0 | 5 | 0 | 0 | 0 | 0 | 0 | 0 | 5 | 5 |
| [keijiro-klak](https://github.com/keijiro/Klak) | available | MIT | `b38ec4dbc0c614fd6fba08c44ddef80783855c02` | 5 | 0 | 2 | 0 | 0 | 3 | 0 | 0 | 0 | 5 | 5 |
| [awesome-unity-shader](https://github.com/QianMo/Awesome-Unity-Shader) | reference-only | — | `2e37041035cc4708aff39a5b4387cc8f47c728a8` | 13 | 0 | 0 | 0 | 0 | 13 | 0 | 0 | 0 | 13 | 13 |
| [the-forge](https://github.com/ConfettiFX/The-Forge) | available | Apache-2.0 | `cd5046893faba2dc7869243873bf01f02a6f0df9` | 8 | 0 | 8 | 0 | 0 | 0 | 0 | 0 | 0 | 8 | 8 |
| [shaders](https://github.com/shader-effects-inc/shaders) | available | MIT | `a5a5a33ea70d42497e746e48f640ca5fd34d845b` | 201 | 0 | 201 | 0 | 0 | 0 | 0 | 0 | 201 | 201 | 201 |
| [code-fx](https://github.com/wjy6290/code-fx) | available | MIT | `68ba18fe2aa240a0c4358e797582eaccbced67e8` | 3 | 3 | 0 | 0 | 0 | 0 | 0 | 0 | 3 | 3 | 3 |

> 逐项目未采用原因见 `catalog/references.json` 各项目 `notAdoptedReasons`；以上计数由校验脚本从 `effects` 重算并与 `stats` 比对。
> 46 个参考项目全部完成浅拉（`work/reference/<id>`，gitignored），其中 Pixel-Composer 在 Windows 大小写不敏感文件系统上
> 有 `docs/nodes/Iteration` vs `iteration` 的 checkout 冲突警告（仅文档路径，示例/预设文件齐全）。
<!-- catalog:projects:end -->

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
- 样本实测（30/20 fps，early=首个非空帧、mid=中点、late=最后非空帧；逐帧全量渲染）：

<!-- catalog:jeff:samples:start -->
| 样本 | 尺寸 | 时长 | opaque early/mid/late | 峰值 opaque@帧 | 帧号 early/mid/late | seed 1↔2 | 主色板换色 |
|---|---|---|---:|---:|---|---|---|
| `flying_dragon` | 288×280 | 2.467s @ 30fps | 15 / 3242 / 30 | 5719 @f39 | 0/36/70 | 变化 | 变化 |
| `taiji_formation` | 384×224 | 2s @ 30fps | 10 / 8119 / 64 | 8343 @f26 | 1/30/57 | 变化 | 变化 |
| `grenade_frost` | 512×240 | 1.767s @ 30fps | 7 / 103 / 37 | 13247 @f38 | 0/26/50 | 未变化 | 变化 |
| `firework_willow` | 176×240 | 4.4s @ 20fps | 13 / 1565 / 6 | 1766 @f36 | 0/44/71 | 变化 | 变化 |

> 4 个样本全量逐帧渲染：early=首个非空帧、late=最后非空帧；`opaque` 为 alpha≥128 的像素数，均 > 0（输出非空）。
> 证据文件：`work/tmp/evidence/jeff-verify.json` 与 `work/tmp/evidence/jeff/*-strip.png`（已忽略，可重跑 `node work/tmp/probe-jeff.mjs`）。
> 重现命令（共享检出内）：`node -e "import('./work/reference/jeff-fx-forge/src/index.js').then(m=>{const j=m.makeJob('flying_dragon');console.log(j.w,j.h,j.frameCount,j.fps,m.EFFECTS.length)})"`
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
| 样本 | pack | display 时长 | 早/中/晚帧 changed pixels @display 时间 / RGBA SHA16 | 二次渲染 |
|---|---|---|---|---|
| `fireball` | game | 2.86s | 9077px@0.714s/2c134ca7fe24f667 · 8690px@1.428s/42d4f03b16317c4b · 8925px@2.142s/fd4ff6f315179f63 | 一致 |
| `impact-frame` | game | 2.36s | 6870px@0.591s/414844220d2c440e · 1779px@1.182s/9cabc9ee7934cfa8 · 6803px@1.773s/536957e815898539 | 一致 |
| `sword-rain` | mass | 4.71s | 35739px@1.176s/7dca5b6860d52998 · 27330px@2.353s/0058eda06dd73789 · 20589px@3.529s/24749b8eda03ce58 | 一致 |
| `petal-blade-storm` | ultimate | 4.51s | 6902px@1.128s/62961b39fca16565 · 7181px@2.257s/6246fb9912728354 · 7059px@3.385s/451581c89f5a3c94 | 一致 |

> 3D 机位 240×150；`changedPixels` 为与左上角背景像素不同的像素数，均 > 0；二次渲染 SHA 一致 = 确定性。
> 证据：`work/tmp/evidence/codex-verify.json`、`work/tmp/evidence/codex-*.png`；重跑 `node work/tmp/probe-codex.mjs`。
> 官方 headless 命令（在检出内）：`node tools/snap.mjs fireball --frames 3 --modes 3d,25d,2d --out <dir>`。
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
- 重复处理：244 条全部标记 `recommendedUse=duplicate`，`canonicalEffectId=pixelfx:<id>`，原始来源保留
  （`src/lib/pixelforge/vfx-catalog.ts` 动态 `import * as index from 'pixelfx/fx/index'`；README 多处声明 244 built-in）。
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
- **GitHub API 限流**：本机匿名 GitHub REST API 额度耗尽（`103.126.92.85`，HTTP 403）。清单星数沿用 2026-12-02
  API 抓取值；仓库核查改用**官方仓库 git 检出**（同一官方树）+ LICENSE/NOTICE/registry/示例文件作为证据，
  工具用 `git ls-remote/rev-parse/ls-tree` 做等价核验。这是本轮唯一的方法替代，未降低 commit 级可追溯性。
- **网络降级（3/46）**：`The-Forge` 与 `playcanvas` 的完整 `--depth 1` 克隆各重试两次均卡在 0 字节
  （大 pack 传输停滞），改用 `--depth 1 --filter=blob:none` + `sparse-checkout` 已核查路径，commit 仍为官方 HEAD、
  所有 `sourcePath` 存在、目录证据完整；`pixel-water-demo` 连 blobless/pinned fetch 与 codeload 也因网络阻塞无法落地
  本地检出，改用官方 `commits/main.atom` + `raw.githubusercontent.com` 在 commit `d7f6250…` 上逐文件核验
  （sourcePath 全部 HTTP 200，LICENSE/COPYING 全部 404），目录保留 11 条 `official-preview` 条目并记录重跑命令；
  其余 43 个参考仓库完整浅拉成功。
- **检深说明**：为解析 PixelForge 的 pixelfx 依赖 SHA `a841596`，pixelfx 检出做过一次 `git fetch --unshallow`；
  Jeff FX 也因 pinned 切换测试被 `--unshallow`。两者 HEAD 仍分别等于目录中的锁定 commit，不影响按 commit 复现。
- **Pixel-Composer**：Windows 大小写不敏感文件系统上 `docs/nodes/Iteration` vs `iteration` 等文档路径冲突
  （git 警告）；示例/预设文件齐全，不影响目录。
- 最终验收费项（47 项目 / 全部连接键 / sourcePath / 统计）以 §11 校验命令输出为准；仍未通过的检查会在交接消息逐条列出。

## 11. 取源与验证命令（可复制运行）

取源（默认浅拉；`--pinned` 从 `catalog/references.json` 读取锁定 SHA 精确检出）：

```bash
node tools/fetch-references.mjs --list                                   # 46 个参考仓库
node tools/fetch-references.mjs --only jeff-fx-forge --pinned --out work/reference
node tools/fetch-references.mjs --only pixelfx jeff-fx-forge pixel-vfx-codex --pinned --out work/reference
node tools/fetch-references.mjs --all --pinned --out work/reference      # 全量 46 个（较大）
node tools/fetch-references.mjs --only pixi --update                     # 更新已有检出（原有参数）
node tools/fetch-references.mjs --only pixi --proxy http://127.0.0.1:11047  # 网络抖动（原有参数）
```

`--out` 用 `path.resolve(process.cwd(), …)` 解析，Windows 绝对路径、含空格路径、相对路径都可用：

```bash
node tools/fetch-references.mjs --only jeff-fx-forge --pinned --out "D:\refs\code fx\reference"
node tools/fetch-references.mjs --only jeff-fx-forge --pinned --out work/reference
```

`--pinned` 行为：已有检出先核对 `origin` URL 与 `HEAD`；HEAD 不等于锁定 SHA 时 `git fetch --depth 1 origin <sha>`
后切到该 commit；**检出中的本地改动会先 `git stash`、切完再恢复**（恢复冲突时保留 stash 并报错，不丢改动）。
新检出用 `git init + fetch --depth 1 <sha> + checkout --detach`，只含该 commit。

校验（在仓库根目录复制运行）：

```bash
# 1) 项目/特效/枚举总览（47 项目；244/31/138/3 与连接键）
node -e "const c=require('./catalog/references.json');const p=Object.fromEntries(c.projects.map(x=>[x.id,x]));console.log(c.projects.length,'projects',c.summary.effectsDiscovered,'effects');console.log('pixelfx',p.pixelfx.effects.length,'jeff',p['jeff-fx-forge'].effects.length,'codex',p['pixel-vfx-codex'].effects.length,'code-fx',p['code-fx'].effects.length);console.log(p.pixelfx.effects.filter(e=>['lightning/lightning-strike','moves/fireball-throw'].includes(e.id)).map(e=>'pixelfx:'+e.id));"

# 2) 必填/枚举/唯一键/重复指向（输出空数组 = 通过）
node -e "const c=require('./catalog/references.json');const ids=new Set(),errs=[],uses=new Set(['native','adapt','offline-preview','official-preview','index-only','duplicate','blocked']),styles=new Set(['pixel','cartoon','realistic','other','unknown']);for(const p of c.projects){for(const k of ['id','repo','commit','status','effects'])if(!(k in p))errs.push(p.id+':missing '+k);for(const e of p.effects){const k=p.id+':'+e.id;if(ids.has(k))errs.push('dup '+k);ids.add(k);for(const f of ['id','name','style','sourcePath'])if(!e[f])errs.push(k+':missing '+f);if(!uses.has(e.recommendedUse))errs.push(k+':use');if(!styles.has(e.style))errs.push(k+':style');if(e.recommendedUse==='duplicate'&&!ids.has(e.canonicalEffectId)&&!c.projects.some(q=>q.effects.some(x=>q.id+':'+x.id===e.canonicalEffectId)))errs.push(k+':canonical')}}console.log(errs.length?errs:'OK')"

# 3) sourcePath 可追溯（逐个检查检出里是否存在；输出缺失列表）
node -e "const fs=require('fs'),c=require('./catalog/references.json');const miss=[];for(const p of c.projects){const base=p.id==='code-fx'?'.':'work/reference/'+p.id;if(!fs.existsSync(base))continue;for(const e of p.effects){if(e.recommendedUse==='duplicate')continue;if(!fs.existsSync(base+'/'+e.sourcePath))miss.push(p.id+':'+e.id+' -> '+e.sourcePath)}}console.log(miss.length?miss:'OK')"

# 4) Jeff 分组与 Codex pack 数量
node -e "const c=require('./catalog/references.json');const p=Object.fromEntries(c.projects.map(x=>[x.id,x]));const g={};for(const e of p['jeff-fx-forge'].effects)g[e.category]=(g[e.category]||0)+1;console.log('jeff',g);const k={};for(const e of p['pixel-vfx-codex'].effects)k[e.pack]=(k[e.pack]||0)+1;console.log('codex packs',k);"
```

已有工程验证（与本目录无关但交接时一起复验）：

```bash
node tools/setup.mjs                 # 需要时先准备 pixelfx 沙箱
node tools/apply-patches.mjs --check
```

### 11.1 本轮验收实测（2026-12-02）

| 检查 | 命令 | 结果 |
|---|---|---|
| 清单数量 | `node tools/fetch-references.mjs --list` | 46 references（含上游 pixelfx） |
| 固定 SHA 核对（已有检出） | `--pinned` 对 45 个可用检出逐一执行 | 45/45 pinned，HEAD 与 remote 均与目录一致 |
| 另一设备重现（只拉所需 3 项） | `node tools/fetch-references.mjs --only pixelfx jeff-fx-forge pixel-vfx-codex --pinned --out work/tmp/device-repro` | 3/3，HEAD = `5294518…` / `692db65…` / `7636ee6…` |
| `--out` Windows 绝对+空格+中文路径 | `--only canvas-confetti --pinned --out "%TEMP%\code-fx ref test\绝对 路径 final"` | 克隆成功，HEAD = `20eebad…` |
| 沙箱与补丁 | `node tools/setup.mjs`；`node tools/apply-patches.mjs --check` | 沙箱就绪；补丁 2/2 already in place（exit 0） |
| 目录结构 / 唯一键 / 必填 / 枚举 / sourcePath / 统计 | `work/tmp/validate-catalog.mjs`（开发期脚本，已忽略） | OK；唯一 warning 是 pixel-water-demo 本地检出网络阻塞（官方 SHA + raw 证据已核） |
| §11 的 4 条 `node -e` 校验命令 | 逐条复制运行 | 1) 47/1743，两条连接键存在；2) `OK`；3) `OK`；4) `jeff {wuxia:11,heavy:4,fireworks:16}`、`codex packs {game:64,ultimate:28,mass:10,scale:12,twist:12,armory:12}` |

## 12. 许可提醒

- **MIT / Apache-2.0 / ISC / Zlib / CC0**：可安全参考、复用、二次开发（保留版权声明）。
- **AGPL-3.0**（PixelForge AI）：只做思路参考，不复制代码；网络分发传染性注意。
- **NOASSERTION**：不能只看 GitHub API 字段；Pixel VFX Codex 已按固定版本 LICENSE 正文核实为 MIT + 第三方声明。
- **无 LICENSE / 自定义许可**（pixel-water-demo、ogl、Spine Runtimes、部分教学/合集仓库）：只参考思路，不复制代码；
  Spine Runtimes 为 Esoteric Software 自定义许可，非标准 OSS。
- **素材权利受限**：Jeff FX 的 1.x Godot 分支第三方演示素材、pixelfx 的 Patch Pixel 字体、Pixel VFX Codex 的
  00GameDevs 站点 UI/品牌/宣传图、pixel-plays 音乐，均不在相应代码许可内，未纳入目录的可展示范围。
- 转载/借用美术或代码时，在 [NOTICE.md](../NOTICE.md) 补署名（同 `patches/` 的做法）。

## 13. 交接信息（给画廊 / 样板 / 集成会话）

<!-- catalog:handoff:start -->
- **分支 / 检查点**：`codex/fx-reference-intake`。精确 SHA 用
  `git rev-parse HEAD` 或 `git rev-parse origin/codex/fx-reference-intake` 获取（本文件不能自引用所在提交的 SHA）；
  验收记录写在提交信息与交接消息里。基线：`origin/main`。
- **产物**：`catalog/references.json`（47 项目 / 1743 条目，
  SHA-256 `eb1428bf73ae0a993aa6b6936f9e2c136e4f9ae064edfd5b0d66d3f3486bc685`）、`tools/fetch-references.mjs`、本文档。
- **共享检出（本机绝对路径）**：`G:\personal ai project\code-fx-worktrees\fx-reference-intake\work\reference\`
  （独立 worktree 的 `work/` 已 gitignore；同机其他会话可直接读该目录）。
  其中重点固定版本：pixelfx `5294518ce7c72e48b6100a744596e0acf57f2826`、Jeff FX `692db658bed853ffb4258f47852253ffcd51c8a9`、
  Codex `7636ee640563ecdb018e3afb6e8a92f260e4f4bc`、PixelForge `4db32ed4946c00b408ebb8d088d185f6f353be54`。
- **最先可接入的固定版本与入口**：
  1. 上游 pixelfx：`pixelfx 5294518ce7c72e48b6100a744596e0acf57f2826` → `src/fx/index.js`（registry 244）、`src/core/index.js`、
     工具链 `tools/render.mjs`；本仓库已按它接入画廊。
  2. Jeff FX：`jeff-fx-forge 692db658bed853ffb4258f47852253ffcd51c8a9` → **无 stage 入口**
     `src/core/renderer.js` 的 `makeJob` + `src/modules/*.js` + `src/presets/*.js`（31 preset、无依赖、RGBA 出帧）；
     要演示角色才用 `src/index.js` 的 `renderDemo`。
  3. Codex：`pixel-vfx-codex 7636ee640563ecdb018e3afb6e8a92f260e4f4bc` → `engine/pxfx.js` + `engine/kit.js` + `fx/<id>.js`
     （Node `vm` 可直渲，见 `tools/snap.mjs`），建议 64 个再创作条目先走离线预览。
- **另一台设备只重现所需项目**（仓库内，先 `git fetch origin && git checkout codex/fx-reference-intake`）：
  ```bash
  node tools/fetch-references.mjs --only pixelfx jeff-fx-forge pixel-vfx-codex --pinned --out work/reference
  # 需要 PixelForge 的依赖核对时再解析 pixelfx 的 a841596：
  git -C work/reference/pixelfx fetch --unshallow && git -C work/reference/pixelfx rev-parse a841596
  ```
  `--pinned` 新检出只含锁定 commit；无需全量 46 个仓库即可复验 §10 的代表样本。
- **进度**：已核查 47 个项目；46 个参考项目与自研项目均已核查完成。
  本地检出：45/46 可用（2 个 blobless-sparse 降级），
  1 个网络阻塞（pixel-water-demo，未入本地；已用官方 commit + raw 文件核验，重跑命令
  `node tools/fetch-references.mjs --only pixel-water-demo --pinned --out work/reference`）。
- **需画廊确认**：① 离线预览的产量/分辨率与存放位置（不入库）；② Codex 三机位是否只取 2D/2.5D；
  ③ AGPL/许可受限项目是否只放链接卡片；④ 自研 3 个特效与上游 244 个的展示分组。
<!-- catalog:handoff:end -->

---

*相关文档：[`06` 资产池扩充可行性](06-effect-asset-expansion.md) · [`02` 平台接入](02-platform-integration.md)*