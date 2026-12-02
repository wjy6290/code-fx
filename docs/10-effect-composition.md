# 10 · 特效构成研究与重组验证

> 研究对象：`patch-gg/pixelfx`（上游，commit `5294518ce7c72e48b6100a744596e0acf57f2826`）+ `docs/07` 清单里的 46 个去重参考项目（含 Pixelfx 自身、Jeff-FX-forge 与 44 个外部项目）。
> 本文回答三个问题：**每个特效在源码里由什么构成、能不能拆、能不能独立调度**；**参考项目里有多少这样的资产、证据到哪一层**；**用现有 `chain()` + 播放器能力把 `pixelfx:moves/fireball-throw` 拆开重排后，时序/轨迹/替换是否真的可控且可验证**。
> 全部逐条数据、行号证据、扫描脚本、校验脚本与重组样例在 [`work/composition/`](../work/composition/)；`docs/07` 的参考清单由另一会话维护，本研究的对齐检查点见 §1.5。

---

## 0. 结论摘要

1. **Pixelfx 的 244 个特效里，只有 12 个具备"独立子件编排"**：它们是 `src/fx/moves/*`，用 `chain()` 把别的特效模块（有独立 `meta`/`draw|create` 的文件）按 `{fx, t, until, x, y, ...options}` 排成连招；8 个编排多个子件、4 个只挂接一个独立子件，共 31 个 cue、21 个不同的子件模块。moves 之外**没有任何特效 import 其它特效模块**（0 个），即 Pixelfx 的可调度子件边界只存在于这 12 个文件。
2. **其余 232 个特效是"整体"或"内部拆层"**：54 个整体（单一绘制入口、无后层、发射器 ≤1）；178 个内部拆层——149 个有独立后层绘制（`drawBack`），29 个虽无后层但内部有 ≥2 个各自独立的发射器（`Particles/Bits/Lights/Blazes`）。它们共用一个特效入口/状态，**子件不能单独实例化、不能按时间/位置调度**；`ice/frost-nova` 是典型：`drawBack` 只是同一个 `create` 入口按 `layer` 调用的另一层。
3. **拆层不等于可编排**：`createFx` 的 `draw(frame, layer)` 按 `drawBack → 角色 → draw` 三段派发（`src/core/fx.js:70-84`），这是"绘制层"边界；`chain()` 的 cue 才是"调度"边界（`src/core/chain.js:8-36`）。前者只能整体播放，后者才给每个子件独立入口并可改 `t/until/x/y/options`。
4. **Jeff-FX-forge 31 个 preset 全部可独立播放**（Node 零浏览器，`makeJob` 出帧，31 项共 1880 帧、opaque>0 帧 24–123/项）；但它们是"内部拆层"结构：27 个 preset 显式声明 2–16 个 layer（各自 `t_start/t_end/offset`），4 个重火力 preset 只有 1 层、阶段硬编码在单个 render 内。**没有 preset 级子件编排**（无跨 preset import，13 个 `src/modules/*` 只是绘图基础模块、没有独立特效入口）。
5. **46 个去重参考项目的处置**：全部记录 commit/许可/检查范围/余量（`data/projects.json`）。其中 **10 个像素类项目逐项/抽样清点**（Pixelfx 244、Jeff 31、Pixel VFX Codex 138、Pixelbolt 65、SpriteFX 34、Pixel-Composer 20、Pixel Water Demo 9、Sprite Glow 5、BeanFX 6、PixelForge AI 244 条重复归并）；其余 36 个引擎/库/编辑器/教程项目按"自带、可定位样例"登记 84 条代表资产 + 逐项目余量。汇总：**枚举 1740 条、逐项清单 636 条、已分类 630 条、待核实 6 条、重复再分发 244 条、已枚举但未逐项分类 860 条**（粒度与原因见 §2；枚举数以交接最终检查点为准）。
6. **重组样例证明三类改动可控**：在相同 seed=1 / 30fps / 同画布（356×244，origin 64,198）下，把同一份 `chain()` 数据改三处——蓄力子件 `until` 0.95→1.35s、火球子件轨迹 `28+340t`→`40+240t`+10px 弧线、爆炸子件 `small-explosion`→`ground-slam`——实测子件创建帧 3/29/43 → 3/41/60，火球锚点 y 恒为 176 → 166…176 弧线，替换后尾部可见帧 195→148。26 条断言全部通过（`node work/composition/demo/verify.mjs`），原作与观察副本逐帧哈希一致。
7. **边界与代价同样清楚**：`chain()` 不给子件 `stop()`（循环子件到 `until` 硬切、无淡出）；播放器级 `stop()` 的淡出、`light` 强度、`angle` **不会传播到 chain 子件**（子件各自重设 painter）；原作的 `act` 是招式级数据，改 `chain()` 时序必须同步平移 `act` 的 pose/hit 关键帧，否则身体打击会错位 0.565s——样例给了"只改 chain 不改 act"的反例。

---

## 1. 方法、口径与可追溯性

### 1.1 工作区、环境与上游版本

| 项 | 值 |
|---|---|
| 工作树 | `G:\personal ai project\code-fx-worktrees\fx-composition-research`（分支 `codex/fx-composition-research`，从 `origin/main@68ba18f` 建立） |
| Node | v25.8.1（脚本要求 Node ≥ 18、零第三方依赖） |
| Pixelfx 上游 commit | `5294518ce7c72e48b6100a744596e0acf57f2826`（`git -C references/pixelfx log -1`） |
| Pixelfx 枚举入口 | `references/pixelfx/src/fx/index.js` 的 `effects` 映射 = **244 条**；与 `src/fx/<分类>/<名>.js` 目录扫描（排除 `_lib.js`/`index.js`/`categories.js`）集合一致，21 个分类 |
| Jeff-FX-forge commit | `692db658bed853ffb4258f47852253ffcd51c8a9`（浅克隆，`src/index.js` 的 `list()` = 31） |
| 其余项目 | 每个项目的完整 commit 见 `work/composition/data/projects.json`；参考检出在 `work/reference/<project-id>/`（gitignored），按项目固定 SHA 复现 |
| 数据对齐的参考清单检查点 | `codex/fx-reference-intake@69f551c`（最终 `catalog/references.json`，2026-12-02：47 项目 = 46 参考 + code-fx 自研；38 available / 9 reference-only / 0 blocked，1743 条，其中 1740 条属 46 个参考项目）。本研究按"项目 ID/commit/资产路径"对齐，见 §1.5 |

### 1.2 分类判据（严格四选一，逐条落在 `data/assets.json`）

| 分类 | 判据 | 本次判定依据 |
|---|---|---|
| `overall` 整体 | 对外只有一个特效/预设，所查源码没有可独立调度的阶段或层 | 单一 `draw`/`create` 入口；无 `drawBack`；独立发射器实例 ≤1 |
| `layered` 内部拆层 | 有可辨识的阶段、绘制层或各自的发射器，但共用一个特效入口/状态，子件没有独立入口 | 有 `drawBack`（顶层 export 或 `create()` 返回），或 ≥2 个 `Particles/Bits/Lights/Blazes` 实例；不能单独 `createFx` 子件 |
| `choreographed` 独立子件编排 | 至少一个子件有独立模块入口，可被实例化并按时间/位置调度 | 源码 `chain([...])` 的 cue；子件是 `src/fx/*/*.js`（有自己 `meta` + `draw/create`）；`arrangement` 再分 `multi`/`single` |
| `unverified` 待核实 | 缺源码/入口/运行证据 | 只有 prompt/预览/二进制资产，或仓库不可复现且无独立入口 |

通用粒子、绘图辅助（`_lib.js`）、shader 图元属于**基础能力**，不计为子件；角色 `act` 不是特效子件，单独记录在 `features.act`。`layered` 的"多发射器"判据是机械口径（`Lights` 也算发射器），因此另有 29 条"仅多发射器、无 drawBack"的条目，报告在 §3.3 单独列出，便于按更窄口径复核。

### 1.3 证据深度

| 深度 | 含义 | 本次数量 |
|---|---|---|
| `source` | 逐条读源码并给行号；易误判项人工复核 | 73 |
| `batch` | 全量脚本枚举 + 抽样人工复核（`evidence.note` 标注批量/人工） | 521 |
| `sample` | 只见清单/官方预览/目录，未能逐项读源码或运行 | 42 |

每条资产至少 1 条可定位证据（仓库内路径 + 行号或目级列表 + 命令输出摘要）。Pixelfx 的 244 条由 `scan-pixelfx.mjs` 静态解析 + 逐条动态 import/createFx 探针生成，其中 23 条（12 moves + 11 个对照样本）人工复核为 `source`；`drawBack` 口径等易误判点专门复核。

### 1.4 ID 与数据流

- 资产 ID：`<projectId>:<项目内原始 ID>`。Pixelfx 保留 `分类/名称`（如 `pixelfx:moves/fireball-throw`）；Jeff 用 preset 原始 id（`jeff-fx-forge:flying_dragon`）；Pixel VFX Codex 用裸文件名 id（`pixel-vfx-codex:fireball`，与交接清单一致）；其余沿用交接/原始清单 ID。
- 数据流：4 份调查片段（逐条资产 + 项目记录）→ `scan/build-data.mjs` 合并/校验 → `data/assets.json`、`data/projects.json`、`data/summary.json`（机器可读汇总）→ `scan/report-tables.mjs` 生成本文表格（避免报告与数据漂移）。
- 校验内容：唯一 ID、46 项目齐全、必填字段/枚举、40 位 commit、`sourcePath` 为仓库相对路径、证据行号不越界、子件 ID 可解析、项目枚举数与清单数一致、catalog 检查点的项目/commit/effect id 一致性。

### 1.5 与参考清单交接文件的对齐

`catalog/references.json`（最终检查点 `69f551c`）提供 47 个项目、1743 条参考特效（1740 条属 46 个参考项目 + code-fx 自研 3 条）。本研究：

- **项目 ID**：46 个参考项目逐一沿用交接 ID（含 `rive`，不是工具 key `rive-flutter`），额外把 code-fx 自研项目排除在研究范围外（`docs/07` 不含它；交接文件把它单列为 self 项目）。
- **commit 对齐**：交接最终版把 20 个原 blocked 项目全部补齐；这 20 个 commit 与本研究独立浅克隆/核查得到的 SHA **完全一致**（0 差异，含 pixel-composer `22dd7265`、spritefx `e5867cc0`、pixelbolt `d0c6c810`、effekseer `b5700082` 等），因此逐项清单与交接版可以互证。
- **effect ID 对齐**：清单 636 条资产中 517 条的 `effectId` 命中交接条目；其余 104 条是本研究在交接尚未覆盖时从源码独立枚举出的 ID（主要来自 pixel-composer/pixelbolt/spritefx/water-demo 等独立核查），已在 `data/assets.json` 保留、并在 `data/summary.json catalogHandoff.effectIdUnmatched` 列出。Pixel VFX Codex 的 138 条裸 id 与交接逐项一致。
- **枚举数口径**：项目级 `enumeration.total` 以交接最终检查点为准（available/reference-only 项目 = 交接 effects 数）；本研究独立枚举数保留在 `byProject[].studyEnumerated` 与项目 `enumeration.notes`。两者不同的 16 个项目（如 Effekseer 90 vs 独立 97、The Book of Shaders 134 vs 155、Pixelbolt 76 vs 65）在 §2.3 表中注明。
- 为使校验离线可复现，检查点被派生为 281KB 的 `data/catalog-handoff.json`（只含 id/sourcePath/status/commit/推荐用途）；完整 `catalog/references.json` 仍由盘点会话维护。`scan/extract-catalog-handoff.mjs --commit <SHA>` 可在新检查点发布后重新生成。

---

## 2. 总览：46 个去重项目与 636 条逐项清单

### 2.1 全局计数

| 统计 | 数值 |
|---|---:|
| 参考项目（去重，含 Pixelfx 自身） | 46 |
| 其中 available / reference-only / blocked | 37 / 9 / 0（含 code-fx 自研则交接为 38 available / 9 reference-only / 0 blocked） |
| 逐项资产清单（`data/assets.json`） | **636** |
| 其中已分类（overall/layered/choreographed） | **630** |
| 其中待核实 | **6** |
| 按分类：overall / layered / choreographed | 307 / 311 / 12 |
| 按证据深度：source / batch / sample | 73 / 521 / 42 |
| 各项目枚举条目总数（交接最终口径，粒度见下） | **1740** |
| 已枚举但未逐项分类 | **860** |
| 重复再分发（PixelForge AI 收录 Pixelfx） | **244**（不计入清单） |
| 交接检查点可对齐的参考特效条目 | 1740（46 项目；清单中 517 条 effectId 命中，104 条为独立核查自有 ID） |

> **枚举口径提醒**：1740 是"各项目按自身性质枚举出的可定位条目"之和（对齐交接最终检查点），单位并不统一（Pixelfx = 244 个特效模块；Codex = 138 个特效文件；SpriteFX = 34 个 JSON 规格；Effekseer = 90 个 `.efkproj/.efkefc` 工程/二进制；`shader-effects-inc/shaders` = 201 个 shader 文件；The Book of Shaders = 134 个 glsl 示例……）。跨项目相加只用于说明"清点了多少可定位项"，不能理解为同类特效总数；逐项目 `enumeration.source` 写清了各自口径。

### 2.2 按项目分组的统计

| 组 | 项目数 | 枚举 | 清单 | 已分类 | 未逐项 |
|---|---:|---:|---:|---:|---:|
| pixel（含 Pixelfx / Jeff / Codex 等） | 10 | 831 | 552 | 546 | 35 |
| 2d（引擎/粒子库/滤镜） | 8 | 168 | 26 | 26 | 142 |
| 3d（引擎/后处理/GPU 粒子） | 11 | 230 | 29 | 29 | 201 |
| anim（Lottie/Spine/Rive） | 4 | 8 | 0 | 0 | 8 |
| tools（Effekseer/粒子编辑器） | 3 | 110 | 5 | 5 | 105 |
| learn（shader/教程/合集/Unity 特效） | 10 | 393 | 24 | 24 | 369 |

### 2.3 逐项目处置表

（状态/处置：`available` 仓库可访问，`reference-only` 只做思路/许可受限参考，`blocked` 不可访问或证据不足；commit 为 8 位缩写，完整 SHA 在 `data/projects.json`。`枚举` = 交接最终检查点口径（available/reference-only 项目取交接 effects 数）；`清单` = 本文逐项分类的资产数；`未逐项` = 已枚举但未逐项分类数；若本研究独立枚举与交接不同，在说明列注明。）

| 项目 | 组 | 状态 / 处置 | commit | 枚举 | 清单 | 已分类 | 未逐项 | 说明 |
|---|---|---|---|---:|---:|---:|---:|---|
| `pixelfx` | pixel | available / asset-library | 5294518c | 244 | 244 | 244 | 0 | 余量见 remaining |
| `jeff-fx-forge` | pixel | available / asset-library | 692db658 | 31 | 31 | 31 | 0 | 余量见 remaining |
| `pixel-composer` | pixel | available / editor | 22dd7265 | 40 | 20 | 20 | 20 | 交接枚举 40，本研究独立枚举 82；20 条已枚举未逐项分类；余量见 remaining |
| `pixel-vfx-codex` | pixel | available / asset-library | 7636ee64 | 138 | 138 | 138 | 0 | 余量见 remaining |
| `spritefx` | pixel | available / asset-library | e5867cc0 | 34 | 34 | 34 | 0 | 余量见 remaining |
| `beanfx` | pixel | available / editor | b5b98c62 | 8 | 6 | 0 | 2 | 6 条待核实；交接枚举 8，本研究独立枚举 6；2 条已枚举未逐项分类；余量见 remaining |
| `pixelbolt` | pixel | available / editor | d0c6c810 | 76 | 65 | 65 | 11 | 交接枚举 76，本研究独立枚举 65；11 条已枚举未逐项分类；余量见 remaining |
| `sprite-glow` | pixel | available / shader-lib | 20b61d97 | 5 | 5 | 5 | 0 | 余量见 remaining |
| `pixelforge-ai` | pixel | reference-only / duplicate | 4db32ed4 | 244 | 0 | 0 | 0 | 余量见 remaining |
| `pixel-water-demo` | pixel | reference-only / demo | d7f62501 | 11 | 9 | 9 | 2 | 交接枚举 11，本研究独立枚举 9；2 条已枚举未逐项分类；余量见 remaining |
| `pixi` | 2d | available / engine | 5e6694b9 | 15 | 3 | 3 | 12 | 12 条已枚举未逐项分类；余量见 remaining |
| `phaser` | 2d | available / engine | 0b1f27c2 | 20 | 3 | 3 | 17 | 17 条已枚举未逐项分类；余量见 remaining |
| `tsparticles` | 2d | available / asset-library | 814efd3b | 22 | 4 | 4 | 18 | 18 条已枚举未逐项分类；余量见 remaining |
| `canvas-confetti` | 2d | available / demo | 20eebad5 | 10 | 3 | 3 | 7 | 7 条已枚举未逐项分类；余量见 remaining |
| `proton` | 2d | available / demo | b4fdef5e | 36 | 4 | 4 | 32 | 32 条已枚举未逐项分类；余量见 remaining |
| `phenomenon` | 2d | available / engine | 3cc0ce89 | 1 | 1 | 1 | 0 | 余量见 remaining |
| `pixi-filters` | 2d | available / shader-lib | e9d1ca98 | 37 | 4 | 4 | 33 | 33 条已枚举未逐项分类；余量见 remaining |
| `pixi-particles` | 2d | available / demo | 0fffdd9d | 27 | 4 | 4 | 23 | 23 条已枚举未逐项分类；余量见 remaining |
| `three` | 3d | available / engine | 8c808ac8 | 46 | 4 | 4 | 42 | 42 条已枚举未逐项分类；余量见 remaining |
| `babylon` | 3d | available / engine | edbb1cbe | 15 | 0 | 0 | 15 | 交接枚举 15，本研究独立枚举 0；15 条已枚举未逐项分类；余量见 remaining |
| `playcanvas` | 3d | available / engine | 3077c94a | 24 | 0 | 0 | 24 | 交接枚举 24，本研究独立枚举 0；24 条已枚举未逐项分类；余量见 remaining |
| `postprocessing` | 3d | available / shader-lib | a1f10355 | 34 | 4 | 4 | 30 | 30 条已枚举未逐项分类；余量见 remaining |
| `regl` | 3d | available / engine | 581f8071 | 8 | 3 | 3 | 5 | 5 条已枚举未逐项分类；余量见 remaining |
| `ogl` | 3d | available / engine | 385ce65c | 8 | 3 | 3 | 5 | 5 条已枚举未逐项分类；余量见 remaining |
| `three-nebula` | 3d | available / engine | 1264b628 | 19 | 4 | 4 | 15 | 15 条已枚举未逐项分类；余量见 remaining |
| `three-quarks` | 3d | available / engine | 9d0445c5 | 17 | 4 | 4 | 13 | 13 条已枚举未逐项分类；余量见 remaining |
| `vfx-js` | 3d | available / shader-lib | b0a966a4 | 37 | 4 | 4 | 33 | 33 条已枚举未逐项分类；余量见 remaining |
| `shader-particle-engine` | 3d | available / engine | 05c3cbfd | 14 | 3 | 3 | 11 | 交接枚举 14，本研究独立枚举 13；11 条已枚举未逐项分类；余量见 remaining |
| `the-forge` | 3d | available / engine | cd504689 | 8 | 0 | 0 | 8 | 交接枚举 8，本研究独立枚举 0；8 条已枚举未逐项分类；余量见 remaining |
| `lottie` | anim | available / engine | bede03d2 | 8 | 0 | 0 | 8 | 交接枚举 8，本研究独立枚举 0；8 条已枚举未逐项分类；余量见 remaining |
| `spine` | anim | reference-only / engine | 2086ed6d | 0 | 0 | 0 | 0 | 余量见 remaining |
| `rive` | anim | reference-only / engine | 5551515e | 0 | 0 | 0 | 0 | 余量见 remaining |
| `rive-react` | anim | reference-only / engine | e41fe0c9 | 0 | 0 | 0 | 0 | 余量见 remaining |
| `effekseer` | tools | available / editor | b5700082 | 90 | 0 | 0 | 90 | 交接枚举 90，本研究独立枚举 97；90 条已枚举未逐项分类；余量见 remaining |
| `particle-editor` | tools | available / editor | b61b1e7b | 20 | 5 | 5 | 15 | 15 条已枚举未逐项分类；余量见 remaining |
| `phaser-particle-editor` | tools | reference-only / editor | a80eb7d0 | 0 | 0 | 0 | 0 | 余量见 remaining |
| `thebookofshaders` | learn | reference-only / tutorial | 5a537e76 | 134 | 3 | 3 | 131 | 交接枚举 134，本研究独立枚举 155；131 条已枚举未逐项分类；余量见 remaining |
| `3d-shaders` | learn | available / tutorial | 29700852 | 21 | 3 | 3 | 18 | 交接枚举 21，本研究独立枚举 35；18 条已枚举未逐项分类；余量见 remaining |
| `awesome-creative` | learn | reference-only / collection | 9643124b | 0 | 0 | 0 | 0 | 余量见 remaining |
| `keijiro-skinner` | learn | available / demo | 4f1b8656 | 4 | 3 | 3 | 1 | 1 条已枚举未逐项分类；余量见 remaining |
| `keijiro-kino` | learn | available / shader-lib | 2e0dff77 | 8 | 3 | 3 | 5 | 5 条已枚举未逐项分类；余量见 remaining |
| `keijiro-kino-glitch` | learn | available / shader-lib | e1029503 | 2 | 2 | 2 | 0 | 余量见 remaining |
| `keijiro-noise` | learn | available / shader-lib | 550100d4 | 5 | 2 | 2 | 3 | 3 条已枚举未逐项分类；余量见 remaining |
| `keijiro-klak` | learn | available / engine | b38ec4db | 5 | 2 | 2 | 3 | 3 条已枚举未逐项分类；余量见 remaining |
| `awesome-unity-shader` | learn | reference-only / tutorial | 2e370410 | 13 | 3 | 3 | 10 | 交接枚举 13，本研究独立枚举 67；10 条已枚举未逐项分类；余量见 remaining |
| `shaders` | learn | available / shader-lib | a5a5a33e | 201 | 3 | 3 | 198 | 198 条已枚举未逐项分类；余量见 remaining |
| **合计** | 46 项目 |  |  | **1740** | **636** | **630** | **860** | 其中重复再分发 244 条未计入清单 |

### 2.4 待核实 / 未逐项 / 排除原因

- **待核实 6 条**（全部 beanfx）：仓库只有 eval 提示词或 README 里的远程 GIF，没有 draft 源码/导出 sheet/运行产物；本机无 Rust `cargo`，0 条可复现。逐条原因在 `data/assets.json`。
- **blocked 项目 0**：交接最终检查点（69f551c）已把全部 46 个参考项目补成 37 available / 9 reference-only / 0 blocked；其中 20 个原 blocked 项目的 commit 与本研究独立核查完全一致，剩余 12 个引擎/动画/教程项目仍只做到目录/样例级处置（见上表"未逐项"）。
- **未逐项 860 条**：绝大部分是引擎/库/编辑器/教程项目的"已枚举、只抽取代表样本分类"（逐项目数量见表）。原因：这些条目是引擎示例/着色器文件/preset 工程，逐条分类的收益低（构成多为"引擎内建粒子/滤镜 demo"），而报告需要的是"项目处置 + 可定位样例 + 余量"。三类内容库（Pixelfx/Jeff/Codex）和 6 个像素资产库已逐项覆盖。
- **重复再分发 244 条**：PixelForge AI 内嵌 Pixelfx，条目与 `pixelfx:<id>` 一一对应（overlap 244/244），按 `canonicalEffectId` 归并，不重复分类；AGPL 项目只参考不拷码。
- **排除**：code-fx 自研 3 个特效（`fx/impacts/splinter-burst`、`fx/weather/cinder-drift`、`fx/moves/thousand-swords`）不在 `docs/07` 参考清单内，交接文件单列 self 项目，本研究未分类。

---

## 3. Pixelfx 全量（244 条）

### 3.1 复核基线

| 基线（docs/01） | 本次实测 | 判定 |
|---|---:|---|
| 244 个特效 | 244（`index.js` 与目录双向一致） | ✅ |
| 12 个 moves 调用 `chain()` | 12（`src/fx/moves/*.js`） | ✅ |
| 其中 8 个多子件、4 个单子件 | 8 / 4（cue 数 2–9 / 1） | ✅ |
| 73 个导出 `act` | 73 | ✅ |
| 循环 108 | 108 | ✅ |
| 纯函数 112 / 模拟 132（含 12 moves） | 112 / 132 | ✅ |
| 带 `drawBack` 66 | 66（仅顶层 `export function drawBack` 口径） | ⚠️ 口径修正：另有 83 个模拟型把 `drawBack` 写在 `create()` 返回对象里，模块自带后层共 **149**；12 个 moves 由 `chain()` 转发子件后层，运行时 `drawBack` 共 **161** |

`drawBack` 的三种形态（`features.drawBackStyle`）：`export` 66 / `create-return` 83 / `chain` 12 / `null` 83。这个差异说明"拆层"要按**实际调用边界**统计，不能只 grep 一个导出形式。

### 3.2 构成分类（244）

| 分类 | 条数 | 判据落地 |
|---|---:|---|
| `overall` 整体 | 54 | 46 个纯函数 + 8 个模拟型；单入口、无 `drawBack`、发射器 ≤1 |
| `layered` 内部拆层 | 178 | 149 个有 `drawBack`（其中 80 个另有 ≥2 发射器）；29 个无后层但 ≥2 个独立发射器 |
| `choreographed` 独立子件编排 | 12 | 12 个 moves，8 multi / 4 single，31 cue / 21 个不同子件模块 |
| `unverified` | 0 | — |

其他构成特征（244 条全量）：`act` 73（全部 `actor:2`）；`loop:true` 108；`additiveLight` 243/244（唯一 false 是 `impacts/impact-frame`，它只写 color 缓冲，与其"UI 帧"定位一致）；发射器构造点分布 0:124 / 1:11 / 2:68 / 3:36 / 4:5（共 275 个 = Particles 126 + Lights 107 + Bits 38 + Blazes 4）；moves 之外 import 其它特效模块的特效 = **0**。

### 3.3 内部拆层：`ice/frost-nova` 对照

`ice/frost-nova`（`src/fx/ice/frost-nova.js`）是"内部拆层"的典型：

- 单入口：`export function create(o)`（L80），内部有一个 `Particles`、一个 `Bits`、一个 `Lights`（三个发射器）和两条绘制路径；
- 返回对象里有 `drawBack(p)`（L187-193）与 `draw(p)`（L194-）：`drawBack` 画地面霜、后半环、back 层晶体与粒子；`draw` 画前半环、front 晶体、雪花、火花、光；
- `createFx.draw(frame, layer)`（`src/core/fx.js:70-84`）按 `layer` 选 `drawBack` 或 `draw`，两者是**同一实例的绘制层**，没有独立模块/入口，不能单独 `createFx`、不能单独改开始时间或位置。
- 因此它归 `layered` 而非 `choreographed`：可分层绘制 ≠ 可独立调度。

29 条"仅多发射器、无 drawBack"的条目名单在 `data/assets.json`（`features.drawBack=false` 且 `emitters >= 2`），如果只认"绘制层"这一窄口径，可把这 29 条改判 `overall`；报告保留宽口径并单列，避免分类依据不可见。

### 3.4 独立子件编排：12 个 moves

12 个 moves 的编排数据（`chain([...])`）如下；每个子件都有独立模块入口，可单独 `createFx` 播放（`standalonePlayable` 全为 true）。`t/until` 为招式本地秒；位置为招式本地 px（`x` 为 `(t)=>...` 表示轨迹函数）；`opts` 为 cue 传给子件的参数覆盖。

| move | 形式 | cue | 子件（入口 · t · until · 位置/轨迹 · 覆盖） |
|---|---|---|---|
| `moves/arrow-shot` | multi | 2 | projectiles/arrow · 0.56 · 0.8 · x(t),-28<br>impacts/hit-spark · 0.8 · — · 170,0 opts={"height":30} |
| `moves/dash-strike` | multi | 2 | melee/sword-slash · 0.16 · — · 116,0<br>impacts/crit-hit · 0.22 · — · 166,0 opts={"height":28} |
| `moves/earth-stomp` | single | 1 | nature/earth-spike · 0.06 · — · 112,0 |
| `moves/fireball-throw` | multi | 3 | arcane/spell-charge · 0.08 · 0.95 · 0,0 opts={"palette":"PAL.fire"}<br>fire/fireball · 0.95 · 1.41 · x(t),-22<br>explosions/small-explosion · 1.41 · — · 190,0 |
| `moves/ground-pound` | single | 1 | impacts/ground-slam · 0.62 · — · 0,0 |
| `moves/holy-smite` | single | 1 | holy/smite · 0 · — · 118,0 |
| `moves/ice-lance-throw` | multi | 3 | arcane/spell-charge · 0.06 · 0.8 · 0,0 opts={"palette":"PAL.ice"}<br>ice/ice-lance · 0.8 · 1.14 · x(t),-24<br>ice/snowflake-burst · 1.14 · — · 170,-26 |
| `moves/lightning-call` | single | 1 | lightning/lightning-strike · 0 · — · 130,0 |
| `moves/meteor-call` | multi | 2 | arcane/magic-circle-cast · 0 · — · 0,0<br>fire/meteor · 1.43 · — · 170,0 |
| `moves/pistol-shots` | multi | 9 | projectiles/muzzle-pistol / bullet-tracer / impacts/hit-spark ×3 轮（0.14/0.26、0.42/0.54、0.7/0.82） |
| `moves/rocket-launcher` | multi | 3 | projectiles/muzzle-shotgun · 0.6 · — · 34,0 opts={"height":21}<br>projectiles/rocket · 0.6 · 1.16 · x(t),-21<br>explosions/small-explosion · 1.16 · — · 200,0 |
| `moves/sword-combo` | multi | 3 | melee/sword-slash · 0 · — · 0,0<br>melee/double-slash · 0.5 · — · 10,0<br>melee/heavy-cleave · 1.04 · — · 20,0 |

**独立子件的可控制面**（以 `chain.js` 实际实现为准）：

| 控制项 | 是否可独立控制 | 实现位置/限制 |
|---|---|---|
| 开始时间 | ✅ cue `t`（秒，招式本地时间） | `chain.js:8-11`；实例在首个 `t >= c.t` 的帧创建 |
| 结束时间 | ✅ cue `until`；不写则随子件自身 `meta.duration`/`done()` | `chain.js:29-33`；`until` 是硬移除（`over=true`），**不会调用子件 `stop()`、无淡出** |
| 位置/轨迹 | ✅ cue `x`/`y`，常数或 `(t)=>...`（每帧按招式时间求值） | `chain.js:18-24`；`x` 会叠加招式原点与 `flip` 符号，`y` 只加原点 |
| 锚点 | ⚠️ 只能改 cue `x/y`；子件内部锚点 = 子件 `meta.origin`，不能逐 cue 改 | 子件 `createFx` 用自身 origin，`chain` 只给 `opts.x/opts.y` |
| 参数覆盖 | ✅ cue 上的其它字段（`palette`、`height` 等）合并进子件 options | `chain.js:11` + 子件 `resolveOptions`（色板长度不同会自动 `fit`） |
| 生命周期/截停 | ⚠️ 只能靠 `until` 硬切；循环子件不会淡出，一次性子件跑完自停 | `chain.js:29-33`；`chain` 未实现 `stop()` |
| seed | ✅ 由 `chain` 分配：`seed = (move.seed ?? 1) + cueIndex` | `chain.js:11`；替换/插入 cue 会改变其后子件 seed（见 §6.4） |
| `flip` | ✅ 跟随招式整体 `flip`，再异或 cue `flip` | `chain.js:23` |

### 3.5 运行证据

`node work/composition/scan/scan-pixelfx.mjs`（约 11 s，exit 0）对 4 个样本做 `loadEffect` + `renderFrames` 出帧，联系表写在 `work/tmp/pixelfx-scan/`：

| 样本 | 帧数 / 非空 | 画布 / 时长 | 备注 |
|---|---|---|---|
| `ice/frost-nova` | 103 / 102 | 288×192，3.4 s | 末帧按契约画空 |
| `moves/fireball-throw` | 205 / 193 | 356×244，6.81 s | 第 0-2 帧（起手前）与 196-204 帧（收尾后）为空 |
| `fire/torch` | 60 / 60 | 72×120，2 s | 循环无缝 |
| `explosions/barrel-explosion` | 157 / 156 | 300×240，5.2 s | 末帧画空 |

fireball-throw 子件探针（30fps，`createFx` 代理记录）：Spell charge create@父 t=0.100、Fireball @0.967、small-explosion @1.433；draw 时 `chain` 逐帧改写 `opts.x`（火球局部 x 33.67→181，爆炸固定 190）——这就是"子件可独立按时间/位置调度"的运行证据，与 §6 的样例观测一致。

### 3.6 人工复核与易误判项

`depth=source` 的 23 条 = 12 moves + 11 个对照样本（frost-nova、barrel-explosion、torch、fireball、spell-charge、sword-slash、hit-flash、ice-crystal、burn-away、damage-number、halo）。复核重点：`drawBack` 两种定义方式、循环子件硬切、`act` 是否存在、发射器实例数、`chain` cue 解析（函数型 `x/y` 保留源码字符串而非求值）。复核记录在 `scan/overrides-pixelfx.json`；本次没有条目的分类被人工改判（脚本判据与人工结论一致）。

---

## 4. Jeff-FX-forge 全量（31 条）

### 4.1 结构与入口

- 固定 commit `692db658bed853ffb4258f47852253ffcd51c8a9`；入口 `src/index.js`：`list()` 返回 31 个 preset，`makeJob(preset)` 由 `src/core/renderer.js` 逐层渲染成 RGBA 帧。
- 分组与 docs/07 一致：**武侠与忍术 11 + 重火力 4 + 烟花 16 = 31**（`src/presets/wuxia.js` 11、`heavy.js` 4、`fireworks.js` 16；`list()`/`tools/render.mjs --list`/目录三方一致，无差异）。
- **舞台依赖**：`src/index.js` 静态 import `./stage/demo.js`（人物图集/稻草人/字体，47KB 素材），只服务 `renderDemo()` 的 6 个舞台演示；31 个 preset 走 `makeJob(preset, MODULES)` 时不经过 stage。最小入口 = `src/core/renderer.js` 的 `makeJob` + `src/modules/*` + `src/presets/*`；4 个样本与 `src/index.js` 路径逐帧 SHA-256 一致（零浏览器、零 DOM）。
- 许可：代码/预设/文档 MIT（`LICENSE:1-21`、`NOTICE.md:5`）；`dragon_claw_map` MIT（NOTICE:7）；演示人物 CC0 1.0（NOTICE:13）；稻草人 MIT（NOTICE:14）；pixelfx/Sprite Fusion 技法参考 MIT、未复制文件（NOTICE:18-25）；godot 分支第三方演示素材不在本库（NOTICE:29）。

### 4.2 构成分类（31）

- `layered` 27：preset 显式声明 2–16 个 layer（各层独立 module 状态 + `t_start/t_end/offset`），由 `Job.frame` 逐层 `module.render` 后 Post 合成（`src/core/renderer.js:71-78`、`105-128`），但**共用 `makeJob` 单一入口**，layer 不是可独立实例化的特效入口 → 内部拆层。
- `overall` 4：`gatling_storm`、`grenade_blaze`、`grenade_frost`、`grenade_thunder` 只声明 1 层，装填/飞行/爆炸阶段硬编码在单模块 `render()`/`Buffer` 内（`gatling.js:262-268`、`grenade.js:84-89`、`137-140`、`378-445`、`450-540`），无可独立调度边界。
- `choreographed` 0：preset 是纯数据，无跨 preset import；`src/modules/*`（13 个）是绘图基础模块，共用一份画布/状态，没有独立特效入口，不臆造子件。
- 全部 31 条 `depth=source`（逐条源码行号 + 运行证据）。

### 4.3 逐项清单（31）

| preset | 名称 | 分类 | pass | 发射器 | 时长 |
|---|---|---|---:|---:|---:|
| `double_dragon` | 双龙取水 | layered | 16 | 8 | 2.467s |
| `dragon_claw` | 龙爪手 | layered | 8 | 6 | 1.5s |
| `feibiao` | 飞镖 | layered | 2 | 0 | 1.067s |
| `feibiao_volley` | 飞镖·三连发 | layered | 2 | 0 | 1.233s |
| `firework_crackle` | 烟花·碎裂绽放 | layered | 7 | 7 | 3.2s |
| `firework_crossette` | 烟花·十字分裂绽放 | layered | 6 | 6 | 3.4s |
| `firework_fan` | 烟花·扇形齐射 | layered | 7 | 7 | 2.6s |
| `firework_fountain` | 烟花·地面喷泉 | layered | 3 | 3 | 1.2s |
| `firework_heart` | 烟花·心形绽放 | layered | 7 | 7 | 3.2s |
| `firework_multibreak` | 烟花·千轮绽放 | layered | 6 | 6 | 3.6s |
| `firework_palm` | 烟花·棕榈绽放 | layered | 7 | 7 | 3.4s |
| `firework_ring` | 烟花·圆环绽放 | layered | 7 | 7 | 3.2s |
| `firework_saturn` | 烟花·土星绽放 | layered | 7 | 7 | 3.4s |
| `firework_smile` | 烟花·笑脸绽放 | layered | 6 | 6 | 3.2s |
| `firework_sphere` | 烟花·球形绽放 | layered | 8 | 8 | 3.3s |
| `firework_star` | 烟花·星形绽放 | layered | 7 | 7 | 3.2s |
| `firework_strobe` | 烟花·频闪绽放 | layered | 6 | 6 | 3.8s |
| `firework_text` | 烟花·文字绽放 | layered | 8 | 8 | 10.667s |
| `firework_waterfall` | 烟花·瀑布垂落 | layered | 3 | 3 | 1.5s |
| `firework_willow` | 烟花·垂柳绽放 | layered | 7 | 7 | 4.4s |
| `flying_dragon` | 飞龙在天 | layered | 12 | 8 | 2.467s |
| `gatling_storm` | 弹雨加特林 | overall | 1 | 0 | 3.2s |
| `grenade_blaze` | 烈焰手雷 | overall | 1 | 0 | 1.567s |
| `grenade_frost` | 霜冻手雷 | overall | 1 | 0 | 1.767s |
| `grenade_thunder` | 雷暴手雷 | overall | 1 | 0 | 1.567s |
| `kunai` | 苦无 | layered | 2 | 0 | 1.067s |
| `lightning_lunge` | 雷光突刺 | layered | 2 | 0 | 2.533s |
| `shuriken` | 手里剑·三连掷 | layered | 2 | 0 | 1.3s |
| `shuriken_lightning` | 雷光手里剑 | layered | 2 | 0 | 1.2s |
| `taiji_formation` | 太极阵法 | layered | 7 | 4 | 2s |
| `wind_blade_orb` | 风刃旋丸 | layered | 7 | 5 | 3.133s |

### 4.4 可独立播放与运行实测

- **31/31 全部可独立播放**：Node 直接 `makeJob`，零浏览器、零 DOM；31 项合计 1880 帧，opaque>0 的帧 24–123/项，RGBA 长度均为 w×h×4。
- 4 个指定样本（早/中/晚帧，PNG 在 `work/tmp/jeff-scan/scan-render/`）：

| 样本 | 画布 | 时长 | opaque（早/中/晚） | 非空帧 | seed+7 后变化帧 |
|---|---|---|---|---|---|
| `flying_dragon` | 288×280 | 2.467s（72f@30） | 15 / 3164 / 0 | 71/72 | 72/72 |
| `taiji_formation` | 384×224 | 2s（60f@30） | 0 / 8223 / 0 | 57/60 | 57/60 |
| `grenade_frost` | 512×240 | 1.767s（53f@30） | 7 / 103 / 0 | 51/53 | 34/53 |
| `firework_willow` | 176×240 | 4.4s（88f@20） | 13 / 1549 / 0 | 72/88 | 73/88 |

- 主色板覆写生效（`palette_main` 同长红色渐变：红主导像素 0→366903 / 0→448617 / 0→281245 / 5→58971）；同 seed 重复渲染逐字节一致。
- 上游基准：在固定 commit 内跑 `node tools/check.mjs` → "all 31 effects ok" + 6 个 demo staging ok；`tools/render.mjs --list` 31 项一致；`flying_dragon` 导出精灵表 pivot 144/166.04。

### 4.5 未核实

1. 4 个重火力 preset 的 overall/layered 口径（若把"模块内部阶段"也算层可改判 layered，行号已列，`notes/remaining` 说明）；
2. 未做美术质量评估；3. 未跑浏览器 site 演示（`renderDemo` 6/6 已在 Node 验证）；4. 未覆盖 godot 分支 1.x 129 特效；5. `firework_text` 未穷举自定义文字；6. 未逐项比对 docs/readme/*.webp 与出帧。

---

## 5. 其余 44 个参考项目

> 逐项目 commit/许可/检查范围/命令/余量在 `data/projects.json`；本条按性质分组小结，完整表见 §2.3 与 `scan/notes-refs-pixel-scan.md`、`scan/notes-refs-engines-scan.md`。

### 5.1 像素内容型资产库（逐项，共 277 条清单）

| 项目 | 清单 | 分类 | 证据 | 关键结论 |
|---|---:|---|---|---|
| `pixel-vfx-codex` | 138 | 138 overall | batch 133 / source 5 | 每个 `.js` 只有一个 `PXFX.define` 的 `draw(p,t)` 整体入口；layers/modules 只被 `engine/prompt.js` 与 UI 消费、`engine/pxfx.js` 渲染不消费 → 无可独立调度子件。138 条 id 与交接清单逐项一致；全量运行 138/138 非空（8 帧/条）。pack 分布 game 64（含 64 条 00GameDevs 再创作）/ultimate 28/mass 10/scale 12/twist 12/armory 12 |
| `pixelbolt` | 65 | 57 layered / 8 overall | batch 64 / source 1 | JSON recipe → 编译成帧动画；recipe 内多 emitter/多轨 → layered；`fireball` 实跑 compile+render 通过，其余 64 条未 compile |
| `spritefx` | 34 | 31 layered / 3 overall | batch 33 / source 1 | 29 examples + 5 witch_summon（README:239 一致）；JSON 规格含多个节点/层，共用 build 入口 → layered；`explosion` 实跑 `fx build` 0 faults |
| `pixel-composer` | 20 | 18 layered / 2 overall | sample 20 | 独立核查 82 个 `.pxcc` 节点图模板（交接最终枚举 40 条），登记其中 20 个特效语义模板（8 分类）；其余 62 个为图案/精灵/过渡等非特效集合，未登记；需 GameMaker Studio 无法运行 |
| `pixel-water-demo` | 9 | 9 overall | sample 9 | Godot 4 水面/焦散/泡沫/涟漪/瀑布/倒影/遮挡/昼夜（交接最终枚举 11 条）；无项目级 LICENSE（status=reference-only）；无 Godot 未运行，静态核到 uniform/入口行号 |
| `sprite-glow` | 5 | 5 overall | sample 5 | Unity URP HDR outline：1 shader + 1 HDR Material 预设 + 2 场景 + 1 glow 片段；无 Unity 未运行 |
| `beanfx` | 6 | 0（6 unverified） | sample 6 | 插件仓库只有 eval prompt / README 远程 GIF，无 draft 源码或产物（交接最终枚举 8 条，本研究独立枚举 6 条）；本机无 cargo，0 条可复现（唯一 6 条待核实） |
| `pixelforge-ai` | 0（244 重复） | —（duplicate） | batch | 244 条全部是 Pixelfx 运行时收录（`package.json:80 pixelfx github:patch-gg/pixelfx`、`vfx-catalog.ts`），overlap 244/244；AGPL 只参考，`canonicalEffectId=pixelfx:<id>` |

### 5.2 2D 引擎/粒子库（8 个项目，26 条代表清单）

pixi（示例粒子容器/爆炸/星流）、phaser（particle-emitter、Glow/Blocky 滤镜示例）、tsparticles（fire/fireworks/confetti/snow preset）、canvas-confetti（realistic/fireworks/snow）、proton（bigfire/bomb/fireworks/fireball 示例）、phenomenon（单 demo）、pixi-filters（bloom/glow 等滤镜）、pixi-particles（emitter/示例）。

处置：这些项目自带的是**引擎内建粒子/滤镜示例**，构成上多为"配置 + 引擎发射器"，在本项目里作为"可借鉴的配置化/API 形态"；登记代表样本（每条带 commit/sourcePath/证据），未逐项分类的余量在 `remaining`（142 条）。没有任何一个示例能脱离引擎在本仓库直接播放，故不作为"可独立播放的特效子件"。

### 5.3 3D / GPU 粒子（11 个项目，29 条代表清单）

three（粒子/后处理示例）、postprocessing（Bloom/DOF 等，登记 4）、regl、ogl、three-nebula、three-quarks（VFX 示例，登记 4）、vfx-js、shader-particle-engine（14 条示例，登记 3）、babylon（仓库无 in-repo 官方示例，Playground 另库；交接最终枚举 15 条，本研究只核粒子系统能力面）、playcanvas（examples 1796 文件，particles 7 目录 / posteffects 14 脚本；交接枚举 24 条）、the-forge（Examples_3 39_ParticleSystem，C++/FSL，不可 Web 复用；交接枚举 8 条）。

处置：全部为**引擎/管线级参考**，没有可直接摘出的独立特效资产；代表样例登记 + 余量说明（201 条未逐项）。写实/3D 线在本项目仍是"搁置/收藏"状态（docs/04/06）。

### 5.4 动画运行时（4 个项目，0 条资产）

lottie（11 个动画 JSON：ripple/lights/monster 等 UI/图标动画；交接最终枚举 8 条视频/动画示例）、spine（32 示例工程、175 个 .json/.atlas/.skel；Spine Runtimes License 非开源；交接枚举 0 条）、rive（53 个 .riv；交接枚举 0）、rive-react（21 个 .riv；交接枚举 0）。处置：**非 VFX 资产**，作为"动画资产 + 运行时"形态参考；Spine 许可受限，只参考不拷资产。

### 5.5 编辑器（3 个项目）

effekseer（交接最终枚举 90 个 `.efkproj/.efkefc/.efk` 工程/二进制；本研究独立枚举 97；需 Windows GUI 编辑器或 C++/原生运行时，未逐项打开）、particle-editor（20 个 emitter preset JSON，人工读 4 个 + 1 条运行，登记 5）、phaser-particle-editor（只有编辑器 UI + 粒子贴图，无成品 preset）。处置：**编辑器形态 + preset 导出**参考；产物二进制/依赖引擎，不在本仓库复现。

### 5.6 学习/合集/Unity 特效（10 个项目，24 条代表清单）

thebookofshaders（交接最终枚举 134 个 glsl 示例，本研究独立枚举 155，登记 lava-lamp/metaballs/clouds）、3d-shaders（交接 21 个教学 shader，独立 35，登记 3）、awesome-creative（索引型，无代码）、awesome-unity-shader（交接 13 条，独立 67，登记 3）、shader-effects-inc/shaders（201 个面向 agent 的 shader，登记 3）、keijiro-*（Skinner 4 / Kino 8 / KinoGlitch 2 / Noise 5 / Klak 5；登记 2-3 条/项目）。处置：shader 图元/后处理/教学参考，逐条分类收益低（369 条未逐项），代表样本 + 余量已记录。

---

## 6. 重组样例：`pixelfx:moves/fireball-throw`

### 6.1 原作（上游原样，未改一行）

`src/fx/moves/fireball-throw.js`：`THROW=0.95, FLY=0.46, HIT=1.41, SPEED=340, TX=190`（L9）；`create = chain([...])`（L47-51）：

| 子件 | 入口 | t | until | 位置/轨迹 | 覆盖 |
|---|---|---:|---:|---|---|
| `pixelfx:arcane/spell-charge` | `src/fx/arcane/spell-charge.js` | 0.08 | 0.95 | 0,0 | `palette: PAL.fire`（子件默认 `PAL.arcane`，由 cue 覆盖） |
| `pixelfx:fire/fireball` | `src/fx/fire/fireball.js` | 0.95 | 1.41 | `x(t)=28+(t-0.95)*340`，y=-22 | — |
| `pixelfx:explosions/small-explosion` | `src/fx/explosions/small-explosion.js` | 1.41 | —（跑完自身 5.4s） | x=190，y=0 | — |

招式 `meta`：`size 356×244, origin 64,198, duration 6.81, fps 30, actor 2, bg ground`；`act` 的 pose 关键帧 `-0.42…6.81`、hit `t=1.41`（冻结 0.18s / 震屏 / 击退 / char 染色），由 `createAct` 驱动角色和靶子。

### 6.2 三类改动（全部在 `work/composition/demo/arrangements.mjs` 的 `adaptedCues` / `adaptedAct`）

**改动 1 —— 同一个子件，改开始/结束时间**
`spell-charge` 模块对象**原样复用**（`originalCues[0].fx === adaptedCues[0].fx` 断言通过），只把 cue 的 `until` 从 0.95 改到 1.35；`fireball` 的 `t` 随之后移到 1.35。效果：蓄力多持续 0.4s（+12 帧），火球出场帧 29 → 41。

**改动 2 —— 改位置/运动轨迹**
`fireball` 的 `x(t)`：`28+(t-0.95)*340` → `40+(t-1.35)*240`（起点 +12px、速度 340→240 px/s、终点仍收在 TX=190）；`y`：常数 -22 → `-22 - 10*sin(π*(t-1.35)/0.625)`（10px 上弧）。实测锚点（招式本地坐标，已含原点 64,198）：原作 y 恒 176、x 97.67→245；改版 y 175.16→166.00→175.58、x 108→252，速度拟合 340.0 vs 240.0 px/s。

**改动 3 —— 用另一个可独立播放的现有特效替换一个子件**
cue[2] 的 `fx: explosions/small-explosion` → `impacts/ground-slam`（`src/fx/impacts/ground-slam.js`，独立 meta/create，可单独 `createFx`；standalone 渲染 90/97 帧非空）。cue 索引保持 2，`chain` 仍分配 seed=3，保证"只换内容、不换编排参数"的对照最干净。替换后：地面冲击波/裂纹/尘土替代火焰爆炸，可见尾部从原 195 帧（6.50s）变为 148 帧（4.93s）——**替换会改变整招的可见长度**（ground-slam 3.2s < small-explosion 5.4s），整招 `duration` 仍是 7.375s，尾部 3.475s 空放，说明编辑器需要联动 duration/act recovery，见 §6.5。

### 6.3 验证方法：固定 seed/时间 + 子件仪表化

`demo/verify.mjs` 做了 4 层验证（共 26 条断言，全部通过）：

1. **上游原样 vs 观察副本**：把上游 `chain([...])` 字面量重写成 `originalMirror`，断言渲染 205 帧逐帧哈希/像素数完全一致——因此对 mirror 包一层"子件记录代理"得到的 create 帧/锚点是**上游真实行为**的证据，而不是对副本的观察。
2. **确定性**：同 seed=1、30fps 各重放两次，帧哈希全等；`seek`（从 0 重建并快进 k 步）与顺序播放第 50/120 帧哈希一致 = 播放器 `seek` 语义等价。
3. **子件仪表化**：包装子件模块的 `create/update/draw`，记录每个子件首次创建帧、每帧 `draw` 时的 `opts.x/opts.y`、子件本地时间 `tt`、painter `fade/lightK`。
4. **行为审计**：整招结束、循环子件截停、播放器 `stop()` 淡出、`light` 传播、act 时序对齐、独立子件单播。

关键帧（同一 seed=1、30fps、同画布）：

| 观测 | 原作 | 改版 | 断言/说明 |
|---|---:|---:|---|
| charge 创建帧（t） | 3（0.100） | 3（0.100） | 同一子件、同一 cue.t |
| charge 最后绘制帧 | 28 | 40 | `until` 0.95→1.35，硬切（无淡出帧），+12 帧 |
| fireball 创建帧（t） | 29（0.967） | 41（1.367） | +12 帧 / +0.4s |
| fireball 最后绘制帧 | 42 | 59 | 同样由 `until` 截停 |
| small-explosion 创建帧 | 43（1.433） | — | 原作 cue[2] |
| ground-slam 创建帧 | — | 60（2.000） | 改版 cue[2]，HIT 1.41→1.975（+0.565s） |
| 子件 seed（charge/fireball/blast） | 1/2/3 | 1/2/3 | `chain.js:11` 按 cue 索引分配，未因改版漂移 |
| 火球锚点采样（frame 29/32/36/39/42 vs 41/46/50/55/59） | y 恒 176；x 97.67→245 | y 175.16→166.00→175.58；x 108→252 | 直线 @340 → 弧线 @240 |
| 最后有像素帧 | 195（6.50s） | 148（4.93s） | 替换子件生命周期短 2.2s，尾部空放 |
| 整招 done() | t≥6.81 | t≥7.375 | 一次性按 meta.duration 结束 |
| act hit[0] | 1.41 | 1.975 | 与 chain 的 HIT 对齐 |
| 反例：改版 chain + 原作 act | — | hit 仍是 1.41 | 身体打击比落点早 0.565s（错位反例，见 §6.5） |

联系表与对照图（`work/tmp/composition/`，由 verify 生成，不入库）：

| 文件 | 内容 |
|---|---|
| `contact-original.png` / `contact-adapted.png` | 原作/改版各 10 个时间点（粒子/爆炸/尾部差异） |
| `compare-keyframes.png` | 同一绝对时间 8 帧 × 上下两行（原作 vs 改版） |
| `act-original.png` / `act-adapted.png` / `act-naive.png` | 带角色 act 的完整演出：原作 / 平移 act / 只改 chain 不改 act 的反例 |
| `child-charge.png` / `child-fireball.png` / `child-small-explosion.png` / `child-ground-slam.png` | 四个子件单独播放 |
| `telemetry.json` | 全部观测数值与 26 条断言明细 |

### 6.4 结束、循环子件截停与回放

- **整招结束**：move 是 `loop:false`，`duration=6.81`（改版 7.375）；`createFx.done()` 在 `t >= duration` 时翻真；draw 时 `t` 被 `min(t, duration)` 钳住；最后一帧按契约不画（205 帧渲染里 196-204 为空是收尾后帧）。改版把 duration 拉长到 7.375 后，ground-slam 在 155 帧（5.17s）后不再绘制，但整招仍继续到 7.375——**"子件结束"与"整招结束"是两件事**，编排层需要分别控制。
- **循环子件截停**：charge 和 fireball 的 `meta.loop` 都是 true；`chain` 在 `t >= until` 时直接把 cue 标 `over=true`，下一帧起不再 draw。实测 charge 最后绘制帧 28（t=0.933），29 帧（0.967）就完全消失，**没有 0.3s 淡出**；子件 painter 的 `fade` 在最后绘制帧仍为 1（证据：仪表化记录）。也就是说 `until` 是"硬切"，需要淡出时只能改子件模块或包一层 `stop()`（`chain` 不提供）。
- **播放器级 stop()**：在 t=2.0s 调 `createFx(move).stop()` 后，外层的 `p.fade` 会按 0.3s 递减，但 chain 的每个子件都会在 draw 时 `painterFor(frame).reset()` 并把自己的 `fade` 设为 1，**子件像素不淡出**（实测子件 draw 的 fade 恒为 1；整招在 stop+0.3s 后 done）。同理 move 级 `light` 选项也不传播（light=0 与 light=1 渲染的 205 帧哈希完全一致）。这是 chain 组合层的一个明确限制，报告在此记录，不修改上游。
- **回放**：同 seed 两次重放逐帧一致；`seek`/重建到任意帧与顺序播放同一帧哈希一致（纯函数子件与模拟子件的 120Hz 子步进都保持确定性）。联系表中的每个时间点都可以用 `verify.mjs` 重新生成。

### 6.5 act 依赖与反例

move 的 `act` 是**招式级数据**（pose 关键帧 + hits + dust），`chain` 只管子件时序；两者没有自动关联。改版把 HIT 从 1.41 推到 1.975 后：

- `adaptedAct` 用分段平移构造：`t < THROW` 的关键帧不变；`[THROW, HIT)` 加 +0.4s；`>= HIT` 加 +0.565s（pose/hit/dust 同步）。实测 act hit[0] = 1.975，与 ground-slam 落点对齐，`act-original/act-adapted` 联系表里身体演出与爆炸对齐。
- **反例** `adaptedNaive`：只改 `chain`、沿用上游 `act`，身体在 1.41s 就做出受击/闪光，而地面冲击在 1.975s 才出现——错位 0.565s。`act-naive.png` 可直接看到（1.4s 靶子已闪白、2.0s 爆炸才落地）。
- 结论：**可重组性不仅是特效子件的属性，也依赖招式数据（act）是否被同一套时间参数驱动**。编辑器导出时应把 cue 时间与 act 关键帧放进同一份可平移数据（本样例用 `shiftTime` 演示了最小实现）。

### 6.6 可复用的最小编排数据（编辑器/运行时可直接吃）

```jsonc
{
  "source": "pixelfx:moves/fireball-throw",
  "commit": "5294518ce7c72e48b6100a744596e0acf57f2826",
  "seed": 1, "fps": 30,
  "canvas": { "size": [356, 244], "origin": [64, 198] },
  "original": { "duration": 6.81, "cues": [
    { "child": "pixelfx:arcane/spell-charge", "entry": "src/fx/arcane/spell-charge.js", "t": 0.08, "until": 0.95,  "x": 0, "y": 0,  "options": { "palette": "PAL.fire" } },
    { "child": "pixelfx:fire/fireball",      "entry": "src/fx/fire/fireball.js",      "t": 0.95, "until": 1.41, "x": "28 + (t-0.95)*340", "y": -22 },
    { "child": "pixelfx:explosions/small-explosion", "entry": "src/fx/explosions/small-explosion.js", "t": 1.41, "until": null, "x": 190, "y": 0 }
  ]},
  "adapted": { "duration": 7.375, "cues": [
    { "child": "pixelfx:arcane/spell-charge", "entry": "src/fx/arcane/spell-charge.js", "t": 0.08, "until": 1.35, "x": 0, "y": 0, "options": { "palette": "PAL.fire" } },
    { "child": "pixelfx:fire/fireball",      "entry": "src/fx/fire/fireball.js",      "t": 1.35, "until": 1.975, "x": "40 + (t-1.35)*240", "y": "-22 - 10*sin(PI*(t-1.35)/0.625)" },
    { "child": "pixelfx:impacts/ground-slam", "entry": "src/fx/impacts/ground-slam.js", "t": 1.975, "until": null, "x": 190, "y": 0 }
  ]},
  "actShift": { "THROW": "+0.4s", "HIT": "+0.565s" },
  "controls": {
    "start": "cue.t", "end": "cue.until（硬切；chain 无 stop）",
    "position": "cue.x/cue.y（数或 t 的函数，招式本地 px）",
    "anchor": "子件 meta.origin（固定）+ cue.x/y", "seed": "(moveSeed ?? 1) + cueIndex",
    "palette": "cue 上的子件 options，长度不同自动 fit()"
  }
}
```

同一份数据也在 `work/composition/demo/arrangements.mjs` 的 `ARRANGEMENT_DATA` 中（可被后续编辑器/运行时直接 import）。

### 6.7 复现命令与实际输出摘要

```bash
# 断言（无渲染，约 1s；CI 友好）
node work/composition/demo/verify.mjs --no-sheets
#   22/22 checks passed（含 determinism/seek/时序/轨迹/替换/act/结束/stop/light/独立子件）

# 断言 + 联系表（约 8s，写到 work/tmp/composition/）
node work/composition/demo/verify.mjs
#   26/26 checks passed；[sheets] rendered in 5.9s；PNG：contact-*/compare-keyframes/act-*/child-*

# 上游原样渲染（对照，上游工具链）
node work/pixelfx-sandbox/tools/render.mjs moves/fireball-throw --zoom 2
#   moves/fireball-throw  205 frames -> work/pixelfx-sandbox/records/moves/fireball-throw/contact.png
```

环境：Node v25.8.1 / Windows；`references/pixelfx` 固定 `5294518c`；样例文件在 `work/composition/demo/`（`arrangements.mjs` + `verify.mjs`），临时产物在 `work/tmp/`（gitignored）。

---

## 7. 对编辑器/运行时的结论与后续

1. **可复用的小模型**：`{child id/entry, t, until, x/y(数或 t 函数), options, actShift}` 足以表达本研究所见的所有编排；`chain()` 的实现（`src/core/chain.js`，40 行）就是参考运行时。编辑器只需把"子件库（有独立入口的模块）"与"cue 时间轴"分开，并让 `act` 关键帧跟随同一时间参数。
2. **必须显式建模的边界**：`until` 硬切无淡出、`stop()`/`light`/`angle` 不向子件传播、子件锚点由模块固定、整招 duration 与子件生命周期可能不一致——这些都应该在编辑器里作为可见属性/警告，而不是隐藏行为。
3. **资产侧结论**：Pixelfx/Jeff/Codex 之外的"可独立播放子件"极少——引擎/库的示例是配置或整体 demo，编辑器产物依赖宿主。因此通用运行时的第一优先级是 `chain` 式 cue 调度 + 明确的子件契约，而不是期待每个参考项目都提供可拆资产。
4. **后续**：编辑器 UI、通用运行时集成、PixelForge/Jeff 的画廊接入由后续方案处理；本研究的 `ARRANGEMENT_DATA` 与 `data/assets.json` 是它们的输入。

---

## 8. 复现清单（干净 checkout）

```bash
# 0) 环境：Node >= 18（实测 v25.8.1），零第三方依赖；参考检出放 work/reference/（gitignored）
node tools/setup.mjs
node tools/apply-patches.mjs --check        # 输出 verified: 2 already there，exit 0
git -C references/pixelfx fetch --depth 1 origin 5294518ce7c72e48b6100a744596e0acf57f2826
git -C references/pixelfx checkout --detach FETCH_HEAD   # 若 setup 克隆到更新的上游

# 1) 数据：合并 4 份片段 + 校验（唯一 ID/字段/commit/行号/46 项目/汇总一致）
node work/composition/scan/build-data.mjs
node work/composition/scan/build-data.mjs --check
# 可选：若盘点会话发布了新的 catalog 检查点，刷新派生快照后再校验
node work/composition/scan/extract-catalog-handoff.mjs --commit <新 SHA>

# 2) 原始调查脚本（可按项目重跑）
node work/composition/scan/scan-pixelfx.mjs            # Pixelfx 244 条 + 运行样本（约 11s）
node work/composition/scan/scan-pixelfx.mjs --check    # 与磁盘 JSON 比对
node work/composition/scan/scan-jeff.mjs               # Jeff 31 条（需 work/reference/jeff-fx-forge）
node work/composition/scan/scan-refs-pixel.mjs         # 像素类 8 项目
node work/composition/scan/scan-refs-other.mjs         # 其余 36 项目记录校验

# 3) 重组样例（断言 + 联系表）
node work/composition/demo/verify.mjs

# 4) 报告表格（与合并数据一致）
node work/composition/scan/report-tables.mjs
```

实测摘要（本次）：`build-data` → 46/46 项目、636 条清单、630 已分类、6 待核实、0 problems；`sourcePath` 核验：555 条本地检出命中、72 条由交接检查点路径兜底、9 条仅有目录/交接级证据（warning，不影响分类）；catalog 交接 69f551c：1740 条参考特效 / 46 项目 / 38 available / 0 blocked，清单中 517 条 effectId 命中、104 条为独立核查自有 ID；`scan-pixelfx --check`、`scan-jeff`、`scan-refs-pixel --check`、`scan-refs-other`、`build-data --check` 全部 exit 0；`verify` → 26/26；`apply-patches --check` → exit 0；`render.mjs moves/fireball-throw` → 205 帧。

已知阻塞/条件：拉取参考项目需要 GitHub 网络（本机已完成浅克隆；离线复现只需 `data/` 与 `demo/`）；Unity/Godot/GameMaker/Flutter/C++ 项目无法在本机运行，已在各自 `remaining` 写明；上游若更新，特效数量/行号会漂移，需重新 pin 到本报告的 commit。

---

## 附录 A：数据字段速查

- `data/assets.json`：636 条资产。字段：`id, projectId, effectId, name, style, sourcePath, commit, category, depth, reason, evidence[], standalonePlayable, subEffectCount, arrangement, subEffects[], features{form,act,drawBack,drawBackStyle,drawPasses,emitters,additiveLight,actor,loop,options}, notes, previewUrl, canonicalEffectId`。
- `data/projects.json`：46 条项目记录。字段：`id, repo, commit, status, section, license, licenseEvidence, disposition, enumeration{total,source,notes}, checked{scope,samplePaths,commands}, notes, remaining`。
- `data/summary.json`：`projects`, `assets{total,classified,unverified,enumerated,unitemized,duplicates,byCategory,byDepth,byStyle,bySection,choreographedArrangements}`, `byProject[]`, `catalogHandoff`, `unverifiedAssets`, `unverifiedProjects`。
- `data/catalog-handoff.json`：从交接最终检查点派生的**小快照**（47 项目 × 1743 条 effect 的 id/sourcePath/status/commit/推荐用途，约 281KB），用于让 `build-data --check` 在干净 checkout（没有盘点会话的工作树）也可复现；`scan/extract-catalog-handoff.mjs` 可重新生成。
- 复现说明与脚本清单：[`work/composition/README.md`](../work/composition/README.md)；调查工作记录：`work/composition/scan/notes-*.md`。

## 附录 B：仍待核实/未逐项清单（汇总）

- 资产级待核实 6 条（beanfx，原因见 §2.4）。
- 未逐项分类 860 条（全部按项目的明细与口径见 `data/summary.json` 的 `byProject[].unitemized`；前 14 位：shaders 198、thebookofshaders 131、effekseer 90、three 42、pixi-filters 33、vfx-js 33、proton 32、postprocessing 30、playcanvas 24、pixi-particles 23、pixel-composer 20、tsparticles 18、3d-shaders 18、phaser 17，其余为各引擎/工具/教程项目的代表样本余量）。
- 项目级余量：交接最终检查点为 0 blocked，但仍有 12 个引擎/动画/教程项目只做到目录/样例级（babylon、playcanvas、the-forge、lottie、spine、rive、rive-react、effekseer、awesome-creative、phaser-particle-editor 等）；Unity/Godot/GameMaker/Flutter/C++ 依赖无法本机运行；Jeff 4 个重火力 preset 的 overall/layered 口径待美术复核；PixelForge AI 的 AGPL 许可范围只做归并说明。
- `sourcePath` 证据：9 条只到目录/交接级（thebookofshaders、3d-shaders、awesome-unity-shader、shaders、shader-particle-engine 的部分文件因 sparse checkout 未落地）；逐条见 `build-data` 的控制台 warning 输出（不写入 `summary.json`，以保证 `--check` 与本地检出状态无关），不影响项目/资产分类。另有 104 条独立核查产生的自有 effect id 不在交接条目中（见 §1.5）。
- 交接文件 `catalog/references.json` 已到最终检查点 69f551c；若之后再有更新，codex 可用 `scan/extract-catalog-handoff.mjs --commit <新 SHA>` 刷新派生快照并重跑 `build-data --check`。