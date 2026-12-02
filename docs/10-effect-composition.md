# 10 · 特效构成研究与重组验证

> 研究对象：`patch-gg/pixelfx`（上游，commit `5294518ce7c72e48b6100a744596e0acf57f2826`）+ `docs/07` 清单里的 46 个去重参考项目。本文回答：**每个特效在源码里由什么构成、能不能拆、能不能独立调度**；**参考项目里有多少这样的资产、证据到哪一层**；**用现有 `chain()` + 播放器能力把 `pixelfx:moves/fireball-throw` 拆开重排后，时序/轨迹/替换是否真的可控且可验证**。
> 全部逐条数据、行号证据、映射证据、扫描脚本、校验脚本与重组样例在 [`work/composition/`](../work/composition/)；参考清单由 03 盘点会话维护，最终交接 SHA 见 §1.5。

---

## 0. 结论摘要

1. **Pixelfx 的 244 个特效里，只有 12 个具备"独立子件编排"**：`src/fx/moves/*` 用 `chain()` 把有独立 `meta`/`draw|create` 入口的子件按 `{fx, t, until, x, y, ...options}` 排成连招；8 个编排多个子件、4 个只挂接一个独立子件，共 31 个 cue、21 个不同子件模块。moves 之外**没有任何特效 import 其它特效模块**（0 个），即 Pixelfx 的可调度子件边界只存在于这 12 个文件。
2. **其余 232 个特效是"整体"或"内部拆层"**：48 个整体；184 个内部拆层——149 个有独立后层（`drawBack`），29 个虽无后层但内部有 ≥2 个各自独立的发射器，**另有 6 个由"同一入口内的独立阶段"判据识别**（本轮返工新增，见 §3.3）。它们共用一个特效入口/状态，子件不能单独实例化、不能按时间/位置调度；`ice/frost-nova` 是后层对照，`scifi/scanner`、`transitions/crt-off`、`projectiles/muzzle-smg` 是阶段对照。
3. **拆层不等于可编排**：`createFx.draw(frame, layer)` 按 `drawBack → 角色 → draw` 三段派发（`src/core/fx.js:70-84`）是"绘制层"边界；`chain()` 的 cue 才是"调度"边界（`src/core/chain.js:8-36`）。本轮据源码给"同一 draw/create 入口内的独立时间窗/阶段函数/窗口化 helper"新增机械判据 `features.stages`：3 条点名项 + 3 条同规则条目进入 `layered`，5 条规则候选经人工复核回退 `overall`（§3.3）。
4. **Jeff-FX-forge 31 个 preset 全部可独立播放**（Node 零浏览器 `makeJob` 出帧，31 项共 1880 帧）；结构上是内部拆层：27 个 preset 声明 2–16 个 layer，4 个重火力 preset 只有 1 层；**没有 preset 级子件编排**（13 个 `src/modules/*` 是绘图基础模块，无独立特效入口）。
5. **44 个外部参考项目**：84 条代表性样例本轮全部逐条复核，**59 条 overall / 25 条 layered**（此前 84 条全 overall）。回归项 `shader-particle-engine:explosion` 以源码确认 5 个 emitter 声明、2 个绘制 Group、实际挂载/渲染 4 个（§5.3）。
6. **46 个去重参考项目的处置**全部可追溯：636 条逐项资产、630 条已分类、6 条待核实；按分类 overall 276 / layered 342 / choreographed 12 / unverified 6。与 03 最终目录（`catalog/references.json`，交接 SHA `2e403492cad79701eda908e253c237e26f9fbb94`）做唯一键对账：**1496 个有效目录唯一键、已证实匹配 590、目录未逐项 906、重复再分发 244（PixelForge AI 单列扣减）、目录外研究条目 17**；119 条映射中 57 条采用目录 ID、45 条保留研究粒度（40 条多对一 + 5 条共享/跨文件人工确证）、17 条目录外；**102 条映射全部带固定 SHA 的源码证据（193 条 evidence 项，0 条待核实映射）**。
7. **重组样例证明三类改动可控**：相同 seed=1 / 30fps / 同画布下，蓄力子件 `until` 0.95→1.35s、火球轨迹 `28+340t`→`40+240t+弧线`、命中子件 `small-explosion`→`ground-slam`；子件创建帧 3/29/43 → 3/41/60，火球 y 恒 176 → 166…176，替换后可见尾部 195→148 帧。**28 条断言在带图与 `--no-sheets` 两种模式都执行且全过**（同一 check-list hash），比较图按同一 30fps 帧网格配对，0.30/1.40/2.00s 两排分别共用第 9/42/60 帧。

---

## 1. 方法、口径与可追溯性

### 1.1 工作区、环境与上游版本

| 项 | 值 |
|---|---|
| 工作树 | `G:\personal ai project\code-fx-worktrees\fx-composition-research`（分支 `codex/fx-composition-research`） |
| Node | v25.8.1（脚本要求 Node ≥ 18、零第三方依赖） |
| Pixelfx 上游 commit | `5294518ce7c72e48b6100a744596e0acf57f2826`（`references/pixelfx`；244 条 = `src/fx/index.js` effects 映射） |
| Jeff-FX-forge commit | `692db658bed853ffb4258f47852253ffcd51c8a9`（`src/index.js` 的 `list()` = 31） |
| 其余项目 | 每项目固定上游 SHA 见 `data/projects.json`；参考检出在 `work/reference/<project-id>/`（gitignored） |
| 参考目录交接 | `codex/fx-reference-intake` @ **`2e403492cad79701eda908e253c237e26f9fbb94`**（03 会话最终已发布且确认用于交接的 SHA）；`catalog/references.json` 47 项目 / 1743 条（SHA-256 `3dc12ab8e1ee368d7d1097b7b7d097d0f6e02bec30ef09e7a86a7d8bab9e6ef7`）；本研究导出快照 `work/tmp/composition/catalog-verified.json`，跟踪派生快照 `data/catalog-handoff.json` |

### 1.2 分类判据（严格四选一，逐条落在 `data/assets.json`）

| 分类 | 判据 | 本轮判定依据 |
|---|---|---|
| `overall` 整体 | 对外只有一个特效/预设，所查源码没有可独立调度的阶段或层 | 单一 `draw`/`create` 入口、无 `drawBack`、发射器 ≤1、可辨识阶段 <3（或阶段数≥3 但经人工复核不构成独立阶段，见 §3.3） |
| `layered` 内部拆层 | 有可辨识的阶段、绘制层或各自的发射器，但共用一个特效入口/状态，子件没有独立入口 | 有 `drawBack`（顶层 export 或 `create()` 返回）；或 ≥2 个 `Particles/Bits/Lights/Blazes` 实例；或同一入口内 ≥3 个由不同时间窗/阶段函数/窗口化 helper 驱动的独立阶段（`features.stages`） |
| `choreographed` 独立子件编排 | 至少一个子件有独立模块入口，可被实例化并按时间/位置调度 | 源码 `chain([...])` 的 cue；子件是 `src/fx/*/*.js`（自带 `meta` + `draw/create`）；`arrangement` 再分 `multi`/`single` |
| `unverified` 待核实 | 缺源码/入口/运行证据 | 只有 prompt/预览/二进制资产，或仓库不可复现且无独立入口；`reason` 写清已查范围与缺什么 |

通用粒子、绘图辅助（`_lib.js`）、shader 图元属于**基础能力**；角色 `act` 不是特效子件，记录在 `features.act`。阶段判据细节见 §3.3：`features.stages`（整数）与 `features.stageEvidence`（行号/说明数组）是新增的独立字段，不替代 `drawBack`/`emitters` 口径。

### 1.3 证据深度

| 深度 | 含义 | 本次数量 |
|---|---|---|
| `source` | 逐条读源码并给行号；易误判项人工复核 | 121 |
| `batch` | 全量脚本枚举 + 抽样人工复核（`evidence.note` 标注批量/人工） | 473 |
| `sample` | 只见清单/官方预览/目录，未能逐项读源码或运行 | 42 |

每条资产至少 1 条可定位证据；Pixelfx 244 条由 `scan-pixelfx.mjs` 静态+动态探针生成，71 条对源码逐条复核；外部 84 条本轮全部逐条读源码；目录映射另有 102 条固定 SHA 的源码证据（§1.5）。

### 1.4 ID 与数据流

- 资产 ID：`<projectId>:<项目内原始 ID>`。Pixelfx 保留 `分类/名称`；Jeff 用 preset 原始 id；Pixel VFX Codex 用裸文件名 id（与交接一致）；**目录已证实的同资产条目采用目录 ID**（如 `pixel-composer:disappear-dissolve`），多对一/研究粒度条目保留本地 ID 并用 `catalogMapping.catalogEffectIds` 记录目录键。
- 数据流：4 份调查片段 → `scan/extract-catalog-handoff.mjs`（显式 `--catalog` 路径 + `--commit` 完整 SHA）→ `data/catalog-handoff.json` → `scan/build-catalog-mapping.mjs` + `scan/enrich-catalog-mapping.mjs` → `data/catalog-mapping.json`（证据）→ `scan/apply-catalog-mapping.mjs` → 片段 → `scan/align-project-records.mjs` → `scan/build-data.mjs` 合并/校验 → `data/{assets,projects,summary}.json` → `scan/report-tables.mjs` 生成报告表。
- 字段扩展：`catalogMapping {status, catalogEffectIds, relation, catalogCommit, localAssetId, localEffectId, adoptedEffectId?, catalogNames?, basis}`；`features.stages`/`features.stageEvidence`；项目 `enumeration.studyTotal`（交接枚举与本研究独立枚举的差异可追溯）。
- 校验：唯一 ID、46 项目齐全、必填字段/枚举、完整 SHA、`sourcePath` 仓库相对、证据行号、子件 ID、映射证据（每条非 research-extra 映射必须有固定 SHA/路径/行号/identifier）、`matchedUnique + catalogNotItemized === catalogValid`。

### 1.5 与 03 参考目录的对齐（最终交接 SHA）

- `catalog/references.json`（`codex/fx-reference-intake` @ `2e403492cad79701eda908e253c237e26f9fbb94`）提供 47 个项目 / 1743 条 effect；本研究排除 code-fx 自研 3 条，46 个参考项目共 1740 条。导出方式（显式 Git 对象 + 完整 SHA，脚本同时校验 JSON、项目/effect 数并打印 SHA-256）：
  `node work/composition/scan/export-catalog-snapshot.mjs --commit 2e403492cad79701eda908e253c237e26f9fbb94 --out work/tmp/composition/catalog-verified.json`
  导出文件 1,703,680 字节、SHA-256 `3dc12ab8e1ee368d7d1097b7b7d097d0f6e02bec30ef09e7a86a7d8bab9e6ef7`、47 项目 / 1743 条（与交接 `docs/07` 记录一致）；派生快照 `data/catalog-handoff.json` 且被所有脚本直接读取（不再搜索忽略目录）。
- **119 条映射的处置（`data/catalog-mapping.json`）**：
  - 57 条一对一：同项目、同 `sourcePath` 且目录单条，**采用目录 ID**（如 Pixel Composer `pixel-composer:disappear-dissolve`）；
  - 40 条多对一：同一 preset 文件在目录里只有一条，但研究拆成多个子项（主要 Pixelbolt 的 `effects`/`fire-spells`/`water` 等共享文件），**保留研究粒度 ID**，`catalogEffectIds` 指向目录父项，并记录父项（文件级 `$.name`）与各子项（`$.effects.<child>`）入口；
  - 5 条共享/跨文件：Pixel Water Demo 的 `water.gdshader` 在目录里一条文件拆成 4 条 effect（`underwater-caustics`/`pixel-refraction`/`depth-tint-clarity`/`shoreline-foam`，本条 `water/caustics` 覆盖 2 个目录键，另 3 条按 shader 阶段/文件内行号分别确证）、`water/ripples` 跨到 `interactive-ripples`（water shader 的 ripples 阶段 + `main.gd` 的注入）、`lighting/day-night` 跨到 `stone-basin-day-night-scene`（`main.gd` 的 `choose_time` 昼夜切换）；
  - 17 条目录外研究条目（research-extra）：beanfx 3 条 README-only 示例、Pixel Composer 4 个目录未收录的节点图、Pixelbolt 8 个 showcase 场景内特效、Sprite Glow 2 个材质/场景；保留本地 ID 并在 `basis` 说明目录未覆盖的依据。
  - 映射证据：**102 条非研究额外条目全部 verified、0 条待核实**；共 193 条 evidence 项，位于 `data/catalog-mapping.json` 每行的 `evidence[]`，每条含 `path/commit/lines`（单行 JSON/节点图另含 `jsonPath`）与 `identifier`（入口/注册键/preset/JSON 键/文件内片段）+ `verification{status,method,checked,missing}`。生成/强化脚本：`scan/build-catalog-mapping.mjs`、`scan/enrich-catalog-mapping.mjs`（`--check` 可校验）。
- **unitemized 口径**：按目录唯一键计算。`catalogValidKeys = 目录 effects 中 recommendedUse !== "duplicate" 的键（按项目唯一）`；`matchedUniqueKeys = 本地资产直接使用或经 catalogMapping 证实命中的目录键集合（同一键只计一次）`；`unitemized(project) = |catalogValidKeys| − |matchedUniqueKeys|`。PixelForge AI 的 244 条 duplicate 单独作为 `duplicatesDeducted`，不跨项目扣减。逐项目验证 `有效键数 = 已证实匹配唯一键数 + 未逐项唯一键数`（总计 1496 = 590 + 906）。
- 计数示例（证明唯一键不重复扣减、研究额外项不减少目录缺口）：①一对一普通匹配 `pixel-composer:disappear-dissolve` 只计 1 个目录键 `pixel-composer:disappear-dissolve`；②共享文件多对一 `pixelbolt:examples/effects.fx.json` 的 5 条研究条目（dust/embers/leaves/shatter/sparks）共同只计 1 个目录键 `pixelbolt:effects`；③研究额外项如 `pixel-composer:Collections/3D/Coin toss` 不计入 matched，也不扣减 Pixel Composer 的目录缺口；④Pixel Water Demo 的 `water.gdshader` 4 个目录键由 4 条本地条目分别/组合覆盖，每个键只计一次。

### 1.6 生成说明

目录交接：`codex/fx-reference-intake@2e403492cad79701eda908e253c237e26f9fbb94`，`data/catalog-handoff.json`；46 个参考项目 / 1740 条 effect（有效唯一键 1496，重复再分发 244；38 available / 9 reference-only / 0 blocked）。

| 项 | 数量 |
|---|---:|
| 对齐前未命中目录 ID 的本地条目 | 119 |
| 采用目录 ID（一对一同文件） | 57 |
| 保留研究 ID + catalogEffectId（多对一/一对多/跨文件） | 45 |
| 目录未覆盖、保留研究 ID | 17 |
| 映射覆盖的目录唯一键 | 73 |
| 全库已匹配唯一目录键 | 590 / 1496 |
| 目录未逐项（有效键 − 已匹配唯一键） | 906 |
| 重复再分发扣减（PixelForge AI） | 244 |

关系分布：one-to-one 57；none 17；cross-file 2；one-to-many 1；cross-file-granularity 2；many-to-one 40。

`data/summary.json` 由 `scan/build-data.mjs` 生成，`scan/report-tables.mjs` 从同一份数据生成全部表格；本报告的表格均为其输出（避免文档与机器可读汇总漂移）。运行 `node work/composition/scan/build-data.mjs --check` 可验证提交数据未过期。

---

## 2. 总览：46 个项目、636 条逐项资产与目录唯一键对账

### 2.1 全局计数

| 统计 | 数值 |
|---|---:|
| 参考项目（去重，含 Pixelfx 自身） | 46 |
| available / reference-only / blocked | 37 / 9 / 0（交接目录含 code-fx 自研为 38 / 9 / 0） |
| 逐项资产清单（`data/assets.json`） | **636** |
| 其中已分类（overall/layered/choreographed） | **630** |
| 其中待核实 | **6** |
| 按分类：overall / layered / choreographed / unverified | 276 / 342 / 12 / 6 |
| 按证据深度：source / batch / sample | 121 / 473 / 42 |
| 目录 effect 条目（46 个参考项目） | **1740** |
| 目录有效唯一键（排除 244 条 duplicate） | **1496** |
| 已证实匹配唯一键 | **590** |
| 目录未逐项唯一键 | **906** |
| 重复再分发扣减（PixelForge AI） | **244** |
| 目录外研究条目 | **17** |
| 对齐前未命中目录 ID 的本地条目 | 119（57 采用目录 ID + 45 保留研究粒度 + 17 目录外） |

> **枚举口径提醒**：1740 是交接目录按项目枚举的 effect 条目数（Pixelfx 244、Codex 138、Jeff 31 等），单位以项目目录为准；跨项目相加只用于对账，不等同于"同类特效总数"。逐项目 `enumeration.source` 与 `studyTotal` 都记录了本项目口径。

### 2.2 按组统计（目录口径）

| 组 | 项目 | 目录总数 | 有效键 | 已匹配唯一 | 已查清单 | 研究额外 | 目录未逐项 | 待核实 |
|---|---:|---:|---:|---:|---:|---:|---:|---:|
| pixel | 10 | 831 | 587 | 506 | 552 | 17 | 81 | 6 |
| 2d | 8 | 168 | 168 | 26 | 26 | 0 | 142 | 0 |
| 3d | 11 | 230 | 230 | 29 | 29 | 0 | 201 | 0 |
| anim | 4 | 8 | 8 | 0 | 0 | 0 | 8 | 0 |
| tools | 3 | 110 | 110 | 5 | 5 | 0 | 105 | 0 |
| learn | 10 | 393 | 393 | 24 | 24 | 0 | 369 | 0 |
| **合计** | 46 | **1740** | **1496** | **590** | **636** | **17** | **906** | **6** |

补充分类分布：pixel 组 217 overall / 317 layered / 12 choreographed / 6 unverified；2d 组 20 / 6 / 0 / 0；3d 组 12 / 17 / 0 / 0；anim 组 0 条资产（目录 8 条）；tools 组 5 / 0；learn 组 22 / 2。层级增长主要来自本轮 Pixelfx 阶段判据（+6）与外部代表样例复核（+25）。

### 2.3 逐项目处置表

（`目录总数` = 交接目录该项目 effects 数；`有效键` = 排除 duplicate 后的目录唯一键；`已匹配唯一` = 本清单已证实的目录唯一键；`已查清单` = 本地逐项资产数；`研究额外` = 目录未覆盖、保留本地 ID；`目录未逐项` = 有效键 − 已匹配唯一；`待核实` = 资产级 unverified。）

| 项目 | 组 | 状态 / 处置 | commit | 目录总数 | 有效键 | 已匹配唯一 | 已查清单 | 研究额外 | 目录未逐项 | 待核实 | 说明 |
|---|---|---|---|---:|---:|---:|---:|---:|---:|---:|---|
| `pixelfx` | pixel | available / asset-library | 5294518c | 244 | 244 | 244 | 244 | 0 | 0 | 0 | 余量见 remaining |
| `jeff-fx-forge` | pixel | available / asset-library | 692db658 | 31 | 31 | 31 | 31 | 0 | 0 | 0 | 余量见 remaining |
| `pixel-composer` | pixel | available / editor | 22dd7265 | 40 | 40 | 16 | 20 | 4 | 24 | 0 | 4 条目录未覆盖，保留研究 ID；余量见 remaining |
| `pixel-vfx-codex` | pixel | available / asset-library | 7636ee64 | 138 | 138 | 138 | 138 | 0 | 0 | 0 | 余量见 remaining |
| `spritefx` | pixel | available / asset-library | e5867cc0 | 34 | 34 | 34 | 34 | 0 | 0 | 0 | 余量见 remaining |
| `beanfx` | pixel | available / editor | b5b98c62 | 8 | 8 | 3 | 6 | 3 | 5 | 6 | 3 条目录未覆盖，保留研究 ID；6 条待核实；余量见 remaining |
| `pixelbolt` | pixel | available / editor | d0c6c810 | 76 | 76 | 27 | 65 | 8 | 49 | 0 | 8 条目录未覆盖，保留研究 ID；余量见 remaining |
| `sprite-glow` | pixel | available / shader-lib | 20b61d97 | 5 | 5 | 3 | 5 | 2 | 2 | 0 | 2 条目录未覆盖，保留研究 ID；余量见 remaining |
| `pixelforge-ai` | pixel | reference-only / duplicate | 4db32ed4 | 244 | 0 | 0 | 0 | 0 | 0 | 0 | 余量见 remaining |
| `pixel-water-demo` | pixel | reference-only / demo | d7f62501 | 11 | 11 | 10 | 9 | 0 | 1 | 0 | 余量见 remaining |
| `pixi` | 2d | available / engine | 5e6694b9 | 15 | 15 | 3 | 3 | 0 | 12 | 0 | 余量见 remaining |
| `phaser` | 2d | available / engine | 0b1f27c2 | 20 | 20 | 3 | 3 | 0 | 17 | 0 | 余量见 remaining |
| `tsparticles` | 2d | available / asset-library | 814efd3b | 22 | 22 | 4 | 4 | 0 | 18 | 0 | 余量见 remaining |
| `canvas-confetti` | 2d | available / demo | 20eebad5 | 10 | 10 | 3 | 3 | 0 | 7 | 0 | 余量见 remaining |
| `proton` | 2d | available / demo | b4fdef5e | 36 | 36 | 4 | 4 | 0 | 32 | 0 | 余量见 remaining |
| `phenomenon` | 2d | available / engine | 3cc0ce89 | 1 | 1 | 1 | 1 | 0 | 0 | 0 | 余量见 remaining |
| `pixi-filters` | 2d | available / shader-lib | e9d1ca98 | 37 | 37 | 4 | 4 | 0 | 33 | 0 | 余量见 remaining |
| `pixi-particles` | 2d | available / demo | 0fffdd9d | 27 | 27 | 4 | 4 | 0 | 23 | 0 | 余量见 remaining |
| `three` | 3d | available / engine | 8c808ac8 | 46 | 46 | 4 | 4 | 0 | 42 | 0 | 余量见 remaining |
| `babylon` | 3d | available / engine | edbb1cbe | 15 | 15 | 0 | 0 | 0 | 15 | 0 | 余量见 remaining |
| `playcanvas` | 3d | available / engine | 3077c94a | 24 | 24 | 0 | 0 | 0 | 24 | 0 | 余量见 remaining |
| `postprocessing` | 3d | available / shader-lib | a1f10355 | 34 | 34 | 4 | 4 | 0 | 30 | 0 | 余量见 remaining |
| `regl` | 3d | available / engine | 581f8071 | 8 | 8 | 3 | 3 | 0 | 5 | 0 | 余量见 remaining |
| `ogl` | 3d | available / engine | 385ce65c | 8 | 8 | 3 | 3 | 0 | 5 | 0 | 余量见 remaining |
| `three-nebula` | 3d | available / engine | 1264b628 | 19 | 19 | 4 | 4 | 0 | 15 | 0 | 余量见 remaining |
| `three-quarks` | 3d | available / engine | 9d0445c5 | 17 | 17 | 4 | 4 | 0 | 13 | 0 | 余量见 remaining |
| `vfx-js` | 3d | available / shader-lib | b0a966a4 | 37 | 37 | 4 | 4 | 0 | 33 | 0 | 余量见 remaining |
| `shader-particle-engine` | 3d | available / engine | 05c3cbfd | 14 | 14 | 3 | 3 | 0 | 11 | 0 | 余量见 remaining |
| `the-forge` | 3d | available / engine | cd504689 | 8 | 8 | 0 | 0 | 0 | 8 | 0 | 余量见 remaining |
| `lottie` | anim | available / engine | bede03d2 | 8 | 8 | 0 | 0 | 0 | 8 | 0 | 余量见 remaining |
| `spine` | anim | reference-only / engine | 2086ed6d | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 余量见 remaining |
| `rive` | anim | reference-only / engine | 5551515e | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 余量见 remaining |
| `rive-react` | anim | reference-only / engine | e41fe0c9 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 余量见 remaining |
| `effekseer` | tools | available / editor | b5700082 | 90 | 90 | 0 | 0 | 0 | 90 | 0 | 余量见 remaining |
| `particle-editor` | tools | available / editor | b61b1e7b | 20 | 20 | 5 | 5 | 0 | 15 | 0 | 余量见 remaining |
| `phaser-particle-editor` | tools | reference-only / editor | a80eb7d0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 余量见 remaining |
| `thebookofshaders` | learn | reference-only / tutorial | 5a537e76 | 134 | 134 | 3 | 3 | 0 | 131 | 0 | 余量见 remaining |
| `3d-shaders` | learn | available / tutorial | 29700852 | 21 | 21 | 3 | 3 | 0 | 18 | 0 | 余量见 remaining |
| `awesome-creative` | learn | reference-only / collection | 9643124b | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 余量见 remaining |
| `keijiro-skinner` | learn | available / demo | 4f1b8656 | 4 | 4 | 3 | 3 | 0 | 1 | 0 | 余量见 remaining |
| `keijiro-kino` | learn | available / shader-lib | 2e0dff77 | 8 | 8 | 3 | 3 | 0 | 5 | 0 | 余量见 remaining |
| `keijiro-kino-glitch` | learn | available / shader-lib | e1029503 | 2 | 2 | 2 | 2 | 0 | 0 | 0 | 余量见 remaining |
| `keijiro-noise` | learn | available / shader-lib | 550100d4 | 5 | 5 | 2 | 2 | 0 | 3 | 0 | 余量见 remaining |
| `keijiro-klak` | learn | available / engine | b38ec4db | 5 | 5 | 2 | 2 | 0 | 3 | 0 | 余量见 remaining |
| `awesome-unity-shader` | learn | reference-only / tutorial | 2e370410 | 13 | 13 | 3 | 3 | 0 | 10 | 0 | 余量见 remaining |
| `shaders` | learn | available / shader-lib | a5a5a33e | 201 | 201 | 3 | 3 | 0 | 198 | 0 | 余量见 remaining |
| **合计** | 46 项目 |  |  | **1740** | **1496** | **590** | **636** | **17** | **906** | **6** | 重复再分发 244 条单独扣减 |

### 2.4 待核实 / 未逐项 / 研究额外 / 排除原因

- **资产级待核实 6 条**（全部 beanfx）：仓库只有 eval prompt / README 远程 GIF，没有 draft 源码或产物；本机无 Rust `cargo`，0 条可复现。逐条原因见 `data/assets.json`。
- **目录未逐项 906 条**：引擎/库/编辑器/教程项目"目录已枚举、但本研究只抽取代表样本分类"的余量；逐项目数量见 `summary.catalogGaps` 与 §2.3。原因：这些条目是引擎示例/着色器/preset 工程，逐条分类收益低；三类内容库（Pixelfx/Jeff/Codex）与 6 个像素资产库已逐项覆盖。
- **研究额外 17 条**（research-extra）：目录未列出其 sourcePath 的条目；保留研究 ID，不计入 matchedUnique，也不扣减目录缺口；逐条 basis 见 `summary.alignment.researchExtrasList`。
- **重复再分发 244 条**：PixelForge AI 内嵌 Pixelfx，条目与 `pixelfx:<id>` 一一对应（overlap 244/244），按 `canonicalEffectId` 归并；244 条目录 duplicate 单独扣减，不重复分类；AGPL 只参考不拷码。
- **排除**：code-fx 自研 3 个特效（`fx/impacts/splinter-burst`、`fx/weather/cinder-drift`、`fx/moves/thousand-swords`）不在 `docs/07` 参考清单内，交接目录单列 self 项目，本研究未分类。
- 映射待核实：**0 条**（102 条非 research-extra 映射全部有固定 SHA 源码证据）；若未来某条证据失效，`catalog-mapping.json` 允许 `decision:"unverified"` 并把它从 matched 统计中移除（当前无）。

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

其他构成特征（244 条全量）：`act` 73（全部 `actor:2`）；`loop:true` 108；`additiveLight` 243/244（唯一 false 是 `impacts/impact-frame`）；发射器分布 0:124 / 1:11 / 2:68 / 3:36 / 4:5（共 275 个构造点 = Particles 126 + Lights 107 + Bits 38 + Blazes 4）；moves 之外 import 其它特效模块的特效 = **0**。

### 3.2 构成分类（244）

| 分类 | 条数 | 判据落地 |
|---|---:|---|
| `overall` 整体 | 48 | 单入口、无 `drawBack`、发射器 ≤1、可辨识阶段 <3（或阶段数≥3 但人工复核不构成独立阶段） |
| `layered` 内部拆层 | 184 | 149 个有 `drawBack`（其中 80 个另有 ≥2 发射器）；29 个无后层但 ≥2 个独立发射器；**6 个由同一入口内的 ≥3 个独立阶段判据识别**（scifi/scanner、transitions/crt-off、projectiles/muzzle-smg、impacts/impact-frame、projectiles/muzzle-shotgun、projectiles/muzzle-pistol） |
| `choreographed` 独立子件编排 | 12 | 12 个 moves，8 multi / 4 single，31 cue / 21 个不同子件模块 |
| `unverified` | 0 | — |

`features.stages` 分布：1 阶段 187 条、3 阶段 36 条、4 阶段 13 条、5 阶段 4 条、6 阶段 4 条。检出 ≥3 阶段的 57 条中，6 条据阶段判据进入 layered（其余 51 条本来已因 drawBack/多发射器归 layered；5 条规则候选经人工复核回退 overall）。

### 3.3 阶段复核（本轮返工重点）

**新增默认判据**（`scan-pixelfx.mjs` 的 `detectStages`）：在单入口 `draw`/`create` 主体内检测四类机械信号并取最大阶段数——①draw 顶层、条件含 `t` 或其派生变量、块内绘图的 if 时间窗守卫；②以 `t` 为第一参数、≥3 return 的模块级阶段函数；③以 `t` 为第一参数、≥3 次不同 life/window 参数重复调用的本地 helper；④由 `t` 派生的 `Math.floor(t/FRAME)` 帧号与 ≥3 阈值比较的帧阶梯。阶段数 ≥3 且无独立模块子件入口 → `layered`；否则 `stages=1`。moves 不参与。新字段 `features.stages`/`features.stageEvidence`；旧 `drawBack`/`emitters`/`act` 口径不变。

**3 条点名项（默认规则直接判 layered，行号已按 checkout 实测）**：

| 条目 | 阶段 | 源码证据行号 |
|---|---:|---|
| `scifi/scanner` | 5 | 时间常量 L33（LOCK/SCAN0/SCAN1/DONE/LET）；锁定括号 L84-92；锁定闪光框 L93-101；轮廓逐行冷却 L102-110；扫描线 L111-126；读数 panel L127-144；单一 draw 入口 L81 |
| `transitions/crt-off` | 6 | 时间常量 L17；`shape(t)` 分段函数 L20-27（6 个 return 分支）；暖机辉光 L31-39；压扁画面 L42-53；亮线/亮点 L55-70；点余辉 L71-83；开点弹光 L84-86；单一 draw 入口 L29 |
| `projectiles/muzzle-smg` | 6 | `shots()` L27-30；6 次不同 life/window 调用：pop 光 L36-37(0.2s)、烟 L39-56(2.2s)、弹壳 L58-62(D)、闪焰 L64-70(2F1)、火星 L72-82(0.3s)、光 L84-90(0.15s)；单一 draw 入口 L32 |

**54 条基线 overall 的复核结果**：48 条维持 overall、6 条改判 layered（3 条点名项 + `impacts/impact-frame` 帧阶梯 L29-75、`projectiles/muzzle-shotgun` 延迟抛壳 L75-80/3 帧闪焰 L83-86/弹丸流 L88-98、`projectiles/muzzle-pistol` create 内 Particles+Smoke 两套独立粒子系统 + 闪焰/弹壳/光斑；后者默认 emitter 口径只数 Particles/Bits/Lights/Blazes，漏计 Smoke，故人工补判）。规则候选但人工回退 overall 的 5 条：`pickups/collect-burst`（0-0.5s 内并发构件）、`explosions/cartoon-pow`（并发叠加）、`lightning/spark-arc`（循环相位）、`scifi/glitch`（BURSTS 周期调制）、`critters/bird`（`wing(t)` 3 return 是拍翅姿态插值）。逐条依据（id | 旧分类 | 新分类 | 行号/理由）见 `scan/notes-pixelfx-scan.md` §5 与 `scan/overrides-pixelfx.json`（71 条人工复核记录）。

### 3.4 内部拆层对照：`ice/frost-nova`

`ice/frost-nova`（`src/fx/ice/frost-nova.js`）仍是"后层拆层"的典型：单 `create` 入口（L80），一个有 `Particles`/`Bits`/`Lights` 三发射器的 `create`；返回对象有 `drawBack(p)`（L187-193）与 `draw(p)`（L194-）。`createFx.draw(frame, layer)`（`src/core/fx.js:70-84`）按 layer 选其一，二者是同一实例的绘制层，没有独立模块/入口，不能单独 `createFx`、不能单独改开始时间或位置——因此是 `layered` 而非 `choreographed`。

### 3.5 独立子件编排：12 个 moves

每个子件都有独立模块入口，可单独 `createFx` 播放（`standalonePlayable` 全 true）。`t/until` 为招式本地秒；位置为招式本地 px。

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
| `moves/pistol-shots` | multi | 9 | projectiles/muzzle-pistol · 0.14 · — · 28,0 opts={"height":32}<br>projectiles/bullet-tracer · 0.14 · 0.26 · x(t),-32<br>impacts/hit-spark · 0.26 · — · 170,0 opts={"height":28}<br>projectiles/muzzle-pistol · 0.42 · — · 28,0 opts={"height":32}<br>projectiles/bullet-tracer · 0.42 · 0.54 · x(t),-32<br>impacts/hit-spark · 0.54 · — · 170,0 opts={"height":28}<br>projectiles/muzzle-pistol · 0.7 · — · 28,0 opts={"height":32}<br>projectiles/bullet-tracer · 0.7 · 0.82 · x(t),-32<br>impacts/hit-spark · 0.82 · — · 170,0 opts={"height":28} |
| `moves/rocket-launcher` | multi | 3 | projectiles/muzzle-shotgun · 0.6 · — · 34,0 opts={"height":21}<br>projectiles/rocket · 0.6 · 1.16 · x(t),-21<br>explosions/small-explosion · 1.16 · — · 200,0 |
| `moves/sword-combo` | multi | 3 | melee/sword-slash · 0 · — · 0,0<br>melee/double-slash · 0.5 · — · 10,0<br>melee/heavy-cleave · 1.04 · — · 20,0 |

**独立子件的可控制面**（以 `chain.js` 实际实现为准）：

| 控制项 | 是否可独立控制 | 实现位置/限制 |
|---|---|---|
| 开始时间 | ✅ cue `t`（秒，招式本地时间） | `chain.js:8-11`；实例在首个 `t >= c.t` 的帧创建 |
| 结束时间 | ✅ cue `until`；不写则随子件自身 `meta.duration`/`done()` | `chain.js:29-33`；`until` 是硬移除（`over=true`），不调用子件 `stop()`、无淡出 |
| 位置/轨迹 | ✅ cue `x`/`y`，常数或 `(t)=>...`（每帧按招式时间求值） | `chain.js:18-24`；`x` 叠加招式原点与 `flip` 符号，`y` 只加原点 |
| 锚点 | ⚠️ 只能改 cue `x/y`；子件内部锚点 = 子件 `meta.origin`，不能逐 cue 改 | 子件 `createFx` 用自身 origin |
| 参数覆盖 | ✅ cue 上其它字段（`palette`、`height` 等）合并进子件 options | `chain.js:11` + 子件 `resolveOptions`（色板长度不同自动 `fit`） |
| 生命周期/截停 | ⚠️ 只能靠 `until` 硬切；循环子件不会淡出 | `chain.js:29-33`；`chain` 未实现 `stop()` |
| seed | ✅ `chain` 分配 `seed = (move.seed ?? 1) + cueIndex` | `chain.js:11`；替换/插入 cue 会改变其后子件 seed |
| `flip` | ✅ 跟随招式整体 `flip`，再异或 cue `flip` | `chain.js:23` |

### 3.6 运行证据

`node work/composition/scan/scan-pixelfx.mjs`（约 11s，exit 0）对 4 个样本做 `loadEffect` + `renderFrames` 出帧，联系表在 `work/tmp/pixelfx-scan/`：ice/frost-nova 103/102、moves/fireball-throw 205/193、fire/torch 60/60、explosions/barrel-explosion 157/156（非空/帧数）。fireball-throw 子件探针：Spell charge create@父 t=0.100、Fireball @0.967、small-explosion @1.433；draw 时 chain 逐帧改写 `opts.x`（火球局部 33.67→181，爆炸固定 190）。

### 3.7 人工复核与限制

`depth=source` 的 121 条（全库）/ 71 条（Pixelfx）为人工复核；Pixelfx 本轮复核记录 71 条（12 moves + 54 条基线 overall + 5 条既有对照），见 `overrides-pixelfx.json`。限制：其余 173 条为批量扫描（机械结构字段 + 动态 import 探针，未逐条精读绘制细节）；act 时序/命中参数未展开；未对每条做视觉质量评估。

---

## 4. Jeff-FX-forge 全量（31 条）

### 4.1 结构与入口

- 固定 commit `692db658bed853ffb4258f47852253ffcd51c8a9`；入口 `src/index.js`：`list()` 返回 31 preset，`makeJob(preset)` 由 `src/core/renderer.js` 逐层渲染 RGBA。
- 分组与 docs/07 一致：**武侠与忍术 11 + 重火力 4 + 烟花 16 = 31**（`src/presets/` 三个文件；`list()`/`tools/render.mjs --list`/目录三方一致）。
- **舞台依赖**：`src/index.js` 静态 import `./stage/demo.js`（人物图集/稻草人/字体，47KB），只服务 `renderDemo()` 的 6 个舞台演示；31 个 preset 走 `makeJob(preset, MODULES)` 不经 stage。最小入口 = `src/core/renderer.js` 的 `makeJob` + `src/modules/*` + `src/presets/*`；4 样本与 `src/index.js` 路径逐帧 SHA-256 一致（零浏览器/零 DOM）。
- 许可：代码/预设/文档 MIT（`LICENSE:1-21`、`NOTICE.md:5`）；`dragon_claw_map` MIT（NOTICE:7）；演示人物 CC0 1.0（NOTICE:13）；稻草人 MIT（NOTICE:14）；pixelfx/Sprite Fusion 技法参考 MIT、未复制文件（NOTICE:18-25）；godot 分支第三方演示素材不在本库（NOTICE:29）。

### 4.2 构成分类（31）

- `layered` 27：preset 显式声明 2–16 个 layer（各层独立 module 状态 + `t_start/t_end/offset`），由 `Job.frame` 逐层 `module.render` 后 Post 合成（`src/core/renderer.js:71-78`、`105-128`），但共用 `makeJob` 单一入口，layer 不是可独立实例化的特效入口 → 内部拆层。
- `overall` 4：`gatling_storm`、`grenade_blaze`、`grenade_frost`、`grenade_thunder` 只声明 1 层，阶段硬编码在单模块 `render()`/`Buffer` 内（`gatling.js:262-268`、`grenade.js:84-89`、`137-140`、`378-445`、`450-540`）。
- `choreographed` 0：preset 纯数据、无跨 preset import；`src/modules/*`（13 个）是绘图基础模块，无独立特效入口。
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

31/31 全部可独立播放：Node 直接 `makeJob`，零浏览器/零 DOM；31 项合计 1880 帧，opaque>0 帧 24–123/项，RGBA 长度均为 w×h×4。4 个指定样本（早/中/晚帧，PNG 在 `work/tmp/jeff-scan/scan-render/`）：flying_dragon 288×280/2.467s/71-72 非空；taiji_formation 384×224/2s/57-60；grenade_frost 512×240/1.767s/51-53；firework_willow 176×240/4.4s/72-88。seed+7 改变 72/72、57/60、34/53、73/88 帧；`palette_main` 同长红色渐变覆写生效；同 seed 重复渲染逐字节一致。上游基准：固定 commit 内 `node tools/check.mjs` → "all 31 effects ok" + 6 demo staging；`tools/render.mjs --list` 31 项一致。

### 4.5 未核实

4 个重火力 preset 的 overall/layered 口径（若把模块内部阶段也计层可改判，行号已列）；未做美术质量评估；未跑浏览器 site 演示（`renderDemo` 6/6 已在 Node 验证）；未覆盖 godot 分支 1.x 129 特效；`firework_text` 未穷举自定义文字；未逐项比对 docs/readme/*.webp 与出帧。

---

## 5. 其余 44 个参考项目

> 逐项目 commit/许可/检查范围/命令/余量在 `data/projects.json`；本条按性质分组小结，完整逐项见 `data/assets.json`、`scan/notes-refs-pixel-scan.md`、`scan/notes-refs-engines-scan.md`。

### 5.1 像素内容型资产库（277 条清单）

| 项目 | 清单 | 分类 | 目录口径 | 关键结论 |
|---|---:|---|---|---|
| `pixel-vfx-codex` | 138 | 138 overall | 138 | 每个 `.js` 只有一个 `PXFX.define` 的 `draw(p,t)` 整体入口；layers/modules 只被 prompt/UI 消费、渲染器不消费 → 无可独立调度子件；id 与交接逐项一致；全量运行 138/138 非空 |
| `pixelbolt` | 65 | 57 layered / 8 overall | 76 | JSON recipe（pixelforge-fx）→ 帧动画；单文件多 preset 用 `$.effects.<key>` 计（多对一），单文件单 preset 采用目录 ID；`fireball` 实跑 compile+render 通过 |
| `spritefx` | 34 | 31 layered / 3 overall | 34 | 29 examples + 5 witch_summon；JSON 规格含 phases/layers（共享 build 入口）→ layered；`explosion` 实跑 `fx build` 0 faults |
| `pixel-composer` | 20 | 18 layered / 2 overall | 40 | 独立核查 82 个 `.pxcc` 模板，逐项登记 20 个特效语义节点图；16 条采用目录 ID（如 `disappear-dissolve`，图内节点 `Dissolve`），4 条目录外研究条目；需 GameMaker Studio 无法运行 |
| `pixel-water-demo` | 9 | 9 overall | 11 | Godot 4 水面/焦散/折射/泡沫/涟漪/瀑布/倒影/遮挡/昼夜；`water.gdshader` 一条文件对应 4 个目录键（逐阶段行号确证），`main.gd` 昼夜/涟漪为跨文件映射；无项目级 LICENSE（reference-only），无 Godot 未运行 |
| `sprite-glow` | 5 | 5 overall | 5 | Unity URP HDR outline：shader `Shader "Sprites/Outline"`、HDR 材质、Demo/TestAnimation 场景、GlowAnimation 动画；无 Unity 未运行 |
| `beanfx` | 6 | 0（6 待核实） | 8 | 只有 eval prompt / README 远程 GIF，无 draft 源码或产物；本机无 cargo，0 条可复现（唯一 6 条待核实）；3 条 prompt 按目录 ID 对齐，3 条 README 示例为目录外 |
| `pixelforge-ai` | 0（244 重复） | —（duplicate） | 244 | 244 条全部是 Pixelfx 运行时收录（`package.json:80`、`vfx-catalog.ts`），overlap 244/244；AGPL 只参考，`canonicalEffectId=pixelfx:<id>`，244 条 duplicate 单独扣减 |

### 5.2 2D 引擎/粒子库（8 个项目，26 条代表清单；20 overall / 6 layered）

pixi（3，均 overall：示例粒子容器/爆炸/星流）、phaser（3 overall）、tsparticles（4：fireworks 为 layered，其余 preset 单发射器/配置）、canvas-confetti（3：realistic/fireworks 为 layered，snow overall）、proton（4：fireworks 为 layered，bomb 的 `colorEmitter` L64 已注释未调用）、phenomenon（1：demo 内 10 个独立实例 → layered）、pixi-filters（4：bloom 3 filter pass → layered，其余整体）、pixi-particles（4：均单 emitter → overall）。处置：引擎内建粒子/滤镜示例，构成多为"配置 + 引擎发射器"，作为配置化/API 形态参考；没有可直接脱离引擎播放的资产。

### 5.3 3D / GPU 粒子（11 个项目，29 条代表清单；12 overall / 17 layered）

three（4：3 条多 pass/多 Points 层 layered，1 条 overall）、postprocessing（4：Bloom/GodRays 多 pass layered，2 overall）、regl（3：matrix_code 6 pass layered，2 overall）、ogl（3：post-bloom 多 pass layered，2 overall）、three-nebula（4：meteor/fireworks/arcane 多发射器 layered，1 overall）、three-quarks（4：explosion/muzzleFlash/AcidBoiling 多 ParticleEmitter layered，1 overall）、vfx-js（4：particle-explode、holo 多 pass layered，2 overall）、shader-particle-engine（3：explosion/multipleEmitters layered，1 overall）、babylon/playcanvas/the-forge（各 0 条清单、目录 15/24/8 条；引擎级/原生示例，参考管线）。

**回归项 `shader-particle-engine:explosion`（固定 SHA `05c3cbfdb44dff33b7b597452f81c0216da96e59`）**：`examples/explosion.html` L61-176 声明 5 个 `SPE.Emitter`（shockwave L61-91、debris L92-124、fireball L125-145、mist L146-164、flash L165-176）；两个绘制 Group L42-60（group additive、shockwaveGroup normal）；挂载 L178-181（`group.addEmitter(fireball).addEmitter(flash)`、`shockwaveGroup.addEmitter(debris).addEmitter(mist)`、scene.add×2）；渲染 L23-39（animate L23-32 → render L34-38，group.tick/shockwaveGroup.tick/renderer.render）。**shockwave 仅声明未挂载，实际参与渲染 4 个** → `layered`，`features.emitters=4`、`stages=2`；headless Chrome 运行证据 31.26% 非黑像素。

### 5.4 动画运行时（4 个项目，0 条清单；目录 8 条）

lottie（目录 8 条视频/动画示例）、spine（Spine Runtimes License，只参考不拷资产）、rive/rive-react（.riv 交互动画资产）。处置：**非 VFX 资产**，作为"动画资产 + 运行时"形态参考；本机未运行播放器。

### 5.5 编辑器（3 个项目；目录 110 条）

effekseer（目录 90 个 `.efkproj/.efkefc/.efk`；需 Windows GUI 编辑器或原生运行时，未逐个打开）、particle-editor（20 个 emitter preset JSON，登记 5 条代表，人工读 explosion/flame/cartoonSmoke/pixelTrail）、phaser-particle-editor（只有编辑器 UI + 粒子贴图，目录 0）。处置：编辑器形态 + preset 导出参考；产物二进制/依赖引擎，不在本仓库复现。

### 5.6 学习/合集/Unity 特效（10 个项目，24 条清单；22 overall / 2 layered；目录 393 条）

thebookofshaders（目录 134 条，登记 lava-lamp/metaballs/clouds 3 条 .frag）、3d-shaders（21 条，登记 3）、awesome-creative（索引型，目录 0）、awesome-unity-shader（13 条，登记 3；rapid-blur 3 Pass → layered）、shader-effects-inc/shaders（201 条，登记 Aurora/BokehBlur/Glow 3 条）、keijiro-*（Skinner 4 / Kino 8 / KinoGlitch 2 / Noise 5 / Klak 5；Kino streak 4 pass → 1 条 layered）。处置：shader 图元/后处理/教学参考，逐条分类收益低，代表样本 + 余量已记录。

---

## 6. 重组样例：`pixelfx:moves/fireball-throw`

### 6.1 原作（上游原样，未改一行）

`src/fx/moves/fireball-throw.js`：`THROW=0.95, FLY=0.46, HIT=1.41, SPEED=340, TX=190`（L9）；`create = chain([...])`（L47-51）——charge t=0.08 until 0.95 palette=PAL.fire；fireball t=0.95 until 1.41 x=28+(t-THROW)*340 y=-22；small-explosion t=1.41 x=190。meta：size 356×244、origin 64,198、duration 6.81、fps 30、actor 2、bg ground；act 关键帧 -0.42…6.81、hit t=1.41。

### 6.2 三类改动（`work/composition/demo/arrangements.mjs`）

1. **同一子件改起止时间**：`spell-charge` 模块对象原样复用（`originalCues[0].fx === adaptedCues[0].fx` 断言通过），cue `until` 0.95→1.35；fireball 起点随之 0.95→1.35（+0.4s/+12 帧）。
2. **改位置/运动轨迹**：fireball `x(t)` 28+340t → 40+240t（起点 +12px、速度 340→240 px/s），`y` 常数 -22 → -22-10·sin(π(t-1.35)/0.625)（10px 上弧）；实测锚点 y 恒 176 → 175.16→166.00→175.58，x 97.67→245 → 108→252。
3. **替换命中子件**：cue[2] `explosions/small-explosion` → `impacts/ground-slam`（独立 meta/create，可单播；同 cue 索引保持 seed=3）；可见尾部 195（6.50s）→148（4.93s）帧，说明替换会改变整招可见长度（duration 仍 7.375s，尾部空放，见 §6.5）。

### 6.3 验证方法与关键帧

`demo/verify.mjs`：①上游原样 vs 观察副本（原 chain 字面量重写）205 帧逐帧哈希/像素数完全一致；②同 seed 两次回放一致；③seek/rebuild 与顺序播放在第 50/120 帧哈希一致；④子件仪表化记录 create 帧、draw 时 `opts.x/y`、`paint.fade/lightK`；⑤行为审计（整招结束、循环子件 until 硬切、播放器 stop 淡出不传播、move 级 light 不传播、act 时序对齐、独立子件单播）。

| 观测 | 原作 | 改版 |
|---|---:|---:|
| charge 创建帧（t） | 3（0.100） | 3（0.100） |
| charge 最后绘制帧 | 28 | 40 |
| fireball 创建帧（t） | 29（0.967） | 41（1.367） |
| fireball 最后绘制帧 | 42 | 59 |
| small-explosion 创建帧 | 43（1.433） | — |
| ground-slam 创建帧 | — | 60（2.000） |
| 子件 seed（charge/fireball/blast） | 1/2/3 | 1/2/3 |
| 火球锚点采样 | y 恒 176；x 97.67→245 | y 175.16→166.00→175.58；x 108→252 |
| 最后有像素帧 | 195（6.50s） | 148（4.93s） |
| act hit[0] | 1.41 | 1.975 |
| 反例：改版 chain + 原作 act | — | hit 1.41（身体比落点早 0.565s） |

### 6.4 对照图（本轮修复）

`compare-keyframes.png` 改为**同一时间网格 + 同一固定 30fps 步长**分别从 0 重放原作/改版，`frame = round(t*30)` 按真实帧号配对（不再从两组稀疏 times 取下标或用 `round(t*15)` 兜底），标签用实际采样时间 `frame/30` 格式化；两排帧号/时间由 2 条新增断言校验（合计 28 条中的 2 条）。网格与帧号：0.30→9、0.80→24、1.10→33、1.40→42、1.70→51、2.00→60、2.50→75、3.50→105，两排完全一致（最大时间偏差 0.00e+0）。人工查看：

- **0.30s / 第 9 帧**：两排均为蓄力（spell-charge 金色环 + 手部亮核 + 火花，无火球）；
- **1.40s / 第 42 帧**：原作火球已飞行到画布右侧约 2/3（本地 x≈181，命中 HIT=1.41 前一帧，无爆炸）；改版火球刚在角色手边出手（本地 x≈52，charge 在第 40 帧硬切）；
- **2.00s / 第 60 帧**：原作 small-explosion 余波（橙色火团 + 烟柱 + 地面碎屑）；改版 ground-slam 落地（白黄闪光 + 横向冲击波，无火团）。

产物：`work/tmp/composition/compare-keyframes.png`（3024×564，`0.300s F9` 等标签）、`contact-original/adapted.png`、`act-original/adapted/naive.png`、`child-*.png`；遥测 `work/tmp/composition/telemetry.json`。

### 6.5 结束、循环子件截停与回放

- **整招结束**：move `loop:false`，`duration=6.81`（改版 7.375）；`createFx.done()` 在 `t >= duration` 翻真；draw 时 t 被 `min(t,duration)` 钳住；最后一帧按契约不画。
- **循环子件截停**：charge/fireball `meta.loop` 均 true；`chain` 在 `t >= until` 直接标 `over=true`，下一帧不再 draw（charge 最后绘制帧 28，29 帧完全消失，无 0.3s 淡出；子件 painter fade 最后绘制帧仍为 1）。
- **播放器级 stop()**：t=2.0s 调 `createFx(move).stop()` 后外层 fade 递减，但 chain 子件 draw 时各自 `painterFor(frame).reset()` 并把 fade 设为 1——子件像素不淡出；move 级 `light` 也不传播（light=0/1 的 205 帧哈希完全一致）。这是 chain 组合层的明确限制。
- **回放/seek**：同 seed 两次重放逐帧一致；seek/重建到任意帧与顺序播放同帧哈希一致（模拟子件 120Hz 子步进确定性）。两种验证模式断言清单/数量/顺序/hash 完全一致（28 条，`checkListHash=1257358360`）。

### 6.6 act 依赖与反例

act 是招式级数据（pose/hits/dust），chain 只管子件时序。改版把 HIT 1.41→1.975 后，`adaptedAct` 分段平移（`t<THROW` 不变；`[THROW,HIT)` +0.4s；`>=HIT` +0.565s，pose/hit/dust 同步），实测 act hit[0]=1.975，与 ground-slam 落点对齐；反例 `adaptedNaive` 只改 chain 沿用上游 act，身体在 1.41s 就受击而地面冲击 1.975s 才落地（错位 0.565s，`act-naive.png` 可见）。结论：可重组性也依赖 act 是否被同一套时间参数驱动，编辑器应把 cue 时间与 act 关键帧放进同一份可平移数据。

### 6.7 可复用的最小编排数据（编辑器/运行时可直接吃）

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

同一份数据也在 `demo/arrangements.mjs` 的 `ARRANGEMENT_DATA` 中。

### 6.8 复现命令与实际输出摘要

```bash
node work/composition/demo/verify.mjs            # 28/28 checks passed (mode: sheets, list 4af1c418)；约 6s，生成全部 PNG
node work/composition/demo/verify.mjs --no-sheets # 28/28 checks passed (mode: no-sheets, 同一 list hash)；不写 PNG
node work/pixelfx-sandbox/tools/render.mjs moves/fireball-throw --zoom 2   # 205 frames（上游工具链对照）
```

两种模式均 exit 0，断言总数一致（28），`telemetry.json` 记录 `assertions.total/passed/failed/checkListHash`、8 列 compare 网格的真实帧/时间与产物路径。

---

## 7. 对编辑器/运行时的结论与后续

1. **可复用的小模型**：`{child id/entry, t, until, x/y(数或 t 函数), options, actShift}` 足以表达本研究所见编排；`chain()`（40 行）就是参考运行时。编辑器只需把"子件库（有独立入口的模块）"与"cue 时间轴"分开，并让 act 关键帧跟随同一时间参数。
2. **必须显式建模的边界**：`until` 硬切无淡出、`stop()`/`light`/`angle` 不向子件传播、子件锚点由模块固定、整招 duration 与子件生命周期可能不一致——都应在编辑器里作为可见属性/警告。
3. **资产侧结论**：Pixelfx/Jeff/Codex 之外的"可独立播放子件"极少；引擎/库示例是配置或整体 demo，编辑器产物依赖宿主。通用运行时的第一优先级是 `chain` 式 cue 调度 + 明确子件契约。
4. **后续**：编辑器 UI、通用运行时集成、画廊接入由后续方案处理；本研究的 `ARRANGEMENT_DATA`、`data/assets.json`、`data/catalog-mapping.json` 是它们的输入。

---

## 8. 复现清单（干净 checkout）

```bash
# 0) 环境：Node >= 18（实测 v25.8.1）；参考检出由 tools/setup.mjs + 03 目录 SHA 准备
node tools/setup.mjs
node tools/apply-patches.mjs --check

# 1) 目录交接快照（显式 Git 对象 + 03 最终完整 SHA；脚本校验字节/JSON 并打印 SHA-256）
node work/composition/scan/export-catalog-snapshot.mjs --commit 2e403492cad79701eda908e253c237e26f9fbb94 --out work/tmp/composition/catalog-verified.json
node work/composition/scan/extract-catalog-handoff.mjs --catalog work/tmp/composition/catalog-verified.json --commit 2e403492cad79701eda908e253c237e26f9fbb94

# 2) 映射与证据、项目记录对齐（幂等）
node work/composition/scan/build-catalog-mapping.mjs --catalog work/tmp/composition/catalog-verified.json
node work/composition/scan/enrich-catalog-mapping.mjs
node work/composition/scan/apply-catalog-mapping.mjs
node work/composition/scan/align-project-records.mjs

# 3) 数据重建与全部校验（验收命令）
node work/composition/scan/scan-pixelfx.mjs
node work/composition/scan/scan-pixelfx.mjs --check
node work/composition/scan/scan-jeff.mjs --repo "<主工作区>/work/reference/jeff-fx-forge" --render --out work/tmp/composition/jeff
node work/composition/scan/scan-refs-pixel.mjs --check
node work/composition/scan/scan-refs-other.mjs --strict
node work/composition/scan/build-data.mjs
node work/composition/scan/build-data.mjs --check
node work/composition/scan/report-tables.mjs
node work/composition/demo/verify.mjs
node work/composition/demo/verify.mjs --no-sheets
git diff --check
```

实测摘要：46/46 项目、636 条清单、630 已分类、6 待核实、0 problems；目录 2e40349 的 1740 条 / 1496 有效键 / 590 匹配 / 906 未逐项 / 244 重复 / 17 研究额外，映射 102 verified（193 evidence 项，0 待核实）；`scan-*` 全部 exit 0，`build-data --check` exit 0，两种 verify 模式均 28/28。

已知条件：拉取参考项目需要 GitHub 网络（本机已完成固定 SHA 检出；离线复现只需 `data/`、`references/pixelfx` 与 `demo/`）；Unity/Godot/GameMaker/Flutter/C++ 项目无法本机运行，已在各自 `remaining` 写明；上游若更新，需重新 pin 到本报告 SHA。

---

## 附录 A：数据字段速查

- `data/assets.json`：636 条资产。字段：`id, projectId, effectId, name, style, sourcePath, commit, category, depth, reason, evidence[], standalonePlayable, subEffectCount, arrangement, subEffects[], features{form,act,drawBack,drawBackStyle,drawPasses,emitters,stages?,stageEvidence?,additiveLight,actor,loop,options}, notes, previewUrl, canonicalEffectId, catalogMapping?`。
- `data/catalog-mapping.json`：119 条映射。字段：`projectId, localAssetId, localEffectId, localName, sourcePath, catalogEffectIds, catalogNames, relation, decision, newEffectId, basis, commit, evidence[{path,commit,lines,jsonPath?,identifier,note}], verification{status,method,checked,missing}`；`handoff{commit,...}` 与 `counts`。
- `data/projects.json`：46 条项目记录（`status/enumeration{total,studyTotal,source,notes}/checked/license/...`）。
- `data/summary.json`：`projects`, `assets{total,classified,unverified,researchOnly,byCategory,byDepth,byStyle,bySection,choreographedArrangements}`, `catalogHandoff`, `alignment{rows,decisions,relations,adoptedCatalogIds,keptLocalIds,researchExtras,matchedUniqueKeys,catalogValidKeys,catalogNotItemized,duplicatesDeducted,evidenceRows,verifiedRows,unverifiedRows,evidenceItems,evidenceLocation,unverifiedMappings,researchExtrasList}`, `byProject[]`, `catalogGaps`, `unverifiedAssets`。
- `data/catalog-handoff.json`：03 交接目录派生快照（`handoff{branch,commit,published,projects,effects}` + 47 项目的 id/status/commit/effects[id,sourcePath,recommendedUse]）。
- 复现说明与脚本清单：[`work/composition/README.md`](../work/composition/README.md)；调查记录：`work/composition/scan/notes-*.md`。

## 附录 B：仍待核实/未逐项清单（汇总）

- 资产级待核实 6 条（beanfx，原因见 §2.4）。

### 待核实资产

- `beanfx:eval-hit-spark`（sample）：该条目是 eval 用例的提示词（brief），仓库不随附 draft 源码或导出产物；评测产物只存在于运行 /beanfx 时的项目目录（gitignored），本机无 cargo 无法生成。
- `beanfx:eval-ice-sword-slash`（sample）：该条目是 eval 用例的提示词（brief），仓库不随附 draft 源码或导出产物；评测产物只存在于运行 /beanfx 时的项目目录（gitignored），本机无 cargo 无法生成。
- `beanfx:eval-torch-loop`（sample）：该条目是 eval 用例的提示词（brief），仓库不随附 draft 源码或导出产物；评测产物只存在于运行 /beanfx 时的项目目录（gitignored），本机无 cargo 无法生成。
- `beanfx:examples/five-element-sword-array`（sample）：仓库内只有 README 提示词与 media 分支上的演示 GIF（远程 raw 链接），没有该特效的 Rust 源码 / 导出 sheet / 运行产物；本机无 cargo，无法复现。
- `beanfx:examples/moon-cleaving-blade`（sample）：仓库内只有 README 提示词与 media 分支上的演示 GIF（远程 raw 链接），没有该特效的 Rust 源码 / 导出 sheet / 运行产物；本机无 cargo，无法复现。
- `beanfx:examples/rain-calling`（sample）：仓库内只有 README 提示词与 media 分支上的演示 GIF（远程 raw 链接），没有该特效的 Rust 源码 / 导出 sheet / 运行产物；本机无 cargo，无法复现。

### 目录未覆盖、保留研究 ID 的条目（research-extra）

- `beanfx:examples/five-element-sword-array`（unverified）：交接目录未列出该 sourcePath 的条目；保留研究 ID，并在 notes 说明目录未覆盖的依据与已查范围
- `beanfx:examples/moon-cleaving-blade`（unverified）：交接目录未列出该 sourcePath 的条目；保留研究 ID，并在 notes 说明目录未覆盖的依据与已查范围
- `beanfx:examples/rain-calling`（unverified）：交接目录未列出该 sourcePath 的条目；保留研究 ID，并在 notes 说明目录未覆盖的依据与已查范围
- `pixel-composer:Collections/3D/Coin toss`（layered）：交接目录未列出该 sourcePath 的条目；保留研究 ID，并在 notes 说明目录未覆盖的依据与已查范围
- `pixel-composer:Collections/3D/Extrude`（layered）：交接目录未列出该 sourcePath 的条目；保留研究 ID，并在 notes 说明目录未覆盖的依据与已查范围
- `pixel-composer:Collections/Generator/Starfield`（layered）：交接目录未列出该 sourcePath 的条目；保留研究 ID，并在 notes 说明目录未覆盖的依据与已查范围
- `pixel-composer:Collections/Transform/Hit subtle`（layered）：交接目录未列出该 sourcePath 的条目；保留研究 ID，并在 notes 说明目录未覆盖的依据与已查范围
- `pixelbolt:showcase/diorama/art/shards`（overall）：交接目录未列出该 sourcePath 的条目；保留研究 ID，并在 notes 说明目录未覆盖的依据与已查范围
- `pixelbolt:showcase/tidewatch/art/effects/fx/dust`（layered）：交接目录未列出该 sourcePath 的条目；保留研究 ID，并在 notes 说明目录未覆盖的依据与已查范围
- `pixelbolt:showcase/tidewatch/art/effects/fx/hit`（overall）：交接目录未列出该 sourcePath 的条目；保留研究 ID，并在 notes 说明目录未覆盖的依据与已查范围
- `pixelbolt:showcase/tidewatch/art/effects/fx/leaves`（overall）：交接目录未列出该 sourcePath 的条目；保留研究 ID，并在 notes 说明目录未覆盖的依据与已查范围
- `pixelbolt:showcase/tidewatch/art/effects/fx/poof`（layered）：交接目录未列出该 sourcePath 的条目；保留研究 ID，并在 notes 说明目录未覆盖的依据与已查范围
- `pixelbolt:showcase/tidewatch/art/effects/fx/shards`（overall）：交接目录未列出该 sourcePath 的条目；保留研究 ID，并在 notes 说明目录未覆盖的依据与已查范围
- `pixelbolt:showcase/tidewatch/art/effects/fx/sparkle`（overall）：交接目录未列出该 sourcePath 的条目；保留研究 ID，并在 notes 说明目录未覆盖的依据与已查范围
- `pixelbolt:showcase/tidewatch/art/effects/fx/splash`（layered）：交接目录未列出该 sourcePath 的条目；保留研究 ID，并在 notes 说明目录未覆盖的依据与已查范围
- `sprite-glow:materials/SpriteOutline`（overall）：交接目录未列出该 sourcePath 的条目；保留研究 ID，并在 notes 说明目录未覆盖的依据与已查范围
- `sprite-glow:scenes/TestAnimation`（overall）：交接目录未列出该 sourcePath 的条目；保留研究 ID，并在 notes 说明目录未覆盖的依据与已查范围

### 目录未逐项（按项目）

shaders 198；thebookofshaders 131；effekseer 90；pixelbolt 49；three 42；pixi-filters 33；vfx-js 33；proton 32；postprocessing 30；pixel-composer 24；playcanvas 24；pixi-particles 23；tsparticles 18；3d-shaders 18；phaser 17；babylon 15；three-nebula 15；particle-editor 15；three-quarks 13；pixi 12；shader-particle-engine 11；awesome-unity-shader 10；the-forge 8；lottie 8；canvas-confetti 7；beanfx 5；regl 5；ogl 5；keijiro-kino 5；keijiro-noise 3；keijiro-klak 3；sprite-glow 2；pixel-water-demo 1；keijiro-skinner 1
- 目录未逐项 906 条（逐项目见 `summary.catalogGaps`；前 12 位：shaders 198、thebookofshaders 131、effekseer 90、three 42、pixi-filters 33、vfx-js 33、proton 32、postprocessing 30、playcanvas 24、pixi-particles 23、pixel-composer 20、tsparticles 18）。
- 研究额外 17 条（beanfx 3、pixel-composer 4、pixelbolt 8、sprite-glow 2），逐条 basis 见 §1.5/`summary.alignment.researchExtrasList`。
- 映射待核实 0 条；若后续证据失效，按 `catalog-mapping.json` 的 `decision:"unverified"` 口径移出 matched 统计。
- 项目级余量：12 个引擎/动画/教程项目只做到目录/样例级（babylon、playcanvas、the-forge、lottie、spine、rive、rive-react、effekseer、awesome-creative、phaser-particle-editor 等）；Unity/Godot/GameMaker/Flutter/C++ 依赖无法本机运行；Jeff 4 个重火力 preset 的 overall/layered 口径待美术复核；PixelForge AI 的 AGPL 范围只做归并说明；9 个曾因 partial checkout（`--filter=blob:none --no-checkout`）缺文件的条目（thebookofshaders/3d-shaders/awesome-unity-shader/shaders）已按固定 SHA `git restore --source=HEAD` 恢复，其源码行号已用于 `catalog-mapping.json` 的映射证据（0 条待核实映射）。
- 03 目录若再发布新检查点，需用 `extract-catalog-handoff.mjs --commit <新 SHA>` 刷新派生快照并重跑 `build-data --check`；本报告锁定 2e403492cad79701eda908e253c237e26f9fbb94。
