# Batch-1 斜俯视适配矩阵（pixelfx 244 条全量分类）

> 工作树：`G:/personal ai project/code-fx-worktrees/fx-oblique-first-batch`（分支 `codex/fx-oblique-first-batch`）
> 上游：`references/pixelfx` @ `5294518ce7c72e48b6100a744596e0acf57f2826`（`src/fx/index.js` 244 条 / 21 分类）
> 配套契约：`work/oblique/samples/BATCH1-CONTRACT.md`（并行样板会话的唯一接口约定；§2 ctx、§3 scene、§4 绘制项、§7 loop）
> 本文件用途：Batch-1（20 个空间适配 + 1 个 screen-compat）的**能力验证清单**，以及剩余 223 条的**逐条分发依据**。
> 写作日期：2026-12-04；文件生成脚本（gitignored）：`work/tmp/generate-matrix.mjs` + `work/tmp/matrix-data.mjs`。

## 0. 摘要

| 项 | 数量 | 说明 |
|---|---:|---|
| 上游特效总数 | 244 | `src/fx/index.js` effects 映射（21 分类），本文件逐条覆盖 |
| Batch-1 范围 | 21 | 20 个新斜俯视 UID `code-fx:oblique/<sampleId>` + 1 个 screen-compat（`transitions/iris` 保留 `pixelfx:transitions/iris`） |
| 待分发（pending） | 223 | 见 §4 分批建议，全部且唯一地归入 9 个可执行批次 + 2 个停放清单 |
| handling: spatial-adapt | 218 | 可在斜俯视场景里重写空间关系 |
| handling: screen-compat | 19 | 屏幕空间、与机位无关，沿用上游 UID |
| handling: needs-new-capability | 2 | 需要新的共享能力（本矩阵只发现 1 类，见 §2.2） |
| handling: not-spatial index-only | 5 | 天空/背景美术，斜俯视机位没有对应承载面，只保留横版卡片 |
| 上游 loop:true | 108 | 斜俯视卡片必须自带循环与无缝 wrap（C8） |
| anchor 含 multi-target | 2 | 需要有序多目标挂点（C9） |
| 证据深度 [R] / [C] / [P] | 42 / 42 / 160 | 见 §1.4 |

**Batch-1 的 21 条（新 UID 映射）**：

| # | 上游 UID | 新卡片 UID | 验证的共享能力 |
|---:|---|---|---|
| 1 | `pixelfx:moves/sword-combo` | `code-fx:oblique/sword-combo` | C5 + C4, C9 |
| 2 | `pixelfx:fire/campfire` | `code-fx:oblique/campfire` | C8 + C1, C2, C5 |
| 3 | `pixelfx:explosions/big-explosion` | `code-fx:oblique/big-explosion` | C2 + C1, C3 |
| 4 | `pixelfx:water/waterfall` | `code-fx:oblique/waterfall` | C2 + C1, C5, C8 |
| 5 | `pixelfx:ice/ice-spikes` | `code-fx:oblique/ice-spikes` | C1 + C2, C3 |
| 6 | `pixelfx:lightning/chain-lightning` | `code-fx:oblique/chain-lightning` | C9 + C2, C5, C3 |
| 7 | `pixelfx:scifi/laser-grid` | `code-fx:oblique/laser-grid` | C2 + C1, C5, C8 |
| 8 | `pixelfx:melee/uppercut` | `code-fx:oblique/uppercut` | C4 + C2, C5 |
| 9 | `pixelfx:impacts/heavy-landing` | `code-fx:oblique/heavy-landing` | C4 + C1, C5 |
| 10 | `pixelfx:projectiles/homing-missile` | `code-fx:oblique/homing-missile` | C2 + C3, C5, C1 |
| 11 | `pixelfx:spawn/disintegrate` | `code-fx:oblique/disintegrate` | C6 + C1, C4 |
| 12 | `pixelfx:arcane/arcane-beam` | `code-fx:oblique/arcane-beam` | C2 + C5, C3 |
| 13 | `pixelfx:holy/divine-shield` | `code-fx:oblique/divine-shield` | C4 + C2, C8 |
| 14 | `pixelfx:shadow/black-hole` | `code-fx:oblique/black-hole` | C3 + C2, C8 |
| 15 | `pixelfx:status/stunned` | `code-fx:oblique/stunned` | C4 + C2, C8 |
| 16 | `pixelfx:nature/root-snare` | `code-fx:oblique/root-snare` | C4 + C1, C2, C5 |
| 17 | `pixelfx:weather/rain` | `code-fx:oblique/rain` | C7 + C8, C1 |
| 18 | `pixelfx:ui/damage-number` | `code-fx:oblique/damage-number` | C10 + C7, C5 |
| 19 | `pixelfx:pickups/loot-beam` | `code-fx:oblique/loot-beam` | C2 + C1, C5, C8 |
| 20 | `pixelfx:transitions/iris` | （同 UID）`pixelfx:transitions/iris` | C7 |
| 21 | `pixelfx:critters/bat` | `code-fx:oblique/bat` | C3 + C2, C8 |

---

## 1. 方法与图例

### 1.1 证据基础（实际读了什么）

| 来源 | 路径 | 用途 |
|---|---|---|
| 上游清单 | `references/pixelfx/src/fx/index.js`（SHA `5294518c`） | 244 条 id、分类、顺序；本文件逐条对账 |
| 上游 meta | 逐模块动态 import 的 `meta`（`work/tmp/fx-meta.json`，200KB 临时产物） | name / duration / loop / fps / size / origin / bg / actor / tags / options |
| 源码逐条精读 | Batch-1 的 21 个模块（`arcane/arcane-beam.js`、`critters/bat.js`、`explosions/big-explosion.js`、`fire/campfire.js`、`holy/divine-shield.js`、`ice/ice-spikes.js`、`impacts/heavy-landing.js`、`lightning/chain-lightning.js`、`melee/uppercut.js`、`moves/sword-combo.js`、`nature/root-snare.js`、`pickups/loot-beam.js`、`projectiles/homing-missile.js`、`scifi/laser-grid.js`、`shadow/black-hole.js`、`spawn/disintegrate.js`、`status/stunned.js`、`ui/damage-number.js`、`water/waterfall.js`、`weather/rain.js`、`transitions/iris.js`），另加 `moves/fireball-throw.js`（基线样板已有） | 21 个分类各至少 1 个**逐行读源码**的代表；batch-1 条目为 `[R]` |
| 构成扫描（复用既有研究） | `work/composition/data/pixelfx-assets.json`（244 条：`category`/`features`/`subEffects`/`depth`，71 条 depth=source 人工复核） | 结构信号：form / act / drawBack / emitters / stages / moves cue；判定证据等级 `[C]` |
| 渲染几何 profile（本轮新增） | `work/tmp/profile-fx.mjs` → `work/tmp/fx-profile.json`：244 条每条约 9 个时间点用上游自带软件光栅器出帧，统计像素包围盒/覆盖率/相对 origin 的上下分布/帧间变化 | 区分「贴地形状 vs 高 z 竖向内容 vs 全屏内容」；辅助名称有歧义的条目 |
| 斜俯视契约 | `work/oblique/samples/README.md` §3（世界点/投影/layer/actor+relativeOrder）、`work/oblique/scene/README.md` §2（排序/挂点/贴身层） | 能力列（C1-C10）对应的实际接口 |
| Batch-1 开发契约 | `work/oblique/samples/BATCH1-CONTRACT.md`（§1 sample 模块、§2 ctx `resolveAnchor`/`characterPixels`、§3 `scene` 多目标/位移/道具、§4 `ground|world|screen` 层 + `replaceActor`、§7 loop 契约） | 本矩阵 C1-C10 在 batch-1 里的**落地接口**；§2.1 的「共享契约」列按此口径写 |
| 画廊视角接入 | `gallery/sources/oblique.mjs`、`gallery/manifest.json`（现有 3 条 oblique 卡片：heal-aoe / fireball-throw / afterimage-recall） | 新 UID 规则 `code-fx:oblique/<sampleId>`、`perspective:"oblique"` 与横版关联要求 |

**没做的事（保守声明）**：除 batch-1 的 21 条外，没有逐条重读 223 条的绘制细节；223 条的空间判断依据 = 上游 meta（duration/loop/bg/actor/tags/options）+ 既有构成扫描（结构、cue、drawBack）+ 本轮渲染 profile + 分类级代表性源码。名称/元数据无法区分的条目（如 `critters/eyeball` 是否悬空）按同分类代表的不变量归类，并在 notes 的 `[C]/[P]` 证据等级中标明。**本矩阵是分发/排期依据，不是逐像素复刻规格**；每个批次开工前仍需按 §4 的「首个候选」抽读源码确认。

### 1.2 列/取值定义

| 列 | 取值 | 含义 |
|---|---|---|
| upstream UID | `pixelfx:<分类>/<名字>` | 上游 `src/fx/index.js` 的 id，本文件唯一键 |
| name | 上游 `meta.name` | 英文展示名（画廊/原版播放器同名） |
| loop/duration | `loop 3s` / `once 1.81s` | 上游 `meta.loop`/`meta.duration`；loop 条目一律需要 C8 |
| spatial layers | `G` / `A` / `W` / `S` 组合 | **G**=地面平面形状（ground 层，需逐点投影）；**A**=离地高度/z 内容；**W**=按地面点参与世界深度排序的内容（角色/道具/飞行物/轨迹）；**S**=屏幕空间层（不投影、不排序）。例：`G+A+W` = 三层都有，`S+G` = 屏幕覆盖 + 地面接触。 |
| lifecycle/beats | 文字 | 关键节拍或循环方式；一次性特效的结束清空契约见 `samples/README` §3.4 |
| anchor needs | `none` / `feet` / `hand` / `hit` / `multi-target` / `prop` / `target-relative` / `screen-fixed`（可组合） | `prop`=特效自带的静物锚点（营火木柴、激光柱、宝箱、瀑布岩台）；`target-relative`=围绕受击者身体（前后层/身体像素）；`screen-fixed`=屏幕坐标锚定 |
| shared capability or reusable pattern | `C1`…`C10` + 次要能力 | 见 §2；一行为主能力 + 次要能力，便于按能力分批 |
| handling | spatial-adapt / screen-compat / needs-new-capability / not-spatial index-only | 见 §1.3 |
| status | batch-1 / pending | `batch-1`=本分支交付范围（21 条，其中 1 条 screen-compat）；`pending`=后续批次 |
| notes | 文字 + `[R]/[C]/[P] dispatch Gx` | 判据、可复用样板、证据等级、所属分发批次 |

### 1.3 handling 取值

- **spatial-adapt**：把上游的横版屏幕布局重写为「地面形状 + z 高度 + 世界深度 + 贴身前后层」；新 UID `code-fx:oblique/<sampleId>`，`referenceEffectId` 指回上游横版卡片。
- **screen-compat**：上游本身就是全屏/屏幕空间效果（transitions 全部、`impacts/impact-frame`、HUD 类 UI）。它与机位无关，斜俯视卡片可以直接播放同一上游渲染器，**保留原 UID**（batch-1 只验证 `transitions/iris` 一条；其余同策略待排期）。
- **needs-new-capability**：本矩阵只发现 1 类——水下体积/水下场景模式（`critters/fish-school` 驱动，`critters/jellyfish` 同需）。在陆地固定斜俯视机位下不需要它，故停放。
- **not-spatial index-only**：天空/背景美术（极光、云、神光、流星、日食）。斜俯视机位看的是地面，没有「天空面」可承载；只保留横版卡片与索引，不进入斜俯视画廊。

### 1.4 证据等级

- `[R]` **survey/逐条读源码**（42 条）：本轮任务中打开并读过该上游模块，或该条与已读模块**共享同一实现入口且已由本轮读取/grep 确认**（如 10 条 transitions 全部 import `transitions/_lib.js` 的 `screenMeta`，本轮读过该 lib 与 iris 全文）。Batch-1 的 21 条全部为 R，另有同分类代表与 transitions 簇。
- `[C]` **复用既有构成扫描的逐条人工复核**（42 条）：`work/composition/data/pixelfx-assets.json` 中 `depth:"source"`（上一轮 71 条人工复核，含 12 个 moves 与 54 条 overall 基线）；本轮未重读，但结构/节拍判断沿用其行号证据。
- `[P]` **元数据 + 构成扫描批量 + 渲染 profile 推断**（160 条）：读的是 `meta`、tags、composition features 与本轮像素 profile，未逐条读绘制细节；按同分类代表的不变量归类。

### 1.5 能力编号（§2 的列）

| 编号 | 能力 | 斜俯视口径 |
|---|---|---|
| C1 | ground layer (static/dynamic ground shapes) | ground 层 + groundPoint；形状逐点投影（BATCH1-CONTRACT §4） |
| C2 | air / height (z) | world 层 + z；绘制位置 project({x,y,z})，z 只抬高度（§4/§5） |
| C3 | world depth sorting | world 层按地面接触点投影 Y 与角色/石柱一起排序（§4） |
| C4 | actor-relative front/back layers | actor + relativeOrder(-1/+1) 钉角色当前深度槽（§4） |
| C5 | moving actors / extra targets / prop anchors | resolveAnchor 任意时刻可查（§2/§6）；scene.actors/props/caster.moveAt（§3） |
| C6 | character pixel dissolve / replace | characterPixels + replaceActor：宿主停止画该角色，由替换项绘其深度槽（§2/§4） |
| C7 | screen-space layer (iris / damage number / near rain) | layer:"screen"：world 之后按数组顺序绘制，不投影不排序（§4） |
| C8 | loop lifecycle + seam-free wrap | loop:true + frameAt 严格周期；跨两次周期 hash 相同、任何时刻非空（§1/§7） |
| C9 | multi-target ordered hits | scene.actors 额外目标 + 每人命中时刻固定锚点查询（§3/§6） |
| C10 | screen-fixed text | screen 层上的正立像素字（lib/pixel.mjs pixelText；不随投影缩放） |
| NEW-1 | underwater volume（新增，停放） | 水体区域 bounds + 水色/焦散/气泡层；陆地机位不需要 |

---

## 2. 能力矩阵（Batch-1 验证了什么）

### 2.1 十项共享能力：契约、Batch-1 证据、剩余依赖量

| 能力 | 共享契约/实现要点 | Batch-1 验证条目 | 全部/已交付/待分发 | 剩余批次的主要驱动（示例 UID） | 风险/注意 |
|---|---|---|---|---|---|
| C1 ground layer (static/dynamic ground shapes) | ground 层 + groundPoint；形状逐点投影（BATCH1-CONTRACT §4） | `ice-spikes` | 35 / 1 / 34 | fire/fire-ring、nature/earth-spike、water/ripples、ice/frost-nova、arcane/mana-burst | 地面形状必须逐点投影；禁止沿用上游压扁的侧视椭圆。大面积 wash 用整数像素 + 抖动。 |
| C2 air / height (z) | world 层 + z；绘制位置 project({x,y,z})，z 只抬高度（§4/§5） | `big-explosion`、`waterfall`、`laser-grid`、`homing-missile`、`arcane-beam`、`loot-beam` | 96 / 6 / 90 | holy/holy-pillar、projectiles/cannonball、lightning/ball-lightning、water/fountain、shadow/void-orb | z 只影响绘制高度，groundPoint 永远贴地；空中项也要有 groundPoint 才能排序。 |
| C3 world depth sorting | world 层按地面接触点投影 Y 与角色/石柱一起排序（§4） | `black-hole`、`bat` | 11 / 2 / 9 | critters/bird、projectiles/flare、shadow/necro-skulls、pickups/chest-open、nature/boulder | 同深度 tie-break、跨深度线的拆分（见 afterimage 刀光回归）同样适用于飞行物/碎屑。 |
| C4 actor-relative front/back layers | actor + relativeOrder(-1/+1) 钉角色当前深度槽（§4） | `uppercut`、`heavy-landing`、`divine-shield`、`stunned`、`root-snare` | 39 / 5 / 34 | melee/sword-slash、status/burning、holy/blessing、scifi/force-field、nature/leaf-storm | relativeOrder 必须按角色**当前**深度槽判定；宿主层方向不同时在集成层翻转符号。 |
| C5 moving actors / extra targets / prop anchors | resolveAnchor 任意时刻可查（§2/§6）；scene.actors/props/caster.moveAt（§3） | `sword-combo` | 8 / 1 / 7 | moves/pistol-shots、arcane/arcane-missiles、spawn/coin-drop、water/water-jet、lightning/tesla-coil | resolveAnchor 必须可查询任意时刻；已捕获锚点冻结，不能随之后移动漂移。 |
| C6 character pixel dissolve / replace | characterPixels + replaceActor：宿主停止画该角色，由替换项绘其深度槽（§2/§4） | `disintegrate` | 13 / 1 / 12 | spawn/shatter-death、arcane/blink-in、scifi/warp-in、ice/freeze、holy/resurrection | 需要宿主提供 pawn 像素/可见性回调；纯函数实现（frameAt 可跳帧）下不能依赖逐帧累积状态。 |
| C7 screen-space layer (iris / damage number / near rain) | layer:"screen"：world 之后按数组顺序绘制，不投影不排序（§4） | `rain`、`pixelfx:transitions/iris`（screen-compat） | 28 / 2 / 26 | weather/snow、transitions/blinds、ui/achievement、lightning/storm-cloud、weather/fog | BATCH1-CONTRACT §4 已定义 layer:"screen"；剩余是 scene/gallery 的接线与 screen-compat 的 perspective 标记。 |
| C8 loop lifecycle + seam-free wrap | loop:true + frameAt 严格周期；跨两次周期 hash 相同、任何时刻非空（§1/§7） | `campfire` | 104 / 9 / 95（主+次，C8 横切） | 所有 108 条 loop：fire/brazier、pickups/xp-orb、critters/slime、weather/snow | 所有随机位置必须是相位的封闭函数；场类噪声每循环平移整数个 tile。 |
| C9 multi-target ordered hits | scene.actors 额外目标 + 每人命中时刻固定锚点查询（§3/§6） | `chain-lightning` | 1 / 1 / 0 | moves/pistol-shots、melee/dagger-flurry、arcane/arcane-missiles | 每个目标的命中时刻独立；目标排序与命中顺序一致；地面 scorch 每目标独立排序。 |
| C10 screen-fixed text | screen 层上的正立像素字（lib/pixel.mjs pixelText；不随投影缩放） | `damage-number` | 5 / 1 / 4 | ui/crit-number、ui/level-up、explosions/cartoon-pow、scifi/scanner | 字形来自上游 MIT 字体（core/font.js，NOTICE 已有署名）；复制时要保留署名；文本不随投影缩放。 |

> 口径说明：「全部/已交付/待分发」按**主能力**统计（每条只计 1 个主能力；C8 loop/wrap 例外，按主+次横切统计，因为它是 108 条 loop 的共同前置条件）。次要能力另见逐行 `sec` 列。Batch-1 的 21 条覆盖全部 C1-C10（C7 由 iris/damage-number/rain 三条验证，含 screen-compat 与 screen-fixed 两种用法）。

### 2.2 需要新增的共享能力（仅 1 类，附驱动 UID）

1. **NEW-1 underwater volume / 水下场景模式**。驱动：`pixelfx:critters/fish-school`（鱼群在水体中游动、焦散/气泡影响整个画面），`pixelfx:critters/jellyfish` 同需。要求：水体体积/区域 bounds、整体水色与光线衰减、水下焦散与气泡层、游动个体在水体内 3D 定位。陆地固定斜俯视机位用不到；等出现水下场景需求时再立项（届时可复用 C1 地面层 + C2 z + C3 排序）。
2. **已排除的「伪新能力」**：HUD 类（血条/横幅/倒计时）看似需要新层，实际是 screen-compat（与机位无关，见 §4 的 G10）；天空美术（极光/云/神光/流星/日食）不新增能力而是 not-spatial（无承载面）。

### 2.3 Batch-1 能力覆盖核对（21 条 → 能力）

| 能力 | 主能力条目 | 次要覆盖（batch-1） | 结论 |
|---|---|---|---|
| C1 ground layer (static/dynamic ground shapes) | ice-spikes | campfire、big-explosion、waterfall、laser-grid、heavy-landing、homing-missile、disintegrate、root-snare、rain、loot-beam | ✅ 已由 Batch-1 验证 |
| C2 air / height (z) | big-explosion、waterfall、laser-grid、homing-missile、arcane-beam、loot-beam | campfire、ice-spikes、chain-lightning、uppercut、divine-shield、black-hole、stunned、root-snare、bat | ✅ 已由 Batch-1 验证 |
| C3 world depth sorting | black-hole、bat | big-explosion、ice-spikes、chain-lightning、homing-missile、arcane-beam | ✅ 已由 Batch-1 验证 |
| C4 actor-relative front/back layers | uppercut、heavy-landing、divine-shield、stunned、root-snare | sword-combo、disintegrate | ✅ 已由 Batch-1 验证 |
| C5 moving actors / extra targets / prop anchors | sword-combo | campfire、waterfall、chain-lightning、laser-grid、uppercut、heavy-landing、homing-missile、arcane-beam、root-snare、damage-number、loot-beam | ✅ 已由 Batch-1 验证 |
| C6 character pixel dissolve / replace | disintegrate | — | ✅ 已由 Batch-1 验证 |
| C7 screen-space layer (iris / damage number / near rain) | rain、iris(screen-compat) | damage-number | ✅ 已由 Batch-1 验证 |
| C8 loop lifecycle + seam-free wrap | campfire | waterfall、laser-grid、divine-shield、black-hole、stunned、rain、loot-beam、bat | ✅ 已由 Batch-1 验证 |
| C9 multi-target ordered hits | chain-lightning | sword-combo | ✅ 已由 Batch-1 验证 |
| C10 screen-fixed text | damage-number | — | ✅ 已由 Batch-1 验证 |

---

## 3. 全量逐条矩阵（244 条，按 21 分类）

> 列说明见 §1.2。notes 末尾 `[R/C/P]` 是证据等级，`dispatch Gx` 是 §4 的分批归属。

### moves（12）

| upstream UID | name | loop/duration | spatial layers | lifecycle/beats | anchor needs | shared capability or reusable pattern | handling | status | notes |
|---|---|---|---|---|---|---|---|---|---|
| `pixelfx:moves/arrow-shot` | Arrow shot | once 1.9s | A+W | once: wind-up, arrow flies 0.56-0.80s, hit spark 0.80, settle 1.9s | hand+hit | C2 air/z；sec: C3, C5 | spatial-adapt | pending | Projectile move: hand→target line with z arc; hit spark + target hit point; reuse fireball-throw sample pattern (capture hand@release, hit@impact). [R; dispatch G4] |
| `pixelfx:moves/dash-strike` | Dash strike | once 2.3s | G+A+W | once: dash forward + slash 0.16, crit hit 0.22, recover 2.3s | hand+hit | C5 anchors (moving actor/multi-target/prop)；sec: C4, C9 | spatial-adapt | pending | Moving caster: freeze launch/impact anchors per beat while the pawn translates; slash needs actor-relative front slot and the crit burst the target hit point. [R; dispatch G4] |
| `pixelfx:moves/earth-stomp` | Earth stomp | once 3.46s | G+A+W | once: stomp 0.06 → ground spikes wave out → crumble 3.46s | feet | C1 ground-shapes；sec: C2, C5 | spatial-adapt | pending | Ground wave from the caster's feet: frost-line-like advance on the ground plane + spikes with z; reuse ice-spikes ground-front pattern. [R; dispatch G4] |
| `pixelfx:moves/fireball-throw` | Fireball throw | once 6.81s | G+A+W | once: charge 0.08-0.95 → throw 0.95 → fly 0.46 → hit 1.41 → aftermath 6.81s | hand+hit+feet | C2 air/z；sec: C5, C3 | spatial-adapt | pending | Baseline prototype already exists: work/oblique/samples/fx/fireball-throw.mjs + gallery card oblique/fireball-throw (referenceEffectId pixelfx:moves/fireball-throw); reuse it as the canonical pattern for all projectile moves. [R; dispatch G4] |
| `pixelfx:moves/ground-pound` | Ground pound | once 3.82s | G+A+W | once: jump, slam 0.62, shockwave/debris 3.82s | feet | C1 ground-shapes；sec: C2, C5 | spatial-adapt | pending | Airborne caster (must lift the pawn z) then ground slam: ground ring/crack + radial debris; ground shape and debris must sort independently. [R; dispatch G4] |
| `pixelfx:moves/holy-smite` | Holy smite | once 2.8s | A+W | once: light column strike at 0 → burst → fade 2.8s | hit | C2 air/z；sec: C1 | spatial-adapt | pending | Vertical light strike on the target: z column + target hit point, ground glow at the foot. [R; dispatch G4] |
| `pixelfx:moves/ice-lance-throw` | Ice lance throw | once 4.34s | G+A+W | once: charge 0.06-0.8 → lance flight → snowflake burst at 1.14 → 4.34s | hand+hit | C2 air/z；sec: C5, C3 | spatial-adapt | pending | Same 3-cue structure as fireball-throw (charge/fly/burst); target burst is an air burst plus ground frost. [R; dispatch G4] |
| `pixelfx:moves/lightning-call` | Lightning call | once 3s | A+W | once: sky bolt lands at 0, branches, ground scorch 3s | hit | C2 air/z；sec: C1 | spatial-adapt | pending | Bolt from above the frame to the target: tall z line, ground impact scorch; the upper part may leave the design frame (host clips). [R; dispatch G4] |
| `pixelfx:moves/meteor-call` | Meteor call | once 6.43s | G+A+W | once: magic circle at 0 → meteor falls from 1.43 → ground blast 6.43s | feet+hit | C2 air/z；sec: C1, C3 | spatial-adapt | pending | Two anchors: ground magic circle at the caster (C1) and a high-z meteor falling onto the target (C2/C3); both are independent world items. [R; dispatch G4] |
| `pixelfx:moves/pistol-shots` | Pistol shots | once 2.6s | A | once: 3 shot cycles at 0.14/0.42/0.70 (muzzle+tracer+hit each), 2.6s | hand+hit | C5 anchors (moving actor/multi-target/prop)；sec: C9, C2 | spatial-adapt | pending | 9 cues over 3 cycles: muzzle flashes at the hand, tracers across, hit sparks at the target; needs ordered multi-hit capture (C9) and hand snapshots per shot. [R; dispatch G4] |
| `pixelfx:moves/rocket-launcher` | Rocket launcher | once 6.56s | A+W | once: muzzle 0.6 → rocket flight 0.56 → explosion 1.16 → 6.56s | hand+hit | C2 air/z；sec: C5, C3 | spatial-adapt | pending | Rocket arc with muzzle smoke and target blast; same structure as fireball-throw with a longer/heavier tail. [R; dispatch G4] |
| `pixelfx:moves/sword-combo` | Sword combo | once 2.98s | A+W | once: slash 0 → double 0.5 → cleave 1.04 (step +10 each) → finish 2.98s | hand+hit | C5 anchors (moving actor/multi-target/prop)；sec: C4, C9 | spatial-adapt | batch-1；sample `sword-combo` → `code-fx:oblique/sword-combo` | Batch-1 case: 3 cue choreography with forward steps — proves moving-actor anchor capture, per-beat hand/hit snapshots and actor-relative slash slots. New gallery UID code-fx:oblique/sword-combo. [R; dispatch G4] |

### fire（12）

| upstream UID | name | loop/duration | spatial layers | lifecycle/beats | anchor needs | shared capability or reusable pattern | handling | status | notes |
|---|---|---|---|---|---|---|---|---|---|
| `pixelfx:fire/brazier` | Brazier | loop 3s | G+A+W | loop; continuous emitter (particle lifetimes 0.3-3s); phase-wrapped seam | prop | C2 air/z；sec: C1, C5, C8 | spatial-adapt | pending | Static prop emitter (brazier/candle/torch/spirit wisp): prop anchor + z flames/smoke/embers + small ground light pool; loop seam must not pop. [C; dispatch G3] |
| `pixelfx:fire/campfire` | Campfire | loop 3s | G+A+W | loop 3s: 11 tongues + smoke/embers, crossed-log prop, warm ground pool | prop | C8 loop/wrap；sec: C1, C2, C5 | spatial-adapt | batch-1；sample `campfire` → `code-fx:oblique/campfire` | Batch-1 case: crossed-log prop (two world-anchored logs, X footprint) + height-scaled tongues + ground light; proves loop wrap for an ambient prop. New UID code-fx:oblique/campfire. [R; dispatch G3] |
| `pixelfx:fire/candle` | Candle | loop 4s | G+A+W | loop; continuous emitter (particle lifetimes 0.3-3s); phase-wrapped seam | prop | C2 air/z；sec: C1, C5, C8 | spatial-adapt | pending | Static prop emitter (brazier/candle/torch/spirit wisp): prop anchor + z flames/smoke/embers + small ground light pool; loop seam must not pop. [C; dispatch G3] |
| `pixelfx:fire/fire-breath` | Fire breath | loop 1.5s | A+W | loop; continuous emitter (particle lifetimes 0.3-3s); phase-wrapped seam | hand | C2 air/z；sec: C5, C8 | spatial-adapt | pending | Directional cone/stream from the hand or mouth: capture the hand anchor per frame, emit along facing in the ground plane with z spread; the flame sheet is one world item. [C; dispatch G4] |
| `pixelfx:fire/fire-ring` | Fire ring | once 3.9s | G+A+W | once: ring expands on the ground, fire rises at the rim 3.9s | feet | C1 ground-shapes；sec: C2, C4 | spatial-adapt | pending | Ground nova ring around the caster: identical to heal-aoe ring math; fire ring can be actor-relative front/back split when it crosses the body. [P; dispatch G2] |
| `pixelfx:fire/fire-tornado` | Fire tornado | loop 2s | G+A+W | loop; continuous emitter (particle lifetimes 0.3-3s); phase-wrapped seam | none | C2 air/z；sec: C1, C3, C8 | spatial-adapt | pending | Stationary fire vortex: ground ring + tall z funnel; the funnel is one world item, embers orbit inside it (depth order). [C; dispatch G3] |
| `pixelfx:fire/fireball` | Fireball | loop 1.2s | A+W | loop 1.2s; blob flicker, no travel (travel comes from the cue) | hand | C2 air/z；sec: C3, C8 | spatial-adapt | pending | Projectile body loop; in oblique it is a z-arc item supplied by a move (see moves/fireball-throw). [C; dispatch G4] |
| `pixelfx:fire/flame-pillar` | Flame pillar | once 5s | G+A+W | once: ground crack → column erupts → falls back (5s) | feet | C2 air/z；sec: C1 | spatial-adapt | pending | Ground eruption column: ground scorch ring + z column + falling embers. [P; dispatch G3] |
| `pixelfx:fire/flamethrower` | Flamethrower | loop 1.6s | A+W | loop; continuous emitter (particle lifetimes 0.3-3s); phase-wrapped seam | hand | C2 air/z；sec: C5, C8 | spatial-adapt | pending | Directional cone/stream from the hand or mouth: capture the hand anchor per frame, emit along facing in the ground plane with z spread; the flame sheet is one world item. [C; dispatch G4] |
| `pixelfx:fire/meteor` | Meteor | once 5s | A+W | once: burning rock falls, impacts, fire/debris settle 5s | hit | C2 air/z；sec: C1, C3 | spatial-adapt | pending | Falling projectile + ground impact; pair of z-arc item and ground blast (same pattern as moves/meteor-call). [P; dispatch G4] |
| `pixelfx:fire/spirit-flame` | Spirit flame | loop 3s | A+W | loop; continuous emitter (particle lifetimes 0.3-3s); phase-wrapped seam | prop | C2 air/z；sec: C5, C8 | spatial-adapt | pending | Floating spirit wisp: world item hovering at z; no ground contact except a faint light pool. [C; dispatch G3] |
| `pixelfx:fire/torch` | Torch | loop 2s | G+A+W | loop; continuous emitter (particle lifetimes 0.3-3s); phase-wrapped seam | prop | C2 air/z；sec: C1, C5, C8 | spatial-adapt | pending | Static prop emitter (brazier/candle/torch/spirit wisp): prop anchor + z flames/smoke/embers + small ground light pool; loop seam must not pop. [C; dispatch G3] |

### explosions（12）

| upstream UID | name | loop/duration | spatial layers | lifecycle/beats | anchor needs | shared capability or reusable pattern | handling | status | notes |
|---|---|---|---|---|---|---|---|---|---|
| `pixelfx:explosions/barrel-explosion` | Barrel explosion | once 5.2s | G+A+W | once; burst (flash + fire/smoke) then debris/scorch settle | hit | C2 air/z；sec: C1, C3 | spatial-adapt | pending | Ground blast at a fixed world point: ground scorch/ring/dust + z fireball/smoke/debris; drawBack/front split already tells which debris goes behind the actor. [C; dispatch G2] |
| `pixelfx:explosions/big-explosion` | Big explosion | once 7.2s | G+A+W | once 7.2s: white dome → 3 detonations 0/0.13/0.25 climbing → mushroom column, rocks, burning ground | hit | C2 air/z；sec: C1, C3 | spatial-adapt | batch-1；sample `big-explosion` → `code-fx:oblique/big-explosion` | Batch-1 case: the full layered family — ground dome/ring/dust pool, z fireball + 118px smoke column, rocks/brands in world depth, scorch decals left behind. New UID code-fx:oblique/big-explosion. [R; dispatch G2] |
| `pixelfx:explosions/cartoon-pow` | Cartoon POW | once 1.05s | A+W | once 1.05s: white flash → star + burst lines + falling letters | hit | C10 screen-fixed text；sec: C2 | spatial-adapt | pending | Comic POW lettering at the hit point: world-anchored but screen-fixed text (C10) + star/burst lines at z; same primitive as damage-number. [C; dispatch G2] |
| `pixelfx:explosions/dirt-explosion` | Dirt explosion | once 3.6s | G+A+W | once; burst (flash + fire/smoke) then debris/scorch settle | hit | C2 air/z；sec: C1, C3 | spatial-adapt | pending | Ground blast at a fixed world point: ground scorch/ring/dust + z fireball/smoke/debris; drawBack/front split already tells which debris goes behind the actor. [P; dispatch G2] |
| `pixelfx:explosions/firework-burst` | Firework burst | once 3.6s | A+W | once: rocket rises, burst at height 3.6-3.8s | hit | C2 air/z；sec: C3 | spatial-adapt | pending | Sky-authored celebration: re-anchor as a burst in the air above a world point (C2); if no world anchor is wanted in-game it is also a screen-overlay candidate. [P; dispatch G2] |
| `pixelfx:explosions/firework-rocket` | Firework rocket | once 3.8s | A+W | once: rocket rises, burst at height 3.6-3.8s | hit | C2 air/z；sec: C3 | spatial-adapt | pending | Sky-authored celebration: re-anchor as a burst in the air above a world point (C2); if no world anchor is wanted in-game it is also a screen-overlay candidate. [P; dispatch G2] |
| `pixelfx:explosions/grenade` | Grenade | once 4.2s | A+W | once: toss arc, bounce, fuse, blast 4.2s | hit | C2 air/z；sec: C3, C1 | spatial-adapt | pending | Travelling object with z arc + ground blast; reuse projectile path + ground blast patterns. [P; dispatch G2] |
| `pixelfx:explosions/implosion` | Implosion | once 1.65s | A+W | once; burst (flash + fire/smoke) then debris/scorch settle | hit | C2 air/z；sec: C3 | spatial-adapt | pending | Radial energy burst in air: spherical rings/debris; needs z and a small ground light pool (no ground deformation). [P; dispatch G2] |
| `pixelfx:explosions/nuke` | Nuke | once 9s | G+A+W | once 9s: flash, mushroom column, wide dust/grit waves, fires left | hit | C2 air/z；sec: C1, C3 | spatial-adapt | pending | Largest layered blast: wide ground dust fronts (C1) + very tall z column; the ground waves expand in the plane, not as side-view x-lines. [P; dispatch G2] |
| `pixelfx:explosions/plasma-explosion` | Plasma explosion | once 1.7s | A+W | once; burst (flash + fire/smoke) then debris/scorch settle | hit | C2 air/z；sec: C3 | spatial-adapt | pending | Radial energy burst in air: spherical rings/debris; needs z and a small ground light pool (no ground deformation). [P; dispatch G2] |
| `pixelfx:explosions/small-explosion` | Explosion | once 5.4s | G+A+W | once; burst (flash + fire/smoke) then debris/scorch settle | hit | C2 air/z；sec: C1, C3 | spatial-adapt | pending | Ground blast at a fixed world point: ground scorch/ring/dust + z fireball/smoke/debris; drawBack/front split already tells which debris goes behind the actor. [P; dispatch G2] |
| `pixelfx:explosions/smoke-bomb` | Smoke bomb | once 5s | G+A+W | once: smoke cloud blooms and disperses 5s | hit | C1 ground-shapes；sec: C2, C3 | spatial-adapt | pending | Ground smoke volume: puffs at z with a wide ground footprint; mostly depth sorting, little height. [P; dispatch G2] |

### water（12）

| upstream UID | name | loop/duration | spatial layers | lifecycle/beats | anchor needs | shared capability or reusable pattern | handling | status | notes |
|---|---|---|---|---|---|---|---|---|---|
| `pixelfx:water/bubbles` | Bubbles | loop 4s | G+A | loop 4s: vent bubbles rise from the seabed | prop | C2 air/z；sec: C5, C8 | spatial-adapt | pending | Underwater vent prop: a fixed vent at a ground point, bubbles rising in z; reads in a water area without the underwater volume (see parked fish/jellyfish). [P; dispatch G3] |
| `pixelfx:water/drip` | Drip | loop 1.6s | G+A | loop 1.6s: drips fall from above, puddle ripples | none | C2 air/z；sec: C1, C8 | spatial-adapt | pending | Drip from an off-screen ceiling/rock: drop starts at high z, lands on a ground puddle; source is above the design frame. [P; dispatch G3] |
| `pixelfx:water/fountain` | Fountain | loop 2s | G+A+W | loop 2s: prop basin + upward jet + falling droplets | prop | C2 air/z；sec: C1, C5, C8 | spatial-adapt | pending | Properte fountain: basin (ground disc) + z jet; droplets land back into the basin. [P; dispatch G3] |
| `pixelfx:water/geyser` | Geyser | once 5s | G+A | once 5s: ground opens, column erupts, steam settles | feet | C2 air/z；sec: C1 | spatial-adapt | pending | Ground eruption column at a world point; ground ring + tall z column + falling droplets. [P; dispatch G3] |
| `pixelfx:water/rain-splash` | Rain splash | loop 2.4s | G+A | loop 2.4s: drops hit puddles, crown splashes, ripples | none | C1 ground-shapes；sec: C7, C8 | spatial-adapt | pending | Water-surface impacts across an area: ground-plane splash crowns + rings; pairs with weather/rain (batch-1) as the near-ground part. [P; dispatch G2] |
| `pixelfx:water/ripples` | Ripples | loop 2s | G | loop 2s: overlapping rings on a water surface | none | C1 ground-shapes；sec: C8 | spatial-adapt | pending | Best-fit ground-plane case: concentric rings on a surface; draw projected rings instead of squashed side-view ellipses. [P; dispatch G2] |
| `pixelfx:water/splash` | Splash | once 2.5s | G+A | once 2.5s: impact splash, droplets, foam residue | hit | C1 ground-shapes；sec: C2 | spatial-adapt | pending | Liquid impact at a world point: ground wet patch + z droplets. [P; dispatch G2] |
| `pixelfx:water/water-jet` | Water jet | loop 1s | A | loop 1s: directional jet/spray along the hand axis | hand | C2 air/z；sec: C5, C8 | spatial-adapt | pending | Directional jet (hose): emit from a hand/prop anchor along facing, with gravity droplets onto the ground. [C; dispatch G3] |
| `pixelfx:water/water-orb` | Water orb | loop 3s | A+W | loop 3s: floating orb with orbiting droplets | prop | C2 air/z；sec: C5, C8 | spatial-adapt | pending | Floating orb prop at z; orbit droplets need depth order. [P; dispatch G3] |
| `pixelfx:water/waterfall` | Waterfall | loop 2s | G+A+W | loop 2s: sheet falls from the outcrop, foam churns, spray/mist, rings on the pool | prop | C2 air/z；sec: C1, C5, C8 | spatial-adapt | batch-1；sample `waterfall` → `code-fx:oblique/waterfall` | Batch-1 case: fixed prop (rock outcrop) holds the drop lip; water falls in z (sheet lanes), lands in a ground-plane pool with rings/mist. Proves prop anchors + vertical sheet + loop wrap. New UID code-fx:oblique/waterfall. [R; dispatch G2] |
| `pixelfx:water/wave-crash` | Wave crash | once 3.2s | G+A+W | once 3.2s: wave front advances, crashes, foam/spray | feet | C1 ground-shapes；sec: C2 | spatial-adapt | pending | Advancing water front: a moving ground-plane line/band + z foam crest; do not reuse the side-view surf silhouette. [P; dispatch G2] |
| `pixelfx:water/whirlpool` | Whirlpool | loop 3s | G | loop 3s: spiral bands + foam streams | none | C1 ground-shapes；sec: C8 | spatial-adapt | pending | Upstream tags include top-down: a vortex field is already authored in a plane, so it is the closest thing to a direct oblique ground reuse (project/scale only). [C; dispatch G2] |

### ice（10）

| upstream UID | name | loop/duration | spatial layers | lifecycle/beats | anchor needs | shared capability or reusable pattern | handling | status | notes |
|---|---|---|---|---|---|---|---|---|---|
| `pixelfx:ice/blizzard-vortex` | Blizzard vortex | loop 2s | G+A | loop 2s: snow tornado + ground whiteout | none | C2 air/z；sec: C1, C8 | spatial-adapt | pending | Vortex column with a ground footprint: ground cold wash + tall z swirl. [P; dispatch G2] |
| `pixelfx:ice/freeze` | Freeze | once 4s | A+W | once 4s: ice creeps up the body, seals, cracks and breaks | target-relative | C4 actor-relative layers；sec: C6, C8 | spatial-adapt | pending | Encases the target: ice block around the body needs front/back split around the sprite plus body alpha handling (actor stays visible through the transparent block). [P; dispatch G6] |
| `pixelfx:ice/frost-breath` | Frost breath | loop 1.2s | A | loop 1.2s: directional cone of frost | hand | C2 air/z；sec: C5, C8 | spatial-adapt | pending | Directional cone from the mouth/hand along facing; z spread plus ground frost line. [P; dispatch G3] |
| `pixelfx:ice/frost-nova` | Frost nova | once 3.4s | G+A | once 3.4s: nova ring + snowflakes + crystals hold and melt | feet | C1 ground-shapes；sec: C2 | spatial-adapt | pending | Ground nova around the caster (direct heal-aoe pattern): ring radius is a time function, crystals rise at swept ground points. [C; dispatch G2] |
| `pixelfx:ice/ice-crystal` | Ice crystal | loop 3s | A+W | loop 3s: floating crystal with glints | prop | C2 air/z；sec: C5, C8 | spatial-adapt | pending | Floating pickup/prop crystal: world item at z with a small ground light. [C; dispatch G3] |
| `pixelfx:ice/ice-lance` | Ice lance | loop 0.8s | A+W | loop 0.8s: lance body + cold motes (travel supplied by the cue) | hand | C2 air/z；sec: C3, C8 | spatial-adapt | pending | Projectile body: z-arc item flown by a move (see moves/ice-lance-throw). [C; dispatch G4] |
| `pixelfx:ice/ice-shatter` | Ice shatter | once 2.8s | A+W | once: burst and falling shards/flakes | hit | C2 air/z；sec: C3 | spatial-adapt | pending | Small air burst of shards/flakes at a hit point; mostly z spread + depth order, small ground frost. [P; dispatch G2] |
| `pixelfx:ice/ice-spikes` | Ice spikes | once 3s | G+A+W | once 3s: frost line races to reach 0.04-0.48, clusters burst in a rising wave, flash 1.36, shatter 1.42, melt 1.75+ | feet | C1 ground-shapes；sec: C2, C3 | spatial-adapt | batch-1；sample `ice-spikes` → `code-fx:oblique/ice-spikes` | Batch-1 case: ground front (frost line + crack crust) advances along the ground plane; blades rise in z at world stations; shatter panes/shards need depth order. New UID code-fx:oblique/ice-spikes. [R; dispatch G2] |
| `pixelfx:ice/icicle-fall` | Icicle fall | once 2.6s | A | once 2.6s: icicles form above, fall, shatter on the ground | hit | C2 air/z；sec: C1 | spatial-adapt | pending | Sources are above the frame: spikes spawn at high z, fall onto a ground target, shatter — vertical z column only. [P; dispatch G3] |
| `pixelfx:ice/snowflake-burst` | Snowflake burst | once 3.2s | A+W | once: burst and falling shards/flakes | hit | C2 air/z；sec: C3 | spatial-adapt | pending | Small air burst of shards/flakes at a hit point; mostly z spread + depth order, small ground frost. [P; dispatch G2] |

### lightning（11）

| upstream UID | name | loop/duration | spatial layers | lifecycle/beats | anchor needs | shared capability or reusable pattern | handling | status | notes |
|---|---|---|---|---|---|---|---|---|---|
| `pixelfx:lightning/ball-lightning` | Ball lightning | loop 4s | A+W | loop 4s: hovering ball, trails and discharges | none | C2 air/z；sec: C8 | spatial-adapt | pending | Hovering ball at z: one world item; discharge arcs stay in the item's depth slot. [C; dispatch G3] |
| `pixelfx:lightning/chain-lightning` | Chain lightning | once 1.8s | G+A+W | once 1.8s: wind 0.12, three ordered hops on(i)=0.17/0.24/0.31, hold to 0.78, break 0.94, ash 1.8 | hand+multi-target | C9 multi-target hits；sec: C2, C5, C3 | spatial-adapt | batch-1；sample `chain-lightning` → `code-fx:oblique/chain-lightning` | Batch-1 case: proves ordered multi-target capture — hand→t1→t2→t3 with per-target hit flash, crawling arcs and a ground scorch under each target; every target is an independent world/anchor. New UID code-fx:oblique/chain-lightning. [R; dispatch G4] |
| `pixelfx:lightning/charge-up` | Charge up | once 2.7s | A+W | once 2.7s: charge sucks light in, release burst | target-relative | C4 actor-relative layers；sec: C2 | spatial-adapt | pending | Actor charge aura: streaks converge on the body from all around at hand/chest height (z), front/back split around the sprite. [P; dispatch G6] |
| `pixelfx:lightning/electrified` | Electrified | loop 2s | A+W | loop 2s: arcs crawl over the body + ground zaps | target-relative | C4 actor-relative layers；sec: C2, C8 | spatial-adapt | pending | Status arcs hugging the actor silhouette: sample the host pawn's body pixels to seed arc endpoints; back/front split. [P; dispatch G6] |
| `pixelfx:lightning/lightning-strike` | Lightning strike | once 3s | A+W | once 3s: sky bolt, branches, ground scorch, thunder rings | hit | C2 air/z；sec: C1 | spatial-adapt | pending | Full-height bolt to a ground point: a tall z path with ground impact; the bolt top leaves the design frame. [P; dispatch G2] |
| `pixelfx:lightning/plasma-ball` | Plasma ball | loop 3s | A+W | loop; continuous emitter (particle lifetimes 0.3-3s); phase-wrapped seam | prop | C2 air/z；sec: C5, C8 | spatial-adapt | pending | Machine prop with electric arcs: fixed prop anchor + z arc strands; tesla coil/jacobs ladder read as world props, not screen overlays. [C; dispatch G3] |
| `pixelfx:lightning/spark-arc` | Spark arc | loop 2s | A+W | loop; continuous emitter (particle lifetimes 0.3-3s); phase-wrapped seam | prop | C2 air/z；sec: C5, C8 | spatial-adapt | pending | Machine prop with electric arcs: fixed prop anchor + z arc strands; tesla coil/jacobs ladder read as world props, not screen overlays. [C; dispatch G3] |
| `pixelfx:lightning/storm-cloud` | Storm cloud | loop 3s | S+A | loop 3s: cloud, rain, flash and bolts, one bolt per cycle | screen-fixed | C7 screen layer；sec: C2, C8 | spatial-adapt | pending | Localized storm: screen-space weather overlay (rain/flash) plus world bolts striking ground points; reuse rain (batch-1) screen layer and C2 bolts. [C; dispatch G9] |
| `pixelfx:lightning/tesla-coil` | Tesla coil | loop 2.4s | A+W | loop; continuous emitter (particle lifetimes 0.3-3s); phase-wrapped seam | prop | C2 air/z；sec: C5, C8 | spatial-adapt | pending | Machine prop with electric arcs: fixed prop anchor + z arc strands; tesla coil/jacobs ladder read as world props, not screen overlays. [C; dispatch G3] |
| `pixelfx:lightning/thunderclap` | Thunderclap | once 1.9s | G+A | once 1.9s: clap flash, ring shockwave, arcs crawl outward | feet | C1 ground-shapes；sec: C2, C4 | spatial-adapt | pending | Ground shockwave from the caster's feet: projected ring + arcs on the ground; split around the body if it crosses it. [P; dispatch G2] |
| `pixelfx:lightning/zap-hit` | Zap hit | once 0.9s | A | once; single hit burst then quick decay | hit | C2 air/z；sec: C4 | spatial-adapt | pending | Small hit arc at a target/hit point; a screen-facing arc quad at z (billboard) with depth drop into the actor. [P; dispatch G2] |

### scifi（12）

| upstream UID | name | loop/duration | spatial layers | lifecycle/beats | anchor needs | shared capability or reusable pattern | handling | status | notes |
|---|---|---|---|---|---|---|---|---|---|
| `pixelfx:scifi/emp-blast` | EMP blast | once 3.2s | G+A | once 3.2s: pulse ring expands, glitch band, arcs | feet | C1 ground-shapes；sec: C2 | spatial-adapt | pending | Ground EMP pulse: expanding projected ring + short z arcs; no terrain deformation. [P; dispatch G2] |
| `pixelfx:scifi/energy-core` | Energy core | loop 2.4s | A+W | loop; continuous emitter (particle lifetimes 0.3-3s); phase-wrapped seam | prop | C2 air/z；sec: C5, C8 | spatial-adapt | pending | Reactor orb prop: hovering z orb + ground light + orbiting motes in depth order. [P; dispatch G3] |
| `pixelfx:scifi/force-field` | Force field | loop 2.4s | A+W | loop; continuous aura/overlay around the actor | target-relative | C4 actor-relative layers；sec: C2, C8 | spatial-adapt | pending | Dome/hex barrier around the actor: back half behind the sprite, front half in front (relativeOrder ±1); same net as divine-shield. [P; dispatch G2] |
| `pixelfx:scifi/glitch` | Glitch | loop 2.4s | A+W | loop 2.4s: bursts tear/RGB-split the body | target-relative | C6 body-pixel replace；sec: C4 | spatial-adapt | pending | Actor pixel corruption: upstream hides the stock actor (actorAlpha=0) and slices its bitmap; needs host pawn pixel access by row (same primitive as C6). [C; dispatch G6] |
| `pixelfx:scifi/hologram` | Hologram | loop 4s | A+W | loop; continuous emitter (particle lifetimes 0.3-3s); phase-wrapped seam | prop | C2 air/z；sec: C5, C8 | spatial-adapt | pending | Projector prop + floating wireframe display above it: ground projector footprint + z billboard display. [C; dispatch G3] |
| `pixelfx:scifi/jetpack` | Jetpack | loop 2s | A+W | loop; continuous emitter (particle lifetimes 0.3-3s); phase-wrapped seam | hand | C2 air/z；sec: C5, C8 | spatial-adapt | pending | Thruster flames attached to the pawn's back/feet: capture a body anchor per frame, emit downward z jets; behind the actor by default (relativeOrder -1). [C; dispatch G3] |
| `pixelfx:scifi/laser-grid` | Laser grid | loop 3s | G+A+W | loop 3s: three beams slide/scissor at heights -14/-31/-48 between two posts; sweepers sweep the floor; scorch trail | prop | C2 air/z；sec: C1, C5, C8 | spatial-adapt | batch-1；sample `laser-grid` → `code-fx:oblique/laser-grid` | Batch-1 case: two steel posts are props; beams are world lines at z between them (not ground lines); floor sweepers are ground-plane scorch + sparks. Proves prop anchors + height + ground sweep + loop wrap. New UID code-fx:oblique/laser-grid. [R; dispatch G2] |
| `pixelfx:scifi/scanner` | Scanner | loop 3.2s | A+W | loop 3.2s: brackets lock, scan line sweeps, readout panel | target-relative | C10 screen-fixed text；sec: C4, C3 | spatial-adapt | pending | Target-anchored scan HUD: bracket/panel are screen-fixed text/graphics around a world point (C10 + C4); scan line is a z sweep. No ground content. [C; dispatch G3] |
| `pixelfx:scifi/teleporter-pad` | Teleporter pad | loop 2.4s | G+A | loop; continuous emitter (particle lifetimes 0.3-3s); phase-wrapped seam | prop | C1 ground-shapes；sec: C2, C8 | spatial-adapt | pending | Ground pad (C1) + beam/glow column (C2): a good simple ground-layer loop case. [P; dispatch G3] |
| `pixelfx:scifi/tractor-beam` | Tractor beam | loop 3s | G+A | loop; continuous emitter (particle lifetimes 0.3-3s); phase-wrapped seam | prop | C2 air/z；sec: C1, C8 | spatial-adapt | pending | Vertical beam from a ground emitter lifting debris: ground footprint + z beam, debris in depth order. [P; dispatch G3] |
| `pixelfx:scifi/warp-in` | Warp in | once 3s | G+A | once: beam collapses/expands, actor appears/disappears | feet | C6 body-pixel replace；sec: C2 | spatial-adapt | pending | Teleport arrival/departure: body replace + vertical beam at the feet; actorAlpha drives visibility (C6/C4). [P; dispatch G6] |
| `pixelfx:scifi/warp-out` | Warp out | once 2.6s | G+A | once: beam collapses/expands, actor appears/disappears | feet | C6 body-pixel replace；sec: C2 | spatial-adapt | pending | Teleport arrival/departure: body replace + vertical beam at the feet; actorAlpha drives visibility (C6/C4). [P; dispatch G6] |

### melee（12）

| upstream UID | name | loop/duration | spatial layers | lifecycle/beats | anchor needs | shared capability or reusable pattern | handling | status | notes |
|---|---|---|---|---|---|---|---|---|---|
| `pixelfx:melee/claw-swipe` | Claw swipe | once 0.9s | A+W | once ~0.75-2.1s: wind-up, dash arc, hit, recover | hand+hit | C4 actor-relative layers；sec: C5 | spatial-adapt | pending | Single-arc slash weapon move: author the arc in the ground plane around the hand (projected crescent), split by current actor depth into relativeOrder -1/+1; impact at the target hit point. [P; dispatch G5] |
| `pixelfx:melee/dagger-flurry` | Dagger flurry | once 0.95s | A+W | once 0.95s: 5 fast flurries + hit stop | hand+hit | C4 actor-relative layers；sec: C9, C5 | spatial-adapt | pending | Flurry of short arcs: several actor-relative slash items in quick succession (multi-hit order within one target). [P; dispatch G5] |
| `pixelfx:melee/double-slash` | Double slash | once 0.8s | A+W | once ~0.75-2.1s: wind-up, dash arc, hit, recover | hand+hit | C4 actor-relative layers；sec: C5 | spatial-adapt | pending | Single-arc slash weapon move: author the arc in the ground plane around the hand (projected crescent), split by current actor depth into relativeOrder -1/+1; impact at the target hit point. [P; dispatch G5] |
| `pixelfx:melee/hammer-smash` | Hammer smash | once 2s | G+A+W | once 1.9-2s: overhead arc, ground impact, debris/shockwave | hand+hit+feet | C4 actor-relative layers；sec: C1, C2 | spatial-adapt | pending | Heavy overhead strike: big actor-relative arc + ground crack/shockwave where it lands (feet anchor), debris in world depth. [P; dispatch G5] |
| `pixelfx:melee/heavy-cleave` | Heavy cleave | once 1.9s | G+A+W | once 1.9-2s: overhead arc, ground impact, debris/shockwave | hand+hit+feet | C4 actor-relative layers；sec: C1, C2 | spatial-adapt | pending | Heavy overhead strike: big actor-relative arc + ground crack/shockwave where it lands (feet anchor), debris in world depth. [P; dispatch G5] |
| `pixelfx:melee/scythe-reap` | Scythe reap | once 2.1s | A+W | once ~0.75-2.1s: wind-up, dash arc, hit, recover | hand+hit | C4 actor-relative layers；sec: C5 | spatial-adapt | pending | Single-arc slash weapon move: author the arc in the ground plane around the hand (projected crescent), split by current actor depth into relativeOrder -1/+1; impact at the target hit point. [P; dispatch G5] |
| `pixelfx:melee/spear-sweep` | Spear sweep | once 1.5s | G+A+W | once 1.5s: low 360 sweep with dust | hand+feet | C4 actor-relative layers；sec: C1 | spatial-adapt | pending | Low sweep: arc near the ground plane + dust ring; split front/back where it passes the legs. [P; dispatch G5] |
| `pixelfx:melee/spin-slash` | Spin slash | once 0.8s | A+W | once 0.8s: full 360 spin arc around the actor | hand | C4 actor-relative layers；sec: C5 | spatial-adapt | pending | 360 arc: the ring must be depth-split at the actor's ground point (front half +1, far half -1) so the blade passes behind then in front. [P; dispatch G5] |
| `pixelfx:melee/sword-slash` | Sword slash | once 0.75s | A+W | once ~0.75-2.1s: wind-up, dash arc, hit, recover | hand+hit | C4 actor-relative layers；sec: C5 | spatial-adapt | pending | Single-arc slash weapon move: author the arc in the ground plane around the hand (projected crescent), split by current actor depth into relativeOrder -1/+1; impact at the target hit point. [C; dispatch G5] |
| `pixelfx:melee/thrust` | Thrust | once 0.75s | A+W | once ~0.75-2.1s: wind-up, dash arc, hit, recover | hand+hit | C4 actor-relative layers；sec: C5 | spatial-adapt | pending | Single-arc slash weapon move: author the arc in the ground plane around the hand (projected crescent), split by current actor depth into relativeOrder -1/+1; impact at the target hit point. [P; dispatch G5] |
| `pixelfx:melee/uppercut` | Uppercut | once 0.85s | A+W | once 0.85s: fist rises from the floor, crescent sweeps past the face, comic star at the top, sparks | hand+hit | C4 actor-relative layers；sec: C2, C5 | spatial-adapt | batch-1；sample `uppercut` → `code-fx:oblique/uppercut` | Batch-1 case: crescent rises in z from the floor past the body (needs front/back against the sprite) and ends in a comic impact star at the top; the star is a screen-facing billboard at z. New UID code-fx:oblique/uppercut. [R; dispatch G5] |
| `pixelfx:melee/whip-crack` | Whip crack | once 0.85s | A+W | once ~0.75-2.1s: wind-up, dash arc, hit, recover | hand+hit | C4 actor-relative layers；sec: C5 | spatial-adapt | pending | Single-arc slash weapon move: author the arc in the ground plane around the hand (projected crescent), split by current actor depth into relativeOrder -1/+1; impact at the target hit point. [P; dispatch G5] |

### impacts（11）

| upstream UID | name | loop/duration | spatial layers | lifecycle/beats | anchor needs | shared capability or reusable pattern | handling | status | notes |
|---|---|---|---|---|---|---|---|---|---|
| `pixelfx:impacts/blunt-hit` | Blunt hit | once 0.9s | A+W | once; single hit burst then quick decay | hit | C2 air/z；sec: C3 | spatial-adapt | pending | Hit-point burst: sparks/rings/star at the hit anchor in z, tiny ground dust; one world item at the hit point, no actor-relative layer needed. [P; dispatch G5] |
| `pixelfx:impacts/bullet-impact` | Bullet impact | once 1.4s | A+W | once; single hit burst then quick decay | hit | C2 air/z；sec: C3 | spatial-adapt | pending | Hit-point burst: sparks/rings/star at the hit anchor in z, tiny ground dust; one world item at the hit point, no actor-relative layer needed. [P; dispatch G5] |
| `pixelfx:impacts/crit-hit` | Critical hit | once 0.9s | A+W | once; single hit burst then quick decay | hit | C2 air/z；sec: C3 | spatial-adapt | pending | Hit-point burst: sparks/rings/star at the hit anchor in z, tiny ground dust; one world item at the hit point, no actor-relative layer needed. [P; dispatch G5] |
| `pixelfx:impacts/ground-slam` | Ground slam | once 3.2s | G+A+W | once 3.2s: slam, ground crack/shockwave, rocks | feet | C1 ground-shapes；sec: C2, C3 | spatial-adapt | pending | Ground slam at a point: projected crack/ring + z debris; the heavy-landing reference is one step up from this. [P; dispatch G2] |
| `pixelfx:impacts/heavy-landing` | Heavy landing | once 1.6s | G+A+W | once 1.6s: character lands at 0, floor dents/cracks, two dust rings roll out one after the other, pebbles hop | feet | C4 actor-relative layers；sec: C1, C5 | spatial-adapt | batch-1；sample `heavy-landing` → `code-fx:oblique/heavy-landing` | Batch-1 case: the cleanest actor-relative proof — the far halves of the two dust rings go behind the landing character (relativeOrder -1), near halves and pebbles in front (+1); dent/cracks are ground-plane. New UID code-fx:oblique/heavy-landing. [R; dispatch G5] |
| `pixelfx:impacts/hit-flash` | Hit flash | once 0.5s | S+W | once 0.5s: white/red flash and outline on the body | target-relative | C6 body-pixel replace；sec: C4 | spatial-adapt | pending | Body flash/recolor: the actor's own pixels are replaced for a few frames; needs pawn pixel access + additive flash, not a world item. [C; dispatch G6] |
| `pixelfx:impacts/hit-spark` | Hit spark | once 0.5s | A+W | once; single hit burst then quick decay | hit | C2 air/z；sec: C3 | spatial-adapt | pending | Hit-point burst: sparks/rings/star at the hit anchor in z, tiny ground dust; one world item at the hit point, no actor-relative layer needed. [P; dispatch G5] |
| `pixelfx:impacts/impact-frame` | Impact frame | once 0.3s | S | once 0.3s: 2 white frames, 2 inverted, 4 speed-line frames (8-frame ladder) | screen-fixed | C7 screen layer | screen-compat | pending | Full-frame anime impact (320x180, bg black, render profile cover=1.0): entirely camera-agnostic — release as same-UID screen-compat like transitions; no oblique re-authoring. [R; dispatch G10] |
| `pixelfx:impacts/parry` | Parry | once 1s | A+W | once; single hit burst then quick decay | hit | C2 air/z；sec: C3 | spatial-adapt | pending | Hit-point burst: sparks/rings/star at the hit anchor in z, tiny ground dust; one world item at the hit point, no actor-relative layer needed. [P; dispatch G5] |
| `pixelfx:impacts/ricochet` | Ricochet | once 1.1s | A+W | once 1.1s: bullet ricochets off a surface, sparks + tracer | hit | C2 air/z；sec: C3 | spatial-adapt | pending | Bounce path + sparks: short world-space bounced line at z; mostly the same as projectiles/arrow with a hit anchor. [P; dispatch G5] |
| `pixelfx:impacts/shield-block` | Shield block | once 1.1s | A+W | once 1.1s: barrier ripple absorbs a hit at the front | target-relative | C4 actor-relative layers；sec: C2 | spatial-adapt | pending | Barrier in front of the actor: a partial dome at z, front layer only, hit point drives the ripple center. [P; dispatch G5] |

### projectiles（13）

| upstream UID | name | loop/duration | spatial layers | lifecycle/beats | anchor needs | shared capability or reusable pattern | handling | status | notes |
|---|---|---|---|---|---|---|---|---|---|
| `pixelfx:projectiles/arrow` | Arrow | loop 0.6s | A+W | loop ~0.5-0.8s: projectile body + trail (travel supplied by a move) | hand+hit | C2 air/z；sec: C3, C8 | spatial-adapt | pending | Projectile body loop: draw the body as a screen-facing sprite at project(groundPoint@z), trail along the ground-projected path; flight is supplied by moves/cues. [C; dispatch G4] |
| `pixelfx:projectiles/bullet-tracer` | Bullet tracer | loop 0.6s | A+W | loop ~0.5-0.8s: projectile body + trail (travel supplied by a move) | hand+hit | C2 air/z；sec: C3, C8 | spatial-adapt | pending | Projectile body loop: draw the body as a screen-facing sprite at project(groundPoint@z), trail along the ground-projected path; flight is supplied by moves/cues. [C; dispatch G4] |
| `pixelfx:projectiles/cannonball` | Cannon shot | once 3.8s | A+W | once 3.8s: cannon flash, heavy ball arcs, impact | hand+hit | C2 air/z；sec: C3, C1 | spatial-adapt | pending | Heavy projectile with a tall z arc and ground impact; same flight primitive as fireball-throw with more mass. [P; dispatch G4] |
| `pixelfx:projectiles/energy-disc` | Energy disc | loop 0.5s | A+W | loop ~0.5-0.8s: projectile body + trail (travel supplied by a move) | hand+hit | C2 air/z；sec: C3, C8 | spatial-adapt | pending | Projectile body loop: draw the body as a screen-facing sprite at project(groundPoint@z), trail along the ground-projected path; flight is supplied by moves/cues. [C; dispatch G4] |
| `pixelfx:projectiles/flare` | Signal flare | once 5s | A+W | once 5s: flare launches high, hangs, drifts down | hand | C2 air/z；sec: C3, C8 | spatial-adapt | pending | Signal flare: mostly vertical z travel with a burning trail; drawn as a world item above the ground point. [P; dispatch G4] |
| `pixelfx:projectiles/homing-missile` | Homing missile | once 3.8s | A+W | once 3.8s: launch at origin-relative (-130,-22), arc up to z-120, dive onto the target at origin, blast | hand+hit | C2 air/z；sec: C3, C5, C1 | spatial-adapt | batch-1；sample `homing-missile` → `code-fx:oblique/homing-missile` | Batch-1 case: authored relative to the target origin; a 3D cubic path (launch→over→dive) with a smoke trail hanging in the air, then a ground blast. Proves world-space 3D trajectories + trail depth + two anchors. New UID code-fx:oblique/homing-missile. [R; dispatch G4] |
| `pixelfx:projectiles/laser-bolt` | Laser bolt | loop 0.5s | A+W | loop ~0.5-0.8s: projectile body + trail (travel supplied by a move) | hand+hit | C2 air/z；sec: C3, C8 | spatial-adapt | pending | Projectile body loop: draw the body as a screen-facing sprite at project(groundPoint@z), trail along the ground-projected path; flight is supplied by moves/cues. [C; dispatch G4] |
| `pixelfx:projectiles/magic-missile` | Magic missile | once 1.9s | A+W | once 1.9s: homing bolt volley | hand+hit | C2 air/z；sec: C3, C5 | spatial-adapt | pending | Homing bolt: world-space curve at z toward the hit anchor; volley variants use ordered multi-target capture. [P; dispatch G4] |
| `pixelfx:projectiles/muzzle-pistol` | Pistol shot | once 1.8s | A+W | once/loop ~1-3.2s: muzzle flash, smoke, casing, sparks in windows | hand | C5 anchors (moving actor/multi-target/prop)；sec: C2 | spatial-adapt | pending | Muzzle effect at the hand: capture hand anchor at the shot frame, emit flash/smoke/sparks in z; casings need a ground landing and depth order. One world item pinned to the hand. [C; dispatch G4] |
| `pixelfx:projectiles/muzzle-shotgun` | Shotgun blast | once 3.2s | A+W | once/loop ~1-3.2s: muzzle flash, smoke, casing, sparks in windows | hand | C5 anchors (moving actor/multi-target/prop)；sec: C2 | spatial-adapt | pending | Muzzle effect at the hand: capture hand anchor at the shot frame, emit flash/smoke/sparks in z; casings need a ground landing and depth order. One world item pinned to the hand. [C; dispatch G4] |
| `pixelfx:projectiles/muzzle-smg` | SMG burst | loop 1s | A+W | once/loop ~1-3.2s: muzzle flash, smoke, casing, sparks in windows | hand | C5 anchors (moving actor/multi-target/prop)；sec: C2 | spatial-adapt | pending | Muzzle effect at the hand: capture hand anchor at the shot frame, emit flash/smoke/sparks in z; casings need a ground landing and depth order. One world item pinned to the hand. [C; dispatch G4] |
| `pixelfx:projectiles/plasma-shot` | Plasma shot | loop 0.8s | A+W | loop ~0.5-0.8s: projectile body + trail (travel supplied by a move) | hand+hit | C2 air/z；sec: C3, C8 | spatial-adapt | pending | Projectile body loop: draw the body as a screen-facing sprite at project(groundPoint@z), trail along the ground-projected path; flight is supplied by moves/cues. [C; dispatch G4] |
| `pixelfx:projectiles/rocket` | Rocket | loop 1.2s | A+W | loop 1.2s: rocket body + exhaust (travel supplied by a move) | hand+hit | C2 air/z；sec: C3, C8 | spatial-adapt | pending | Rocket body/exhaust loop; travelled by moves/rocket-launcher. [C; dispatch G4] |

### spawn（10）

| upstream UID | name | loop/duration | spatial layers | lifecycle/beats | anchor needs | shared capability or reusable pattern | handling | status | notes |
|---|---|---|---|---|---|---|---|---|---|
| `pixelfx:spawn/coin-drop` | Coin drop | once 3s | A+W | once 3s: coins pop up and fall back to the ground, spin | hit | C2 air/z；sec: C1, C3 | spatial-adapt | pending | Loot spray: coins get a z arc and land on the ground; each coin is a small world item (depth order), landing bounce on the ground plane. [P; dispatch G8] |
| `pixelfx:spawn/disintegrate` | Disintegrate | once 3.4s | G+A+W | once 3.4s: charge/rim crackle, white flash 0.42, peel front from crown down 0.49-1.69, motes cool and drift | target-relative | C6 body-pixel replace；sec: C1, C4 | spatial-adapt | batch-1；sample `disintegrate` → `code-fx:oblique/disintegrate` | Batch-1 case: row-by-row pixel dissolve of the host body (bodyOf/rimOf + actorAlpha) with a floor flash ring (ground) and airborne motes. Proves the character-pixel-replace primitive on the oblique pawn. New UID code-fx:oblique/disintegrate. [R; dispatch G8] |
| `pixelfx:spawn/dissolve-burn` | Dissolve burn | once 3.6s | A+W | once; body charge/flash then pixel-level dissolve\|shatter | target-relative | C6 body-pixel replace；sec: C2, C3 | spatial-adapt | pending | Body consumed by fire / shattered into shards: same body-pixel access as disintegrate (actorAlpha hides the pawn), plus z embers or world-sorted shards. [P; dispatch G8] |
| `pixelfx:spawn/egg-hatch` | Egg hatch | once 3.1s | G+A+W | once 3.1s: egg rocks, cracks, hatches with light | prop | C5 anchors (moving actor/multi-target/prop)；sec: C1, C2 | spatial-adapt | pending | Egg prop on the ground: prop footprint + cracks (ground) + shell pieces in world depth. [P; dispatch G3] |
| `pixelfx:spawn/poof` | Poof | once 1.6s | A+W | once 1.6s: cartoony smoke puff replaces the body | target-relative | C6 body-pixel replace；sec: C2 | spatial-adapt | pending | Despawn replacement cloud: body hidden (actorAlpha) and replaced by a z smoke puff — cheap C6 case. [P; dispatch G8] |
| `pixelfx:spawn/respawn-beam` | Respawn beam | once 2.5s | G+A | once 2.5s: beam scans down, body silhouettes in, actor appears | feet | C6 body-pixel replace；sec: C2, C1 | spatial-adapt | pending | Respawn: vertical scan beam + body silhouette + actorAlpha swap at the end; ground light ring at the feet. [P; dispatch G8] |
| `pixelfx:spawn/shatter-death` | Shatter death | once 3.3s | A+W | once; body charge/flash then pixel-level dissolve\|shatter | target-relative | C6 body-pixel replace；sec: C2, C3 | spatial-adapt | pending | Body consumed by fire / shattered into shards: same body-pixel access as disintegrate (actorAlpha hides the pawn), plus z embers or world-sorted shards. [P; dispatch G8] |
| `pixelfx:spawn/soul-rise` | Soul rise | once 3.2s | A+W | once 3.2s: body outline lifts and fades as a soul | target-relative | C6 body-pixel replace；sec: C2 | spatial-adapt | pending | Body-derived spirit (bodyOf/rimOf) rises in z and fades; actorAlpha stays 1 (pawn remains). [P; dispatch G8] |
| `pixelfx:spawn/spawn-portal` | Spawn portal | once 3.8s | G+A+W | once 3.8-4.6s: runes/cracks open, creature/silhouette rises, dust/rubble | feet | C1 ground-shapes；sec: C2, C3 | spatial-adapt | pending | Ground summoning: projected rune circle/crack field (C1) + rising silhouette/columns in z + rubble in world depth. [P; dispatch G2] |
| `pixelfx:spawn/summon-rise` | Summon rise | once 4.6s | G+A+W | once 3.8-4.6s: runes/cracks open, creature/silhouette rises, dust/rubble | feet | C1 ground-shapes；sec: C2, C3 | spatial-adapt | pending | Ground summoning: projected rune circle/crack field (C1) + rising silhouette/columns in z + rubble in world depth. [P; dispatch G2] |

### arcane（12）

| upstream UID | name | loop/duration | spatial layers | lifecycle/beats | anchor needs | shared capability or reusable pattern | handling | status | notes |
|---|---|---|---|---|---|---|---|---|---|
| `pixelfx:arcane/arcane-beam` | Arcane beam | loop 1.2s | A+W | loop 1.2s: white core beam 168px from the hand, twisting strands, source flare, end flare with sparks, floor light | hand+hit | C2 air/z；sec: C5, C3 | spatial-adapt | batch-1；sample `arcane-beam` → `code-fx:oblique/arcane-beam` | Batch-1 case: a beam is a world-space segment between hand anchor (z) and target hit anchor (z); core/strands/flares are screen-facing sprites along the projected segment; ground light pool at both ends. New UID code-fx:oblique/arcane-beam. [R; dispatch G4] |
| `pixelfx:arcane/arcane-missiles` | Arcane missiles | once 1.75s | A+W | once 1.75s: volley of homing bolts | hand+multi-target | C2 air/z；sec: C3, C9 | spatial-adapt | pending | Volley: several z-arc projectiles with per-bolt offsets; ordered hit capture per bolt (C9) if targets differ. [P; dispatch G4] |
| `pixelfx:arcane/arcane-orb` | Arcane orb | loop 2.4s | G+A | loop; continuous emitter (particle lifetimes 0.3-3s); phase-wrapped seam | prop | C1 ground-shapes；sec: C2, C8 | spatial-adapt | pending | Magic prop loop: ground rune circle/portal disc (C1) plus floating orb/rift in z (C2); the rune circle is a textbook projected ground shape. [P; dispatch G3] |
| `pixelfx:arcane/blink-in` | Blink in | once 1.4s | A+W | once: implode/fade + arrival/departure, actorAlpha swap | target-relative | C6 body-pixel replace；sec: C4 | spatial-adapt | pending | Teleport blink: body fade/replace (actorAlpha) + small z streak burst; no ground content. [P; dispatch G8] |
| `pixelfx:arcane/blink-out` | Blink out | once 1.6s | A+W | once: implode/fade + arrival/departure, actorAlpha swap | target-relative | C6 body-pixel replace；sec: C4 | spatial-adapt | pending | Teleport blink: body fade/replace (actorAlpha) + small z streak burst; no ground content. [P; dispatch G8] |
| `pixelfx:arcane/magic-circle-cast` | Magic circle cast | once 3.9s | G+A | once 1.8-3.9s: circle draws, column/burst erupts | feet | C1 ground-shapes；sec: C2 | spatial-adapt | pending | Cast circle on the ground + rising column/burst: projected rune disc with a z column. [P; dispatch G2] |
| `pixelfx:arcane/mana-burst` | Mana burst | once 1.8s | G+A | once 1.8-3.9s: circle draws, column/burst erupts | feet | C1 ground-shapes；sec: C2 | spatial-adapt | pending | Cast circle on the ground + rising column/burst: projected rune disc with a z column. [P; dispatch G2] |
| `pixelfx:arcane/portal` | Portal | loop 2.4s | G+A | loop; continuous emitter (particle lifetimes 0.3-3s); phase-wrapped seam | prop | C1 ground-shapes；sec: C2, C8 | spatial-adapt | pending | Magic prop loop: ground rune circle/portal disc (C1) plus floating orb/rift in z (C2); the rune circle is a textbook projected ground shape. [P; dispatch G3] |
| `pixelfx:arcane/rune-circle` | Rune circle | loop 4s | G+A | loop; continuous emitter (particle lifetimes 0.3-3s); phase-wrapped seam | prop | C1 ground-shapes；sec: C2, C8 | spatial-adapt | pending | Magic prop loop: ground rune circle/portal disc (C1) plus floating orb/rift in z (C2); the rune circle is a textbook projected ground shape. [P; dispatch G3] |
| `pixelfx:arcane/spell-charge` | Spell charge | loop 1.6s | A+W | loop 1.6s: rings/orb/arcs gather at the hand | hand | C2 air/z；sec: C5, C8 | spatial-adapt | pending | Hand charge loop: rings and orb at the hand anchor in z; baseline fireball-throw sample already adapts this sub-effect. [C; dispatch G3] |
| `pixelfx:arcane/star-fall` | Star fall | once 2.5s | A+W | once 2.5s: stars fall from the sky onto the ground area | hit | C2 air/z；sec: C1, C3 | spatial-adapt | pending | Meteor-rain family: per-star z fall from above the frame onto a ground footprint. [P; dispatch G2] |
| `pixelfx:arcane/time-stop` | Time stop | once 3.6s | A+W | once 3.6s: clock face appears, hands spin, time shatters | target-relative | C2 air/z；sec: C3, C4 | spatial-adapt | pending | Large clock sigil behind/around the caster: a screen-facing vertical billboard at z (its big circle reads as a wall-plane); needs front/back vs the actor and shatter shards in depth. [P; dispatch G3] |

### holy（10）

| upstream UID | name | loop/duration | spatial layers | lifecycle/beats | anchor needs | shared capability or reusable pattern | handling | status | notes |
|---|---|---|---|---|---|---|---|---|---|
| `pixelfx:holy/blessing` | Blessing | loop 3s | A+W | loop; continuous aura/overlay around the actor | target-relative | C4 actor-relative layers；sec: C2, C8 | spatial-adapt | pending | Actor-attached buff glow: halo/rays/petals hover at head/body height (z) with front/back split; loop seam. [P; dispatch G5] |
| `pixelfx:holy/divine-shield` | Divine shield | loop 2.4s | A+W | loop 2.4s: gold film, rim, meridians turning like a globe, sheen sweep, sparkles | target-relative | C4 actor-relative layers；sec: C2, C8 | spatial-adapt | batch-1；sample `divine-shield` → `code-fx:oblique/divine-shield` | Batch-1 case: transparent sphere around the body — back hemisphere drawn behind the pawn (relativeOrder -1, faint/broken), front film in front (+1, translucent so the pawn shows through); z radius. New UID code-fx:oblique/divine-shield. [R; dispatch G5] |
| `pixelfx:holy/feather-burst` | Feather burst | once 3s | A+W | once 3s: feathers burst outward and drift down | hit | C2 air/z；sec: C3 | spatial-adapt | pending | Air burst of feathers: z spread + slow fall; depth order for the near/far ones. [P; dispatch G5] |
| `pixelfx:holy/halo` | Halo | loop 2s | A+W | loop; continuous aura/overlay around the actor | target-relative | C4 actor-relative layers；sec: C2, C8 | spatial-adapt | pending | Actor-attached buff glow: halo/rays/petals hover at head/body height (z) with front/back split; loop seam. [C; dispatch G5] |
| `pixelfx:holy/heal` | Heal | once 1.9s | A+W | loop; continuous aura/overlay around the actor | target-relative | C4 actor-relative layers；sec: C2, C8 | spatial-adapt | pending | Actor-attached buff glow: halo/rays/petals hover at head/body height (z) with front/back split; loop seam. [P; dispatch G5] |
| `pixelfx:holy/heal-aoe` | Healing ring | once 2.9s | G+A | once 2.9s: seeds gather, healing ring expands along the ground, plus signs rise and fade | feet | C1 ground-shapes；sec: C2, C8 | spatial-adapt | pending | Baseline prototype already exists: work/oblique/samples/fx/heal-aoe.mjs + gallery card oblique/heal-aoe (referenceEffectId pixelfx:holy/heal-aoe); its equal-distance ring-arrival math is the canonical C1 pattern. [P; dispatch G2] |
| `pixelfx:holy/holy-pillar` | Holy pillar | once 3.5s | A+W | once 3.5s: sigil on the ground, light pillar erupts, rays | feet | C2 air/z；sec: C1 | spatial-adapt | pending | Vertical pillar of light on a ground sigil: column in z + projected ground disc. [P; dispatch G3] |
| `pixelfx:holy/resurrection` | Resurrection | once 4.8s | A+W | once 4.8s: body rebuilds, wings/halo, light column | target-relative | C6 body-pixel replace；sec: C2 | spatial-adapt | pending | Body rebuild from the pawn's silhouette (onBody) + wings/halo at z; the C6 body primitive with a longer narrative. [P; dispatch G8] |
| `pixelfx:holy/smite` | Smite | once 2.8s | A+W | once 2.8s: strike lands, light burst, ground glow | hit | C2 air/z；sec: C1 | spatial-adapt | pending | Targeted strike from above: z column/hit burst at the target, ground glow. [P; dispatch G2] |
| `pixelfx:holy/sunburst` | Sunburst | loop 4s | A+W | loop; continuous emitter (particle lifetimes 0.3-3s); phase-wrapped seam | none | C2 air/z；sec: C8 | spatial-adapt | pending | Radial light source loop: world item at z with rays; a screen-overlay alternative also works if the team prefers a light wash. [C; dispatch G3] |

### shadow（12）

| upstream UID | name | loop/duration | spatial layers | lifecycle/beats | anchor needs | shared capability or reusable pattern | handling | status | notes |
|---|---|---|---|---|---|---|---|---|---|
| `pixelfx:shadow/black-hole` | Black hole | loop 4s | A+W | loop 4s: banded disk turns, far side bent over the hole, debris spirals in and is swallowed | none | C3 world-depth；sec: C2, C8 | spatial-adapt | batch-1；sample `black-hole` → `code-fx:oblique/black-hole` | Batch-1 case: a tilted disk is a world-plane ellipse whose far half must go over the hole (behind) and near half in front — the strongest depth-sort proof; debris orbit also splits front/back. Positioned at z above the ground. New UID code-fx:oblique/black-hole. [R; dispatch G7] |
| `pixelfx:shadow/curse` | Curse | once 3.4s | A+W | loop; continuous aura/overlay around the actor | target-relative | C4 actor-relative layers；sec: C2, C8 | spatial-adapt | pending | Debuff aura around the body (skull/marks above head at z, shadow ground pool): front/back split. [P; dispatch G6] |
| `pixelfx:shadow/dark-explosion` | Dark explosion | once 3.8s | G+A+W | once; burst (flash + fire/smoke) then debris/scorch settle | hit | C2 air/z；sec: C1, C3 | spatial-adapt | pending | Dark blast: ground void stain/ring + z smoke/flame + debris; same layered explosion family as big-explosion. [P; dispatch G2] |
| `pixelfx:shadow/eclipse` | Eclipse | loop 4s | S | loop 4s: moon crosses the sun, corona | screen-fixed | （无，index-only）；sec: C7 | not-spatial index-only | pending | Sky art: depicts the sky itself (moon/sun/corona above a horizon). A fixed top-down camera looks at the ground, so there is no surface to paint it on; keep as a horizontal-only gallery card. [P; dispatch GP1] |
| `pixelfx:shadow/grasping-hands` | Grasping hands | once 3.1s | G+A | once; ground front/shape grows, then holds and fades | feet | C1 ground-shapes；sec: C2 | spatial-adapt | pending | Ground-emerging objects (hands/tendrils/flames): projected ground holes/patches with z parts rising; front/back split around any actor they surround. [P; dispatch G2] |
| `pixelfx:shadow/hex-sigil` | Hex sigil | once 4.2s | G+A | once 4.2s: sigil burns into the floor, columns and motes | feet | C1 ground-shapes；sec: C2, C8 | spatial-adapt | pending | Ground hex sigil: projected disc/runes + short z columns; the canonical ground-rune case. [P; dispatch G2] |
| `pixelfx:shadow/life-steal` | Life steal | once 2.2s | A+W | once/loop ~2.2-3.2s: drain beam/funnel from target back to the caster | target-relative+hand | C2 air/z；sec: C5 | spatial-adapt | pending | Two-anchor beam (target body → caster hand): same world-space segment primitive as arcane-beam, plus motes travelling along it in depth order. [P; dispatch G4] |
| `pixelfx:shadow/necro-skulls` | Necro skulls | loop 3s | A+W | loop; continuous emitter (particle lifetimes 0.3-3s); phase-wrapped seam | prop | C2 air/z；sec: C3, C8 | spatial-adapt | pending | Floating orb/skull loop: world item at z with orbiters that need depth order and a ground shadow. [P; dispatch G3] |
| `pixelfx:shadow/shadow-flames` | Shadow flames | loop 2.4s | G+A | once; ground front/shape grows, then holds and fades | feet | C1 ground-shapes；sec: C2 | spatial-adapt | pending | Ground-emerging objects (hands/tendrils/flames): projected ground holes/patches with z parts rising; front/back split around any actor they surround. [P; dispatch G2] |
| `pixelfx:shadow/shadow-tendrils` | Shadow tendrils | once 3.2s | G+A | once; ground front/shape grows, then holds and fades | feet | C1 ground-shapes；sec: C2 | spatial-adapt | pending | Ground-emerging objects (hands/tendrils/flames): projected ground holes/patches with z parts rising; front/back split around any actor they surround. [P; dispatch G2] |
| `pixelfx:shadow/soul-drain` | Soul drain | loop 3.2s | A+W | once/loop ~2.2-3.2s: drain beam/funnel from target back to the caster | target-relative+hand | C2 air/z；sec: C5 | spatial-adapt | pending | Two-anchor beam (target body → caster hand): same world-space segment primitive as arcane-beam, plus motes travelling along it in depth order. [P; dispatch G4] |
| `pixelfx:shadow/void-orb` | Void orb | loop 3.2s | A+W | loop; continuous emitter (particle lifetimes 0.3-3s); phase-wrapped seam | prop | C2 air/z；sec: C3, C8 | spatial-adapt | pending | Floating orb/skull loop: world item at z with orbiters that need depth order and a ground shadow. [P; dispatch G3] |

### status（13）

| upstream UID | name | loop/duration | spatial layers | lifecycle/beats | anchor needs | shared capability or reusable pattern | handling | status | notes |
|---|---|---|---|---|---|---|---|---|---|
| `pixelfx:status/bleeding` | Bleeding | loop 2.4s | A+W | loop; continuous aura/overlay around the actor | target-relative | C4 actor-relative layers；sec: C2, C8 | spatial-adapt | pending | Actor-attached status loop: icons/particles orbit above the head or around the body in z, split into relativeOrder -1/+1 where they pass behind the sprite; loop wrap matters. [P; dispatch G6] |
| `pixelfx:status/burning` | Burning | loop 1.2s | A+W | loop 1.2s: flame tongues on the body + occasional body flash | target-relative | C4 actor-relative layers；sec: C6, C2, C8 | spatial-adapt | pending | Body fire status: flames at z around the silhouette plus a body flash (actorAlpha blinks); C4 + C6. [P; dispatch G6] |
| `pixelfx:status/charmed` | Charmed | loop 2.4s | A+W | loop; continuous aura/overlay around the actor | target-relative | C4 actor-relative layers；sec: C2, C8 | spatial-adapt | pending | Actor-attached status loop: icons/particles orbit above the head or around the body in z, split into relativeOrder -1/+1 where they pass behind the sprite; loop wrap matters. [P; dispatch G6] |
| `pixelfx:status/confused` | Confused | loop 2.4s | A+W | loop; continuous aura/overlay around the actor | target-relative | C4 actor-relative layers；sec: C2, C8 | spatial-adapt | pending | Actor-attached status loop: icons/particles orbit above the head or around the body in z, split into relativeOrder -1/+1 where they pass behind the sprite; loop wrap matters. [P; dispatch G6] |
| `pixelfx:status/cursed` | Cursed | loop 2.4s | A+W | loop; continuous aura/overlay around the actor | target-relative | C4 actor-relative layers；sec: C2, C8 | spatial-adapt | pending | Actor-attached status loop: icons/particles orbit above the head or around the body in z, split into relativeOrder -1/+1 where they pass behind the sprite; loop wrap matters. [P; dispatch G6] |
| `pixelfx:status/frozen` | Frozen | loop 2s | A+W | loop; continuous aura/overlay around the actor | target-relative | C4 actor-relative layers；sec: C6, C8 | spatial-adapt | pending | Body encasement (ice/stone): replaces the pawn's pixels with the frozen/stone sprite for the duration (actorAlpha swap) and outlines it in front — C6 + C4. [P; dispatch G6] |
| `pixelfx:status/haste` | Haste | loop 1.2s | A+W | loop; continuous aura/overlay around the actor | target-relative | C4 actor-relative layers；sec: C2, C8 | spatial-adapt | pending | Actor-attached status loop: icons/particles orbit above the head or around the body in z, split into relativeOrder -1/+1 where they pass behind the sprite; loop wrap matters. [P; dispatch G6] |
| `pixelfx:status/petrified` | Petrified | once 3.8s | A+W | loop; continuous aura/overlay around the actor | target-relative | C4 actor-relative layers；sec: C6, C8 | spatial-adapt | pending | Body encasement (ice/stone): replaces the pawn's pixels with the frozen/stone sprite for the duration (actorAlpha swap) and outlines it in front — C6 + C4. [P; dispatch G6] |
| `pixelfx:status/poisoned` | Poisoned | loop 1.6s | A+W | loop; continuous aura/overlay around the actor | target-relative | C4 actor-relative layers；sec: C2, C8 | spatial-adapt | pending | Actor-attached status loop: icons/particles orbit above the head or around the body in z, split into relativeOrder -1/+1 where they pass behind the sprite; loop wrap matters. [P; dispatch G6] |
| `pixelfx:status/rage` | Rage | loop 1.2s | A+W | loop 1.2s: anger marks/heat around the head, body shakes | target-relative | C4 actor-relative layers；sec: C6, C8 | spatial-adapt | pending | Buff aura with body shake (actorAlpha flicker) and z marks around the head. [P; dispatch G6] |
| `pixelfx:status/sleep` | Sleep | loop 2.4s | A+W | loop; continuous aura/overlay around the actor | target-relative | C4 actor-relative layers；sec: C2, C8 | spatial-adapt | pending | Actor-attached status loop: icons/particles orbit above the head or around the body in z, split into relativeOrder -1/+1 where they pass behind the sprite; loop wrap matters. [C; dispatch G6] |
| `pixelfx:status/slowed` | Slowed | loop 2.4s | A+W | loop; continuous aura/overlay around the actor | target-relative | C4 actor-relative layers；sec: C2, C8 | spatial-adapt | pending | Actor-attached status loop: icons/particles orbit above the head or around the body in z, split into relativeOrder -1/+1 where they pass behind the sprite; loop wrap matters. [P; dispatch G6] |
| `pixelfx:status/stunned` | Stunned | loop 2s | A+W | loop 2s: 3 stars + 2 birds circle the head on a tilted ring, ducking behind the head and sweeping in front | target-relative | C4 actor-relative layers；sec: C2, C8 | spatial-adapt | batch-1；sample `stunned` → `code-fx:oblique/stunned` | Batch-1 case: overhead orbit ring around the head — near half in front (+1), far half behind (-1); twinkle loop must wrap. Proves loop + actor-relative for the status family. New UID code-fx:oblique/stunned. [R; dispatch G5] |

### nature（13）

| upstream UID | name | loop/duration | spatial layers | lifecycle/beats | anchor needs | shared capability or reusable pattern | handling | status | notes |
|---|---|---|---|---|---|---|---|---|---|
| `pixelfx:nature/acid-splash` | Acid splash | once 2.8s | G+A | once; ground front/shape grows, then holds and fades | feet | C1 ground-shapes；sec: C2 | spatial-adapt | pending | Ground-emerging spikes/puddles/spores: projected ground front or patch + z parts; ice-spikes is the batch-1 reference for advancing ground fronts. [P; dispatch G2] |
| `pixelfx:nature/boulder` | Boulder | once 2.3s | A+W | once 2.3s: boulder rolls/flies into the target, shatters | hand+hit | C2 air/z；sec: C3, C1 | spatial-adapt | pending | Heavy projectile: z arc/tumble + ground impact debris; same flight primitive as projectiles. [P; dispatch G4] |
| `pixelfx:nature/earth-spike` | Earth spike | once 3.4s | G+A | once; ground front/shape grows, then holds and fades | feet | C1 ground-shapes；sec: C2 | spatial-adapt | pending | Ground-emerging spikes/puddles/spores: projected ground front or patch + z parts; ice-spikes is the batch-1 reference for advancing ground fronts. [P; dispatch G2] |
| `pixelfx:nature/healing-bloom` | Healing bloom | once 3.3s | G+A | once 3.3s: flower grows from the ground, blooms, petals | feet | C1 ground-shapes；sec: C2 | spatial-adapt | pending | Grows out of a ground patch: projected bloom + stem/column in z; low-height case. [P; dispatch G3] |
| `pixelfx:nature/leaf-storm` | Leaf storm | loop 2.4s | A+W | loop; continuous aura/overlay around the actor | target-relative | C4 actor-relative layers；sec: C8 | spatial-adapt | pending | Wind aura around the body: leaves orbit at z; near/far split around the sprite. [P; dispatch G6] |
| `pixelfx:nature/poison-cloud` | Poison cloud | loop 4s | G+A | loop; continuous emitter (particle lifetimes 0.3-3s); phase-wrapped seam | none | C1 ground-shapes；sec: C2, C8 | spatial-adapt | pending | Ground hazard area loop: puddle/cloud is a projected ground region with low z volume; loop seam. [P; dispatch G2] |
| `pixelfx:nature/quake` | Quake | once 3.1s | G+A+W | once 3.1s: ground shakes, rift opens, rocks/jets | feet | C1 ground-shapes；sec: C2, C3 | spatial-adapt | pending | Wide ground deformation: rift/cracks projected across the ground plane + z debris; multiple world items sort independently. [P; dispatch G2] |
| `pixelfx:nature/root-snare` | Root snare | once 2.7s | G+A+W | once 2.7s: floor cracks 0-0.25, 5 roots burst spiralling round the legs, cinch 0.62, hold, crack 1.75, crumble into bark | target-relative | C4 actor-relative layers；sec: C1, C2, C5 | spatial-adapt | batch-1；sample `root-snare` → `code-fx:oblique/root-snare` | Batch-1 case: roots are authored as 3D spirals around the target's legs (up in z, around in x/y) and must split front/back by z sign vs the sprite; floor cracks are a ground decal. Proves actor-relative wrap + ground decal. New UID code-fx:oblique/root-snare. [R; dispatch G2] |
| `pixelfx:nature/spore-burst` | Spore burst | once 3.2s | G+A | once; ground front/shape grows, then holds and fades | feet | C1 ground-shapes；sec: C2 | spatial-adapt | pending | Ground-emerging spikes/puddles/spores: projected ground front or patch + z parts; ice-spikes is the batch-1 reference for advancing ground fronts. [P; dispatch G2] |
| `pixelfx:nature/thorns` | Thorns | once 2.4s | G+A | once; ground front/shape grows, then holds and fades | feet | C1 ground-shapes；sec: C2 | spatial-adapt | pending | Ground-emerging spikes/puddles/spores: projected ground front or patch + z parts; ice-spikes is the batch-1 reference for advancing ground fronts. [P; dispatch G2] |
| `pixelfx:nature/tornado` | Tornado | loop 2s | A+W | loop; continuous emitter (particle lifetimes 0.3-3s); phase-wrapped seam | none | C2 air/z；sec: C1, C8 | spatial-adapt | pending | Tall vortex column: world item with a ground footprint (dust ring) and a z funnel; loop wrap. [P; dispatch G3] |
| `pixelfx:nature/toxic-puddle` | Toxic puddle | loop 4s | G+A | loop; continuous emitter (particle lifetimes 0.3-3s); phase-wrapped seam | none | C1 ground-shapes；sec: C2, C8 | spatial-adapt | pending | Ground hazard area loop: puddle/cloud is a projected ground region with low z volume; loop seam. [P; dispatch G2] |
| `pixelfx:nature/vine-whip` | Vine whip | once 1.4s | A+W | once 1.4s: vine lashes out from the ground/hand | hand+hit | C2 air/z；sec: C5 | spatial-adapt | pending | Directional lash: world-space curve from an anchor to the hit point; actor-relative if the tail passes the body. [P; dispatch G4] |

### weather（12）

| upstream UID | name | loop/duration | spatial layers | lifecycle/beats | anchor needs | shared capability or reusable pattern | handling | status | notes |
|---|---|---|---|---|---|---|---|---|---|
| `pixelfx:weather/aurora` | Aurora | loop 12s | S | loop 10-12s: sky curtains/clouds/rays/meteors above a horizon | screen-fixed | （无，index-only） | not-spatial index-only | pending | Sky art authored as a night-sky backdrop (origin y=180, full 320x180 scene). A fixed top-down camera has no sky surface; keep as horizontal-only cards rather than invent a spatial mapping. [P; dispatch GP1] |
| `pixelfx:weather/blizzard` | Blizzard | loop 8s | S+G+A | loop 8-12s: screen-space weather field + landings/accumulation | screen-fixed | C7 screen layer；sec: C8, C2 | spatial-adapt | pending | Same pattern as rain: overlay near-camera weather (C7) + ground contact items where the upstream has a floor; field scrolls a whole tile per loop. fireflies can instead be world points at z; storm adds world bolts. [P; dispatch G9] |
| `pixelfx:weather/cherry-blossoms` | Cherry blossoms | loop 10s | S+G+A | loop 8-12s: screen-space weather field + landings/accumulation | screen-fixed | C7 screen layer；sec: C8, C2 | spatial-adapt | pending | Same pattern as rain: overlay near-camera weather (C7) + ground contact items where the upstream has a floor; field scrolls a whole tile per loop. fireflies can instead be world points at z; storm adds world bolts. [P; dispatch G9] |
| `pixelfx:weather/clouds` | Clouds | loop 12s | S | loop 10-12s: sky curtains/clouds/rays/meteors above a horizon | screen-fixed | （无，index-only） | not-spatial index-only | pending | Sky art authored as a night-sky backdrop (origin y=180, full 320x180 scene). A fixed top-down camera has no sky surface; keep as horizontal-only cards rather than invent a spatial mapping. [P; dispatch GP1] |
| `pixelfx:weather/falling-leaves` | Falling leaves | loop 10s | S+G+A | loop 8-12s: screen-space weather field + landings/accumulation | screen-fixed | C7 screen layer；sec: C8, C2 | spatial-adapt | pending | Same pattern as rain: overlay near-camera weather (C7) + ground contact items where the upstream has a floor; field scrolls a whole tile per loop. fireflies can instead be world points at z; storm adds world bolts. [P; dispatch G9] |
| `pixelfx:weather/fireflies` | Fireflies | loop 12s | S+G+A | loop 8-12s: screen-space weather field + landings/accumulation | screen-fixed | C7 screen layer；sec: C8, C2 | spatial-adapt | pending | Same pattern as rain: overlay near-camera weather (C7) + ground contact items where the upstream has a floor; field scrolls a whole tile per loop. fireflies can instead be world points at z; storm adds world bolts. [P; dispatch G9] |
| `pixelfx:weather/fog` | Fog | loop 12s | S+G+A | loop 8-12s: screen-space weather field + landings/accumulation | screen-fixed | C7 screen layer；sec: C8, C2 | spatial-adapt | pending | Same pattern as rain: overlay near-camera weather (C7) + ground contact items where the upstream has a floor; field scrolls a whole tile per loop. fireflies can instead be world points at z; storm adds world bolts. [P; dispatch G9] |
| `pixelfx:weather/god-rays` | God rays | loop 10s | S | loop 10-12s: sky curtains/clouds/rays/meteors above a horizon | screen-fixed | （无，index-only） | not-spatial index-only | pending | Sky art authored as a night-sky backdrop (origin y=180, full 320x180 scene). A fixed top-down camera has no sky surface; keep as horizontal-only cards rather than invent a spatial mapping. [P; dispatch GP1] |
| `pixelfx:weather/rain` | Rain | loop 8s | S+G+A | loop 8s: 4 depth layers of slanted drops, near drops splash, ground mist, puddles | screen-fixed | C7 screen layer；sec: C8, C1 | spatial-adapt | batch-1；sample `rain` → `code-fx:oblique/rain` | Batch-1 case: the near/far rain streaks + haze are a screen-space overlay (added layer) while landings/puddles are ground-plane world items; every drop slot falls a whole number of times per loop for a seamless wrap. New UID code-fx:oblique/rain. [R; dispatch G9] |
| `pixelfx:weather/shooting-stars` | Shooting stars | loop 10s | S | loop 10-12s: sky curtains/clouds/rays/meteors above a horizon | screen-fixed | （无，index-only） | not-spatial index-only | pending | Sky art authored as a night-sky backdrop (origin y=180, full 320x180 scene). A fixed top-down camera has no sky surface; keep as horizontal-only cards rather than invent a spatial mapping. [P; dispatch GP1] |
| `pixelfx:weather/snow` | Snow | loop 12s | S+G+A | loop 8-12s: screen-space weather field + landings/accumulation | screen-fixed | C7 screen layer；sec: C8, C2 | spatial-adapt | pending | Same pattern as rain: overlay near-camera weather (C7) + ground contact items where the upstream has a floor; field scrolls a whole tile per loop. fireflies can instead be world points at z; storm adds world bolts. [P; dispatch G9] |
| `pixelfx:weather/storm` | Storm | loop 10s | S+G+A | loop 8-12s: screen-space weather field + landings/accumulation | screen-fixed | C7 screen layer；sec: C8, C2 | spatial-adapt | pending | Same pattern as rain: overlay near-camera weather (C7) + ground contact items where the upstream has a floor; field scrolls a whole tile per loop. fireflies can instead be world points at z; storm adds world bolts. [P; dispatch G9] |

### ui（12）

| upstream UID | name | loop/duration | spatial layers | lifecycle/beats | anchor needs | shared capability or reusable pattern | handling | status | notes |
|---|---|---|---|---|---|---|---|---|---|
| `pixelfx:ui/achievement` | Achievement | once 2.4s | S | once; full-screen transition: cover, hold, uncover | screen-fixed | C7 screen layer | screen-compat | pending | HUD widget/banner/counter animations (text plates, health bar, hearts, coin counter, confetti): camera-agnostic screen composites. Intended same-UID screen-compat; no spatial re-authoring needed. [P; dispatch G10] |
| `pixelfx:ui/coin-collect` | Coin collect | once 2.45s | S | once; full-screen transition: cover, hold, uncover | screen-fixed | C7 screen layer | screen-compat | pending | HUD widget/banner/counter animations (text plates, health bar, hearts, coin counter, confetti): camera-agnostic screen composites. Intended same-UID screen-compat; no spatial re-authoring needed. [P; dispatch G10] |
| `pixelfx:ui/combo-counter` | Combo counter | once 1.45s | S | once; full-screen transition: cover, hold, uncover | screen-fixed | C7 screen layer | screen-compat | pending | HUD widget/banner/counter animations (text plates, health bar, hearts, coin counter, confetti): camera-agnostic screen composites. Intended same-UID screen-compat; no spatial re-authoring needed. [P; dispatch G10] |
| `pixelfx:ui/confetti` | Confetti | once 3.4s | S | once; full-screen transition: cover, hold, uncover | screen-fixed | C7 screen layer | screen-compat | pending | HUD widget/banner/counter animations (text plates, health bar, hearts, coin counter, confetti): camera-agnostic screen composites. Intended same-UID screen-compat; no spatial re-authoring needed. [P; dispatch G10] |
| `pixelfx:ui/countdown` | Countdown | once 3.1s | S | once; full-screen transition: cover, hold, uncover | screen-fixed | C7 screen layer | screen-compat | pending | HUD widget/banner/counter animations (text plates, health bar, hearts, coin counter, confetti): camera-agnostic screen composites. Intended same-UID screen-compat; no spatial re-authoring needed. [P; dispatch G10] |
| `pixelfx:ui/crit-number` | Crit number | once 1.5s | S+A | once; text punches out, settles, lifts and fades | screen-fixed+hit | C10 screen-fixed text；sec: C7 | spatial-adapt | pending | World-hit crit text (number + label): same C10 primitive as damage-number, bigger scale/flash. [P; dispatch G6] |
| `pixelfx:ui/damage-number` | Damage number | once 1.05s | S+A | once 1.05s: hit star, number punches out white, arcs up, lands, hops, lifts and fades | screen-fixed+hit | C10 screen-fixed text；sec: C7, C5 | spatial-adapt | batch-1；sample `damage-number` → `code-fx:oblique/damage-number` | Batch-1 case: font text (spell/drawWord) anchored to project(target.hit) but drawn screen-aligned and unscaled; the number's arc is a screen-space offset, not a z arc. Proves the screen layer + text primitive. New UID code-fx:oblique/damage-number. [R; dispatch G6] |
| `pixelfx:ui/exclamation` | Exclamation | once 1.4s | A+W | once 1.4s: alert mark pops over the head, wobbles, drops | target-relative | C4 actor-relative layers；sec: C2 | spatial-adapt | pending | Overhead alert icon at z: a screen-facing billboard above the actor head, behind nothing (always front) — simple C4/C2 case. [P; dispatch G6] |
| `pixelfx:ui/health-bar-hit` | Health bar hit | once 2s | S | once; full-screen transition: cover, hold, uncover | screen-fixed | C7 screen layer | screen-compat | pending | HUD widget/banner/counter animations (text plates, health bar, hearts, coin counter, confetti): camera-agnostic screen composites. Intended same-UID screen-compat; no spatial re-authoring needed. [P; dispatch G10] |
| `pixelfx:ui/heart-lost` | Heart lost | once 1.5s | S | once; full-screen transition: cover, hold, uncover | screen-fixed | C7 screen layer | screen-compat | pending | HUD widget/banner/counter animations (text plates, health bar, hearts, coin counter, confetti): camera-agnostic screen composites. Intended same-UID screen-compat; no spatial re-authoring needed. [P; dispatch G10] |
| `pixelfx:ui/level-up` | Level up | once 3.2s | A+W | once 3.2s: body tint/light, halo, light column, LEVEL UP word rises | target-relative | C10 screen-fixed text；sec: C6, C2 | spatial-adapt | pending | Composite: body tint + halo/light column (C6/C2) + world-anchored text (C10); the richest C10 case after batch-1. [P; dispatch G6] |
| `pixelfx:ui/quest-complete` | Quest complete | once 2.6s | S | once; full-screen transition: cover, hold, uncover | screen-fixed | C7 screen layer | screen-compat | pending | HUD widget/banner/counter animations (text plates, health bar, hearts, coin counter, confetti): camera-agnostic screen composites. Intended same-UID screen-compat; no spatial re-authoring needed. [P; dispatch G10] |

### pickups（11）

| upstream UID | name | loop/duration | spatial layers | lifecycle/beats | anchor needs | shared capability or reusable pattern | handling | status | notes |
|---|---|---|---|---|---|---|---|---|---|
| `pixelfx:pickups/chest-open` | Chest open | once 4.6s | G+A+W | once 4.6s: chest rattles, lid opens, loot light + coins/sparkles | prop | C5 anchors (moving actor/multi-target/prop)；sec: C1, C2 | spatial-adapt | pending | Prop object animation: chest is a fixed world prop with ground footprint; lid is drawn in front of/behind the chest body (relative layering), loot rises in z. No player anchor. [P; dispatch G7] |
| `pixelfx:pickups/coin-spin` | Coin spin | loop 1.6s | A+W | loop; continuous emitter (particle lifetimes 0.3-3s); phase-wrapped seam | prop | C2 air/z；sec: C5, C8 | spatial-adapt | pending | Small collectible loop: one world item bobbing/glinting above a ground point (z), small shadow/light patch, phase-wrapped. [P; dispatch G7] |
| `pixelfx:pickups/collect-burst` | Collect burst | once 1.35s | A+W | once; single hit burst then quick decay | hit | C2 air/z；sec: C1 | spatial-adapt | pending | Pickup collect burst at the item's ground point: small z sparkle + ground ring. [C; dispatch G7] |
| `pixelfx:pickups/crystal-shard` | Crystal shard | loop 3.2s | A+W | loop; continuous emitter (particle lifetimes 0.3-3s); phase-wrapped seam | prop | C2 air/z；sec: C5, C8 | spatial-adapt | pending | Small collectible loop: one world item bobbing/glinting above a ground point (z), small shadow/light patch, phase-wrapped. [P; dispatch G7] |
| `pixelfx:pickups/gem-spin` | Gem spin | loop 2.4s | A+W | loop; continuous emitter (particle lifetimes 0.3-3s); phase-wrapped seam | prop | C2 air/z；sec: C5, C8 | spatial-adapt | pending | Small collectible loop: one world item bobbing/glinting above a ground point (z), small shadow/light patch, phase-wrapped. [P; dispatch G7] |
| `pixelfx:pickups/heart-pickup` | Heart pickup | loop 1.2s | A+W | loop; continuous emitter (particle lifetimes 0.3-3s); phase-wrapped seam | prop | C2 air/z；sec: C5, C8 | spatial-adapt | pending | Small collectible loop: one world item bobbing/glinting above a ground point (z), small shadow/light patch, phase-wrapped. [P; dispatch G7] |
| `pixelfx:pickups/key-glint` | Key glint | loop 2s | A+W | loop; continuous emitter (particle lifetimes 0.3-3s); phase-wrapped seam | prop | C2 air/z；sec: C5, C8 | spatial-adapt | pending | Small collectible loop: one world item bobbing/glinting above a ground point (z), small shadow/light patch, phase-wrapped. [P; dispatch G7] |
| `pixelfx:pickups/loot-beam` | Loot beam | loop 2.4s | G+A+W | loop 2.4s: sword prop on the ground, tall rarity beam, rings pulse out along the floor, motes rise, glint up the shaft | prop | C2 air/z；sec: C1, C5, C8 | spatial-adapt | batch-1；sample `loot-beam` → `code-fx:oblique/loot-beam` | Batch-1 case: dropped sword is a world prop; the pillar is a vertical z beam (thin at the top) with ground rings + falling/rising motes. Proves prop anchor + tall beam + ground rings + loop wrap. New UID code-fx:oblique/loot-beam. [R; dispatch G3] |
| `pixelfx:pickups/potion` | Potion | loop 2.4s | A+W | loop; continuous emitter (particle lifetimes 0.3-3s); phase-wrapped seam | prop | C2 air/z；sec: C5, C8 | spatial-adapt | pending | Small collectible loop: one world item bobbing/glinting above a ground point (z), small shadow/light patch, phase-wrapped. [P; dispatch G7] |
| `pixelfx:pickups/power-star` | Power star | loop 1.6s | A+W | loop; continuous emitter (particle lifetimes 0.3-3s); phase-wrapped seam | prop | C2 air/z；sec: C5, C8 | spatial-adapt | pending | Small collectible loop: one world item bobbing/glinting above a ground point (z), small shadow/light patch, phase-wrapped. [P; dispatch G7] |
| `pixelfx:pickups/xp-orb` | XP orb | loop 1.8s | A+W | loop; continuous emitter (particle lifetimes 0.3-3s); phase-wrapped seam | prop | C2 air/z；sec: C5, C8 | spatial-adapt | pending | Small collectible loop: one world item bobbing/glinting above a ground point (z), small shadow/light patch, phase-wrapped. [P; dispatch G7] |

### transitions（10）

| upstream UID | name | loop/duration | spatial layers | lifecycle/beats | anchor needs | shared capability or reusable pattern | handling | status | notes |
|---|---|---|---|---|---|---|---|---|---|
| `pixelfx:transitions/blinds` | Blinds | once 2s | S | once; full-screen transition: cover, hold, uncover | screen-fixed | C7 screen layer | screen-compat | pending | Same as iris: screenMeta full-frame transition, camera-agnostic. Intended handling is same-UID screen-compat (no re-authoring); release in the screen-compat/HUD batch after lead sign-off on perspective tagging. [R; dispatch G10] |
| `pixelfx:transitions/burn-away` | Burn away | once 3s | S | once; full-screen transition: cover, hold, uncover | screen-fixed | C7 screen layer | screen-compat | pending | Same as iris: screenMeta full-frame transition, camera-agnostic. Intended handling is same-UID screen-compat (no re-authoring); release in the screen-compat/HUD batch after lead sign-off on perspective tagging. [R; dispatch G10] |
| `pixelfx:transitions/crt-off` | CRT off | once 2s | S | once; full-screen transition: cover, hold, uncover | screen-fixed | C7 screen layer | screen-compat | pending | Same as iris: screenMeta full-frame transition, camera-agnostic. Intended handling is same-UID screen-compat (no re-authoring); release in the screen-compat/HUD batch after lead sign-off on perspective tagging. [R; dispatch G10] |
| `pixelfx:transitions/diamond-wipe` | Diamond wipe | once 2s | S | once; full-screen transition: cover, hold, uncover | screen-fixed | C7 screen layer | screen-compat | pending | Same as iris: screenMeta full-frame transition, camera-agnostic. Intended handling is same-UID screen-compat (no re-authoring); release in the screen-compat/HUD batch after lead sign-off on perspective tagging. [R; dispatch G10] |
| `pixelfx:transitions/glitch-wipe` | Glitch wipe | once 1.8s | S | once; full-screen transition: cover, hold, uncover | screen-fixed | C7 screen layer | screen-compat | pending | Same as iris: screenMeta full-frame transition, camera-agnostic. Intended handling is same-UID screen-compat (no re-authoring); release in the screen-compat/HUD batch after lead sign-off on perspective tagging. [R; dispatch G10] |
| `pixelfx:transitions/iris` | Iris | once 2.2s | S | once 2.2s: lit iris closes on a warm spotlight, holds, snaps shut, pops open | screen-fixed | C7 screen layer | screen-compat | batch-1；screen-compat: keep UID `pixelfx:transitions/iris` | Batch-1 screen-compat case: screenMeta 320x180 origin 0,0 (transitions/_lib.js:11-22) — the upstream effect is already camera-agnostic. Keep UID pixelfx:transitions/iris (no new oblique UID); the oblique card plays the same upstream renderer as a full-screen layer. [R; dispatch G10] |
| `pixelfx:transitions/pixel-dissolve` | Pixel dissolve | once 2.2s | S | once; full-screen transition: cover, hold, uncover | screen-fixed | C7 screen layer | screen-compat | pending | Same as iris: screenMeta full-frame transition, camera-agnostic. Intended handling is same-UID screen-compat (no re-authoring); release in the screen-compat/HUD batch after lead sign-off on perspective tagging. [R; dispatch G10] |
| `pixelfx:transitions/shatter-wipe` | Shatter wipe | once 2.8s | S | once; full-screen transition: cover, hold, uncover | screen-fixed | C7 screen layer | screen-compat | pending | Same as iris: screenMeta full-frame transition, camera-agnostic. Intended handling is same-UID screen-compat (no re-authoring); release in the screen-compat/HUD batch after lead sign-off on perspective tagging. [R; dispatch G10] |
| `pixelfx:transitions/slash-wipe` | Slash wipe | once 1.7s | S | once; full-screen transition: cover, hold, uncover | screen-fixed | C7 screen layer | screen-compat | pending | Same as iris: screenMeta full-frame transition, camera-agnostic. Intended handling is same-UID screen-compat (no re-authoring); release in the screen-compat/HUD batch after lead sign-off on perspective tagging. [R; dispatch G10] |
| `pixelfx:transitions/star-iris` | Star iris | once 2.2s | S | once; full-screen transition: cover, hold, uncover | screen-fixed | C7 screen layer | screen-compat | pending | Same as iris: screenMeta full-frame transition, camera-agnostic. Intended handling is same-UID screen-compat (no re-authoring); release in the screen-compat/HUD batch after lead sign-off on perspective tagging. [R; dispatch G10] |

### critters（12）

| upstream UID | name | loop/duration | spatial layers | lifecycle/beats | anchor needs | shared capability or reusable pattern | handling | status | notes |
|---|---|---|---|---|---|---|---|---|---|
| `pixelfx:critters/bat` | Bat | loop 2.4s | A+W | loop 2.4s: figure-eight flight (22x7), 4 wing frames at 6 flaps/loop, eye-light trail, moon dust | none | C3 world-depth；sec: C2, C8 | spatial-adapt | batch-1；sample `bat` → `code-fx:oblique/bat` | Batch-1 case: an extra moving world actor — figure-eight path in the ground plane at a fixed height z, wing frames from loop phase, fading trail points left in world space and sorted by depth. New UID code-fx:oblique/bat. [R; dispatch G7] |
| `pixelfx:critters/bird` | Bird | loop 2.4s | A+W | loop; world point moves on a closed path, phase-wrapped | none | C3 world-depth；sec: C2, C8 | spatial-adapt | pending | Flying critter loop: world item on a closed path at height z, wing/flap animation from loop phase; depth sorted against actors/props. [C; dispatch G7] |
| `pixelfx:critters/butterfly` | Butterfly | loop 3.2s | A+W | loop; world point moves on a closed path, phase-wrapped | none | C3 world-depth；sec: C2, C8 | spatial-adapt | pending | Flying critter loop: world item on a closed path at height z, wing/flap animation from loop phase; depth sorted against actors/props. [C; dispatch G7] |
| `pixelfx:critters/eyeball` | Eyeball | loop 3.2s | A+W | loop; world point moves on a closed path, phase-wrapped | none | C3 world-depth；sec: C2, C8 | spatial-adapt | pending | Flying critter loop: world item on a closed path at height z, wing/flap animation from loop phase; depth sorted against actors/props. [P; dispatch G7] |
| `pixelfx:critters/fish-school` | Fish school | loop 4.8s | A+W | loop 3.2-4.8s: fish swim in schools / jellyfish pulse through open water | none | NEW-1 underwater volume；sec: C3, C8 | needs-new-capability | pending | Genuinely new capability needed: an underwater volume/area scene mode (water tint, caustics, volume bounds). Driver UID: critters/fish-school; critters/jellyfish shares the same requirement. Not needed for the land oblique camera; park until an underwater scene is specified. [P; dispatch GP2] |
| `pixelfx:critters/flying-skull` | Flying skull | loop 2.4s | A+W | loop; world point moves on a closed path, phase-wrapped | none | C3 world-depth；sec: C2, C8 | spatial-adapt | pending | Flying critter loop: world item on a closed path at height z, wing/flap animation from loop phase; depth sorted against actors/props. [P; dispatch G7] |
| `pixelfx:critters/frog` | Frog | loop 2.6s | G+A+W | loop; world point moves on a closed path, phase-wrapped | none | C3 world-depth；sec: C1, C8 | spatial-adapt | pending | Ground critter loop: hops/slithers along the ground plane; ground-point depth sorting + ground contact shadow; no z except hop arcs. [P; dispatch G7] |
| `pixelfx:critters/ghost` | Ghost | loop 2.4s | A+W | loop; world point moves on a closed path, phase-wrapped | none | C3 world-depth；sec: C2, C8 | spatial-adapt | pending | Flying critter loop: world item on a closed path at height z, wing/flap animation from loop phase; depth sorted against actors/props. [P; dispatch G7] |
| `pixelfx:critters/jellyfish` | Jellyfish | loop 3.2s | A+W | loop 3.2-4.8s: fish swim in schools / jellyfish pulse through open water | none | NEW-1 underwater volume；sec: C3, C8 | needs-new-capability | pending | Genuinely new capability needed: an underwater volume/area scene mode (water tint, caustics, volume bounds). Driver UID: critters/fish-school; critters/jellyfish shares the same requirement. Not needed for the land oblique camera; park until an underwater scene is specified. [P; dispatch GP2] |
| `pixelfx:critters/slime` | Slime | loop 1.8s | G+A+W | loop; world point moves on a closed path, phase-wrapped | none | C3 world-depth；sec: C1, C8 | spatial-adapt | pending | Ground critter loop: hops/slithers along the ground plane; ground-point depth sorting + ground contact shadow; no z except hop arcs. [P; dispatch G7] |
| `pixelfx:critters/snake` | Snake | loop 2.4s | G+A+W | loop; world point moves on a closed path, phase-wrapped | none | C3 world-depth；sec: C1, C8 | spatial-adapt | pending | Ground critter loop: hops/slithers along the ground plane; ground-point depth sorting + ground contact shadow; no z except hop arcs. [P; dispatch G7] |
| `pixelfx:critters/wisp` | Wisp | loop 3.2s | A+W | loop; world point moves on a closed path, phase-wrapped | none | C3 world-depth；sec: C2, C8 | spatial-adapt | pending | Flying critter loop: world item on a closed path at height z, wing/flap animation from loop phase; depth sorted against actors/props. [P; dispatch G7] |

---

## 4. 后续批次分发建议（223 条 pending）

### 4.1 分批总览

| 批次 | 主题 | 能力 | pending 条数 | 首个候选（前 4 条） | 可复用样板 / 开工前提 |
|---|---|---|---:|---|---|
| G2 | Ground-area one-shots (C1) | C1 | 46 | `fire/fire-ring`、`explosions/barrel-explosion`、`explosions/cartoon-pow`、`explosions/dirt-explosion` | 复用 ice-spikes / big-explosion / heal-aoe 的 ground-front 数学；先抽读 3 条确认地面 footprint。 |
| G3 | Vertical props & beams (C2/C5/C8) | C2 | 37 | `fire/brazier`、`fire/candle`、`fire/fire-tornado`、`fire/flame-pillar` | 复用 campfire / loot-beam / waterfall 的 prop+z 组合；loop 条目必须过 C8 无缝 wrap 用例。 |
| G4 | Projectiles & moves (C2/C3/C5/C9) | C2 | 33 | `moves/arrow-shot`、`moves/dash-strike`、`moves/earth-stomp`、`moves/fireball-throw` | 复用基线 fireball-throw（已有 gallery 卡片）与 batch-1 sword-combo/chain-lightning 的 cue/多目标捕获；moves 全部按 cue 时间表重写。 |
| G5 | Melee & actor-relative (C4) | C4 | 22 | `melee/claw-swipe`、`melee/dagger-flurry`、`melee/double-slash`、`melee/hammer-smash` | 复用 heavy-landing/uppercut 的 relativeOrder 拆分；先做 melee 全家桶（同一弧线参数化）。 |
| G6 | Status auras & body overlays (C4/C6) | C4 | 24 | `ice/freeze`、`lightning/charge-up`、`lightning/electrified`、`scifi/glitch` | 复用 stunned/root-snare/disintegrate 的贴身前弧 + 身体像素回调；需要宿主 pawn 像素接口（C6）。 |
| G7 | World movers & props (C3/C5) | C3 | 19 | `pickups/chest-open`、`pickups/coin-spin`、`pickups/collect-burst`、`pickups/crystal-shard` | 复用 bat/black-hole 的 world 深度排序与 pickup/chest 的 prop 层。 |
| G8 | Spawn / death / teleport (C6) | C6 | 9 | `spawn/coin-drop`、`spawn/dissolve-burn`、`spawn/poof`、`spawn/respawn-beam` | disintegrate 已把 C6 打通；其余是同一 bodyOf/rimOf/actorAlpha 数据流的变体。 |
| G9 | Screen-space weather loops (C7/C8) | C7 | 8 | `lightning/storm-cloud`、`weather/blizzard`、`weather/cherry-blossoms`、`weather/falling-leaves` | 复用 batch-1 rain 的 screen 层 + 地面落点 + 整 tile 平移；snow/blizzard/storm 为同构变体。 |
| G10 | Screen-compat (transitions/HUD) (C7) | C7 | 18 | `impacts/impact-frame`、`ui/achievement`、`ui/coin-collect`、`ui/combo-counter` | 全部是 screenMeta 全屏效果/HUD，按 iris 的处理直接同 UID 复用；需要一次性确定 perspective 标记与门禁规则（见 §5 开放问题）。 |
| GP1 | Parked: not-spatial (sky art) | - | 5 | `shadow/eclipse`、`weather/aurora`、`weather/clouds`、`weather/god-rays` | 不排期：天空美术无斜俯视承载面；只保留横版卡片。 |
| GP2 | Parked: needs new capability | - | 2 | `critters/fish-school`、`critters/jellyfish` | 不排期：需要水下场景模式（NEW-1）。 |
| **合计** | | | **223** | | 必须等于 pending 总数 223 |

排序建议：G4/G5（交互高频、已有样板最多）→ G2/G3（量大、能力同构）→ G6/G8（依赖 C6 宿主接口）→ G7/G9（世界/屏幕层）→ G10（screen-compat，低风险收尾）。每批 15–30 条，先把「首个候选」做通再横向铺开。

> 分批按「类别 + 共享能力/图案」聚类，因此个别条目的**主能力**与批次主题能力不同（例如 `explosions/cartoon-pow` 主能力 C10 文本、但和爆炸类一起排进 G2）；以每行 notes 末尾的 `dispatch Gx` 为唯一归属，§5.2 的校验命令即按该标记对 223 条 pending 做完整性/唯一性核对。

### 4.2 无法合理成为斜俯视空间特效的条目（逐条说明）

| 上游 UID | 理由 | 处理 |
|---|---|---|
| `pixelfx:shadow/eclipse` | Sky art: depicts the sky itself (moon/sun/corona above a horizon). A fixed top-down camera looks at the ground, so there is no surface to paint it on; keep as a horizontal-only gallery card. | 仅横版卡片（index-only） |
| `pixelfx:weather/aurora` | Sky art authored as a night-sky backdrop (origin y=180, full 320x180 scene). A fixed top-down camera has no sky surface; keep as horizontal-only cards rather than invent a spatial mapping. | 仅横版卡片（index-only） |
| `pixelfx:weather/clouds` | Sky art authored as a night-sky backdrop (origin y=180, full 320x180 scene). A fixed top-down camera has no sky surface; keep as horizontal-only cards rather than invent a spatial mapping. | 仅横版卡片（index-only） |
| `pixelfx:weather/god-rays` | Sky art authored as a night-sky backdrop (origin y=180, full 320x180 scene). A fixed top-down camera has no sky surface; keep as horizontal-only cards rather than invent a spatial mapping. | 仅横版卡片（index-only） |
| `pixelfx:weather/shooting-stars` | Sky art authored as a night-sky backdrop (origin y=180, full 320x180 scene). A fixed top-down camera has no sky surface; keep as horizontal-only cards rather than invent a spatial mapping. | 仅横版卡片（index-only） |
| `pixelfx:critters/fish-school` | Genuinely new capability needed: an underwater volume/area scene mode (water tint, caustics, volume bounds). Driver UID: critters/fish-school; critters/jellyfish shares the same requirement. Not needed for the land oblique camera; park until an underwater scene is specified. | 停放待 NEW-1 |
| `pixelfx:critters/jellyfish` | Genuinely new capability needed: an underwater volume/area scene mode (water tint, caustics, volume bounds). Driver UID: critters/fish-school; critters/jellyfish shares the same requirement. Not needed for the land oblique camera; park until an underwater scene is specified. | 停放待 NEW-1 |

### 4.3 全量 loop 清单与 wrap 前置条件（C8）

108 条 loop（上游 `meta.loop`）：`fire/brazier`、`fire/campfire`、`fire/candle`、`fire/fire-breath`、`fire/fire-tornado`、`fire/fireball`、`fire/flamethrower`、`fire/spirit-flame`、`fire/torch`、`water/bubbles`、`water/drip`、`water/fountain`、`water/rain-splash`、`water/ripples`、`water/water-jet`、`water/water-orb`、`water/waterfall`、`water/whirlpool`、`ice/blizzard-vortex`、`ice/frost-breath`、`ice/ice-crystal`、`ice/ice-lance`、`lightning/ball-lightning`、`lightning/electrified`、`lightning/plasma-ball`、`lightning/spark-arc`、`lightning/storm-cloud`、`lightning/tesla-coil`、`scifi/energy-core`、`scifi/force-field`、`scifi/glitch`、`scifi/hologram`、`scifi/jetpack`、`scifi/laser-grid`、`scifi/scanner`、`scifi/teleporter-pad`、`scifi/tractor-beam`、`projectiles/arrow`、`projectiles/bullet-tracer`、`projectiles/energy-disc`、`projectiles/laser-bolt`、`projectiles/muzzle-smg`、`projectiles/plasma-shot`、`projectiles/rocket`、`arcane/arcane-beam`、`arcane/arcane-orb`、`arcane/portal`、`arcane/rune-circle`、`arcane/spell-charge`、`holy/blessing`、`holy/divine-shield`、`holy/halo`、`holy/sunburst`、`shadow/black-hole`、`shadow/eclipse`、`shadow/necro-skulls`、`shadow/shadow-flames`、`shadow/soul-drain`、`shadow/void-orb`、`status/bleeding`、`status/burning`、`status/charmed`、`status/confused`、`status/cursed`、`status/frozen`、`status/haste`、`status/poisoned`、`status/rage`、`status/sleep`、`status/slowed`、`status/stunned`、`nature/leaf-storm`、`nature/poison-cloud`、`nature/tornado`、`nature/toxic-puddle`、`weather/aurora`、`weather/blizzard`、`weather/cherry-blossoms`、`weather/clouds`、`weather/falling-leaves`、`weather/fireflies`、`weather/fog`、`weather/god-rays`、`weather/rain`、`weather/shooting-stars`、`weather/snow`、`weather/storm`、`pickups/coin-spin`、`pickups/crystal-shard`、`pickups/gem-spin`、`pickups/heart-pickup`、`pickups/key-glint`、`pickups/loot-beam`、`pickups/potion`、`pickups/power-star`、`pickups/xp-orb`、`critters/bat`、`critters/bird`、`critters/butterfly`、`critters/eyeball`、`critters/fish-school`、`critters/flying-skull`、`critters/frog`、`critters/ghost`、`critters/jellyfish`、`critters/slime`、`critters/snake`、`critters/wisp`。

所有 loop 适配前必须通过同 3 个用例：① `frameAt(D-ε)` 与 `frameAt(0+ε)` 外观连续；② 随机位置由 `hash(seed, slot)` + 相位函数生成，禁止逐帧累积状态；③ 场类/平铺类噪声每个循环位移整数个 tile（`weather/_lib.js` 的 `trips()`/`field()` 口径）。上表 5 条 not-spatial 天空 loop（`shadow/eclipse`、`weather/aurora`、`weather/clouds`、`weather/god-rays`、`weather/shooting-stars`）不进入斜俯视改编，不适用该用例。

---

## 5. 校验与开放问题

### 5.1 244 条覆盖与唯一性（机器可校验）

在仓库/worktree 根目录执行（只依赖 Node，读取本文件与上游 index；只统计 §3 主表行 = 带 handling 列的行，避免把 §4.2 停放清单重复计入）：

```bash
node --input-type=module -e 'import{readFileSync}from"node:fs";const d=readFileSync("work/oblique/samples/BATCH1-ADAPTATION-MATRIX.md","utf8");const tbl=d.split("\n").filter(l=>/^\| \x60pixelfx:[a-z0-9-]+\/[a-z0-9-]+\x60/.test(l)&&/\| (spatial-adapt|screen-compat|needs-new-capability|not-spatial index-only) \|/.test(l));const rows=tbl.map(l=>l.match(/^\| \x60(pixelfx:[a-z0-9-]+\/[a-z0-9-]+)\x60/)[1]);const idx=[...readFileSync("references/pixelfx/src/fx/index.js","utf8").matchAll(/"([a-z0-9-]+\/[a-z0-9-]+)":/g)].map(m=>"pixelfx:"+m[1]);const u=new Set(rows);const missing=idx.filter(i=>!u.has(i));const extra=[...u].filter(i=>!idx.includes(i));const dupes=[...new Set(rows.filter((x,i)=>rows.indexOf(x)!==i))];const b1=tbl.filter(l=>l.includes("| batch-1；")).length;const pend=tbl.filter(l=>l.includes("| pending |")).length;console.log("table rows",rows.length,"unique",u.size,"index",idx.length,"missing",JSON.stringify(missing),"extra",JSON.stringify(extra),"dupes",JSON.stringify(dupes),"batch1",b1,"pending",pend);'
```

**本机实测输出（2026-12-04，Node v25.8.1）：**

```text
table rows 244 unique 244 index 244 missing [] extra [] dupes [] batch1 21 pending 223
```

### 5.2 分批完整性校验（pending 223 的完整且唯一划分）

```bash
node --input-type=module -e 'import{readFileSync}from"node:fs";const d=readFileSync("work/oblique/samples/BATCH1-ADAPTATION-MATRIX.md","utf8");const tbl=d.split("\n").filter(l=>/^\| \x60pixelfx:[a-z0-9-]+\/[a-z0-9-]+\x60/.test(l)&&/\| (spatial-adapt|screen-compat|needs-new-capability|not-spatial index-only) \|/.test(l));const pend=tbl.filter(l=>l.includes("| pending |"));const gs=pend.map(l=>l.match(/dispatch (G[0-9A-Z]+)\]/)[1]);const tally={};for(const g of gs)tally[g]=(tally[g]||0)+1;console.log("pending rows",pend.length,"with dispatch",gs.length,"groups",JSON.stringify(tally),"sum",Object.values(tally).reduce((a,b)=>a+b,0));'
```

输出：pending rows 223 with dispatch 223 groups {"G4":33,"G3":37,"G2":46,"G6":24,"G9":8,"G5":22,"G10":18,"G8":9,"GP1":5,"G7":19,"GP2":2} sum 223

### 5.3 能力覆盖校验（21 条 batch-1 覆盖 C1-C10）

```bash
node --input-type=module -e 'import{readFileSync}from"node:fs";const d=readFileSync("work/oblique/samples/BATCH1-ADAPTATION-MATRIX.md","utf8");const rows=d.split("\n").filter(l=>/^\| \x60pixelfx:[a-z0-9-]+\/[a-z0-9-]+\x60/.test(l)&&/\| batch-1；/.test(l));const caps=new Set();for(const l of rows){for(const m of l.matchAll(/\bC\d{1,2}\b/g))caps.add(m[0]);}console.log("batch-1 rows",rows.length,"capabilities",[...caps].sort((a,b)=>+a.slice(1)-+b.slice(1)).join(","),"count",caps.size);'
```

输出：batch-1 rows 21 capabilities C1,C2,C3,C4,C5,C6,C7,C8,C9,C10 count 10

### 5.4 开放问题（开工前需要 lead 决定）

1. **screen 层接线**（C7）：`BATCH1-CONTRACT.md` §4 已把 `layer:"screen"` 定义为「world 之后按数组顺序绘制、不投影不排序、不接受 groundPoint/actor/relativeOrder」；剩余是确认 `work/oblique/scene/scene.mjs` 与 gallery 的 buildPlan/renderPlan 按 ground → world → screen 顺序接线（lead 范围），以及 screen-compat 条目的 perspective 标记规则。
2. **screen-compat 的 perspective 标记**（C7/G10）：保留原 UID 的条目如何通过 `perspective:"oblique"` 门禁、是否需要新增「双视角兼容」标记，需要一次定义（影响 19 条 pending screen-compat）。
3. **宿主 pawn 像素接口**（C6）：`BATCH1-CONTRACT.md` §2 已定义 `characterPixels(actorId, time)`（返回可见像素/bounds，旧宿主可降级为纯粒子）与 §4 的 `replaceActor`（宿主不再画该角色，由替换项在其深度槽绘制）。剩余是把这套能力实装进场景宿主并验证降级路径；本矩阵只负责指出 `spawn/disintegrate` 等依赖它。
4. **上游 act 表演不迁移**：上游 73 条带 `export const act`（角色姿态/命中表演）。斜俯视样板只输出特效绘制项，宿主负责角色动画；因此这些条目的「角色表演节拍」在斜俯视卡片里由宿主 pawn 承担，本矩阵的能力只覆盖特效侧。G4/G5/G8 开工时应确认宿主是否有对应攻击/受击/死亡动画，否则卡片看起来会「有特效没动作」。
5. **字体/字形许可**（C10）：`core/font.js` 的 mini/big 字形随上游 MIT；复制到斜俯视样板时按 NOTICE 惯例保留署名（核心已含 Hugo Duprez/Patch 署名）。
6. **证据补齐**：223 条 `[P]/[C]` 条目在各自批次开工前抽读源码复核；若与本表判断冲突，以源码为准并回写本表（本文件是分发依据，不是不可变规范）。

---

## 6. 附：本轮方法产物（gitignored）

| 产物 | 路径 | 说明 |
|---|---|---|
| 全量 meta | `work/tmp/fx-meta.json` | 244 条动态 import 的 meta + exports |
| 渲染几何 profile | `work/tmp/fx-profile.json` / `work/tmp/fx-report.txt` | 每条 9 个时间点的像素统计（bbox/覆盖/上下分布/帧间变化） |
| 分类数据 | `work/tmp/matrix-data.mjs` | 本文件的唯一数据源（cluster → id 覆盖校验） |
| 生成脚本 | `work/tmp/generate-matrix.mjs` | 校验 244 覆盖 → 渲染本文 |
