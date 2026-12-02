# Jeff-FX-forge 31 项像素特效构成调查记录

任务：`work/composition/schema/CONTRACT.md` §3/§4 的 `jeff-fx-forge` 项目（task-2）。
调查方式：静态源码 + Node 端零浏览器出帧（无 DOM、无舞台），未修改/提交任何上游文件。

## 0. 结论摘要

- **取源**：`jeffstudio-dev/Jeff-FX-forge`，固定 commit **`692db658bed853ffb4258f47852253ffcd51c8a9`**（浅克隆 detached HEAD，工作区干净）。复用主工作区共享只读检出 `G:\personal ai project\code-fx\work\reference\jeff-fx-forge`；本工作树未重复克隆。
- **枚举**：`list()` 实际 **31** 项 = 武侠与忍术 **11** + 重火力 **4** + 烟花 **16**，与 `docs/07-vfx-reference-projects.md:14`、`README.md:87/115-117`、`CHANGELOG.md:19-20`、`prompts/03-reference-intake.md:16` 的基线完全一致，**无数量差异**；`src/presets/` 只有 `wuxia.js`/`heavy.js`/`fireworks.js` 三个 preset 文件，无额外/遗漏 preset。
- **构成分类**（CONTRACT §1）：`layered` **27**、`overall` **4**（仅 4 个重火力单层 preset）、`choreographed` **0**、`unverified` **0**；证据深度全部 `source`（逐条含真实文件+行号）。
- **可独立播放**：**31/31 全部可独立播放**。`makeJob(id)` 在 Node 零浏览器出帧成功，全部 31 项至少一帧 `opaque > 0`，`job.frame(f).pixels` 长度 = `w×h×4`（RGBA8888）。
- **舞台依赖**：`src/index.js:13` 静态 `import "./stage/demo.js"`，会连带打进演示人物 `hero_atlas.js`（47KB）、稻草人；但舞台只服务 `renderDemo()` 的 6 个特效，特效本体不依赖舞台。**最小入口** = `src/core/renderer.js` 的 `makeJob(preset, MODULES)` + `src/modules/*.js` + `src/presets/*.js`，实测与 `src/index.js` 路径逐帧 SHA-256 完全一致。
- **素材/许可**：代码/预设/文档 MIT；龙爪像素图 MIT；演示人物 CC0 1.0；稻草人 MIT；技法参考 pixelfx / Sprite Fusion（MIT，未复制文件）。详见 §6。
- **上游自检**：在固定 commit 上运行 `node tools/check.mjs`，31 特效 + 6 舞台演示全部 `ok`（与 `tools/golden.json` 逐帧基准一致）。

## 1. 环境与取源

```text
checkout : G:\personal ai project\code-fx\work\reference\jeff-fx-forge（主工作区共享目录，只读使用）
remote   : https://github.com/jeffstudio-dev/Jeff-FX-forge.git
HEAD     : 692db658bed853ffb4258f47852253ffcd51c8a9（shallow, detached）
version  : package.json name=jeff-fx version=2.1.0, MIT
Node     : v25.8.1（脚本兼容 Node >= 18）
```

共享目录已由另一会话按固定 SHA 拉取，本次不再重复 clone；若目录缺失，用
`git init` + `git fetch --depth 1 origin 692db658...` + `git checkout FETCH_HEAD` 可重现（`scan-jeff.mjs` 的报错信息里也给出该命令）。
`scan-jeff.mjs` 会自动按顺序探测：`--repo` 参数 → `JEFF_FX_REPO` 环境变量 → `<WT>/work/reference/jeff-fx-forge` → 主工作区 `<shared>/code-fx/work/reference/jeff-fx-forge`。

## 2. 入口 / 依赖 / 去舞台化入口

### 2.1 入口与 RGBA 输出（零浏览器）

| 内容 | 证据 |
|---|---|
| 公开 API：`list()/get()/makeJob()/renderAll()/renderDemo()/normalized()/withOverrides()`，`EFFECTS = [...wuxia, ...heavy, ...fireworks]` | `src/index.js:45-101` |
| `makeJob(effect, overrides, opts)` → `makeJobFromPreset(preset, MODULES)` | `src/index.js:75-78` |
| `Job.frame(f)` → `{pixels: Uint8ClampedArray, opaque, edge, bbox}`，RGBA8888，`job.w × job.h` | `src/core/renderer.js:55-83`、`src/core/post.js:409-431` |
| 时间口径：一次性特效每帧取中点 `(f+0.5)/frameCount`；循环取 `f/frameCount`；`job.totalSeconds()` 按 durations（含 hold_frame 停顿倍率） | `src/core/renderer.js:57-65`、`49-53` |
| preset 结构 = 纯数据 `{id, globals, layers:[{module, name, params, t_start/t_end/offset…}]}`，`makeJob` 时 `prepare` 随机表/像素图、逐帧 `module.render` | `src/core/renderer.js:3-4、32-47、105-128` |
| 无第三方依赖、零 DOM；`package.json:6 type=module`、`README.md:152-162` | `package.json:6-8`、`README.md:150-162` |

### 2.2 舞台（stage）依赖

- `src/index.js:13`：`import { composeDemo, hasDemo, SHOWS } from "./stage/demo.js";` —— **只要 import `src/index.js`，就会静态拖入整个演示舞台**。
- `src/stage/demo.js:13-15`：再 import `./image.js`、`./straw_target.js`、`./hero_atlas.js`（47KB 角色图集数据）。舞台仅 `renderDemo()` 使用，仿照 pixelfx 的 act 做法做人物关键帧/命中编排。
- 舞台只覆盖 **6** 个特效：`SHOWS`（`src/stage/demo.js:58-65`）=
  `lightning_lunge`(59)、`wind_blade_orb`(60)、`shuriken`(61)、`shuriken_lightning`(62)、`feibiao`(63)、`feibiao_volley`(64)。
- 实测：`hasDemo()` 返回恰好这 6 项；`renderDemo("flying_dragon")` 抛 `No demo staging for: flying_dragon`；`renderDemo("lightning_lunge")` 在 Node 下可用（97 帧，零浏览器）。
- 全仓只有 `src/index.js:13` 一处 import `stage/`；`src/core|modules|presets|schema` 均不依赖舞台。

### 2.3 最小入口（去舞台，给画廊/打包用）

```js
// 不 import src/index.js、不触碰 src/stage：
import { makeJob } from "<repo>/src/core/renderer.js";
// MODULES 由 src/modules/*.js 直接构造（同名 13 个模块，或从 modules 目录自举），
// preset 从 src/presets/{wuxia,heavy,fireworks}.js 读取
const job = makeJob(preset, MODULES);
const frame = job.frame(0); // frame.pixels: Uint8ClampedArray RGBA
```

实测（`scan-jeff.mjs --render`）：对 4 个样本，`core/renderer.js` 最小入口与 `src/index.js` 入口的全部帧 SHA-256 **逐帧一致**（`flying_dragon 2841c2c83bde9f8f`、`taiji_formation 864c0ab73e30382f`、`grenade_frost 320c20e745c48ba0`、`firework_willow daaa08f8122a0fa1`，两路相同）。因此画廊接入 31 项不需要舞台素材。
官方导出路径也已验证：`node tools/render.mjs --list` 输出 31 项与 `list()` 一致；`node tools/render.mjs flying_dragon --seed 3 --out …` 导出精灵表 `2592×2240` PNG + Aseprite JSON（72 帧、fps 30、pivot 144/166.04）。

## 3. 枚举与基线核对

| 来源 | 数字 |
|---|---|
| `list()`（`src/index.js:49`，本次实际执行） | 31 = wuxia 11 / heavy 4 / fireworks 16 |
| `src/index.js:39-43` 分类表 | wuxia 武侠与忍术 / heavy 重火力 / fireworks 烟花 |
| `docs/07-vfx-reference-projects.md:14` | 「武侠风 31 个纯 JS 像素战斗特效」 |
| `README.md:87`、`README.md:115-117` | 31 effects；11/4/16 明细表 |
| `CHANGELOG.md:19-20` | 31 effects: Wuxia & Ninja (11), Heavy Firepower (4), Fireworks (16) |
| `prompts/03-reference-intake.md:16` | 预期武侠与忍术 11、重火力 4、烟花 16 |
| `src/presets/` 目录 | 仅 `wuxia.js`(1281 行)/`heavy.js`(130 行)/`fireworks.js`(2947 行) 三个文件，无额外 preset 文件 |
| `node tools/render.mjs --list` | 31 行，与 `list()` 一一对应 |

**差异：无**。固定 commit 下实际枚举数、分类数与基线完全一致。

## 4. 构成分类（CONTRACT §1）

判定口径：

- **layered（内部拆层）27 项**：preset 显式声明多个 layer（2–16 层），每层是独立 module 实例（各自 `prepare` 随机表/state、`t_start/t_end`、`offset`、`palette_slot`），`Job.frame` 对每层新建 Buffer 调 `module.render` 再 Post 合成（`src/core/renderer.js:71-78、105-128`；层设置见 `LAYER_DEFS src/core/globals.js:59-70`）。层可用时间/位置单独调度，但**没有独立特效入口/独立模块文件可单独实例化成特效**，故为 layered，不臆造子件。
- **overall（整体）4 项 = 4 个重火力**：`gatling_storm`、`grenade_blaze`、`grenade_frost`、`grenade_thunder` 的 preset **只声明 1 个 layer**（`src/presets/heavy.js:29-35、60-66、91-97、122-128`），且模块头明确写 *"Single layer that draws the whole move"*（`src/modules/gatling.js:1`、`src/modules/grenade.js:1`）；模块在单个 `render()` 内按时间硬编码阶段（gatling `262-268` 依次 smoke/gun/shells/fire；grenade `84-89` 切 grenade()/blast()，冰爆 `blastIce:378-445`、雷爆 `blastLight:450-540`），爆炸内的「叠加发光层/普通层」只是同一 Buffer 的加色写入（`src/modules/grenade.js:137-140`、`src/core/buffer.js:1-6`），**没有任何可独立调度的 layer、发射器或子件边界** → overall。
  - 口径说明：若报告采用「模块内部阶段也算层」的更宽口径，这 4 项可改判 layered；本记录按 preset 实际 layer 边界判 overall，证据行号已全部给出（各条 `notes` 也注明）。
- **choreographed 0 项**：preset 文件是纯数据数组、**不 import 任何其它 preset/特效**（`src/presets/*.js` 无 import 语句）；13 个 `src/modules/*.js` 是绘图/发射器基础模块（schema 有 `id/name` 但无独立 canvas/时间/meta 入口，不能单独播放成特效），按 CONTRACT 属基础能力，不当作子件。因此不存在「独立子件编排」，也**不臆造子件**。
- **unverified 0 项**：31 项均有源码行号证据 + 运行出帧证据。

### 4.1 31 项清单

| preset id | 名称 | 尺寸 | 帧@fps = 时长 | seed | 主色板 | layer 数 | 分类 |
|---|---|---|---|---|---|---|---|
| flying_dragon | 飞龙在天 | 288×280 | 72f@30 = 2.467s | 1 | holy(内置) | 12 | layered |
| double_dragon | 双龙取水 | 288×280 | 72f@30 = 2.467s | 1 | holy(内置) | 16 | layered |
| dragon_claw | 龙爪手 | 264×152 | 42f@30 = 1.5s | 1 | inline list(11) | 8 | layered |
| kunai | 苦无 | 300×80 | 30f@30 = 1.067s | 1 | inline list(10) | 2 | layered |
| shuriken | 手里剑·三连掷 | 300×80 | 37f@30 = 1.3s | 1 | inline list(10) | 2 | layered |
| shuriken_lightning | 雷光手里剑 | 300×80 | 34f@30 = 1.2s | 1 | inline list(10) | 2 | layered |
| feibiao | 飞镖 | 300×80 | 30f@30 = 1.067s | 1 | inline list(10) | 2 | layered |
| feibiao_volley | 飞镖·三连发 | 300×80 | 35f@30 = 1.233s | 1 | inline list(10) | 2 | layered |
| lightning_lunge | 雷光突刺 | 300×112 | 73f@30 = 2.533s | 1 | inline list(8) | 2 | layered |
| wind_blade_orb | 风刃旋丸 | 232×120 | 92f@30 = 3.133s | 1 | inline list(8) | 7 | layered |
| taiji_formation | 太极阵法 | 384×224 | 60f@30 = 2s | 1 | energy(内置) | 7 | layered |
| gatling_storm | 弹雨加特林 | 420×240 | 96f@30 = 3.2s | 137 | inline list(39) | 1 | overall |
| grenade_blaze | 烈焰手雷 | 512×240 | 47f@30 = 1.567s | 14 | inline list(27) | 1 | overall |
| grenade_frost | 霜冻手雷 | 512×240 | 53f@30 = 1.767s | 18 | inline list(27) | 1 | overall |
| grenade_thunder | 雷暴手雷 | 512×240 | 47f@30 = 1.567s | 35 | inline list(27) | 1 | overall |
| firework_sphere | 烟花·球形绽放 | 176×240 | 66f@20 = 3.3s | 1 | inline list(8) | 8 | layered |
| firework_willow | 烟花·垂柳绽放 | 176×240 | 88f@20 = 4.4s | 1 | inline list(8) | 7 | layered |
| firework_palm | 烟花·棕榈绽放 | 176×240 | 68f@20 = 3.4s | 1 | inline list(8) | 7 | layered |
| firework_ring | 烟花·圆环绽放 | 176×240 | 64f@20 = 3.2s | 1 | inline list(8) | 7 | layered |
| firework_saturn | 烟花·土星绽放 | 176×240 | 68f@20 = 3.4s | 1 | inline list(8) | 7 | layered |
| firework_crossette | 烟花·十字分裂绽放 | 176×240 | 68f@20 = 3.4s | 1 | inline list(8) | 6 | layered |
| firework_multibreak | 烟花·千轮绽放 | 176×240 | 72f@20 = 3.6s | 1 | inline list(8) | 6 | layered |
| firework_crackle | 烟花·碎裂绽放 | 176×240 | 64f@20 = 3.2s | 1 | inline list(6) | 7 | layered |
| firework_strobe | 烟花·频闪绽放 | 176×240 | 76f@20 = 3.8s | 1 | inline list(6) | 6 | layered |
| firework_heart | 烟花·心形绽放 | 176×240 | 64f@20 = 3.2s | 1 | inline list(8) | 7 | layered |
| firework_star | 烟花·星形绽放 | 176×240 | 64f@20 = 3.2s | 1 | inline list(8) | 7 | layered |
| firework_smile | 烟花·笑脸绽放 | 176×240 | 64f@20 = 3.2s | 1 | inline list(8) | 6 | layered |
| firework_text | 烟花·文字绽放 | 352×240 | 128f@12 = 10.667s | 1 | inline list(8) | 8 | layered |
| firework_fountain | 烟花·地面喷泉 | 96×128 | 24f@20 = 1.2s | 1 | inline list(8) | 3 | layered |
| firework_fan | 烟花·扇形齐射 | 208×200 | 52f@20 = 2.6s | 1 | inline list(8) | 7 | layered |
| firework_waterfall | 烟花·瀑布垂落 | 224×160 | 30f@20 = 1.5s | 1 | inline list(8) | 3 | layered |

补充：`loop=true` 仅 `firework_fountain`（`fireworks.js:2571`）与 `firework_waterfall`（`fireworks.js:2873`）；`below_actors=true` 仅 `taiji_formation`（`wuxia.js:1164`，游戏内画在角色下层），且 `size_scale=2`（`wuxia.js:1160`，画布 192×112×2）。逐项层清单、globals 行号、证据行号见 `data/jeff-assets.json` 各条 `notes/evidence`。

## 5. 运行时验证（Node，零浏览器）

无需 DOM/舞台 stub：仓库入口 `src/index.js` 的 `makeJob`/`renderAll` 与 `src/core/*` 渲染器在 Node 原生可用（无浏览器 API、无第三方依赖），因此直接用真实入口出帧，未使用任何模拟/stub。

### 5.1 全部 31 项

`node work/composition/scan/scan-jeff.mjs --render`：31/31 项 `makeJob` 全部帧渲染成功（31 项合计 **1880 帧**，动画总时长 85.34s），`opaque>0` 的帧数在 **24–123** 之间（每项均 > 0），RGBA 长度全部 = `w×h×4`。逐项 `nonEmpty/maxOpaque` 输出见运行日志与 `work/tmp/jeff-scan/scan-render/runtime-summary.json`。

说明：一次性特效首/末帧接近空或为空是设计使然——`Job.frame` 对一次性动画取每帧中点采样（`renderer.js:57-59`），起笔前/收尾后帧本来为空；下表同时给出「首/末非空帧」定位真实内容范围。

### 5.2 4 个指定样本早/中/晚帧

| preset | 尺寸 | 帧@fps = 时长 | origin(px) | 早 (f0) | 中 (f=⌊(n-1)/2⌋) | 晚 (f=n-1) | 首/末非空帧 | 非空帧数 |
|---|---|---|---|---|---|---|---|---|
| flying_dragon | 288×280 | 72f@30 = 2.467s | [144, 166.04] | f0 opaque=15,nz=414 | f35 opaque=3164,nz=3210 | f71 opaque=0,nz=15 | f0 / f70 | 71/72 |
| taiji_formation | 384×224 | 60f@30 = 2s | [192, 114.24] | f0 opaque=0,nz=0 | f29 opaque=8223,nz=15307 | f59 opaque=0,nz=270 | f1 / f57 | 57/60 |
| grenade_frost | 512×240 | 53f@30 = 1.767s | [64, 220] | f0 opaque=7,nz=32 | f26 opaque=103,nz=113 | f52 opaque=0,nz=59 | f0 / f50 | 51/53 |
| firework_willow | 176×240 | 88f@20 = 4.4s | [88, 228] | f0 opaque=13,nz=91 | f43 opaque=1549,nz=3924 | f87 opaque=0,nz=0 | f0 / f71 | 72/88 |

`nz` = alpha 非零像素数（含半透明）。PNG 产物在 `work/tmp/jeff-scan/scan-render/`：
`<id>_{early,mid,late}_f*.png` + `<id>_{first,last}-nonempty_f*.png`（如 `grenade_frost_last-nonempty_f050_512x240.png` = 冰爆最大帧，目视确认是霜冻冰雾扩散）。

### 5.3 seed 与主色板覆写（4 样本）

| preset | 默认 seed | seed+7 改变帧数 | palette_main 覆写（同长度红色渐变） |
|---|---|---|---|
| flying_dragon | 1 | 72/72 | 71/72 帧变化；红主导像素 0 → 366,903 |
| taiji_formation | 1 | 57/60 | 58/60 帧变化；红主导像素 0 → 448,617 |
| grenade_frost | 18（预设显式） | 34/53 | 53/53 帧变化；红主导像素 0 → 281,245 |
| firework_willow | 1 | 73/88 | 61/88 帧变化；红主导像素 5 → 58,971 |

- seed 通过 `makeJob(id, {globals:{seed}})` 覆写（`GLOBAL_DEFS seed` `src/core/globals.js:33`；`makeJob` 内 `mixSeed` `renderer.js:101-120`）。
- 主色板通过 `{globals:{palette_main:[...]}}` 覆写（palette 参数 `src/core/params.js:59-63`、`palette.js:79-83`；默认色板/主题见 `palette.js:7-48`）。同 seed 重复渲染结果完全一致（4 样本 determinism 校验通过）。
- 重火力预设显式 seed：`gatling_storm` 137（`heavy.js:23`）、`grenade_blaze` 14（`heavy.js:54`）、`grenade_frost` 18（`heavy.js:85`）、`grenade_thunder` 35（`heavy.js:116`）；其余预设未显式设置 seed，取 `GLOBAL_DEFS` 默认 1。

### 5.4 上游基准自检

```text
$ node tools/check.mjs        # 在固定 commit 的 checkout 内
ok   flying_dragon ... ok firework_waterfall（31 项全部 ok，逐帧 SHA-256 与 tools/golden.json 一致）
ok   demo:lightning_lunge / demo:wind_blade_orb / demo:shuriken / demo:shuriken_lightning / demo:feibiao / demo:feibiao_volley
all 31 effects ok
```

说明本机渲染与上游 CI 基准逐字节一致，也佐证 checkout 未被改动。

## 6. 素材 / 许可（NOTICE.md 摘要，不复制素材）

| 范围 | 许可/署名 | 证据 |
|---|---|---|
| 代码、特效预设、文档 | MIT，Copyright (c) 2026 Jeff Studio | `NOTICE.md:5`、`LICENSE:1-21`、`README.md:232` |
| `src/data/dragon_claw_map.js` 龙爪像素图（维护者原画描出） | 同 MIT | `NOTICE.md:7-9`、`src/data/dragon_claw_map.js:1-2` |
| 演示人物 `src/stage/hero_atlas.js`（原创角色，代码绘制） | **CC0 1.0**，可自由使用无需署名 | `NOTICE.md:13` |
| 稻草人 `src/stage/straw_target.js`（代码绘制；受击参考 pixelfx `act.js` 与 Hollow Crown，均 MIT） | MIT | `NOTICE.md:14` |
| 技法参考：pixelfx（MIT, Patch/Hugo Duprez）、Sprite Fusion pixel-art VFX（MIT, Hugo Duprez）；未复制文件、独立编写 | MIT | `NOTICE.md:18-25` |
| Godot 1.x 分支的第三方演示素材 | 不属于本 JS 库 | `NOTICE.md:29` |

补充结论：
- effect 本体不含任何图片/音频素材；31 个 preset 是纯数据 + JS 代码，独立播放不需要舞台/角色/外部字体。
- 文字烟花（`firework_text`）用 `src/core/pixel_font.js` 的代码内 5×7 像素字形（仓库 MIT 代码，无外部字体文件）。
- 展示页 `site/` 只用系统字体（`site/style.css:10`），不依赖 webfont；`docs/` 下的 webp/png 只是 README 预览与社区二维码，不影响独立特效播放。
- 若画廊展示角色/场景，需按 `NOTICE.md:13-14` 的范围（人物 CC0、稻草人 MIT）另行署名/引用；仅接 31 个特效时只需保留 MIT 版权声明与 `NOTICE.md` 的技法署名（`NOTICE.md:18-25`）。

## 7. 复跑命令

```bash
# 1) 枚举 + 校验交付 JSON（数据/行号/字段/commit/枚举一一对应）
node work/composition/scan/scan-jeff.mjs
node work/composition/scan/scan-jeff.mjs --repo "<checkout 路径>"

# 2) 运行时验证：31 项全帧出帧 + 4 样本早/中/晚帧 PNG + seed/主色板覆写 + 零舞台入口对比 + 舞台依赖行为
node work/composition/scan/scan-jeff.mjs --render --out work/tmp/jeff-scan/scan-render

# 3) 上游自检 / 导出（在固定 commit checkout 内）
node tools/check.mjs
node tools/render.mjs --list
node tools/render.mjs flying_dragon --seed 3 --out <out dir>
```

`scan-jeff.mjs` 找不到 checkout 时会打印具体路径与浅克隆命令并以退出码 2 结束。

## 8. 限制与未核实项

1. **重火力 4 项 overall/layered 口径**：preset 仅 1 层，但模块内部有可辨识阶段与「加色光层/普通层」注释；本记录按 preset 层边界判 overall，若采用模块内部阶段口径可改判 layered，行号证据已列，两种口径都可在原数据复核。
2. 未做逐像素美术质量/可用性评估（超出构成调查范围）。
3. 未在浏览器运行 `site/` 展示页与浏览器调参（本次零浏览器）；`renderDemo` 6/6 已在 Node 验证。
4. 未覆盖 `godot` 分支 1.x 的 129 个 Godot 特效（`NOTICE.md:29` 明确其第三方演示素材不属于本 JS 库，且不在 2.0 枚举内）。
5. `firework_text` 只用默认文字验证出帧，未穷举自定义 `text` 字符串/字形集。
6. 未逐项对比 `docs/readme/*.webp` 预览动画与本机出帧的像素一致性（webp 为上游构建产物，仅作预览链接引用）。

## 9. 交付文件

- `work/composition/data/jeff-assets.json`（31 条资产）
- `work/composition/data/jeff-project.json`（项目记录）
- `work/composition/scan/scan-jeff.mjs`（枚举/校验/可选运行时验证）
- `work/composition/scan/notes-jeff-scan.md`（本文件）
- 临时产物（不入库）：`work/tmp/jeff-scan/`（PNG、runtime.json、check.log、render-cli 精灵表等）