# 特效构成研究：数据契约（work/composition/schema/CONTRACT.md）

本目录是一次并行调查的共享契约。主会话（lead）负责合并、写报告、提交与推送；各调查会话只写本文件列出的**自己那份**文件，不要 `git add/commit/push`，不要改动其它跟踪文件。

## 0. 工作区与基线

- 工作树（所有人共用）：本会话的独立 worktree（下文记作 `WT`；由 `git worktree add` 从最新 `origin/main` 建立）
- Pixelfx 上游检出（已复制，固定 commit）：`WT/references/pixelfx`，commit = `5294518ce7c72e48b6100a744596e0acf57f2826`
  - 效果模块枚举入口：`WT/references/pixelfx/src/fx/index.js`（`effects` 映射，共 244 条）
  - 效果文件目录：`WT/references/pixelfx/src/fx/<分类>/<名字>.js`；`_lib.js` 是分类内共享辅助，**不是特效**；`src/fx/index.js`、`src/fx/categories.js` 不是特效
  - 只读工具库：`WT/references/pixelfx/tools/lib/fxlib.mjs`（`allIds/loadEffect/renderFrames/renderAct/contactSheet/spriteSheet`）、`WT/references/pixelfx/tools/lib/png.mjs`
- 参考项目检出目录：优先复用**主工作区**（`code-fx` 主 checkout）的 `work/reference/` 共享目录（另一会话生成，只读；出现后再用）；没有就自己在 `WT/work/reference/` 浅克隆（该目录已被 gitignore）。两者都是可再生目录，**不要提交**。
- 固定版本优先用交接提示里的 SHA：Jeff-FX-forge `692db658bed853ffb4258f47852253ffcd51c8a9`，pixel-vfx-codex `7636ee640563ecdb018e3afb6e8a92f260e4f4bc`。其余项目浅克隆后记录 HEAD 完整 SHA；网络/接口失败时重试，再失败标 `blocked` 并写清可用证据。
- 本机 Node v25.8.1；脚本须兼容 Node ≥ 18、零第三方依赖。Windows 下用 `path.join`，不要假设 `/`。
- 临时产物（截图/联系表/日志）放 `WT/work/tmp/<你的名字>/`（已忽略）。**不要**把任何参考源码或截图写进 `WT/work/composition/` 的跟踪文件里。

## 1. 分类（category 枚举，严格四选一）

| 值 | 中文 | 判据（必须能指到源码） |
|---|---|---|
| `overall` | 整体 | 对外只有一个特效/预设；所查源码没有可独立调度/可实例化的阶段、层或子件。通用粒子、绘图、shader 图元属于基础能力，不算子件。 |
| `layered` | 内部拆层 | 源码里有可辨识的阶段、绘制层（如 back/front）或各自的发射器，但**共用同一个特效入口/状态**，子件没有独立入口，不能单独实例化并按时间/位置调度。Pixelfx `ice/frost-nova` 是对照（`export function draw` + `export function drawBack`，同一 `draw` 入口按层调用）；同一 `draw/create` 入口内 ≥3 个由不同时间窗/阶段函数/窗口化 helper 驱动的独立阶段也归此类（`features.stages`/`stageEvidence`）。 |
| `choreographed` | 独立子件编排 | 至少一个子件有**独立模块入口**（独立文件导出自己的 `meta`/`draw|create`），可被 `createFx` 单独实例化并按时间/位置调度。`arrangement` 再区分 `single`（只挂接一个独立子件）与 `multi`（多个子件编排）。 |
| `unverified` | 待核实 | 缺源码/入口/运行证据。`reason` 写清已查到什么、还缺什么。 |

判定顺序建议：先看有没有独立入口的子件（import + 各自的 `meta`），再看层级/发射器边界，最后才归 `overall`。`act`/角色不是特效子件，但要在 `features.act` 记录。

## 2. 数据文件（每个调查会话只写自己那几个）

主会话按登记表合并以下文件；文件不存在/字段缺失视为该会话未交付。

| 文件 | 写入者 | 内容 |
|---|---|---|
| `work/composition/data/pixelfx-assets.json` | pixelfx-scan | 244 条资产（数组） |
| `work/composition/data/pixelfx-project.json` | pixelfx-scan | 单个项目对象 |
| `work/composition/scan/scan-pixelfx.mjs` | pixelfx-scan | 可重复的静态扫描脚本，能重新生成上述数据（分类可人工复核覆盖，但需注明方式） |
| `work/composition/data/jeff-assets.json` | jeff-scan | Jeff 31 条资产（数组） |
| `work/composition/data/jeff-project.json` | jeff-scan | 单个项目对象 |
| `work/composition/scan/scan-jeff.mjs` | jeff-scan | 枚举/验证脚本 |
| `work/composition/data/reference-assets-pixel.json` | refs-pixel | 其余 pixel 分类项目的资产（数组） |
| `work/composition/data/reference-projects-pixel.json` | refs-pixel | 项目对象数组（pixel-composer、pixel-vfx-codex、spritefx、beanfx、pixelbolt、sprite-glow、pixelforge-ai、pixel-water-demo） |
| `work/composition/scan/scan-refs-pixel.mjs` | refs-pixel | 枚举/校验脚本 |
| `work/composition/data/reference-assets-other.json` | refs-engines | 2D/3D/动画/工具/学习类项目里确认的特效样例资产（数组，可为空） |
| `work/composition/data/reference-projects-other.json` | refs-engines | 其余项目对象数组（见第 6 节清单） |
| `work/composition/scan/scan-refs-other.mjs` | refs-engines | 目录/入口核查脚本 |

另外允许写：`work/composition/scan/notes-<你的名字>.md`（调查记录/命令输出摘要，会随交付提交）。

## 3. 资产记录（asset）字段

```jsonc
{
  "id": "pixelfx:moves/fireball-throw",      // 必填，全局唯一。格式 "<projectId>:<effectId>"
  "projectId": "pixelfx",                     // 必填，必须出现在 projects 里
  "effectId": "moves/fireball-throw",         // 必填，项目内的原始 ID/相对路径标识
  "name": "Fireball throw",                   // 必填，源码 meta.name 或目录名
  "style": "pixel",                           // pixel | cartoon | realistic | other | unknown
  "sourcePath": "src/fx/moves/fireball-throw.js", // 必填，项目仓库内相对路径（不要绝对路径）
  "commit": "5294518ce7c72e48b6100a744596e0acf57f2826", // 必填，完整 40 位 SHA
  "category": "choreographed",                // overall | layered | choreographed | unverified
  "depth": "source",                          // source（逐条读源码 + 行号证据）| batch（全量枚举 + 抽样人工复核）| sample（只见清单/采样）
  "reason": "一句话判定理由，引用关键结构",     // 必填
  "evidence": [                               // 必填，>=1 条
    { "kind": "static", "path": "src/fx/moves/fireball-throw.js", "lines": "43-47", "note": "chain([...]) 3 个 cue" },
    { "kind": "runtime", "path": "…", "lines": "…", "command": "node …", "note": "实际运行输出摘要" }
  ],
  "standalonePlayable": true,                 // 该资产本身能否被 createFx/loadEffect 直接实例化
  "subEffectCount": 3,                        // choreographed 必填；其余为 0
  "arrangement": "multi",                     // multi | single | none
  "subEffects": [                             // choreographed 必填，其余 []
    {
      "id": "pixelfx:arcane/spell-charge",    // 子件资产 ID
      "entry": "src/fx/arcane/spell-charge.js",
      "standalone": true,                     // 子件模块能否单独 createFx
      "t": 0.08,                              // 编排里开始时间（秒，招式本地时间；函数/表达式写成源码字符串）
      "until": 0.95,                          // 编排里结束时间（秒/字符串；缺省写 null）
      "x": 0, "y": 0,                         // 位置/轨迹（常数或 "(t)=>..." 字符串）
      "options": { "palette": "PAL.fire" },   // 参数覆盖（色板/seed 等，源码字符串）
      "controls": ["start", "end", "position"]// 从 chain() 实际能独立控制哪些：start/end/position/anchor/lifecycle
    }
  ],
  "features": {                               // 必填（不知道的字段写 null）
    "form": "sim",                            // pure（draw(t)）| sim（create(o)）| other
    "act": true,                              // 是否导出 act（角色关键帧/命中编排）
    "drawBack": false,                        // 是否有独立的后层绘制（角色后面的层）
    "drawPasses": 2,                          // draw/drawBack/update 等实际调用边界的 pass 数
    "emitters": 2,                            // 源码里独立发射器/粒子系统实例数（Particles/Bits/Lights/Blazes/new P 系列）
    "stages": 3,                              // 同一入口内可辨识的独立阶段/时间窗数（可选，默认 null）
    "stageEvidence": ["L33 时间常量", "L84-92 锁定阶段"], // 阶段证据（行号/说明，可选）
    "additiveLight": true,                    // 是否用 light 缓冲（加色混合）
    "actor": 2,                               // meta.actor（无则 false）
    "loop": false,                            // meta.loop
    "options": ["seed"]                       // 上游 meta.options 的键
  },
  "notes": "补充：子件能否替换/改锚点、限制条件等",
  "previewUrl": null,                         // 官方预览链接（可选）
  "canonicalEffectId": null,                  // 若该条目是另一条目的再创作/重复（如 pixelforge-ai 收录 pixelfx），指向规范 ID；否则 null
  "catalogMapping": {                         // 目录对齐（见 §4.1）；直接使用目录 ID 的条目可省略
    "status": "adopted",                      // adopted（采用目录 ID）| mapped（保留研究粒度 + catalogEffectIds）| research-extra（目录未覆盖，保留本地 ID）
    "catalogEffectIds": ["disappear-dissolve"], // 对应交接目录中的项目内唯一 ID（0..n；一个本地条目可覆盖多个目录条目）
    "relation": "one-to-one",                 // one-to-one | many-to-one | one-to-many | cross-file | none
    "catalogCommit": "2e403492cad79701eda908e253c237e26f9fbb94",            // 交接目录完整 SHA
    "localAssetId": "pixel-composer:Collections/Disappear/Dissolve", // 研究原始 ID（adopted 后 id 已改为目录 ID）
    "localEffectId": "Collections/Disappear/Dissolve",
    "adoptedEffectId": "disappear-dissolve",  // 仅 adopted
    "catalogNames": ["Dissolve"],
    "basis": "同项目同 sourcePath 且目录单条；采用目录 ID"
  }
}
```

要求：
- `evidence.path` 一律项目仓库相对路径；`lines` 写 `"起-止"`（含端点，1 基）或单行 `"42"`，判定前先核对行号真实存在。
- `choreographed` 的每个 `subEffects[].id` 必须能在同一次交付的资产数据里找到对应条目（跨项目也可以，如 `pixelfx:...`），并在 `scan` 脚本里校验。
- 批量扫描的条目 `depth: "batch"`，其中被人工复核过、能给出具体行号的写 `source`；两类都要在 `evidence[].kind`/note 里标明是"批量"还是"人工复核"。
- 运行时证据至少跑一次：用 `loadEffect`/`createFx` 实例化并出帧（可复用 `fxlib.mjs` 的 `renderFrames`），在 `note` 里写命令与"非空/帧数/时长"摘要；产物放 `work/tmp/`。

### 跨项目关联 ID 约定

- Pixelfx 保留原始 `分类/名字`（`pixelfx:moves/fireball-throw`），子件 ID 同规则。
- Jeff：`jeff-fx-forge:<preset 原始 id>`（如 `jeff-fx-forge:flying_dragon`）。
- 其余：`<projectId>:<项目内稳定 ID 或相对路径去扩展名>`；同一项目内不得重复。
- 再创作/重复条目（pixelforge-ai 收录 pixelfx 等）不重复分类，用 `canonicalEffectId` 指向规范条目；逐项判断无法进行时在项目 `notes`/`remaining` 说明数量与原因。

## 4. 项目记录（project）字段

```jsonc
{
  "id": "pixelfx",
  "repo": "https://github.com/patch-gg/pixelfx",
  "commit": "5294518ce7c72e48b6100a744596e0acf57f2826",
  "status": "available",              // available | reference-only | blocked
  "section": "pixel",                // pixel | 2d | 3d | anim | tools | learn
  "license": "MIT",                  // SPDX 或 "unknown"
  "licenseEvidence": "LICENSE:1-24",
  "disposition": "asset-library",    // asset-library | engine | editor | tutorial | collection | duplicate | shader-lib | demo
  "enumeration": {
    "total": 244,                    // 交接目录口径（available/reference-only 项目取目录 effects 数）；与 §4.1 对齐
    "studyTotal": 244,               // 本研究独立枚举数（与 total 不同时保留，供追溯口径差异）
    "source": "src/fx/index.js effects 映射", // 枚举口径
    "notes": "244 = 上游 checkout；与 docs/07 的 244 一致"
  },
  "checked": {
    "scope": "全量静态扫描 + 12 个 moves 源码逐条 + 3 个样本运行出帧",
    "samplePaths": ["src/fx/moves/fireball-throw.js", "..."],
    "commands": ["node work/composition/scan/scan-pixelfx.mjs"]
  },
  "notes": "处置结论/限制（许可证、素材权利、依赖、无法单播原因等）",
  "remaining": "未查/待核实的余量及原因；没有写空字符串"
}
```

- 46 个去重项目必须**每个都有一条 project 记录**；没有可枚举特效的项目 `enumeration.total = 0`，但 `checked.scope` 要写清检查了哪些入口/目录/样例。
- 被合并的重复项目（pixel-composer 在 docs 出现两次只保留一条；pixelforge-ai 收录 pixelfx）用 `disposition: "duplicate"` + `notes` 写规范项目/条目。
- 无法访问/无法复现时 `status: "blocked"`，`remaining` 写具体阻塞、已查范围、可重跑命令。
- 项目 `status`/`enumeration.total` 以交接目录最终检查点为准（`scan/align-project-records.mjs` 可重放）；本研究独立枚举数保留在 `enumeration.studyTotal` 与 `notes`。

### 4.1 目录对齐与余量口径（catalog handoff）

- **固定快照**：`data/catalog-handoff.json` 是从 03 上游盘点会话**最新已发布且确认**的 `catalog/references.json` 派生的小快照（项目 id/status/commit + 每项目 effects 的 id/sourcePath/recommendedUse + `handoff {branch,commit,published,projects,effects}`）。生成方式（显式 Git 对象/路径，禁止按当前目录搜索忽略文件）：
  ```bash
  node work/composition/scan/export-catalog-snapshot.mjs --commit <03 完整 SHA> --out work/tmp/composition/catalog-verified.json
  node work/composition/scan/extract-catalog-handoff.mjs --catalog work/tmp/composition/catalog-verified.json --commit <03 完整 SHA>
  ```
  `export-catalog-snapshot.mjs` 从主仓库 Git 对象读取并打印字节数/JSON 计数/SHA-256；各校验脚本（`build-data.mjs`、`scan-refs-pixel.mjs`、`scan-refs-other.mjs`）只读这一份已跟踪快照。
- **映射数据**：`data/catalog-mapping.json` 记录全部"本地 ID ≠ 目录 ID"的条目及决定（`adopt-catalog-id` / `keep-local-id` / `research-extra` / 证据不足时 `unverified`）、关系（one-to-one / many-to-one / one-to-many / cross-file / none）与依据；由 `scan/build-catalog-mapping.mjs` 生成、`scan/enrich-catalog-mapping.mjs` 补证据（`--check` 幂等校验）、`scan/apply-catalog-mapping.mjs` 应用到片段。规则：同项目同 sourcePath 且目录单条 → 采用目录 ID；多条研究条目共享一条目录条目 → 多对一，保留研究 ID + `catalogEffectIds`；一个源文件在目录里拆多条或跨文件载体 → 逐条人工确证后记 one-to-many/cross-file；目录未覆盖 → 研究额外条目（保留本地 ID 并说明依据）。**禁止仅按路径批量替换**。
- **映射证据**：每条非 research-extra 映射必须有 `evidence[]`，每项含 `{path, commit(完整 SHA), lines, jsonPath?, identifier, note}`：`identifier` 是真实入口/preset/注册键/发射器配置/JSON 对象键/明确的文件内片段，路径只用于找候选；单行 JSON/节点图同时写 `jsonPath`。行级 `verification {status, method, checked, missing}`；证据不足的标 `decision:"unverified"` 并从 matched 统计移除（当前 102 条全部 verified、0 unverified）。
- **unitemized（目录未逐项）口径**：按"已验证的目录唯一 ID 集合"计算——
  `unitemized(project) = |catalogValidKeys(project)| − |matchedUniqueKeys(project)|`；
  `catalogValidKeys` = 目录 effects 中 `recommendedUse !== "duplicate"` 的 id（项目内唯一）；`matchedUniqueKeys` = 本地资产直接使用或经 `catalogMapping` 证实命中的目录 id 集合，**同一目录键只计一次**（共享文件多对一不得重复扣减），研究额外条目不计入也不扣减。重复再分发（PixelForge AI 的 244 条 duplicate）作为 `duplicatesDeducted` 单独说明，不跨项目扣减。汇总必须能分别追溯：未分类（`unverified`）、未匹配/映射待核实、研究额外（`research-extra`）、目录未逐项（`catalogNotItemized`）。

## 5. 证据深度（depth）

- `source`：逐条读源码，证据能指到具体行；对易误判项做了人工复核。
- `batch`：全量枚举（脚本）+ 抽样人工复核；每条至少 1 条可定位证据，注明批量依据。
- `sample`：只读到清单/目录/官方预览，未能跑起来或未逐项读源码；必须在 `reason`/`remaining` 说明。
- 报告要求区分"批量扫描"与"人工复核"两类证据，所以请在 `evidence[].note` 里写明。

## 6. 项目分工清单（46 个去重项目，禁漏/禁重）

- **pixelfx-scan**（1）：`pixelfx`
- **jeff-scan**（1）：`jeff-fx-forge`
- **refs-pixel**（8）：`pixel-composer`、`pixel-vfx-codex`、`spritefx`、`beanfx`、`pixelbolt`、`sprite-glow`、`pixelforge-ai`、`pixel-water-demo`
- **refs-engines**（36）：
  - 2d（8）：`pixi`、`phaser`、`tsparticles`、`canvas-confetti`、`proton`、`phenomenon`、`pixi-filters`、`pixi-particles`
  - 3d（11）：`three`、`babylon`、`playcanvas`、`postprocessing`、`regl`、`ogl`、`three-nebula`、`three-quarks`、`vfx-js`、`shader-particle-engine`、`the-forge`
  - anim（4）：`lottie`、`spine`、`rive-flutter`、`rive-react`
  - tools（3）：`effekseer`、`particle-editor`、`phaser-particle-editor`
  - learn（10）：`thebookofshaders`、`3d-shaders`、`awesome-creative`、`keijiro-skinner`、`keijiro-kino`、`keijiro-kino-glitch`、`keijiro-noise`、`keijiro-klak`、`awesome-unity-shader`、`shaders`
  - 注意：`the-forge` 已在 3d 计数；`shader-effects-inc/shaders` key 用 `shaders`。共 8+11+4+3+10 = 36。项目仓库 URL 以 `docs/07-vfx-reference-projects.md` 为准；tools/fetch-references.mjs 的 key 与本节一致（缺的两个：`squarefeet/ShaderParticleEngine` → `shader-particle-engine`、`keijiro/Klak` → `keijiro-klak`）。

## 7. 交付前自检（每个调查会话）

1. 用脚本重新生成/校验自己的 JSON：JSON 可解析、无重复 id、必填字段齐全、`commit` 是 40 位 SHA、`category`/`depth`/`style` 在枚举内、`evidence.path` 在 checkout 中存在（pixelfx/jeff 必查）、`lines` 合法。
2. 统计条数并与基线核对：Pixelfx 244；Jeff 31（武侠与忍术 11、重火力 4、烟花 16）；pixel-vfx-codex 138（若实际有差异，写明差异来源）。
3. 跑至少 1 个运行时样本，命令与输出摘要写进 `scan/notes-<你的名字>.md`（供报告引用）。
4. 目录对齐（若本次条目涉及 03 目录）：`node work/composition/scan/export-catalog-snapshot.mjs --commit <03 SHA>` → `extract-catalog-handoff.mjs --catalog ... --commit ...` → `build-catalog-mapping.mjs --catalog ...` → `enrich-catalog-mapping.mjs --check` → `apply-catalog-mapping.mjs --check` → `align-project-records.mjs --check`，再跑 `node work/composition/scan/build-data.mjs --check`；映射/项目记录都必须是幂等可重放的。
5. 自检输出必须能证明：adopted 条目 id 唯一且等于目录 ID；many-to-one 条目的 `catalogEffectIds` 指向同一目录键且该键只计一次；research-extra 不计入 matchedUnique；每条映射有固定 SHA 的 `evidence[].commit/path/lines/identifier`；`matchedUnique + catalogNotItemized === catalogValid`。
4. 汇报写在完成消息里：文件路径、条数统计（按分类/深度）、实际命令与结果、未核实项及原因、你引用的 commit。