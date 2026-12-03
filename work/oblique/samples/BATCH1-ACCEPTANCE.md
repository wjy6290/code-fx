# 斜俯视首批（batch-1）21 个代表案例验收表

> 分支：`codex/fx-oblique-first-batch` ｜ 基线：`origin/main @ 4bb2ab7`（构建使用完整 SHA 见 §1.3）
> 上游：`patch-gg/pixelfx @ 5294518ce7c72e48b6100a744596e0acf57f2826`（244 条，MIT）
> 交付：20 个新画廊实时条目 `code-fx:oblique/<sampleId>`（`style:"pixel"`、`perspective:"oblique"`）
> + `transitions/iris` 屏幕兼容项（**保留原 UID** `pixelfx:transitions/iris`，不新增卡片）。
> 斜俯视卡片 3 → **23**；全库 1,754 → **1,774**（1,751 基线 + 23 additions）；244 条适配清单见
> [BATCH1-ADAPTATION-MATRIX.md](BATCH1-ADAPTATION-MATRIX.md)；样板开发契约见 [BATCH1-CONTRACT.md](BATCH1-CONTRACT.md)。

## 0. 结果摘要

| 项 | 结果 |
|---|---|
| 21 个代表案例 | 20 条空间改编 + 1 条屏幕兼容，全部有可复验证据 |
| 新增画廊条目 | 20（每个 `code-fx:oblique/<sampleId>`，带横版原版关联、loop 标记、实时播放器） |
| 斜俯视卡 | 3（首轮回归样板，UID/原版关联/表现保持）→ 23；`manifest.counts.perspectives.oblique = 23` |
| 全库 | 1,774 条 = 1,751 锁定基线 + 23 additions；`audit-coverage --check` PASS |
| 共用能力 | 多目标锚点、角色位移/跳跃、道具 base/top 锚点、screen 层、`replaceActor` + `characterPixels`、循环/接缝；均在 `work/oblique/scene` 落地并有测试 |
| 样板门禁 | `node work/oblique/samples/test.mjs` → **8 个既有/通用套件（1,193 checks）+ 8/8 分组套件，0 failures** |
| 场景门禁 | `node work/oblique/scene/test.mjs` → **40 checks**（32 既有 + 8 新增能力） |
| 虹膜兼容 | `node work/oblique/scene/test/iris-compat.test.mjs` → **57 checks**，原版 UID 保留 |
| 交付门禁 | `gallery/build.mjs` exit 0；`gallery/test/effect-coverage.test.mjs` **10/10**；`gallery/tools/audit-coverage.mjs --check` **PASS** |
| 浏览器 | `node work/gallery-test.mjs`：`file://` 与 HTTP 项目子路径下 23 张斜俯视卡真实换帧、逐条新增卡可搜索/可播放/能打开对应原版（截图见 §7） |

### 0.1 共用能力 ↔ 驱动案例（均由真实案例驱动）

| 能力 | 落点 | 驱动案例（上游 UID） |
|---|---|---|
| 多目标注册/有序命中/任意时刻挂点 | `work/oblique/scene/layout.mjs` `createActorRegistry` | `pixelfx:lightning/chain-lightning` |
| 角色实际位移/跳跃（`scene.caster.moveAt`，z 离地） | `layout.mjs` + `scene.mjs` + `art.mjs`（影子留地面） | `pixelfx:moves/sword-combo`、`pixelfx:impacts/heavy-landing`、`pixelfx:holy/divine-shield` |
| 场景道具锚点（`scene.props`，`resolveAnchor(id,"base"/"top")`） | `layout.mjs` + `scene.mjs` + `art.mjs` | `pixelfx:scifi/laser-grid`、`pixelfx:water/waterfall` |
| screen 屏幕层（全屏/正立文字/近景） | `scene.mjs`（world 之后按数组顺序） | `pixelfx:ui/damage-number`、`pixelfx:weather/rain`、`pixelfx:transitions/iris`(兼容) |
| 角色可见像素 + 角色顶替 | `art.mjs` `recordCharacterPixels` + `scene.mjs` `replaceActor` | `pixelfx:spawn/disintegrate` |
| 循环语义贯通（样板 → 清单 → 画廊回绕） | 样板 `loop` 导出 + `gallery/build.mjs` + `gallery/app/players/oblique.js` + 详情 UI | 10 条循环样例（campfire/arcane-beam/divine-shield/loot-beam/laser-grid/black-hole/stunned/waterfall/rain/bat） |
| 正立像素字 | `work/oblique/samples/lib/pixel.mjs` `pixelText` | `pixelfx:ui/damage-number` |

## 1. 验证环境与命令（可复现）

### 1.1 环境

Windows / Node v25.8.1 / Chrome 160 headless（`--headless=new --no-sandbox --disable-gpu`）；
构建参考检出：Jeff FX `692db658…`、Pixel VFX Codex `7636ee64…`、上游 pixelfx `5294518c…`（`gallery/build.mjs` 构建期核对）。

```
G:\personal ai project\code-fx-worktrees\fx-oblique-first-batch     # 独立 worktree
```

### 1.2 命令与实测结果

| 命令 | 结果 |
|---|---|
| `node tools/setup.mjs` | upstream ok + sandbox 就绪 + 2 个补丁应用 |
| `node tools/apply-patches.mjs --check` | verified: 0 applied now, 2 already there |
| `node work/oblique/samples/test.mjs` | `ok 8 in-process suites + 8/8 batch-1 group suites, 1193 in-process checks, 0 failures` |
| ├ `batch1-generic`（20 条通用契约） | 146 checks（接口/loop 标记/确定性/乱序跳帧/八方向/整数像素/循环跨两周期/一次性尾段/性能/横版原版） |
| ├ `batch1-loop`（campfire/waterfall/loot-beam） | 131 checks |
| ├ `batch1-chain`（chain-lightning/arcane-beam） | 104 checks |
| ├ `batch1-melee`（sword-combo/uppercut） | 102 checks |
| ├ `batch1-ui`（disintegrate/damage-number） | 137 checks |
| ├ `batch1-rain`（rain） | 52 checks |
| ├ `batch1-impact`（big-explosion/ice-spikes/heavy-landing） | 146 checks |
| ├ `batch1-space`（homing-missile/laser-grid/black-hole） | 144 checks |
| └ `batch1-attach`（divine-shield/root-snare/stunned/bat） | 173 checks |
| `node work/oblique/scene/test.mjs` | `ok 40 checks, 0 failures` |
| `node work/oblique/scene/test/iris-compat.test.mjs` | `ok 1 suite, 57 checks, 0 failures` |
| `node gallery/build.mjs --reference-dir <shared refs>` | exit 0；`1,774 effects · 309 live / 392 offline / 651 link / 178 index · perspectives: oblique 23 · coverage: 1,751 + 23 = 1,774` |
| `node gallery/test/effect-coverage.test.mjs` | `ok 10/10 checks · 0 failures` |
| `node gallery/tools/audit-coverage.mjs --check` | `CHECK PASS`（1,751 基线逐条 + 23 新增逐条） |
| `node gallery/test/offline-media.test.mjs` | `ok 5 checks · 0 failures`（真实两帧图集构建 + headless Chrome 换帧 + 坏图集/未知关键块/内嵌损坏拦截） |
| `node work/gallery-test.mjs` | **PASS（48/48 browser checks）**：`file://` 与 HTTP 子路径下 23 张斜俯视卡真实换帧、20 条新增卡逐条可搜索/可播放/可打开原版、10 条循环卡跨两次周期边界、全部条目详情交互（八方向/暂停/重播/拖轴） |

### 1.3 构建 SHAs

| 项 | SHA |
|---|---|
| code-fx 任务分支基线 | `4bb2ab7ad8ab3af6391e8f449957a1c2cb0c3ed5` |
| 首批交付提交（构建与全部验收运行的代码状态） | `04dc7405f965aff6a11898b2eaf2dba29f59634c` |
| 上游 pixelfx（vendor / 原版对照） | `5294518ce7c72e48b6100a744596e0acf57f2826` |

远端：`origin/codex/fx-oblique-first-batch`（推送后 `git rev-parse origin/codex/fx-oblique-first-batch` =
`04dc7405f965aff6a11898b2eaf2dba29f59634c`；本文件的 SHA 记录修订提交在该提交之上）。

## 2. 21 行验收表

> 每条断言均可复跑：分组套件命令见 §1.2；断言对应 `batch1-*.test.mjs` 中的 check 名。
> 「关键时点」与样板 `keyframes` 导出逐条一致（`node work/tmp/extract-batch1-meta.mjs` 可导出复核）。

| # | 原版 UID | 新 UID / 兼容入口 | 关键时点（s，可复现） | 专项断言（能检出该案例特有错误） | 浏览器证据 |
|---:|---|---|---|---|---|
| 1 | `pixelfx:arcane/arcane-beam` | `code-fx:oblique/arcane-beam` | 0.05 起手 / 0.2 脉冲1 / 0.4 脉冲2 / 0.62 末端火花 / 0.84 脉冲3 / 1.05 冲击环 / 1.16 接缝 | 光束起点 = `project(resolveAnchor("caster","hand",t))` ≤1px（8 方向×5 时刻，最大 0.062px）；脉冲沿束移动；末端火星/冲击环固定在世界远端；跨 2 周期边界效果轨迹哈希相同 | `gallery-oblique-card-arcane-beam.png`、`gallery-oblique-detail-arcane-beam.png` |
| 2 | `pixelfx:critters/bat` | `code-fx:oblique/bat` | 0.1 振翅 / 0.6 八字第一瓣 / 1.2 过中心 / 1.8 第二瓣 / 2.3 循环 | 4 个振翅状态相邻帧不同（0.4s 内 4 态）；高度 z 26.92→39.58 振荡；地面影子 groundPoint 每帧 = 当前 x/y（误差 0）；八字闭合（误差 0）；跨 2 周期接缝一致 | `gallery-oblique-card-bat.png`、`.../detail-bat.png` |
| 3 | `pixelfx:explosions/big-explosion` | `code-fx:oblique/big-explosion` | 0.02 爆点 / 0.13 二爆 / 0.25 三爆 / 0.5 冲击环 / 1.2 火球 / 2.2 烟柱碎石 / 3.6 冷却 / 5.4 焦痕 / 6.8 余烬 | 7.2s 完整长时序：早期/中期/尾部均有内容、`duration` 为空；20 块碎石 `z(landT)=0` 且落地后不再上升；火球/烟柱离地（z 18→56.6）；爆心 = 场景锚点（平移锚点整帧随之平移） | `gallery-oblique-card-big-explosion.png` |
| 4 | `pixelfx:fire/campfire` | `code-fx:oblique/campfire` | 0.32 火舌 / 0.78 迸火星 / 1.24 烟柱 / 1.86 炭床 / 2.42 余烬 / 2.94 接缝 | 固定地面点：火/烟/火星所有像素不越过地面线（4773px 检查，最低行 ≤ 地面行）；每个火星/烟团 z 单调上升；跨 2 周期边界逐位相同；移动的 resolver 不能拖动营火 | `gallery-oblique-card-campfire.png`、`.../detail-campfire.png` |
| 5 | `pixelfx:holy/divine-shield` | `code-fx:oblique/divine-shield` | 0.1 起盾 / 0.55 金膜 / 1.0 扫光 / 1.55 旋转 / 2.1 离场 | 护盾球心每帧跟随当前施法者脚点（往返 52 世界单位，闭合误差 7e-15）；后半球 `-1` 位于施法者之前、前半球 `+1` 位于之后；真实像素：后缘被角色遮挡 18px、前缘覆盖角色 47px；跨 2 周期接缝一致 | `gallery-oblique-card-divine-shield.png` |
| 6 | `pixelfx:ice/ice-spikes` | `code-fx:oblique/ice-spikes` | 0.12 霜线 / 0.3 破地 / 0.48 到头 / 0.74 晶光 / 1.2 颤栗 / 1.38 闪白 / 1.42 碎裂 / 2.2 消融 | 8 簇冰刺沿地面距离/出生时间严格递增（0.069<0.107<…<0.428）；每帧站立簇 = 已出生前缀；56 块碎片起始 z>0、落地 `|z|≤1e-9` 且 2.99s 静止；`duration` 为空 | `gallery-oblique-card-ice-spikes.png` |
| 7 | `pixelfx:impacts/heavy-landing` | `code-fx:oblique/heavy-landing` | 0.08 起跳 / 0.29 最高点 / 0.5 落地 / 0.58 冲击环 / 0.72 第一圈尘 / 0.92 第二圈 / 1.34 沉降 | 尘浪/冲击环/地裂起点 = `resolveAnchor("caster","feet",0.5)`（落点平移整帧跟随，落点绘制误差 0.30px）；跳跃 z 0→46→0 真实弧线；12 块碎石起始离地、落地 z=0 后静止；落地前帧无冲击项 | `gallery-oblique-card-heavy-landing.png` |
| 8 | `pixelfx:lightning/chain-lightning` | `code-fx:oblique/chain-lightning` | 0.06 蓄力 / 0.12 出手 / 0.19 命中1 / 0.30 命中2 / 0.41 命中3 / 0.78 崩解 / 1.35 余烟 | 3 个可区分目标（palette target/target2/target3，锯齿横跨画面）；出手点 = `resolveAnchor("caster","hand",0.12)`；三个命中点分别 = 对应目标 `resolveAnchor(id,"hit",hitTime)`，**8 方向 × 3 目标最大误差 0**；命中顺序严格 target→target2→target3；三色命中特效可区分 | `gallery-oblique-card-chain-lightning.png`、`.../detail-chain-lightning.png` |
| 9 | `pixelfx:melee/uppercut` | `code-fx:oblique/uppercut` | 0 起手 / 0.076 顶点命中 / 0.2 停顿结束 / 0.3 悬停 / 0.56 收拳 / 0.72 余烬 | 弧起点屏幕 Y 远低于顶点（ΔY≈24px）；顶点 = `resolveAnchor("caster","hand",0.076)`（1e-9）；hit-stop 窗口 [0.076,0.206) 弧头冻结；顶点帧白闪 94px、0.7s 后无残留；8 方向顶点对齐 | `gallery-oblique-card-uppercut.png` |
| 10 | `pixelfx:moves/sword-combo` | `code-fx:oblique/sword-combo` | 0 第一斩 / 0.06 命中 / 0.56 二连命中 / 0.66 上撩 / 1.04 重劈起势 / 1.375 砸地 / 1.9 崩裂 / 2.6 落定 | 角色脚点真实前移 33.0 屏幕 px（3 步×11 世界单位），步进与 0.5/1.04/1.375 命中拍同步；4 个命中拍严格递增且每拍 = 对应时刻目标受击挂点（1e-9）；末段劈地接触点 z=0 且 = `resolveAnchor("target","feet",1.375)`；跳到后段帧早段已捕获几何不变 | `gallery-oblique-card-sword-combo.png`、`.../detail-sword-combo.png` |
| 11 | `pixelfx:nature/root-snare` | `code-fx:oblique/root-snare` | 0.12 开裂 / 0.45 破土绕腿 / 0.62 收紧 / 1.1 保持 / 1.74 闪白 / 1.95 碎块 / 2.45 沉降 | 5 条根起点 = 目标脚点地面（误差 ≤0.6 世界单位）z=0；同一帧同时存在 `-1`（腿后）与 `+1`（腿前）根项且分别紧邻目标绘制；根沿腿向上收束（高度 14.5/半径 9.9）；崩解后仅剩碎屑，`duration` 为空 | `gallery-oblique-card-root-snare.png` |
| 12 | `pixelfx:pickups/loot-beam` | `code-fx:oblique/loot-beam` | 0.22 光柱 / 0.62 地纹1 / 1.02 光点 / 1.48 地纹2 / 1.92 光棱 / 2.32 接缝 | 光柱轴在所有高度投影 x 相同（spread 0），核心实心像素 12/12；所有地纹中心 = 固定掉落点（12 采样）；地纹像素贴地（投影深度椭圆内）；移动 resolver 不能拖动掉落点；跨 2 周期接缝一致 | `gallery-oblique-card-loot-beam.png` |
| 13 | `pixelfx:projectiles/homing-missile` | `code-fx:oblique/homing-missile` | 0.18 点火 / 0.42 发射 / 0.85 爬升 / 1.12 翻转 / 1.32 俯冲 / 1.45 命中 / 2.15 余波 | 8 方向 × 4 帧：爆心 = `resolveAnchor("target","hit",1.45)`（≤1e-9）；翻转是真实投影方向反转（阶段序列 ignite→launch→climb→flip→dive→impact→aftermath 单调各一次）；0.9s 前烟迹在 t=1.35 帧世界位置不变（留在经过位置） | `gallery-oblique-card-homing-missile.png` |
| 14 | `pixelfx:scifi/laser-grid` | `code-fx:oblique/laser-grid` | 0.22 充能 / 0.75 左扫 / 1.5 交叉 / 2.25 右扫 / 2.92 接缝 | 双柱是真实场景道具锚点（`resolveAnchor("laser-post-a/b","top",t)`，两柱相距 116 世界单位）；每根光束端点 = 柱顶锚点（投影误差 ≤1px）；扫地光束接触点 = 火花出生世界点（完全相等），接触点随时间移动（19.0→-25.7）；跨 2 周期接缝一致 | `gallery-oblique-card-laser-grid.png`、`.../detail-laser-grid.png` |
| 15 | `pixelfx:shadow/black-hole` | `code-fx:oblique/black-hole` | 0.5 吸积盘 / 1.15 碎石 / 2.0 脉冲 / 2.75 近侧掠过 / 3.4 远侧拱起 / 3.94 接缝 | 盘面远半 `sortY` < 目标 < 近半（远半先画、近半后画，真实深度遮挡前后可读）；碎屑半径随时间严格收缩；倾斜可读（近侧采样比远侧低 >10px）；跨 2 周期接缝一致 | `gallery-oblique-card-black-hole.png` |
| 16 | `pixelfx:spawn/disintegrate` | `code-fx:oblique/disintegrate` | 0.18 灵光 / 0.44 白闪 / 0.7 剥头顶 / 1.1 过半 / 1.7 躯干散尽 / 2.4 余烬 / 3.2 消散 | `characterPixels` 快照与宿主实画逐像素/颜色一致（190px，22×25）；单帧仅一个 `replaceActor:"caster"` 项且宿主不再画原角色（对照帧 171/146 px 原角色被 0 px 取代）；340 个飞散像素帧的出生点/颜色全部是原始角色像素；存活像素数单调不增且顶边只下移 | `gallery-oblique-card-disintegrate.png`、`.../detail-disintegrate.png` |
| 17 | `pixelfx:status/stunned` | `code-fx:oblique/stunned` | 0.08 星环 / 0.5 身后 / 0.95 面前 / 1.4 第二圈 / 1.85 接缝 | 环绕锚点 = `project(resolveAnchor("target","hit",t) + 头高)`（最大误差 0px，8 采样）；每帧同时有 `-1`/`+1` 层且分别紧邻目标；5 个图标在一个周期内都穿过角色前后（层切换）；跨 2 周期接缝一致 | `gallery-oblique-card-stunned.png` |
| 18 | `pixelfx:ui/damage-number` | `code-fx:oblique/damage-number` | 0.02 星芒 / 0.1 弹出 / 0.19 上抛顶点 / 0.39 小跳 / 0.62 悬停 / 0.92 淡出 / 1.04 消散 | 数字是 screen 层、`pixelText` 3×5 字形全部整数对齐且 8 方向归一化字形签名完全相同（保持正立）；弹出原点 = `project(resolveAnchor("target","hit",0))`（8 方向最大误差 0px）；中部帧字形像素 >0、`duration` 后为 0；UI 在 world 之后绘制 | `gallery-oblique-card-damage-number.png`、`.../detail-damage-number.png` |
| 19 | `pixelfx:water/waterfall` | `code-fx:oblique/waterfall` | 0.18 水口 / 0.46 分股 / 0.78 落点白浪 / 1.12 水环 / 1.56 水雾 / 1.92 接缝 | 道具 `waterfall-cliff` 高 84：出水口 z=84、水潭 z=0（高差 = 真实宿主几何）；水幕在出水口与潭面之间的每个中间 z 都画到像素（6 帧×6 高度）；落点白浪/水环贴低处水潭；跨 2 周期接缝一致 | `gallery-oblique-card-waterfall.png`、`.../detail-waterfall.png` |
| 20 | `pixelfx:weather/rain` | `code-fx:oblique/rain` | 0.6 阵风 / 1.7 远滴落地 / 3.2 均匀 / 4.7 近景最亮 / 6.1 水洼反光 / 7.4 接缝 | 远/近雨层可区分（尺寸 1.98 vs 14.98px、速度 11.43 vs 26.11、亮度 2.51 vs 5.00）；远层 world 项全部排在角色/石柱之后（最远 sortY 60.8 < 场景 95.5-8），近层 screen 项在全部 world 之后覆盖角色；每个溅射都在该滴落地点的地面投影（53 个空中溅射检查为 0 墨）；跨 2 周期接缝一致（10/10 边界对） | `gallery-oblique-card-rain.png`、`.../detail-rain.png` |
| 21 | `pixelfx:transitions/iris` | **兼容入口：保留 `pixelfx:transitions/iris`**（不新增 UID） | 0 开 / 0.62 CLOSE / 0.9 SNAP / 0.99 SHUT / 1.2 POP / 1.75 OPEN / 2.2 结束 | 在真实斜俯视场景上复用原版屏幕特效（vendor 字节一致 + `runtime/player.js`，`background:"none"`）：t=0 场景可见 99.8%；t=0.5 洞外 95.4% 被墨色遮住、洞内按 scene×w 透出（w=0.502）；t=1.05（SHUT..POP）57600/57600 像素 100% 不透明；t=1.5 场景重新可见 93.8%；兼容记录含原 UID/vendor 路径/时序/像素证据 | 可复验入口：`node runtime/serve.mjs 8123` → `/work/oblique/scene/iris-compat.html?t=0.5&paused=1&scale=2`（相位/像素证据见 `window.__IRIS_COMPAT__`）；原版画廊条目 `pixelfx:transitions/iris` 保持可播 |

## 3. 横向验收证据

### 3.1 八方向与方向语义

- 定向效果（arcane-beam、chain-lightning、uppercut、sword-combo、heavy-landing、ice-spikes、divine-shield、
  root-snare、stunned、homing-missile、damage-number）：分组套件在 8 个 `facing` 下断言挂点/命中点/弧线几何，
  例如 chain-lightning 8×3 命中点误差 0、uppercut 8 方向顶点误差 1e-9、sword-combo 8 方向命中点 1e-9。
- 径向/环境/屏幕效果按各自语义：campfire/waterfall/loot-beam 固定世界点（8 方向内容哈希相同，断言注明）；
  rain 方向无关（远/近分层与遮挡）；damage-number 屏幕层保持正立（8 方向字形签名相同）；iris 全屏屏幕特效。
- 通用套装对全部 20 条做「八方向可渲染且非空」断言；方向敏感组另断言 8 帧哈希 ≥6 种不同。

### 3.2 遮挡（前/后/斜向证据）

| 案例 | 证据 |
|---|---|
| divine-shield | 后半球 18px 被施法者精灵遮挡、前半球 47px 覆盖施法者；计划顺序中 `-1` 紧邻角色前、`+1` 紧邻角色后 |
| root-snare | 5 条根同时有前/后项（前 96 / 后 109 路径点），分别夹住目标精灵 |
| stunned | 5 个星鸟图标一个周期内都出现两种层；每帧 `-1`/`+1` 均存在 |
| black-hole | 远半 sortY < target sortY < 近半，绘制顺序 far→shadow→actor→near |
| rain | 远层遮蔽：穿过石柱的雨丝在柱身处为石头色 `#3f4e56`；近层覆盖角色：角色像素处出现亮雨色 `#84a6d6` |
| bat | 地面影子与本体分离（高度差 32.6px），本体始终在影子上方 |
| laser-grid | 双柱为真实场景道具，光束端点 = 柱顶锚点（遮挡/排序与场景一致） |

### 3.3 生命周期

- **10 条循环**：全部断言生效轨迹跨 **2 个周期边界**（t、t+d、t+2d）哈希相同且任何时刻非空；
  画廊 loop 标记贯通（`manifest.effects[].loop`），卡片/详情按周期回绕（`gallery-test` 逐条跨 t+d、t+2d 断言）。
- **10 条一次性**：`duration−ε` 仍有内容、`duration` 返回空数组、`+1.5s` 仍为空；完整尾段（大爆炸 7.2s、
  瓦解 3.4s、冰刺 3s、导弹 3.8s、连击 2.975s、根须 2.7s 等）逐条断言。
- **顺播/拖轴/乱序跳帧一致**：通用套装对每条在正序/倒序/乱序求值逐帧哈希相同；多目标与角色位移另有
  「固定时刻捕获、后段变化不影响早段几何」断言（chain-lightning、sword-combo、homing-missile、heavy-landing）。

## 4. 原版对照（横版原版）

- 20 条改编的横版原版均按上游 `5294518c` **逐字节 vendor** 到 `work/oblique/samples/vendor/pixelfx/src/fx/**`
  （`PROVENANCE.md` 记录逐文件 SHA-256，`gallery/build.mjs`/测试可核对），每条样板 `createReferencePlayer`
  通过仓库 `runtime/player.js` 回放；`batch1-generic` 对 20 条各做「就绪 + 整帧渲染 + seek 可复现 + dispose」冒烟，
  分组套件另按原版 `meta` 做确定性出帧对照（如 chain 248×104、arcane 264×100、rain 320×180）。
- 每个画廊条目的 `referenceEffectId` 指向对应 pixelfx 横版原版（另一条、可播、非斜俯视），详情页
  「打开横版原版 →」可跳转；`gallery-test` 对 20 条新增卡逐条点击该按钮并核对打开的 UID。
- `transitions/iris` 原版屏幕表现被直接复用（不是重画）：vendor 字节一致、`runtime/player.js` 渲染、
  `background:"none"` 叠在真实斜俯视场景上。

## 5. 虹膜屏幕兼容记录

| 项 | 值 |
|---|---|
| 上游 UID | `pixelfx:transitions/iris`（**保留原 UID**，不新增画廊卡片） |
| 复用方式 | 原版屏幕空间特效原样播放（vendor 字节一致）→ `background:"none"` 得透明洞 → source-over 叠加在真实斜俯视场景（`createObliqueScene`/`createScenePlayer`，320×180） |
| 时序 | duration 2.2 / CLOSE 0.62 / SNAP 0.9 / SHUT 0.99 / POP 1.2 / OPEN 1.75 / fps 30 / focus [160,100] |
| 相位像素证据 | t0 场景可见 99.8%；t0.5 洞外 95.4% 遮挡、洞内 scene 权重 0.502；t1.05 100% 不透明；t1.5 场景重新可见 93.8% |
| 可复验入口 | `work/oblique/scene/iris-compat.html`（`?t=&paused=1&sample=heal-aoe&scale=2`，状态 `window.__IRIS_COMPAT__` / `#state-json`） |
| 测试 | `node work/oblique/scene/test/iris-compat.test.mjs` → 57 checks（含全屏关闭/停留/重开三相位与合成逻辑） |

## 6. 与原版的差异（关键节拍/时长改动及原因）

| 原版 UID | 改动 | 原因 |
|---|---|---|
| `pixelfx:lightning/chain-lightning` | 跳跃节拍 0.075s→0.11s，命中 0.19/0.30/0.41s；WIND/HOLD/BREAK 与 1.8s 总时长不变 | 三目标在斜俯视里跨度 ~150 世界单位，上游两帧一跳读不出顺序 |
| `pixelfx:spawn/disintegrate` | 取 `SNAPSHOT_T=0.3s` 冻结角色像素；尾部提前清空 | 与上游 AGONY 冻结姿态一致；逐帧呼吸会让像素在飞散前抖动 ±1px，无法保证「飞散像素=被移除原像素」 |
| `pixelfx:moves/sword-combo` | 步距 33 世界单位、目标移到近战位；三段 cue 0/0.5/1.04s 与命中拍 0.06/0.56/0.66/1.375s 保留 | 固定镜头下前进/命中可读性；上游目标距离 166 单位超出近战表现范围 |
| `pixelfx:impacts/heavy-landing` | 跳跃方向固定 world +x | 宿主 `moveAt(t)` 接口无朝向参数（已知接口限制，八方向仍改变裂纹/尘土扇形） |
| `pixelfx:homing-missile` | 发射锚定 0.30s 手部、命中 1.45s；余波 2.65→2.35s、总时长 3.8s 不变 | 点火保持让起手从角色手部读出；总时长与上游一致 |
| `pixelfx:waterfall` / `pixelfx:scifi/laser-grid` | 地形/柱子改为样板声明 `scene.props` 由宿主绘制 | 契约规定道具由宿主画；锚点必须是真实场景几何（高差/双柱） |
| `pixelfx:explosions/big-explosion` | Light/bloom 与震屏不重绘 | 属宿主层能力，样板只负责可绘制内容 |

## 7. 浏览器证据（file:// 与 HTTP 子路径）

```bash
node work/gallery-test.mjs      # 自动启动 headless Chrome；file:// + 本地静态服务器模拟 Pages 子路径
```

产物（gitignored）：`work/tmp/gallery-test/`：

| 证据 | 内容 |
|---|---|
| `results.json` | 全部断言与逐卡数据；真实换帧 hash（如 `arcane-beam` 3607409423→509806676、`bat` 2422962209→1115915357）、详情交互、HTTP 子路径结果 |
| `gallery-oblique-card-<sampleId>.png` | 23 张斜俯视卡在 `file://` 下的真实像素截图（含 20 条新增卡） |
| `gallery-oblique-detail-<sampleId>.png` | 23 条详情页截图（八方向控件/时间轴/真实换帧，640×360 = 2× 设计分辨率） |
| HTTP 子路径轮 | 同一批 23 条在 `http://127.0.0.1:<port>/gallery/index.html` 下的卡片真实换帧 + 详情真实换帧（本轮端口 1213） |
| 逐条新增卡检查 | `20 条新增卡可搜索/可播放/可打开原版 · 例 arcane-beam→pixelfx:arcane/arcane-beam · rain→pixelfx:weather/rain`（按名称搜索命中 → 详情真实出像素 → 「打开横版原版 →」打开 `referenceEffectId` 条目） |
| 循环检查 | `10 条循环卡跨两次周期边界接缝一致 · arcane-beam@1.2s×2=2256675286 · bat@2.4s×2=2433692448 · campfire@3s×2=923349971…`（卡片带「循环」徽章；`render(t)`/`render(t+d)`/`render(t+2d)` 像素哈希一致） |
| 其他 | 斜俯视筛选/来源/风格/类别/搜索组合、离屏停播与重新获取、无 JS 异常、无 3p 请求；截图 `gallery-browse/detail/compare.png` |

本轮总计：`[gallery-test] PASS (48/48)`。

日志：`work/tmp/build-batch1-final.log`、`work/tmp/offline-media-final.log`、`work/tmp/coverage-audit/check-report.txt`、
`work/tmp/gallery-test/`（以上均在 `.gitignore` 覆盖目录内，不入库）。

## 8. 未决项

- 本批 21 个案例所需共用能力**均已落地并有断言**，无阻塞项。
- 244 条适配清单中，剩余 223 条的后续分批建议见 [BATCH1-ADAPTATION-MATRIX.md](BATCH1-ADAPTATION-MATRIX.md) §4：
  9 个可执行批次（G2–G10）+ 2 个停放清单；唯一建议的新能力是**水下体积/折射**（驱动 `critters/fish-school`、
  `critters/jellyfish`，NEW-1），不属首批空间改编范围。
- 已知接口限制：`scene.caster.moveAt(t)` 无朝向参数（heavy-landing 跳跃方向固定 world +x）；如需按朝向跳跃需扩展接口，
  属后续能力，不影响本批验收。