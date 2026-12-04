# 斜俯视首批（batch-1）21 个代表案例验收表（返修收口版）

> 分支：`codex/fx-oblique-first-batch` ｜ 历史交付：`d93b03a`（首轮）→ `2c3eaa8`（返修一轮）
> 本轮（返修二轮）：从 `9786048` 继续，修复角色绘制/挂点位置来源统一、真实扩容、独立对照页火球原版尾部、
> rain-mist 周期跳变；提交 SHA 见远端分支 HEAD（本文件所在返修提交）。
> 基线：`origin/main @ 4bb2ab7ad8ab3af6391e8f449957a1c2cb0c3ed5`（main 由 Codex 验收会话统一集成，本分支未改 main）
> 上游：`patch-gg/pixelfx @ 5294518ce7c72e48b6100a744596e0acf57f2826`（244 条，MIT）
> 交付：20 个新画廊实时条目 `code-fx:oblique/<sampleId>`（`style:"pixel"`、`perspective:"oblique"`）
> + `transitions/iris` 屏幕兼容项（保留原 UID）。斜俯视卡片 3 → 23；全库 1,754 → **1,774**
> （1,751 基线 + 23 additions）。修订后的 244 条适配清单见 [BATCH1-ADAPTATION-MATRIX.md](BATCH1-ADAPTATION-MATRIX.md)
> （244 = 2 此前已交付 + 20 本批空间改编 + 1 虹膜兼容 + 221 待处理），开发契约见 [BATCH1-CONTRACT.md](BATCH1-CONTRACT.md)。

## 0. 结果摘要

| 项 | 结果 |
|---|---|
| 21 个代表案例 | 20 条空间改编 + 1 条屏幕兼容，全部有可复验证据 |
| 返修一轮复核反例 | 7 类全部修复并有修复前后实测证据（§3.4）：方向/遮挡 3、雨/瀑布 2、画面 2、真实对照 1、浏览器断言 3、分发表 1 |
| 返修二轮复核项 | 4 项全部修复并复验（§3.5）：角色绘制/挂点同帧位置、真实扩容、火球原版尾部、rain-mist 周期跳变 |
| 新增画廊条目 | 20（UID/原版关联/loop 标记/实时播放器不变） |
| 斜俯视卡 | 3 → 23；`manifest.counts.perspectives.oblique = 23` |
| 全库 | 1,774 条 = 1,751 锁定基线 + 23 additions；`audit-coverage --check` PASS |
| 共用能力 | 多目标锚点、面向感知角色位移/击退（`moveAt(t,{facing})`）、道具 base/top、screen 层、`replaceActor` + `characterPixels`、循环连续驱动/接缝；均在 `work/oblique/scene` 落地并有测试 |
| 样板门禁 | `node work/oblique/samples/test.mjs` → 8 个既有/通用套件 + 8/8 分组套件，**1,251 in-process checks，0 failures** |
| 场景门禁 | `node work/oblique/scene/test.mjs` → **41 checks**（32 既有 + 9 新增能力） |
| 虹膜兼容 | `node work/oblique/scene/test/iris-compat.test.mjs` → **57 checks** |
| 预览页 | 23 条样板全部改由官方场景宿主渲染；`verify-batch1-preview.mjs` **23/23**、`verify-batch1-anchors.mjs` **12/12** |
| 交付门禁 | `gallery/build.mjs` exit 0；`effect-coverage.test.mjs` **10/10**；`audit-coverage --check` **PASS**；`offline-media.test.mjs` **5 checks** |
| 画廊浏览器总测 | `node work/gallery-test.mjs` → **50 checks PASS**（19 Node + 31 browser，含本轮新增） |
| 循环扩展性 | 循环用例由 `sample.loop`/manifest 数据驱动；首批 10 名单列回归；额外夹具 `loop-fixture` 自动纳入并通过连续驱动/接缝校验 |

### 0.1 共用能力 ↔ 驱动案例（均由真实案例驱动）

| 能力 | 落点 | 驱动案例（上游 UID） |
|---|---|---|
| 多目标注册/有序命中/任意时刻挂点 | `layout.mjs` `createActorRegistry` | `pixelfx:lightning/chain-lightning` |
| 面向感知位移/击退（`moveAt(t,{facing})`，z 离地） | `layout.mjs` + `scene.mjs` + `art.mjs` | `pixelfx:moves/sword-combo`、`pixelfx:impacts/heavy-landing`、`pixelfx:holy/divine-shield` |
| 场景道具锚点（`props`，`resolveAnchor(id,"base"/"top")`） | `layout.mjs` + `scene.mjs` + `art.mjs` | `pixelfx:scifi/laser-grid`、`pixelfx:water/waterfall` |
| screen 屏幕层 | `scene.mjs`（world 之后按数组顺序） | `pixelfx:ui/damage-number`、`pixelfx:weather/rain`、`pixelfx:transitions/iris` |
| 角色可见像素 + 角色顶替 | `art.mjs` `recordCharacterPixels` + `scene.mjs` `replaceActor` | `pixelfx:spawn/disintegrate` |
| 循环语义贯通 + 连续驱动 | 样板 `loop` + `gallery/build.mjs` + 画廊播放器周期回绕 | 10 条循环样板（campfire/arcane-beam/divine-shield/loot-beam/laser-grid/black-hole/stunned/waterfall/rain/bat） |
| 正立像素字 | `lib/pixel.mjs` `pixelText` | `pixelfx:ui/damage-number` |
| 路径深度分段（柱前/柱后） | `lib/pixel.mjs` 深浅绘制 + world 排序 | `pixelfx:lightning/chain-lightning` |

## 1. 验证环境与命令（可复现）

### 1.1 环境

Windows / Node v25.8.1 / Chrome 160 headless（`--headless=new --no-sandbox --disable-gpu`）；
构建参考检出：Jeff FX `692db658…`、Pixel VFX Codex `7636ee64…`、上游 pixelfx `5294518c…`（`gallery/build.mjs` 构建期核对）。
工作树：`G:\personal ai project\code-fx-worktrees\fx-oblique-first-batch`。

### 1.2 命令与实测结果

| 命令 | 结果 |
|---|---|
| `node tools/setup.mjs` / `node tools/apply-patches.mjs --check` | setup ok；补丁 verified（2 在位） |
| `node work/oblique/samples/test.mjs` | **ok 8 in-process suites + 8/8 batch-1 group suites, 1,272 in-process checks, 0 failures** |
| ├ `batch1-generic`（数据驱动全量 + 循环连续驱动 + 夹具扩容） | 675 checks |
| ├ `batch1-loop`（campfire/waterfall/loot-beam + 接缝/纹理连续） | 142 checks |
| ├ `batch1-chain`（chain-lightning/arcane-beam，方向/遮挡 + 真实目标像素对齐） | 134 checks |
| ├ `batch1-melee`（sword-combo/uppercut，八方向位移/挂点 + 真实目标像素对齐） | 113 checks |
| ├ `batch1-ui`（disintegrate/damage-number，逐核心样式） | 141 checks |
| ├ `batch1-rain`（rain 2-D 落点 + 溅射一致性 + rain-mist 边界连续性） | 62 checks |
| ├ `batch1-impact`（big-explosion/ice-spikes/heavy-landing，构图） | 152 checks |
| ├ `batch1-space`（homing-missile/laser-grid/black-hole） | 144 checks |
| └ `batch1-attach`（divine-shield/root-snare/stunned/bat） | 173 checks |
| `node work/oblique/scene/test.mjs` | **ok 42 checks, 0 failures**（含 facing-relative `moveAt` 与场景/精灵朝向分离的八方向像素-挂点断言） |
| `node work/oblique/scene/test/iris-compat.test.mjs` | **57 checks, 0 failures** |
| `node work/oblique/samples/tools/verify-batch1-preview.mjs` | **29/29 checks**（预览页官方场景宿主 + 4 个代表案例 + 全量注册样板可渲染 + 火球原版尾部三条路径 + 0 JS 错误） |
| `node work/oblique/scene/verify-batch1-anchors.mjs` | **12/12 checks**（当帧 plan.anchors：重落腾空 z=46 / 链电三目标） |
| `node work/oblique/scene/verify-preview.mjs` | 77 checks（场景预览历史回归） |
| `node gallery/build.mjs --reference-dir <shared refs>` | exit 0；`1,774 effects · 309 live · perspectives: oblique 23 · coverage 1,751+23=1,774` |
| `node gallery/test/effect-coverage.test.mjs` | **10/10 checks** |
| `node gallery/tools/audit-coverage.mjs --check` | **CHECK PASS** |
| `node gallery/test/offline-media.test.mjs` | **5 checks**（真实两帧图集构建 + Chrome 换帧 + 坏图集拦截） |
| `node work/gallery-test.mjs` | **PASS 50/50**（19 Node + 31 browser；含 replay 拆分、effect/actor 分层取证、数据驱动全量集合 + 首批固定回归子集） |
| 隔离工作树扩容验证（返修二轮） | 额外注册 1 循环 + 1 一次性夹具：正式构建 **1,776 effects / 311 live / oblique 25 / additions 25**、`effect-coverage` **10/10**、`gallery-test --node-only` **19/19**、`samples/test.mjs` **1,374 in-process checks 全绿** |

### 1.3 构建 SHAs

| 项 | SHA |
|---|---|
| code-fx 任务分支首轮交付 | `d93b03a100299b494cbed2be2af5d51f897130be` |
| 返修一轮（构建与验收运行代码状态） | `2c3eaa826627d6105f26c8290e8c7238647d06c0` |
| 返修二轮（本文件所在提交） | `3de6a50fb01ef8d74624084d927610ec3c1a29c7` |
| 上游 pixelfx（vendor / 原版对照） | `5294518ce7c72e48b6100a744596e0acf57f2826` |

远端：`origin/codex/fx-oblique-first-batch`；推送后核对 `git rev-parse origin/codex/fx-oblique-first-batch` 与本地 HEAD 一致。
返修二轮：代码/构建/全部验收基于 `3de6a50`（本表 SHA 记录修订提交紧随其后，仅改文档）。

## 2. 21 行验收表（返修后）

> 每条断言均可复跑：分组套件命令见 §1.2；断言对应 `batch1-*.test.mjs` 中的 check 名。
> 「关键时点」与样板 `keyframes` 导出逐条一致（`node work/tmp/extract-batch1-meta.mjs` 可导出复核）。

| # | 原版 UID | 新 UID / 兼容入口 | 关键时点（s，可复现） | 专项断言（能检出该案例特有错误） | 浏览器证据 |
|---:|---|---|---|---|---|
| 1 | `pixelfx:arcane/arcane-beam` | `code-fx:oblique/arcane-beam` | 0.05 起手 / 0.2 脉冲1 / 0.4 脉冲2 / 0.62 末端火花 / 0.84 脉冲3 / 1.05 冲击环 / 1.16 接缝 | **返修二轮**：假想目标沿 facing 摆在 64 世界单位处；hand→end 地面方向余弦 8 方向 ≥0.9991（west@0.45s 由 -0.932→+0.9991）；**真实目标胸口像素与 `resolveAnchor(target,hit,0.45s)` 8 方向最差 0.46px（修复前朝东 125.80px）**、characterPixels 快照同帧对齐；跨 2 周期接缝一致 | card+detail；预览页 0.45s 截图 |
| 2 | `pixelfx:critters/bat` | `.../bat` | 0.1/0.6/1.2/1.8/2.3 | 4 振翅态相邻帧不同；高度 z 26.92↔39.58；影子 groundPoint 每帧=当前 x/y；跨 2 周期接缝一致 | card+detail |
| 3 | `pixelfx:explosions/big-explosion` | `.../big-explosion` | 0.02/0.13/0.25/0.5/1.2/2.2/3.6/6.8 | **修正后**：三次主爆关键帧主爆/闪光像素全部在 [4,315]×[4,175]（3 帧 × 6 seeds × 8 方向）；t=0.25s seed1 最大 x 由 348（越界裁剪）降到 310；7.2s 长时序/碎石落地/余火不变 | card |
| 4 | `pixelfx:fire/campfire` | `.../campfire` | 0.32/0.78/1.24/1.86/2.42/2.94 | 固定地面点（火/烟/火星不越地面线）；火星/烟 z 单调上升；连续驱动跨 2 周期每帧非空且边界仍运动；同相位哈希一致 | card+detail |
| 5 | `pixelfx:holy/divine-shield` | `.../divine-shield` | 0.1/0.55/1.0/1.55/2.1 | 球心每帧跟随移动施法者（52 世界单位闭合 7e-15）；后缘遮挡 18px/前缘覆盖 47px；跨 2 周期接缝一致 | card |
| 6 | `pixelfx:ice/ice-spikes` | `.../ice-spikes` | 0.12/0.3/0.48/1.42/2.2 | 8 簇距离/出生时间严格递增；56 碎片落地 z=0 静止；duration 空 | card |
| 7 | `pixelfx:impacts/heavy-landing` | `.../heavy-landing` | 0.08/0.29/0.5/0.92/1.34 | 尘浪/冲击环起点=实际落脚点锚点（0.30px）；跳跃 z 0→46→0；场景预览状态 JSON 显示腾空帧 caster feet z=46 | card；`verify-batch1-anchors` 截图 |
| 8 | `pixelfx:lightning/chain-lightning` | `.../chain-lightning` | 0.12/0.19/0.30/0.41/0.78 | 按石柱地面深度拆前/后运行项：(171,87) 柱石色、前侧仍有 bolt 白；三目标命中顺序/1e-9 对齐不变；返修二轮另断言真实目标像素与挂点同帧对齐 | card；预览页 `*chain-lightning*` 截图 |
| 9 | `pixelfx:melee/uppercut` | `.../uppercut` | 0/0.076/0.2/0.56/0.3/0.72 | 弧起点屏幕 Y 远低于顶点（ΔY≈24px）；顶点=手部挂点 1e-9；hit-stop 冻结；顶点白闪 94px 后无残留 | card |
| 10 | `pixelfx:moves/sword-combo` | `.../sword-combo` | 0/0.06/0.56/0.66/1.04/1.375/2.6 | **返修二轮**：8 方向脚点世界位移 == facing×33、目标沿 facing 摆位/击退 26、命中拍=目标挂点（1e-9）、末段砸地 z=0；**真实目标胸口像素与命中挂点 8 方向最差 0.33px（修复前朝东 0.06s 为 33.68px）**、characterPixels 快照同帧对齐 | card+detail；预览页复跑朝东 0.06s |
| 11 | `pixelfx:nature/root-snare` | `.../root-snare` | 0.12/0.45/0.62/1.1/1.74/1.95 | 5 根起点=目标脚点地面 z=0（≤0.6）；同帧前后层 ±1 夹住目标；崩解后仅剩碎屑；duration 空 | card |
| 12 | `pixelfx:pickups/loot-beam` | `.../loot-beam` | 0.22/0.62/1.02/1.48/1.92/2.32 | 光柱所有高度投影 x 相同；地纹中心=固定掉落点；跨 2 周期一致 | card |
| 13 | `pixelfx:projectiles/homing-missile` | `.../homing-missile` | 0.18/0.42/0.85/1.12/1.32/1.45 | 8 方向爆心=受击挂点（≤1e-9）；阶段单调各一次；烟迹留在经过位置 | card |
| 14 | `pixelfx:scifi/laser-grid` | `.../laser-grid` | 0.22/0.75/1.5/2.25/2.92 | 双柱=真实道具锚点（相距 116）；光束端点=柱顶（≤1px）；扫地接触=火花出生点；跨 2 周期一致 | card+detail |
| 15 | `pixelfx:shadow/black-hole` | `.../black-hole` | 0.5/1.15/2.0/2.75/3.4 | 远半 sortY<目标<近半（真实前后遮挡）；碎屑半径严格收缩；跨 2 周期一致 | card |
| 16 | `pixelfx:spawn/disintegrate` | `.../disintegrate` | 0.44/0.7/1.1/1.7/2.4 | 原角色像素被单 `replaceActor` 接管（对照帧 171/146→0）；340 飞散像素全部对齐原像素；**每个核心显式设置自身颜色/alpha（修正前 276/340 继承上一笔状态；修正后 0/340，宿主帧 247/247）**；顶边只下移 | card+detail |
| 17 | `pixelfx:status/stunned` | `.../stunned` | 0.08/0.5/0.95/1.4 | 环绕锚点=头部挂点（0px）；每帧 ±1 层并存；跨 2 周期一致 | card |
| 18 | `pixelfx:ui/damage-number` | `.../damage-number` | 0.02/0.1/0.19/0.39/0.62/0.92 | screen 层正立字形（8 方向签名相同）；原点=受击点（0px）；duration 后 0；预览页 3 个 screen 项顺序命中<辉光<字形 | card+detail |
| 19 | `pixelfx:water/waterfall` | `.../waterfall` | 0.18/0.46/0.78/1.12/1.56/1.92 | **修正后**：水潭/泡沫/雾/溅射/落点全部由 `resolveAnchor("waterfall-cliff",...)` 派生（崖台 x 55→135 时全部 +80px，修正前水潭/泡沫/雾仅 +15.7/0/0）；1.999→2.001s 水幕纹理 Jaccard 71.0%→21.7%（普通相邻帧 20.5%）；内部 flow wrap 同理；同相位哈希一致 | card+detail |
| 20 | `pixelfx:weather/rain` | `.../rain` | 0.6/1.7/3.2/4.7/6.1/7.4 | **返修二轮**：落点 x/y 独立（\|corr\|≤0.044、3 seeds 三布局）、逐滴溅射锚定自身 2-D 落点；**rain-mist 漂移按 320 世界环绕宽度整周期对齐：8s/16s 边界 mist-only 像素距离 1.000→0.606（普通 4ms 中位 0.583，上限 0.72）**；同相位 (t,t+8,t+16) 逐位一致（8 seeds） | card+detail |
| 21 | `pixelfx:transitions/iris` | **兼容入口：保留 `pixelfx:transitions/iris`** | 0/0.62/0.99/1.2/1.75 | 真实斜俯视场景上全屏关闭/停留/重开：t0 场景可见 99.8%、t1.05 100% 不透明、t1.5 恢复 93.8%；vendor 字节一致；keep-UID | `iris-compat.html` 相位截图 |

## 3. 横向验收证据

### 3.1 八方向与方向语义

- 定向效果（arcane-beam、chain-lightning、uppercut、sword-combo、heavy-landing、ice-spikes、divine-shield、
  root-snare、stunned、homing-missile、damage-number）：分组套件在 8 个 `facing` 下断言挂点/命中点/弧线几何。
  本轮补强：sword-combo 8 方向世界位移=facing×33、目标沿 facing 摆位/击退、每拍命中=目标挂点（1e-9）；
  arcane-beam 8 方向 hand→end 方向余弦 ≥0.9991；chain-lightning 8 方向 × 3 命中 1e-9。
- 径向/环境/屏幕效果按各自语义：campfire/waterfall/loot-beam 固定世界点；rain 远/近分层与遮挡；damage-number
  屏幕层保持正立；iris 全屏屏幕特效；场景 `moveAt(t,{facing})` 已支持面向感知位移。
- 通用套装对全部 20 条做「八方向可渲染且非空」断言；方向敏感组另断言 8 帧哈希 ≥6 种不同。

### 3.2 遮挡（前/后/斜向证据）

| 案例 | 证据 |
|---|---|
| chain-lightning | 闪电按石柱地面深度拆前/后层：后层项全部先于 `pillar` 绘制、前层项全部在其后；repro 像素 (171,87) 为柱石色、前侧 (169,97) 为 bolt 白；三目标命中顺序保持 |
| divine-shield | 后半球 18px 被施法者精灵遮挡、前半球 47px 覆盖施法者；计划顺序 ±1 紧邻角色 |
| root-snare | 5 条根同时有前/后项（前 96 / 后 109 路径点），分别夹住目标精灵 |
| stunned | 5 个星鸟图标一个周期内都出现两种层；每帧 `-1`/`+1` 均存在 |
| black-hole | 远半 sortY < target sortY < 近半，绘制顺序 far→shadow→actor→near |
| rain | 远层穿过石柱时柱身为石头色；近层在 screen 层覆盖角色 |
| bat | 地面影子与本体分离（高度差 32.6px），本体始终在影子上方 |
| laser-grid | 双柱为真实场景道具，光束端点=柱顶锚点 |

### 3.3 生命周期

- **10 条循环**：全部断言生效轨迹跨 **2 个周期边界**（t、t+d、t+2d）哈希相同且任何时刻非空；
  本轮增加**连续驱动**（dt≈1/30 跨 2 个完整周期）：每帧非空、边界紧邻帧仍在运动、边界帧与回绕同相位邻居外观一致；
  画廊 loop 标记贯通，卡片/详情按周期回绕。数据驱动循环列表 + 额外夹具 `loop-fixture`（11 = 10 + 1）验证扩容。
- **10 条一次性**：`duration−ε` 仍有内容、`duration` 空数组、`+1.5s` 仍空；长尾（大爆炸 7.2s、瓦解 3.4s、
  导弹 3.8s、连击 2.975s 等）逐条断言。
- **顺播/拖轴/乱序跳帧一致**：通用套装正序/倒序/乱序逐帧哈希相同；多目标与角色位移另有「固定时刻捕获、
  后段变化不影响早段几何」断言。

### 3.4 本轮反例：修复前后证据

| 反例 | 修复前（实测） | 修复后（实测） | 断言/证据 |
|---|---|---|---|
| sword-combo 朝东/西/北位移均为 (33,0) | 8 方向 caster 脚点 Δ 全为 (33.000, 0.000)；target 固定 (-38,34)（西向在施法者背后） | e (33,0) / se (23.335,23.335) / s (0,33) / sw (-23.335,23.335) / w (-33,0) / nw (-23.335,-23.335) / n (0,-33) / ne (23.335,-23.335)；target 沿 facing 摆位 + 击退 26 | 8 方向位移/命中/落点误差 0；日志 `work/tmp/fx-melee-dir-repro-after.log` |
| arcane-beam 朝西手 x≈-76、末端 x≈81 | west@0.45s hand (-76.279,31.600,19.450) → end (80.894,-29.534,14.092)，方向余弦 -0.932 | 同一只手 → end (-132.800,34.000,14.092)，余弦 +0.9991；8 方向 ≥0.9991（整循环最差 0.999093）；末端/前光斑均在画幅内 | `batch1-chain.test.mjs`；日志 `work/tmp` 下 chain/beam 探针 |
| chain-lightning 柱内 (171,87) 被柱后闪电覆盖 | e/seed3/0.334s：像素 (171,87) = `#ffffff` α0.9965（bolt 核心盖在石柱上） | (171,87) = `#5f7079` α1（柱石色）；前侧 (169,97) = `#ffffff`；plan 顺序 4 个 back run 在 `pillar` 前、5 个 front run 在其后；三目标命中 1e-9 保持 | `batch1-chain.test.mjs` 遮挡用例 |
| rain 同层 x/y 共用随机值 | `rand(base,i,j,1)` 与 `rand(base,i,j,2)` 因第 4 参被忽略而相等：far/near 全层 corr(x,y)=1.000000，x==y | |corr|≤0.044（9 张 layer/seed 表），100% 落点唯一，x/y span ≥98.5%，3 seeds 三种布局；66 个溅射均锚定自身落点 | `batch1-rain.test.mjs`；`work/tmp/fx-rwl/{before,after}.txt` |
| waterfall 移动崖台后水潭不跟随；接缝纹理跳变 | cliff x 55→135：curtain +80px，pool 仅 +15.73px，foam/mist 0px；2ms 接缝纹理距离 71.0%（普通帧 19.9–21.4%） | pool/curtain/foam/mist 全部 +80.00px；接缝 21.7%（内部 wrap 18.6–22.4%，普通帧中位 20.5%）；同相位哈希仍一致 | `batch1-loop.test.mjs`；`work/tmp/fx-rwl/after.txt` |
| big-explosion 地面闪光 x=348 越界/主爆被裁 | default/seed1 三次主爆主像素 max X：285 / 325（裁切）/ **348** | 281 / 299 / 310；18 帧（3 拍×6 seed）×8 方向均在 [4,315]×[4,175]；7.2s 结构不变 | `batch1-impact.test.mjs`；`work/tmp/evidence-big-framing.log`、red 运行 `red-impact.log` |
| disintegrate 飞散核心继承上一笔颜色/透明度 | t=1.0s 仅 12/62 核心使用自身样式（50 继承：#114 记 `#000000@1.00` vs 意图 `#ffffff` 等）；4 个时刻 276/340 继承 | 62/62、0/340；50 对相邻不同意图核心全部记录自身样式；宿主帧 247/247；蓄力 streak 白色头 8 个 | `batch1-ui.test.mjs`；`evidence-dis-before-after.log` |
| 预览页仍用旧双角色场景；挂点面板读快照 | 23 样板中多目标/道具/位移/screen/replaceActor 渲染错误或抛错；scene preview 面板/JSON 只用基础 caster/target 快照 | 预览页走官方场景宿主：chain@0.41 四角色可见（caster 113/target 86/target2 74/target3 21 px）、sword 位移 33、disintegrate replaceActor 292px、waterfall cliff 3299px；scene state JSON 显示 heavy-landing 腾空 feet z=46、chain 三目标 hit 挂点 | `verify-batch1-preview.mjs` 23/23、`verify-batch1-anchors.mjs` 12/12 |
| 瀑布重播只测“之后恢复”；换帧证据 mixer 背景；循环名单硬编码 | 点击重播后立即读数为 0，旧断言只验证 220ms 后恢复，无法区分重置；卡片换帧哈希混入背景角色呼吸；循环名单写死 10 条 | 拆为「点击立即归零」+「其后恢复推进」：23/23 点击即 0、220ms 0.153–0.271s、380ms 0.410–0.479s（waterfall 0.243→0.417）；`measure()` 输出 effectHash/actorHash/fullHash 分别取证；循环由 manifest 数据驱动（首批 10 名单列回归）+ 夹具扩容 11 条 | `work/gallery-test.mjs`（50 checks）；模块探针 `work/tmp/fx-gallery-test/` |
| 244 分发表口径错误 | 首轮已交付 2 条被当 pending（G2/G4）；合计不可对账；列错位 1 行 | 244 行×10 列 0 错位；2 已交付 + 20 本批 + 1 虹膜 + 221 待处理；221 条唯一归属（G2 45 / G3 37 / G4 32 / G5 22 / G6 24 / G7 19 / G8 9 / G9 8 / G10 18 / GP1 5 / GP2 2）；能力状态更新为 available/landed | `BATCH1-ADAPTATION-MATRIX.md` §6 校验输出 |

### 3.5 返修二轮：四项复验证据

| 复验项 | 修复前（实测） | 修复后（实测） | 断言/证据 |
|---|---|---|---|
| 角色绘制/挂点位置来源统一（场景施法朝向 vs 精灵朝向） | 受击者精灵面向施法者，宿主把精灵朝向也传给了 `moveAt`：sword-combo 朝东 0.06s 目标胸口像素距命中挂点 **33.68px**；arcane-beam 朝东 0.45s **125.80px**（8 方向均镜像错位，最大 126px） | `drawCharacter`/`recordCharacterPixels` 新增 `sceneFacing`，moveAt/锚点统一用场景施法朝向、view/mirror 才用精灵朝向：sword-combo 8 方向最差 **0.33px**、arcane-beam 8 方向最差 **0.46px**；characterPixels 快照与同一帧精灵/挂点一致；影子/本体/命中挂点同帧 | `scene/test.mjs` 42 checks（新增场景/精灵朝向分离用例）；`batch1-melee` 113 checks、`batch1-chain` 134 checks（八方向真实像素-挂点断言）；复跑朝东 sword 0.06s / beam 0.45s |
| 真实扩容 | 首批 20 UID / 10 循环名单硬编码；额外注册样例会撞数量断言（20/23/10） | 全量集合由清单+注册表推导；首批名单只做子集回归。隔离工作树真实注册 1 循环 + 1 一次性夹具后：正式构建 **1,776 effects / 311 live / oblique 25 / additions 25**、覆盖门禁 **10/10**、画廊 Node 总测 **19/19**、样板通用测试 **1,374 checks 0 failures**（夹具自动进入八方向/确定性/循环连续驱动/参考播放器检查） | 隔离工作树运行输出（副本已清理）：`work/tmp/expand-evidence/expand-run.txt` |
| 独立对照页火球原版尾部 | URL `t`/时间轴被钳到斜俯样板 2.9s，`?t=3.5` 不可达、无法跨 2.9s 播放（原版 6.81s 尾部丢失） | 共享时间轴 = max(样板 2.9s, 原版 6.81s)；URL t=3.5、拖轴 3.5、正常播放 2.7→3.095s 三条路径全部：t≈3.5/3.095、sampleEnded=true、refT 同步、refHash 非空、timelineEnd 6.81；29/29 checks | `node work/oblique/samples/tools/verify-batch1-preview.mjs`；截图 `work/tmp/oblique-batch1-preview/07-09-fireball-tail-*.png` |
| rain-mist 周期跳变 | drift=300/loop 与 320 世界环绕宽度不对齐，8s/16s 边界 mist-only 像素集距离 **1.000**（整层跳变），普通 4ms 相邻帧仅 0.483 | drift = 320×整数圈/loop：边界 mist-only 距离 **0.606** 与普通帧同量级（8 seeds 最差比值 1.19 ≤ 上限），同相位 hash 逐位一致；2-D 落点/逐滴溅射回归仍绿 | `batch1-rain` 62 checks；before/after 探针 `work/tmp/mist-probe-before.mjs` / `work/tmp/mist-probe.mjs`；指标表 `work/tmp/expand-evidence/rain-mist-before-after.txt` |

## 4. 原版对照（横版原版）

- 20 条改编的横版原版均按上游 `5294518c` **逐字节 vendor** 到 `work/oblique/samples/vendor/pixelfx/src/fx/**`
  （`PROVENANCE.md` 逐文件 SHA-256），每条样板 `createReferencePlayer` 通过仓库 `runtime/player.js` 回放；
  `batch1-generic` 对 20 条各做「就绪 + 整帧渲染 + seek 可复现 + dispose」冒烟，分组套件另按原版 `meta` 做确定性出帧对照。
- 每个画廊条目的 `referenceEffectId` 指向对应 pixelfx 横版原版；详情「打开横版原版 →」可跳转；
  `gallery-test` 对 20 条新增卡逐条点击该按钮并核对打开的 UID。
- `transitions/iris` 原版屏幕表现被直接复用（vendor 字节一致 + `runtime/player.js` + `background:"none"` 叠在真实场景上）。
- 预览页（samples/preview.html）右侧仍可播横版原版（共享 seed/时间轴），本轮已验证 ready 且 t 同步。

## 5. 虹膜屏幕兼容记录

| 项 | 值 |
|---|---|
| 上游 UID | `pixelfx:transitions/iris`（保留原 UID，不新增画廊卡片） |
| 复用方式 | 原版屏幕空间特效原样播放（vendor 字节一致）→ `background:"none"` 得透明洞 → source-over 叠加在真实斜俯视场景（320×180） |
| 时序 | duration 2.2 / CLOSE 0.62 / SNAP 0.9 / SHUT 0.99 / POP 1.2 / OPEN 1.75 / fps 30 / focus [160,100] |
| 相位像素证据 | t0 场景可见 99.8%；t0.5 洞外 95.4% 遮挡、洞内 scene 权重 0.502；t1.05 100% 不透明；t1.5 场景重新可见 93.8% |
| 可复验入口 | `work/oblique/scene/iris-compat.html`（`?t=&paused=1&sample=heal-aoe&scale=2`，状态 `window.__IRIS_COMPAT__` / `#state-json`） |
| 测试 | `node work/oblique/scene/test/iris-compat.test.mjs` → 57 checks |

## 6. 与原版的差异（关键节拍/时长改动及原因）

| 原版 UID | 改动 | 原因 |
|---|---|---|
| `pixelfx:lightning/chain-lightning` | 跳跃节拍 0.075→0.11s，命中 0.19/0.30/0.41s；1.8s 总时长与 WIND/HOLD/BREAK 不变；按石柱深度拆前/后层 | 三目标斜俯视跨度大，两帧一跳读不出顺序；柱内像素须遵守前后遮挡 |
| `pixelfx:spawn/disintegrate` | `SNAPSHOT_T=0.3s` 冻结取样；飞散核心逐像素显式样式 | 与上游 AGONY 冻结姿态一致；避免呼吸抖动破坏像素对齐；避免画布状态继承 |
| `pixelfx:moves/sword-combo` | 步距 33 世界单位；目标近战位；**步进/击退/命中/落点随 facing 旋转** | 固定镜头下可读性；此前绝对 +x 在东西北方向错误 |
| `pixelfx:arcane/arcane-beam` | 假想目标沿 facing 摆在 64 世界单位（世界边界内），光束长度较固定目标版短 | 修正朝西时光束末端反向（x≈+81 vs 手 x≈-76） |
| `pixelfx:water/waterfall` | 全部水池/泡沫/雾/溅射由真实锚点派生；纹理相位整 cell 连续 | 崖台移动时整体跟随；消除 1.999→2.001s 与内部 flow wrap 的跳变 |
| `pixelfx:weather/rain` | 落点改真 2-D 分布 | 修复 x/y 共用随机值的 bug；每滴仍锚定自身落点 |
| `pixelfx:explosions/big-explosion` | 主爆半径按锚点周围可用画幅重映射（Ring max 116→73 world） | 三次主爆关键帧不再越界/裁切；Light/bloom/震屏仍属宿主层 |
| `pixelfx:impacts/heavy-landing` | 跳跃方向保留固定 world +x | `moveAt(t,{facing})` 已支持朝向，但该样板保留原验收行为；八方向仍改变裂纹/尘土扇形 |
| `pixelfx:transitions/iris` | 不新增 UID，复用原版屏幕特效 + 合成 | 屏幕空间与机位无关，保留原 UID |

## 7. 浏览器证据（file:// 与 HTTP 子路径）

```bash
node work/gallery-test.mjs          # 全库总测：file:// + 本地静态服务器模拟 Pages 子路径
node work/oblique/samples/tools/verify-batch1-preview.mjs   # 预览页（官方场景宿主）
node work/oblique/scene/verify-batch1-anchors.mjs           # 场景预览挂点/状态 JSON
```

产物（gitignored）：`work/tmp/gallery-test/`、`work/tmp/oblique-batch1-preview/`、`work/tmp/oblique-batch1-scene/`：

| 证据 | 内容 |
|---|---|
| `results.json` | 50 checks（19 Node + 31 browser）全部断言；斜俯视卡/详情真实换帧，含 **effectHash / actorHash / fullHash** 分层取证（区分特效本体与背景角色变化） |
| `gallery-oblique-card-<sampleId>.png` | 23 张斜俯视卡在 `file://` 下的真实像素截图（含 20 条新增卡） |
| `gallery-oblique-detail-<sampleId>.png` | 23 条详情页截图（八方向/时间轴/真实换帧 640×360 = 2× 设计分辨率） |
| HTTP 子路径轮 | 同一批 23 条在 `http://127.0.0.1:<port>/gallery/index.html` 下的卡片 + 详情真实换帧 |
| 逐条新增卡检查 | 20 条新增卡：按名称搜索命中 → 详情真实出像素 → 「打开横版原版 →」打开 `referenceEffectId` 条目 |
| 重播断言 | 点击重播立即 time=0 且 playing；+220ms 恢复推进、+380ms 继续（23/23；waterfall 0.243→0.417） |
| 循环检查 | 数据驱动 loop UID（10 条首批精确回归 + 夹具扩容 11 条）；卡片「循环」徽章；`render(t)/render(t+d)/render(t+2d)` 像素哈希一致 |
| 预览页 | 23/23：页面官方场景宿主启动、23 样板可渲染、chain@0.41 四角色、sword 位移、disintegrate replaceActor、waterfall cliff、screen 层、播放/暂停/拖轴/八方向/确定性、原版 ready、0 JS 错误 |
| 场景锚点面板 | 12/12：heavy-landing 腾空 caster feet z=46（地面帧 z=0）、chain target/target2/target3 hit 挂点暴露 |
| 其他 | 斜俯视筛选/来源/风格/类别/搜索组合、离屏停播与重新获取、无 JS 异常、无 3p 请求；另有场景预览历史回归 77 checks |

日志：`work/tmp/round2-build.log`、`work/tmp/gallery-test/`、`work/tmp/oblique-batch1-preview/`、
`work/tmp/oblique-batch1-scene/`、`work/tmp/round2-samples.log` 等（均在 `.gitignore` 覆盖目录内，不入库）。

## 8. 未决项

- 本批 21 个案例所需共用能力均已落地并有断言；本轮 7 类反例全部修复并复验。
- 244 条清单中剩余 **221 条待处理**，分发表与下一轮直接可派发的异常项（S1 transitions 9 条 / S2 HUD 9 条 /
  SKY 5 条 / UW 2 条，均含具体 UID、计划入口、所需能力与验收方法）见
  [BATCH1-ADAPTATION-MATRIX.md](BATCH1-ADAPTATION-MATRIX.md) §4/§5。唯一建议新增能力为水下体积（NEW-1，
  驱动 `critters/fish-school`、`critters/jellyfish`），本批不阻塞。
- 旧 mock-host 预览页验证脚本（`samples/tools/verify-preview.mjs`、`verify-interactive.mjs`）已随页面迁移退役，
  由 `verify-batch1-preview.mjs` / `verify-batch1-anchors.mjs` / 场景预览 `verify-preview.mjs` 取代；历史结果保留于
  `work/oblique/samples/README.md` §6。
- `main` 未改动（由 Codex 验收会话统一集成）；本分支可直接合并/审查。