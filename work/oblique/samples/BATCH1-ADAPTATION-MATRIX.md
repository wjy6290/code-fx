# Batch-1 斜俯视适配矩阵（pixelfx 244 条全量分类 · 交付对账 v2）

> 工作树：`G:/personal ai project/code-fx-worktrees/fx-oblique-first-batch`（分支 `codex/fx-oblique-first-batch` @ `d93b03a`）
> 上游：`references/pixelfx` @ `5294518ce7c72e48b6100a744596e0acf57f2826`（`src/fx/index.js` 244 条 / 21 分类）
> 配套契约：`work/oblique/samples/BATCH1-CONTRACT.md`（§1 sample 模块、§2 ctx、§3 scene、§4 绘制项、§7 loop）；场景能力见 `work/oblique/scene/README.md` §9
> 本文件用途：Batch-1（20 空间适配 + 1 screen-compat）的能力验证清单、**首轮已交付 2 条**、剩余 **221 条逐条分发依据**，以及下一轮可直接执行的派发单（§5）。
> 版本：v2（2026-12-04 验收复核）——交付对账 244 = 2 + 20 + 1 + 221；能力状态改为 available/landed；全表列对齐；新增 §5 下一轮派发单 + §6 机器校验。
> 写作日期：2026-12-04；生成脚本（gitignored）：`work/tmp/generate-matrix.mjs` + `work/tmp/matrix-data.mjs` + `work/tmp/verify-matrix.mjs`。

## 0. 摘要

### 0.1 交付对账（244 = 2 + 20 + 1 + 116 + 105）

| 项 | 数量 | 说明 |
|---|---:|---|
| 上游特效总数 | 244 | `src/fx/index.js` effects 映射（21 分类），本文件逐条覆盖 |
| 首轮已交付（previously delivered） | 2 | `pixelfx:holy/heal-aoe` → `code-fx:oblique/heal-aoe`；`pixelfx:moves/fireball-throw` → `code-fx:oblique/fireball-throw`（首轮样板，早于 Batch-1；**不在 pending**） |
| Batch-1 空间改编（本轮新交付） | 20 | 20 个新斜俯视 UID `code-fx:oblique/<sampleId>` |
| Batch-1 screen-compat | 1 | `pixelfx:transitions/iris` 保留原 UID（不新增卡片） |
| 全量扩充已交付（A–F，§4.4） | 116 | 逐批 status 见 §3；证据与 suite 见 §4.4 |
| 待分发（pending） | 105 | 221 - D；逐批归属见 §4.1/§4.4 |
| **合计对账** | **244** | 2 + 20 + 1 + 116 + 105 = 244 ✅ |
| 上游 loop:true | 108 | 斜俯视卡片必须自带循环与无缝 wrap（C8） |
| anchor 含 multi-target | 2 | 需要有序多目标挂点（C9） |
| 证据深度 [R] / [C] / [P] | 42 / 42 / 160 | 见 §1.4 |

### 0.2 handling × 交付状态交叉表

| handling | 全部 | 首轮已交付 | Batch-1 | 待分发 pending | 说明 |
|---|---:|---:|---:|---:|---|
| spatial-adapt | 218 | 2 | 20 | 196 | 可在斜俯视场景里重写空间关系（新 UID） |
| screen-compat | 19 | 0 | 1 | 18 | 屏幕空间、与机位无关，沿用上游 UID（iris 已交付） |
| needs-new-capability | 2 | 0 | 0 | 2 | 仅 NEW-1 水下体积；驱动 UID 见 §2.2/§5.4 |
| not-spatial index-only | 5 | 0 | 0 | 5 | 天空/背景美术，无承载面；只保留横版卡片（§5.3） |
| **合计** | **244** | **2** | **21** | **221** | 20 spatial + 1 iris = 21 batch-1；2 + 21 + 221 = 244 |

> 本表是 Batch-1 时点的交付交叉表快照（冻结）；全量扩充的逐批已交付/剩余以 §4.4 为准，不改写本表计数。

### 0.3 首轮已交付的 2 条（previously delivered，不进 pending）

| # | 上游 UID | 交付 UID | 源文件 / 画廊卡片 | 已验证能力 | 证据等级 |
|---:|---|---|---|---|---|
| 1 | `pixelfx:holy/heal-aoe` | `code-fx:oblique/heal-aoe` | `work/oblique/samples/fx/heal-aoe.mjs`；画廊卡片 `code-fx:oblique/heal-aoe`，`referenceEffectId = pixelfx:holy/heal-aoe` | C1 地面圆环等距到达；C2 加号在 z 上升；C5 施法瞬间 feet 锚点冻结 | [P] 本轮复核未重读上游源码；交付证据来自 round-1 样板 + 画廊卡片 |
| 2 | `pixelfx:moves/fireball-throw` | `code-fx:oblique/fireball-throw` | `work/oblique/samples/fx/fireball-throw.mjs`；画廊卡片 `code-fx:oblique/fireball-throw`，`referenceEffectId = pixelfx:moves/fireball-throw` | C2 z 抛物线飞行物；C5 hand@release + hit@impact 固定时刻捕获；C3 影子/尾迹世界深度 | [R] 本轮 §1.1 已读上游 `moves/fireball-throw.js` |

> 这两条是首轮（批次之前）交付的斜俯视样板，本矩阵只做交付登记与能力引用：**不属于** §4 的任何 pending 批次，也不计入 G2/G4。

### 0.4 Batch-1 的 21 条（20 空间改编 + 1 screen-compat）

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
| 源码逐条精读 | Batch-1 的 21 个模块（`arcane/arcane-beam.js`、`critters/bat.js`、`explosions/big-explosion.js`、`fire/campfire.js`、`holy/divine-shield.js`、`ice/ice-spikes.js`、`impacts/heavy-landing.js`、`lightning/chain-lightning.js`、`melee/uppercut.js`、`moves/sword-combo.js`、`nature/root-snare.js`、`pickups/loot-beam.js`、`projectiles/homing-missile.js`、`scifi/laser-grid.js`、`shadow/black-hole.js`、`spawn/disintegrate.js`、`status/stunned.js`、`ui/damage-number.js`、`water/waterfall.js`、`weather/rain.js`、`transitions/iris.js`），另加首轮已交付的 `moves/fireball-throw.js` | 21 个分类各至少 1 个**逐行读源码**的代表；batch-1 与 fireball-throw 为 `[R]` |
| 构成扫描（复用既有研究） | `work/composition/data/pixelfx-assets.json`（244 条：`category`/`features`/`subEffects`/`depth`，71 条 depth=source 人工复核） | 结构信号：form / act / drawBack / emitters / stages / moves cue；判定证据等级 `[C]` |
| 渲染几何 profile（本轮新增） | `work/tmp/profile-fx.mjs` → `work/tmp/fx-profile.json`：244 条每条约 9 个时间点用上游自带软件光栅器出帧，统计像素包围盒/覆盖率/相对 origin 的上下分布/帧间变化 | 区分「贴地形状 vs 高 z 竖向内容 vs 全屏内容」；辅助名称有歧义的条目 |
| 斜俯视契约 | `work/oblique/samples/README.md` §3（世界点/投影/layer/actor+relativeOrder）、`work/oblique/scene/README.md` §9（排序/挂点/贴身层/screen 层/角色像素） | 能力列（C1-C10）对应的实际接口 |
| Batch-1 开发契约 | `work/oblique/samples/BATCH1-CONTRACT.md`（§1 sample 模块、§2 ctx `resolveAnchor`/`characterPixels`、§3 `scene` 多目标/朝向位移/道具、§4 `ground\|world\|screen` 层 + `replaceActor`、§7 loop 契约） | 本矩阵 C1-C10 在 batch-1 里的**落地接口** |
| 能力落地证据 | `work/oblique/scene/scene.mjs`（screen 层 :92-103/:239-241/:386-395；characterPixels :204-218；replaceActor :113-119/:244-248）、`layout.mjs`（facing-aware moveAt/多目标/道具锚点）、`art.mjs`（`recordCharacterPixels`）；`node work/oblique/scene/test.mjs` 41 checks / 0 failures | §1.6 的 available/landed 判定；不再写成未来能力 |
| 画廊视角接入 | `gallery/sources/oblique.mjs`、`gallery/manifest.json`（现有 23 条 oblique 卡片：首轮 heal-aoe / fireball-throw / afterimage-recall + batch-1 20 条） | 新 UID 规则 `code-fx:oblique/<sampleId>`、`perspective:"oblique"` 与横版关联要求 |

**没做的事（保守声明）**：除 batch-1 的 21 条与首轮已交付的 2 条外，没有逐条重读 221 条 pending 的绘制细节；221 条的空间判断依据 = 上游 meta（duration/loop/bg/actor/tags/options）+ 既有构成扫描（结构、cue、drawBack）+ 本轮渲染 profile + 分类级代表性源码。名称/元数据无法区分的条目（如 `critters/eyeball` 是否悬空）按同分类代表的不变量归类，并在 notes 的 `[C]/[P]` 证据等级中标明。**本矩阵是分发/排期依据，不是逐像素复刻规格**；每个批次开工前仍需按 §4 的「首个候选」抽读源码确认。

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
| status | delivered-round1 / batch-1 / pending | **delivered-round1**=首轮（包之前）已交付的 2 条，不进 pending、不带 dispatch；**batch-1**=本分支交付范围（21 条：20 spatial + 1 iris screen-compat）；**pending**=后续批次（221 条，带 dispatch Gx） |
| notes | 文字 + `[R]/[C]/[P]`；pending 行尾另有 `dispatch Gx` | 判据、可复用样板、证据等级；**dispatch 只出现在 pending 行**，是 §4 的唯一归属依据 |

### 1.3 handling 取值

- **spatial-adapt**：把上游的横版屏幕布局重写为「地面形状 + z 高度 + 世界深度 + 贴身前后层」；新 UID `code-fx:oblique/<sampleId>`，`referenceEffectId` 指回上游横版卡片。首轮已交付的 `holy/heal-aoe`、`moves/fireball-throw` 与 batch-1 的 20 条都属于此类。
- **screen-compat**：上游本身就是全屏/屏幕空间效果（transitions 全部、`impacts/impact-frame`、HUD 类 UI）。它与机位无关，斜俯视侧可直接播放同一上游渲染器，**保留原 UID、不新增卡片**。batch-1 已用 `transitions/iris` 验证该口径（见 §5.1/§5.2），剩余 18 条进入下一轮派发单；该能力的落地层（screen 层）已在场景中可用。
- **needs-new-capability**：本矩阵只发现 1 类——水下体积/水下场景模式（`critters/fish-school` 驱动，`critters/jellyfish` 同需）。是**唯一未落地**的共享能力，见 §2.2/§5.4/§7.2。
- **not-spatial index-only**：天空/背景美术（极光、云、神光、流星、日食）。斜俯视机位看的是地面，没有「天空面」可承载；只保留横版卡片与索引，不进入斜俯视画廊（下一轮规则见 §5.3）。

### 1.4 证据等级

- `[R]` **survey/逐条读源码**（42 条）：本轮任务中打开并读过该上游模块，或该条与已读模块**共享同一实现入口且已由本轮读取/grep 确认**（如 10 条 transitions 全部 import `transitions/_lib.js` 的 `screenMeta`，本轮读过该 lib 与 iris 全文）。Batch-1 的 21 条全部为 R，另有同分类代表、transitions 簇与首轮 fireball-throw。
- `[C]` **复用既有构成扫描的逐条人工复核**（42 条）：`work/composition/data/pixelfx-assets.json` 中 `depth:"source"`（上一轮 71 条人工复核，含 12 个 moves 与 54 条 overall 基线）；本轮未重读，但结构/节拍判断沿用其行号证据。
- `[P]` **元数据 + 构成扫描批量 + 渲染 profile 推断**（160 条）：读的是 `meta`、tags、composition features 与本轮像素 profile，未逐条读绘制细节；按同分类代表的不变量归类。首轮 heal-aoe 本轮未重读上游，沿用该等级。

### 1.5 能力编号（§2 的列）

| 编号 | 能力 | 斜俯视口径（落地状态） |
|---|---|---|
| C1 | ground layer (static/dynamic ground shapes) | ground 层 + groundPoint；形状逐点投影（BATCH1-CONTRACT §4）；**available（已落地，见 §1.6）** |
| C2 | air / height (z) | world 层 + z；绘制位置 project({x,y,z})，z 只抬高度（§4/§5）；**available（已落地，见 §1.6）** |
| C3 | world depth sorting | world 层按地面接触点投影 Y 与角色/石柱一起排序（§4）；**available（已落地，见 §1.6）** |
| C4 | actor-relative front/back layers | actor + relativeOrder(-1/+1) 钉角色当前深度槽（§4）；**available（已落地，见 §1.6）** |
| C5 | moving actors / extra targets / prop anchors | resolveAnchor 任意时刻可查（§2/§6）；scene.actors 多目标 + scene.props，`moveAt(t,{facing})` 朝向相对位移；道具 `base`/`top` 锚点（§3/§9.1）；**available（已落地，见 §1.6）** |
| C6 | character pixel dissolve / replace | characterPixels(actorId,time) + replaceActor：宿主停止画该角色，由替换项绘其深度槽（§2/§4；scene.mjs:204-218）；**available（已落地，见 §1.6）** |
| C7 | screen-space layer (iris / damage number / near rain) | layer:"screen"：world 之后按数组顺序绘制，不投影不排序（§4；scene.mjs:92-103/239-241/386-395）；**available（已落地，见 §1.6）** |
| C8 | loop lifecycle + seam-free wrap | loop:true + frameAt 严格周期；跨两次周期 hash 相同、任何时刻非空（§1/§7）；**available（已落地，见 §1.6）** |
| C9 | multi-target ordered hits | scene.actors 额外目标 + 每人命中时刻固定锚点查询（§3/§6）；**available（已落地，见 §1.6）** |
| C10 | screen-fixed text | screen 层上的正立像素字（lib/pixel.mjs pixelText；不随投影缩放）；**available（已落地，见 §1.6）** |
| NEW-1 | underwater volume（新增，**已落地**） | 水体区域 bounds + 水色/焦散/气泡六层渲染；`scene.water` + `ctx.waterAt(worldPoint)`；驱动 UID `critters/fish-school` / `critters/jellyfish`（GP2 已交付，见 §5.4/§1.6） |

### 1.6 能力落地状态（available / landed）

| 能力 | 状态 | 落地证据（代码/测试） | 备注 |
|---|---|---|---|
| C1 ground layer | available（已落地） | batch-1 冰刺/爆炸/瀑布等样板；`scene.mjs` 投影 + ground 层分拣 :235-237、渲染顺序 :445-462 | 新地面形状一律逐点投影 |
| C2 air / height (z) | available（已落地） | batch-1 全部 z 条目（campfire/big-explosion/waterfall/laser-grid 等）；`project({x,y,z})` + world 分拣 | z 只抬绘制高度，groundPoint 不变 |
| C3 world depth sorting | available（已落地） | black-hole/bat/homing-missile 等；`scene.mjs` world 排序 :341-345 与角色/道具同列 | 同深度 tie-break 沿用首轮回归 |
| C4 actor-relative layers | available（已落地） | heavy-landing/uppercut/divine-shield/stunned/root-snare；`scene.mjs` 贴身层 :322-329（tier 排序） | relativeOrder 按角色当前深度槽 |
| C5 anchors / multi-target / props / facing | available（已落地） | `layout.mjs` 注册表 + `moveAt(t,{facing})` :173-178；`scene.mjs` 传入 facingSnapshot :260/324；道具 `base`/`top` 锚点（README §9.1）；`scene.test.mjs` #33/#34/#41 | 锚点任意时刻可查询，已捕获值冻结 |
| C6 characterPixels / replaceActor | available（已落地） | `scene.mjs` 注入 `characterPixels` :204-218、replaceActor 校验/去重 :113-119/:244-248；`art.mjs` `recordCharacterPixels`；`scene.test.mjs` #37/#38/#39 | 逐像素与宿主实画一致（含朝向/位移） |
| C7 screen layer | available（已落地） | `scene.mjs` screen 项校验 :92-103、分拣 :239-241、plan :386-395、渲染顺序 :445-462；`scene.test.mjs` #36；batch-1 rain/damage-number/iris 已用 | world 之后按数组顺序绘制，不排序 |
| C8 loop / wrap | available（已落地） | batch-1 10 条 loop 样板（campfire/arcane-beam/divine-shield/loot-beam/laser-grid/black-hole/stunned/waterfall/rain/bat）+ `work/gallery-test.mjs` 跨周期断言 | 108 条上游 loop 一律需要 |
| C9 multi-target ordered hits | available（已落地） | chain-lightning（batch-1，3 个有序目标）；`scene.actors` 注册表 + `resolveAnchor` 任意时刻 | 每个目标命中时刻独立 |
| C10 screen-fixed text | available（已落地） | damage-number（batch-1）；`lib/pixel.mjs` `pixelText`；屏幕层绘制 | 字形 MIT 署名保留 |
| NEW-1 underwater volume | available（已落地） | `layout.mjs` `normalizeWater`/`waterAt`/`clampToWater`（非法 volume 逐字段抛错）；`scene.mjs` 注入 `ctx.waterAt` + basin/caustics/volume/surface/tint/bubbles 层、240 相位量化；`scene/test.mjs` 47 checks（含 5 条 NEW-1）；`grow-gp2.test.mjs` 179 checks（AC-UW-1..6） | 2026-12-05 交付（delivered-gp2） |

> 结论：C1-C10 **全部 available/landed**；唯一曾缺失的 NEW-1 水下体积能力已于 2026-12-05 随 GP2 交付落地（驱动 UID `pixelfx:critters/fish-school`、`pixelfx:critters/jellyfish`，见 §1.6/§5.4），当前不存在未落地的共享能力。

---

## 2. 能力矩阵（Batch-1 验证了什么）

### 2.1 十项共享能力：契约、落地状态、Batch-1 证据、剩余依赖量

| 能力 | 共享契约/实现要点 | 落地状态 | Batch-1 验证条目 | 全部 / 首轮已交付 / Batch-1 / 待分发 | 剩余批次的主要驱动（示例 UID） | 风险/注意 |
|---|---|---|---|---|---|---|
| C1 ground layer (static/dynamic ground shapes) | ground 层 + groundPoint；形状逐点投影（BATCH1-CONTRACT §4） | available（landed） | `ice-spikes` | 35 / 1 / 1 / 33 | fire/fire-ring、nature/earth-spike、water/ripples、ice/frost-nova、arcane/mana-burst | 地面形状必须逐点投影；禁止沿用上游压扁的侧视椭圆。大面积 wash 用整数像素 + 抖动。 |
| C2 air / height (z) | world 层 + z；绘制位置 project({x,y,z})，z 只抬高度（§4/§5） | available（landed） | `big-explosion`、`waterfall`、`laser-grid`、`homing-missile`、`arcane-beam`、`loot-beam` | 96 / 1 / 6 / 89 | holy/holy-pillar、projectiles/cannonball、lightning/ball-lightning、water/fountain、shadow/void-orb | z 只影响绘制高度，groundPoint 永远贴地；空中项也要有 groundPoint 才能排序。 |
| C3 world depth sorting | world 层按地面接触点投影 Y 与角色/石柱一起排序（§4） | available（landed） | `black-hole`、`bat` | 11 / 0 / 2 / 9 | critters/bird、projectiles/flare、shadow/necro-skulls、pickups/chest-open、nature/boulder | 同深度 tie-break、跨深度线的拆分（见 afterimage 刀光回归）同样适用于飞行物/碎屑。 |
| C4 actor-relative front/back layers | actor + relativeOrder(-1/+1) 钉角色当前深度槽（§4） | available（landed） | `uppercut`、`heavy-landing`、`divine-shield`、`stunned`、`root-snare` | 39 / 0 / 5 / 34 | melee/sword-slash、status/burning、holy/blessing、scifi/force-field、nature/leaf-storm | relativeOrder 必须按角色**当前**深度槽判定；宿主层方向不同时在集成层翻转符号。 |
| C5 moving actors / extra targets / prop anchors | resolveAnchor 任意时刻可查（§2/§6）；scene.actors 多目标 + scene.props，`moveAt(t,{facing})` 朝向相对位移；道具 `base`/`top` 锚点（§3/§9.1） | available（landed） | `sword-combo` | 8 / 0 / 1 / 7 | moves/pistol-shots、arcane/arcane-missiles、spawn/coin-drop、water/water-jet、lightning/tesla-coil | `moveAt(t,{facing})`、多目标与道具 base/top 锚点**已落地**（layout.mjs:173-178、scene.mjs:260/324、scene.test.mjs #33/#34/#41）；注意已捕获锚点必须冻结。 |
| C6 character pixel dissolve / replace | characterPixels(actorId,time) + replaceActor：宿主停止画该角色，由替换项绘其深度槽（§2/§4；scene.mjs:204-218） | available（landed） | `disintegrate` | 13 / 0 / 1 / 12 | spawn/shatter-death、arcane/blink-in、scifi/warp-in、ice/freeze、holy/resurrection | `characterPixels` + `replaceActor` **已落地**（scene.mjs:204-218/113-119/244-248、scene.test.mjs #37-39）；纯函数实现（frameAt 可跳帧）下不能依赖逐帧累积状态。 |
| C7 screen-space layer (iris / damage number / near rain) | layer:"screen"：world 之后按数组顺序绘制，不投影不排序（§4；scene.mjs:92-103/239-241/386-395） | available（landed） | `rain`、`pixelfx:transitions/iris`（screen-compat） | 28 / 0 / 2 / 26 | weather/snow、transitions/blinds、ui/achievement、lightning/storm-cloud、weather/fog | screen 层**已落地**（scene.mjs:92-103/239-241/386-395、scene.test.mjs #36）；剩余是 screen-compat 交付证据，不再是能力缺口。 |
| C8 loop lifecycle + seam-free wrap | loop:true + frameAt 严格周期；跨两次周期 hash 相同、任何时刻非空（§1/§7） | available（landed） | `campfire` | 104 / 1 / 9 / 94（主+次，C8 横切） | 所有 108 条 loop：fire/brazier、pickups/xp-orb、critters/slime、weather/snow | 所有随机位置必须是相位的封闭函数；场类噪声每循环平移整数个 tile。 |
| C9 multi-target ordered hits | scene.actors 额外目标 + 每人命中时刻固定锚点查询（§3/§6） | available（landed） | `chain-lightning` | 1 / 0 / 1 / 0 | moves/pistol-shots、melee/dagger-flurry、arcane/arcane-missiles | 每个目标的命中时刻独立；目标排序与命中顺序一致；地面 scorch 每目标独立排序。 |
| C10 screen-fixed text | screen 层上的正立像素字（lib/pixel.mjs pixelText；不随投影缩放） | available（landed） | `damage-number` | 5 / 0 / 1 / 4 | ui/crit-number、ui/level-up、explosions/cartoon-pow、scifi/scanner | 字形来自上游 MIT 字体（core/font.js，NOTICE 已有署名）；复制时要保留署名；文本不随投影缩放。 |

> 口径说明：「全部 / 首轮已交付 / Batch-1 / 待分发」按**主能力**统计（每条只计 1 个主能力；C8 loop/wrap 例外，按主+次横切统计，因为它是 108 条 loop 的共同前置条件），四列恒有 `全部 = 首轮 + Batch-1 + 待分发`。首轮 2 条 = `holy/heal-aoe`（C1）+ `moves/fireball-throw`（C2）；Batch-1 21 条（20 spatial + iris）覆盖 C1-C10（C7 由 iris/damage-number/rain 三条验证）。
>
> **Batch-1 快照（冻结，勿随后续批次改数）**：上表「首轮已交付 / Batch-1 / 待分发」三列（即 d/b/p 拆分）是 batch-1 验收时的一次性快照，后续批次交付**不回填**；「全部」列恒等于 §3 的主能力行分布，由 `work/oblique/samples/tools/verify-matrix.mjs` 动态核对。逐批交付进度统一见 §4.4。

### 2.2 需要新增的共享能力（仅 1 类，附驱动 UID）

1. **NEW-1 underwater volume / 水下场景模式（已落地，2026-12-05）**。驱动：`pixelfx:critters/fish-school`（鱼群在水体中游动、焦散/气泡影响整个画面），`pixelfx:critters/jellyfish` 同需。落地内容：`scene.water` 体积/表面描述符、`ctx.waterAt` 查询、水色/焦散/气泡的 ground/world/screen 三层渲染、个体水体内约束与深度排序；交付条目 `code-fx:oblique/fish-school`、`code-fx:oblique/jellyfish`，验收方法 AC-UW-1..6 见 §5.4。
2. **已落地、不再算「新能力/未来项」**：`screen` 层（C7）、`characterPixels` + `replaceActor`（C6）、facing-aware `moveAt(t,{facing})` + props `base`/`top` + 多目标锚点（C5）——场景已支持并有 `node work/oblique/scene/test.mjs` 47 checks 断言（§1.6）。HUD 类不是新层，而是 screen-compat（§5.2）；天空美术不新增能力，而是 not-spatial（§5.3）。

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

> 列说明见 §1.2。notes 末尾 `[R/C/P]` 是证据等级；**只有 pending 行**带 `dispatch Gx`（§4 唯一归属）。首轮已交付 2 条 status 为 `delivered-round1`，不带 dispatch。

### moves（12）

| upstream UID | name | loop/duration | spatial layers | lifecycle/beats | anchor needs | shared capability or reusable pattern | handling | status | notes |
|---|---|---|---|---|---|---|---|---|---|
| `pixelfx:moves/arrow-shot` | Arrow shot | once 1.9s | A+W | once: wind-up, arrow flies 0.56-0.80s, hit spark 0.80, settle 1.9s | hand+hit | C2 air/z；sec: C3, C5 | spatial-adapt | delivered-g4；sample `arrow-shot` → `code-fx:oblique/arrow-shot` | 已交付（delivered G4）· Projectile move: hand→target line with z arc; hit spark + target hit point; reuse fireball-throw sample pattern (capture hand@release, hit@impact). [R; delivered G4; evidence work/oblique/samples/test/batch1-grow-g4.test.mjs; sample "arrow-shot" → `code-fx:oblique/arrow-shot`] |
| `pixelfx:moves/dash-strike` | Dash strike | once 2.3s | G+A+W | once: dash forward + slash 0.16, crit hit 0.22, recover 2.3s | hand+hit | C5 anchors (moving actor/multi-target/prop)；sec: C4, C9 | spatial-adapt | delivered-g4；sample `dash-strike` → `code-fx:oblique/dash-strike` | 已交付（delivered G4）· Moving caster: freeze launch/impact anchors per beat while the pawn translates; slash needs actor-relative front slot and the crit burst the target hit point. [R; delivered G4; evidence work/oblique/samples/test/batch1-grow-g4.test.mjs; sample "dash-strike" → `code-fx:oblique/dash-strike`] |
| `pixelfx:moves/earth-stomp` | Earth stomp | once 3.46s | G+A+W | once: stomp 0.06 → ground spikes wave out → crumble 3.46s | feet | C1 ground-shapes；sec: C2, C5 | spatial-adapt | delivered-g4；sample `earth-stomp` → `code-fx:oblique/earth-stomp` | 已交付（delivered G4）· Ground wave from the caster's feet: frost-line-like advance on the ground plane + spikes with z; reuse ice-spikes ground-front pattern. [R; delivered G4; evidence work/oblique/samples/test/batch1-grow-g4.test.mjs; sample "earth-stomp" → `code-fx:oblique/earth-stomp`] |
| `pixelfx:moves/fireball-throw` | Fireball throw | once 6.81s | G+A+W | once: charge 0.08-0.95 → throw 0.95 → fly 0.46 → hit 1.41 → aftermath 6.81s | hand+hit+feet | C2 air/z；sec: C5, C3 | spatial-adapt | delivered-round1；sample `fireball-throw` → `code-fx:oblique/fireball-throw` | PREVIOUSLY DELIVERED (round-1, earlier than batch-1): work/oblique/samples/fx/fireball-throw.mjs + gallery card code-fx:oblique/fireball-throw (referenceEffectId pixelfx:moves/fireball-throw). Removed from the pending pool (was G4). Deliverable capability proven by the round-1 sample, not queued again. [R; delivered round-1] |
| `pixelfx:moves/ground-pound` | Ground pound | once 3.82s | G+A+W | once: jump, slam 0.62, shockwave/debris 3.82s | feet | C1 ground-shapes；sec: C2, C5 | spatial-adapt | delivered-g4；sample `ground-pound` → `code-fx:oblique/ground-pound` | 已交付（delivered G4）· Airborne caster (must lift the pawn z) then ground slam: ground ring/crack + radial debris; ground shape and debris must sort independently. [R; delivered G4; evidence work/oblique/samples/test/batch1-grow-g4.test.mjs; sample "ground-pound" → `code-fx:oblique/ground-pound`] |
| `pixelfx:moves/holy-smite` | Holy smite | once 2.8s | A+W | once: light column strike at 0 → burst → fade 2.8s | hit | C2 air/z；sec: C1 | spatial-adapt | delivered-g4；sample `holy-smite` → `code-fx:oblique/holy-smite` | 已交付（delivered G4）· Vertical light strike on the target: z column + target hit point, ground glow at the foot. [R; delivered G4; evidence work/oblique/samples/test/batch1-grow-g4.test.mjs; sample "holy-smite" → `code-fx:oblique/holy-smite`] |
| `pixelfx:moves/ice-lance-throw` | Ice lance throw | once 4.34s | G+A+W | once: charge 0.06-0.8 → lance flight → snowflake burst at 1.14 → 4.34s | hand+hit | C2 air/z；sec: C5, C3 | spatial-adapt | delivered-g4；sample `ice-lance-throw` → `code-fx:oblique/ice-lance-throw` | 已交付（delivered G4）· Same 3-cue structure as fireball-throw (charge/fly/burst); target burst is an air burst plus ground frost. [R; delivered G4; evidence work/oblique/samples/test/batch1-grow-g4.test.mjs; sample "ice-lance-throw" → `code-fx:oblique/ice-lance-throw`] |
| `pixelfx:moves/lightning-call` | Lightning call | once 3s | A+W | once: sky bolt lands at 0, branches, ground scorch 3s | hit | C2 air/z；sec: C1 | spatial-adapt | delivered-g4；sample `lightning-call` → `code-fx:oblique/lightning-call` | 已交付（delivered G4）· Bolt from above the frame to the target: tall z line, ground impact scorch; the upper part may leave the design frame (host clips). [R; delivered G4; evidence work/oblique/samples/test/batch1-grow-g4.test.mjs; sample "lightning-call" → `code-fx:oblique/lightning-call`] |
| `pixelfx:moves/meteor-call` | Meteor call | once 6.43s | G+A+W | once: magic circle at 0 → meteor falls from 1.43 → ground blast 6.43s | feet+hit | C2 air/z；sec: C1, C3 | spatial-adapt | delivered-g4；sample `meteor-call` → `code-fx:oblique/meteor-call` | 已交付（delivered G4）· Two anchors: ground magic circle at the caster (C1) and a high-z meteor falling onto the target (C2/C3); both are independent world items. [R; delivered G4; evidence work/oblique/samples/test/batch1-grow-g4.test.mjs; sample "meteor-call" → `code-fx:oblique/meteor-call`] |
| `pixelfx:moves/pistol-shots` | Pistol shots | once 2.6s | A | once: 3 shot cycles at 0.14/0.42/0.70 (muzzle+tracer+hit each), 2.6s | hand+hit | C5 anchors (moving actor/multi-target/prop)；sec: C9, C2 | spatial-adapt | delivered-g4；sample `pistol-shots` → `code-fx:oblique/pistol-shots` | 已交付（delivered G4）· 9 cues over 3 cycles: muzzle flashes at the hand, tracers across, hit sparks at the target; needs ordered multi-hit capture (C9) and hand snapshots per shot. [R; delivered G4; evidence work/oblique/samples/test/batch1-grow-g4.test.mjs; sample "pistol-shots" → `code-fx:oblique/pistol-shots`] |
| `pixelfx:moves/rocket-launcher` | Rocket launcher | once 6.56s | A+W | once: muzzle 0.6 → rocket flight 0.56 → explosion 1.16 → 6.56s | hand+hit | C2 air/z；sec: C5, C3 | spatial-adapt | delivered-g4；sample `rocket-launcher` → `code-fx:oblique/rocket-launcher` | 已交付（delivered G4）· Rocket arc with muzzle smoke and target blast; same structure as fireball-throw with a longer/heavier tail. [R; delivered G4; evidence work/oblique/samples/test/batch1-grow-g4.test.mjs; sample "rocket-launcher" → `code-fx:oblique/rocket-launcher`] |
| `pixelfx:moves/sword-combo` | Sword combo | once 2.98s | A+W | once: slash 0 → double 0.5 → cleave 1.04 (step +10 each) → finish 2.98s | hand+hit | C5 anchors (moving actor/multi-target/prop)；sec: C4, C9 | spatial-adapt | batch-1；sample `sword-combo` → `code-fx:oblique/sword-combo` | Batch-1 case: 3 cue choreography with forward steps — proves moving-actor anchor capture, per-beat hand/hit snapshots and actor-relative slash slots. New gallery UID code-fx:oblique/sword-combo. [R; batch-1] |

### fire（12）

| upstream UID | name | loop/duration | spatial layers | lifecycle/beats | anchor needs | shared capability or reusable pattern | handling | status | notes |
|---|---|---|---|---|---|---|---|---|---|
| `pixelfx:fire/brazier` | Brazier | loop 3s | G+A+W | loop; continuous emitter (particle lifetimes 0.3-3s); phase-wrapped seam | prop | C2 air/z；sec: C1, C5, C8 | spatial-adapt | delivered-g3；sample `brazier` → `code-fx:oblique/brazier` | 已交付（delivered G3）· Static prop emitter (brazier/candle/torch/spirit wisp): prop anchor + z flames/smoke/embers + small ground light pool; loop seam must not pop. [C; delivered G3; evidence work/oblique/samples/test/grow-g3.test.mjs; sample "brazier" → `code-fx:oblique/brazier`] |
| `pixelfx:fire/campfire` | Campfire | loop 3s | G+A+W | loop 3s: 11 tongues + smoke/embers, crossed-log prop, warm ground pool | prop | C8 loop/wrap；sec: C1, C2, C5 | spatial-adapt | batch-1；sample `campfire` → `code-fx:oblique/campfire` | Batch-1 case: crossed-log prop (two world-anchored logs, X footprint) + height-scaled tongues + ground light; proves loop wrap for an ambient prop. New UID code-fx:oblique/campfire. [R; batch-1] |
| `pixelfx:fire/candle` | Candle | loop 4s | G+A+W | loop; continuous emitter (particle lifetimes 0.3-3s); phase-wrapped seam | prop | C2 air/z；sec: C1, C5, C8 | spatial-adapt | delivered-g3；sample `candle` → `code-fx:oblique/candle` | 已交付（delivered G3）· Static prop emitter (brazier/candle/torch/spirit wisp): prop anchor + z flames/smoke/embers + small ground light pool; loop seam must not pop. [C; delivered G3; evidence work/oblique/samples/test/grow-g3.test.mjs; sample "candle" → `code-fx:oblique/candle`] |
| `pixelfx:fire/fire-breath` | Fire breath | loop 1.5s | A+W | loop; continuous emitter (particle lifetimes 0.3-3s); phase-wrapped seam | hand | C2 air/z；sec: C5, C8 | spatial-adapt | delivered-g4；sample `fire-breath` → `code-fx:oblique/fire-breath` | 已交付（delivered G4）· Directional cone/stream from the hand or mouth: capture the hand anchor per frame, emit along facing in the ground plane with z spread; the flame sheet is one world item. [C; delivered G4; evidence work/oblique/samples/test/batch1-grow-g4.test.mjs; sample "fire-breath" → `code-fx:oblique/fire-breath`] |
| `pixelfx:fire/fire-ring` | Fire ring | once 3.9s | G+A+W | once: ring expands on the ground, fire rises at the rim 3.9s | feet | C1 ground-shapes；sec: C2, C4 | spatial-adapt | pending | Ground nova ring around the caster: identical to heal-aoe ring math; fire ring can be actor-relative front/back split when it crosses the body. [P; dispatch G2] |
| `pixelfx:fire/fire-tornado` | Fire tornado | loop 2s | G+A+W | loop; continuous emitter (particle lifetimes 0.3-3s); phase-wrapped seam | none | C2 air/z；sec: C1, C3, C8 | spatial-adapt | delivered-g3；sample `fire-tornado` → `code-fx:oblique/fire-tornado` | 已交付（delivered G3）· Stationary fire vortex: ground ring + tall z funnel; the funnel is one world item, embers orbit inside it (depth order). [C; delivered G3; evidence work/oblique/samples/test/grow-g3.test.mjs; sample "fire-tornado" → `code-fx:oblique/fire-tornado`] |
| `pixelfx:fire/fireball` | Fireball | loop 1.2s | A+W | loop 1.2s; blob flicker, no travel (travel comes from the cue) | hand | C2 air/z；sec: C3, C8 | spatial-adapt | delivered-g4；sample `fireball` → `code-fx:oblique/fireball` | 已交付（delivered G4）· Projectile body loop; in oblique it is a z-arc item supplied by a move (see moves/fireball-throw). [C; delivered G4; evidence work/oblique/samples/test/batch1-grow-g4.test.mjs; sample "fireball" → `code-fx:oblique/fireball`] |
| `pixelfx:fire/flame-pillar` | Flame pillar | once 5s | G+A+W | once: ground crack → column erupts → falls back (5s) | feet | C2 air/z；sec: C1 | spatial-adapt | delivered-g3；sample `flame-pillar` → `code-fx:oblique/flame-pillar` | 已交付（delivered G3）· Ground eruption column: ground scorch ring + z column + falling embers. [P; delivered G3; evidence work/oblique/samples/test/grow-g3.test.mjs; sample "flame-pillar" → `code-fx:oblique/flame-pillar`] |
| `pixelfx:fire/flamethrower` | Flamethrower | loop 1.6s | A+W | loop; continuous emitter (particle lifetimes 0.3-3s); phase-wrapped seam | hand | C2 air/z；sec: C5, C8 | spatial-adapt | delivered-g4；sample `flamethrower` → `code-fx:oblique/flamethrower` | 已交付（delivered G4）· Directional cone/stream from the hand or mouth: capture the hand anchor per frame, emit along facing in the ground plane with z spread; the flame sheet is one world item. [C; delivered G4; evidence work/oblique/samples/test/batch1-grow-g4.test.mjs; sample "flamethrower" → `code-fx:oblique/flamethrower`] |
| `pixelfx:fire/meteor` | Meteor | once 5s | A+W | once: burning rock falls, impacts, fire/debris settle 5s | hit | C2 air/z；sec: C1, C3 | spatial-adapt | delivered-g4；sample `meteor` → `code-fx:oblique/meteor` | 已交付（delivered G4）· Falling projectile + ground impact; pair of z-arc item and ground blast (same pattern as moves/meteor-call). [P; delivered G4; evidence work/oblique/samples/test/batch1-grow-g4.test.mjs; sample "meteor" → `code-fx:oblique/meteor`] |
| `pixelfx:fire/spirit-flame` | Spirit flame | loop 3s | A+W | loop; continuous emitter (particle lifetimes 0.3-3s); phase-wrapped seam | prop | C2 air/z；sec: C5, C8 | spatial-adapt | delivered-g3；sample `spirit-flame` → `code-fx:oblique/spirit-flame` | 已交付（delivered G3）· Floating spirit wisp: world item hovering at z; no ground contact except a faint light pool. [C; delivered G3; evidence work/oblique/samples/test/grow-g3.test.mjs; sample "spirit-flame" → `code-fx:oblique/spirit-flame`] |
| `pixelfx:fire/torch` | Torch | loop 2s | G+A+W | loop; continuous emitter (particle lifetimes 0.3-3s); phase-wrapped seam | prop | C2 air/z；sec: C1, C5, C8 | spatial-adapt | delivered-g3；sample `torch` → `code-fx:oblique/torch` | 已交付（delivered G3）· Static prop emitter (brazier/candle/torch/spirit wisp): prop anchor + z flames/smoke/embers + small ground light pool; loop seam must not pop. [C; delivered G3; evidence work/oblique/samples/test/grow-g3.test.mjs; sample "torch" → `code-fx:oblique/torch`] |

### explosions（12）

| upstream UID | name | loop/duration | spatial layers | lifecycle/beats | anchor needs | shared capability or reusable pattern | handling | status | notes |
|---|---|---|---|---|---|---|---|---|---|
| `pixelfx:explosions/barrel-explosion` | Barrel explosion | once 5.2s | G+A+W | once; burst (flash + fire/smoke) then debris/scorch settle | hit | C2 air/z；sec: C1, C3 | spatial-adapt | pending | Ground blast at a fixed world point: ground scorch/ring/dust + z fireball/smoke/debris; drawBack/front split already tells which debris goes behind the actor. [C; dispatch G2] |
| `pixelfx:explosions/big-explosion` | Big explosion | once 7.2s | G+A+W | once 7.2s: white dome → 3 detonations 0/0.13/0.25 climbing → mushroom column, rocks, burning ground | hit | C2 air/z；sec: C1, C3 | spatial-adapt | batch-1；sample `big-explosion` → `code-fx:oblique/big-explosion` | Batch-1 case: the full layered family — ground dome/ring/dust pool, z fireball + 118px smoke column, rocks/brands in world depth, scorch decals left behind. New UID code-fx:oblique/big-explosion. [R; batch-1] |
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
| `pixelfx:water/bubbles` | Bubbles | loop 4s | G+A | loop 4s: vent bubbles rise from the seabed | prop | C2 air/z；sec: C5, C8 | spatial-adapt | delivered-g3；sample `bubbles` → `code-fx:oblique/bubbles` | 已交付（delivered G3）· Underwater vent prop: a fixed vent at a ground point, bubbles rising in z; reads in a water area without the underwater volume (see parked fish/jellyfish). [P; delivered G3; evidence work/oblique/samples/test/grow-g3.test.mjs; sample "bubbles" → `code-fx:oblique/bubbles`] |
| `pixelfx:water/drip` | Drip | loop 1.6s | G+A | loop 1.6s: drips fall from above, puddle ripples | none | C2 air/z；sec: C1, C8 | spatial-adapt | delivered-g3；sample `drip` → `code-fx:oblique/drip` | 已交付（delivered G3）· Drip from an off-screen ceiling/rock: drop starts at high z, lands on a ground puddle; source is above the design frame. [P; delivered G3; evidence work/oblique/samples/test/grow-g3.test.mjs; sample "drip" → `code-fx:oblique/drip`] |
| `pixelfx:water/fountain` | Fountain | loop 2s | G+A+W | loop 2s: prop basin + upward jet + falling droplets | prop | C2 air/z；sec: C1, C5, C8 | spatial-adapt | delivered-g3；sample `fountain` → `code-fx:oblique/fountain` | 已交付（delivered G3）· Properte fountain: basin (ground disc) + z jet; droplets land back into the basin. [P; delivered G3; evidence work/oblique/samples/test/grow-g3.test.mjs; sample "fountain" → `code-fx:oblique/fountain`] |
| `pixelfx:water/geyser` | Geyser | once 5s | G+A | once 5s: ground opens, column erupts, steam settles | feet | C2 air/z；sec: C1 | spatial-adapt | delivered-g3；sample `geyser` → `code-fx:oblique/geyser` | 已交付（delivered G3）· Ground eruption column at a world point; ground ring + tall z column + falling droplets. [P; delivered G3; evidence work/oblique/samples/test/grow-g3.test.mjs; sample "geyser" → `code-fx:oblique/geyser`] |
| `pixelfx:water/rain-splash` | Rain splash | loop 2.4s | G+A | loop 2.4s: drops hit puddles, crown splashes, ripples | none | C1 ground-shapes；sec: C7, C8 | spatial-adapt | pending | Water-surface impacts across an area: ground-plane splash crowns + rings; pairs with weather/rain (batch-1) as the near-ground part. [P; dispatch G2] |
| `pixelfx:water/ripples` | Ripples | loop 2s | G | loop 2s: overlapping rings on a water surface | none | C1 ground-shapes；sec: C8 | spatial-adapt | pending | Best-fit ground-plane case: concentric rings on a surface; draw projected rings instead of squashed side-view ellipses. [P; dispatch G2] |
| `pixelfx:water/splash` | Splash | once 2.5s | G+A | once 2.5s: impact splash, droplets, foam residue | hit | C1 ground-shapes；sec: C2 | spatial-adapt | pending | Liquid impact at a world point: ground wet patch + z droplets. [P; dispatch G2] |
| `pixelfx:water/water-jet` | Water jet | loop 1s | A | loop 1s: directional jet/spray along the hand axis | hand | C2 air/z；sec: C5, C8 | spatial-adapt | delivered-g3；sample `water-jet` → `code-fx:oblique/water-jet` | 已交付（delivered G3）· Directional jet (hose): emit from a hand/prop anchor along facing, with gravity droplets onto the ground. [C; delivered G3; evidence work/oblique/samples/test/grow-g3.test.mjs; sample "water-jet" → `code-fx:oblique/water-jet`] |
| `pixelfx:water/water-orb` | Water orb | loop 3s | A+W | loop 3s: floating orb with orbiting droplets | prop | C2 air/z；sec: C5, C8 | spatial-adapt | delivered-g3；sample `water-orb` → `code-fx:oblique/water-orb` | 已交付（delivered G3）· Floating orb prop at z; orbit droplets need depth order. [P; delivered G3; evidence work/oblique/samples/test/grow-g3.test.mjs; sample "water-orb" → `code-fx:oblique/water-orb`] |
| `pixelfx:water/waterfall` | Waterfall | loop 2s | G+A+W | loop 2s: sheet falls from the outcrop, foam churns, spray/mist, rings on the pool | prop | C2 air/z；sec: C1, C5, C8 | spatial-adapt | batch-1；sample `waterfall` → `code-fx:oblique/waterfall` | Batch-1 case: fixed prop (rock outcrop) holds the drop lip; water falls in z (sheet lanes), lands in a ground-plane pool with rings/mist. Proves prop anchors + vertical sheet + loop wrap. New UID code-fx:oblique/waterfall. [R; batch-1] |
| `pixelfx:water/wave-crash` | Wave crash | once 3.2s | G+A+W | once 3.2s: wave front advances, crashes, foam/spray | feet | C1 ground-shapes；sec: C2 | spatial-adapt | pending | Advancing water front: a moving ground-plane line/band + z foam crest; do not reuse the side-view surf silhouette. [P; dispatch G2] |
| `pixelfx:water/whirlpool` | Whirlpool | loop 3s | G | loop 3s: spiral bands + foam streams | none | C1 ground-shapes；sec: C8 | spatial-adapt | pending | Upstream tags include top-down: a vortex field is already authored in a plane, so it is the closest thing to a direct oblique ground reuse (project/scale only). [C; dispatch G2] |

### ice（10）

| upstream UID | name | loop/duration | spatial layers | lifecycle/beats | anchor needs | shared capability or reusable pattern | handling | status | notes |
|---|---|---|---|---|---|---|---|---|---|
| `pixelfx:ice/blizzard-vortex` | Blizzard vortex | loop 2s | G+A | loop 2s: snow tornado + ground whiteout | none | C2 air/z；sec: C1, C8 | spatial-adapt | pending | Vortex column with a ground footprint: ground cold wash + tall z swirl. [P; dispatch G2] |
| `pixelfx:ice/freeze` | Freeze | once 4s | A+W | once 4s: ice creeps up the body, seals, cracks and breaks | target-relative | C4 actor-relative layers；sec: C6, C8 | spatial-adapt | pending | Encases the target: ice block around the body needs front/back split around the sprite plus body alpha handling (actor stays visible through the transparent block). [P; dispatch G6] |
| `pixelfx:ice/frost-breath` | Frost breath | loop 1.2s | A | loop 1.2s: directional cone of frost | hand | C2 air/z；sec: C5, C8 | spatial-adapt | delivered-g3；sample `frost-breath` → `code-fx:oblique/frost-breath` | 已交付（delivered G3）· Directional cone from the mouth/hand along facing; z spread plus ground frost line. [P; delivered G3; evidence work/oblique/samples/test/grow-g3.test.mjs; sample "frost-breath" → `code-fx:oblique/frost-breath`] |
| `pixelfx:ice/frost-nova` | Frost nova | once 3.4s | G+A | once 3.4s: nova ring + snowflakes + crystals hold and melt | feet | C1 ground-shapes；sec: C2 | spatial-adapt | pending | Ground nova around the caster (direct heal-aoe pattern): ring radius is a time function, crystals rise at swept ground points. [C; dispatch G2] |
| `pixelfx:ice/ice-crystal` | Ice crystal | loop 3s | A+W | loop 3s: floating crystal with glints | prop | C2 air/z；sec: C5, C8 | spatial-adapt | delivered-g3；sample `ice-crystal` → `code-fx:oblique/ice-crystal` | 已交付（delivered G3）· Floating pickup/prop crystal: world item at z with a small ground light. [C; delivered G3; evidence work/oblique/samples/test/grow-g3.test.mjs; sample "ice-crystal" → `code-fx:oblique/ice-crystal`] |
| `pixelfx:ice/ice-lance` | Ice lance | loop 0.8s | A+W | loop 0.8s: lance body + cold motes (travel supplied by the cue) | hand | C2 air/z；sec: C3, C8 | spatial-adapt | delivered-g4；sample `ice-lance` → `code-fx:oblique/ice-lance` | 已交付（delivered G4）· Projectile body: z-arc item flown by a move (see moves/ice-lance-throw). [C; delivered G4; evidence work/oblique/samples/test/batch1-grow-g4.test.mjs; sample "ice-lance" → `code-fx:oblique/ice-lance`] |
| `pixelfx:ice/ice-shatter` | Ice shatter | once 2.8s | A+W | once: burst and falling shards/flakes | hit | C2 air/z；sec: C3 | spatial-adapt | pending | Small air burst of shards/flakes at a hit point; mostly z spread + depth order, small ground frost. [P; dispatch G2] |
| `pixelfx:ice/ice-spikes` | Ice spikes | once 3s | G+A+W | once 3s: frost line races to reach 0.04-0.48, clusters burst in a rising wave, flash 1.36, shatter 1.42, melt 1.75+ | feet | C1 ground-shapes；sec: C2, C3 | spatial-adapt | batch-1；sample `ice-spikes` → `code-fx:oblique/ice-spikes` | Batch-1 case: ground front (frost line + crack crust) advances along the ground plane; blades rise in z at world stations; shatter panes/shards need depth order. New UID code-fx:oblique/ice-spikes. [R; batch-1] |
| `pixelfx:ice/icicle-fall` | Icicle fall | once 2.6s | A | once 2.6s: icicles form above, fall, shatter on the ground | hit | C2 air/z；sec: C1 | spatial-adapt | delivered-g3；sample `icicle-fall` → `code-fx:oblique/icicle-fall` | 已交付（delivered G3）· Sources are above the frame: spikes spawn at high z, fall onto a ground target, shatter — vertical z column only. [P; delivered G3; evidence work/oblique/samples/test/grow-g3.test.mjs; sample "icicle-fall" → `code-fx:oblique/icicle-fall`] |
| `pixelfx:ice/snowflake-burst` | Snowflake burst | once 3.2s | A+W | once: burst and falling shards/flakes | hit | C2 air/z；sec: C3 | spatial-adapt | pending | Small air burst of shards/flakes at a hit point; mostly z spread + depth order, small ground frost. [P; dispatch G2] |

### lightning（11）

| upstream UID | name | loop/duration | spatial layers | lifecycle/beats | anchor needs | shared capability or reusable pattern | handling | status | notes |
|---|---|---|---|---|---|---|---|---|---|
| `pixelfx:lightning/ball-lightning` | Ball lightning | loop 4s | A+W | loop 4s: hovering ball, trails and discharges | none | C2 air/z；sec: C8 | spatial-adapt | delivered-g3；sample `ball-lightning` → `code-fx:oblique/ball-lightning` | 已交付（delivered G3）· Hovering ball at z: one world item; discharge arcs stay in the item's depth slot. [C; delivered G3; evidence work/oblique/samples/test/grow-g3.test.mjs; sample "ball-lightning" → `code-fx:oblique/ball-lightning`] |
| `pixelfx:lightning/chain-lightning` | Chain lightning | once 1.8s | G+A+W | once 1.8s: wind 0.12, three ordered hops on(i)=0.17/0.24/0.31, hold to 0.78, break 0.94, ash 1.8 | hand+multi-target | C9 multi-target hits；sec: C2, C5, C3 | spatial-adapt | batch-1；sample `chain-lightning` → `code-fx:oblique/chain-lightning` | Batch-1 case: proves ordered multi-target capture — hand→t1→t2→t3 with per-target hit flash, crawling arcs and a ground scorch under each target; every target is an independent world/anchor. New UID code-fx:oblique/chain-lightning. [R; batch-1] |
| `pixelfx:lightning/charge-up` | Charge up | once 2.7s | A+W | once 2.7s: charge sucks light in, release burst | target-relative | C4 actor-relative layers；sec: C2 | spatial-adapt | pending | Actor charge aura: streaks converge on the body from all around at hand/chest height (z), front/back split around the sprite. [P; dispatch G6] |
| `pixelfx:lightning/electrified` | Electrified | loop 2s | A+W | loop 2s: arcs crawl over the body + ground zaps | target-relative | C4 actor-relative layers；sec: C2, C8 | spatial-adapt | pending | Status arcs hugging the actor silhouette: sample the host pawn's body pixels to seed arc endpoints; back/front split. [P; dispatch G6] |
| `pixelfx:lightning/lightning-strike` | Lightning strike | once 3s | A+W | once 3s: sky bolt, branches, ground scorch, thunder rings | hit | C2 air/z；sec: C1 | spatial-adapt | pending | Full-height bolt to a ground point: a tall z path with ground impact; the bolt top leaves the design frame. [P; dispatch G2] |
| `pixelfx:lightning/plasma-ball` | Plasma ball | loop 3s | A+W | loop; continuous emitter (particle lifetimes 0.3-3s); phase-wrapped seam | prop | C2 air/z；sec: C5, C8 | spatial-adapt | delivered-g3；sample `plasma-ball` → `code-fx:oblique/plasma-ball` | 已交付（delivered G3）· Machine prop with electric arcs: fixed prop anchor + z arc strands; tesla coil/jacobs ladder read as world props, not screen overlays. [C; delivered G3; evidence work/oblique/samples/test/grow-g3.test.mjs; sample "plasma-ball" → `code-fx:oblique/plasma-ball`] |
| `pixelfx:lightning/spark-arc` | Spark arc | loop 2s | A+W | loop; continuous emitter (particle lifetimes 0.3-3s); phase-wrapped seam | prop | C2 air/z；sec: C5, C8 | spatial-adapt | delivered-g3；sample `spark-arc` → `code-fx:oblique/spark-arc` | 已交付（delivered G3）· Machine prop with electric arcs: fixed prop anchor + z arc strands; tesla coil/jacobs ladder read as world props, not screen overlays. [C; delivered G3; evidence work/oblique/samples/test/grow-g3.test.mjs; sample "spark-arc" → `code-fx:oblique/spark-arc`] |
| `pixelfx:lightning/storm-cloud` | Storm cloud | loop 3s | S+A | loop 3s: cloud, rain, flash and bolts, one bolt per cycle | screen-fixed | C7 screen layer；sec: C2, C8 | spatial-adapt | pending | Localized storm: screen-space weather overlay (rain/flash) plus world bolts striking ground points; reuse rain (batch-1) screen layer and C2 bolts. [C; dispatch G9] |
| `pixelfx:lightning/tesla-coil` | Tesla coil | loop 2.4s | A+W | loop; continuous emitter (particle lifetimes 0.3-3s); phase-wrapped seam | prop | C2 air/z；sec: C5, C8 | spatial-adapt | delivered-g3；sample `tesla-coil` → `code-fx:oblique/tesla-coil` | 已交付（delivered G3）· Machine prop with electric arcs: fixed prop anchor + z arc strands; tesla coil/jacobs ladder read as world props, not screen overlays. [C; delivered G3; evidence work/oblique/samples/test/grow-g3.test.mjs; sample "tesla-coil" → `code-fx:oblique/tesla-coil`] |
| `pixelfx:lightning/thunderclap` | Thunderclap | once 1.9s | G+A | once 1.9s: clap flash, ring shockwave, arcs crawl outward | feet | C1 ground-shapes；sec: C2, C4 | spatial-adapt | pending | Ground shockwave from the caster's feet: projected ring + arcs on the ground; split around the body if it crosses it. [P; dispatch G2] |
| `pixelfx:lightning/zap-hit` | Zap hit | once 0.9s | A | once; single hit burst then quick decay | hit | C2 air/z；sec: C4 | spatial-adapt | pending | Small hit arc at a target/hit point; a screen-facing arc quad at z (billboard) with depth drop into the actor. [P; dispatch G2] |

### scifi（12）

| upstream UID | name | loop/duration | spatial layers | lifecycle/beats | anchor needs | shared capability or reusable pattern | handling | status | notes |
|---|---|---|---|---|---|---|---|---|---|
| `pixelfx:scifi/emp-blast` | EMP blast | once 3.2s | G+A | once 3.2s: pulse ring expands, glitch band, arcs | feet | C1 ground-shapes；sec: C2 | spatial-adapt | pending | Ground EMP pulse: expanding projected ring + short z arcs; no terrain deformation. [P; dispatch G2] |
| `pixelfx:scifi/energy-core` | Energy core | loop 2.4s | A+W | loop; continuous emitter (particle lifetimes 0.3-3s); phase-wrapped seam | prop | C2 air/z；sec: C5, C8 | spatial-adapt | delivered-g3；sample `energy-core` → `code-fx:oblique/energy-core` | 已交付（delivered G3）· Reactor orb prop: hovering z orb + ground light + orbiting motes in depth order. [P; delivered G3; evidence work/oblique/samples/test/grow-g3.test.mjs; sample "energy-core" → `code-fx:oblique/energy-core`] |
| `pixelfx:scifi/force-field` | Force field | loop 2.4s | A+W | loop; continuous aura/overlay around the actor | target-relative | C4 actor-relative layers；sec: C2, C8 | spatial-adapt | pending | Dome/hex barrier around the actor: back half behind the sprite, front half in front (relativeOrder ±1); same net as divine-shield. [P; dispatch G2] |
| `pixelfx:scifi/glitch` | Glitch | loop 2.4s | A+W | loop 2.4s: bursts tear/RGB-split the body | target-relative | C6 body-pixel replace；sec: C4 | spatial-adapt | pending | Actor pixel corruption: upstream hides the stock actor (actorAlpha=0) and slices its bitmap; needs host pawn pixel access by row (same primitive as C6). [C; dispatch G6] |
| `pixelfx:scifi/hologram` | Hologram | loop 4s | A+W | loop; continuous emitter (particle lifetimes 0.3-3s); phase-wrapped seam | prop | C2 air/z；sec: C5, C8 | spatial-adapt | delivered-g3；sample `hologram` → `code-fx:oblique/hologram` | 已交付（delivered G3）· Projector prop + floating wireframe display above it: ground projector footprint + z billboard display. [C; delivered G3; evidence work/oblique/samples/test/grow-g3.test.mjs; sample "hologram" → `code-fx:oblique/hologram`] |
| `pixelfx:scifi/jetpack` | Jetpack | loop 2s | A+W | loop; continuous emitter (particle lifetimes 0.3-3s); phase-wrapped seam | hand | C2 air/z；sec: C5, C8 | spatial-adapt | delivered-g3；sample `jetpack` → `code-fx:oblique/jetpack` | 已交付（delivered G3）· Thruster flames attached to the pawn's back/feet: capture a body anchor per frame, emit downward z jets; behind the actor by default (relativeOrder -1). [C; delivered G3; evidence work/oblique/samples/test/grow-g3.test.mjs; sample "jetpack" → `code-fx:oblique/jetpack`] |
| `pixelfx:scifi/laser-grid` | Laser grid | loop 3s | G+A+W | loop 3s: three beams slide/scissor at heights -14/-31/-48 between two posts; sweepers sweep the floor; scorch trail | prop | C2 air/z；sec: C1, C5, C8 | spatial-adapt | batch-1；sample `laser-grid` → `code-fx:oblique/laser-grid` | Batch-1 case: two steel posts are props; beams are world lines at z between them (not ground lines); floor sweepers are ground-plane scorch + sparks. Proves prop anchors + height + ground sweep + loop wrap. New UID code-fx:oblique/laser-grid. [R; batch-1] |
| `pixelfx:scifi/scanner` | Scanner | loop 3.2s | A+W | loop 3.2s: brackets lock, scan line sweeps, readout panel | target-relative | C10 screen-fixed text；sec: C4, C3 | spatial-adapt | delivered-g3；sample `scanner` → `code-fx:oblique/scanner` | 已交付（delivered G3）· Target-anchored scan HUD: bracket/panel are screen-fixed text/graphics around a world point (C10 + C4); scan line is a z sweep. No ground content. [C; delivered G3; evidence work/oblique/samples/test/grow-g3.test.mjs; sample "scanner" → `code-fx:oblique/scanner`] |
| `pixelfx:scifi/teleporter-pad` | Teleporter pad | loop 2.4s | G+A | loop; continuous emitter (particle lifetimes 0.3-3s); phase-wrapped seam | prop | C1 ground-shapes；sec: C2, C8 | spatial-adapt | delivered-g3；sample `teleporter-pad` → `code-fx:oblique/teleporter-pad` | 已交付（delivered G3）· Ground pad (C1) + beam/glow column (C2): a good simple ground-layer loop case. [P; delivered G3; evidence work/oblique/samples/test/grow-g3.test.mjs; sample "teleporter-pad" → `code-fx:oblique/teleporter-pad`] |
| `pixelfx:scifi/tractor-beam` | Tractor beam | loop 3s | G+A | loop; continuous emitter (particle lifetimes 0.3-3s); phase-wrapped seam | prop | C2 air/z；sec: C1, C8 | spatial-adapt | delivered-g3；sample `tractor-beam` → `code-fx:oblique/tractor-beam` | 已交付（delivered G3）· Vertical beam from a ground emitter lifting debris: ground footprint + z beam, debris in depth order. [P; delivered G3; evidence work/oblique/samples/test/grow-g3.test.mjs; sample "tractor-beam" → `code-fx:oblique/tractor-beam`] |
| `pixelfx:scifi/warp-in` | Warp in | once 3s | G+A | once: beam collapses/expands, actor appears/disappears | feet | C6 body-pixel replace；sec: C2 | spatial-adapt | pending | Teleport arrival/departure: body replace + vertical beam at the feet; actorAlpha drives visibility (C6/C4). [P; dispatch G6] |
| `pixelfx:scifi/warp-out` | Warp out | once 2.6s | G+A | once: beam collapses/expands, actor appears/disappears | feet | C6 body-pixel replace；sec: C2 | spatial-adapt | pending | Teleport arrival/departure: body replace + vertical beam at the feet; actorAlpha drives visibility (C6/C4). [P; dispatch G6] |

### melee（12）

| upstream UID | name | loop/duration | spatial layers | lifecycle/beats | anchor needs | shared capability or reusable pattern | handling | status | notes |
|---|---|---|---|---|---|---|---|---|---|
| `pixelfx:melee/claw-swipe` | Claw swipe | once 0.9s | A+W | once ~0.75-2.1s: wind-up, dash arc, hit, recover | hand+hit | C4 actor-relative layers；sec: C5 | spatial-adapt | delivered-g5；sample `claw-swipe` → `code-fx:oblique/claw-swipe` | 已交付（delivered G5）· Single-arc slash weapon move: author the arc in the ground plane around the hand (projected crescent), split by current actor depth into relativeOrder -1/+1; impact at the target hit point. [P; delivered G5; evidence work/oblique/samples/test/batch1-grow-g5.test.mjs; sample "claw-swipe" → `code-fx:oblique/claw-swipe`] |
| `pixelfx:melee/dagger-flurry` | Dagger flurry | once 0.95s | A+W | once 0.95s: 5 fast flurries + hit stop | hand+hit | C4 actor-relative layers；sec: C9, C5 | spatial-adapt | delivered-g5；sample `dagger-flurry` → `code-fx:oblique/dagger-flurry` | 已交付（delivered G5）· Flurry of short arcs: several actor-relative slash items in quick succession (multi-hit order within one target). [P; delivered G5; evidence work/oblique/samples/test/batch1-grow-g5.test.mjs; sample "dagger-flurry" → `code-fx:oblique/dagger-flurry`] |
| `pixelfx:melee/double-slash` | Double slash | once 0.8s | A+W | once ~0.75-2.1s: wind-up, dash arc, hit, recover | hand+hit | C4 actor-relative layers；sec: C5 | spatial-adapt | delivered-g5；sample `double-slash` → `code-fx:oblique/double-slash` | 已交付（delivered G5）· Single-arc slash weapon move: author the arc in the ground plane around the hand (projected crescent), split by current actor depth into relativeOrder -1/+1; impact at the target hit point. [P; delivered G5; evidence work/oblique/samples/test/batch1-grow-g5.test.mjs; sample "double-slash" → `code-fx:oblique/double-slash`] |
| `pixelfx:melee/hammer-smash` | Hammer smash | once 2s | G+A+W | once 1.9-2s: overhead arc, ground impact, debris/shockwave | hand+hit+feet | C4 actor-relative layers；sec: C1, C2 | spatial-adapt | delivered-g5；sample `hammer-smash` → `code-fx:oblique/hammer-smash` | 已交付（delivered G5）· Heavy overhead strike: big actor-relative arc + ground crack/shockwave where it lands (feet anchor), debris in world depth. [P; delivered G5; evidence work/oblique/samples/test/batch1-grow-g5.test.mjs; sample "hammer-smash" → `code-fx:oblique/hammer-smash`] |
| `pixelfx:melee/heavy-cleave` | Heavy cleave | once 1.9s | G+A+W | once 1.9-2s: overhead arc, ground impact, debris/shockwave | hand+hit+feet | C4 actor-relative layers；sec: C1, C2 | spatial-adapt | delivered-g5；sample `heavy-cleave` → `code-fx:oblique/heavy-cleave` | 已交付（delivered G5）· Heavy overhead strike: big actor-relative arc + ground crack/shockwave where it lands (feet anchor), debris in world depth. [P; delivered G5; evidence work/oblique/samples/test/batch1-grow-g5.test.mjs; sample "heavy-cleave" → `code-fx:oblique/heavy-cleave`] |
| `pixelfx:melee/scythe-reap` | Scythe reap | once 2.1s | A+W | once ~0.75-2.1s: wind-up, dash arc, hit, recover | hand+hit | C4 actor-relative layers；sec: C5 | spatial-adapt | delivered-g5；sample `scythe-reap` → `code-fx:oblique/scythe-reap` | 已交付（delivered G5）· Single-arc slash weapon move: author the arc in the ground plane around the hand (projected crescent), split by current actor depth into relativeOrder -1/+1; impact at the target hit point. [P; delivered G5; evidence work/oblique/samples/test/batch1-grow-g5.test.mjs; sample "scythe-reap" → `code-fx:oblique/scythe-reap`] |
| `pixelfx:melee/spear-sweep` | Spear sweep | once 1.5s | G+A+W | once 1.5s: low 360 sweep with dust | hand+feet | C4 actor-relative layers；sec: C1 | spatial-adapt | delivered-g5；sample `spear-sweep` → `code-fx:oblique/spear-sweep` | 已交付（delivered G5）· Low sweep: arc near the ground plane + dust ring; split front/back where it passes the legs. [P; delivered G5; evidence work/oblique/samples/test/batch1-grow-g5.test.mjs; sample "spear-sweep" → `code-fx:oblique/spear-sweep`] |
| `pixelfx:melee/spin-slash` | Spin slash | once 0.8s | A+W | once 0.8s: full 360 spin arc around the actor | hand | C4 actor-relative layers；sec: C5 | spatial-adapt | delivered-g5；sample `spin-slash` → `code-fx:oblique/spin-slash` | 已交付（delivered G5）· 360 arc: the ring must be depth-split at the actor's ground point (front half +1, far half -1) so the blade passes behind then in front. [P; delivered G5; evidence work/oblique/samples/test/batch1-grow-g5.test.mjs; sample "spin-slash" → `code-fx:oblique/spin-slash`] |
| `pixelfx:melee/sword-slash` | Sword slash | once 0.75s | A+W | once ~0.75-2.1s: wind-up, dash arc, hit, recover | hand+hit | C4 actor-relative layers；sec: C5 | spatial-adapt | delivered-g5；sample `sword-slash` → `code-fx:oblique/sword-slash` | 已交付（delivered G5）· Single-arc slash weapon move: author the arc in the ground plane around the hand (projected crescent), split by current actor depth into relativeOrder -1/+1; impact at the target hit point. [C; delivered G5; evidence work/oblique/samples/test/batch1-grow-g5.test.mjs; sample "sword-slash" → `code-fx:oblique/sword-slash`] |
| `pixelfx:melee/thrust` | Thrust | once 0.75s | A+W | once ~0.75-2.1s: wind-up, dash arc, hit, recover | hand+hit | C4 actor-relative layers；sec: C5 | spatial-adapt | delivered-g5；sample `thrust` → `code-fx:oblique/thrust` | 已交付（delivered G5）· Single-arc slash weapon move: author the arc in the ground plane around the hand (projected crescent), split by current actor depth into relativeOrder -1/+1; impact at the target hit point. [P; delivered G5; evidence work/oblique/samples/test/batch1-grow-g5.test.mjs; sample "thrust" → `code-fx:oblique/thrust`] |
| `pixelfx:melee/uppercut` | Uppercut | once 0.85s | A+W | once 0.85s: fist rises from the floor, crescent sweeps past the face, comic star at the top, sparks | hand+hit | C4 actor-relative layers；sec: C2, C5 | spatial-adapt | batch-1；sample `uppercut` → `code-fx:oblique/uppercut` | Batch-1 case: crescent rises in z from the floor past the body (needs front/back against the sprite) and ends in a comic impact star at the top; the star is a screen-facing billboard at z. New UID code-fx:oblique/uppercut. [R; batch-1] |
| `pixelfx:melee/whip-crack` | Whip crack | once 0.85s | A+W | once ~0.75-2.1s: wind-up, dash arc, hit, recover | hand+hit | C4 actor-relative layers；sec: C5 | spatial-adapt | delivered-g5；sample `whip-crack` → `code-fx:oblique/whip-crack` | 已交付（delivered G5）· Single-arc slash weapon move: author the arc in the ground plane around the hand (projected crescent), split by current actor depth into relativeOrder -1/+1; impact at the target hit point. [P; delivered G5; evidence work/oblique/samples/test/batch1-grow-g5.test.mjs; sample "whip-crack" → `code-fx:oblique/whip-crack`] |

### impacts（11）

| upstream UID | name | loop/duration | spatial layers | lifecycle/beats | anchor needs | shared capability or reusable pattern | handling | status | notes |
|---|---|---|---|---|---|---|---|---|---|
| `pixelfx:impacts/blunt-hit` | Blunt hit | once 0.9s | A+W | once; single hit burst then quick decay | hit | C2 air/z；sec: C3 | spatial-adapt | delivered-g5；sample `blunt-hit` → `code-fx:oblique/blunt-hit` | 已交付（delivered G5）· Hit-point burst: sparks/rings/star at the hit anchor in z, tiny ground dust; one world item at the hit point, no actor-relative layer needed. [P; delivered G5; evidence work/oblique/samples/test/batch1-grow-g5.test.mjs; sample "blunt-hit" → `code-fx:oblique/blunt-hit`] |
| `pixelfx:impacts/bullet-impact` | Bullet impact | once 1.4s | A+W | once; single hit burst then quick decay | hit | C2 air/z；sec: C3 | spatial-adapt | delivered-g5；sample `bullet-impact` → `code-fx:oblique/bullet-impact` | 已交付（delivered G5）· Hit-point burst: sparks/rings/star at the hit anchor in z, tiny ground dust; one world item at the hit point, no actor-relative layer needed. [P; delivered G5; evidence work/oblique/samples/test/batch1-grow-g5.test.mjs; sample "bullet-impact" → `code-fx:oblique/bullet-impact`] |
| `pixelfx:impacts/crit-hit` | Critical hit | once 0.9s | A+W | once; single hit burst then quick decay | hit | C2 air/z；sec: C3 | spatial-adapt | delivered-g5；sample `crit-hit` → `code-fx:oblique/crit-hit` | 已交付（delivered G5）· Hit-point burst: sparks/rings/star at the hit anchor in z, tiny ground dust; one world item at the hit point, no actor-relative layer needed. [P; delivered G5; evidence work/oblique/samples/test/batch1-grow-g5.test.mjs; sample "crit-hit" → `code-fx:oblique/crit-hit`] |
| `pixelfx:impacts/ground-slam` | Ground slam | once 3.2s | G+A+W | once 3.2s: slam, ground crack/shockwave, rocks | feet | C1 ground-shapes；sec: C2, C3 | spatial-adapt | pending | Ground slam at a point: projected crack/ring + z debris; the heavy-landing reference is one step up from this. [P; dispatch G2] |
| `pixelfx:impacts/heavy-landing` | Heavy landing | once 1.6s | G+A+W | once 1.6s: character lands at 0, floor dents/cracks, two dust rings roll out one after the other, pebbles hop | feet | C4 actor-relative layers；sec: C1, C5 | spatial-adapt | batch-1；sample `heavy-landing` → `code-fx:oblique/heavy-landing` | Batch-1 case: the cleanest actor-relative proof — the far halves of the two dust rings go behind the landing character (relativeOrder -1), near halves and pebbles in front (+1); dent/cracks are ground-plane. New UID code-fx:oblique/heavy-landing. [R; batch-1] |
| `pixelfx:impacts/hit-flash` | Hit flash | once 0.5s | S+W | once 0.5s: white/red flash and outline on the body | target-relative | C6 body-pixel replace；sec: C4 | spatial-adapt | pending | Body flash/recolor: the actor's own pixels are replaced for a few frames; needs pawn pixel access + additive flash, not a world item. [C; dispatch G6] |
| `pixelfx:impacts/hit-spark` | Hit spark | once 0.5s | A+W | once; single hit burst then quick decay | hit | C2 air/z；sec: C3 | spatial-adapt | delivered-g5；sample `hit-spark` → `code-fx:oblique/hit-spark` | 已交付（delivered G5）· Hit-point burst: sparks/rings/star at the hit anchor in z, tiny ground dust; one world item at the hit point, no actor-relative layer needed. [P; delivered G5; evidence work/oblique/samples/test/batch1-grow-g5.test.mjs; sample "hit-spark" → `code-fx:oblique/hit-spark`] |
| `pixelfx:impacts/impact-frame` | Impact frame | once 0.3s | S | once 0.3s: 2 white frames, 2 inverted, 4 speed-line frames (8-frame ladder) | screen-fixed | C7 screen layer | screen-compat | delivered-g10；keep-UID `pixelfx:impacts/impact-frame` | 已验证（delivered G10）· Full-frame anime impact (320x180, bg black, render profile cover=1.0): entirely camera-agnostic — release as same-UID screen-compat like transitions; no oblique re-authoring. [R; delivered G10; evidence work/oblique/scene/test/screen-compat.test.mjs; keep-UID（无新斜俯视卡片，横版卡片保留）] |
| `pixelfx:impacts/parry` | Parry | once 1s | A+W | once; single hit burst then quick decay | hit | C2 air/z；sec: C3 | spatial-adapt | delivered-g5；sample `parry` → `code-fx:oblique/parry` | 已交付（delivered G5）· Hit-point burst: sparks/rings/star at the hit anchor in z, tiny ground dust; one world item at the hit point, no actor-relative layer needed. [P; delivered G5; evidence work/oblique/samples/test/batch1-grow-g5.test.mjs; sample "parry" → `code-fx:oblique/parry`] |
| `pixelfx:impacts/ricochet` | Ricochet | once 1.1s | A+W | once 1.1s: bullet ricochets off a surface, sparks + tracer | hit | C2 air/z；sec: C3 | spatial-adapt | delivered-g5；sample `ricochet` → `code-fx:oblique/ricochet` | 已交付（delivered G5）· Bounce path + sparks: short world-space bounced line at z; mostly the same as projectiles/arrow with a hit anchor. [P; delivered G5; evidence work/oblique/samples/test/batch1-grow-g5.test.mjs; sample "ricochet" → `code-fx:oblique/ricochet`] |
| `pixelfx:impacts/shield-block` | Shield block | once 1.1s | A+W | once 1.1s: barrier ripple absorbs a hit at the front | target-relative | C4 actor-relative layers；sec: C2 | spatial-adapt | delivered-g5；sample `shield-block` → `code-fx:oblique/shield-block` | 已交付（delivered G5）· Barrier in front of the actor: a partial dome at z, front layer only, hit point drives the ripple center. [P; delivered G5; evidence work/oblique/samples/test/batch1-grow-g5.test.mjs; sample "shield-block" → `code-fx:oblique/shield-block`] |

### projectiles（13）

| upstream UID | name | loop/duration | spatial layers | lifecycle/beats | anchor needs | shared capability or reusable pattern | handling | status | notes |
|---|---|---|---|---|---|---|---|---|---|
| `pixelfx:projectiles/arrow` | Arrow | loop 0.6s | A+W | loop ~0.5-0.8s: projectile body + trail (travel supplied by a move) | hand+hit | C2 air/z；sec: C3, C8 | spatial-adapt | delivered-g4；sample `arrow` → `code-fx:oblique/arrow` | 已交付（delivered G4）· Projectile body loop: draw the body as a screen-facing sprite at project(groundPoint@z), trail along the ground-projected path; flight is supplied by moves/cues. [C; delivered G4; evidence work/oblique/samples/test/batch1-grow-g4.test.mjs; sample "arrow" → `code-fx:oblique/arrow`] |
| `pixelfx:projectiles/bullet-tracer` | Bullet tracer | loop 0.6s | A+W | loop ~0.5-0.8s: projectile body + trail (travel supplied by a move) | hand+hit | C2 air/z；sec: C3, C8 | spatial-adapt | delivered-g4；sample `bullet-tracer` → `code-fx:oblique/bullet-tracer` | 已交付（delivered G4）· Projectile body loop: draw the body as a screen-facing sprite at project(groundPoint@z), trail along the ground-projected path; flight is supplied by moves/cues. [C; delivered G4; evidence work/oblique/samples/test/batch1-grow-g4.test.mjs; sample "bullet-tracer" → `code-fx:oblique/bullet-tracer`] |
| `pixelfx:projectiles/cannonball` | Cannon shot | once 3.8s | A+W | once 3.8s: cannon flash, heavy ball arcs, impact | hand+hit | C2 air/z；sec: C3, C1 | spatial-adapt | delivered-g4；sample `cannonball` → `code-fx:oblique/cannonball` | 已交付（delivered G4）· Heavy projectile with a tall z arc and ground impact; same flight primitive as fireball-throw with more mass. [P; delivered G4; evidence work/oblique/samples/test/batch1-grow-g4.test.mjs; sample "cannonball" → `code-fx:oblique/cannonball`] |
| `pixelfx:projectiles/energy-disc` | Energy disc | loop 0.5s | A+W | loop ~0.5-0.8s: projectile body + trail (travel supplied by a move) | hand+hit | C2 air/z；sec: C3, C8 | spatial-adapt | delivered-g4；sample `energy-disc` → `code-fx:oblique/energy-disc` | 已交付（delivered G4）· Projectile body loop: draw the body as a screen-facing sprite at project(groundPoint@z), trail along the ground-projected path; flight is supplied by moves/cues. [C; delivered G4; evidence work/oblique/samples/test/batch1-grow-g4.test.mjs; sample "energy-disc" → `code-fx:oblique/energy-disc`] |
| `pixelfx:projectiles/flare` | Signal flare | once 5s | A+W | once 5s: flare launches high, hangs, drifts down | hand | C2 air/z；sec: C3, C8 | spatial-adapt | delivered-g4；sample `flare` → `code-fx:oblique/flare` | 已交付（delivered G4）· Signal flare: mostly vertical z travel with a burning trail; drawn as a world item above the ground point. [P; delivered G4; evidence work/oblique/samples/test/batch1-grow-g4.test.mjs; sample "flare" → `code-fx:oblique/flare`] |
| `pixelfx:projectiles/homing-missile` | Homing missile | once 3.8s | A+W | once 3.8s: launch at origin-relative (-130,-22), arc up to z-120, dive onto the target at origin, blast | hand+hit | C2 air/z；sec: C3, C5, C1 | spatial-adapt | batch-1；sample `homing-missile` → `code-fx:oblique/homing-missile` | Batch-1 case: authored relative to the target origin; a 3D cubic path (launch→over→dive) with a smoke trail hanging in the air, then a ground blast. Proves world-space 3D trajectories + trail depth + two anchors. New UID code-fx:oblique/homing-missile. [R; batch-1] |
| `pixelfx:projectiles/laser-bolt` | Laser bolt | loop 0.5s | A+W | loop ~0.5-0.8s: projectile body + trail (travel supplied by a move) | hand+hit | C2 air/z；sec: C3, C8 | spatial-adapt | delivered-g4；sample `laser-bolt` → `code-fx:oblique/laser-bolt` | 已交付（delivered G4）· Projectile body loop: draw the body as a screen-facing sprite at project(groundPoint@z), trail along the ground-projected path; flight is supplied by moves/cues. [C; delivered G4; evidence work/oblique/samples/test/batch1-grow-g4.test.mjs; sample "laser-bolt" → `code-fx:oblique/laser-bolt`] |
| `pixelfx:projectiles/magic-missile` | Magic missile | once 1.9s | A+W | once 1.9s: homing bolt volley | hand+hit | C2 air/z；sec: C3, C5 | spatial-adapt | delivered-g4；sample `magic-missile` → `code-fx:oblique/magic-missile` | 已交付（delivered G4）· Homing bolt: world-space curve at z toward the hit anchor; volley variants use ordered multi-target capture. [P; delivered G4; evidence work/oblique/samples/test/batch1-grow-g4.test.mjs; sample "magic-missile" → `code-fx:oblique/magic-missile`] |
| `pixelfx:projectiles/muzzle-pistol` | Pistol shot | once 1.8s | A+W | once/loop ~1-3.2s: muzzle flash, smoke, casing, sparks in windows | hand | C5 anchors (moving actor/multi-target/prop)；sec: C2 | spatial-adapt | delivered-g4；sample `muzzle-pistol` → `code-fx:oblique/muzzle-pistol` | 已交付（delivered G4）· Muzzle effect at the hand: capture hand anchor at the shot frame, emit flash/smoke/sparks in z; casings need a ground landing and depth order. One world item pinned to the hand. [C; delivered G4; evidence work/oblique/samples/test/batch1-grow-g4.test.mjs; sample "muzzle-pistol" → `code-fx:oblique/muzzle-pistol`] |
| `pixelfx:projectiles/muzzle-shotgun` | Shotgun blast | once 3.2s | A+W | once/loop ~1-3.2s: muzzle flash, smoke, casing, sparks in windows | hand | C5 anchors (moving actor/multi-target/prop)；sec: C2 | spatial-adapt | delivered-g4；sample `muzzle-shotgun` → `code-fx:oblique/muzzle-shotgun` | 已交付（delivered G4）· Muzzle effect at the hand: capture hand anchor at the shot frame, emit flash/smoke/sparks in z; casings need a ground landing and depth order. One world item pinned to the hand. [C; delivered G4; evidence work/oblique/samples/test/batch1-grow-g4.test.mjs; sample "muzzle-shotgun" → `code-fx:oblique/muzzle-shotgun`] |
| `pixelfx:projectiles/muzzle-smg` | SMG burst | loop 1s | A+W | once/loop ~1-3.2s: muzzle flash, smoke, casing, sparks in windows | hand | C5 anchors (moving actor/multi-target/prop)；sec: C2 | spatial-adapt | delivered-g4；sample `muzzle-smg` → `code-fx:oblique/muzzle-smg` | 已交付（delivered G4）· Muzzle effect at the hand: capture hand anchor at the shot frame, emit flash/smoke/sparks in z; casings need a ground landing and depth order. One world item pinned to the hand. [C; delivered G4; evidence work/oblique/samples/test/batch1-grow-g4.test.mjs; sample "muzzle-smg" → `code-fx:oblique/muzzle-smg`] |
| `pixelfx:projectiles/plasma-shot` | Plasma shot | loop 0.8s | A+W | loop ~0.5-0.8s: projectile body + trail (travel supplied by a move) | hand+hit | C2 air/z；sec: C3, C8 | spatial-adapt | delivered-g4；sample `plasma-shot` → `code-fx:oblique/plasma-shot` | 已交付（delivered G4）· Projectile body loop: draw the body as a screen-facing sprite at project(groundPoint@z), trail along the ground-projected path; flight is supplied by moves/cues. [C; delivered G4; evidence work/oblique/samples/test/batch1-grow-g4.test.mjs; sample "plasma-shot" → `code-fx:oblique/plasma-shot`] |
| `pixelfx:projectiles/rocket` | Rocket | loop 1.2s | A+W | loop 1.2s: rocket body + exhaust (travel supplied by a move) | hand+hit | C2 air/z；sec: C3, C8 | spatial-adapt | delivered-g4；sample `rocket` → `code-fx:oblique/rocket` | 已交付（delivered G4）· Rocket body/exhaust loop; travelled by moves/rocket-launcher. [C; delivered G4; evidence work/oblique/samples/test/batch1-grow-g4.test.mjs; sample "rocket" → `code-fx:oblique/rocket`] |

### spawn（10）

| upstream UID | name | loop/duration | spatial layers | lifecycle/beats | anchor needs | shared capability or reusable pattern | handling | status | notes |
|---|---|---|---|---|---|---|---|---|---|
| `pixelfx:spawn/coin-drop` | Coin drop | once 3s | A+W | once 3s: coins pop up and fall back to the ground, spin | hit | C2 air/z；sec: C1, C3 | spatial-adapt | pending | Loot spray: coins get a z arc and land on the ground; each coin is a small world item (depth order), landing bounce on the ground plane. [P; dispatch G8] |
| `pixelfx:spawn/disintegrate` | Disintegrate | once 3.4s | G+A+W | once 3.4s: charge/rim crackle, white flash 0.42, peel front from crown down 0.49-1.69, motes cool and drift | target-relative | C6 body-pixel replace；sec: C1, C4 | spatial-adapt | batch-1；sample `disintegrate` → `code-fx:oblique/disintegrate` | Batch-1 case: row-by-row pixel dissolve of the host body (bodyOf/rimOf + actorAlpha) with a floor flash ring (ground) and airborne motes. Proves the character-pixel-replace primitive on the oblique pawn. New UID code-fx:oblique/disintegrate. [R; batch-1] |
| `pixelfx:spawn/dissolve-burn` | Dissolve burn | once 3.6s | A+W | once; body charge/flash then pixel-level dissolve\|shatter | target-relative | C6 body-pixel replace；sec: C2, C3 | spatial-adapt | pending | Body consumed by fire / shattered into shards: same body-pixel access as disintegrate (actorAlpha hides the pawn), plus z embers or world-sorted shards. [P; dispatch G8] |
| `pixelfx:spawn/egg-hatch` | Egg hatch | once 3.1s | G+A+W | once 3.1s: egg rocks, cracks, hatches with light | prop | C5 anchors (moving actor/multi-target/prop)；sec: C1, C2 | spatial-adapt | delivered-g3；sample `egg-hatch` → `code-fx:oblique/egg-hatch` | 已交付（delivered G3）· Egg prop on the ground: prop footprint + cracks (ground) + shell pieces in world depth. [P; delivered G3; evidence work/oblique/samples/test/grow-g3.test.mjs; sample "egg-hatch" → `code-fx:oblique/egg-hatch`] |
| `pixelfx:spawn/poof` | Poof | once 1.6s | A+W | once 1.6s: cartoony smoke puff replaces the body | target-relative | C6 body-pixel replace；sec: C2 | spatial-adapt | pending | Despawn replacement cloud: body hidden (actorAlpha) and replaced by a z smoke puff — cheap C6 case. [P; dispatch G8] |
| `pixelfx:spawn/respawn-beam` | Respawn beam | once 2.5s | G+A | once 2.5s: beam scans down, body silhouettes in, actor appears | feet | C6 body-pixel replace；sec: C2, C1 | spatial-adapt | pending | Respawn: vertical scan beam + body silhouette + actorAlpha swap at the end; ground light ring at the feet. [P; dispatch G8] |
| `pixelfx:spawn/shatter-death` | Shatter death | once 3.3s | A+W | once; body charge/flash then pixel-level dissolve\|shatter | target-relative | C6 body-pixel replace；sec: C2, C3 | spatial-adapt | pending | Body consumed by fire / shattered into shards: same body-pixel access as disintegrate (actorAlpha hides the pawn), plus z embers or world-sorted shards. [P; dispatch G8] |
| `pixelfx:spawn/soul-rise` | Soul rise | once 3.2s | A+W | once 3.2s: body outline lifts and fades as a soul | target-relative | C6 body-pixel replace；sec: C2 | spatial-adapt | pending | Body-derived spirit (bodyOf/rimOf) rises in z and fades; actorAlpha stays 1 (pawn remains). [P; dispatch G8] |
| `pixelfx:spawn/spawn-portal` | Spawn portal | once 3.8s | G+A+W | once 3.8-4.6s: runes/cracks open, creature/silhouette rises, dust/rubble | feet | C1 ground-shapes；sec: C2, C3 | spatial-adapt | pending | Ground summoning: projected rune circle/crack field (C1) + rising silhouette/columns in z + rubble in world depth. [P; dispatch G2] |
| `pixelfx:spawn/summon-rise` | Summon rise | once 4.6s | G+A+W | once 3.8-4.6s: runes/cracks open, creature/silhouette rises, dust/rubble | feet | C1 ground-shapes；sec: C2, C3 | spatial-adapt | pending | Ground summoning: projected rune circle/crack field (C1) + rising silhouette/columns in z + rubble in world depth. [P; dispatch G2] |

### arcane（12）

| upstream UID | name | loop/duration | spatial layers | lifecycle/beats | anchor needs | shared capability or reusable pattern | handling | status | notes |
|---|---|---|---|---|---|---|---|---|---|
| `pixelfx:arcane/arcane-beam` | Arcane beam | loop 1.2s | A+W | loop 1.2s: white core beam 168px from the hand, twisting strands, source flare, end flare with sparks, floor light | hand+hit | C2 air/z；sec: C5, C3 | spatial-adapt | batch-1；sample `arcane-beam` → `code-fx:oblique/arcane-beam` | Batch-1 case: a beam is a world-space segment between hand anchor (z) and target hit anchor (z); core/strands/flares are screen-facing sprites along the projected segment; ground light pool at both ends. New UID code-fx:oblique/arcane-beam. [R; batch-1] |
| `pixelfx:arcane/arcane-missiles` | Arcane missiles | once 1.75s | A+W | once 1.75s: volley of homing bolts | hand+multi-target | C2 air/z；sec: C3, C9 | spatial-adapt | delivered-g4；sample `arcane-missiles` → `code-fx:oblique/arcane-missiles` | 已交付（delivered G4）· Volley: several z-arc projectiles with per-bolt offsets; ordered hit capture per bolt (C9) if targets differ. [P; delivered G4; evidence work/oblique/samples/test/batch1-grow-g4.test.mjs; sample "arcane-missiles" → `code-fx:oblique/arcane-missiles`] |
| `pixelfx:arcane/arcane-orb` | Arcane orb | loop 2.4s | G+A | loop; continuous emitter (particle lifetimes 0.3-3s); phase-wrapped seam | prop | C1 ground-shapes；sec: C2, C8 | spatial-adapt | delivered-g3；sample `arcane-orb` → `code-fx:oblique/arcane-orb` | 已交付（delivered G3）· Magic prop loop: ground rune circle/portal disc (C1) plus floating orb/rift in z (C2); the rune circle is a textbook projected ground shape. [P; delivered G3; evidence work/oblique/samples/test/grow-g3.test.mjs; sample "arcane-orb" → `code-fx:oblique/arcane-orb`] |
| `pixelfx:arcane/blink-in` | Blink in | once 1.4s | A+W | once: implode/fade + arrival/departure, actorAlpha swap | target-relative | C6 body-pixel replace；sec: C4 | spatial-adapt | pending | Teleport blink: body fade/replace (actorAlpha) + small z streak burst; no ground content. [P; dispatch G8] |
| `pixelfx:arcane/blink-out` | Blink out | once 1.6s | A+W | once: implode/fade + arrival/departure, actorAlpha swap | target-relative | C6 body-pixel replace；sec: C4 | spatial-adapt | pending | Teleport blink: body fade/replace (actorAlpha) + small z streak burst; no ground content. [P; dispatch G8] |
| `pixelfx:arcane/magic-circle-cast` | Magic circle cast | once 3.9s | G+A | once 1.8-3.9s: circle draws, column/burst erupts | feet | C1 ground-shapes；sec: C2 | spatial-adapt | pending | Cast circle on the ground + rising column/burst: projected rune disc with a z column. [P; dispatch G2] |
| `pixelfx:arcane/mana-burst` | Mana burst | once 1.8s | G+A | once 1.8-3.9s: circle draws, column/burst erupts | feet | C1 ground-shapes；sec: C2 | spatial-adapt | pending | Cast circle on the ground + rising column/burst: projected rune disc with a z column. [P; dispatch G2] |
| `pixelfx:arcane/portal` | Portal | loop 2.4s | G+A | loop; continuous emitter (particle lifetimes 0.3-3s); phase-wrapped seam | prop | C1 ground-shapes；sec: C2, C8 | spatial-adapt | delivered-g3；sample `portal` → `code-fx:oblique/portal` | 已交付（delivered G3）· Magic prop loop: ground rune circle/portal disc (C1) plus floating orb/rift in z (C2); the rune circle is a textbook projected ground shape. [P; delivered G3; evidence work/oblique/samples/test/grow-g3.test.mjs; sample "portal" → `code-fx:oblique/portal`] |
| `pixelfx:arcane/rune-circle` | Rune circle | loop 4s | G+A | loop; continuous emitter (particle lifetimes 0.3-3s); phase-wrapped seam | prop | C1 ground-shapes；sec: C2, C8 | spatial-adapt | delivered-g3；sample `rune-circle` → `code-fx:oblique/rune-circle` | 已交付（delivered G3）· Magic prop loop: ground rune circle/portal disc (C1) plus floating orb/rift in z (C2); the rune circle is a textbook projected ground shape. [P; delivered G3; evidence work/oblique/samples/test/grow-g3.test.mjs; sample "rune-circle" → `code-fx:oblique/rune-circle`] |
| `pixelfx:arcane/spell-charge` | Spell charge | loop 1.6s | A+W | loop 1.6s: rings/orb/arcs gather at the hand | hand | C2 air/z；sec: C5, C8 | spatial-adapt | delivered-g3；sample `spell-charge` → `code-fx:oblique/spell-charge` | 已交付（delivered G3）· Hand charge loop: rings and orb at the hand anchor in z; baseline fireball-throw sample already adapts this sub-effect. [C; delivered G3; evidence work/oblique/samples/test/grow-g3.test.mjs; sample "spell-charge" → `code-fx:oblique/spell-charge`] |
| `pixelfx:arcane/star-fall` | Star fall | once 2.5s | A+W | once 2.5s: stars fall from the sky onto the ground area | hit | C2 air/z；sec: C1, C3 | spatial-adapt | pending | Meteor-rain family: per-star z fall from above the frame onto a ground footprint. [P; dispatch G2] |
| `pixelfx:arcane/time-stop` | Time stop | once 3.6s | A+W | once 3.6s: clock face appears, hands spin, time shatters | target-relative | C2 air/z；sec: C3, C4 | spatial-adapt | delivered-g3；sample `time-stop` → `code-fx:oblique/time-stop` | 已交付（delivered G3）· Large clock sigil behind/around the caster: a screen-facing vertical billboard at z (its big circle reads as a wall-plane); needs front/back vs the actor and shatter shards in depth. [P; delivered G3; evidence work/oblique/samples/test/grow-g3.test.mjs; sample "time-stop" → `code-fx:oblique/time-stop`] |

### holy（10）

| upstream UID | name | loop/duration | spatial layers | lifecycle/beats | anchor needs | shared capability or reusable pattern | handling | status | notes |
|---|---|---|---|---|---|---|---|---|---|
| `pixelfx:holy/blessing` | Blessing | loop 3s | A+W | loop; continuous aura/overlay around the actor | target-relative | C4 actor-relative layers；sec: C2, C8 | spatial-adapt | delivered-g5；sample `blessing` → `code-fx:oblique/blessing` | 已交付（delivered G5）· Actor-attached buff glow: halo/rays/petals hover at head/body height (z) with front/back split; loop seam. [P; delivered G5; evidence work/oblique/samples/test/batch1-grow-g5.test.mjs; sample "blessing" → `code-fx:oblique/blessing`] |
| `pixelfx:holy/divine-shield` | Divine shield | loop 2.4s | A+W | loop 2.4s: gold film, rim, meridians turning like a globe, sheen sweep, sparkles | target-relative | C4 actor-relative layers；sec: C2, C8 | spatial-adapt | batch-1；sample `divine-shield` → `code-fx:oblique/divine-shield` | Batch-1 case: transparent sphere around the body — back hemisphere drawn behind the pawn (relativeOrder -1, faint/broken), front film in front (+1, translucent so the pawn shows through); z radius. New UID code-fx:oblique/divine-shield. [R; batch-1] |
| `pixelfx:holy/feather-burst` | Feather burst | once 3s | A+W | once 3s: feathers burst outward and drift down | hit | C2 air/z；sec: C3 | spatial-adapt | delivered-g5；sample `feather-burst` → `code-fx:oblique/feather-burst` | 已交付（delivered G5）· Air burst of feathers: z spread + slow fall; depth order for the near/far ones. [P; delivered G5; evidence work/oblique/samples/test/batch1-grow-g5.test.mjs; sample "feather-burst" → `code-fx:oblique/feather-burst`] |
| `pixelfx:holy/halo` | Halo | loop 2s | A+W | loop; continuous aura/overlay around the actor | target-relative | C4 actor-relative layers；sec: C2, C8 | spatial-adapt | delivered-g5；sample `halo` → `code-fx:oblique/halo` | 已交付（delivered G5）· Actor-attached buff glow: halo/rays/petals hover at head/body height (z) with front/back split; loop seam. [C; delivered G5; evidence work/oblique/samples/test/batch1-grow-g5.test.mjs; sample "halo" → `code-fx:oblique/halo`] |
| `pixelfx:holy/heal` | Heal | once 1.9s | A+W | loop; continuous aura/overlay around the actor | target-relative | C4 actor-relative layers；sec: C2, C8 | spatial-adapt | delivered-g5；sample `heal` → `code-fx:oblique/heal` | 已交付（delivered G5）· Actor-attached buff glow: halo/rays/petals hover at head/body height (z) with front/back split; loop seam. [P; delivered G5; evidence work/oblique/samples/test/batch1-grow-g5.test.mjs; sample "heal" → `code-fx:oblique/heal`] |
| `pixelfx:holy/heal-aoe` | Healing ring | once 2.9s | G+A | once 2.9s: seeds gather, healing ring expands along the ground, plus signs rise and fade | feet | C1 ground-shapes；sec: C2, C8 | spatial-adapt | delivered-round1；sample `heal-aoe` → `code-fx:oblique/heal-aoe` | PREVIOUSLY DELIVERED (round-1, earlier than batch-1): work/oblique/samples/fx/heal-aoe.mjs + gallery card code-fx:oblique/heal-aoe (referenceEffectId pixelfx:holy/heal-aoe). Removed from the pending pool (was G2). Its equal-distance ring-arrival math stays the canonical C1 pattern for the remaining ground novas. Evidence level unchanged: this review did not re-read the upstream module (round-1 delivery already had the source). [P; delivered round-1] |
| `pixelfx:holy/holy-pillar` | Holy pillar | once 3.5s | A+W | once 3.5s: sigil on the ground, light pillar erupts, rays | feet | C2 air/z；sec: C1 | spatial-adapt | delivered-g3；sample `holy-pillar` → `code-fx:oblique/holy-pillar` | 已交付（delivered G3）· Vertical pillar of light on a ground sigil: column in z + projected ground disc. [P; delivered G3; evidence work/oblique/samples/test/grow-g3.test.mjs; sample "holy-pillar" → `code-fx:oblique/holy-pillar`] |
| `pixelfx:holy/resurrection` | Resurrection | once 4.8s | A+W | once 4.8s: body rebuilds, wings/halo, light column | target-relative | C6 body-pixel replace；sec: C2 | spatial-adapt | pending | Body rebuild from the pawn's silhouette (onBody) + wings/halo at z; the C6 body primitive with a longer narrative. [P; dispatch G8] |
| `pixelfx:holy/smite` | Smite | once 2.8s | A+W | once 2.8s: strike lands, light burst, ground glow | hit | C2 air/z；sec: C1 | spatial-adapt | pending | Targeted strike from above: z column/hit burst at the target, ground glow. [P; dispatch G2] |
| `pixelfx:holy/sunburst` | Sunburst | loop 4s | A+W | loop; continuous emitter (particle lifetimes 0.3-3s); phase-wrapped seam | none | C2 air/z；sec: C8 | spatial-adapt | delivered-g3；sample `sunburst` → `code-fx:oblique/sunburst` | 已交付（delivered G3）· Radial light source loop: world item at z with rays; a screen-overlay alternative also works if the team prefers a light wash. [C; delivered G3; evidence work/oblique/samples/test/grow-g3.test.mjs; sample "sunburst" → `code-fx:oblique/sunburst`] |

### shadow（12）

| upstream UID | name | loop/duration | spatial layers | lifecycle/beats | anchor needs | shared capability or reusable pattern | handling | status | notes |
|---|---|---|---|---|---|---|---|---|---|
| `pixelfx:shadow/black-hole` | Black hole | loop 4s | A+W | loop 4s: banded disk turns, far side bent over the hole, debris spirals in and is swallowed | none | C3 world-depth；sec: C2, C8 | spatial-adapt | batch-1；sample `black-hole` → `code-fx:oblique/black-hole` | Batch-1 case: a tilted disk is a world-plane ellipse whose far half must go over the hole (behind) and near half in front — the strongest depth-sort proof; debris orbit also splits front/back. Positioned at z above the ground. New UID code-fx:oblique/black-hole. [R; batch-1] |
| `pixelfx:shadow/curse` | Curse | once 3.4s | A+W | loop; continuous aura/overlay around the actor | target-relative | C4 actor-relative layers；sec: C2, C8 | spatial-adapt | pending | Debuff aura around the body (skull/marks above head at z, shadow ground pool): front/back split. [P; dispatch G6] |
| `pixelfx:shadow/dark-explosion` | Dark explosion | once 3.8s | G+A+W | once; burst (flash + fire/smoke) then debris/scorch settle | hit | C2 air/z；sec: C1, C3 | spatial-adapt | pending | Dark blast: ground void stain/ring + z smoke/flame + debris; same layered explosion family as big-explosion. [P; dispatch G2] |
| `pixelfx:shadow/eclipse` | Eclipse | loop 4s | S | loop 4s: moon crosses the sun, corona | screen-fixed | （无，index-only）；sec: C7 | not-spatial index-only | verified-gp1；keep-UID `pixelfx:shadow/eclipse` | 已验证（verified GP1）· Sky art: depicts the sky itself (moon/sun/corona above a horizon). A fixed top-down camera looks at the ground, so there is no surface to paint it on; keep as a horizontal-only gallery card. [P; verified GP1; evidence work/oblique/scene/test/sky-index.test.mjs; keep-UID（无新斜俯视卡片，横版卡片保留）] |
| `pixelfx:shadow/grasping-hands` | Grasping hands | once 3.1s | G+A | once; ground front/shape grows, then holds and fades | feet | C1 ground-shapes；sec: C2 | spatial-adapt | pending | Ground-emerging objects (hands/tendrils/flames): projected ground holes/patches with z parts rising; front/back split around any actor they surround. [P; dispatch G2] |
| `pixelfx:shadow/hex-sigil` | Hex sigil | once 4.2s | G+A | once 4.2s: sigil burns into the floor, columns and motes | feet | C1 ground-shapes；sec: C2, C8 | spatial-adapt | pending | Ground hex sigil: projected disc/runes + short z columns; the canonical ground-rune case. [P; dispatch G2] |
| `pixelfx:shadow/life-steal` | Life steal | once 2.2s | A+W | once/loop ~2.2-3.2s: drain beam/funnel from target back to the caster | target-relative+hand | C2 air/z；sec: C5 | spatial-adapt | delivered-g4；sample `life-steal` → `code-fx:oblique/life-steal` | 已交付（delivered G4）· Two-anchor beam (target body → caster hand): same world-space segment primitive as arcane-beam, plus motes travelling along it in depth order. [P; delivered G4; evidence work/oblique/samples/test/batch1-grow-g4.test.mjs; sample "life-steal" → `code-fx:oblique/life-steal`] |
| `pixelfx:shadow/necro-skulls` | Necro skulls | loop 3s | A+W | loop; continuous emitter (particle lifetimes 0.3-3s); phase-wrapped seam | prop | C2 air/z；sec: C3, C8 | spatial-adapt | delivered-g3；sample `necro-skulls` → `code-fx:oblique/necro-skulls` | 已交付（delivered G3）· Floating orb/skull loop: world item at z with orbiters that need depth order and a ground shadow. [P; delivered G3; evidence work/oblique/samples/test/grow-g3.test.mjs; sample "necro-skulls" → `code-fx:oblique/necro-skulls`] |
| `pixelfx:shadow/shadow-flames` | Shadow flames | loop 2.4s | G+A | once; ground front/shape grows, then holds and fades | feet | C1 ground-shapes；sec: C2 | spatial-adapt | pending | Ground-emerging objects (hands/tendrils/flames): projected ground holes/patches with z parts rising; front/back split around any actor they surround. [P; dispatch G2] |
| `pixelfx:shadow/shadow-tendrils` | Shadow tendrils | once 3.2s | G+A | once; ground front/shape grows, then holds and fades | feet | C1 ground-shapes；sec: C2 | spatial-adapt | pending | Ground-emerging objects (hands/tendrils/flames): projected ground holes/patches with z parts rising; front/back split around any actor they surround. [P; dispatch G2] |
| `pixelfx:shadow/soul-drain` | Soul drain | loop 3.2s | A+W | once/loop ~2.2-3.2s: drain beam/funnel from target back to the caster | target-relative+hand | C2 air/z；sec: C5 | spatial-adapt | delivered-g4；sample `soul-drain` → `code-fx:oblique/soul-drain` | 已交付（delivered G4）· Two-anchor beam (target body → caster hand): same world-space segment primitive as arcane-beam, plus motes travelling along it in depth order. [P; delivered G4; evidence work/oblique/samples/test/batch1-grow-g4.test.mjs; sample "soul-drain" → `code-fx:oblique/soul-drain`] |
| `pixelfx:shadow/void-orb` | Void orb | loop 3.2s | A+W | loop; continuous emitter (particle lifetimes 0.3-3s); phase-wrapped seam | prop | C2 air/z；sec: C3, C8 | spatial-adapt | delivered-g3；sample `void-orb` → `code-fx:oblique/void-orb` | 已交付（delivered G3）· Floating orb/skull loop: world item at z with orbiters that need depth order and a ground shadow. [P; delivered G3; evidence work/oblique/samples/test/grow-g3.test.mjs; sample "void-orb" → `code-fx:oblique/void-orb`] |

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
| `pixelfx:status/stunned` | Stunned | loop 2s | A+W | loop 2s: 3 stars + 2 birds circle the head on a tilted ring, ducking behind the head and sweeping in front | target-relative | C4 actor-relative layers；sec: C2, C8 | spatial-adapt | batch-1；sample `stunned` → `code-fx:oblique/stunned` | Batch-1 case: overhead orbit ring around the head — near half in front (+1), far half behind (-1); twinkle loop must wrap. Proves loop + actor-relative for the status family. New UID code-fx:oblique/stunned. [R; batch-1] |

### nature（13）

| upstream UID | name | loop/duration | spatial layers | lifecycle/beats | anchor needs | shared capability or reusable pattern | handling | status | notes |
|---|---|---|---|---|---|---|---|---|---|
| `pixelfx:nature/acid-splash` | Acid splash | once 2.8s | G+A | once; ground front/shape grows, then holds and fades | feet | C1 ground-shapes；sec: C2 | spatial-adapt | pending | Ground-emerging spikes/puddles/spores: projected ground front or patch + z parts; ice-spikes is the batch-1 reference for advancing ground fronts. [P; dispatch G2] |
| `pixelfx:nature/boulder` | Boulder | once 2.3s | A+W | once 2.3s: boulder rolls/flies into the target, shatters | hand+hit | C2 air/z；sec: C3, C1 | spatial-adapt | delivered-g4；sample `boulder` → `code-fx:oblique/boulder` | 已交付（delivered G4）· Heavy projectile: z arc/tumble + ground impact debris; same flight primitive as projectiles. [P; delivered G4; evidence work/oblique/samples/test/batch1-grow-g4.test.mjs; sample "boulder" → `code-fx:oblique/boulder`] |
| `pixelfx:nature/earth-spike` | Earth spike | once 3.4s | G+A | once; ground front/shape grows, then holds and fades | feet | C1 ground-shapes；sec: C2 | spatial-adapt | pending | Ground-emerging spikes/puddles/spores: projected ground front or patch + z parts; ice-spikes is the batch-1 reference for advancing ground fronts. [P; dispatch G2] |
| `pixelfx:nature/healing-bloom` | Healing bloom | once 3.3s | G+A | once 3.3s: flower grows from the ground, blooms, petals | feet | C1 ground-shapes；sec: C2 | spatial-adapt | delivered-g3；sample `healing-bloom` → `code-fx:oblique/healing-bloom` | 已交付（delivered G3）· Grows out of a ground patch: projected bloom + stem/column in z; low-height case. [P; delivered G3; evidence work/oblique/samples/test/grow-g3.test.mjs; sample "healing-bloom" → `code-fx:oblique/healing-bloom`] |
| `pixelfx:nature/leaf-storm` | Leaf storm | loop 2.4s | A+W | loop; continuous aura/overlay around the actor | target-relative | C4 actor-relative layers；sec: C8 | spatial-adapt | pending | Wind aura around the body: leaves orbit at z; near/far split around the sprite. [P; dispatch G6] |
| `pixelfx:nature/poison-cloud` | Poison cloud | loop 4s | G+A | loop; continuous emitter (particle lifetimes 0.3-3s); phase-wrapped seam | none | C1 ground-shapes；sec: C2, C8 | spatial-adapt | pending | Ground hazard area loop: puddle/cloud is a projected ground region with low z volume; loop seam. [P; dispatch G2] |
| `pixelfx:nature/quake` | Quake | once 3.1s | G+A+W | once 3.1s: ground shakes, rift opens, rocks/jets | feet | C1 ground-shapes；sec: C2, C3 | spatial-adapt | pending | Wide ground deformation: rift/cracks projected across the ground plane + z debris; multiple world items sort independently. [P; dispatch G2] |
| `pixelfx:nature/root-snare` | Root snare | once 2.7s | G+A+W | once 2.7s: floor cracks 0-0.25, 5 roots burst spiralling round the legs, cinch 0.62, hold, crack 1.75, crumble into bark | target-relative | C4 actor-relative layers；sec: C1, C2, C5 | spatial-adapt | batch-1；sample `root-snare` → `code-fx:oblique/root-snare` | Batch-1 case: roots are authored as 3D spirals around the target's legs (up in z, around in x/y) and must split front/back by z sign vs the sprite; floor cracks are a ground decal. Proves actor-relative wrap + ground decal. New UID code-fx:oblique/root-snare. [R; batch-1] |
| `pixelfx:nature/spore-burst` | Spore burst | once 3.2s | G+A | once; ground front/shape grows, then holds and fades | feet | C1 ground-shapes；sec: C2 | spatial-adapt | pending | Ground-emerging spikes/puddles/spores: projected ground front or patch + z parts; ice-spikes is the batch-1 reference for advancing ground fronts. [P; dispatch G2] |
| `pixelfx:nature/thorns` | Thorns | once 2.4s | G+A | once; ground front/shape grows, then holds and fades | feet | C1 ground-shapes；sec: C2 | spatial-adapt | pending | Ground-emerging spikes/puddles/spores: projected ground front or patch + z parts; ice-spikes is the batch-1 reference for advancing ground fronts. [P; dispatch G2] |
| `pixelfx:nature/tornado` | Tornado | loop 2s | A+W | loop; continuous emitter (particle lifetimes 0.3-3s); phase-wrapped seam | none | C2 air/z；sec: C1, C8 | spatial-adapt | delivered-g3；sample `tornado` → `code-fx:oblique/tornado` | 已交付（delivered G3）· Tall vortex column: world item with a ground footprint (dust ring) and a z funnel; loop wrap. [P; delivered G3; evidence work/oblique/samples/test/grow-g3.test.mjs; sample "tornado" → `code-fx:oblique/tornado`] |
| `pixelfx:nature/toxic-puddle` | Toxic puddle | loop 4s | G+A | loop; continuous emitter (particle lifetimes 0.3-3s); phase-wrapped seam | none | C1 ground-shapes；sec: C2, C8 | spatial-adapt | pending | Ground hazard area loop: puddle/cloud is a projected ground region with low z volume; loop seam. [P; dispatch G2] |
| `pixelfx:nature/vine-whip` | Vine whip | once 1.4s | A+W | once 1.4s: vine lashes out from the ground/hand | hand+hit | C2 air/z；sec: C5 | spatial-adapt | delivered-g4；sample `vine-whip` → `code-fx:oblique/vine-whip` | 已交付（delivered G4）· Directional lash: world-space curve from an anchor to the hit point; actor-relative if the tail passes the body. [P; delivered G4; evidence work/oblique/samples/test/batch1-grow-g4.test.mjs; sample "vine-whip" → `code-fx:oblique/vine-whip`] |

### weather（12）

| upstream UID | name | loop/duration | spatial layers | lifecycle/beats | anchor needs | shared capability or reusable pattern | handling | status | notes |
|---|---|---|---|---|---|---|---|---|---|
| `pixelfx:weather/aurora` | Aurora | loop 12s | S | loop 10-12s: sky curtains/clouds/rays/meteors above a horizon | screen-fixed | （无，index-only） | not-spatial index-only | verified-gp1；keep-UID `pixelfx:weather/aurora` | 已验证（verified GP1）· Sky art authored as a night-sky backdrop (origin y=180, full 320x180 scene). A fixed top-down camera has no sky surface; keep as horizontal-only cards rather than invent a spatial mapping. [P; verified GP1; evidence work/oblique/scene/test/sky-index.test.mjs; keep-UID（无新斜俯视卡片，横版卡片保留）] |
| `pixelfx:weather/blizzard` | Blizzard | loop 8s | S+G+A | loop 8-12s: screen-space weather field + landings/accumulation | screen-fixed | C7 screen layer；sec: C8, C2 | spatial-adapt | pending | Same pattern as rain: overlay near-camera weather (C7) + ground contact items where the upstream has a floor; field scrolls a whole tile per loop. fireflies can instead be world points at z; storm adds world bolts. [P; dispatch G9] |
| `pixelfx:weather/cherry-blossoms` | Cherry blossoms | loop 10s | S+G+A | loop 8-12s: screen-space weather field + landings/accumulation | screen-fixed | C7 screen layer；sec: C8, C2 | spatial-adapt | pending | Same pattern as rain: overlay near-camera weather (C7) + ground contact items where the upstream has a floor; field scrolls a whole tile per loop. fireflies can instead be world points at z; storm adds world bolts. [P; dispatch G9] |
| `pixelfx:weather/clouds` | Clouds | loop 12s | S | loop 10-12s: sky curtains/clouds/rays/meteors above a horizon | screen-fixed | （无，index-only） | not-spatial index-only | verified-gp1；keep-UID `pixelfx:weather/clouds` | 已验证（verified GP1）· Sky art authored as a night-sky backdrop (origin y=180, full 320x180 scene). A fixed top-down camera has no sky surface; keep as horizontal-only cards rather than invent a spatial mapping. [P; verified GP1; evidence work/oblique/scene/test/sky-index.test.mjs; keep-UID（无新斜俯视卡片，横版卡片保留）] |
| `pixelfx:weather/falling-leaves` | Falling leaves | loop 10s | S+G+A | loop 8-12s: screen-space weather field + landings/accumulation | screen-fixed | C7 screen layer；sec: C8, C2 | spatial-adapt | pending | Same pattern as rain: overlay near-camera weather (C7) + ground contact items where the upstream has a floor; field scrolls a whole tile per loop. fireflies can instead be world points at z; storm adds world bolts. [P; dispatch G9] |
| `pixelfx:weather/fireflies` | Fireflies | loop 12s | S+G+A | loop 8-12s: screen-space weather field + landings/accumulation | screen-fixed | C7 screen layer；sec: C8, C2 | spatial-adapt | pending | Same pattern as rain: overlay near-camera weather (C7) + ground contact items where the upstream has a floor; field scrolls a whole tile per loop. fireflies can instead be world points at z; storm adds world bolts. [P; dispatch G9] |
| `pixelfx:weather/fog` | Fog | loop 12s | S+G+A | loop 8-12s: screen-space weather field + landings/accumulation | screen-fixed | C7 screen layer；sec: C8, C2 | spatial-adapt | pending | Same pattern as rain: overlay near-camera weather (C7) + ground contact items where the upstream has a floor; field scrolls a whole tile per loop. fireflies can instead be world points at z; storm adds world bolts. [P; dispatch G9] |
| `pixelfx:weather/god-rays` | God rays | loop 10s | S | loop 10-12s: sky curtains/clouds/rays/meteors above a horizon | screen-fixed | （无，index-only） | not-spatial index-only | verified-gp1；keep-UID `pixelfx:weather/god-rays` | 已验证（verified GP1）· Sky art authored as a night-sky backdrop (origin y=180, full 320x180 scene). A fixed top-down camera has no sky surface; keep as horizontal-only cards rather than invent a spatial mapping. [P; verified GP1; evidence work/oblique/scene/test/sky-index.test.mjs; keep-UID（无新斜俯视卡片，横版卡片保留）] |
| `pixelfx:weather/rain` | Rain | loop 8s | S+G+A | loop 8s: 4 depth layers of slanted drops, near drops splash, ground mist, puddles | screen-fixed | C7 screen layer；sec: C8, C1 | spatial-adapt | batch-1；sample `rain` → `code-fx:oblique/rain` | Batch-1 case: the near/far rain streaks + haze are a screen-space overlay (added layer) while landings/puddles are ground-plane world items; every drop slot falls a whole number of times per loop for a seamless wrap. New UID code-fx:oblique/rain. [R; batch-1] |
| `pixelfx:weather/shooting-stars` | Shooting stars | loop 10s | S | loop 10-12s: sky curtains/clouds/rays/meteors above a horizon | screen-fixed | （无，index-only） | not-spatial index-only | verified-gp1；keep-UID `pixelfx:weather/shooting-stars` | 已验证（verified GP1）· Sky art authored as a night-sky backdrop (origin y=180, full 320x180 scene). A fixed top-down camera has no sky surface; keep as horizontal-only cards rather than invent a spatial mapping. [P; verified GP1; evidence work/oblique/scene/test/sky-index.test.mjs; keep-UID（无新斜俯视卡片，横版卡片保留）] |
| `pixelfx:weather/snow` | Snow | loop 12s | S+G+A | loop 8-12s: screen-space weather field + landings/accumulation | screen-fixed | C7 screen layer；sec: C8, C2 | spatial-adapt | pending | Same pattern as rain: overlay near-camera weather (C7) + ground contact items where the upstream has a floor; field scrolls a whole tile per loop. fireflies can instead be world points at z; storm adds world bolts. [P; dispatch G9] |
| `pixelfx:weather/storm` | Storm | loop 10s | S+G+A | loop 8-12s: screen-space weather field + landings/accumulation | screen-fixed | C7 screen layer；sec: C8, C2 | spatial-adapt | pending | Same pattern as rain: overlay near-camera weather (C7) + ground contact items where the upstream has a floor; field scrolls a whole tile per loop. fireflies can instead be world points at z; storm adds world bolts. [P; dispatch G9] |

### ui（12）

| upstream UID | name | loop/duration | spatial layers | lifecycle/beats | anchor needs | shared capability or reusable pattern | handling | status | notes |
|---|---|---|---|---|---|---|---|---|---|
| `pixelfx:ui/achievement` | Achievement | once 2.4s | S | once; full-screen transition: cover, hold, uncover | screen-fixed | C7 screen layer | screen-compat | delivered-g10；keep-UID `pixelfx:ui/achievement` | 已验证（delivered G10）· HUD widget/banner/counter animations (text plates, health bar, hearts, coin counter, confetti): camera-agnostic screen composites. Intended same-UID screen-compat; no spatial re-authoring needed. [P; delivered G10; evidence work/oblique/scene/test/screen-compat.test.mjs; keep-UID（无新斜俯视卡片，横版卡片保留）] |
| `pixelfx:ui/coin-collect` | Coin collect | once 2.45s | S | once; full-screen transition: cover, hold, uncover | screen-fixed | C7 screen layer | screen-compat | delivered-g10；keep-UID `pixelfx:ui/coin-collect` | 已验证（delivered G10）· HUD widget/banner/counter animations (text plates, health bar, hearts, coin counter, confetti): camera-agnostic screen composites. Intended same-UID screen-compat; no spatial re-authoring needed. [P; delivered G10; evidence work/oblique/scene/test/screen-compat.test.mjs; keep-UID（无新斜俯视卡片，横版卡片保留）] |
| `pixelfx:ui/combo-counter` | Combo counter | once 1.45s | S | once; full-screen transition: cover, hold, uncover | screen-fixed | C7 screen layer | screen-compat | delivered-g10；keep-UID `pixelfx:ui/combo-counter` | 已验证（delivered G10）· HUD widget/banner/counter animations (text plates, health bar, hearts, coin counter, confetti): camera-agnostic screen composites. Intended same-UID screen-compat; no spatial re-authoring needed. [P; delivered G10; evidence work/oblique/scene/test/screen-compat.test.mjs; keep-UID（无新斜俯视卡片，横版卡片保留）] |
| `pixelfx:ui/confetti` | Confetti | once 3.4s | S | once; full-screen transition: cover, hold, uncover | screen-fixed | C7 screen layer | screen-compat | delivered-g10；keep-UID `pixelfx:ui/confetti` | 已验证（delivered G10）· HUD widget/banner/counter animations (text plates, health bar, hearts, coin counter, confetti): camera-agnostic screen composites. Intended same-UID screen-compat; no spatial re-authoring needed. [P; delivered G10; evidence work/oblique/scene/test/screen-compat.test.mjs; keep-UID（无新斜俯视卡片，横版卡片保留）] |
| `pixelfx:ui/countdown` | Countdown | once 3.1s | S | once; full-screen transition: cover, hold, uncover | screen-fixed | C7 screen layer | screen-compat | delivered-g10；keep-UID `pixelfx:ui/countdown` | 已验证（delivered G10）· HUD widget/banner/counter animations (text plates, health bar, hearts, coin counter, confetti): camera-agnostic screen composites. Intended same-UID screen-compat; no spatial re-authoring needed. [P; delivered G10; evidence work/oblique/scene/test/screen-compat.test.mjs; keep-UID（无新斜俯视卡片，横版卡片保留）] |
| `pixelfx:ui/crit-number` | Crit number | once 1.5s | S+A | once; text punches out, settles, lifts and fades | screen-fixed+hit | C10 screen-fixed text；sec: C7 | spatial-adapt | pending | World-hit crit text (number + label): same C10 primitive as damage-number, bigger scale/flash. [P; dispatch G6] |
| `pixelfx:ui/damage-number` | Damage number | once 1.05s | S+A | once 1.05s: hit star, number punches out white, arcs up, lands, hops, lifts and fades | screen-fixed+hit | C10 screen-fixed text；sec: C7, C5 | spatial-adapt | batch-1；sample `damage-number` → `code-fx:oblique/damage-number` | Batch-1 case: font text (spell/drawWord) anchored to project(target.hit) but drawn screen-aligned and unscaled; the number's arc is a screen-space offset, not a z arc. Proves the screen layer + text primitive. New UID code-fx:oblique/damage-number. [R; batch-1] |
| `pixelfx:ui/exclamation` | Exclamation | once 1.4s | A+W | once 1.4s: alert mark pops over the head, wobbles, drops | target-relative | C4 actor-relative layers；sec: C2 | spatial-adapt | pending | Overhead alert icon at z: a screen-facing billboard above the actor head, behind nothing (always front) — simple C4/C2 case. [P; dispatch G6] |
| `pixelfx:ui/health-bar-hit` | Health bar hit | once 2s | S | once; full-screen transition: cover, hold, uncover | screen-fixed | C7 screen layer | screen-compat | delivered-g10；keep-UID `pixelfx:ui/health-bar-hit` | 已验证（delivered G10）· HUD widget/banner/counter animations (text plates, health bar, hearts, coin counter, confetti): camera-agnostic screen composites. Intended same-UID screen-compat; no spatial re-authoring needed. [P; delivered G10; evidence work/oblique/scene/test/screen-compat.test.mjs; keep-UID（无新斜俯视卡片，横版卡片保留）] |
| `pixelfx:ui/heart-lost` | Heart lost | once 1.5s | S | once; full-screen transition: cover, hold, uncover | screen-fixed | C7 screen layer | screen-compat | delivered-g10；keep-UID `pixelfx:ui/heart-lost` | 已验证（delivered G10）· HUD widget/banner/counter animations (text plates, health bar, hearts, coin counter, confetti): camera-agnostic screen composites. Intended same-UID screen-compat; no spatial re-authoring needed. [P; delivered G10; evidence work/oblique/scene/test/screen-compat.test.mjs; keep-UID（无新斜俯视卡片，横版卡片保留）] |
| `pixelfx:ui/level-up` | Level up | once 3.2s | A+W | once 3.2s: body tint/light, halo, light column, LEVEL UP word rises | target-relative | C10 screen-fixed text；sec: C6, C2 | spatial-adapt | pending | Composite: body tint + halo/light column (C6/C2) + world-anchored text (C10); the richest C10 case after batch-1. [P; dispatch G6] |
| `pixelfx:ui/quest-complete` | Quest complete | once 2.6s | S | once; full-screen transition: cover, hold, uncover | screen-fixed | C7 screen layer | screen-compat | delivered-g10；keep-UID `pixelfx:ui/quest-complete` | 已验证（delivered G10）· HUD widget/banner/counter animations (text plates, health bar, hearts, coin counter, confetti): camera-agnostic screen composites. Intended same-UID screen-compat; no spatial re-authoring needed. [P; delivered G10; evidence work/oblique/scene/test/screen-compat.test.mjs; keep-UID（无新斜俯视卡片，横版卡片保留）] |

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
| `pixelfx:pickups/loot-beam` | Loot beam | loop 2.4s | G+A+W | loop 2.4s: sword prop on the ground, tall rarity beam, rings pulse out along the floor, motes rise, glint up the shaft | prop | C2 air/z；sec: C1, C5, C8 | spatial-adapt | batch-1；sample `loot-beam` → `code-fx:oblique/loot-beam` | Batch-1 case: dropped sword is a world prop; the pillar is a vertical z beam (thin at the top) with ground rings + falling/rising motes. Proves prop anchor + tall beam + ground rings + loop wrap. New UID code-fx:oblique/loot-beam. [R; batch-1] |
| `pixelfx:pickups/potion` | Potion | loop 2.4s | A+W | loop; continuous emitter (particle lifetimes 0.3-3s); phase-wrapped seam | prop | C2 air/z；sec: C5, C8 | spatial-adapt | pending | Small collectible loop: one world item bobbing/glinting above a ground point (z), small shadow/light patch, phase-wrapped. [P; dispatch G7] |
| `pixelfx:pickups/power-star` | Power star | loop 1.6s | A+W | loop; continuous emitter (particle lifetimes 0.3-3s); phase-wrapped seam | prop | C2 air/z；sec: C5, C8 | spatial-adapt | pending | Small collectible loop: one world item bobbing/glinting above a ground point (z), small shadow/light patch, phase-wrapped. [P; dispatch G7] |
| `pixelfx:pickups/xp-orb` | XP orb | loop 1.8s | A+W | loop; continuous emitter (particle lifetimes 0.3-3s); phase-wrapped seam | prop | C2 air/z；sec: C5, C8 | spatial-adapt | pending | Small collectible loop: one world item bobbing/glinting above a ground point (z), small shadow/light patch, phase-wrapped. [P; dispatch G7] |

### transitions（10）

| upstream UID | name | loop/duration | spatial layers | lifecycle/beats | anchor needs | shared capability or reusable pattern | handling | status | notes |
|---|---|---|---|---|---|---|---|---|---|
| `pixelfx:transitions/blinds` | Blinds | once 2s | S | once; full-screen transition: cover, hold, uncover | screen-fixed | C7 screen layer | screen-compat | delivered-g10；keep-UID `pixelfx:transitions/blinds` | 已验证（delivered G10）· Same as iris: screenMeta full-frame transition, camera-agnostic. Intended handling is same-UID screen-compat (no re-authoring); release in the screen-compat/HUD batch after lead sign-off on perspective tagging. [R; delivered G10; evidence work/oblique/scene/test/screen-compat.test.mjs; keep-UID（无新斜俯视卡片，横版卡片保留）] |
| `pixelfx:transitions/burn-away` | Burn away | once 3s | S | once; full-screen transition: cover, hold, uncover | screen-fixed | C7 screen layer | screen-compat | delivered-g10；keep-UID `pixelfx:transitions/burn-away` | 已验证（delivered G10）· Same as iris: screenMeta full-frame transition, camera-agnostic. Intended handling is same-UID screen-compat (no re-authoring); release in the screen-compat/HUD batch after lead sign-off on perspective tagging. [R; delivered G10; evidence work/oblique/scene/test/screen-compat.test.mjs; keep-UID（无新斜俯视卡片，横版卡片保留）] |
| `pixelfx:transitions/crt-off` | CRT off | once 2s | S | once; full-screen transition: cover, hold, uncover | screen-fixed | C7 screen layer | screen-compat | delivered-g10；keep-UID `pixelfx:transitions/crt-off` | 已验证（delivered G10）· Same as iris: screenMeta full-frame transition, camera-agnostic. Intended handling is same-UID screen-compat (no re-authoring); release in the screen-compat/HUD batch after lead sign-off on perspective tagging. [R; delivered G10; evidence work/oblique/scene/test/screen-compat.test.mjs; keep-UID（无新斜俯视卡片，横版卡片保留）] |
| `pixelfx:transitions/diamond-wipe` | Diamond wipe | once 2s | S | once; full-screen transition: cover, hold, uncover | screen-fixed | C7 screen layer | screen-compat | delivered-g10；keep-UID `pixelfx:transitions/diamond-wipe` | 已验证（delivered G10）· Same as iris: screenMeta full-frame transition, camera-agnostic. Intended handling is same-UID screen-compat (no re-authoring); release in the screen-compat/HUD batch after lead sign-off on perspective tagging. [R; delivered G10; evidence work/oblique/scene/test/screen-compat.test.mjs; keep-UID（无新斜俯视卡片，横版卡片保留）] |
| `pixelfx:transitions/glitch-wipe` | Glitch wipe | once 1.8s | S | once; full-screen transition: cover, hold, uncover | screen-fixed | C7 screen layer | screen-compat | delivered-g10；keep-UID `pixelfx:transitions/glitch-wipe` | 已验证（delivered G10）· Same as iris: screenMeta full-frame transition, camera-agnostic. Intended handling is same-UID screen-compat (no re-authoring); release in the screen-compat/HUD batch after lead sign-off on perspective tagging. [R; delivered G10; evidence work/oblique/scene/test/screen-compat.test.mjs; keep-UID（无新斜俯视卡片，横版卡片保留）] |
| `pixelfx:transitions/iris` | Iris | once 2.2s | S | once 2.2s: lit iris closes on a warm spotlight, holds, snaps shut, pops open | screen-fixed | C7 screen layer | screen-compat | batch-1；screen-compat: keep UID `pixelfx:transitions/iris` | Batch-1 screen-compat case: screenMeta 320x180 origin 0,0 (transitions/_lib.js:11-22) — the upstream effect is already camera-agnostic. Keep UID pixelfx:transitions/iris (no new oblique UID); the oblique card plays the same upstream renderer as a full-screen layer. [R; batch-1] |
| `pixelfx:transitions/pixel-dissolve` | Pixel dissolve | once 2.2s | S | once; full-screen transition: cover, hold, uncover | screen-fixed | C7 screen layer | screen-compat | delivered-g10；keep-UID `pixelfx:transitions/pixel-dissolve` | 已验证（delivered G10）· Same as iris: screenMeta full-frame transition, camera-agnostic. Intended handling is same-UID screen-compat (no re-authoring); release in the screen-compat/HUD batch after lead sign-off on perspective tagging. [R; delivered G10; evidence work/oblique/scene/test/screen-compat.test.mjs; keep-UID（无新斜俯视卡片，横版卡片保留）] |
| `pixelfx:transitions/shatter-wipe` | Shatter wipe | once 2.8s | S | once; full-screen transition: cover, hold, uncover | screen-fixed | C7 screen layer | screen-compat | delivered-g10；keep-UID `pixelfx:transitions/shatter-wipe` | 已验证（delivered G10）· Same as iris: screenMeta full-frame transition, camera-agnostic. Intended handling is same-UID screen-compat (no re-authoring); release in the screen-compat/HUD batch after lead sign-off on perspective tagging. [R; delivered G10; evidence work/oblique/scene/test/screen-compat.test.mjs; keep-UID（无新斜俯视卡片，横版卡片保留）] |
| `pixelfx:transitions/slash-wipe` | Slash wipe | once 1.7s | S | once; full-screen transition: cover, hold, uncover | screen-fixed | C7 screen layer | screen-compat | delivered-g10；keep-UID `pixelfx:transitions/slash-wipe` | 已验证（delivered G10）· Same as iris: screenMeta full-frame transition, camera-agnostic. Intended handling is same-UID screen-compat (no re-authoring); release in the screen-compat/HUD batch after lead sign-off on perspective tagging. [R; delivered G10; evidence work/oblique/scene/test/screen-compat.test.mjs; keep-UID（无新斜俯视卡片，横版卡片保留）] |
| `pixelfx:transitions/star-iris` | Star iris | once 2.2s | S | once; full-screen transition: cover, hold, uncover | screen-fixed | C7 screen layer | screen-compat | delivered-g10；keep-UID `pixelfx:transitions/star-iris` | 已验证（delivered G10）· Same as iris: screenMeta full-frame transition, camera-agnostic. Intended handling is same-UID screen-compat (no re-authoring); release in the screen-compat/HUD batch after lead sign-off on perspective tagging. [R; delivered G10; evidence work/oblique/scene/test/screen-compat.test.mjs; keep-UID（无新斜俯视卡片，横版卡片保留）] |

### critters（12）

| upstream UID | name | loop/duration | spatial layers | lifecycle/beats | anchor needs | shared capability or reusable pattern | handling | status | notes |
|---|---|---|---|---|---|---|---|---|---|
| `pixelfx:critters/bat` | Bat | loop 2.4s | A+W | loop 2.4s: figure-eight flight (22x7), 4 wing frames at 6 flaps/loop, eye-light trail, moon dust | none | C3 world-depth；sec: C2, C8 | spatial-adapt | batch-1；sample `bat` → `code-fx:oblique/bat` | Batch-1 case: an extra moving world actor — figure-eight path in the ground plane at a fixed height z, wing frames from loop phase, fading trail points left in world space and sorted by depth. New UID code-fx:oblique/bat. [R; batch-1] |
| `pixelfx:critters/bird` | Bird | loop 2.4s | A+W | loop; world point moves on a closed path, phase-wrapped | none | C3 world-depth；sec: C2, C8 | spatial-adapt | pending | Flying critter loop: world item on a closed path at height z, wing/flap animation from loop phase; depth sorted against actors/props. [C; dispatch G7] |
| `pixelfx:critters/butterfly` | Butterfly | loop 3.2s | A+W | loop; world point moves on a closed path, phase-wrapped | none | C3 world-depth；sec: C2, C8 | spatial-adapt | pending | Flying critter loop: world item on a closed path at height z, wing/flap animation from loop phase; depth sorted against actors/props. [C; dispatch G7] |
| `pixelfx:critters/eyeball` | Eyeball | loop 3.2s | A+W | loop; world point moves on a closed path, phase-wrapped | none | C3 world-depth；sec: C2, C8 | spatial-adapt | pending | Flying critter loop: world item on a closed path at height z, wing/flap animation from loop phase; depth sorted against actors/props. [P; dispatch G7] |
| `pixelfx:critters/fish-school` | Fish school | loop 4.8s | A+W | loop 4.8s: 7 fish in two depth rows; one fish darts ahead and returns; bubbles, light shafts, caustics | none | NEW-1 underwater volume（landed）；sec: C3, C8 | needs-new-capability | delivered-gp2；sample `fish-school` → `code-fx:oblique/fish-school` | 已交付（delivered GP2）· 水下新能力 NEW-1 落地后重建：七鱼两排世界 (x,y,z) 定位、`ctx.waterAt` 水体内约束、地面接触点与角色/石柱深度排序、4.8s 严格循环。验收：`grow-gp2.test.mjs` 179 checks（AC-UW-1..6，含水面/中层/深水三相帧）+ `scene/test.mjs` 47 checks。 [P; delivered GP2; evidence work/oblique/samples/test/grow-gp2.test.mjs; sample "fish-school" → `code-fx:oblique/fish-school`] |
| `pixelfx:critters/flying-skull` | Flying skull | loop 2.4s | A+W | loop; world point moves on a closed path, phase-wrapped | none | C3 world-depth；sec: C2, C8 | spatial-adapt | pending | Flying critter loop: world item on a closed path at height z, wing/flap animation from loop phase; depth sorted against actors/props. [P; dispatch G7] |
| `pixelfx:critters/frog` | Frog | loop 2.6s | G+A+W | loop; world point moves on a closed path, phase-wrapped | none | C3 world-depth；sec: C1, C8 | spatial-adapt | pending | Ground critter loop: hops/slithers along the ground plane; ground-point depth sorting + ground contact shadow; no z except hop arcs. [P; dispatch G7] |
| `pixelfx:critters/ghost` | Ghost | loop 2.4s | A+W | loop; world point moves on a closed path, phase-wrapped | none | C3 world-depth；sec: C2, C8 | spatial-adapt | pending | Flying critter loop: world item on a closed path at height z, wing/flap animation from loop phase; depth sorted against actors/props. [P; dispatch G7] |
| `pixelfx:critters/jellyfish` | Jellyfish | loop 3.2s | A+W | loop 3.2s: two bell pulses; 9 world-space tentacles + 4 arms trail; glow/bubbles/plankton; slow drift crossing the pillar depth | none | NEW-1 underwater volume（landed）；sec: C3, C8 | needs-new-capability | delivered-gp2；sample `jellyfish` → `code-fx:oblique/jellyfish` | 已交付（delivered GP2）· 水母钟状体挤压抬升 + 世界空间触手拖尾，`ctx.waterAt` 约束与水体内排序；3.2s 严格循环、两次脉冲相位。验收：`grow-gp2.test.mjs` 179 checks（AC-UW-1..6）+ `scene/test.mjs` 47 checks。 [P; delivered GP2; evidence work/oblique/samples/test/grow-gp2.test.mjs; sample "jellyfish" → `code-fx:oblique/jellyfish`] |
| `pixelfx:critters/slime` | Slime | loop 1.8s | G+A+W | loop; world point moves on a closed path, phase-wrapped | none | C3 world-depth；sec: C1, C8 | spatial-adapt | pending | Ground critter loop: hops/slithers along the ground plane; ground-point depth sorting + ground contact shadow; no z except hop arcs. [P; dispatch G7] |
| `pixelfx:critters/snake` | Snake | loop 2.4s | G+A+W | loop; world point moves on a closed path, phase-wrapped | none | C3 world-depth；sec: C1, C8 | spatial-adapt | pending | Ground critter loop: hops/slithers along the ground plane; ground-point depth sorting + ground contact shadow; no z except hop arcs. [P; dispatch G7] |
| `pixelfx:critters/wisp` | Wisp | loop 3.2s | A+W | loop; world point moves on a closed path, phase-wrapped | none | C3 world-depth；sec: C2, C8 | spatial-adapt | pending | Flying critter loop: world item on a closed path at height z, wing/flap animation from loop phase; depth sorted against actors/props. [P; dispatch G7] |

---

## 4. 后续批次分发建议（221 条 pending）

### 4.1 分批总览

| 批次 | 主题 | 能力 | pending 条数 | 首个候选（前 4 条） | 可复用样板 / 开工前提 |
|---|---|---|---:|---|---|
| G2 | Ground-area one-shots (C1) | C1 | 45 | `fire/fire-ring`、`explosions/barrel-explosion`、`explosions/cartoon-pow`、`explosions/dirt-explosion` | 复用 ice-spikes / big-explosion 的 ground-front 数学 + 首轮已交付 heal-aoe 的等距环到达口径；先抽读 3 条确认地面 footprint。 |
| G3 | Vertical props & beams (C2/C5/C8) | C2 | 37 | `fire/brazier`、`fire/candle`、`fire/fire-tornado`、`fire/flame-pillar` | 复用 campfire / loot-beam / waterfall 的 prop+z 组合；loop 条目必须过 C8 无缝 wrap 用例。 |
| G4 | Projectiles & moves (C2/C3/C5/C9) | C2 | 32 | `moves/arrow-shot`、`moves/dash-strike`、`moves/earth-stomp`、`moves/ground-pound` | 复用首轮已交付 fireball-throw（projectile 的 hand@release/hit@impact 捕获）与 batch-1 sword-combo/chain-lightning 的 cue/多目标捕获；moves 全部按 cue 时间表重写。 |
| G5 | Melee & actor-relative (C4) | C4 | 22 | `melee/claw-swipe`、`melee/dagger-flurry`、`melee/double-slash`、`melee/hammer-smash` | 复用 heavy-landing/uppercut 的 relativeOrder 拆分；先做 melee 全家桶（同一弧线参数化）。 |
| G6 | Status auras & body overlays (C4/C6) | C4 | 24 | `ice/freeze`、`lightning/charge-up`、`lightning/electrified`、`scifi/glitch` | 复用 stunned/root-snare/disintegrate 的贴身前弧 + 身体像素回调；C6 已在场景落地（characterPixels/replaceActor）。 |
| G7 | World movers & props (C3/C5) | C3 | 19 | `pickups/chest-open`、`pickups/coin-spin`、`pickups/collect-burst`、`pickups/crystal-shard` | 复用 bat/black-hole 的 world 深度排序与 pickup/chest 的 prop 层。 |
| G8 | Spawn / death / teleport (C6) | C6 | 9 | `spawn/coin-drop`、`spawn/dissolve-burn`、`spawn/poof`、`spawn/respawn-beam` | disintegrate 已把 C6 打通；其余是同一 bodyOf/rimOf/actorAlpha 数据流的变体。 |
| G9 | Screen-space weather loops (C7/C8) | C7 | 8 | `lightning/storm-cloud`、`weather/blizzard`、`weather/cherry-blossoms`、`weather/falling-leaves` | 复用 batch-1 rain 的 screen 层 + 地面落点 + 整 tile 平移；snow/blizzard/storm 为同构变体。 |
| G10 | Screen-compat (transitions/HUD) (C7) | C7 | 18 | `impacts/impact-frame`、`ui/achievement`、`ui/coin-collect`、`ui/combo-counter` | 全部是 screenMeta 全屏效果/HUD，按 iris 的 keep-UID 口径复用；下一轮可直接执行的派发单见 §5.1/§5.2。 |
| GP1 | Parked: not-spatial (sky art) | - | 5 | `shadow/eclipse`、`weather/aurora`、`weather/clouds`、`weather/god-rays` | 不排期：天空美术无斜俯视承载面；只保留横版卡片；下一轮验收规则见 §5.3。 |
| GP2 | Parked: needs new capability | - | 2 | `critters/fish-school`、`critters/jellyfish` | 已交付（delivered-gp2，2026-12-05）：NEW-1 水下体积落地 + `code-fx:oblique/fish-school`、`code-fx:oblique/jellyfish`；验收与证据见 §5.4/§4.4。 |
| **合计** | | | **221** | | 必须等于 pending 总数 221 |

> 相对 v1 的交付修正：G2 46→45（`pixelfx:holy/heal-aoe` 首轮已交付）、G4 33→32（`pixelfx:moves/fireball-throw` 首轮已交付）。这两条已从 pending 与所有 G 批次移除，只在 §0.3/§3 以 `delivered-round1` 登记。

排序建议：G4/G5（交互高频、已有样板最多）→ G2/G3（量大、能力同构）→ G6/G8（依赖 C6 宿主接口，现已落地）→ G7/G9（世界/屏幕层）→ G10（screen-compat，低风险收尾，可直接按 §5.1/§5.2 派发）。每批 15–30 条，先把「首个候选」做通再横向铺开。

> 分批按「类别 + 共享能力/图案」聚类，因此个别条目的**主能力**与批次主题能力不同（例如 `explosions/cartoon-pow` 主能力 C10 文本、但和爆炸类一起排进 G2）；以每行 notes 末尾的 `dispatch Gx` 为唯一归属（仅 pending 行），§6 的校验命令即按该标记对 221 条 pending 做完整性/唯一性核对。

### 4.2 无法合理成为斜俯视空间特效的条目（逐条说明）

| 上游 UID | 理由 | 处理 | 下一轮派发 |
|---|---|---|---|
| `pixelfx:shadow/eclipse` | Sky art: depicts the sky itself (moon/sun/corona above a horizon). A fixed top-down camera looks at the ground, so there is no surface to paint it on; keep as a horizontal-only gallery card. | 仅横版卡片（index-only） | §5.3 |
| `pixelfx:weather/aurora` | Sky art authored as a night-sky backdrop (origin y=180, full 320x180 scene). A fixed top-down camera has no sky surface; keep as horizontal-only cards rather than invent a spatial mapping. | 仅横版卡片（index-only） | §5.3 |
| `pixelfx:weather/clouds` | Sky art authored as a night-sky backdrop (origin y=180, full 320x180 scene). A fixed top-down camera has no sky surface; keep as horizontal-only cards rather than invent a spatial mapping. | 仅横版卡片（index-only） | §5.3 |
| `pixelfx:weather/god-rays` | Sky art authored as a night-sky backdrop (origin y=180, full 320x180 scene). A fixed top-down camera has no sky surface; keep as horizontal-only cards rather than invent a spatial mapping. | 仅横版卡片（index-only） | §5.3 |
| `pixelfx:weather/shooting-stars` | Sky art authored as a night-sky backdrop (origin y=180, full 320x180 scene). A fixed top-down camera has no sky surface; keep as horizontal-only cards rather than invent a spatial mapping. | 仅横版卡片（index-only） | §5.3 |
| `pixelfx:critters/fish-school` | Genuinely new capability needed: an underwater volume/area scene mode (water tint, caustics, volume bounds). Driver UID: critters/fish-school; critters/jellyfish shares the same requirement. Not needed for the land oblique camera; park until an underwater scene is specified. | 停放待 NEW-1 | §5.4 |
| `pixelfx:critters/jellyfish` | Genuinely new capability needed: an underwater volume/area scene mode (water tint, caustics, volume bounds). Driver UID: critters/fish-school; critters/jellyfish shares the same requirement. Not needed for the land oblique camera; park until an underwater scene is specified. | 停放待 NEW-1 | §5.4 |

### 4.3 全量 loop 清单与 wrap 前置条件（C8）

108 条 loop（上游 `meta.loop`）：`fire/brazier`、`fire/campfire`、`fire/candle`、`fire/fire-breath`、`fire/fire-tornado`、`fire/fireball`、`fire/flamethrower`、`fire/spirit-flame`、`fire/torch`、`water/bubbles`、`water/drip`、`water/fountain`、`water/rain-splash`、`water/ripples`、`water/water-jet`、`water/water-orb`、`water/waterfall`、`water/whirlpool`、`ice/blizzard-vortex`、`ice/frost-breath`、`ice/ice-crystal`、`ice/ice-lance`、`lightning/ball-lightning`、`lightning/electrified`、`lightning/plasma-ball`、`lightning/spark-arc`、`lightning/storm-cloud`、`lightning/tesla-coil`、`scifi/energy-core`、`scifi/force-field`、`scifi/glitch`、`scifi/hologram`、`scifi/jetpack`、`scifi/laser-grid`、`scifi/scanner`、`scifi/teleporter-pad`、`scifi/tractor-beam`、`projectiles/arrow`、`projectiles/bullet-tracer`、`projectiles/energy-disc`、`projectiles/laser-bolt`、`projectiles/muzzle-smg`、`projectiles/plasma-shot`、`projectiles/rocket`、`arcane/arcane-beam`、`arcane/arcane-orb`、`arcane/portal`、`arcane/rune-circle`、`arcane/spell-charge`、`holy/blessing`、`holy/divine-shield`、`holy/halo`、`holy/sunburst`、`shadow/black-hole`、`shadow/eclipse`、`shadow/necro-skulls`、`shadow/shadow-flames`、`shadow/soul-drain`、`shadow/void-orb`、`status/bleeding`、`status/burning`、`status/charmed`、`status/confused`、`status/cursed`、`status/frozen`、`status/haste`、`status/poisoned`、`status/rage`、`status/sleep`、`status/slowed`、`status/stunned`、`nature/leaf-storm`、`nature/poison-cloud`、`nature/tornado`、`nature/toxic-puddle`、`weather/aurora`、`weather/blizzard`、`weather/cherry-blossoms`、`weather/clouds`、`weather/falling-leaves`、`weather/fireflies`、`weather/fog`、`weather/god-rays`、`weather/rain`、`weather/shooting-stars`、`weather/snow`、`weather/storm`、`pickups/coin-spin`、`pickups/crystal-shard`、`pickups/gem-spin`、`pickups/heart-pickup`、`pickups/key-glint`、`pickups/loot-beam`、`pickups/potion`、`pickups/power-star`、`pickups/xp-orb`、`critters/bat`、`critters/bird`、`critters/butterfly`、`critters/eyeball`、`critters/fish-school`、`critters/flying-skull`、`critters/frog`、`critters/ghost`、`critters/jellyfish`、`critters/slime`、`critters/snake`、`critters/wisp`。

所有 loop 适配前必须通过同 3 个用例：① `frameAt(D-ε)` 与 `frameAt(0+ε)` 外观连续；② 随机位置由 `hash(seed, slot)` + 相位函数生成，禁止逐帧累积状态；③ 场类/平铺类噪声每个循环位移整数个 tile（`weather/_lib.js` 的 `trips()`/`field()` 口径）。上表 5 条 not-spatial 天空 loop（`shadow/eclipse`、`weather/aurora`、`weather/clouds`、`weather/god-rays`、`weather/shooting-stars`）不进入斜俯视改编，不适用该用例。

### 4.4 交付进度对账（逐批）

> 机器核对入口：`node work/oblique/samples/tools/verify-matrix.mjs`（需先 `node tools/setup.mjs`；见 `work/oblique/samples/README.md` §2.4）。「初始 pending」取自 §4.1；「已交付」= §3 中 status 为 `delivered-g2`…`delivered-g9` / `delivered-gp2`（新增斜俯视卡片）、`delivered-g10` / `verified-gp1`（keep-UID）的行数；「剩余」= §3 pending 行的 `dispatch` tally。每行恒有 `初始 = 已交付 + 剩余`，11 行合计 `221 = D + P`（D=已交付、P=剩余），总体仍满足 `2 + 21 + D + P = 244`。
>
> 每交付一批：改 §3 对应行的 status/notes（status 用 `delivered-g2` 等；notes 加 `delivered G2` / `verified GP1`、反引号内的 `code-fx:oblique/<sampleId>`（G10/GP1 不加）、`evidence <仓库相对路径>`，并删掉原 `dispatch Gx]`），再回填本表并重跑上面的校验命令。

| 批次 | 初始 pending | 已交付 | 剩余 | 证据/说明 |
|---|---:|---:|---:|---|
| G2 | 45 | 0 | 45 | 待开工；交付后 status `delivered-g2` |
| G3 | 37 | 37 | 0 | G5 近战/受击 22 条；grow-g5 gate 1409 checks；GROW-C-HANDOFF.md；2026-12-05 |
| G4 | 32 | 32 | 0 | G5 近战/受击 22 条；grow-g5 gate 1409 checks；GROW-C-HANDOFF.md；2026-12-05 |
| G5 | 22 | 22 | 0 | G5 近战/受击 22 条；grow-g5 gate 1409 checks；GROW-C-HANDOFF.md；2026-12-05 |
| G6 | 24 | 0 | 24 | 待开工；交付后 status `delivered-g6` |
| G7 | 19 | 0 | 19 | 待开工；交付后 status `delivered-g7` |
| G8 | 9 | 0 | 9 | 待开工；交付后 status `delivered-g8` |
| G9 | 8 | 0 | 8 | 待开工；交付后 status `delivered-g9` |
| G10 | 18 | 18 | 0 | G5 近战/受击 22 条；grow-g5 gate 1409 checks；GROW-C-HANDOFF.md；2026-12-05 |
| GP1 | 5 | 5 | 0 | G5 近战/受击 22 条；grow-g5 gate 1409 checks；GROW-C-HANDOFF.md；2026-12-05 |
| GP2 | 2 | 2 | 0 | G5 近战/受击 22 条；grow-g5 gate 1409 checks；GROW-C-HANDOFF.md；2026-12-05 |

---

## 5. 下一轮派发单（next-round dispatch，可直接执行）

本节覆盖 §3 中**不能按普通空间改编开工**的异常项与已确定 keep-UID 口径的复用项，写成可直接派发的任务。总数 25 = 221 pending 中的 18 条 screen-compat（G10）+ 7 条停放项（GP1 5 + GP2 2）；**本节不改变 §4 的分批归属**。2026-12-05 三组已全部收口：NEW-1 随 GP2 落地（UW 2 条交付）、G10 screen-compat 18 条交付、GP1 sky 5 条验证；本节保留为验收口径与证据索引。

### 5.0 派发总表

| 组 | 范围 | 条数 | 计划交付条目 / UID | 所需能力 | 验收方法 | 归属 / 状态 |
|---|---|---:|---|---|---|---|
| S1 | transitions/*（全屏转场） | 9 | keep-UID `pixelfx:transitions/<name>`；**不新增斜俯视卡片** | C7 screen layer（available） | AC-SC-1..4（§5.1） | G10 / 已交付 delivered-g10（2026-12-05） |
| S2 | HUD ui/* + impacts/impact-frame | 9 | keep-UID `pixelfx:ui/<name>`、`pixelfx:impacts/impact-frame`；**不新增卡片** | C7 screen layer（available） | AC-SC-1..4（§5.2） | G10 / 已交付 delivered-g10（2026-12-05） |
| SKY | 天空/背景美术 | 5 | 保留横版卡片 + §4.2/§5.3 源码索引；**无 oblique 卡片/UID** | 无（index-only） | AC-SKY-1..4（§5.3） | GP1 / 已验证 verified-gp1（2026-12-05） |
| UW | 水下 critters | 2 | `code-fx:oblique/fish-school`、`code-fx:oblique/jellyfish`（已交付） | NEW-1（2026-12-05 已落地） | AC-UW-1..6（§5.4） | GP2 / 已交付 delivered-gp2 |
| **合计** | | **25** | | | | 18 + 5 + 2；不重复计入 pending 批次 |

### 5.1 S1：transitions/* screen-compat（9 条，G10）

**口径**：与 batch-1 的 `transitions/iris` 完全一致——保留上游 UID（不新增 `code-fx:oblique/*` 卡片，横版卡片不变），把 `iris-compat` 的相位表 + source-over 合成 + keep-UID 断言泛化为 `work/oblique/scene/screen-compat.mjs`，测试入口 `work/oblique/scene/test/screen-compat.test.mjs`。

**组级验收 AC-SC**：`AC-SC-1` 相位表——由上游源码常量（duration 与各阈值）得到相位边界，断言与上游 `meta.duration` 一致；`AC-SC-2` 组成证据——在每个相位点把原始渲染器 source-over 合成到同一张固定斜俯视场景帧（同 seed/facing/t），断言遮罩覆盖率、中心/边缘 alpha，以及空洞区域仍显示场景；`AC-SC-3` keep-UID——`gallery/sources/oblique.mjs`、`work/oblique/samples/index.mjs` 均不得出现该 UID，画廊横版条目不变；`AC-SC-4` 可复现——同 t/seed/facing 稳定、`hash(t)=hash(t+period)`，每个特效 ≥ 8 条断言（iris-compat.test.mjs 的 57 checks 为密度参考）。

| # | upstream UID（keep-UID 交付） | 计划交付条目 / UID | required capability | 验收证据（方法） |
|---|---|---|---|---|
| S1-01 | `pixelfx:transitions/blinds` | keep-UID `pixelfx:transitions/blinds`（无新卡片） | C7 screen layer（available；落地证据见 §1.6） | AC-SC-1..4（组级定义见上） |
| S1-02 | `pixelfx:transitions/burn-away` | keep-UID `pixelfx:transitions/burn-away`（无新卡片） | C7 screen layer（available；落地证据见 §1.6） | AC-SC-1..4（组级定义见上） |
| S1-03 | `pixelfx:transitions/crt-off` | keep-UID `pixelfx:transitions/crt-off`（无新卡片） | C7 screen layer（available；落地证据见 §1.6） | AC-SC-1..4（组级定义见上） |
| S1-04 | `pixelfx:transitions/diamond-wipe` | keep-UID `pixelfx:transitions/diamond-wipe`（无新卡片） | C7 screen layer（available；落地证据见 §1.6） | AC-SC-1..4（组级定义见上） |
| S1-05 | `pixelfx:transitions/glitch-wipe` | keep-UID `pixelfx:transitions/glitch-wipe`（无新卡片） | C7 screen layer（available；落地证据见 §1.6） | AC-SC-1..4（组级定义见上） |
| S1-06 | `pixelfx:transitions/pixel-dissolve` | keep-UID `pixelfx:transitions/pixel-dissolve`（无新卡片） | C7 screen layer（available；落地证据见 §1.6） | AC-SC-1..4（组级定义见上） |
| S1-07 | `pixelfx:transitions/shatter-wipe` | keep-UID `pixelfx:transitions/shatter-wipe`（无新卡片） | C7 screen layer（available；落地证据见 §1.6） | AC-SC-1..4（组级定义见上） |
| S1-08 | `pixelfx:transitions/slash-wipe` | keep-UID `pixelfx:transitions/slash-wipe`（无新卡片） | C7 screen layer（available；落地证据见 §1.6） | AC-SC-1..4（组级定义见上） |
| S1-09 | `pixelfx:transitions/star-iris` | keep-UID `pixelfx:transitions/star-iris`（无新卡片） | C7 screen layer（available；落地证据见 §1.6） | AC-SC-1..4（组级定义见上） |

**开工步骤（已执行，2026-12-05 交付）**：① 泛化 harness（1 份，按 UID 注册 case）→ `work/oblique/scene/screen-compat.mjs` + `screen-compat/{define,cases/*}.mjs`；② 每条读上游源码常量填相位表（测试正则回查 vendored 源码常量）；③ 在固定真实斜俯视场景帧（sword-combo t=0.56 seed=6 facing=e）上做 source-over 合成断言；④ 输出记录到 `work/oblique/samples/SCREEN-COMPAT-ACCEPTANCE.md`；⑤ 回写本矩阵 status 为 `delivered-g10`。**测试**：`node work/oblique/scene/test/screen-compat.test.mjs` → 19 cases / 1554 checks；**按 UID 合成预览**：`node work/oblique/scene/tools/screen-compat-preview.mjs`（19 cases / 64 帧 PNG + HTML 接触表）；**浏览器**：`verify-delivery-browser.mjs --uids-file <g10+gp1 uids> --keep-uid --no-preview` 验证 18+5 条横版卡片在画廊可搜索/可播/无 perspective。

### 5.2 S2：HUD ui/* + impacts/impact-frame screen-compat（9 条，G10）

**口径与验收**：同 §5.1（AC-SC-1..4）。HUD 类是全屏板/横幅/计数/帧梯，相位表按出现/保持/退出定义（转场类为盖板/保持/揭开）；`impacts/impact-frame` 是 8 帧阶梯（2 白 + 2 反色 + 4 速度线），相位表按帧号定义，验收断言逐帧覆盖率与帧序。

**交付状态（2026-12-05，delivered-g10）**：9 条均已进入 `screen-compat/cases/ui.mjs`（原生尺寸居中、保留 `meta.origin` 屏幕锚点语义），`screen-compat.test.mjs` 逐条验收（HUD 45–125 checks/条；`impact-frame` 逐帧序 + duration=0.3s 清场）；合成预览见 §5.1 的 preview 命令。

| # | upstream UID（keep-UID 交付） | 计划交付条目 / UID | required capability | 验收证据（方法） |
|---|---|---|---|---|
| S2-01 | `pixelfx:ui/achievement` | keep-UID `pixelfx:ui/achievement`（无新卡片） | C7 screen layer（available；落地证据见 §1.6） | AC-SC-1..4（组级定义见 §5.1） |
| S2-02 | `pixelfx:ui/quest-complete` | keep-UID `pixelfx:ui/quest-complete`（无新卡片） | C7 screen layer（available；落地证据见 §1.6） | AC-SC-1..4（组级定义见 §5.1） |
| S2-03 | `pixelfx:ui/countdown` | keep-UID `pixelfx:ui/countdown`（无新卡片） | C7 screen layer（available；落地证据见 §1.6） | AC-SC-1..4（组级定义见 §5.1） |
| S2-04 | `pixelfx:ui/combo-counter` | keep-UID `pixelfx:ui/combo-counter`（无新卡片） | C7 screen layer（available；落地证据见 §1.6） | AC-SC-1..4（组级定义见 §5.1） |
| S2-05 | `pixelfx:ui/health-bar-hit` | keep-UID `pixelfx:ui/health-bar-hit`（无新卡片） | C7 screen layer（available；落地证据见 §1.6） | AC-SC-1..4（组级定义见 §5.1） |
| S2-06 | `pixelfx:ui/heart-lost` | keep-UID `pixelfx:ui/heart-lost`（无新卡片） | C7 screen layer（available；落地证据见 §1.6） | AC-SC-1..4（组级定义见 §5.1） |
| S2-07 | `pixelfx:ui/coin-collect` | keep-UID `pixelfx:ui/coin-collect`（无新卡片） | C7 screen layer（available；落地证据见 §1.6） | AC-SC-1..4（组级定义见 §5.1） |
| S2-08 | `pixelfx:ui/confetti` | keep-UID `pixelfx:ui/confetti`（无新卡片） | C7 screen layer（available；落地证据见 §1.6） | AC-SC-1..4（组级定义见 §5.1） |
| S2-09 | `pixelfx:impacts/impact-frame` | keep-UID `pixelfx:impacts/impact-frame`（无新卡片） | C7 screen layer（available；落地证据见 §1.6） | AC-SC-1..4（组级定义见 §5.1） |

### 5.3 SKY：天空/背景美术（5 条，GP1）

**口径**：不新增斜俯视卡片/UID，不排期；保留横版卡片与 §4.2/§5.3 源码索引。这些条目的上游 meta/source 表明画面是天空/背景本身（origin y、bg、全屏覆盖率），固定俯视机位没有承载面，**不得编造空间映射**。

**验收规则 AC-SKY**：AC-SKY-1：不出现在 `gallery/sources/oblique.mjs` 的 entries，也不出现在 `work/oblique/samples/index.mjs` 的 samples； AC-SKY-2：横版卡片保留（上游 index 与现有横版画廊条目不变，构建总数不减少）； AC-SKY-3：§3 行 handling 必须为 `not-spatial index-only`、notes 为 `dispatch GP1`（交付后为 `verified GP1` + evidence），§4.2/§5.3 索引含该 UID，理由可追溯到上游 meta/source（origin/bg/天空朝向），不得编造承载面； AC-SKY-4：校验脚本断言 GP1 集合恰好等于这 5 条，且与 pending 批次无交集（§6.1 [9]）。

**交付状态（2026-12-05，verified-gp1）**：`node work/oblique/scene/test/sky-index.test.mjs` → 129 checks，逐条验证 meta/source 可追溯、两个 oblique 注册表均不含该 UID、manifest 横版条目保留且 `preview:"live"` 可播；GP1 集合恰为 5 条且与 G2..G10 无交集。

| # | upstream UID（保留横版卡片） | 交付条目 | required capability | 验收规则 |
|---|---|---|---|---|
| SKY-01 | `pixelfx:shadow/eclipse` | 横版卡片 `pixelfx:shadow/eclipse` + §4.2/§5.3 索引（无 oblique 卡片） | 无（index-only） | AC-SKY-1..4 |
| SKY-02 | `pixelfx:weather/aurora` | 横版卡片 `pixelfx:weather/aurora` + §4.2/§5.3 索引（无 oblique 卡片） | 无（index-only） | AC-SKY-1..4 |
| SKY-03 | `pixelfx:weather/clouds` | 横版卡片 `pixelfx:weather/clouds` + §4.2/§5.3 索引（无 oblique 卡片） | 无（index-only） | AC-SKY-1..4 |
| SKY-04 | `pixelfx:weather/god-rays` | 横版卡片 `pixelfx:weather/god-rays` + §4.2/§5.3 索引（无 oblique 卡片） | 无（index-only） | AC-SKY-1..4 |
| SKY-05 | `pixelfx:weather/shooting-stars` | 横版卡片 `pixelfx:weather/shooting-stars` + §4.2/§5.3 索引（无 oblique 卡片） | 无（index-only） | AC-SKY-1..4 |

### 5.4 UW：水下 critters（2 条，GP2；NEW-1 已落地，delivered-gp2）

**交付结果（2026-12-05）**：NEW-1 underwater volume 已落地（`scene/index.mjs`、`layout.mjs`、`scene.mjs`，`scene/test.mjs` 47 checks），交付条目 `code-fx:oblique/fish-school`、`code-fx:oblique/jellyfish`（`referenceEffectId` 指回上游 UID），验收套件 `work/oblique/samples/test/grow-gp2.test.mjs`（179 checks，AC-UW-1..6）。接口文档见 `work/oblique/scene/README.md` §9.7。

**落地接口（实现，见 scene/README §9.7）**：
- scene 描述符：`export const scene = { water: { volume: { x0, y0, x1, y1, z0, z1 }, surfaceZ, tint, caustics, bubbles } }`；
- ctx：`ctx.waterAt(worldPoint) -> { inside, depth, surfaceDistance }`（水体外返回 `inside:false` 且数值有限），供样板把个体约束在水体内并决定 tint/焦散权重；
- scene 渲染：water volume 的 tint/caustics/bubbles 分别以 ground/world/screen 项输出，仍走既有 project/排序/屏幕层；相位按 240 量化以保严格循环。

**验收方法 AC-UW**：AC-UW-1：NEW-1 API 在 `scene.mjs`/`layout.mjs` 落地并有 `scene/test.mjs` 断言（未知 volume 报错、waterAt 边界正确）； AC-UW-2：水体体积渲染正确（tint/焦散/气泡三层的投影与 ground/world/screen 归属）； AC-UW-3：个体约束——鱼群/水母位置由 waterAt 判定在体积内，出界报错或降级，不得悬空在陆地机位； AC-UW-4：深度排序——水体内个体 z 决定绘制高度，并与角色/道具按地面点正确排序； AC-UW-5：loop 闭合 `hash(t)=hash(t+D)` + 关键相位组成帧证据（水面/中层/深水各 1 帧）； AC-UW-6：画廊门禁——新 UID `code-fx:oblique/<sampleId>`、`perspective:"oblique"`、`referenceEffectId` 指回上游、实时播放器，`gallery/build.mjs` + `gallery/test/effect-coverage.test.mjs` 10/10 通过。

| # | upstream UID | 计划交付条目 UID | required capability | 验收规则 | 前置阻断 |
|---|---|---|---|---|---|
| UW-01 | `pixelfx:critters/fish-school` | `code-fx:oblique/fish-school`（sample id `fish-school`） | NEW-1 underwater volume（landed） | AC-UW-1..6 | **已交付**（delivered-gp2）：`grow-gp2.test.mjs` 179 checks 全过、画廊 25 条斜俯视 / additions 25 / 门禁 10/10 / 审计 PASS。 |
| UW-02 | `pixelfx:critters/jellyfish` | `code-fx:oblique/jellyfish`（sample id `jellyfish`） | NEW-1 underwater volume（landed） | AC-UW-1..6 | **已交付**（delivered-gp2）：同 UW-01。 |

### 5.5 执行顺序与完成判据

1. **S1（9 条）**：**已完成**（delivered-g10）——`screen-compat.test.mjs` 19 cases/1554 checks 全绿、keep-UID 断言通过、画廊构建无新增卡片/计数不变；按 UID 合成预览 64 帧。
2. **S2（9 条）**：**已完成**（delivered-g10）——复用 S1 harness；`impact-frame` 8 帧阶梯顺序、HUD 原生尺寸/屏幕锚点逐条断言。
3. **SKY（5 条）**：**已完成**（verified-gp1）——`sky-index.test.mjs` 129 checks；§6.1 [9] 的 SKY 断言保持通过、且 oblique 注册表不含这些 UID。
4. **UW（2 条）**：**已完成**（2026-12-05）——NEW-1（scene.water + ctx.waterAt + scene 测试）落地，AC-UW-1..6 全过，画廊门禁 10/10、审计 PASS；记录见 §4.4/§5.4。
5. 每轮交付后回写本文件：把对应行 status 改为交付结果（并同步 §0 对账与 §4 计数），重跑 §6.1 校验保持 `OK`。

---

## 6. 校验（机器可复现）

### 6.1 一键校验（新检出可运行，12 组断言）

新检出先跑一次 setup 取上游检出（`references/pixelfx`，gitignored），之后随时可复跑：

```bash
node tools/setup.mjs
node work/oblique/samples/tools/verify-matrix.mjs          # 人读输出；加 --json 出机器摘要
```

退出码：`0` 全过 / `1` 断言失败（逐条列出问题）/ `2` 缺上游检出（提示先跑 setup）。断言范围：
[1] 244 行覆盖/唯一性、[2] 全文列对齐 lint、[3] 状态词/交付对账（`2 + 21 + D + P = 244`）、[4] 增量交付行证据（status/notes/evidence 路径存在）、[5] 样板与画廊注册表对账、[6] keep-UID 行约束、[7] pending dispatch 归属、[8] §4.4 逐批进度对账、[9] §5 异常项覆盖、[10] §2.1 能力「全部」列、[11] 摘要常量、[12] 交付护栏/§0.1 算术。

2026-12-05（GP2 交付后）实测（Node v25.8.1）：

```text
[1/12] §3 行覆盖/唯一性           rows 244 | unique 244 | upstream 244 | 10 列 244 | missing 0 | extra 0 | dupes 0
[2/12] 全文列对齐 lint            全文 42 表 / 418 行 / broken 0 | §3 broken 0
[3/12] 状态词/交付对账            2 + 21 + 2 + 219 = 244 | D 2（spatial 2 / keep-UID 0） | P 219 = 221 - D | handling×status 守恒
[4/12] 增量交付行证据             growth rows 2 | evidence tokens 2（bad 0）| token/sample 规则 2 行
[5/12] 样板/画廊注册表对账        samples 25（pixelfx 24 + 自研基线 1） | gallery 25 | delivered rows 25（round1 2 / batch-1 21 / growth 2） | 卡片行 24 | 已认领 24 | 基线豁免 1
[6/12] keep-UID 行约束            keep-UID rows 0 | 注册表冲突 0 | manifest 横版卡片 0/0 | manifest 1776 条
[7/12] pending dispatch 归属      pending 219 | 唯一归属 219 | sum 219 | §4.1 11 行合计 221 | tally {"G2":45,"G3":37,"G4":32,"G5":22,"G6":24,"G7":19,"G8":9,"G9":8,"G10":18,"GP1":5,"GP2":0}
[8/12] §4.4 交付进度对账          §4.4 11/11 行 | Σ初始 221 | Σ已交付 2 | Σ剩余 219
[9/12] §5 异常项覆盖              S1 9 + S2 9 = 18 vs G10 18 | SKY 5 vs GP1 5 | UW 2 vs GP2 2 | cross-dup 0
[10/12] §2.1 能力表「全部」列      能力行 10/10 | 「全部」合计 340（主能力分布，不含 5 条 index-only）| d/b/p 为冻结快照
[11/12] 摘要常量                   total 244 | loop 108/108 | multi-target 2/2 | evidence R42 C42 P160
[12/12] 交付护栏/§0.1 算术         growth 状态批次 tally = §4.4 已交付 | §0.1 合计对账 244 | 2 + 21 + 2 + 219 = 244 | P = 221 - D
OK — 12/12 checks passed; rows=244; upstreamIds=244; pending=219; growthDelivered=2; samples=25; galleryEntries=25
```

### 6.3 验收复核项对照

| 验收复核项 | 落点 | 机器证据 |
|---|---|---|
| 244 条覆盖/唯一/10 列 | §3 全部 13 张分类表 | 6.1 [1][2] |
| 交付对账 `244 = 2 + 20 + 1 + D + P` | §0.1 / §3 status / §4.4 | 6.1 [3][8][12] |
| 首轮 2 条与 Batch-1 21 条不重复排队 | §0.3 / §4.1 | 6.1 [3][7] |
| 每个增量交付行有 sample/evidence 且注册表已接 | §3 notes + §4.4 | 6.1 [4][5] |
| keep-UID（G10/GP1）不新增卡片、横版卡片保留 | §5.1-§5.3 | 6.1 [6][9] |
| 221 pending 每条唯一批次 | §3 notes + §4.1 | 6.1 [7] |
| 能力状态 available/landed（含 NEW-1 水下体积） | §1.5 / §1.6 / §2.1 / §2.2 / §5.4 / §7 | 6.1 [10]；`scene/test.mjs` 47 checks |

### 6.4 复核环境

- 工作树：`G:/personal ai project/code-fx-worktrees/fx-oblique-full`（分支 `codex/fx-oblique-full`，基线 `f73b1f7`）
- Node：`v25.8.1`；上游：`references/pixelfx` @ `5294518c`（244 条，由 `node tools/setup.mjs` 取得）
- 以上输出均为本机实际运行结果；校验入口为 6.1 的 tracked 命令 `work/oblique/samples/tools/verify-matrix.mjs`。

---

## 7. 开放问题与能力状态

### 7.1 原开放问题：已关闭（能力侧）

| 原开放问题 | 结论 | 证据 |
|---|---|---|
| screen 层接线（C7） | **已关闭/已落地**：`scene.mjs` 定义 `layer:"screen"` 校验（:92-103）、分拣（:239-241）、plan（:386-395）、渲染顺序（:445-462）；batch-1 的 rain/damage-number/iris 已实际使用 | `scene.test.mjs` #36 通过 |
| screen-compat 的 perspective 标记（C7/G10） | **已交付**：18 条 keep-UID 屏幕兼容（G10，2026-12-05）——不新增斜俯视卡片（iris 先例），横版卡片不变；相位表/合成/keep-UID/可复现断言见 §5.1-§5.2 | `screen-compat.test.mjs` 1554 checks + `SCREEN-COMPAT-ACCEPTANCE.md` + 按 UID 合成预览 |
| 宿主 pawn 像素接口（C6） | **已关闭/已落地**：`characterPixels` 注入（:204-218）+ `replaceActor`（:113-119/:244-248）+ `art.mjs` `recordCharacterPixels` 逐像素一致 | `scene.test.mjs` #37/#38/#39 通过 |
| 角色位移/朝向/多目标/道具锚点（C5） | **已关闭/已落地**：`moveAt(t,{facing})`、`scene.actors`、`resolveAnchor(prop,"base"/"top")` | `scene.test.mjs` #33/#34/#41 通过 |

### 7.2 仍未落地（future，附 concrete UIDs）

- **无**。NEW-1 underwater volume 已于 2026-12-05 随 GP2 落地（`code-fx:oblique/fish-school`、`code-fx:oblique/jellyfish`；验收 AC-UW-1..6，见 §1.6/§5.4/§4.4），此前记录的唯一 future 能力项关闭。

### 7.3 非能力类注意项（保留）

1. **上游 act 表演不迁移**：上游 73 条带 `export const act`（角色姿态/命中表演）。斜俯视样板只输出特效绘制项，宿主负责角色动画；G4/G5/G8 开工时应确认宿主有对应攻击/受击/死亡动画，否则卡片会「有特效没动作」。
2. **字体/字形许可**（C10）：`core/font.js` 的 mini/big 字形随上游 MIT；复制到斜俯视样板时按 NOTICE 惯例保留署名。
3. **证据补齐**：221 条 `[P]/[C]` 条目在各自批次开工前抽读源码复核；若与本表判断冲突，以源码为准并回写本表（本文件是分发依据，不是不可变规范）。

---

## 8. 附：本轮方法产物（gitignored）

| 产物 | 路径 | 说明 |
|---|---|---|
| 全量 meta | `work/tmp/fx-meta.json` | 244 条动态 import 的 meta + exports |
| 渲染几何 profile | `work/tmp/fx-profile.json` / `work/tmp/fx-report.txt` | 每条 9 个时间点的像素统计（bbox/覆盖/上下分布/帧间变化） |
| 分类数据 | `work/tmp/matrix-data.mjs` | 本文件的唯一数据源（cluster → id 覆盖校验；含 `ROUND1` 与 `NEXT_ROUND` 派发数据） |
| 生成脚本 | `work/tmp/generate-matrix.mjs` | 校验 244 覆盖 → 渲染本文 → 内嵌 §6 校验输出 |
| 校验脚本（已转正） | `work/oblique/samples/tools/verify-matrix.mjs` | 12 组断言（覆盖/列对齐/交付对账/证据/注册表/keep-UID/批次/§4.4/异常项/能力表/摘要/护栏），新检出可运行；见 §6.1 |
