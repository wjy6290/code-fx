# grow-G2 交付交接（制作线 A）

> 制作线：A ｜ 分组：G2（ground-area one-shots & loops，45 条）｜ 工作树：`G:/personal ai project/code-fx-worktrees/fx-oblique-grow-a-g2`
> 基线：已验收提交 `f73b1f739149395bfbf0b430278652b9f37ad12e` ｜ 上游母集：PixelFX `5294518ce7c72e48b6100a744596e0acf57f2826`（MIT）
> 交付对账：**45/45 条**（G2 pending 45 条 → 45 个新斜俯视样板，含代表 `fire-ring` / `barrel-explosion`）；新增画廊 UID 45 个 `code-fx:oblique/<sampleId>`；一次性 37 + 循环 8。

## 1. 文件清单

- 共享原语：`work/oblique/samples/fx/_g2.mjs`（下行线共享 helper，下划线前缀不会被画廊扫描成特效源；45 条样板共用）
- 样板：`work/oblique/samples/fx/<sampleId>.mjs` × **45**（每条导出 id/name/referenceEffectId/duration/loop/defaultSeed/description/keyframes/frameAt/createReferencePlayer/debug）
- 独立测试：`work/oblique/samples/test/g2-support.mjs`（通用交付底线 `checkGeneric` + 场景宿主驱动/哈希/锚点断言工具）
- 独立套件 × 6（可单独运行）：
  - `work/oblique/samples/test/batch2-g2-core.test.mjs`（2 条） → **ok 132 checks, 0 failures (0.29s)**
  - `work/oblique/samples/test/batch2-g2-explosions.test.mjs`（10 条） → **ok 511 checks, 0 failures (1.11s)**
  - `work/oblique/samples/test/batch2-g2-water-ice.test.mjs`（9 条） → **ok 528 checks, 0 failures (3.67s)**
  - `work/oblique/samples/test/batch2-g2-lightning.test.mjs`（7 条） → **ok 377 checks, 0 failures (0.94s)**
  - `work/oblique/samples/test/batch2-g2-arcane.test.mjs`（5 条） → **ok 256 checks, 0 failures (0.51s)**
  - `work/oblique/samples/test/batch2-g2-shadow-nature.test.mjs`（12 条） → **ok 594 checks, 0 failures (2.92s)**
- 上游 vendor 副本：`work/oblique/samples/vendor/pixelfx/src/fx/<cat>/<name>.js` × 45（与 references 逐字节一致；PROVENANCE 行见 §6）
- 登记信息（机器可读）：`work/tmp/g2-registry.json`；画廊 entries 片段：`work/tmp/g2-gallery-entries.txt`；index.mjs 片段：`work/tmp/g2-index-additions.txt`；逐条断言：`work/tmp/g2-assertions.json`

## 2. 测试实跑结果（本机 Node v25.8.1）

```text
batch2-g2-core                 ok 132 checks, 0 failures (0.29s)
batch2-g2-explosions           ok 511 checks, 0 failures (1.11s)
batch2-g2-water-ice            ok 528 checks, 0 failures (3.67s)
batch2-g2-lightning            ok 377 checks, 0 failures (0.94s)
batch2-g2-arcane               ok 256 checks, 0 failures (0.51s)
batch2-g2-shadow-nature        ok 594 checks, 0 failures (2.92s)

合计：6/6 套件全绿，2398 checks，0 failures（单套件最长 ~3.6s）。
```

复跑命令：

```bash
node work/oblique/samples/test/batch2-g2-core.test.mjs
node work/oblique/samples/test/batch2-g2-explosions.test.mjs
node work/oblique/samples/test/batch2-g2-water-ice.test.mjs
node work/oblique/samples/test/batch2-g2-lightning.test.mjs
node work/oblique/samples/test/batch2-g2-arcane.test.mjs
node work/oblique/samples/test/batch2-g2-shadow-nature.test.mjs
```

- 每条额外由 `work/tmp/g2-audit.mjs` 交叉审计：45/45 文件/导出/时长/loop 对齐上游 meta、整数像素 0 违规、确定性、结束契约、8 方向可渲染；单帧最重 nuke ~15ms（<50ms 门限）。
- 每条 `createReferencePlayer` 用 vendor 原版 + runtime/player.js 在 DOM stub 下实测：就绪/整帧/seek 可复现/dispose。

## 3. 逐条登记表（45 条）

| # | sampleId | 新 UID | 原版 UID | category | duration | loop | seed | 方向 | 行数 | 套件 | checks | keyframes |
|---:|---|---|---|---|---:|---|---:|---|---:|---|---:|---|
| 1 | `fire-ring` | `code-fx:oblique/fire-ring` | `pixelfx:fire/fire-ring` | fire | 3.9s | once | 6 | 无关 | 532 | `test/batch2-g2-core.test.mjs` | 62 | 0.12s 火星旋入蓄力 · 0.32s 脚点白闪 / 火环释放 · 0.62s 环扩散约 62% · 0.9s 环前缘火舌齐燃 · 1.6s 环外圈燃烧 / 下沉 · 2.8s 焦痕余烬冷却 · 3.8s 余烬熄灭（清尾） |
| 2 | `barrel-explosion` | `code-fx:oblique/barrel-explosion` | `pixelfx:explosions/barrel-explosion` | explosions | 5.2s | once | 8 | 无关 | 875 | `test/batch2-g2-core.test.mjs` | 70 | 0.12s 木桶颤栗 / 缝隙喷火 · 0.55s 桶盖鼓起 / 喷烟加剧 · 0.8s 爆炸：火球柱与碎片 · 1.05s 火球展开 / 桶板桶盖升空 · 1.6s 燃料落地继续燃烧 · 2.6s 碎片落定 / 烟柱上升 · 4.4s 焦痕与余烬熄灭 |
| 3 | `cartoon-pow` | `code-fx:oblique/cartoon-pow` | `pixelfx:explosions/cartoon-pow` | explosions | 1.05s | once | 5 | 无关 | 550 | `test/batch2-g2-explosions.test.mjs` | 51 | 0.05s 白闪砸落 / 爆星弹出 · 0.1s 速度线与冲击环 · 0.19s 首字母 P 砸落 · 0.34s POW! 全部落位 · 0.66s 挤压弹散 · 0.86s 字形收尽，小星飞散 · 1.04s 小星熄灭（清尾） |
| 4 | `dirt-explosion` | `code-fx:oblique/dirt-explosion` | `pixelfx:explosions/dirt-explosion` | explosions | 3.6s | once | 3 | 无关 | 522 | `test/batch2-g2-explosions.test.mjs` | 53 | 0.02s 地面白热闪光 · 0.16s 土块与砂砾抛升 · 0.45s 冲击土环抵达 · 0.8s 尘柱 / 尘裙翻滚 · 1.5s 土块落地二次扬尘 · 2.4s 尘土沉降 · 3.55s 焦坑淡去（清尾） |
| 5 | `firework-burst` | `code-fx:oblique/firework-burst` | `pixelfx:explosions/firework-burst` | explosions | 3.6s | once | 9 | 无关 | 474 | `test/batch2-g2-explosions.test.mjs` | 50 | 0.2s 弹体升空 / 金色尾迹 · 0.42s 空中爆裂 / 八芒闪光 · 0.62s 球状星火张开 · 1.1s 星火转色 / 拖尾 · 1.9s 白点噼啪 / 余烬 · 2.7s 星火熄灭 · 3.55s 余烬散尽（清尾） |
| 6 | `firework-rocket` | `code-fx:oblique/firework-rocket` | `pixelfx:explosions/firework-rocket` | explosions | 3.8s | once | 12 | 敏感 | 529 | `test/batch2-g2-explosions.test.mjs` | 51 | 0.12s 地面点火 / 发射光 · 0.5s 火箭升空 / 金色尾迹 · 1.05s 高空爆裂 / 八芒闪光 · 1.35s 棕榈伞张开 · 2s 彗尾下垂 / 金粉飘落 · 2.9s 尾端噼啪 · 3.75s 余烬散尽（清尾） |
| 7 | `grenade` | `code-fx:oblique/grenade` | `pixelfx:explosions/grenade` | explosions | 4.2s | once | 6 | 敏感 | 746 | `test/batch2-g2-explosions.test.mjs` | 54 | 0.18s 抛出 / 引信火花 · 0.95s 落地弹跳 · 1.3s 滚停 / 引信加速 · 1.62s 目标地面爆炸 · 1.85s 白闪 / 破片飞散 · 2.4s 火球转烟 · 3.2s 焦痕余烬冷却 · 4.1s 余烬熄灭（清尾） |
| 8 | `implosion` | `code-fx:oblique/implosion` | `pixelfx:explosions/implosion` | explosions | 1.65s | once | 2 | 无关 | 426 | `test/batch2-g2-explosions.test.mjs` | 47 | 0.2s 光条与碎屑向内汇聚 · 0.55s 虚空球收缩 / 环内收 · 0.8s 坍缩至极小 · 0.95s 静止白点颤动 · 1.02s 内爆点炸开（十字闪光） · 1.3s 双环扩散 / 火花飞散 · 1.64s 余烬熄灭（清尾） |
| 9 | `nuke` | `code-fx:oblique/nuke` | `pixelfx:explosions/nuke` | explosions | 9s | once | 5 | 无关 | 870 | `test/batch2-g2-explosions.test.mjs` | 50 | 0.04s 全屏白闪 · 0.2s 火球升起 / 地面冲击环 · 1s 尘浪横扫 / 冷凝白裙 · 2.2s 蘑菇帽成形（内发光） · 3.6s 柱体供给 / 帽体翻滚 · 5.4s 帽体由火转烟 · 7.2s 帽缘碎裂 / 残余火 · 8.8s 余尘散尽（清尾） |
| 10 | `plasma-explosion` | `code-fx:oblique/plasma-explosion` | `pixelfx:explosions/plasma-explosion` | explosions | 1.7s | once | 7 | 无关 | 466 | `test/batch2-g2-explosions.test.mjs` | 51 | 0.03s 白闪 / 八芒星耀 · 0.14s 等离子球膨胀 · 0.3s 薄壳中空 / 冲击环 · 0.5s 电弧炸开 · 0.7s 球壳消散 / 碎片飞散 · 1.05s 余晖与光斑 · 1.69s 光斑熄灭（清尾） |
| 11 | `small-explosion` | `code-fx:oblique/small-explosion` | `pixelfx:explosions/small-explosion` | explosions | 5.4s | once | 7 | 无关 | 663 | `test/batch2-g2-explosions.test.mjs` | 52 | 0.04s 白闪 / 冲击环 · 0.2s 火球炸开 · 0.55s 火球转烟柱 · 1s 碎石落地 / 碎片燃烧 · 1.8s 烟柱翻滚上升 · 3s 焦痕冷却成焦黑 · 4.6s 余烟 / 余烬 · 5.35s 余烬熄灭（清尾） |
| 12 | `smoke-bomb` | `code-fx:oblique/smoke-bomb` | `pixelfx:explosions/smoke-bomb` | explosions | 5s | once | 3 | 无关 | 573 | `test/batch2-g2-explosions.test.mjs` | 52 | 0.18s 罐体落下弹跳 · 0.55s 滚停 / 引信火花 · 0.95s 爆开（白闪） · 1.4s 烟团贴地涌出 · 2.2s 烟云翻涌至最浓 · 3.3s 随风变薄 · 4.3s 烟散成游丝 / 罐体淡出 · 4.95s 游丝散尽（清尾） |
| 13 | `rain-splash` | `code-fx:oblique/rain-splash` | `pixelfx:water/rain-splash` | water | 2.4s | loop | 9 | 无关 | 481 | `test/batch2-g2-water-ice.test.mjs` | 57 | 0.2s 第一颗雨滴入水 / 水冠张开 · 0.62s 水冠撕成水珠 / 回弹水柱 · 1.1s 同心涟漪交叠 · 1.55s 灯影扫过水面 · 1.95s 细雨点密拍水面 · 2.38s 接缝前的最后一轮水冠 |
| 14 | `ripples` | `code-fx:oblique/ripples` | `pixelfx:water/ripples` | water | 2s | loop | 2 | 无关 | 337 | `test/batch2-g2-water-ice.test.mjs` | 57 | 0.08s 水滴落点 / 白点与弹珠 · 0.35s 首圈推开水面 · 0.8s 两圈交叠拍打 · 1.15s 波峰闪烁 / 近半圈提亮 · 1.6s 外圈渐弱 · 1.95s 接缝前的最后一圈 |
| 15 | `splash` | `code-fx:oblique/splash` | `pixelfx:water/splash` | water | 2.5s | once | 3 | 无关 | 598 | `test/batch2-g2-water-ice.test.mjs` | 59 | 0.08s 石头坠落 / 水面将破 · 0.16s 命中：白闪与水冠 · 0.27s 水冠撕成水珠 · 0.46s 回弹水柱竖起 · 0.62s 水珠接连落水 · 1.2s 泡沫网 / 水雾扩散 · 2.1s 湿痕收尾 |
| 16 | `wave-crash` | `code-fx:oblique/wave-crash` | `pixelfx:water/wave-crash` | water | 3.2s | once | 6 | 敏感 | 541 | `test/batch2-g2-water-ice.test.mjs` | 57 | 0.18s 脚下起涌 · 0.62s 浪唇开始前抛 · 0.95s 浪墙最高 / 翻卷 · 1.2s 砸落崩碎：白沫与水花 · 1.65s 白水继续前涌 · 2.35s 泡沫消散 · 3.1s 湿痕收尾 |
| 17 | `whirlpool` | `code-fx:oblique/whirlpool` | `pixelfx:water/whirlpool` | water | 3s | loop | 5 | 无关 | 290 | `test/batch2-g2-water-ice.test.mjs` | 57 | 0.2s 泡沫臂成形 · 0.75s 第一道泡沫卷入眼口 · 1.3s 螺线纹理旋转 · 1.85s 泡沫碎屑掠过 · 2.4s 眼光最亮 / 远壁反光 · 2.95s 接缝前的同一漩涡相位 |
| 18 | `blizzard-vortex` | `code-fx:oblique/blizzard-vortex` | `pixelfx:ice/blizzard-vortex` | ice | 2s | loop | 17 | 无关 | 399 | `test/batch2-g2-water-ice.test.mjs` | 62 | 0.18s 脚下雪地白化 · 0.55s 风带开始盘旋 · 0.95s 雪片绕柱前后分层 · 1.35s 喉部冷光最亮 · 1.7s 口部扬雪 · 1.95s 接缝前的同一相位 |
| 19 | `frost-nova` | `code-fx:oblique/frost-nova` | `pixelfx:ice/frost-nova` | ice | 3.4s | once | 4 | 无关 | 614 | `test/batch2-g2-water-ice.test.mjs` | 58 | 0.16s 寒霜旋入凝形 · 0.42s 霜环释放 / 冰晶第一圈 · 0.72s 环扩散约 80% · 1.04s 外圈冰晶升起 / 地面结霜 · 1.6s 冰晶颤光 / 飘雪 · 1.95s 开始融化下沉 · 2.65s 冰晶融尽 / 湿霜残痕 |
| 20 | `ice-shatter` | `code-fx:oblique/ice-shatter` | `pixelfx:ice/ice-shatter` | ice | 2.8s | once | 6 | 无关 | 602 | `test/batch2-g2-water-ice.test.mjs` | 60 | 0.1s 冰块立起 / 寒光 · 0.26s 命中：震颤与裂口 · 0.42s 第二道裂纹网 · 0.54s 颤栗 · 0.62s 齐闪白 · 0.68s 炸碎成冰片 · 1.3s 冰片落地滑铲 · 2.3s 冰片碎裂 / 霜痕融化 |
| 21 | `snowflake-burst` | `code-fx:oblique/snowflake-burst` | `pixelfx:ice/snowflake-burst` | ice | 3.2s | once | 8 | 无关 | 475 | `test/batch2-g2-water-ice.test.mjs` | 61 | 0.06s 寒霜向命中点汇聚 · 0.16s 白闪爆开 / 霜环扩散 · 0.42s 雪花向四周旋出 · 0.9s 雪花闪亮 / 开始飘落 · 1.7s 雪花落地摊开 · 2.5s 薄霜与闪光融化 · 3.1s 霜痕收尾 |
| 22 | `lightning-strike` | `code-fx:oblique/lightning-strike` | `pixelfx:lightning/lightning-strike` | lightning | 3s | once | 5 | 无关 | 644 | `test/batch2-g2-lightning.test.mjs` | 52 | 0.16s 地面符印绘制 · 0.5s 先导自天顶探下 · 0.72s 符印迎击线升起 · 0.76s 首道落雷命中 / 白闪雷环 · 1.04s 第二次落雷 · 1.26s 第三次落雷 · 1.9s 通道冷却 / 自上崩解 · 2.9s 焦痕余辉（清尾） |
| 23 | `thunderclap` | `code-fx:oblique/thunderclap` | `pixelfx:lightning/thunderclap` | lightning | 1.9s | once | 6 | 无关 | 572 | `test/batch2-g2-lightning.test.mjs` | 52 | 0.06s 电花旋入胸口 · 0.12s 雷鸣白闪 / 八道雷击 · 0.2s 雷击落地 / 地面灼痕 · 0.3s 冲击环撕开地面 · 0.55s 尘土碎石抛起 / 地面电弧 · 1.05s 余电小弧 · 1.6s 落尘收尾 · 1.89s 清尾（结束） |
| 24 | `zap-hit` | `code-fx:oblique/zap-hit` | `pixelfx:lightning/zap-hit` | lightning | 0.9s | once | 3 | 无关 | 491 | `test/batch2-g2-lightning.test.mjs` | 51 | 0.02s 电弧弹入（进行中） · 0.05s 命中胸口 / 白心过载 · 0.1s 焦痕蕨纹爆发 / 火花甩出 · 0.2s 电弧频闪 · 0.42s 白心坍缩 / 蕨纹冷却 · 0.7s 余辉频闪 · 0.89s 灰烬余痕（清尾） |
| 25 | `emp-blast` | `code-fx:oblique/emp-blast` | `pixelfx:scifi/emp-blast` | scifi | 3.2s | once | 33 | 无关 | 589 | `test/batch2-g2-lightning.test.mjs` | 54 | 0.1s 蓄能盘点亮 / 电弧外放 · 0.3s 蓄能加速 / 地面光晕 · 0.42s 白爆 + 冲击环 · 0.74s 护罩膨胀到最大 / 扫描线滚动 · 1.25s 开始频闪 / 横向撕裂 · 1.58s 崩解：死像素下坠 / 短弧 · 2.4s 余电滋滋 · 3.1s 故障残光（清尾） |
| 26 | `force-field` | `code-fx:oblique/force-field` | `pixelfx:scifi/force-field` | scifi | 2.4s | loop | 5 | 无关 | 556 | `test/batch2-g2-lightning.test.mjs` | 61 | 0.12s 穹顶合拢 / 密封环点亮 · 0.42s 重击命中穹顶（白闪/裂纹） · 0.7s 裂纹冷却 / 涟漪扩散 · 1.1s 板甲反光 / 扫描带升起 · 1.5s 轻击被弹开 · 1.75s 涟漪收拢 / 静默反光 · 2.1s 扫描带爬升 · 2.39s 回到循环起点 |
| 27 | `ground-slam` | `code-fx:oblique/ground-slam` | `pixelfx:impacts/ground-slam` | impacts | 3.2s | once | 5 | 无关 | 560 | `test/batch2-g2-lightning.test.mjs` | 53 | 0.06s 脚点蓄力 / 地面微光 · 0.12s 砸地瞬间：白闪 + 星芒 · 0.22s 裂纹 / 两道冲击环起跑 · 0.4s 尘浪与高尘柱 · 0.72s 碎石腾空 / 裂纹余热 · 1.5s 碎石弹跳落定 · 2.6s 尘土沉降 / 焦痕渐隐 · 3.1s 余尘（清尾） |
| 28 | `spawn-portal` | `code-fx:oblique/spawn-portal` | `pixelfx:spawn/spawn-portal` | spawn | 3.8s | once | 6 | 无关 | 772 | `test/batch2-g2-arcane.test.mjs` | 54 | 0.18s 裂隙撕开 / 符文圈亮起 · 0.52s 第一次喷吐烟雾火星 · 0.76s 第二次喷吐 · 1s 爆发：光柱升起 / 石柱轮廓顶出 · 1.35s 石柱完全升起 / 瓦砾落地 · 2s 裂隙拧紧 / 石柱沉回 · 2.22s 收口白爆 / 微光清尾 |
| 29 | `summon-rise` | `code-fx:oblique/summon-rise` | `pixelfx:spawn/summon-rise` | spawn | 4.6s | once | 9 | 无关 | 738 | `test/batch2-g2-arcane.test.mjs` | 51 | 0.2s 符文双环烧入地面 · 0.78s 12 符文点亮 / 地面震动 · 1.05s 地面炸开：裂口与碎石 · 1.5s 召唤物第一次顶出 · 2.1s 第二次顶出 / 站定 · 2.3s 双眼爆闪 · 3.9s 轮廓消散（清尾） |
| 30 | `magic-circle-cast` | `code-fx:oblique/magic-circle-cast` | `pixelfx:arcane/magic-circle-cast` | arcane | 3.9s | once | 6 | 无关 | 869 | `test/batch2-g2-arcane.test.mjs` | 52 | 0.12s 外环起笔 · 0.42s 外环闭合 / 内环起笔 · 0.7s 六芒星描线 · 1.12s 符文逐个点亮 · 1.52s 白闪 / 光柱爆发 · 2.42s 光柱炸散成微光 · 3.3s 符文熄灭 / 余烬清尾 |
| 31 | `mana-burst` | `code-fx:oblique/mana-burst` | `pixelfx:arcane/mana-burst` | arcane | 1.8s | once | 9 | 无关 | 567 | `test/batch2-g2-arcane.test.mjs` | 51 | 0.08s 法阵亮起 / 能量汇聚 · 0.22s 白闪爆发 · 0.32s 冲击环扩散 · 0.62s 符文飞出减速 · 0.9s 符文逐枚炸开 · 1.32s 余波 / 地面光斑冷却 |
| 32 | `star-fall` | `code-fx:oblique/star-fall` | `pixelfx:arcane/star-fall` | arcane | 2.5s | once | 13 | 无关 | 433 | `test/batch2-g2-arcane.test.mjs` | 48 | 0.12s 区域被点亮 · 0.34s 首颗星落地 · 0.66s 连续落星 / 尾迹切开画面 · 1.05s 中段落星 / 地面环叠加 · 1.42s 末段落星 · 2.1s 落点光斑冷却 · 2.45s 残光清尾 |
| 33 | `smite` | `code-fx:oblique/smite` | `pixelfx:holy/smite` | holy | 2.8s | once | 9 | 无关 | 472 | `test/batch2-g2-lightning.test.mjs` | 54 | 0.18s 地面光斑标记 / 光环收束 · 0.42s 光锤自天顶落下 · 0.5s 光锤加速 / 拖尾 · 0.54s 命中胸口：白闪 + 地面光晕 · 0.62s 冲击环 / 裂纹 / 碎石 · 1.1s 余辉光柱变细 · 2s 裂纹冷却 / 落尘 · 2.75s 地面余辉（清尾） |
| 34 | `dark-explosion` | `code-fx:oblique/dark-explosion` | `pixelfx:shadow/dark-explosion` | shadow | 3.8s | once | 6 | 无关 | 734 | `test/batch2-g2-shadow-nature.test.mjs` | 50 | 0.12s 暗尘旋入 / 地面变暗 · 0.42s 核心搏动 / 收束蓄力 · 0.52s 紫白闪爆 + 黑色星芒 · 0.9s 黑球燃烧 / 碎片飞散 · 1.62s 内爆收束 · 1.9s 爆点 / 烟柱升起 · 3.1s 虚空污渍冷却 · 3.75s 余烬熄灭（清尾） |
| 35 | `grasping-hands` | `code-fx:oblique/grasping-hands` | `pixelfx:shadow/grasping-hands` | shadow | 3.1s | once | 5 | 无关 | 498 | `test/batch2-g2-shadow-nature.test.mjs` | 50 | 0.12s 暗池撕开 · 0.3s 首臂破地 / 墨滴飞溅 · 0.5s 四臂升起 · 0.7s 手爪收紧（clench） · 1.2s 紧绷颤抖 · 1.8s 被拖回池中 · 2.5s 暗池合拢 / 墨斑 |
| 36 | `hex-sigil` | `code-fx:oblique/hex-sigil` | `pixelfx:shadow/hex-sigil` | shadow | 4.2s | once | 7 | 无关 | 556 | `test/batch2-g2-shadow-nature.test.mjs` | 49 | 0.12s 燃笔起笔 · 0.55s 外环描成 · 1.05s 七芒星描成 · 1.35s 内环 / 中心符完成 · 1.62s 符文逐个亮起 · 2.6s 整体闪白 / 短光柱 · 2.74s 咒印崩解 · 3.6s 余烬冷却 |
| 37 | `shadow-flames` | `code-fx:oblique/shadow-flames` | `pixelfx:shadow/shadow-flames` | shadow | 2.4s | loop | 12 | 无关 | 365 | `test/batch2-g2-shadow-nature.test.mjs` | 50 | 0.2s 焦土亮起 / 火舌初升 · 0.6s 五条火舌齐燃 · 1.2s 焰心最盛 · 1.8s 暗烟升腾 · 2.3s 回落到循环起点 |
| 38 | `shadow-tendrils` | `code-fx:oblique/shadow-tendrils` | `pixelfx:shadow/shadow-tendrils` | shadow | 3.2s | once | 3 | 无关 | 477 | `test/batch2-g2-shadow-nature.test.mjs` | 48 | 0.12s 暗池裂开 · 0.35s 首批触须抽出 · 0.7s 七须齐立 / 扭动 · 1.2s 鞭甩 · 1.6s 开始沉回 · 2.2s 末须没入 · 2.8s 暗池合拢 / 墨斑 |
| 39 | `acid-splash` | `code-fx:oblique/acid-splash` | `pixelfx:nature/acid-splash` | nature | 2.8s | once | 6 | 敏感 | 517 | `test/batch2-g2-shadow-nature.test.mjs` | 49 | 0.12s 酸团沿朝向飞出 · 0.3s 落地 / 酸冠爆开 · 0.5s 酸洼成形 / 前缘推进 · 0.7s 酸液沸腾 · 1.2s 气泡鼓起破裂 · 2.2s 酸液蒸干 / 焦痕 · 2.7s 余汽收尾 |
| 40 | `earth-spike` | `code-fx:oblique/earth-spike` | `pixelfx:nature/earth-spike` | nature | 3.4s | once | 5 | 敏感 | 605 | `test/batch2-g2-shadow-nature.test.mjs` | 48 | 0.12s 地缝沿朝向裂开 · 0.34s 首簇尖刺破地 · 0.6s 尖刺簇依次隆起 · 0.9s 前排尖刺齐立 · 1.5s 齐闪白 / 碎裂 · 1.9s 落石翻滚砸地 · 2.6s 石桩下沉 / 扬尘 |
| 41 | `poison-cloud` | `code-fx:oblique/poison-cloud` | `pixelfx:nature/poison-cloud` | nature | 4s | loop | 3 | 无关 | 395 | `test/batch2-g2-shadow-nature.test.mjs` | 52 | 0.3s 毒斑蔓延 · 1s 低空毒气团翻滚 · 1.8s 毒气柱升起 · 2.6s 气泡鼓起破裂 · 3.4s 毒光游移 / 回到循环起点 |
| 42 | `quake` | `code-fx:oblique/quake` | `pixelfx:nature/quake` | nature | 3.1s | once | 12 | 敏感 | 531 | `test/batch2-g2-shadow-nature.test.mjs` | 49 | 0.08s 第一次震动 · 0.5s 第二次震动 / 地裂加速 · 0.92s 第三次震动 / 碎石喷发 · 1.3s 裂缝最宽 / 地砖歪斜 · 2.2s 地缝合拢 · 2.7s 熔光冷却 / 焦痕 |
| 43 | `spore-burst` | `code-fx:oblique/spore-burst` | `pixelfx:nature/spore-burst` | nature | 3.2s | once | 9 | 无关 | 508 | `test/batch2-g2-shadow-nature.test.mjs` | 48 | 0.14s 毒菇挤出地面 · 0.34s 菌盖撑开 / 菌褶发光 · 0.66s 鼓起颤抖（蓄力） · 0.8s 压扁喷出孢子云 · 1.3s 孢子云升起 · 2.15s 蘑菇下沉 / 孢子飘落 · 2.9s 菌斑与余孢 |
| 44 | `thorns` | `code-fx:oblique/thorns` | `pixelfx:nature/thorns` | nature | 2.4s | once | 8 | 无关 | 472 | `test/batch2-g2-shadow-nature.test.mjs` | 48 | 0.1s 地缝外向疾走 · 0.16s 首根荆棘破土 · 0.5s 六根依次隆起 · 0.9s 叶鞘张开 / 绿光 · 1.45s 开始缩回 · 1.9s 末根没入 · 2.3s 扬尘收尾 |
| 45 | `toxic-puddle` | `code-fx:oblique/toxic-puddle` | `pixelfx:nature/toxic-puddle` | nature | 4s | loop | 2 | 无关 | 488 | `test/batch2-g2-shadow-nature.test.mjs` | 53 | 0.3s 毒洼表面微光 · 1s 气泡鼓起 · 1.6s 气泡拉长 / 将破 · 2.2s 破裂涟漪 / 溅珠 · 3.2s 蒸气卷起 / 回到循环起点 |

方向敏感判定：`firework-rocket`（发射点随 facing 旋转）、`grenade`（投掷方向/爆炸动量偏置）、`wave-crash`（沿 facing 推进的水墙）、`acid-splash`/`earth-spike`/`quake`（沿 facing 的地面前缘）；其余 39 条为旋转不变/垂直/屏幕固定效果，测试断言八方向效果帧一致。

## 4. 集成步骤（共享文件由集成会话执行）

1. `work/oblique/samples/index.mjs`：把 `work/tmp/g2-index-additions.txt` 的 45 个 import 加入并追加到 `samples` 数组。
2. `gallery/sources/oblique.mjs`：把 `work/tmp/g2-gallery-entries.txt` 的 45 个 `Object.freeze({...})` 条目加入 `entries`（UID 固定 `code-fx:oblique/<sampleId>`，`perspective` 由注册表生成）。
3. `work/oblique/samples/test.mjs`：如需把本线并入全量门禁，在 `GROUP_SUITES` 增加 6 个套件名：`batch2-g2-core`、`batch2-g2-explosions`、`batch2-g2-water-ice`、`batch2-g2-lightning`、`batch2-g2-arcane`、`batch2-g2-shadow-nature`（也可只并入除 core 外的 5 个；core 已含代表 2 条）。
4. `gallery/coverage/animation-coverage.json`：`additions` 追加 45 条 `code-fx:oblique/<sampleId>`（1,774 → 1,819 量级，以构建实际计数为准；每条带 sourcePath/reason/hash）。
5. 重新构建并提交：`node gallery/build.mjs` → `gallery/index.html` + `gallery/manifest.json`；门禁 `node gallery/test/effect-coverage.test.mjs`、`node gallery/test/offline-media.test.mjs`、`node gallery/tools/audit-coverage.mjs --check`、`node work/oblique/samples/test.mjs`、`node work/oblique/scene/test.mjs`。
6. `work/oblique/samples/README.md` / `BATCH1-ADAPTATION-MATRIX.md` 的 G2 行状态回写（由集成会话统一处理）；本线不再改共享文档。

## 5. 与上游的实现差异汇总（逐条原因已写在各样板 description/注释）

- **画幅重映射**（320×180 固定斜俯视相机，超大半径/高度按锚点周围可用画幅收缩）：fire-ring REACH 92→86；thunderclap 104→86；ground-slam 104→90；smite 冲击 90→72；nuke 全半径/高度 stageRoom 重映射（帽外 34、帽心 64.6、尘浪 67.2、冲击 69.3）；earth-spike 118→108；quake 118→104；poison-cloud 96→62；shadow 池 40/42→34/36；toxic-puddle 宽 42→52；等。
- **时间/结构**：ground-slam 增加 0.12s 蓄力（可读性）；grenade 飞行 1.62→0.95s（斜俯视画幅/可读性）+ 投掷动量偏置；cartoon-pow 补白闪 + 原生 3×5 大写局部字表（lib 字体只有数字/符号）；firework 系列爆高/速度按画幅重映射；star-fall 起点 z=132（画外上方）；smoke-bomb 罐体改闭式落体（上游从画外滚入不可锚定）。
- **锚点口径**：地面场/环境类 = `caster.feet@0`（提交即固定世界点）；命中/爆炸类 = `target.feet@HIT`（地面爆点）与 `target.hit@HIT`（空中爆心）；投掷/前缘类从 `caster.hand@throw` / `feet@0 + facing` 派生；全部固定时刻查询，跳帧重建一致。
- **层/深度**：地面形状 ground 层；真实 z 内容 world 层且按地面点排序；碎石/碎片按落点地面深度分桶（等价上游 drawBack/draw）；force-field / grasping-hands 用 `actor+relativeOrder ±1` 前后层；cartoon-pow 文字 `layer:"screen"` 但世界锚定、正立、原生尺寸。

## 6. vendor PROVENANCE 表行（45 个上游文件，git blob 字节 + SHA-256 前 16）

## Grow-G2 additions (43 ground-area adaptations + the 2 representative sources)

| file | upstream path | blob bytes | SHA-256 (16) |
|---|---|---:|---|
| `src/fx/fire/fire-ring.js` | `src/fx/fire/fire-ring.js` | 8486 | `6c61ba5dfef87b36` |
| `src/fx/explosions/barrel-explosion.js` | `src/fx/explosions/barrel-explosion.js` | 12244 | `6c0a96a36bc57df3` |
| `src/fx/explosions/cartoon-pow.js` | `src/fx/explosions/cartoon-pow.js` | 5844 | `0305c6a848c790c2` |
| `src/fx/explosions/dirt-explosion.js` | `src/fx/explosions/dirt-explosion.js` | 6008 | `69ee4892a7eeb6ec` |
| `src/fx/explosions/firework-burst.js` | `src/fx/explosions/firework-burst.js` | 7239 | `3d532f7a54ae16ac` |
| `src/fx/explosions/firework-rocket.js` | `src/fx/explosions/firework-rocket.js` | 7629 | `ba70fde4a72f3083` |
| `src/fx/explosions/grenade.js` | `src/fx/explosions/grenade.js` | 9790 | `5b22fb2bea44b7dc` |
| `src/fx/explosions/implosion.js` | `src/fx/explosions/implosion.js` | 5844 | `131f8898e7238d0b` |
| `src/fx/explosions/nuke.js` | `src/fx/explosions/nuke.js` | 10698 | `f8cbb8803d593847` |
| `src/fx/explosions/plasma-explosion.js` | `src/fx/explosions/plasma-explosion.js` | 6246 | `28856fa225a42594` |
| `src/fx/explosions/small-explosion.js` | `src/fx/explosions/small-explosion.js` | 8733 | `86b8b0bc9ab75823` |
| `src/fx/explosions/smoke-bomb.js` | `src/fx/explosions/smoke-bomb.js` | 9616 | `7e252d16a14434c8` |
| `src/fx/water/rain-splash.js` | `src/fx/water/rain-splash.js` | 8303 | `9e13b70c904426b9` |
| `src/fx/water/ripples.js` | `src/fx/water/ripples.js` | 3940 | `2a4fbf4544d03947` |
| `src/fx/water/splash.js` | `src/fx/water/splash.js` | 12985 | `511a1f4e5b95c7c9` |
| `src/fx/water/wave-crash.js` | `src/fx/water/wave-crash.js` | 11957 | `c787fa13943c2ce5` |
| `src/fx/water/whirlpool.js` | `src/fx/water/whirlpool.js` | 4596 | `1a096054e162acd8` |
| `src/fx/ice/blizzard-vortex.js` | `src/fx/ice/blizzard-vortex.js` | 6972 | `0a41523a83f39d03` |
| `src/fx/ice/frost-nova.js` | `src/fx/ice/frost-nova.js` | 11206 | `8aec281488236f64` |
| `src/fx/ice/ice-shatter.js` | `src/fx/ice/ice-shatter.js` | 12999 | `3019c63190db3141` |
| `src/fx/ice/snowflake-burst.js` | `src/fx/ice/snowflake-burst.js` | 6534 | `7a7820355463f86b` |
| `src/fx/lightning/lightning-strike.js` | `src/fx/lightning/lightning-strike.js` | 14169 | `bbb6485615807a74` |
| `src/fx/lightning/thunderclap.js` | `src/fx/lightning/thunderclap.js` | 7983 | `4127605c987643e2` |
| `src/fx/lightning/zap-hit.js` | `src/fx/lightning/zap-hit.js` | 6506 | `ad93c93f57babccc` |
| `src/fx/scifi/emp-blast.js` | `src/fx/scifi/emp-blast.js` | 10559 | `df362c6f3bd19023` |
| `src/fx/scifi/force-field.js` | `src/fx/scifi/force-field.js` | 14715 | `850dcdb9864d7131` |
| `src/fx/impacts/ground-slam.js` | `src/fx/impacts/ground-slam.js` | 9506 | `5e62e89d63ae6892` |
| `src/fx/spawn/spawn-portal.js` | `src/fx/spawn/spawn-portal.js` | 15620 | `7fd44a9b60f3b2e7` |
| `src/fx/spawn/summon-rise.js` | `src/fx/spawn/summon-rise.js` | 21942 | `733440802ec249f0` |
| `src/fx/arcane/magic-circle-cast.js` | `src/fx/arcane/magic-circle-cast.js` | 15179 | `bbb2c41a4137040a` |
| `src/fx/arcane/mana-burst.js` | `src/fx/arcane/mana-burst.js` | 6567 | `5e13cd03df803020` |
| `src/fx/arcane/star-fall.js` | `src/fx/arcane/star-fall.js` | 5399 | `424c0a90e86df6a0` |
| `src/fx/holy/smite.js` | `src/fx/holy/smite.js` | 10001 | `f0958ff226cb9114` |
| `src/fx/shadow/dark-explosion.js` | `src/fx/shadow/dark-explosion.js` | 16954 | `23b5383cd80b0705` |
| `src/fx/shadow/grasping-hands.js` | `src/fx/shadow/grasping-hands.js` | 9725 | `1be3c9a79912cb7f` |
| `src/fx/shadow/hex-sigil.js` | `src/fx/shadow/hex-sigil.js` | 8706 | `8ca5b67f2e9a904c` |
| `src/fx/shadow/shadow-flames.js` | `src/fx/shadow/shadow-flames.js` | 5389 | `107009555d9b7ae5` |
| `src/fx/shadow/shadow-tendrils.js` | `src/fx/shadow/shadow-tendrils.js` | 9760 | `9b47a7ff65556acd` |
| `src/fx/nature/acid-splash.js` | `src/fx/nature/acid-splash.js` | 11183 | `ae7344c19cd68088` |
| `src/fx/nature/earth-spike.js` | `src/fx/nature/earth-spike.js` | 14083 | `2d702ba98f099e42` |
| `src/fx/nature/poison-cloud.js` | `src/fx/nature/poison-cloud.js` | 6291 | `7f5b7d0bde966321` |
| `src/fx/nature/quake.js` | `src/fx/nature/quake.js` | 7686 | `a72bd9585da26156` |
| `src/fx/nature/spore-burst.js` | `src/fx/nature/spore-burst.js` | 8137 | `823242f628caeee9` |
| `src/fx/nature/thorns.js` | `src/fx/nature/thorns.js` | 8641 | `0d4ccb1499d6972c` |
| `src/fx/nature/toxic-puddle.js` | `src/fx/nature/toxic-puddle.js` | 7980 | `99eccc21b17c6015` |

## 7. 共用能力缺口（不阻塞本线，供后续收敛）

- `_g2.ballistic` 的 `bounce` 只做 z 弹跳、水平位置在首落点冻结；grenade/smoke-bomb 需要"落地后继续弹跳+滚停"的闭式 hop body（各自样板内局部实现）。建议抽 `_g2.hopBody`。
- 局部 3×5 大写字体（cartoon-pow）：`lib/pixel.mjs` 只有数字与少量符号；后续文字样板建议共享 `pixelTextUpper`。
- 世界空间锯齿折线（lightning-strike/thunderclap 各一份）与"两投影世界点之间的屏幕朝向电弧"（lightning-strike/thunderclap/zap-hit/emp-blast/smite）建议抽 `jaggedWorldPath` / `crackleBetween`。
- 体积云燃烧比色球叶（nuke 帽叶 / smoke-bomb 烟叶）建议收敛 `smokeLobe`；全屏白闪 wash（nuke）建议 `screenWash`；`spikeBlade` 无弯钩、`handRise` 无 grip/clench 参数、`groundPuddle` 无 z 穹顶气泡——本轮均样板内局部 helper 解决。

## 8. 已知测试框架修复（本线内已修，共享文件）

- `work/oblique/samples/test/g2-support.mjs` 的 `checkGeneric` 朝向探针顺序相关 bug：左项 `effectHash(...,{facing})` 会把宿主 facing 置为该方向，右项不传 facing 就沿用，导致 `directionSensitive:true` 恒失败。已改为两侧都显式 pin facing 并在段首/段尾复位 `DEFAULT_FACING`（实测 firework-rocket/grenade/wave-crash/acid-splash/earth-spike/quake 全过）。

## 9. 复现环境

- 工作树 `G:/personal ai project/code-fx-worktrees/fx-oblique-grow-a-g2`（detached @ f73b1f7 + 未跟踪新增文件）；Node v25.8.1；Windows。
- 上游参考 `references/pixelfx` @ 5294518c（junction 只读）；vendor 逐字节副本已就位。
- 临时脚本/日志/截图均在 gitignored 的 `work/tmp/`（g2-*.mjs、shots/），不入库。
