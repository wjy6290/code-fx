# refs-pixel 调查记录（8 个像素类参考项目）

- 会话：refs-pixel（子代理）／任务：task-3「像素类参考项目（8 个）资产清单与处置」
- 工作树：`G:\personal ai project\code-fx-worktrees\fx-composition-research`（下称 WT）
- 数据契约：`work/composition/schema/CONTRACT.md`
- 交付：`work/composition/data/reference-assets-pixel.json`（277 条资产）、`work/composition/data/reference-projects-pixel.json`（8 条项目记录）、本脚本 `work/composition/scan/scan-refs-pixel.mjs`、本记录
- 对齐检查点：lead 导出的 catalog 快照 `work/tmp/composition/catalog-checkpoint.json`（codex 检查点 **3bdc81c**）
- 调查时间：2026-12-02；本机 Node v25.8.1 / Python 3.11.4；无 cargo、Godot、Unity、GameMaker
- 未执行任何 `git add/commit/push`；未改动其它跟踪文件（仅写上述交付 + `work/tmp/refs-pixel/` 产物；`work/reference/*` 已 gitignore）

## 0. 结果总览

```
pixel-composer     status=available     enum.total=  82  assets=  20  category={"layered":18,"overall":2}  depth={"sample":20}
pixel-vfx-codex    status=available     enum.total= 138  assets= 138  category={"overall":138}  depth={"source":5,"batch":133}
spritefx           status=available     enum.total=  34  assets=  34  category={"layered":31,"overall":3}  depth={"batch":33,"source":1}
beanfx             status=available     enum.total=   6  assets=   6  category={"unverified":6}  depth={"sample":6}
pixelbolt          status=available     enum.total=  65  assets=  65  category={"layered":57,"overall":8}  depth={"batch":64,"source":1}
sprite-glow        status=available     enum.total=   5  assets=   5  category={"overall":5}  depth={"sample":5}
pixelforge-ai      status=reference-only enum.total= 244  assets=   0  category={}  depth={}
pixel-water-demo   status=reference-only enum.total=   9  assets=   9  category={"overall":9}  depth={"sample":9}
TOTAL assets=277 category={"unverified":6,"layered":106,"overall":165} depth={"sample":40,"source":7,"batch":230}
```

- 证据：static 292 条、runtime 141 条（codex 138 条批量运行 + fireball 单独出帧 + spritefx explosion build + pixelbolt fireball render）。
- 运行时验证实际跑通 3 个项目（codex / spritefx / pixelbolt）；其余 5 个受本机无对应引擎/工具链限制，只做静态入口核实（逐项原因见 §5）。

## 1. 取源与 commit（完整 40 位 SHA）

| 项目 | 参考源码目录 | commit | 备注 |
|---|---|---|---|
| pixel-composer | `WT/work/reference/pixel-composer`（本会话浅克隆，60822 文件） | `22dd72652220b8c335bbb56bf11351f2e503c5af` | catalog 3bdc81c=blocked；独立核查 |
| pixel-vfx-codex | `G:\personal ai project\code-fx\work\reference\pixel-vfx-codex`（主工作区共享只读检出，detached HEAD） | `7636ee640563ecdb018e3afb6e8a92f260e4f4bc` | 与 catalog 3bdc81c 一致 |
| spritefx | `WT/work/reference/spritefx` | `e5867cc05f6e1dc6207b8e1c3c65cef75e6ba51a` | catalog blocked；独立核查 |
| beanfx | `WT/work/reference/beanfx` | `b5b98c6255dcc04c361815e1b6b5070bd44500e5` | catalog blocked；独立核查 |
| pixelbolt | `WT/work/reference/pixelbolt` | `d0c6c810c60f096e781593a2367b703e79162a01` | catalog blocked；独立核查 |
| sprite-glow | `WT/work/reference/sprite-glow` | `20b61d978180372726963760cc8be9aa5d9aa16a` | catalog blocked；独立核查 |
| pixelforge-ai | `WT/work/reference/pixelforge-ai` | `4db32ed4946c00b408ebb8d088d185f6f353be54` | 与 catalog 3bdc81c 一致 |
| pixel-water-demo | `WT/work/reference/pixel-water-demo` | `d7f625017342c70516c807d7d2530e4ff7aa4b13` | catalog blocked；独立核查 |

所有 checkout 均以 `git -C <dir> rev-parse HEAD` + `git log -1 --format='%H %ci %s'` 双向核对；pixel-vfx-codex 另核对 `data/meta.json` 138 条与 `fx/*.js` 138 个一一对应。

## 2. 逐项目记录

### 2.1 pixel-composer（编辑器）— 82 个节点图模板，登记 20 个特效样例

- 枚举口径：`datasrc/Collections/` 下全部 `*.pxcc` 节点图集合（脚本解析 JSON `nodes` 数组），共 **82** 个，8 个分类：3D 5、Decoration 2、Disappear 13、Filter 11、Generator 3、Transform 4、Transition 6、Warp 8。
- 另有（不计入资产）：`datasrc/Welcome files` 33 个 `.pxc` 教程工程；`docs/examples` 4388 个单节点示例目录（250 种 Node_*）；`datasrc/Presets` 3 个节点预设（Alpha Isolate / Basic Puff / Cumulus）。
- 登记 20 个特效语义集合（depth=sample）：`Generator/Effects/Explosion`（24 节点）、`Generator/Effects/Lightning`（11）、`Generator/Starfield`（31）、`Warp/Water`（7）、`Warp/Ripple`（8）、`Warp/Kaleidoscope`（6）、`Filter/Glitch`（21）、`Filter/LED Glow`（11）、`Filter/Rim light`（17）、`Filter/Wave`（12）、`Disappear/Explode`（13）、`Dissolve`（11）、`Mosaic`（12）、`TV off`（5）、`Vanish`（14）、`Color Remove`（1）、`Transform/Hit subtle`（10）、`3D/Extrude`（9）、`3D/Coin toss`（16）、`Warp/Hmmmm`（1，Node_Twirl）。分类：多节点图 layered 18 / 单节点 overall 2。
- 构成结论：节点图以 Group Input/Output 作为单一集合入口，节点是编辑器内可复用组件（每个 `Node_*` 类型在 `objects/`/`datasrc/Nodes/` 有自己的定义），但**没有脱离 GameMaker 运行时独立实例化、按时间/位置调度的入口**，故不判 choreographed；也无 CLI/导出独立特效能力。
- 运行：**未运行**。README 要求 GameMaker Studio 2024.11.0.179（runtime 2024.11.0.227），本机无 GameMaker；`.pxcc` 只是 JSON 图数据，不能直接渲染。已静态核对入口行号（每个资产 evidence.path 指向 `.pxcc` 第 1 行单行 JSON，node 数/类型在 note 中列明）。
- 余量：4388 个单节点示例未逐项读；62 个非特效语义集合（图案/精灵/过渡）未登记；无官方 preview 与集合一一对应。

### 2.2 pixel-vfx-codex（内容型资产库）— 138/138 全量 + 全量运行

- 枚举口径：`data/meta.json` 138 条 + `fx/<id>.js` 138 个文件；vm 加载 `engine/pxfx.js` + `engine/kit.js` + 每个 fx，读取 `PXFX.define` 后的真实 `def`（loop/beats/params/layers/modules）做第三向核对。
- **pack 核对**（与 catalog 3bdc81c 一致）：game 64 + ultimate 28 + mass 10 + scale 12 + twist 12 + armory 12 = 138；game 64 条是 00GameDevs VFX 库的**像素再创作**（originKind=reinterpretation，名称/描述/配色/时长来自其目录），其余 74 条原创。
- 分类：**138 条全部 overall**。判据：每个文件是单一 `PXFX.define({..., draw(p,t)})`；`layers`（138/138 个文件有，8-10 条说明文字）与 `modules`（74 个文件有）只被 `engine/prompt.js:262-267` / UI 消费，`engine/pxfx.js` 不按层拆分、不提供子件入口 → 无 layered/choreographed。人工复核 5 个 pack 代表样本（fireball/abyss-flame-dragon/skyfall/downscale/twin-coil，depth=source），其余 133 条 depth=batch（批量行号 + 批量运行）。
- 运行（全部通过）：
  - `node tools/snap.mjs fireball --frames 3 --scale 1 --modes 2d --out work/tmp/refs-pixel/codex-snap` → `ok fireball 9.0 ms/frame display 2.86s (loop 3.2s; beats at display cast@0.25 hit@1.48)`，exit 0，产出 `fireball.png`（5667 bytes）。
  - 全量批量：`node work/tmp/refs-pixel/run-codex-batch.mjs <pixel-vfx-codex> 4 work/tmp/refs-pixel/codex-batch-runtime.json` → `effects=138 ok=138 empty=0 failed=0 totalLitPixels=2695322 framesPerEffect=8`（每特效 8 帧 = 3D/2.5D 各 4 帧，全部有非空像素），exit 0。
- 余量：133 条未逐行人工审查；`features.emitters` 未统计（draw 内联发射器，自动化不可靠，写 null）；2D 机位未纳入批量（只跑了 3D+2.5D）。

### 2.3 spritefx（内容型资产库）— 34 个 JSON 规格

- 枚举口径：`examples/**/*.json` 共 **34** 个 = 29 个 `examples/*.json` + 5 个 `examples/witch_summon/*.json`（与 README:239「29 effect specs plus the demo scene's 5」一致）。
- 分类：layered 31 / overall 3（按规格 `layers` 数：≥2 记 layered）。layers 是真实的合成层（10 种 layer 引擎：shape/particles/field/trail/bolt/cycle/doom/smoke/stream/water，见 `fx/layers/`），共用 `fx/compose.py` 的 tick 时序入口，子 layer 无独立可执行入口。
- 运行：`python -m fx build examples/explosion.json --out work/tmp/refs-pixel/spritefx-out` → `build: 0 faults`，exit 0；产出 `sheets/explosion.png`、`_emissive.png`、`_indexed.png`、`explosion.json` 及 `review/`（8 类审查图）。本机 Python 3.11.4，numpy 2.3.1 / Pillow 12.2.0 / jsonschema 4.26.0（pyproject 锁 2.4.6/12.3.0/4.26.0，未建 venv，版本略偏但构建通过）。
- 余量：其余 33 条未逐条 build（只做结构解析，depth=batch）。

### 2.4 beanfx（AI 生成管线/插件）— 6 个样例，全部 unverified

- 枚举口径：README「Examples」3 条（five element sword array、moon cleaving blade、rain calling）+ `plugins/beanfx/evals/{hit-spark,ice-sword-slash,torch-loop}/prompt.md` 3 条 = **6**。
- 未计入：brief-only eval（phoenix rising from ashes，只写 brief 不绘制）；4 个 casters（角色素材）；18 个 knobs（brief 参数说明）与 Rust kit 模块（基础能力）。
- 分类：6 条均 unverified（depth=sample）。只存在 prompt/远程 GIF（README 的演示 GIF 在 `media` 分支 raw 链接），仓库 HEAD 无 `drafts/`、无导出 sheet/JSON、无运行产物；生成需 Rust cargo + `/beanfx` skill。本机 `cargo` 不存在，**无法复现**。
- 余量：3 个 README GIF 未下载核对；eval 产物需实际运行 skill 才会产生（gitignored）。

### 2.5 pixelbolt（编辑器/工具链）— 65 条 pixelforge-fx 效果

- 枚举口径：`examples/*.fx.json` 26 个源 / 57 条 effects + `showcase/**/*.fx.json` 2 个源 / 8 条 effects = **65**。effectId 规则：单 effect 源 = 相对路径去 `.fx.json`（如 `examples/fireball`）；多 effect 源 = `<源>/<effect key>`（如 `examples/fire-spells/impact`）。
- 分类：layered 57 / overall 8（按 `layers.length + emitters.length >= 2` 判定）。源由 `src/fx.js` 统一编译成单条动画序列，子 layer/emitter 无独立配方入口。
- 运行：`node bin/pixelbolt.js compile examples/fireball.fx.json --out <tmp>/fireball.recipe.json` → `{"ok":true,"name":"fireball","width":56,"height":56,"frames":64,"animations":{"fireball-{n}":{"count":8,"frames":8,"duration":480,"loop":true,"fps":16.67}},"warnings":[]}`，exit 0；`node bin/pixelbolt.js render <recipe> --out <tmp>/render --gif` → 写出 `fireball.png`/`fireball.atlas.json`/`fireball.tres`/`fireball.pixel.json`/`fireball.css`/`frames/`(64)/`animations/`(8 方向)/`gifs/`(8)/`preview.html`，exit 0。
- 失败记录（已复核为设计行为）：直接 `node bin/pixelbolt.js render examples/fireball.fx.json` 会报 `"project.format: this is a pixelforge-fx source: compile it first (pixelbolt compile ...), then render the recipe it writes"`；源必须 compile 成 recipe 再 render。
- 余量：只实际编译/渲染 fireball；其余 64 条 depth=batch。showcase 8 条是场景美术 recipe（tidewatch/diorama），不属于文档列出的 26 个预设源。

### 2.6 sprite-glow（Unity shader 库）— 5 条

- 枚举口径：唯一 shader `SpriteOutline.shader`（Shader "Sprites/Outline"，240 行，1 个 Pass + `SPRITE_OUTLINE_OUTSIDE` 变体）+ 1 个 HDR 参数 Material 预设（`_IsOutlineEnabled=1`、`_OutlineSize=3`、`_OutlineColor≈(4.26,16.95,14.46)`）+ Demo/TestAnimation 两个场景样例 + GlowAnimationTest 动画片段 = **5**；均 overall（单一 shader 入口）。
- 构成：shader 只画 HDR outline（`[HDR] _OutlineColor`、`_OutlineSize 1-10`、`_AlphaThreshold`），真实发光依赖 Bloom 后处理 + HDR 管线（README:7,14）；组件 `SpriteGlowEffect`（`Assets/SpriteGlow/Runtime/SpriteGlowEffect.cs`，72 行）以 MaterialPropertyBlock 写参。
- 运行：**未运行**（本机无 Unity；工程依赖 URP 7.7.1 + Unity PostProcessing 3.1.1 + `com.elringus.unitycommon` git 包）。静态证据：shader 第 1-20/38-50 行、Demo.unity 第 324-326/485-487 行、material 第 72-87 行、anim 第 52-123 行关键帧。
- 余量：UIExample/TilemapExample 两个场景在 README 提及但场景内未搜到 SpriteGlow 序列化字段（可能在 prefab/子物体），未登记；Bloom profile 只定位未读；无法离线验证视觉效果。

### 2.7 pixelforge-ai（AGPL，收录/再分发 pixelfx）— disposition=duplicate，不建资产

- 核实：`package.json:80` 依赖 `"pixelfx": "github:patch-gg/pixelfx"`；`bun.lock:1565` 解析为 `a841596`（独立核对完整 SHA `a84159688af3ca37a4be05a0d422b94451b2e24e`，pixelfx 0.3.0）；`src/lib/pixelforge/vfx-catalog.ts` 第 7 行 `import * as index from 'pixelfx/fx/index'`，按 pixelfx 官方 effects 映射动态枚举 244 条；README 多处声明 244 built-in pixelfx VFX。**仓库内没有任何 vendored fx 源码** → 是收录/运行时再分发，不是改造。
- 数量核对：独立 `git show a841596:src/fx/index.js` 与 `git show 5294518:src/fx/index.js` 提取特效 id 集，各 **244** 条，overlap 244/244、0 差异（a841596 是基线 5294518 的上一版本，0.3.0→0.3.1 未增删效果）。
- 归并映射规则（写进项目 notes）：`pixelforge-ai:<pixelfx id>` ⇒ `canonicalEffectId = "pixelfx:<pixelfx id>"`（分类前缀原样保留，如 `pixelforge-ai:moves/arrow-shot` → `pixelfx:moves/arrow-shot`）。**未建任何重复资产**（资产里 pixelforge-ai = 0 条，脚本校验强制）。
- 许可：AGPL-3.0（`LICENSE:1-661`），只参考架构/思路，不拷代码。`enumeration.total=244`、disposition=duplicate、status=reference-only。
- 余量：未逐条比对源码 diff（只核对 id 集与 catalog 声明）；未运行 AGPL 应用；未盘点 pixelforge 自有 244 目录/预览 UI。

### 2.8 pixel-water-demo（Godot 4 demo）— 9 个可辨认效果样例

- 枚举口径：`demo/shaders/` 5 个 shader + `demo/scripts/main.gd` + `docs/water-vfx-design.md`。登记 9 条（depth=sample）：
  1) `water/surface` 水面合成（water.gdshader:4-30）；2) `water/caustics` 水下焦散+折射（16-17、45-60、113-114）；3) `water/shoreline-foam` 距离场岸线泡沫（18、61-74、114）；4) `water/ripples` 交互涟漪（19-22、78-84，uniform `ripples[16]`/`ripple_offsets[16]`）；5) `character/submersion` 角色渐进浸没（character.gdshader:4-22）；6) `waterfall/impact` 瀑布+落点扰动（waterfall.gdshader:3-22）；7) `environment/reflection` 环境倒影（reflection.gdshader:3-16,29）；8) `environment/foreground-occlusion` 前景遮挡（occlusion.gdshader:3-6）；9) `lighting/day-night` 昼夜光照（main.gd:16,104-156）。
- 构成：全部是 `canvas_item` 单 pass shader（水面内部的折射/焦散/泡沫/涟漪是同一 pass 的 uniform 开关），跨 shader 的昼夜是全局参数；**无独立可调度子件** → 9 条均 overall。
- 运行：**未运行**（本机无 Godot 4.7.2 / Compatibility 渲染器）。作者实机验证记录在 `evidence/`（parameters 覆盖、scene-regression runtime-report、render-checks、stone-basin 回归），本会话只静态核对入口行号。
- 许可：仓库**无项目级 LICENSE**（`docs/assets/README.md` 的「项目级许可」章节明确说明），故 status=reference-only、license=unknown；素材由 ImageGen 生成、第三方组件各自许可。
- 余量：158 项运行中参数未逐项验证；occlusion/reflection 只读入口与设计文档；无本会话截图。

## 3. 运行时验证汇总（实际命令 / 输出 / 产物）

| 项目 | 命令（cwd=该项目 checkout） | 结果 | 产物（work/tmp/refs-pixel/） |
|---|---|---|---|
| pixel-vfx-codex | `node tools/snap.mjs fireball --frames 3 --scale 1 --modes 2d --out <WT>/work/tmp/refs-pixel/codex-snap` | exit 0：`ok fireball 9.0 ms/frame display 2.86s (loop 3.2s; beats at display cast@0.25 hit@1.48)` | `codex-snap/fireball.png`（5667 B）、`codex-snap.log` |
| pixel-vfx-codex | `node <WT>/work/tmp/refs-pixel/run-codex-batch.mjs <pixel-vfx-codex> 4 <out>.json` | exit 0：`effects=138 ok=138 empty=0 failed=0 totalLitPixels=2695322 framesPerEffect=8` | `codex-batch-runtime.json`、`codex-batch-runtime.err.log` |
| spritefx | `python -m fx build examples/explosion.json --out <WT>/work/tmp/refs-pixel/spritefx-out` | exit 0：`build: 0 faults`，4 个 sheet + review/ | `spritefx-out/explosion/sheets/explosion.png` 等、`spritefx-build.log` |
| pixelbolt | `node bin/pixelbolt.js compile examples/fireball.fx.json --out <WT>/work/tmp/refs-pixel/pixelbolt-out/fireball/fireball.recipe.json` | exit 0：`ok=true frames=64 animation fireball-{n} 8f/480ms/loop` | `pixelbolt-out/fireball/fireball.recipe.json`、`pixelbolt-compile.log` |
| pixelbolt | `node bin/pixelbolt.js render <recipe> --out <WT>/work/tmp/refs-pixel/pixelbolt-out/fireball/render --gif` | exit 0：sheet/atlas/tres/css/animations/gifs 全部写出 | `pixelbolt-out/fireball/render/fireball.png` + `gifs/`（8）等、`pixelbolt-render.log` |

**无法运行（已记录原因，不做假验证）**：

| 缺什么 | 本机探测命令与结果 |
|---|---|
| Rust / cargo（beanfx） | `cargo --version` → `无法将"cargo"项识别为 cmdlet、函数、脚本文件或可运行程序的名称` |
| Godot（pixel-water-demo） | `godot --version` → `无法将"godot"项识别为 cmdlet…`（README 要求 Godot 4.7.2 Compatibility） |
| Unity（sprite-glow） | `where.exe unity` / `where.exe "Unity Hub"` → 无输出；工程需 Unity + URP 7.7.1 + PostProcessing 3.1.1 |
| GameMaker（pixel-composer） | `where.exe GameMaker` / `where.exe gamemaker` → 无输出；README 要求 GameMaker Studio 2024.11.0.179 |
| AGPL 应用（pixelforge-ai） | 不运行、不取代码（AGPL 只参考） |

- pixel-composer：需 GameMaker Studio 2024.11.0.179（本机无；`.pxcc` 为编辑器 JSON 图数据）。
- beanfx：需 Rust cargo + `/beanfx` skill（`cargo` 命令不存在；仓库无 draft 源码）。
- sprite-glow：需 Unity + URP 7.7.1 + PostProcessing 3.1.1（本机无 Unity）。
- pixel-water-demo：需 Godot 4.7.2 Compatibility（本机 `godot` 命令不存在）。
- pixelforge-ai：AGPL 只参考，不运行、不取代码。

## 4. 可重跑命令

```powershell
# WT 根目录
node work/composition/scan/scan-refs-pixel.mjs                 # 重新枚举并写 2 个 data/*.json
node work/composition/scan/scan-refs-pixel.mjs --check         # 只校验（JSON/字段/enum/id 唯一/evidence 路径与行号）
node work/composition/scan/scan-refs-pixel.mjs --stats         # 统计
node work/composition/scan/scan-refs-pixel.mjs --project pixel-vfx-codex --stats
```

- 数据文件路径：`work/composition/data/reference-assets-pixel.json`、`work/composition/data/reference-projects-pixel.json`。
- 脚本按「主工作区共享参考目录 → `WT/work/reference`」顺序解析 checkout；任一仓库缺失会打印清晰提示并把该项目标 blocked（不伪造数据）。
- 行号口径：脚本读文件时把 CRLF 归一化为 LF 后再计数，确保 evidence.lines 与编辑器/`read` 的 1 基行号一致；校验器同时用同一口径核对 evidence 行号未越界、evidence.path 在 checkout 中存在。
- `validate()` 会校验：必填字段、`style/category/depth/arrangement/status/section/disposition` 枚举、commit 40 位 SHA、id 唯一且前缀=projectId、evidence≥1 且 runtime 带 command、`enumeration.total` 与脚本枚举数一致、`pixelforge-ai` 无重复资产、`canonicalEffectId` 只能指向 `pixelfx:*`、choreographed 子件跨引用（本轮无 choreographed）。

## 5. 未核实项 / 风险

1. **pixel-composer**：未运行/未导出（缺 GameMaker）；4388 个单节点示例未逐项读；82 个集合中仅 20 个特效语义集合登记为资产，另 62 个（图案/精灵/过渡/移动）未登记，`enumeration.total=82` 是「可枚举模板总数」而非资产数。
2. **pixel-vfx-codex**：133 条 batch（仅批量行号 + 批量运行，未逐行人工审查）；`features.emitters=null`；2D 机位未批量；每条的 `features.options` 由 vm 读 `def.params` 得到，但未逐一核对参数语义。
3. **spritefx**：仅 explosion 实跑；其余 33 条未 build；本机依赖版本与 pyproject 锁定版本略有偏差（未建 venv）。
4. **beanfx**：0 个可运行样例；所有条目只有 prompt/远程 GIF；cargo 缺失；README 3 个演示 GIF 未下载。
5. **pixelbolt**：仅 fireball 实跑；其余 64 条未 compile；showcase 8 条为场景 recipe，非预设。
6. **sprite-glow**：无 Unity 运行；UIExample/TilemapExample 用法未逐行核对；Bloom 依赖无法离线验证。
7. **pixelforge-ai**：244 条未建资产、未逐条 diff 源码（只核对 id 集与 catalog）；AGPL 不拷代码。
8. **pixel-water-demo**：无 Godot 运行；158 参数未逐项验证；无本会话截图。
9. **catalog 对齐**：catalog 3bdc81c 之后还会更新；本数据中 codex/pixelforge 的 commit 与 catalog 检查点一致，六个 blocked 项目为独立核查结果（checkout 完整 SHA 见 §1）。pixel-composer 的 `.pxcc` 与 pixelbolt 的 `fx.json` 均为单行/多行 JSON 数据，证据行号只能定位到文件/键所在行，不能像 JS 源码那样给到语句级行号。