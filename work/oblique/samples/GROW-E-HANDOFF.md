# Line E（G7 + G9 + GP2）交接单 —— 全量斜俯视扩充

> 制作线 E ｜ 工作树 `fx-oblique-grow-e`（分支 `codex/fx-oblique-grow-e`，base `f73b1f7`）
> 上游 `references/pixelfx @ 5294518c`（244 条，MIT） ｜ 契约 `BATCH1-CONTRACT.md` ｜ 矩阵 `BATCH1-ADAPTATION-MATRIX.md`
> 状态：**G7 19/19、G9 8/8 全部交付并测试全绿；GP2 2 条由集成会话（NEW-1 能力所有者）直接交付**（见 §7）。
> 本线**未做任何 git commit/push**、**未修改任何共享/受跟踪文件**（`git status` 只有 `work/oblique/samples/fx|test|vendor` 新增 + gitignored `work/tmp`）。

## 1. 交付总览

| 项 | 数量 | 说明 |
|---|---:|---|
| G7 pickups | 10 | chest-open、coin-spin、collect-burst、crystal-shard、gem-spin、heart-pickup、key-glint、potion、power-star、xp-orb |
| G7 critters | 9 | bird、butterfly、eyeball、flying-skull、frog、ghost、slime、snake、wisp |
| G9 weather | 7 | blizzard、cherry-blossoms、falling-leaves、fireflies、fog、snow、storm |
| G9 lightning | 1 | storm-cloud |
| **本线合计** | **27** | 全部 `code-fx:oblique/<sampleId>` 新卡片；duration/loop 保持上游；全部带可播横版原版对照 |
| GP2（水下） | 2 | fish-school / jellyfish —— 由集成会话随 NEW-1 水体能力直接交付（本线不重复，见 §7） |
| 独立测试套件 | 9 | `grow-*.test.mjs`，独立可跑，合计 **1493 checks / 0 failures** |
| vendor 原版新增 | 27 | 与上游 @5294518c 字节一致（见 `INVENTORY.md` 的 sha256 表） |
| 共用能力缺口 | 0 | 全部用已落地 C1/C2/C3/C7/C8；无新增能力需求 |

逐条清单（UID → sampleId / 文件 / 行数 / duration·loop / keyframes / 所属 suite）见同目录
**`INVENTORY.md`**（机器生成，含 index.mjs import 清单、vendor 哈希、registry entries JSON）。

## 2. 测试套件与实跑结果

每条命令在 worktree 根目录执行；全部独立可跑、失败退出码非 0：

| suite | 覆盖样板 | 实测尾行 |
|---|---|---|
| `grow-pickups-rep` | chest-open、coin-spin（lead 代表样板） | `ok 1 suite, 86 checks, 0 failures` |
| `grow-pickups-a` | collect-burst、crystal-shard、gem-spin、heart-pickup | `ok 1 suite, 180 checks, 0 failures` |
| `grow-pickups-b` | key-glint、potion、power-star、xp-orb | `ok 1 suite, 201 checks, 0 failures` |
| `grow-critters-fly-a` | bird、butterfly、eyeball | `ok 1 suite, 167 checks, 0 failures` |
| `grow-critters-fly-b` | ghost、wisp、flying-skull | `ok 1 suite, 139 checks, 0 failures` |
| `grow-critters-ground` | frog、slime、snake | `ok 1 suite, 163 checks, 0 failures` |
| `grow-weather-a` | blizzard、cherry-blossoms、falling-leaves | `ok 1 suite, 208 checks, 0 failures` |
| `grow-weather-b` | fireflies、fog、snow | `ok 1 suite, 157 checks, 0 failures` |
| `grow-storm` | storm、storm-cloud | `ok 1 suite, 192 checks, 0 failures` |

合计 **1493 checks / 0 failures**；每套件都自带 `[case]` 专项断言（字面标记数：rep 42 / pickups-a 48 / pickups-b 95 /
critters-fly-a 48 / critters-fly-b 53 / critters-ground 19（模板化循环断言）/ weather-a 81 / weather-b 73 / storm 85）。

整线自检（不是交付物，gitignored）：`node work/tmp/grow-e/verify-line-e.mjs` →
`ok line-E gate: 27 samples, 9 suites, 0 failures`（矩阵 inventory、文件名==id、referenceEffectId、keyframes、
vendor 就位、真实场景宿主 8 方向×多时间点、整数像素、loop 跨两周期精确一致/一次性尾段、性能<40ms、无共享文件改动）。

基线回归（本线未改共享文件，仍复跑确认）：`node work/oblique/samples/test.mjs` → 1272 checks/0 failures；
`node work/oblique/scene/test.mjs` → 42 checks/0 failures。

## 3. 每条样板的保留节拍 / 斜俯视重建要点（摘要；完整证据见 `report-S*.md`）

统一口径：真实世界坐标（x,y 地面 + z 高度）、`layer:"ground"|"world"|"screen"`、世界深度排序、地面影子与本体分离、
时间量化后取模保证 `hash(t)=hash(t+T)` 严格成立、一次性命中 `t>=T` 清空；G9 天气用「screen 近景层（角色之后）+
world 远景层（角色/石柱之前）+ ground 世界落点/堆积」；所有屏幕层内容只在近镜头天气/闪白使用。

### G7 pickups（10）
- **chest-open**（once 4.6s）：四次震颤蓄力→盖子弹开→光扇→16 枚金币/宝石世界弹道（3 次衰减弹跳）→由外向内收走→
  空箱按行化成金尘；掉落物各自独立世界 (x,y) 深度排序、地面影子随高度缩小。
- **coin-spin**（loop 1.6s）：1 整圈/循环；正面浮雕星面/受光、侧棱齿纹边、面光扫过、相位星火；影子随受光面变宽/变窄。
- **collect-burst**（once 1.35s）：白闪+十字→细环先出→柔环→星火弯曲刹车悬停熄灭；hit 世界点固定。
- **crystal-shard**（loop 3.2s）：破碎琥珀悬浮摇摆、顶部削断、裂缝光每循环 2 次爬顶/断口喷光、碎片轨道相位封闭。
- **gem-spin**（loop 2.4s）：明工切 8 刻面轮流受光、冠部闪光滚动、地面折射光斑闭合椭圆、星芒 2 次/循环。
- **heart-pickup**（loop 1.2s）：lub-dub 两拍（大挤压+小回声）、光/地环脉动、小心形飘散。
- **key-glint**（loop 2s）：银钥匙悬浮摇摆、掠光 bow→teeth、齿尖迸出火星并持续失高。
- **potion**（loop 2.4s）：瓶身摇晃、药水晃荡、10 气泡整数生灭且液面破裂、木塞薄雾只升不降。
- **power-star**（loop 1.6s）：左右摇摆、每拍膨胀、10 条光射线每循环转 2 个十重节距、每拍 5 颗世界火花。
- **xp-orb**（loop 1.8s）：低空世界 8 字航线（z 8.5–13.5）、彗尾严格=历史路径点、碎屑落地前熄灭、与石柱深度顺序互换。

### G7 critters（9）
- **bird**（2.4s）：世界 8 字航线 + 真实高度（24.2–36.4），爆发扇翅/滑翔/尾羽扇开、松散羽毛独立世界点漂走。
- **butterfly**（3.2s）：世界 8 字，两段爆发 6+7=13 拍整数、滑翔张翅、18 颗光尘 `born==pathAt(phase)` 后下沉。
- **eyeball**（3.2s）：hover 48→真实 z 26.8–33.2，凝视 5 次切换+过冲回弹、1 次眨眼、眼神经 3D 拖尾相位闭合。
- **ghost**（2.4s）：低空 8.8–13.2 飘浮、扇贝下摆滞后拖尾（滞后 90ms）、7 瓣波动、光尘从下摆漏下。
- **wisp**（3.2s）：8 字闭合（自交中心）、魂焰尾+焰团+火星+烟相位封闭并落后于头部、下潜变亮。
- **flying-skull**（2.4s）：z 24.5–29.5，下颌两轮 chatter+一次大张口（每循环 22 次开颌）、颅顶火冠/余烬/烟、
  地面暖光池中心==当前 (x,y)，沿航线与石柱排序真实翻转。
- **frog**（2.6s）：鼓喉/眨眼/下蹲/跃起（真实 z 弧 apex 22）+ 伸舌咬独立 world 蝇 + 落地压扁扬尘、影子最实。
- **slime**（1.8s）：压扁→拉伸跃起（apex 24）→拍地溅 12 滴液滴（相位回收爬回）→晃动眨眼。
- **snake**（2.4s）：22 体节严格在世界闭合路径上、相邻距离有界、hump 23.33u/s 向尾滚、吐舌/扬尘。

### G9 weather（8）
- **blizzard**（8s）：3 层深度水平雪痕 + 阵风半透明雪片 + 雪堆吹雪雾；近景 screen / 远景 world / 雪堆 ground 世界锚定。
- **cherry-blossoms**（10s）：粉花瓣螺旋翻滚下落、受光闪亮、整朵花旋转；近景 screen + 远景 world 双层。
- **falling-leaves**（10s）：秋叶摆动下落、翻转露浅色叶背、顺风漂移、平躺进地面落叶堆并淡出。
- **fireflies**（12s）：32 只世界 z 点各自亮灭节奏+光尾、照亮草尖（受光点全在光源投影下方）；远/中 world、近 screen。
- **fog**（12s）：三团世界 y 带雾堤按深度排序、棱线 `project({x,yBack,zTop})` 精确受力、可平铺噪声整 tile 平移
  （1/2/3 tile per loop）、前景 screen 雾丝。
- **snow**（12s）：远景雪点/中景旋落/近景大晶体（≥3×）、世界雪堆累积+融化（3.98 高度差/闭环）、落雪贴堆面。
- **storm**（10s）：世界锚定云 deck + 双层雨（far world 在角色/石柱后、near screen 最后绘制）+ 每循环一次劈地
  （3.0s 双击 1.00/0.92，同一地面接触 episode）+ 云中片状闪电 + 受控全屏闪白（峰值≤0.2）。
- **storm-cloud**（3s，90 帧量化）：高 z 世界云团 billow 场（世界锚定 1:1 平移证据）、内部放电从内部照亮、
  每循环恰好一次分叉劈地（第 52 帧，落点固定世界点、火花/灼痕在投影处）、far/near 雨真实世界落点。

## 4. 登记信息（集成会话可直接用）

- 新 UID 规则：`code-fx:oblique/<sampleId>`，`style:"pixel"` + `perspective:"oblique"`（由注册表派生）。
- `gallery/sources/oblique.mjs` 的 entries 字段（category/tags/aliases/referenceEffectId/duration/loop）：
  **`INVENTORY.md` §registry entries 已按 line-collect 的生成配方产出 27 条 JSON**，可直接并入。
- `referenceEffectId` 全部指向既有可播横版 pixelfx 原版（画廊 manifest 已有这些卡片，已核对）。

## 5. 集成接线清单（共享文件由集成会话改）

1. `work/oblique/samples/index.mjs`：新增 27 条 import + `samples` 数组条目（import 代码见 `INVENTORY.md`）。
2. `work/oblique/samples/test.mjs`：`GROUP_SUITES` 追加
   `"grow-pickups-rep", "grow-pickups-a", "grow-pickups-b", "grow-critters-fly-a", "grow-critters-fly-b",
   "grow-critters-ground", "grow-weather-a", "grow-weather-b", "grow-storm"`（共 9 个）。
3. `gallery/sources/oblique.mjs` 27 条 entries + `gallery/coverage/animation-coverage.json` additions（+27 UID）
   → `node gallery/build.mjs`、`gallery/test/effect-coverage.test.mjs`、`gallery/test/offline-media.test.mjs`、
   `gallery/tools/audit-coverage.mjs --check`。
4. `work/oblique/samples/vendor/pixelfx/PROVENANCE.md`：补 27 个 vendor 文件的 blob/checkout 哈希（表在 `INVENTORY.md`；
   也可用集成自带的 `tools/sync-vendor-provenance.mjs`）。
5. `BATCH1-ADAPTATION-MATRIX.md` §3：G7/G9 的 27 行 status 改交付结果（集成 `matrix-update.mjs` 按批处理）；
   §4 计数 / §0 对账由集成统一回写。
6. 收集命令（集成 `line-collect.mjs`，在 `fx-oblique-full` worktree 根执行）：

```bash
node work/tmp/line-collect.mjs scan  --line e
node work/tmp/line-collect.mjs copy  --line e --group G7
node work/tmp/line-collect.mjs copy  --line e --group G9
node work/tmp/line-collect.mjs register
```

注意：单组 `plan` 会把另一组的样板列为 `orphan/unmatched`（同一 worktree 含两组文件，属预期）；`copy` 只取该组
已交付 + 全部 test + vendor，安全。GP2 不会被本 worktree 收集（见 §7）。

## 6. 已发现差异/设计选择（非缺陷，供文档记录）

- 上游 `meta.size/origin` 是横版画布口径，斜俯视下不适用；所有内容改为世界坐标/真实 z。
- 一批环境物的上游 `shift(seed)` 相位偏移语义保留（seed≠1 循环相位偏移），便于成组不齐步。
- 量化网格：多数用 1ms 网格；storm-cloud 保持上游 30fps×90 帧、storm 用 1/30000s（与上游同量化口径）。
- ghost 拖尾窗口由 0.3s 调 0.09s（斜俯视尺度）；wisp 增 12 团烟；flying-skull 火冠略高——均为斜俯视可读性调整。
- `lib/math.mjs` 缺 `ease.inOutSine`：分片各自私有实现（6 行），未改共享库；需要时可作为后续共用能力补齐。

## 7. GP2（水下 2 条）状态与归属

- 矩阵 handling=`needs-new-capability`，依赖 NEW-1 水体能力；**集成会话已在 `fx-oblique-full` 落地 NEW-1**
  （`scene.water` + `ctx.waterAt` + 场景渲染）并直接交付 `fish-school` / `jellyfish` + `grow-gp2.test.mjs`（179 checks 绿）。
- 本线按用户口径「GP2 等集成会话验通水体能力后接入」执行：**不重复实现/不覆盖同 UID 文件**，产出：
  - `work/tmp/grow-e/GP2-BLOCKER.md`：上游逐条判读、能力缺口复现案例、接入计划与 AC-UW-1..6 映射；
  - 结论：GP2 以集成会话交付为准（`code-fx:oblique/fish-school`、`code-fx:oblique/jellyfish`），本线 27 条与本线自检
    不包含 GP2 文件；如集成侧要求改由本线交付，需先提交 NEW-1 到共享场景并告知 rebase 点。

## 8. 报告索引

`work/tmp/grow-e/report-E-rep.md`（代表样板）、`report-S1.md`…`report-S8.md`（9 份分片报告：保留节拍、重建细节、
逐条 `[case]` 断言名、实测证据、keyframes、登记建议）。`INVENTORY.md` 为机器生成的交付清单（765 行，含 27 行样板表、
9 个 suite、index.mjs import 清单、27 个 vendor 文件哈希、27 条 registry entries JSON）。

## 9. 最终自检输出（本机实跑，2026-12-05）

```
node work/tmp/grow-e/verify-line-e.mjs
ok   matrix: 29 expected UIDs (G7:19 G9:8 GP2:2)
     G7: delivered 19/19
     G9: delivered 8/8
     GP2: delivered 0/2 | missing pixelfx:critters/fish-school, pixelfx:critters/jellyfish
ok   [2] per-sample contract checked (id/filename/referenceEffectId/keyframes/vendor)
ok   [3] real scene host: 27 samples x 8 facings x probes ok (1512 frames validated)
ok   [4] no shared/tracked file modified; only fx/, test/, vendor/ and work/tmp/ additions
ok   [5] ran 9 standalone grow-* suites
ok line-E gate: 27 samples, 9 suites, 0 failures

集成收集器（在 fx-oblique-full 根执行）：
node work/tmp/line-collect.mjs scan --line e
[scan] new samples 27 · tests 9 · vendor 27 · modified-shared 0
node work/tmp/line-collect.mjs plan --line e --group G7   -> expected 19 · delivered 19 · missing 0
node work/tmp/line-collect.mjs plan --line e --group G9   -> expected 8 · delivered 8 · missing 0
```

## 10. 共用能力/共享文件相关结论

- **无必须新增的共用能力**：27 条只用到已落地 C1/C2/C3/C7/C8（project / 三种 layer / world 深度排序 /
  screen 最后绘制 / loop wrap / createReferencePlayer）。
- 可选小改进（非阻塞）：`lib/math.mjs` 的 `ease` 缺 `inOutSine`，分片内各自私有 6 行实现；如集成要统一可补。
- GP2 依赖的 NEW-1 由集成会话落地（见 §7），本线不重复实现。
- 本线**没有任何共享/受跟踪文件改动**，构建/画廊/发布均留给集成会话。