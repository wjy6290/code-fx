# GROW-D 交接：G6 + G8（33 条斜俯视样板）

- 工作树：`G:/personal ai project/code-fx-worktrees/fx-oblique-grow-d-g6-g8`
- 基线：`f73b1f739149395bfbf0b430278652b9f37ad12e`；上游：`pixelfx@5294518ce7c72e48b6100a744596e0acf57f2826`（244 条）
- 交付：33/33 条（14 循环 / 19 一次性）

## 0.0 结果摘要

| 项 | 结果 |
|---|---|
| 交付 | 33 / 33（G6 24 条 + G8 9 条；14 循环 + 19 一次性） |
| 源文件 | 33 个样板 / 20358 行 / 11 个分类 |
| 独立测试 | 9 个套件（8 分组 + 1 全量门禁），实跑 **2,633 checks / 0 failures**（门禁 1,057；分组 1,576） |
| 逐条专项断言 | 1550 条（从分组测试运行输出机读，见 §7） |
| 原版对照 | 33 条 `createReferencePlayer` 全部 smoke：时长等于上游、整帧可渲染、seek 可复现、dispose 释放 |
| 上游 vendor | 33 个原版源码字节一致 = `5294518ce7c72e48b6100a744596e0acf57f2826`（已用 git blob 逐条核对） |
| 共享文件 | 0 改动（无已跟踪文件 diff；未 git add/commit/push） |

## 0. 集成会话执行清单（本线不动共享文件）

1. 从工作树取用：`work/oblique/samples/fx/` 的 33 个样板 + `work/oblique/samples/test/grow-d-*.test.mjs`（9 个套件）+ `work/oblique/samples/vendor/pixelfx/src/fx/**` 的 33 个上游原版副本（SHA 已核对 = `5294518c`；PROVENANCE 可补对应行）。
2. 在 `work/oblique/samples/index.mjs` 追加 §3.2 的 import 与 samples 数组项。
3. 在 `gallery/sources/oblique.mjs` 的 `entries` 追加 §3.1 的 33 条（UID 前缀 `code-fx:oblique/`）。
4. 在 `work/oblique/samples/test.mjs` 的分组套件列表追加本线 8 个分组套件（`grow-d-reps/r/s/t/u/v/w/x`；`grow-d-conformance` 作为本线全量门禁可一并挂接）。
5. 构建与总门禁：`node gallery/build.mjs`（含 effect-coverage 5b 门禁）→ `node gallery/test/effect-coverage.test.mjs` → `node gallery/tools/audit-coverage.mjs --check`（additions 33）→ `node work/oblique/samples/test.mjs`（batch1-generic 会自动覆盖本线 33 条）→ `node work/gallery-test.mjs`。
6. 浏览器证据（card/detail/预览页）与发布由集成会话统一执行；本线证据 = 真实场景宿主的 Node 断言 + 横版原版播放器 smoke + 本地 contact sheet（work/tmp，可丢弃）。
7. 本线未 git add/commit/push；文件均为工作树内的未跟踪新文件（`git status` 无已跟踪文件改动）。

## 1. 交付总表

| # | sampleId | 新 UID | 上游原版 UID | 分类 | 生命周期 | 专项断言 | 文件 |
|---:|---|---|---|---|---|---:|---|
| 1 | `freeze` | `code-fx:oblique/freeze` | `pixelfx:ice/freeze` | ice | once 4s | 57 | `work/oblique/samples/fx/freeze.mjs` (1023 行) |
| 2 | `dissolve-burn` | `code-fx:oblique/dissolve-burn` | `pixelfx:spawn/dissolve-burn` | spawn | once 3.6s | 47 | `work/oblique/samples/fx/dissolve-burn.mjs` (594 行) |
| 3 | `frozen` | `code-fx:oblique/frozen` | `pixelfx:status/frozen` | status | loop 2s | 35 | `work/oblique/samples/fx/frozen.mjs` (834 行) |
| 4 | `petrified` | `code-fx:oblique/petrified` | `pixelfx:status/petrified` | status | once 3.8s | 35 | `work/oblique/samples/fx/petrified.mjs` (939 行) |
| 5 | `hit-flash` | `code-fx:oblique/hit-flash` | `pixelfx:impacts/hit-flash` | impacts | once 0.5s | 35 | `work/oblique/samples/fx/hit-flash.mjs` (525 行) |
| 6 | `glitch` | `code-fx:oblique/glitch` | `pixelfx:scifi/glitch` | scifi | loop 2.4s | 35 | `work/oblique/samples/fx/glitch.mjs` (533 行) |
| 7 | `shatter-death` | `code-fx:oblique/shatter-death` | `pixelfx:spawn/shatter-death` | spawn | once 3.3s | 46 | `work/oblique/samples/fx/shatter-death.mjs` (938 行) |
| 8 | `poof` | `code-fx:oblique/poof` | `pixelfx:spawn/poof` | spawn | once 1.6s | 39 | `work/oblique/samples/fx/poof.mjs` (415 行) |
| 9 | `soul-rise` | `code-fx:oblique/soul-rise` | `pixelfx:spawn/soul-rise` | spawn | once 3.2s | 42 | `work/oblique/samples/fx/soul-rise.mjs` (524 行) |
| 10 | `resurrection` | `code-fx:oblique/resurrection` | `pixelfx:holy/resurrection` | holy | once 4.8s | 47 | `work/oblique/samples/fx/resurrection.mjs` (866 行) |
| 11 | `warp-in` | `code-fx:oblique/warp-in` | `pixelfx:scifi/warp-in` | scifi | once 3s | 53 | `work/oblique/samples/fx/warp-in.mjs` (777 行) |
| 12 | `warp-out` | `code-fx:oblique/warp-out` | `pixelfx:scifi/warp-out` | scifi | once 2.6s | 49 | `work/oblique/samples/fx/warp-out.mjs` (668 行) |
| 13 | `respawn-beam` | `code-fx:oblique/respawn-beam` | `pixelfx:spawn/respawn-beam` | spawn | once 2.5s | 43 | `work/oblique/samples/fx/respawn-beam.mjs` (665 行) |
| 14 | `blink-in` | `code-fx:oblique/blink-in` | `pixelfx:arcane/blink-in` | arcane | once 1.4s | 40 | `work/oblique/samples/fx/blink-in.mjs` (632 行) |
| 15 | `blink-out` | `code-fx:oblique/blink-out` | `pixelfx:arcane/blink-out` | arcane | once 1.6s | 43 | `work/oblique/samples/fx/blink-out.mjs` (608 行) |
| 16 | `bleeding` | `code-fx:oblique/bleeding` | `pixelfx:status/bleeding` | status | loop 2.4s | 45 | `work/oblique/samples/fx/bleeding.mjs` (430 行) |
| 17 | `burning` | `code-fx:oblique/burning` | `pixelfx:status/burning` | status | loop 1.2s | 48 | `work/oblique/samples/fx/burning.mjs` (500 行) |
| 18 | `charmed` | `code-fx:oblique/charmed` | `pixelfx:status/charmed` | status | loop 2.4s | 43 | `work/oblique/samples/fx/charmed.mjs` (435 行) |
| 19 | `confused` | `code-fx:oblique/confused` | `pixelfx:status/confused` | status | loop 2.4s | 43 | `work/oblique/samples/fx/confused.mjs` (373 行) |
| 20 | `cursed` | `code-fx:oblique/cursed` | `pixelfx:status/cursed` | status | loop 2.4s | 46 | `work/oblique/samples/fx/cursed.mjs` (458 行) |
| 21 | `haste` | `code-fx:oblique/haste` | `pixelfx:status/haste` | status | loop 1.2s | 45 | `work/oblique/samples/fx/haste.mjs` (463 行) |
| 22 | `poisoned` | `code-fx:oblique/poisoned` | `pixelfx:status/poisoned` | status | loop 1.6s | 49 | `work/oblique/samples/fx/poisoned.mjs` (597 行) |
| 23 | `rage` | `code-fx:oblique/rage` | `pixelfx:status/rage` | status | loop 1.2s | 47 | `work/oblique/samples/fx/rage.mjs` (574 行) |
| 24 | `sleep` | `code-fx:oblique/sleep` | `pixelfx:status/sleep` | status | loop 2.4s | 44 | `work/oblique/samples/fx/sleep.mjs` (306 行) |
| 25 | `slowed` | `code-fx:oblique/slowed` | `pixelfx:status/slowed` | status | loop 2.4s | 46 | `work/oblique/samples/fx/slowed.mjs` (437 行) |
| 26 | `leaf-storm` | `code-fx:oblique/leaf-storm` | `pixelfx:nature/leaf-storm` | nature | loop 2.4s | 47 | `work/oblique/samples/fx/leaf-storm.mjs` (389 行) |
| 27 | `exclamation` | `code-fx:oblique/exclamation` | `pixelfx:ui/exclamation` | ui | once 1.4s | 50 | `work/oblique/samples/fx/exclamation.mjs` (428 行) |
| 28 | `crit-number` | `code-fx:oblique/crit-number` | `pixelfx:ui/crit-number` | ui | once 1.5s | 52 | `work/oblique/samples/fx/crit-number.mjs` (729 行) |
| 29 | `level-up` | `code-fx:oblique/level-up` | `pixelfx:ui/level-up` | ui | once 3.2s | 61 | `work/oblique/samples/fx/level-up.mjs` (960 行) |
| 30 | `coin-drop` | `code-fx:oblique/coin-drop` | `pixelfx:spawn/coin-drop` | spawn | once 3s | 49 | `work/oblique/samples/fx/coin-drop.mjs` (539 行) |
| 31 | `charge-up` | `code-fx:oblique/charge-up` | `pixelfx:lightning/charge-up` | lightning | once 2.7s | 60 | `work/oblique/samples/fx/charge-up.mjs` (683 行) |
| 32 | `electrified` | `code-fx:oblique/electrified` | `pixelfx:lightning/electrified` | lightning | loop 2s | 61 | `work/oblique/samples/fx/electrified.mjs` (556 行) |
| 33 | `curse` | `code-fx:oblique/curse` | `pixelfx:shadow/curse` | shadow | once 3.4s | 68 | `work/oblique/samples/fx/curse.mjs` (960 行) |

## 2. 逐条登记信息（category / tags / aliases / 关键时点）

| sampleId | category | tags | aliases | keyframes (s) |
|---|---|---|---|---|
| `freeze` | ice | ice, freeze, encasement, actor-relative, character-pixels | 冰封 / 冰冻 / 冰封术 | 0.08 霜线窜入/霜缘爬升；0.66 冰壳结晶；1.4 棱面流光/冻结保持；2.28 裂痕扩散；2.48 白闪；2.72 冰壳炸裂/融化；3.4 地面霜壳消退 |
| `dissolve-burn` | spawn | spawn, death, burn, ash, embers, character-pixels | 焚烧消散 / 焚化 | 0.15 脚底点燃；0.6 灰烬缝爬过小腿；1.1 腰部炭化/火舌；1.6 烧到胸口；2.05 身体烧尽；2.6 余烬/余烟；3.4 焦痕与余烟消退 |
| `frozen` | status | status, ice, freeze, frozen, actor-relative, character-pixels, loop | 冰冻 / 冰冻状态 / 冻结 | 0.1 霜蕨从轮廓爬入；0.42 冰壳成形 / 雪落肩头；0.5 发抖（第一次）；1.06 冰棱滴水 / 呼气白雾；1.5 发抖（第二次）；1.86 霜壳回缩 / 地面霜壳呼吸 |
| `petrified` | status | status, stone, petrify, encasement, character-pixels | 石化 / 石像 | 0.28 石纹爬过小腿（角色仍正常）；0.62 石化爬过腰部；0.95 整尊石化定格（接管角色精灵）；1.5 雕像静置 / 碎石剥落；1.95 裂纹扩散；2.2 白闪 / 崩碎；3.35 碎石落地 / 尘雾沉降 |
| `hit-flash` | impacts | impact, hit, flash, character-pixels | 受击闪白 / 命中闪光 | 0.01 白帧；0.05 冲击爆点；0.09 红闪；0.15 白描边；0.2 红色冷却；0.42 恢复原精灵 |
| `glitch` | scifi | scifi, glitch, digital, corrupt, character-pixels, loop | 故障撕裂 / 故障 / 数字撕裂 | 0.34 爆发 1：RGB 分离 + 撕裂；0.55 短暂恢复/扫描带；1.16 爆发 2：抽线/坏块；1.72 爆发 3 开始：逐行错位；1.95 海报化白闪；2.3 回到干净信号（循环起点） |
| `shatter-death` | spawn | spawn, death, shatter, shards, character-pixels | 碎冰之死 / 碎裂死亡 / 碎身 | 0.12 寒霜爬升；0.5 冰壳封死；0.82 流光扫过；1.16 胸口裂纹；1.4 冰壳炸裂；2.15 碎片落地/融化；3.1 地面霜痕 |
| `poof` | spawn | spawn, death, despawn, smoke, cartoon | 卡通烟团消散 / 噗嗤消失 / 烟雾消失 | 0.05 白色爆闪；0.16 烟球炸开/速度线；0.35 烟团合拢盖住身体；0.7 烟团上浮扩散；1.05 逐球收缩；1.45 余烟散尽 |
| `soul-rise` | spawn | spawn, death, soul, ghost, rise, character-pixels | 灵魂升天 / 魂体上升 | 0.18 轮廓亮起；0.42 魂体脱壳；0.85 地面光环扩散；1.35 魂体拉升/魂尾摆动；1.85 升至最高；2.35 自下而上变薄；3.05 魂光散尽 |
| `resurrection` | holy | holy, revive, wings, halo, character-pixels | 圣光复活 / 复活 / 重生 | 0.3 光柱倾泻/落地；0.7 生命自脚底爬升；1.15 白光复原；1.6 光翼展开/光环成形；2.25 振翅；3.1 羽翼散落；4.5 余晖散尽 |
| `warp-in` | scifi | scifi, teleport, warp, beam, spawn | 跃迁抵达 / 传送到达 / 折跃入场 | 0.2 导引光丝下落/靶环收拢；0.34 光柱砸落/地面冲击波；0.62 扫描线起扫（头顶）；1.1 身体显形过半；1.82 身体成形/恢复原精灵；2.16 光柱向上收束；2.72 余光/光点散尽 |
| `warp-out` | scifi | scifi, teleport, warp, beam, despawn | 跃迁离开 / 传送离开 / 折跃离场 | 0.2 光屑汇聚/靶环收拢；0.42 白闪/角色隐去；0.62 光柱升起；0.78 头顶开始瓦解；1.05 身体大半化光上升；1.3 光柱底部离地；1.62 光柱离场/余光散尽 |
| `respawn-beam` | spawn | spawn, respawn, beam, scanline, character-pixels | 重生光柱 / 刷新光束 | 0.2 导引光丝/地面光点汇聚；0.32 光柱砸落/地面冲击环；0.4 扫描光带起扫（头顶）；0.9 身体写回过半；1.35 身体写完；1.47 光柱底部离地；1.9 余光/上升光点散尽 |
| `blink-in` | arcane | arcane, blink, teleport, appear | 闪现入场 / 闪现到达 / 瞬移 | 0.12 光屑螺旋汇聚；0.26 聚成亮点；0.36 张开成竖线；0.44 向两侧张开成人影；0.48 抵达/恢复原精灵；0.9 光晕冷却；1.3 星光/地环散尽 |
| `blink-out` | arcane | arcane, blink, teleport, vanish | 闪现离场 / 闪现离开 / 瞬移消失 | 0.18 光流汇聚/轮廓电弧；0.32 白闪/角色隐去；0.38 人影收成竖光；0.48 竖光缩成一点；0.52 爆点/光屑四散；0.8 残影淡去；1.4 地环/余烬散尽 |
| `bleeding` | status | status, bleed, blood, dot, actor-relative, loop | 流血 / 出血 | 0.22 三道伤口渗血；0.72 血珠沿身体下淌；1.2 心跳：身体泛红 / 第一道伤口喷血；1.78 血滴落地溅开；2.32 血泊涟漪（回到循环起点） |
| `burning` | status | status, fire, burn, dot, actor-relative, loop | 燃烧 / 着火 | 0.12 四处火舌点燃；0.3 火星上飘 / 焦痕扩散；0.6 爆燃：火焰窜高、角色闪白一帧；0.9 余温橙色 / 薄烟；1.15 火舌回落（回到循环起点） |
| `charmed` | status | status, charm, hearts, actor-relative, loop | 魅惑 / 心形 | 0.22 大爱心浮现 / 第一次心跳；0.6 爱心波纹扩散；0.95 小爱心上浮；1.42 第二次心跳（较弱的 dub）；2.15 星光点缀（回到循环起点） |
| `confused` | status | status, confused, dizzy, actor-relative, loop | 混乱 / 困惑 / 头晕 | 0.16 第一个问号弹出 / 螺旋起转；0.8 第二个问号弹出；1.2 螺旋半程（转过一圈）；1.6 第三个问号弹出 / 三问号同屏；2.2 问号缩小消失（回到循环起点） |
| `cursed` | status | status, curse, hex, dark, actor-relative, loop | 诅咒状态 / 诅咒 | 0.3 污渍从脚下蔓延 / 紫烟升起；0.62 骷髅故障浮现；1.2 污渍爬到最高 / 符文绕身；1.85 潮水回落 / 骷髅开始消散；2.22 骷髅消失（回到循环起点） |
| `haste` | status | status, haste, speed, buff, directional, loop | 疾速 / 加速 | 0.16 三道残影拉开；0.4 速度线掠过身体；0.62 脚跟尘土扬起；0.92 前缘冷光闪烁；1.15 残影回收到循环起点 |
| `poisoned` | status | status, poison, toxic, dot, character-pixels, loop | 中毒 / 毒 | 0.02 中毒换皮（毒潮涌起）；0.2 第一拍：身体抖动 / 毒汗凝结；0.5 毒脉爬出伤口；0.82 第二拍：水泡鼓起并炸开；1.2 毒气气泡升腾；1.5 回到循环起点 |
| `rage` | status | status, rage, berserk, anger, buff, loop | 暴怒 / 狂暴 / 愤怒 | 0.02 红池/裂纹点亮；0.07 第一拍：身体抖动 + 怒气符号涨大；0.2 抖完：怒气符号稳定；0.31 第二拍：应力线与蒸汽爆开；0.6 裂纹发红 / 蒸汽上飘；1 怒火余波（回到循环起点） |
| `sleep` | status | status, sleep, zzz, actor-relative, loop | 睡眠 / 沉睡 | 0.02 第一枚 Z 起手 / 呼吸梦光；0.3 Z 升起并长大；0.6 第二枚 Z 冒出；1.2 Z 链绕到头顶后侧；1.8 高处 Z 碎成梦尘；2.2 回到循环起点 |
| `slowed` | status | status, slow, clock, debuff, actor-relative, loop | 减速 / 迟缓 | 0.02 表盘浮现 / 冷膜；0.43 第一格：走针闪一下；1.03 第二格：残影拖出；1.63 第三格：慢速水滴下沉；2.23 第四格：水滴落地荡开慢环；2.36 回到循环起点 |
| `leaf-storm` | nature | nature, wind, leaves, aura, actor-relative, loop | 落叶风暴 / 叶暴 | 0.05 脚下落叶起旋；0.4 第一圈：叶片绕身后；0.8 叶片扫到身前 / 翻面；1.3 上升螺旋 / 风带流动；1.9 叶片从头顶甩出；2.3 回到循环起点 |
| `exclamation` | ui | ui, alert, emote, overhead, screen-facing | 头顶感叹号 / 感叹号 / 警觉 | 0.05 弹出上冲（拉长）；0.14 落地压扁；0.28 抖动回稳；0.6 悬停 / 闪光；1.1 白色爆开；1.32 星屑散尽 |
| `crit-number` | ui | ui, critical, damage, number, text, screen-space | 暴击数字 / 暴击字 | 0.02 白色巨型数字砸入；0.1 CRIT 标签盖章；0.3 星爆冷却 / 抖屏衰减；0.5 高光扫过；0.94 上浮淡出；1.12 炸成星环火花；1.42 余烬散尽 |
| `level-up` | ui | ui, level, reward, text, light, screen-space | 升级光柱 / 升级 / 升级光效 | 0.14 金色流光汇聚；0.3 释放：光柱拔起；0.6 光环攀爬 / 体表染金；1 LEVEL UP 落下；1.24 高光扫过；2.3 逐字爆散；2.9 余烬消散 |
| `coin-drop` | spawn | spawn, loot, coins, drop, ground | 金币喷落 / 金币掉落 / 掉金币 | 0.06 烟团炸开 + 金币喷出；0.4 金币升至最高点；0.8 第一批落地反弹；1.4 金币落定平躺；2.15 第一枚金币闪没；2.6 金币依次消失；2.95 地面余晖清空 |
| `charge-up` | lightning | lightning, charge, power-up, actor-relative | 蓄力电光 / 蓄力 / 蓄电 | 0.14 起手：光条开始汇聚；0.62 汇聚加速 / 电核成形；1.18 蓄力顶点 / 电核最大；1.6 释放：白闪 + 爆发；1.78 闪电劈出 / 地面电环；2.18 余电噼啪；2.68 余波收尾 |
| `electrified` | lightning | lightning, electric, status, arcs, actor-relative, loop | 感电 / 电击状态 | 0.1 第一次电击 / 全身电气剪影；0.4 电弧沿身体爬行；0.73 第二次电击 / 火花迸射；1 地面放电；1.37 第三次电击；1.7 电弧回缠 / 冷光描边；1.98 回到循环起点 |
| `curse` | shadow | shadow, curse, skull, aura, actor-relative | 暗影诅咒 / 诅咒光环 | 0.2 黑雾聚拢；0.5 骷髅将落；0.55 骷髅砸落 + 白闪冲击环；0.9 眼窝燃烧 / 诅咒灌注身体；1.72 骷髅裂开；1.98 骷髅崩碎 / 骨块坠落；2.7 诅咒退去 / 暗影残渍 |

## 3. 注册片段（集成会话粘贴，勿由本线直接改共享文件）

### 3.1 `gallery/sources/oblique.mjs` → `entries` 末尾追加

```js
  Object.freeze({
    sampleId: "freeze",
    category: "ice",
    tags: Object.freeze([...OBLIQUE, "ice", "freeze", "encasement", "actor-relative", "character-pixels"]),
    aliases: Object.freeze([...CN_OBLIQUE, "冰封", "冰冻", "冰封术"]),
  }),
  Object.freeze({
    sampleId: "dissolve-burn",
    category: "spawn",
    tags: Object.freeze([...OBLIQUE, "spawn", "death", "burn", "ash", "embers", "character-pixels"]),
    aliases: Object.freeze([...CN_OBLIQUE, "焚烧消散", "焚化"]),
  }),
  Object.freeze({
    sampleId: "frozen",
    category: "status",
    tags: Object.freeze([...OBLIQUE, "status", "ice", "freeze", "frozen", "actor-relative", "character-pixels", "loop"]),
    aliases: Object.freeze([...CN_OBLIQUE, "冰冻", "冰冻状态", "冻结"]),
  }),
  Object.freeze({
    sampleId: "petrified",
    category: "status",
    tags: Object.freeze([...OBLIQUE, "status", "stone", "petrify", "encasement", "character-pixels"]),
    aliases: Object.freeze([...CN_OBLIQUE, "石化", "石像"]),
  }),
  Object.freeze({
    sampleId: "hit-flash",
    category: "impacts",
    tags: Object.freeze([...OBLIQUE, "impact", "hit", "flash", "character-pixels"]),
    aliases: Object.freeze([...CN_OBLIQUE, "受击闪白", "命中闪光"]),
  }),
  Object.freeze({
    sampleId: "glitch",
    category: "scifi",
    tags: Object.freeze([...OBLIQUE, "scifi", "glitch", "digital", "corrupt", "character-pixels", "loop"]),
    aliases: Object.freeze([...CN_OBLIQUE, "故障撕裂", "故障", "数字撕裂"]),
  }),
  Object.freeze({
    sampleId: "shatter-death",
    category: "spawn",
    tags: Object.freeze([...OBLIQUE, "spawn", "death", "shatter", "shards", "character-pixels"]),
    aliases: Object.freeze([...CN_OBLIQUE, "碎冰之死", "碎裂死亡", "碎身"]),
  }),
  Object.freeze({
    sampleId: "poof",
    category: "spawn",
    tags: Object.freeze([...OBLIQUE, "spawn", "death", "despawn", "smoke", "cartoon"]),
    aliases: Object.freeze([...CN_OBLIQUE, "卡通烟团消散", "噗嗤消失", "烟雾消失"]),
  }),
  Object.freeze({
    sampleId: "soul-rise",
    category: "spawn",
    tags: Object.freeze([...OBLIQUE, "spawn", "death", "soul", "ghost", "rise", "character-pixels"]),
    aliases: Object.freeze([...CN_OBLIQUE, "灵魂升天", "魂体上升"]),
  }),
  Object.freeze({
    sampleId: "resurrection",
    category: "holy",
    tags: Object.freeze([...OBLIQUE, "holy", "revive", "wings", "halo", "character-pixels"]),
    aliases: Object.freeze([...CN_OBLIQUE, "圣光复活", "复活", "重生"]),
  }),
  Object.freeze({
    sampleId: "warp-in",
    category: "scifi",
    tags: Object.freeze([...OBLIQUE, "scifi", "teleport", "warp", "beam", "spawn"]),
    aliases: Object.freeze([...CN_OBLIQUE, "跃迁抵达", "传送到达", "折跃入场"]),
  }),
  Object.freeze({
    sampleId: "warp-out",
    category: "scifi",
    tags: Object.freeze([...OBLIQUE, "scifi", "teleport", "warp", "beam", "despawn"]),
    aliases: Object.freeze([...CN_OBLIQUE, "跃迁离开", "传送离开", "折跃离场"]),
  }),
  Object.freeze({
    sampleId: "respawn-beam",
    category: "spawn",
    tags: Object.freeze([...OBLIQUE, "spawn", "respawn", "beam", "scanline", "character-pixels"]),
    aliases: Object.freeze([...CN_OBLIQUE, "重生光柱", "刷新光束"]),
  }),
  Object.freeze({
    sampleId: "blink-in",
    category: "arcane",
    tags: Object.freeze([...OBLIQUE, "arcane", "blink", "teleport", "appear"]),
    aliases: Object.freeze([...CN_OBLIQUE, "闪现入场", "闪现到达", "瞬移"]),
  }),
  Object.freeze({
    sampleId: "blink-out",
    category: "arcane",
    tags: Object.freeze([...OBLIQUE, "arcane", "blink", "teleport", "vanish"]),
    aliases: Object.freeze([...CN_OBLIQUE, "闪现离场", "闪现离开", "瞬移消失"]),
  }),
  Object.freeze({
    sampleId: "bleeding",
    category: "status",
    tags: Object.freeze([...OBLIQUE, "status", "bleed", "blood", "dot", "actor-relative", "loop"]),
    aliases: Object.freeze([...CN_OBLIQUE, "流血", "出血"]),
  }),
  Object.freeze({
    sampleId: "burning",
    category: "status",
    tags: Object.freeze([...OBLIQUE, "status", "fire", "burn", "dot", "actor-relative", "loop"]),
    aliases: Object.freeze([...CN_OBLIQUE, "燃烧", "着火"]),
  }),
  Object.freeze({
    sampleId: "charmed",
    category: "status",
    tags: Object.freeze([...OBLIQUE, "status", "charm", "hearts", "actor-relative", "loop"]),
    aliases: Object.freeze([...CN_OBLIQUE, "魅惑", "心形"]),
  }),
  Object.freeze({
    sampleId: "confused",
    category: "status",
    tags: Object.freeze([...OBLIQUE, "status", "confused", "dizzy", "actor-relative", "loop"]),
    aliases: Object.freeze([...CN_OBLIQUE, "混乱", "困惑", "头晕"]),
  }),
  Object.freeze({
    sampleId: "cursed",
    category: "status",
    tags: Object.freeze([...OBLIQUE, "status", "curse", "hex", "dark", "actor-relative", "loop"]),
    aliases: Object.freeze([...CN_OBLIQUE, "诅咒状态", "诅咒"]),
  }),
  Object.freeze({
    sampleId: "haste",
    category: "status",
    tags: Object.freeze([...OBLIQUE, "status", "haste", "speed", "buff", "directional", "loop"]),
    aliases: Object.freeze([...CN_OBLIQUE, "疾速", "加速"]),
  }),
  Object.freeze({
    sampleId: "poisoned",
    category: "status",
    tags: Object.freeze([...OBLIQUE, "status", "poison", "toxic", "dot", "character-pixels", "loop"]),
    aliases: Object.freeze([...CN_OBLIQUE, "中毒", "毒"]),
  }),
  Object.freeze({
    sampleId: "rage",
    category: "status",
    tags: Object.freeze([...OBLIQUE, "status", "rage", "berserk", "anger", "buff", "loop"]),
    aliases: Object.freeze([...CN_OBLIQUE, "暴怒", "狂暴", "愤怒"]),
  }),
  Object.freeze({
    sampleId: "sleep",
    category: "status",
    tags: Object.freeze([...OBLIQUE, "status", "sleep", "zzz", "actor-relative", "loop"]),
    aliases: Object.freeze([...CN_OBLIQUE, "睡眠", "沉睡"]),
  }),
  Object.freeze({
    sampleId: "slowed",
    category: "status",
    tags: Object.freeze([...OBLIQUE, "status", "slow", "clock", "debuff", "actor-relative", "loop"]),
    aliases: Object.freeze([...CN_OBLIQUE, "减速", "迟缓"]),
  }),
  Object.freeze({
    sampleId: "leaf-storm",
    category: "nature",
    tags: Object.freeze([...OBLIQUE, "nature", "wind", "leaves", "aura", "actor-relative", "loop"]),
    aliases: Object.freeze([...CN_OBLIQUE, "落叶风暴", "叶暴"]),
  }),
  Object.freeze({
    sampleId: "exclamation",
    category: "ui",
    tags: Object.freeze([...OBLIQUE, "ui", "alert", "emote", "overhead", "screen-facing"]),
    aliases: Object.freeze([...CN_OBLIQUE, "头顶感叹号", "感叹号", "警觉"]),
  }),
  Object.freeze({
    sampleId: "crit-number",
    category: "ui",
    tags: Object.freeze([...OBLIQUE, "ui", "critical", "damage", "number", "text", "screen-space"]),
    aliases: Object.freeze([...CN_OBLIQUE, "暴击数字", "暴击字"]),
  }),
  Object.freeze({
    sampleId: "level-up",
    category: "ui",
    tags: Object.freeze([...OBLIQUE, "ui", "level", "reward", "text", "light", "screen-space"]),
    aliases: Object.freeze([...CN_OBLIQUE, "升级光柱", "升级", "升级光效"]),
  }),
  Object.freeze({
    sampleId: "coin-drop",
    category: "spawn",
    tags: Object.freeze([...OBLIQUE, "spawn", "loot", "coins", "drop", "ground"]),
    aliases: Object.freeze([...CN_OBLIQUE, "金币喷落", "金币掉落", "掉金币"]),
  }),
  Object.freeze({
    sampleId: "charge-up",
    category: "lightning",
    tags: Object.freeze([...OBLIQUE, "lightning", "charge", "power-up", "actor-relative"]),
    aliases: Object.freeze([...CN_OBLIQUE, "蓄力电光", "蓄力", "蓄电"]),
  }),
  Object.freeze({
    sampleId: "electrified",
    category: "lightning",
    tags: Object.freeze([...OBLIQUE, "lightning", "electric", "status", "arcs", "actor-relative", "loop"]),
    aliases: Object.freeze([...CN_OBLIQUE, "感电", "电击状态"]),
  }),
  Object.freeze({
    sampleId: "curse",
    category: "shadow",
    tags: Object.freeze([...OBLIQUE, "shadow", "curse", "skull", "aura", "actor-relative"]),
    aliases: Object.freeze([...CN_OBLIQUE, "暗影诅咒", "诅咒光环"]),
  }),
```

### 3.2 `work/oblique/samples/index.mjs` → import + samples 数组追加

```js
import * as freeze from "./fx/freeze.mjs";
import * as dissolveBurn from "./fx/dissolve-burn.mjs";
import * as frozen from "./fx/frozen.mjs";
import * as petrified from "./fx/petrified.mjs";
import * as hitFlash from "./fx/hit-flash.mjs";
import * as glitch from "./fx/glitch.mjs";
import * as shatterDeath from "./fx/shatter-death.mjs";
import * as poof from "./fx/poof.mjs";
import * as soulRise from "./fx/soul-rise.mjs";
import * as resurrection from "./fx/resurrection.mjs";
import * as warpIn from "./fx/warp-in.mjs";
import * as warpOut from "./fx/warp-out.mjs";
import * as respawnBeam from "./fx/respawn-beam.mjs";
import * as blinkIn from "./fx/blink-in.mjs";
import * as blinkOut from "./fx/blink-out.mjs";
import * as bleeding from "./fx/bleeding.mjs";
import * as burning from "./fx/burning.mjs";
import * as charmed from "./fx/charmed.mjs";
import * as confused from "./fx/confused.mjs";
import * as cursed from "./fx/cursed.mjs";
import * as haste from "./fx/haste.mjs";
import * as poisoned from "./fx/poisoned.mjs";
import * as rage from "./fx/rage.mjs";
import * as sleep from "./fx/sleep.mjs";
import * as slowed from "./fx/slowed.mjs";
import * as leafStorm from "./fx/leaf-storm.mjs";
import * as exclamation from "./fx/exclamation.mjs";
import * as critNumber from "./fx/crit-number.mjs";
import * as levelUp from "./fx/level-up.mjs";
import * as coinDrop from "./fx/coin-drop.mjs";
import * as chargeUp from "./fx/charge-up.mjs";
import * as electrified from "./fx/electrified.mjs";
import * as curse from "./fx/curse.mjs";
// samples 数组末尾追加（保持已有顺序不变）：
  freeze,
  dissolveBurn,
  frozen,
  petrified,
  hitFlash,
  glitch,
  shatterDeath,
  poof,
  soulRise,
  resurrection,
  warpIn,
  warpOut,
  respawnBeam,
  blinkIn,
  blinkOut,
  bleeding,
  burning,
  charmed,
  confused,
  cursed,
  haste,
  poisoned,
  rage,
  sleep,
  slowed,
  leafStorm,
  exclamation,
  critNumber,
  levelUp,
  coinDrop,
  chargeUp,
  electrified,
  curse,
```

## 4. 独立测试与实跑结果

| 套件 | 命令 | 结果 |
|---|---|---|
| 本线全量门禁 | `node work/oblique/samples/test/grow-d-conformance.test.mjs` | ok 1 suite, 1057 checks, 0 failures (2.90s) |
| grow-d-reps | `node work/oblique/samples/test/grow-d-reps.test.mjs` | ok 1 suite, 106 checks, 0 failures (0.20s) |
| grow-d-r | `node work/oblique/samples/test/grow-d-r.test.mjs` | ok 1 suite, 140 checks, 0 failures (0.45) |
| grow-d-s | `node work/oblique/samples/test/grow-d-s.test.mjs` | ok 1 suite, 178 checks, 0 failures (0.29s) |
| grow-d-t | `node work/oblique/samples/test/grow-d-t.test.mjs` | ok 1 suite, 233 checks, 0 failures (0.27s) |
| grow-d-u | `node work/oblique/samples/test/grow-d-u.test.mjs` | ok 1 suite, 276 checks, 0 failures (0.86s) |
| grow-d-v | `node work/oblique/samples/test/grow-d-v.test.mjs` | ok 1 suite, 238 checks, 0 failures (0.71s) |
| grow-d-w | `node work/oblique/samples/test/grow-d-w.test.mjs` | ok 1 suite (grow-d-w: exclamation + crit-number + level-up + coin-drop), 216 checks, 0 failures (0.26s) |
| grow-d-x | `node work/oblique/samples/test/grow-d-x.test.mjs` | ok 1 suite, 189 checks, 0 failures (6.83s) |

## 5. 共享能力使用情况（无新增能力需求时写「无」）

- C4 actor-relative：`relativeOrder -1/+1` 贴身层（全部状态光环、冰壳前后层）；
- C6 角色像素：`ctx.characterPixels` + `replaceActor`（换皮/闪白/石化/碎裂/传送/魂体/复活/中毒等）；
- C10 screen 层：`pixelText` 正立像素字 + HUD 原生尺寸屏幕锚点（crit-number / level-up / exclamation）；
- C2/C3：世界 z 弧线、落地弹跳、地面焦痕/霜壳等世界层内容；
- 宿主既有能力已覆盖本线 33 条；未发现需要新增共享能力的项（如有变化以分组报告为准）。

## 6. 未决 / 集成注意

- 本线未改任何共享文件（index.mjs / gallery / lib / scene / vendor 之外），需集成会话用 §3 片段注册并重建画廊；
- vendor 原版源码：本线 33 条已补齐 `work/oblique/samples/vendor/pixelfx/src/fx/**`（上游 SHA 一致），集成时随样板一起提交；
- 浏览器证据（预览页/card/detail）由集成会话统一构建，本线证据为 Node 真实场景宿主 + 原版播放器 smoke；
- 每条的专项断言与实测值见各分组测试文件中的 h.check 名称，可逐条复跑。
- **共享能力缺口（仅 1 项，非阻塞）**：`lib/pixel.mjs` 的 `pixelText` 只有数字与 `+ - x % ! . 空格`，没有 A–Z；`crit-number` 的 CRIT 标签与 `level-up` 的 LEVEL UP! 因此在各自样板内用同样的整数 scale/轴对齐 3×5 大写表绘制（逐格整数 fillRect，测试已验证 8 方向正立签名一致与 HUD 原生尺寸）。若希望统一字库，建议由集成会话在 `lib/pixel.mjs` 补 A–Z；本线按规则未改 lib。

## 7. 附：逐条专项断言名（从分组测试的 h.check 标签机读，括号内为实现/验收提示）

### `freeze`（57 条）

- name 非空（冰封）
- referenceEffectId pixelfx:ice/freeze
- duration 4s
- is a one-shot (loop === false)
- frameAt/createReferencePlayer
- defaultSeed
- 4-7 keyframes (7)
- keyframes ascending inside [0, duration]
- debug telemetry
- same (t, seed, facing) renders the same effect trace
- reverse jump-to-time == forward play (no cross-frame state)
- seed changes seeded detail
- renders non-empty at all 8 facings
- 8-facing frames differ (8/8 hashes) — actor body is included
- every fillRect is on integer design pixels (0 bad)
- last frame before duration still has effect items
- frameAt(duration) returns []
- frameAt(duration + 1.5) returns [] (cleanup)
- single frame 2.39ms < 40ms
- host injected the characterPixels capability
- committed body frame comes from ctx.characterPixels (not the fallback)
- snapshot bounds == the host's own characterPixels bounds
- snapshot pixel count == host (200)
- exactly one replaceActor("target") item (1)
- the scene host marks the target actor entry replaced
- 15/16 reached foot pixels are painted with the takeover colour (host frame == body model)
- 82 upper-body pixels are still the pristine sprite at 0.2s (the frost front has not reached them yet)
- block back/front items and the target slot all exist at 1.5s
- block sandwiches the target depth slot (back 0 < actor 1 < front 2)
- back panes use relativeOrder -1, front panes +1
- 147 frozen body pixels remain the top paint through the translucent block
- mean frost reach time is non-decreasing from feet to crown within the ragged noise (27 rows, 0 violations)
- feet freeze far earlier than the crown (bottom third 0.229s vs top third 0.557s)
- floor frost is a ground-layer item
- floor rust is anchored on the target's feet ground point
- rime crystals are anchored on the same foot point (real height above it)
- no cracks before 2.2s
- cracks walk out during the 2.2s crack beat
- the second crack pass adds more segments (2.34s)
- the 2.46s white frame paints the body white
- the burst emits 20 world shards
- burst shards fly with real z height
- every shard is a world item with its own ground point (real depth sort)
- shards fall back onto the floor before the one-shot end
- residual frost still draws at duration-5ms
- the ice melts off top-down (200 -> 175 -> 0)
- the top edge of the frozen body moves down while thawing
- the light core sits at the target chest height above the feet
- legacy host: no actor takeover without characterPixels
- legacy host: snapshot reports fallback
- legacy host: particle fallback still draws
- createReferencePlayer creates the runtime player
- original length == sample duration (4s)
- original composites a full-size frame
- original frame has visible effect pixels (6943 px differ from the modal backdrop colour)
- original seek is deterministic
- original dispose releases the player

### `dissolve-burn`（47 条）

- name 非空（焚烧消散）
- referenceEffectId pixelfx:spawn/dissolve-burn
- duration 3.6s
- is a one-shot (loop === false)
- frameAt/createReferencePlayer
- defaultSeed
- 4-7 keyframes (7)
- keyframes ascending inside [0, duration]
- debug telemetry
- same (t, seed, facing) renders the same effect trace
- reverse jump-to-time == forward play (no cross-frame state)
- seed changes seeded detail
- renders non-empty at all 8 facings
- 8-facing frames differ (8/8 hashes) — actor body is included
- every fillRect is on integer design pixels (0 bad)
- last frame before duration still has effect items
- frameAt(duration) returns []
- frameAt(duration + 1.5) returns [] (cleanup)
- single frame 0.70ms < 40ms
- body model built from the host capability (199 px)
- exactly one replaceActor("target") item (upstream hides the pawn: actorAlpha = 0)
- the scene host marks the target entry replaced
- 100/199 removed pixels become a mote (upstream 50% particle chance)
- no mote ignites before 0.15s
- every mote starts at its own removed character pixel (<=0.5px)
- spawn time is the analytic inverse of the burn front (jump-safe)
- surviving body shrinks monotonically (199 > 183 > 124 > 0 >= 0)
- the body is fully consumed by 2.0s (ignite + burn)
- the surviving bottom edge climbs (95 -> 92 -> 85)
- seam front is monotonic in time
- the band just above the seam is charred (21/22 dark, luma < 0.2)
- cloth far above the seam keeps the original snapshot colour (49/49)
- ash motes only fall (design y grows)
- ember/flame motes only rise (design y shrinks)
- ember column is a world item anchored at the target feet (z rises)
- ember column pixels climb in z (top 46 -> 28)
- floor scorch stays on the ground at the target feet after the body is gone
- floor scorch still paints on the last frame (249 fills)
- scorch pixels stay inside the foot-print ellipse
- legacy host: no actor takeover without characterPixels
- legacy host: fire column/particles still draw
- createReferencePlayer creates the runtime player
- original length == sample duration (3.6s)
- original composites a full-size frame
- original frame has visible effect pixels (7572 px differ from the modal backdrop colour)
- original seek is deterministic
- original dispose releases the player

### `frozen`（35 条）

- id (frozen)
- name 非空（冰冻）
- referenceEffectId == upstream pixelfx:status/frozen
- duration == upstream 2s (2)
- loop == upstream true
- frameAt/createReferencePlayer
- defaultSeed (4)
- 4-7 keyframes (6)
- keyframes ascending inside [0, duration]
- debug telemetry
- description
- same (t, seed, facing) renders the same effect trace
- reverse jump-to-time == forward play (no cross-frame state)
- different seed changes randomised detail
- renders non-empty at all 8 facings
- 8-facing host frames differ (8/8) — actor body is included
- every fillRect is on integer design pixels (0 bad)
- loop seam: effect trace identical at t, t+duration, t+2*duration
- loop returns content at duration (2 items)
- no empty effect frame over one period (0 empty)
- scene-host plan is valid (0 issues)
- scene host orders the frame
- single frame 1.02ms < 40ms
- exactly one replaceActor("target") item owns the sprite slot and the scene host marks it replaced (loop hides the pawn)
- body takeover == host characterPixels at loop-local SNAPSHOT_T=0s (199 px) and mirrors exactly with spriteFacing: west == pixel mirror of east, 2 distinct body sets over the 8 directions
- back aura (-1) + front ice rim (+1) sandwich the target depth slot at 0.3/1.1/1.9 s
- loop seam exact across 3 periods at 4 phases and the committed statue pose does not breathe (body pixels at t == t+2, SNAPSHOT_T=0)
- frost ferns creep in from the outline: 44 fern px, reached 25 -> 44, rim frost 16% -> 23%, deepest band 3 -> 4
- 6 icicles hang under body bottom edges; a droplet falls (y 88.4 -> 90.2); floor frost anchored at target feet (82,-30)
- createReferencePlayer creates the runtime player
- original length == sample duration (2s)
- original composites a full-size frame
- original frame has visible effect pixels (2835 px differ from the modal backdrop colour)
- original seek is deterministic
- original dispose releases the player

### `petrified`（35 条）

- id (petrified)
- name 非空（石化）
- referenceEffectId == upstream pixelfx:status/petrified
- duration == upstream 3.8s (3.8)
- loop == upstream false
- frameAt/createReferencePlayer
- defaultSeed (3)
- 4-7 keyframes (7)
- keyframes ascending inside [0, duration]
- debug telemetry
- description
- same (t, seed, facing) renders the same effect trace
- reverse jump-to-time == forward play (no cross-frame state)
- different seed changes randomised detail
- renders non-empty at all 8 facings
- 8-facing host frames differ (8/8) — actor body is included
- every fillRect is on integer design pixels (0 bad)
- last frame before duration still has effect content (109 fills)
- frameAt(duration) returns []
- frameAt(duration + 1.5) returns [] (cleanup)
- scene-host plan is valid (0 issues)
- scene host orders the frame
- single frame 0.53ms < 40ms
- takeover flips at CREEP: no replaceActor at 0.94s, exactly one at 0.96s; host frame shows 177/200 original sprite pixels at 0.2s but 0/193 original colours at 1.2s (stone covered the body)
- stone front climbs the live sprite before CREEP: counts 18 -> 49 -> 126 -> 195 px, top edge 91 -> 87 -> 79 -> 71
- stone colours are the grey ramp: statue 193/193 px with channel spread <= 30, creep overlay 195/195 grey
- cracks gated by CRACK: 0 -> 6 -> 21 crack points (1.7/1.85/2.1s); white pre-shatter frame at 2.19s (shake 1)
- shatter is world geometry: 18 chunk world items with own ground points, peak z 30.6; 18 chunks rest on the floor by 3.3s (z<=0.6); grit+dust items 2/2
- one-shot cleanup: replaceActor still hides the actor at 2.5/3.2/3.79s, 372 tail fills at 3.799s, [] at 3.8/5.3s; legacy host (no characterPixels) has no takeover and still draws (100 fills)
- createReferencePlayer creates the runtime player
- original length == sample duration (3.8s)
- original composites a full-size frame
- original frame has visible effect pixels (1699 px differ from the modal backdrop colour)
- original seek is deterministic
- original dispose releases the player

### `hit-flash`（35 条）

- id (hit-flash)
- name 非空（受击闪白）
- referenceEffectId == upstream pixelfx:impacts/hit-flash
- duration == upstream 0.5s (0.5)
- loop == upstream false
- frameAt/createReferencePlayer
- defaultSeed (17)
- 4-7 keyframes (6)
- keyframes ascending inside [0, duration]
- debug telemetry
- description
- same (t, seed, facing) renders the same effect trace
- reverse jump-to-time == forward play (no cross-frame state)
- different seed changes randomised detail
- renders non-empty at all 8 facings
- 8-facing host frames differ (8/8) — actor body is included
- every fillRect is on integer design pixels (0 bad)
- last frame before duration still has effect content (4 fills)
- frameAt(duration) returns []
- frameAt(duration + 1.5) returns [] (cleanup)
- scene-host plan is valid (0 issues)
- scene host orders the frame
- single frame 1.12ms < 40ms
- replaceActor exists only on the flash frames (0.01/0.09/0.2s) and the host draws the original sprite again at 0.37/0.42/0.49s
- white beat paints every body pixel near-white (199/199 px luma >= 0.9 at t=0.01s)
- red beat flushes the body to the red ramp (199/199 red-dominant, 5 distinct colours) with the #ff5a50 outline (90 outline px)
- cooling mixed colours move back toward the sprite colours: mean channel distance 106.3 (0.16s) > 85.0 (0.2s) > 32.0 (0.3s) > 5.3 (0.35s)
- host frame at 0.42s is the untouched original sprite (196/200 live sprite pixels keep their own colour)
- blow point == chest + side*12,-5 (side -1, caster x -70 < target x 82); 7 comic lines, inner radius 11.7..16.2 px, angular span 5.79 rad
- createReferencePlayer creates the runtime player
- original length == sample duration (0.5s)
- original composites a full-size frame
- original frame has visible effect pixels (1523 px differ from the modal backdrop colour)
- original seek is deterministic
- original dispose releases the player

### `glitch`（35 条）

- id (glitch)
- name 非空（故障撕裂）
- referenceEffectId == upstream pixelfx:scifi/glitch
- duration == upstream 2.4s (2.4)
- loop == upstream true
- frameAt/createReferencePlayer
- defaultSeed (7)
- 4-7 keyframes (6)
- keyframes ascending inside [0, duration]
- debug telemetry
- description
- same (t, seed, facing) renders the same effect trace
- reverse jump-to-time == forward play (no cross-frame state)
- different seed changes randomised detail
- renders non-empty at all 8 facings
- 8-facing host frames differ (8/8) — actor body is included
- every fillRect is on integer design pixels (0 bad)
- loop seam: effect trace identical at t, t+duration, t+2*duration
- loop returns content at duration (1 items)
- no empty effect frame over one period (0 empty)
- scene-host plan is valid (0 issues)
- scene host orders the frame
- single frame 0.59ms < 40ms
- exactly one replaceActor("target") item in every frame (upstream actorAlpha = 0)
- burst at 0.300s slices 3 rows (max |dx| 6) and the tear table changes with the seed (83:4:-4|86:3:3|79:5:6 vs 71:3:-2|79:5:0|84:1:-4)
- painted body == sliced body: every torn pixel drawn at snapshot x+dx (105 px), untorn rows unmoved; interlace frame at 0.430s drops 102 rows
- RGB split ghosts at the burst (split -2: 63 red / 51 cyan body columns) and none in the calm frame (split 0, 0 stray red px)
- loop seam exact at t, t+2.4, t+4.8 for 4 phases; 120/120 driven frames non-empty; content at duration
- corruption repertoire over one loop: split 25, interlace 11, roll 3, poster 2, torn 21, burst 25, calm 47; scan bar sweeps twice (resets at 1.2s and the seam)
- createReferencePlayer creates the runtime player
- original length == sample duration (2.4s)
- original composites a full-size frame
- original frame has visible effect pixels (2105 px differ from the modal backdrop colour)
- original seek is deterministic
- original dispose releases the player

### `shatter-death`（46 条）

- name 非空（碎冰之死）
- referenceEffectId pixelfx:spawn/shatter-death
- duration 3.3s
- is a one-shot (loop === false)
- frameAt/createReferencePlayer
- defaultSeed (14)
- description
- 4-7 keyframes (7)
- keyframes ascending inside [0, duration]
- debug telemetry
- same (t, seed, facing) renders the same effect trace
- reverse jump-to-time == forward play (no cross-frame state)
- seed changes seeded detail
- renders non-empty at all 8 facings
- 8-facing frames comparable (8 distinct full-scene hashes)
- every fillRect is on integer design pixels (0 bad)
- last frame before duration still paints (355 fills)
- frameAt(duration) returns []
- frameAt(duration + 1.5) returns [] (cleanup)
- single frame 1.73ms < 40ms
- host injected the characterPixels capability
- committed body comes from ctx.characterPixels
- snapshot bounds == host characterPixels bounds (24x27)
- snapshot pixel count == host (200)
- no replaceActor before BURST (upstream actorAlpha stays 1)
- the scene host still draws the target before BURST
- exactly one replaceActor("target") item after BURST (1)
- the scene host marks the target slot replaced after BURST
- every one of the 15 shards is its own world item (15)
- every shard is a world item with its own ground point (real depth sort)
- every committed body pixel is a shard spawn pixel at BURST (200/200)
- every shard pixel belongs to the committed ice shell (no second sprite invented)
- shards start at body height (max spawn z 29.3, mean 12.9)
- shards are airborne with real z after BURST (max z 38.2)
- every live shard is back on the floor by 2.6s (z == 0, 15 shards)
- the frost line climbs toward the crown (row 82 -> 69)
- at the sealed beat the ice front-covers every body pixel (200/200)
- no cracks before the 1.05s crack beat
- cracks keep spreading after they start (17 -> 36 segments)
- the takeover item paints the target shadow at the feet (14 fills)
- createReferencePlayer creates the runtime player
- original length == sample duration (3.3s)
- original composites a full-size frame
- original frame has visible effect pixels (7347 px differ from the modal backdrop colour)
- original seek is deterministic
- original dispose releases the player

### `poof`（39 条）

- name 非空（卡通烟团消散）
- referenceEffectId pixelfx:spawn/poof
- duration 1.6s
- is a one-shot (loop === false)
- frameAt/createReferencePlayer
- defaultSeed (21)
- description
- 4-7 keyframes (6)
- keyframes ascending inside [0, duration]
- debug telemetry
- same (t, seed, facing) renders the same effect trace
- reverse jump-to-time == forward play (no cross-frame state)
- seed changes seeded detail
- renders non-empty at all 8 facings
- 8-facing frames comparable (8 distinct full-scene hashes)
- every fillRect is on integer design pixels (0 bad)
- last frame before duration still paints (318 fills)
- frameAt(duration) returns []
- frameAt(duration + 1.5) returns [] (cleanup)
- single frame 0.55ms < 40ms
- no body takeover at 0.20s (upstream has no onBody/actorAlpha)
- no body takeover at 0.35s (upstream has no onBody/actorAlpha)
- no body takeover at 0.60s (upstream has no onBody/actorAlpha)
- no body takeover at 1.00s (upstream has no onBody/actorAlpha)
- the cloud is an actor-relative +1 layer (it paints after/over the target sprite)
- the smoke covers the target body at 0.35s (200/200 body pixels repainted)
- the cloud still covers the body at 0.5s (200/200)
- the cloud expands (30.3 -> 55.2 px wide)
- the cloud lifts (mean local y -5.2 -> -5.9)
- the pop ring expands (14.9 -> 23.0 px)
- the pop ring has gone by 0.26s
- the cloud has popped out completely before the tail
- the final wisps still paint at duration-1ms (318 fills)
- createReferencePlayer creates the runtime player
- original length == sample duration (1.6s)
- original composites a full-size frame
- original frame has visible effect pixels (2677 px differ from the modal backdrop colour)
- original seek is deterministic
- original dispose releases the player

### `soul-rise`（42 条）

- name 非空（灵魂升天）
- referenceEffectId pixelfx:spawn/soul-rise
- duration 3.2s
- is a one-shot (loop === false)
- frameAt/createReferencePlayer
- defaultSeed (27)
- description
- 4-7 keyframes (7)
- keyframes ascending inside [0, duration]
- debug telemetry
- same (t, seed, facing) renders the same effect trace
- reverse jump-to-time == forward play (no cross-frame state)
- seed changes seeded detail
- renders non-empty at all 8 facings
- 8-facing frames comparable (8 distinct full-scene hashes)
- every fillRect is on integer design pixels (0 bad)
- last frame before duration still paints (328 fills)
- frameAt(duration) returns []
- frameAt(duration + 1.5) returns [] (cleanup)
- single frame 0.57ms < 40ms
- soul model built from the host capability (200 body pixels)
- the measured body rim exists (88 rim pixels)
- never replaces the pawn at 0.60s (upstream actorAlpha == 1)
- never replaces the pawn at 1.40s (upstream actorAlpha == 1)
- never replaces the pawn at 2.10s (upstream actorAlpha == 1)
- never replaces the pawn at 3.00s (upstream actorAlpha == 1)
- the soul's world z rises monotonically (1.0 -> 20.4 -> 45.0 -> 50.0)
- the soul reaches the upstream height 50 world units (50)
- the soul has not lifted before LEAVE
- the soul paints the body copy (200 / 231 pixels)
- the painted soul climbs with z (top row 64 -> 29)
- every soul pixel uses the pale spirit ramp (3 colours)
- the soul sheds motes (12 in flight at 1.5s)
- every shed mote is born on the measured soul silhouette (<= 1.5px)
- the soul thins away from the bottom up (199 -> 7 -> 0)
- the host-drawn body is still the original sprite at 2.0s (193/193 pristine pixels)
- createReferencePlayer creates the runtime player
- original length == sample duration (3.2s)
- original composites a full-size frame
- original frame has visible effect pixels (4561 px differ from the modal backdrop colour)
- original seek is deterministic
- original dispose releases the player

### `resurrection`（47 条）

- name 非空（圣光复活）
- referenceEffectId pixelfx:holy/resurrection
- duration 4.8s
- is a one-shot (loop === false)
- frameAt/createReferencePlayer
- defaultSeed (5)
- description
- 4-7 keyframes (7)
- keyframes ascending inside [0, duration]
- debug telemetry
- same (t, seed, facing) renders the same effect trace
- reverse jump-to-time == forward play (no cross-frame state)
- seed changes seeded detail
- renders non-empty at all 8 facings
- 8-facing frames comparable (8 distinct full-scene hashes)
- every fillRect is on integer design pixels (0 bad)
- last frame before duration still paints (409 fills)
- frameAt(duration) returns []
- frameAt(duration + 1.5) returns [] (cleanup)
- single frame 1.90ms < 40ms
- the fallen body comes from the host capability (200 px)
- the rebuild owns the target slot at 0.9s (one replaceActor)
- the scene host marks the target slot replaced during the rebuild
- the original sprite is restored (no replaceActor) at 2.6s
- the original sprite is restored (no replaceActor) at 4.7s
- the fallen body is still ash at 0.2s (0/200 rebuilt)
- life has climbed at 0.9s (183/200 pixels rebuilt)
- the whole body is rebuilt by the flash (200/200)
- the life seam climbs toward the crown (row 95 -> 71)
- the light column is a world item anchored on the target feet (drawn behind the body)
- the column is vertical: every shaft glyph keeps the feet's projected x (880 fills, max offset 18px)
- the column spans from above the body down to the floor (y 3..97, feet 96)
- the column pours in and is gone by 3.75s
- both wings paint at 2.0s (1309 / 1309 fills)
- the wings are mirror-symmetric about the body spine (left reach 47.0 vs right 48.0)
- the wings unfold over time (span 85 -> 95 px)
- the halo forms between 1.24s and 1.5s (form 0.00 -> 1.0)
- the halo is painted above the crown (centre y 64.5 == feet 95.5 - 33)
- the halo is a visible ring (21x25 design px)
- the restored pawn is the original sprite colours at 4.7s (191/191)
- residual glory still paints at duration-1ms (409 fills)
- createReferencePlayer creates the runtime player
- original length == sample duration (4.8s)
- original composites a full-size frame
- original frame has visible effect pixels (15499 px differ from the modal backdrop colour)
- original seek is deterministic
- original dispose releases the player

### `warp-in`（53 条）

- name 非空（跃迁抵达）
- referenceEffectId pixelfx:scifi/warp-in
- duration 3s
- is a one-shot (loop === false)
- frameAt/createReferencePlayer
- defaultSeed 7
- description 非空
- 4-7 keyframes (7)
- keyframes ascending inside [0, duration]
- debug telemetry
- same (t, seed, facing) renders the same effect trace
- reverse jump-to-time == forward play (no cross-frame state)
- a different seed changes randomised detail
- renders non-empty at all 8 facings (8/8 distinct hashes)
- every fillRect is on integer design pixels (0 bad)
- last frame before duration still has effect items
- frameAt(duration) returns []
- frameAt(duration + 1.5) returns [] (cleanup)
- t < 0 clamps to the first frame
- legacy host: no replaceActor without characterPixels
- legacy host: item ids are unique in the fallback frame
- legacy host: fallback still draws a frame
- scene host builds a valid plan across the whole lifecycle
- single frame 2.11ms < 40ms
- host injected the characterPixels capability
- committed body frame comes from ctx.characterPixels (not the fallback)
- snapshot == the host's own characterPixels (191 px, bounds 22x26)
- exactly one replaceActor("target") item before DONE (1)
- the scene host marks the target entry replaced before DONE
- no takeover after DONE (0 replaceActor items) — the host draws the pawn again
- the target entry is no longer replaced after DONE
- body pose is committed at DONE (no jitter at the hand-off)
- the takeover paints the committed body (172/191 pixels at their expected colour, no second sprite)
- row write time is non-decreasing crown -> toe (26 rows, 0 violations)
- the toe is written far later than the crown (+0.434s)
- the scan bar only moves down while writing
- the first scan frames have only the crown written (2 px)
- the whole body is written by DONE (191/191)
- column is screen-vertical: 97 rows, worst row-centre drift 1.00px, projected x spread over z 0px
- the column is anchored on the target's feet anchor
- the floor light / rings are ground items on the same feet anchor
- no column before the slam
- after the slam the column stands on the floor to full height
- the column snaps shut upward (bottomZ 108.5 -> 111.5)
- the column is gone after the snap window
- legacy host: no body takeover without characterPixels
- legacy host: the column still draws
- createReferencePlayer creates the runtime player
- original length == sample duration (3s)
- original composites a full-size frame
- original frame has visible effect pixels (17700 px differ from the modal backdrop colour)
- original seek is deterministic
- original dispose releases the player

### `warp-out`（49 条）

- name 非空（跃迁离开）
- referenceEffectId pixelfx:scifi/warp-out
- duration 2.6s
- is a one-shot (loop === false)
- frameAt/createReferencePlayer
- defaultSeed 4
- description 非空
- 4-7 keyframes (7)
- keyframes ascending inside [0, duration]
- debug telemetry
- same (t, seed, facing) renders the same effect trace
- reverse jump-to-time == forward play (no cross-frame state)
- a different seed changes randomised detail
- renders non-empty at all 8 facings (8/8 distinct hashes)
- every fillRect is on integer design pixels (0 bad)
- last frame before duration still has effect items
- frameAt(duration) returns []
- frameAt(duration + 1.5) returns [] (cleanup)
- t < 0 clamps to the first frame
- legacy host: no replaceActor without characterPixels
- legacy host: item ids are unique in the fallback frame
- legacy host: fallback still draws a frame
- scene host builds a valid plan across the whole lifecycle
- single frame 1.07ms < 40ms
- committed body frame from ctx.characterPixels (200 px)
- no takeover before FLASH (0)
- the host draws the pawn before FLASH
- exactly one replaceActor("target") from FLASH (1)
- the target entry is replaced from FLASH
- per-row break time rises crown -> toe (+0.474s, 27 rows)
- held body only shrinks and is fully released by 1.2s (200 -> 51 -> 0)
- after the head breaks the surviving body's bottom edge is far below the crown
- every airborne spark rises between 0.8s and 1.0s (93/93)
- sparks have already climbed above their own body pixel
- no column before the breakup opens
- the column stands on the floor while the body streams up
- the column's foot lifts off after LIFT (bottomZ 0.4 -> 52.9)
- the column has left the frame at GONE
- column is screen-vertical: 97 rows, worst row-centre drift 1.00px, projected x spread over z 0px
- the floor ring is anchored on the target's feet anchor
- the column is anchored on the same feet anchor
- the flash frame paints the body white (223 white pixels)
- legacy host: no takeover without characterPixels
- createReferencePlayer creates the runtime player
- original length == sample duration (2.6s)
- original composites a full-size frame
- original frame has visible effect pixels (11167 px differ from the modal backdrop colour)
- original seek is deterministic
- original dispose releases the player

### `respawn-beam`（43 条）

- name 非空（重生光柱）
- referenceEffectId pixelfx:spawn/respawn-beam
- duration 2.5s
- is a one-shot (loop === false)
- frameAt/createReferencePlayer
- defaultSeed 12
- description 非空
- 4-7 keyframes (7)
- keyframes ascending inside [0, duration]
- debug telemetry
- same (t, seed, facing) renders the same effect trace
- reverse jump-to-time == forward play (no cross-frame state)
- a different seed changes randomised detail
- renders non-empty at all 8 facings (8/8 distinct hashes)
- every fillRect is on integer design pixels (0 bad)
- last frame before duration still has effect items
- frameAt(duration) returns []
- frameAt(duration + 1.5) returns [] (cleanup)
- t < 0 clamps to the first frame
- legacy host: no replaceActor without characterPixels
- legacy host: item ids are unique in the fallback frame
- legacy host: fallback still draws a frame
- scene host builds a valid plan across the whole lifecycle
- single frame 0.95ms < 40ms
- committed body frame from ctx.characterPixels (190 px)
- takeover owns the slot until DONE+0.04 (1 item)
- no takeover from DONE+0.04 (0) — the host draws the pawn again
- scan bar only moves down (69 -> 84 -> 96)
- per-row write time rises crown -> toe (+0.950s, 25 rows)
- early write only covers the crown rows (2/190 px)
- the whole body is written by DONE (190/190)
- column is screen-vertical: 97 rows, worst row-centre drift 0.50px, projected x spread over z 0px
- the column is anchored on the target's feet anchor
- the floor hotspot / shock rings are anchored on the same feet point
- the column still stands on the floor at LIFT
- the column retracts bottom-first (bottomZ 0.5 -> 7.9)
- the column is gone at the end of the retraction
- createReferencePlayer creates the runtime player
- original length == sample duration (2.5s)
- original composites a full-size frame
- original frame has visible effect pixels (7088 px differ from the modal backdrop colour)
- original seek is deterministic
- original dispose releases the player

### `blink-in`（40 条）

- name 非空（闪现入场）
- referenceEffectId pixelfx:arcane/blink-in
- duration 1.4s
- is a one-shot (loop === false)
- frameAt/createReferencePlayer
- defaultSeed 12
- description 非空
- 4-7 keyframes (7)
- keyframes ascending inside [0, duration]
- debug telemetry
- same (t, seed, facing) renders the same effect trace
- reverse jump-to-time == forward play (no cross-frame state)
- a different seed changes randomised detail
- renders non-empty at all 8 facings (8/8 distinct hashes)
- every fillRect is on integer design pixels (0 bad)
- last frame before duration still has effect items
- frameAt(duration) returns []
- frameAt(duration + 1.5) returns [] (cleanup)
- t < 0 clamps to the first frame
- legacy host: no replaceActor without characterPixels
- legacy host: item ids are unique in the fallback frame
- legacy host: fallback still draws a frame
- scene host builds a valid plan across the whole lifecycle
- single frame 0.53ms < 40ms
- committed body frame from ctx.characterPixels (200 px)
- takeover owns the slot until ARRIVE (1 item)
- no takeover from ARRIVE (0) — the host draws the pawn again
- the takeover window matches the upstream actorAlpha switch exactly
- the bits spiral inward (mean distance 10.2px -> 0.4px)
- the line of light grows during the GROW beat
- the silhouette opens sideways monotonically (13.9 -> 21.0 -> 23.6 -> 24.0 of 24px)
- the silhouette is white when it opens (178/200)
- the arrival ring is anchored on the target's feet anchor
- legacy host: no takeover without characterPixels
- createReferencePlayer creates the runtime player
- original length == sample duration (1.4s)
- original composites a full-size frame
- original frame has visible effect pixels (5262 px differ from the modal backdrop colour)
- original seek is deterministic
- original dispose releases the player

### `blink-out`（43 条）

- name 非空（闪现离场）
- referenceEffectId pixelfx:arcane/blink-out
- duration 1.6s
- is a one-shot (loop === false)
- frameAt/createReferencePlayer
- defaultSeed 11
- description 非空
- 4-7 keyframes (7)
- keyframes ascending inside [0, duration]
- debug telemetry
- same (t, seed, facing) renders the same effect trace
- reverse jump-to-time == forward play (no cross-frame state)
- a different seed changes randomised detail
- renders non-empty at all 8 facings (8/8 distinct hashes)
- every fillRect is on integer design pixels (0 bad)
- last frame before duration still has effect items
- frameAt(duration) returns []
- frameAt(duration + 1.5) returns [] (cleanup)
- t < 0 clamps to the first frame
- legacy host: no replaceActor without characterPixels
- legacy host: item ids are unique in the fallback frame
- legacy host: fallback still draws a frame
- scene host builds a valid plan across the whole lifecycle
- single frame 0.48ms < 40ms
- committed body frame from ctx.characterPixels (200 px)
- no takeover before OUT (0) — the host draws the pawn
- exactly one replaceActor("target") from OUT (1)
- the takeover window matches the upstream actorAlpha switch exactly
- the full silhouette is painted right after the flash
- the silhouette squeezes monotonically (23.9 -> 19.5 -> 4.8 of 24px)
- the line collapses toward the pop (14.5px -> 0.4px half-height)
- the phase machine matches the upstream beats
- the after-image only fades (alpha 0.458 -> 0.250 -> 0)
- no body pixels remain in the tail (no after-image residue)
- the last frame is the afterglow tail, not the body
- the pop ring is anchored on the target's feet anchor
- legacy host: no takeover without characterPixels
- createReferencePlayer creates the runtime player
- original length == sample duration (1.6s)
- original composites a full-size frame
- original frame has visible effect pixels (4749 px differ from the modal backdrop colour)
- original seek is deterministic
- original dispose releases the player

### `bleeding`（45 条）

- name 非空（流血）
- referenceEffectId pixelfx:status/bleeding（上游 UID）
- duration == 上游 meta（2.4s）
- 循环样板 loop === true
- defaultSeed
- frameAt/createReferencePlayer
- 4-7 keyframes（5）
- keyframes 递增且在 [0, duration] 内
- debug 遥测钩子
- 同 (t, seed, facing) 两次渲染一致
- 倒序跳帧 == 正序播放（无跨帧状态）
- 换 seed 改变随机细节
- 负时间按循环回绕（-t == duration-t）
- 8 方向（e/se/s/sw/w/nw/n/ne）都渲染非空
- 8 方向帧哈希可比较（1 种）
- 全部 fillRect 落在整数设计像素（0 个小数填充）
- 循环跨两次周期边界同相位效果哈希一致
- 循环周期边界帧仍有内容（170 fills）
- frameAt(duration)（循环边界）仍返回绘制项
- 旧宿主（无 characterPixels）不接管角色精灵
- 旧宿主降级路径仍能画出内容
- 单帧（frameAt + 宿主渲染）0.57ms < 40ms
- 连续驱动 146 帧（dt≈1/30s，跨 2 个完整周期）每帧都渲染出内容（空帧 0）
- 跨周期同相位效果轨迹哈希严格相等（73 个相位 × t/t+duration；不匹配 0）
- 两个周期边界两侧的相邻帧仍在运动（冻结 0/2）
- 周期边界相邻帧与普通相邻帧外观差异相当（边界 75.4%/75.4% vs 中位 30.7%，上限 76.8%）
- 每一帧都有 ±1 贴身层且真实夹住角色深度槽（146 帧，缺失 0）
- 宿主注入 characterPixels 能力
- 伤口来自 ctx.characterPixels（不是回退布局）
- 三道伤口（3）
- 每道伤口都落在角色可见像素上（235,81 239,87 247,86）
- 伤口分布在身体两侧（左右各至少一道）
- 循环中存在下落中的血滴（可量化断言用）
- 血滴垂直下落且加速：x 不变 239，y 92.58->92.88，v 32.4->39.9
- 血滴只在地面平面以上（穿过地面 0，涌出位置越界 0）
- 溅开的血点落在脚点行（splat y=94.5，feet y=95.5）
- 心跳在 0s / 1.2s 各泛红一次（hurt 0.02=0.86, 0.7=0）
- 血泊是锚在 target 脚点的 ground 项
- 血泊/涟漪真实绘制
- createReferencePlayer 创建 runtime 播放器
- 原版时长 == 样板 duration（2.4s）
- 原版合成整帧 60x56
- 原版帧有可见特效像素（1067 px 非主色）
- 原版 seek 可复现
- 原版 dispose 释放播放器

### `burning`（48 条）

- name 非空（燃烧）
- referenceEffectId pixelfx:status/burning（上游 UID）
- duration == 上游 meta（1.2s）
- 循环样板 loop === true
- defaultSeed
- frameAt/createReferencePlayer
- 4-7 keyframes（5）
- keyframes 递增且在 [0, duration] 内
- debug 遥测钩子
- 同 (t, seed, facing) 两次渲染一致
- 倒序跳帧 == 正序播放（无跨帧状态）
- 换 seed 改变随机细节
- 负时间按循环回绕（-t == duration-t）
- 8 方向（e/se/s/sw/w/nw/n/ne）都渲染非空
- 8 方向帧哈希可比较（1 种）
- 全部 fillRect 落在整数设计像素（0 个小数填充）
- 循环跨两次周期边界同相位效果哈希一致
- 循环周期边界帧仍有内容（220 fills）
- frameAt(duration)（循环边界）仍返回绘制项
- 旧宿主（无 characterPixels）不接管角色精灵
- 旧宿主降级路径仍能画出内容
- 单帧（frameAt + 宿主渲染）0.62ms < 40ms
- 连续驱动 74 帧（dt≈1/30s，跨 2 个完整周期）每帧都渲染出内容（空帧 0）
- 跨周期同相位效果轨迹哈希严格相等（37 个相位 × t/t+duration；不匹配 0）
- 两个周期边界两侧的相邻帧仍在运动（冻结 0/2）
- 周期边界相邻帧与普通相邻帧外观差异相当（边界 93.6%/93.6% vs 中位 46.1%，上限 99.0%）
- 每一帧都有 ±1 贴身层且真实夹住角色深度槽（74 帧，缺失 0）
- 白闪窗口 = 每 tick 前 5 个 120Hz 帧（10 帧：0,1,2,3,4,72,73,74,75,76）
- 闪帧恰好一个 replaceActor("target") world 项（1）
- 闪帧时场景宿主标记 target 已被接管
- 非闪帧没有任何 replaceActor 项（角色照常由宿主绘制）
- 非闪帧 target 未被标记接管
- 闪帧离火源较远的 52 个身体像素全部为白色（或被前层火星覆盖）（52/52）
- 闪帧整体身体白色占比 78.9% > 60%
- 非闪帧身体不再是白色（1/200）
- 火舌从轮廓向上冒过身体顶部（火舌最高 y=58 < 头顶 70）
- 爆燃帧头顶上方的火焰像素显著多于平静帧（55 vs 9）
- flare 包络（tick 起点 1 → 平静 <0.01）
- 薄烟随寿命上升（14 团）
- 薄烟在角色后层（-1）
- 旧宿主无 characterPixels 时不接管角色（白闪降级为光晕）
- 旧宿主白闪降级项存在
- createReferencePlayer 创建 runtime 播放器
- 原版时长 == 样板 duration（1.2s）
- 原版合成整帧 72x80
- 原版帧有可见特效像素（2297 px 非主色）
- 原版 seek 可复现
- 原版 dispose 释放播放器

### `charmed`（43 条）

- name 非空（魅惑）
- referenceEffectId pixelfx:status/charmed（上游 UID）
- duration == 上游 meta（2.4s）
- 循环样板 loop === true
- defaultSeed
- frameAt/createReferencePlayer
- 4-7 keyframes（5）
- keyframes 递增且在 [0, duration] 内
- debug 遥测钩子
- 同 (t, seed, facing) 两次渲染一致
- 倒序跳帧 == 正序播放（无跨帧状态）
- 换 seed 改变随机细节
- 负时间按循环回绕（-t == duration-t）
- 8 方向（e/se/s/sw/w/nw/n/ne）都渲染非空
- 8 方向帧哈希可比较（1 种）
- 全部 fillRect 落在整数设计像素（0 个小数填充）
- 循环跨两次周期边界同相位效果哈希一致
- 循环周期边界帧仍有内容（545 fills）
- frameAt(duration)（循环边界）仍返回绘制项
- 旧宿主（无 characterPixels）不接管角色精灵
- 旧宿主降级路径仍能画出内容
- 单帧（frameAt + 宿主渲染）0.86ms < 40ms
- 连续驱动 146 帧（dt≈1/30s，跨 2 个完整周期）每帧都渲染出内容（空帧 0）
- 跨周期同相位效果轨迹哈希严格相等（73 个相位 × t/t+duration；不匹配 0）
- 两个周期边界两侧的相邻帧仍在运动（冻结 0/2）
- 周期边界相邻帧与普通相邻帧外观差异相当（边界 72.8%/72.8% vs 中位 53.6%，上限 99.0%）
- 每一帧都有 ±1 贴身层且真实夹住角色深度槽（146 帧，缺失 0）
- 大爱心在头顶之上（7 个相位：心 y 比头顶高 6.2/5.1/5.6/6.0/5.7/4.7/5.0 px）
- 每个相位前后层都有小爱心（后/前 = 3/3 3/3 3/3 3/3 3/3 3/3 3/3 3/3）
- 每颗小爱心的 ±1 层 = 其 ground-y 深度符号（前层 sin>=0 / 后层 sin<0）
- 倾斜环绕：近侧爱心世界 z 低于环心、远侧高于环心
- 投影后近侧爱心整体低于远侧（倾斜环在斜俯视下真实压扁）
- 心跳鼓胀：scale 6.86 (t=0.06) > 5.60 (t=1.0)+0.8
- 心跳甩出爱心波纹：t=0.1 有 1 圈，t=1.0 无
- 上浮的小爱心持续向上（6/6 颗）
- 上浮爱心同样分前后层
- 地面粉色光晕锚在 target 脚点
- createReferencePlayer 创建 runtime 播放器
- 原版时长 == 样板 duration（2.4s）
- 原版合成整帧 60x76
- 原版帧有可见特效像素（2950 px 非主色）
- 原版 seek 可复现
- 原版 dispose 释放播放器

### `confused`（43 条）

- name 非空（混乱）
- referenceEffectId pixelfx:status/confused（上游 UID）
- duration == 上游 meta（2.4s）
- 循环样板 loop === true
- defaultSeed
- frameAt/createReferencePlayer
- 4-7 keyframes（5）
- keyframes 递增且在 [0, duration] 内
- debug 遥测钩子
- 同 (t, seed, facing) 两次渲染一致
- 倒序跳帧 == 正序播放（无跨帧状态）
- 换 seed 改变随机细节
- 负时间按循环回绕（-t == duration-t）
- 8 方向（e/se/s/sw/w/nw/n/ne）都渲染非空
- 8 方向帧哈希可比较（1 种）
- 全部 fillRect 落在整数设计像素（0 个小数填充）
- 循环跨两次周期边界同相位效果哈希一致
- 循环周期边界帧仍有内容（310 fills）
- frameAt(duration)（循环边界）仍返回绘制项
- 旧宿主（无 characterPixels）不接管角色精灵
- 旧宿主降级路径仍能画出内容
- 单帧（frameAt + 宿主渲染）0.32ms < 40ms
- 连续驱动 146 帧（dt≈1/30s，跨 2 个完整周期）每帧都渲染出内容（空帧 0）
- 跨周期同相位效果轨迹哈希严格相等（73 个相位 × t/t+duration；不匹配 0）
- 两个周期边界两侧的相邻帧仍在运动（冻结 0/2）
- 周期边界相邻帧与普通相邻帧外观差异相当（边界 81.3%/81.3% vs 中位 52.3%，上限 99.0%）
- 每一帧都有 ±1 贴身层且真实夹住角色深度槽（146 帧，缺失 0）
- 螺旋每循环转两圈（0.1->0.3s 转角 1.047198 == π/2）
- 螺旋相位在循环接缝严格回绕（rot(0) == rot(duration) == 0）
- 螺旋悬在胸口挂点上方（5 个相位：高出 18.3/18.3/18.3/18.3/18.3 px）
- 遥测几何与宿主投影一致（不另算一套）
- 倾斜环绕的 ±1 分层每相位都存在
- 近侧问号投影后低于远侧（倾斜环随斜俯视压扁）
- 第一个问号在 0.1s 弹出（带放射线）
- 第一个问号在 2.0s 已消失（age 2.0 > life 1.9）
- 整个循环任何 120Hz 帧都至少有一个问号可见（最少 2）
- 螺旋/问号真实绘制（前层 265 fills，后层 47）
- createReferencePlayer 创建 runtime 播放器
- 原版时长 == 样板 duration（2.4s）
- 原版合成整帧 60x78
- 原版帧有可见特效像素（1524 px 非主色）
- 原版 seek 可复现
- 原版 dispose 释放播放器

### `cursed`（46 条）

- name 非空（诅咒状态）
- referenceEffectId pixelfx:status/cursed（上游 UID）
- duration == 上游 meta（2.4s）
- 循环样板 loop === true
- defaultSeed
- frameAt/createReferencePlayer
- 4-7 keyframes（5）
- keyframes 递增且在 [0, duration] 内
- debug 遥测钩子
- 同 (t, seed, facing) 两次渲染一致
- 倒序跳帧 == 正序播放（无跨帧状态）
- 换 seed 改变随机细节
- 负时间按循环回绕（-t == duration-t）
- 8 方向（e/se/s/sw/w/nw/n/ne）都渲染非空
- 8 方向帧哈希可比较（1 种）
- 全部 fillRect 落在整数设计像素（0 个小数填充）
- 循环跨两次周期边界同相位效果哈希一致
- 循环周期边界帧仍有内容（1023 fills）
- frameAt(duration)（循环边界）仍返回绘制项
- 旧宿主（无 characterPixels）不接管角色精灵
- 旧宿主降级路径仍能画出内容
- 单帧（frameAt + 宿主渲染）0.83ms < 40ms
- 连续驱动 146 帧（dt≈1/30s，跨 2 个完整周期）每帧都渲染出内容（空帧 0）
- 跨周期同相位效果轨迹哈希严格相等（73 个相位 × t/t+duration；不匹配 0）
- 两个周期边界两侧的相邻帧仍在运动（冻结 0/2）
- 周期边界相邻帧与普通相邻帧外观差异相当（边界 85.9%/85.9% vs 中位 79.2%，上限 99.0%）
- 每一帧都有 ±1 贴身层且真实夹住角色深度槽（146 帧，缺失 0）
- 身体污渍来自 ctx.characterPixels（94 像素）
- 每个污渍像素都是角色可见像素（贴身覆盖，不是第二个精灵）
- 污渍集中在身体下半（平均 up=0.28 < 0.4；up=0 脚底、1 头顶）
- 潮位随时间涨落：0.62s 94 像素 > 1.8s 31 像素
- 污渍边缘发光带存在（26 像素）
- 骷髅在保持段可见（t=1.2）
- 骷髅在进入前(0.3)/消失后(2.15)不可见
- 骷髅故障强度：进入 0.55s=0.80 > 0.5，稳定 1.2s=0
- 骷髅悬在头顶上方（骷髅 y=65.4 <= 头顶 70 - 2）
- 四个符文按 ground-y 深度切 ±1 且每相位两层都有
- 四条紫烟两两分居前/后层（j 奇偶决定层）
- 紫烟随寿命上升（每条 trail 内 y 单调减小）
- 脚下暗影池锚在 target 脚点
- createReferencePlayer 创建 runtime 播放器
- 原版时长 == 样板 duration（2.4s）
- 原版合成整帧 64x84
- 原版帧有可见特效像素（3029 px 非主色）
- 原版 seek 可复现
- 原版 dispose 释放播放器

### `haste`（45 条）

- name 非空（疾速）
- referenceEffectId pixelfx:status/haste（上游 UID）
- duration == 上游 meta（1.2s）
- 循环样板 loop === true
- defaultSeed
- frameAt/createReferencePlayer
- 4-7 keyframes（5）
- keyframes 递增且在 [0, duration] 内
- debug 遥测钩子
- 同 (t, seed, facing) 两次渲染一致
- 倒序跳帧 == 正序播放（无跨帧状态）
- 换 seed 改变随机细节
- 负时间按循环回绕（-t == duration-t）
- 8 方向（e/se/s/sw/w/nw/n/ne）都渲染非空
- 8 方向帧哈希可比较（8 种）
- 全部 fillRect 落在整数设计像素（0 个小数填充）
- 循环跨两次周期边界同相位效果哈希一致
- 循环周期边界帧仍有内容（434 fills）
- frameAt(duration)（循环边界）仍返回绘制项
- 旧宿主（无 characterPixels）不接管角色精灵
- 旧宿主降级路径仍能画出内容
- 单帧（frameAt + 宿主渲染）0.55ms < 40ms
- 连续驱动 74 帧（dt≈1/30s，跨 2 个完整周期）每帧都渲染出内容（空帧 0）
- 跨周期同相位效果轨迹哈希严格相等（37 个相位 × t/t+duration；不匹配 0）
- 两个周期边界两侧的相邻帧仍在运动（冻结 0/2）
- 周期边界相邻帧与普通相邻帧外观差异相当（边界 75.2%/75.2% vs 中位 60.9%，上限 99.0%）
- 每一帧都有 ±1 贴身层且真实夹住角色深度槽（74 帧，缺失 0）
- 8 方向效果帧哈希至少 6 种不同（实测 8/8）
- 三道残影（3）
- 残影全部落在移动反方向（dot(offset, facing) < -10）
- 残影越远越靠后（g/back：3/42 2/28 1/14）
- 残影设计坐标偏移 == 宿主投影的世界位移（方向映射一致）
- 速度线沿朝向轴、亮头朝前/尾梢落在身后（95 条采样，前后层都出现）
- 前缘高光来自 characterPixels 轮廓（35 像素）
- 前缘高光像素都是角色实体像素
- 前缘高光只画在迎风侧空邻接的边上（朝 0.8,0.6 方向）
- 前缘高光整体偏向移动前方（平均投影 3.95 > 0）
- 脚后跟尘土始终在移动反方向的地面上（8 方向 56 团）
- 旧宿主降级路径（无 characterPixels）仍渲染残影/速度线
- createReferencePlayer 创建 runtime 播放器
- 原版时长 == 样板 duration（1.2s）
- 原版合成整帧 100x56
- 原版帧有可见特效像素（3383 px 非主色）
- 原版 seek 可复现
- 原版 dispose 释放播放器

### `poisoned`（49 条）

- Chinese name present (中毒)
- referenceEffectId pixelfx:status/poisoned
- referenceEffectId is the upstream UID
- duration == upstream 1.6s (1.6)
- loop === true == upstream
- frameAt/createReferencePlayer exported
- defaultSeed (5)
- description documents the rebuild
- 4-7 keyframes (6)
- keyframes are labelled, ascending and inside one cycle
- debug telemetry hook
- same (t, seed, facing) renders the same effect trace
- reverse jump-to-time == forward play (no cross-frame state)
- a different seed changes randomised detail
- renders non-empty at all 8 facings
- every fillRect is on integer design pixels for all 8 facings
- target-attached content is independent of the scene facing (1 distinct effect hashes across 8 facings)
- every fillRect is on integer design pixels over the whole cycle (0 bad)
- frameAt never returns [] at/around the loop wrap or for negative/rolled-over time
- duration-1e-3 snaps onto phase 0 (no gap at the seam)
- driven 98 frames over two full periods (~1/30 s) — every frame paints content (0 empty)
- same-phase effect trace is bit-identical one period later (49 phases)
- both loop boundaries keep moving (2/2 boundaries animate)
- the loop seam is a normal motion step (boundary 79.9%/79.9% vs median 63.8%, limit 99.0%)
- boundary frames equal their one-period-earlier phase (2/2)
- single frame 0.72ms < 40ms
- legacy host (characterPixels: null) still draws a valid frame (243 fills)
- legacy host: no actor takeover without the capability
- host injected the characterPixels capability
- sick body model comes from the host capability (197 px)
- exactly one replaceActor("target") item, host marks the target replaced (upstream actorAlpha = 0)
- 205/230 takeover fills are the top paint of the host frame (89.1%)
- body is sick-green: 197/197 recoloured, 85/197 green-dominant (g > r, g > b)
- body sways with the loop lean (t=0 dx 0; t=0.4 dx max 1, 131 rows; t=1.2 dx min -1, 115 rows)
- the two 0.8 s ticks are bit-identical phases (radius 8.824 at tick frame 6)
- the tick ring expands (r 8.82 -> 15.82)
- the ring fades out before the next tick
- both actor-relative layers exist (-1 and +1)
- both layers paint real content (back 42 fills, front 27 fills)
- depth sandwich: back 0 < target 1 < front 2
- toxic bubbles populate the far and near depth layers at every sampled phase
- bubbles only gain world height as they age (z 24.59 -> 28.30)
- legacy host: the takeover degrades to the sick-glow world item
- createReferencePlayer creates the runtime player
- original length == sample duration (1.6s)
- original composites a full-size frame
- original frame has visible effect pixels (2354 px differ from the modal backdrop)
- original seek is deterministic
- original dispose releases the player

### `rage`（47 条）

- Chinese name present (暴怒)
- referenceEffectId pixelfx:status/rage
- referenceEffectId is the upstream UID
- duration == upstream 1.2s (1.2)
- loop === true == upstream
- frameAt/createReferencePlayer exported
- defaultSeed (6)
- description documents the rebuild
- 4-7 keyframes (6)
- keyframes are labelled, ascending and inside one cycle
- debug telemetry hook
- same (t, seed, facing) renders the same effect trace
- reverse jump-to-time == forward play (no cross-frame state)
- a different seed changes randomised detail
- renders non-empty at all 8 facings
- every fillRect is on integer design pixels for all 8 facings
- target-attached content is independent of the scene facing (1 distinct effect hashes across 8 facings)
- every fillRect is on integer design pixels over the whole cycle (0 bad)
- frameAt never returns [] at/around the loop wrap or for negative/rolled-over time
- duration-1e-3 snaps onto phase 0 (no gap at the seam)
- driven 74 frames over two full periods (~1/30 s) — every frame paints content (0 empty)
- same-phase effect trace is bit-identical one period later (37 phases)
- both loop boundaries keep moving (2/2 boundaries animate)
- the loop seam is a normal motion step (boundary 51.6%/51.6% vs median 29.2%, limit 73.0%)
- boundary frames equal their one-period-earlier phase (2/2)
- single frame 0.35ms < 40ms
- legacy host (characterPixels: null) still draws a valid frame (365 fills)
- legacy host: no actor takeover without the capability
- two judder windows (0.03-0.16 s and 0.27-0.39 s) and calm beats in between
- judder frame: exactly one replaceActor("target") item (upstream actorAlpha = 0 while shaking)
- calm frame: the normal sprite stays (upstream actorAlpha = 1 outside the judder)
- the takeover redraws every character pixel with the 60 Hz judder (dx 1, dy -1)
- 39 pale pixels are flushed red on the beat
- the anger mark throbs at the temple (big 9px on the lub, small 7px between beats)
- the anger mark stays anchored above the target's head (mark 244.9,71.0 vs head 240.9,77.0)
- 4 steam puffs only rise and expand with age
- the steam jets are gone long after the beats
- floor heat stamp peaks on the beat and cools between (1.00 vs 0.05)
- four jagged crack runs leave the feet (8/7/10/8 points)
- the hot floor/cracks are a ground item anchored on the target's feet
- legacy host on a judder frame: red flash instead of the takeover, still draws
- createReferencePlayer creates the runtime player
- original length == sample duration (1.2s)
- original composites a full-size frame
- original frame has visible effect pixels (2940 px differ from the modal backdrop)
- original seek is deterministic
- original dispose releases the player

### `sleep`（44 条）

- Chinese name present (睡眠)
- referenceEffectId pixelfx:status/sleep
- referenceEffectId is the upstream UID
- duration == upstream 2.4s (2.4)
- loop === true == upstream
- frameAt/createReferencePlayer exported
- defaultSeed (3)
- description documents the rebuild
- 4-7 keyframes (6)
- keyframes are labelled, ascending and inside one cycle
- debug telemetry hook
- same (t, seed, facing) renders the same effect trace
- reverse jump-to-time == forward play (no cross-frame state)
- a different seed changes randomised detail
- renders non-empty at all 8 facings
- every fillRect is on integer design pixels for all 8 facings
- target-attached content is independent of the scene facing (1 distinct effect hashes across 8 facings)
- every fillRect is on integer design pixels over the whole cycle (0 bad)
- frameAt never returns [] at/around the loop wrap or for negative/rolled-over time
- duration-1e-3 snaps onto phase 0 (no gap at the seam)
- driven 146 frames over two full periods (~1/30 s) — every frame paints content (0 empty)
- same-phase effect trace is bit-identical one period later (73 phases)
- both loop boundaries keep moving (2/2 boundaries animate)
- the loop seam is a normal motion step (boundary 69.5%/69.5% vs median 31.6%, limit 78.9%)
- boundary frames equal their one-period-earlier phase (2/2)
- single frame 0.31ms < 40ms
- legacy host (characterPixels: null) still draws a valid frame (167 fills)
- legacy host: no actor takeover without the capability
- head anchor = target hit + 7 world units at loop-local time (dz 7.000)
- a Z rises over its life (z 24.63 -> 29.74 -> 37.15)
- a Z grows a step at a time (sizes 0 -> 1 -> 2)
- the letters stay around the head (|dx| < 25 world units)
- a Z pops into dream motes at the end of its life (u 0.917)
- halo behind the actor, Zs in front (0 < 1 < 2)
- both ±1 layers paint content at every sampled phase of the loop
- the layer split is the real ground-depth side (2 Zs behind, 2 in front of head y=-29.53)
- dream motes fill both depth layers over the loop (near 49, far 51)
- legacy host: both ±1 layers still render without characterPixels
- createReferencePlayer creates the runtime player
- original length == sample duration (2.4s)
- original composites a full-size frame
- original frame has visible effect pixels (2398 px differ from the modal backdrop)
- original seek is deterministic
- original dispose releases the player

### `slowed`（46 条）

- Chinese name present (减速)
- referenceEffectId pixelfx:status/slowed
- referenceEffectId is the upstream UID
- duration == upstream 2.4s (2.4)
- loop === true == upstream
- frameAt/createReferencePlayer exported
- defaultSeed (7)
- description documents the rebuild
- 4-7 keyframes (6)
- keyframes are labelled, ascending and inside one cycle
- debug telemetry hook
- same (t, seed, facing) renders the same effect trace
- reverse jump-to-time == forward play (no cross-frame state)
- a different seed changes randomised detail
- renders non-empty at all 8 facings
- every fillRect is on integer design pixels for all 8 facings
- target-attached content is independent of the scene facing (1 distinct effect hashes across 8 facings)
- every fillRect is on integer design pixels over the whole cycle (0 bad)
- frameAt never returns [] at/around the loop wrap or for negative/rolled-over time
- duration-1e-3 snaps onto phase 0 (no gap at the seam)
- driven 146 frames over two full periods (~1/30 s) — every frame paints content (0 empty)
- same-phase effect trace is bit-identical one period later (73 phases)
- both loop boundaries keep moving (2/2 boundaries animate)
- the loop seam is a normal motion step (boundary 80.7%/80.7% vs median 48.7%, limit 99.0%)
- boundary frames equal their one-period-earlier phase (2/2)
- single frame 0.63ms < 40ms
- legacy host (characterPixels: null) still draws a valid frame (565 fills)
- legacy host: no actor takeover without the capability
- both actor-relative layers exist (-1 and +1)
- both layers paint real content (back 607 fills, front 224 fills)
- depth sandwich: back 0 < target 1 < front 2
- the long hand snaps a quarter turn on each of the four 0.6 s ticks (deltas 1.571, 1.571, 1.571)
- the dial flashes on every tick and decays between (1.00/1.00/1.00/1.00 then 0.23)
- the afterglow decays monotonically inside a step
- the cold film covers every visible body pixel (193 px)
- every film pixel moves towards the pale cyan ramp (193/193 closer, 193 recoloured)
- 191/193 film pixels are the top paint of the host frame (the +1 item covers the sprite)
- 2 drops only sink in design y while they fall
- 2 drops spread slow rings on the floor at the target's feet
- legacy host: dial + drops still render without the film
- createReferencePlayer creates the runtime player
- original length == sample duration (2.4s)
- original composites a full-size frame
- original frame has visible effect pixels (2369 px differ from the modal backdrop)
- original seek is deterministic
- original dispose releases the player

### `leaf-storm`（47 条）

- Chinese name present (落叶风暴)
- referenceEffectId pixelfx:nature/leaf-storm
- referenceEffectId is the upstream UID
- duration == upstream 2.4s (2.4)
- loop === true == upstream
- frameAt/createReferencePlayer exported
- defaultSeed (5)
- description documents the rebuild
- 4-7 keyframes (6)
- keyframes are labelled, ascending and inside one cycle
- debug telemetry hook
- same (t, seed, facing) renders the same effect trace
- reverse jump-to-time == forward play (no cross-frame state)
- a different seed changes randomised detail
- renders non-empty at all 8 facings
- every fillRect is on integer design pixels for all 8 facings
- target-attached content is independent of the scene facing (1 distinct effect hashes across 8 facings)
- every fillRect is on integer design pixels over the whole cycle (0 bad)
- frameAt never returns [] at/around the loop wrap or for negative/rolled-over time
- duration-1e-3 snaps onto phase 0 (no gap at the seam)
- driven 146 frames over two full periods (~1/30 s) — every frame paints content (0 empty)
- same-phase effect trace is bit-identical one period later (73 phases)
- both loop boundaries keep moving (2/2 boundaries animate)
- the loop seam is a normal motion step (boundary 82.5%/82.5% vs median 81.0%, limit 99.0%)
- boundary frames equal their one-period-earlier phase (2/2)
- single frame 0.44ms < 40ms
- legacy host (characterPixels: null) still draws a valid frame (422 fills)
- legacy host: no actor takeover without the capability
- both actor-relative layers exist (-1 and +1)
- both layers paint real content (back 192 fills, front 167 fills)
- depth sandwich: back 0 < target 1 < front 2
- 20 leaves are alive mid-loop
- near leaves sit in front of the feet (y > -30.0), far leaves behind — the ±1 split is real depth
- the leaf sweeps its spiral (dtheta 3.281 rad = turns*TAU*dk)
- the spiral climbs and widens as it rises (z 7.38 -> 18.04, radius 8.36 -> 10.24)
- wind bands orbit the target (dhead 3.142 rad)
- the wind rotation is exactly one-period periodic
- wind streaks populate both depth layers at every sampled phase
- leaves flip edge-on as they tumble (width factor 0.123 .. 0.998)
- the litter/dust swirl is a ground item anchored on the target's feet
- legacy host: ground + both ±1 layers still render
- createReferencePlayer creates the runtime player
- original length == sample duration (2.4s)
- original composites a full-size frame
- original frame has visible effect pixels (5632 px differ from the modal backdrop)
- original seek is deterministic
- original dispose releases the player

### `exclamation`（50 条）

- name 非空（头顶感叹号）
- referenceEffectId pixelfx:ui/exclamation
- duration 1.4s
- is a one-shot (loop === false)
- frameAt/createReferencePlayer
- defaultSeed
- 4-7 keyframes (6)
- keyframes ascending inside [0, duration]
- debug telemetry
- description 已写
- duration/loop 与上游 meta 一致（1.4s / loop=false）
- same (t, seed, facing) renders the same effect trace
- reverse jump-to-time == forward play (no cross-frame state)
- seed changes seeded detail
- renders non-empty at all 8 facings
- every fillRect is on integer design pixels (0 bad across 6 sample times)
- last frame before duration still has effect items
- frameAt(duration) returns []
- frameAt(duration + 1.5) returns [] (cleanup)
- t < 0 clamps to the first frame
- screen item exclamation-mark 不参与深度排序
- screen item exclamation-burst 不参与深度排序
- single frame 0.43ms < 40ms
- the whole effect is 2 screen-layer items (exclamation-mark, exclamation-burst)
- no world/ground items — the billboard is never depth-sorted
- screen pass order mark > burst (exclamation-mark>exclamation-burst)
- billboard anchor == target hit anchor + 20 world z
- glyph horizontally centred on the projected anchor (242.5 vs 241, ≤1.5px)
- glyph foot lands on the spring-offset projected point (70 vs 69, ≤1px)
- mark foot is above the recorded crown (foot 69, crown 69)
- mark sits close over the crown, not floating away (foot 69, crown 69)
- the mark shoots up (spring lift -9.12px at 0.06s)
- the spring has settled by 0.6s (0.21px)
- the spring overshoots low on the way back (2.52px at 0.2s)
- the mark is stretched while it shoots up (sx 0.49 / sy 0.76)
- the landing beat squashes the mark (sq 0.92, sx 1.27 > sy 0.74 × 1.4)
- the wobble starts hard, flips sign and dies away
- three surprise ticks flick out on each of the two upstream beats and stop
- the normalized ! glyph pattern is identical at all 8 facings (upright, never sheared)
- the mark tracks a moved head anchor within 1px at all 8 facings (max 1px)
- all 180 mark pixels are the top paint in the host frame (screen layer is drawn after the world pass)
- at 1.12s the mark pops white & stretched
- the mark is gone after its pop
- the tail frame still paints (28 fills at duration-ε)
- createReferencePlayer creates the runtime player
- original length == sample duration (1.4s)
- original composites a full-size frame
- original frame has visible effect pixels (2037 px differ from the modal backdrop colour)
- original seek is deterministic
- original dispose releases the player

### `crit-number`（52 条）

- name 非空（暴击数字）
- referenceEffectId pixelfx:ui/crit-number
- duration 1.5s
- is a one-shot (loop === false)
- frameAt/createReferencePlayer
- defaultSeed
- 4-7 keyframes (7)
- keyframes ascending inside [0, duration]
- debug telemetry
- description 已写
- duration/loop 与上游 meta 一致（1.5s / loop=false）
- same (t, seed, facing) renders the same effect trace
- reverse jump-to-time == forward play (no cross-frame state)
- seed changes seeded detail
- renders non-empty at all 8 facings
- every fillRect is on integer design pixels (0 bad across 6 sample times)
- last frame before duration still has effect items
- frameAt(duration) returns []
- frameAt(duration + 1.5) returns [] (cleanup)
- t < 0 clamps to the first frame
- screen item crit-number-burst 不参与深度排序
- screen item crit-number-text 不参与深度排序
- single frame 1.49ms < 40ms
- the whole effect is screen UI (no world/ground items)
- no world/ground items — drawn after the world pass
- screen pass order burst > text (crit-number-burst>crit-number-text)
- committed anchor == resolveAnchor("target","hit",hitTime) exactly
- hitTime is the effect-local hit instant (0s)
- the settled number centre == projected hit anchor (Δ 0.0, 0.0px)
- glyph scale is always an integer (6/5/4)
- the number slams in at 6 -> 5 -> 4 glyph px
- every glyph fill is exactly 4x4 design px (360 cells)
- pixelText box 60x20 matches the 3x5 integer font layout
- the pop stretches the number one integer step (scale 5)
- the normalized glyph pattern is identical at all 8 facings (upright, never turned by the camera)
- the HUD text keeps its native size at all 8 facings (60x20)
- the text centre tracks a moved hit anchor within 1px at all 8 facings (max 0px)
- a 2x projection moves the text but never scales it (60x20 == 60x20)
- under the 2x projection the text box follows the projected anchor
- the starburst is white-hot on the slam (3259/3355 white/cream fills)
- the starburst cools to fire (1291/1591 fire-ramp fills at 0.35s)
- the whole-pixel shake stays on integer design pixels
- a hard shake runs on the slam and dies to exactly zero by 0.5s
- the shine sweeps left -> right during 0.36-0.62s
- the CRIT tag stamps in at 0.09s and is gone by 0.98s
- sparks/embers still paint at duration-ε (6 fills)
- createReferencePlayer creates the runtime player
- original length == sample duration (1.5s)
- original composites a full-size frame
- original frame has visible effect pixels (6660 px differ from the modal backdrop colour)
- original seek is deterministic
- original dispose releases the player

### `level-up`（61 条）

- name 非空（升级光柱）
- referenceEffectId pixelfx:ui/level-up
- duration 3.2s
- is a one-shot (loop === false)
- frameAt/createReferencePlayer
- defaultSeed
- 4-7 keyframes (7)
- keyframes ascending inside [0, duration]
- debug telemetry
- description 已写
- duration/loop 与上游 meta 一致（3.2s / loop=false）
- same (t, seed, facing) renders the same effect trace
- reverse jump-to-time == forward play (no cross-frame state)
- seed changes seeded detail
- renders non-empty at all 8 facings
- every fillRect is on integer design pixels (0 bad across 6 sample times)
- last frame before duration still has effect items
- frameAt(duration) returns []
- frameAt(duration + 1.5) returns [] (cleanup)
- t < 0 clamps to the first frame
- screen item level-up-rays 不参与深度排序
- screen item level-up-word 不参与深度排序
- single frame 1.12ms < 40ms
- all composite layers exist at 0.6s (level-up-plate, level-up-pillar, level-up-rings-back, level-up-body, level-up-rings-front, level-up-release, level-up-motes, level-up-word)
- pillar/back rings/target/body/front rings are all in the plan
- the light pillar and the far ring halves are drawn behind the target (0/1 < target 2)
- the body tint and the near ring halves are drawn in front of the target (3/4 > target 2)
- the pillar uses relativeOrder -1 and the body tint +1
- plate=ground / pillar=world / word=screen, and the HUD word is drawn last
- the pillar appears exactly on the release beat
- the pillar bursts up (topZ 45.3 -> 72.0 world units)
- the pillar lifts its foot and is gone by GONE
- each active ring climbs the pillar in world z over time (31.3/7.4)
- the +1 body overlay tints 197/197 recorded character pixels gold/white
- no body overlay before the release (the target is untouched during the gather)
- legacy host without characterPixels: no body takeover/overlay item
- legacy host still paints the pillar/rings/motes/HUD word
- the body tint has faded out by 2.7s
- all 8 letters of "LEVEL UP!" are on at 1.2s (8)
- the HUD word is a native 105x15 design box at integer scale 3 (105x15)
- every HUD word fill is a 3x3 integer glyph/outline cell (194 fills)
- the painted glyph body spans the whole native HUD word (102x15, expected 102x15)
- the letters drop in one by one (1 -> 2 -> 3 -> 5 -> 7 -> 8 -> 8 -> 8)
- each letter falls from 18px above and reaches its row at the landing beat (0.00px)
- the landing bounces the letter back up and settles
- the word is horizontally centred on the projected hit anchor (Δ 0px)
- the word hangs a fixed HUD offset above the projected world anchor
- the normalized LEVEL UP! pixel pattern is identical at all 8 facings (upright HUD word)
- the HUD word size never changes with facing (105x15)
- the word tracks a moved world anchor within 1px at all 8 facings (max 0px)
- a 2x projection moves the HUD word but never scales it (105x15)
- a shine sweeps the word left -> right at 1.24s (off -> 0.07 -> 0.45 -> 0.87)
- the letters pop away from the left one by one (5/8 still on at 2.45s)
- the whole HUD word has popped away by 2.7s
- the last frame before duration still paints the fading motes (4 fills)
- createReferencePlayer creates the runtime player
- original length == sample duration (3.2s)
- original composites a full-size frame
- original frame has visible effect pixels (11557 px differ from the modal backdrop colour)
- original seek is deterministic
- original dispose releases the player

### `coin-drop`（49 条）

- name 非空（金币喷落）
- referenceEffectId pixelfx:spawn/coin-drop
- duration 3s
- is a one-shot (loop === false)
- frameAt/createReferencePlayer
- defaultSeed
- 4-7 keyframes (7)
- keyframes ascending inside [0, duration]
- debug telemetry
- description 已写
- duration/loop 与上游 meta 一致（3s / loop=false）
- same (t, seed, facing) renders the same effect trace
- reverse jump-to-time == forward play (no cross-frame state)
- seed changes seeded detail
- renders non-empty at all 8 facings
- every fillRect is on integer design pixels (0 bad across 6 sample times)
- last frame before duration still has effect items
- frameAt(duration) returns []
- frameAt(duration + 1.5) returns [] (cleanup)
- t < 0 clamps to the first frame
- single frame 0.35ms < 40ms
- 7 coins are planned (7)
- the burst origin is the target's feet ground point + hit/chest height
- every coin is its own world item with a ground point (7)
- the 7 coins are depth-sorted by projected ground y (86.4 <= 88.5 <= 91.4 <= 97.1 <= 98.0 <= 100.2 <= 104.4)
- every coin item's groundPoint is its current world ground position (real depth item)
- no screen UI — the loot lives in the world (depth-sorted)
- every coin flies a real z arc with a peak > 20 world units (peak sample == closed-form peak)
- 7/7 coins visibly bounce off the floor (second arc peak > 1.5 world units)
- the coins touch z≈0 on both floor hits and rest at exactly z=0
- the coins settle at different times (7 distinct rest beats)
- every coin has settled before the first wink (2.16s)
- the coin keeps spinning (0.60 -> -4.29 -> -9.19 -> -14.08)
- an edge-on coin is a thin rim (2px wide at 0.361s)
- a face-on coin is a full round face (8px wide at 0.213s)
- the poof is a world item anchored at the target's feet
- the smoke poof expands (29px -> 37px)
- the smoke poof has cleared by 1.2s
- every coin is born at the target's chest height (14.1 world z)
- the coins wink out in a staggered order (2.16, 2.25, 2.33, 2.37, 2.45, 2.54, 2.58)
- the last coin still draws its wink flash at out+0.05s
- the coin item is removed after its wink
- the floor afterglow still paints at duration-ε (17 fills)
- createReferencePlayer creates the runtime player
- original length == sample duration (3s)
- original composites a full-size frame
- original frame has visible effect pixels (2169 px differ from the modal backdrop colour)
- original seek is deterministic
- original dispose releases the player

### `charge-up`（60 条）

- id == file name (charge-up)
- Chinese name present (蓄力电光)
- referenceEffectId == upstream pixelfx:lightning/charge-up
- duration == upstream 2.7s (got 2.7)
- loop == upstream false (got false)
- defaultSeed (4)
- description present
- frameAt/createReferencePlayer
- 4-7 keyframes (7)
- keyframes ascending inside [0, duration] (7 points)
- debug telemetry hook
- same (t, seed, facing) reproduces the same effect trace
- reverse jump-to-time == forward play (no cross-frame state)
- an old plan can be re-drawn unchanged after another frame (jump-safe closures)
- a different seed changes the randomised detail
- renders non-empty at all 8 facings
- eight directions differ (8/8 effect hashes) — the vortex / aura / ground zap follows facing
- every fillRect is on integer design pixels (0 bad)
- one-shot has content items 1ms before duration
- one-shot still paints pixels 1ms before duration (134 fills)
- frameAt(duration) returns []
- frameAt(duration + 1.5) returns [] (cleanup)
- real scene host orders the frame (5 entries)
- every draw item honours the layer contract
- legacy host (characterPixels:null) still draws (1042 fills)
- legacy host item ids are unique
- single frame 0.75ms < 40ms
- core world point == resolveAnchor("target","hit",1.6s) exactly (0.00e+0 world err)
- core sits at hand/chest height above the feet (z 12.34 vs feet 0.00)
- the core pixel at the projected fixed anchor is pure white (#ffffff)
- painted core is the anchor projection within 1 design px (0.289 px rounding err)
- streak targets are identical when jumping to 0.4s or 1.4s (0.00e+0 world)
- frameAt exposes the same fixed core world point at 0.4s and 1.4s
- all 30 streak families converge within 1 design px of the core (max 0.399 px)
- streaks spawn 20-70 world units out at chest height (25.0..58.2)
- streak spawn heights stay within ±10.5 world units of the core z (9.3)
- streaks approach the core from all round (at least 6 of 8 ground sectors, got 7/8)
- both vortex depth halves are populated at 1.3s (near 17, far 13)
- vortex uses relativeOrder -1 (far) / +1 (near) on the target
- back item < target < front item in the depth order (0/1/2)
- both vortex halves paint (back 159 fills, front 980 fills)
- the two halves draw different content (not a duplicated layer)
- 1.56s (pre-release) is not a white body (33/190 white)
- 1.62s release frame paints the body white (190/190 white)
- 1.66s white frame is gone again (0/190 white)
- no release bolts before the 1.6s release
- the release strikes with 8/8 bolts
- bolts go every way: 3 ground out on the floor, 3 climb above the core
- the floor layer is anchored on the target feet
- the floor layer paints its charge pool / burst ring
- residual charge still paints on the last frame (134 fills)
- residual charge embers are still alive 1ms before duration
- legacy host: body snapshot reports fallback
- legacy host: no actor takeover, 3 world/ground items
- legacy host: the vortex still draws
- createReferencePlayer creates the runtime player
- original length == sample duration (2.7s)
- original composites a full-size frame
- original seek is deterministic
- original dispose releases the player

### `electrified`（61 条）

- id == file name (electrified)
- Chinese name present (感电)
- referenceEffectId == upstream pixelfx:lightning/electrified
- duration == upstream 2s (got 2)
- loop == upstream true (got true)
- defaultSeed (5)
- description present
- frameAt/createReferencePlayer
- 4-7 keyframes (7)
- keyframes ascending inside [0, duration] (7 points)
- debug telemetry hook
- same (t, seed, facing) reproduces the same effect trace
- reverse jump-to-time == forward play (no cross-frame state)
- an old plan can be re-drawn unchanged after another frame (jump-safe closures)
- a different seed changes the randomised detail
- renders non-empty at all 8 facings
- eight directions differ (8/8 effect hashes) — the vortex / aura / ground zap follows facing
- every fillRect is on integer design pixels (0 bad)
- loop seam: effect trace identical across two period boundaries
- loop wraps at t=0 exactly
- no empty effect frame anywhere in one period (0 empty)
- loop boundary still returns content
- 30 Hz drive over two periods: 121 frames all paint (0 empty)
- 30 Hz drive: same-phase effect hashes equal at every step (t vs t+duration)
- 30 Hz drive: motion continues across both period boundaries
- real scene host orders the frame (5 entries)
- every draw item honours the layer contract
- legacy host (characterPixels:null) still draws (670 fills)
- legacy host item ids are unique
- single frame 0.62ms < 40ms
- every arc endpoint is a real characterPixels body pixel (4 phases)
- every arc endpoint is a silhouette edge pixel (4 phases)
- each phase draws at least 3 arcs (4/4/5/3)
- arc 0 is the occluded (-1) arc and arc 1 the overlay (+1) arc at every tested phase
- characterPixels queried at the loop-local clock for t=2.7s (got 0.7, expected 0.7)
- characterPixels never queried with an absolute/out-of-loop time
- phaseTime() is an exact 120 Hz grid inside [0, duration) for 5 probe times
- phaseTime(t) == phaseTime(t+2s) == phaseTime(t+4s)
- two times inside one 120 Hz bucket render the identical effect trace
- three 3-frame jolts per loop at 30 Hz frames 3..43 (9 frames)
- jolt detected at 0.1s but not at 0.4s
- jolt frame repaints 199/199 body pixels with the electric ramp (>95%)
- non-jolt frame leaves the body mostly un-recoloured (25/200 ramp pixels <20%)
- aura/arcs use relativeOrder -1 (behind) / +1 (in front) on the target
- back item < target < front item in the depth order
- both arc layers paint
- the feet ground out on 108/240 frames of the loop
- floor zap lives on the ground plane (z=0)
- floor zap starts/ends at the target's feet
- the floor zap points along the caster's facing (east vs west direction dot -22.5 < 0)
- eight directions differ at a grounding frame (8/8 hashes)
- loop seam at 0.37s: effect hash identical one and two periods later
- loop seam at 1.1s: effect hash identical one and two periods later
- legacy host: body snapshot reports fallback
- legacy host: no body edge pixels without the capability
- legacy host: proxy aura/arcs still draw
- createReferencePlayer creates the runtime player
- original length == sample duration (2s)
- original composites a full-size frame
- original seek is deterministic
- original dispose releases the player

### `curse`（68 条）

- id == file name (curse)
- Chinese name present (暗影诅咒)
- referenceEffectId == upstream pixelfx:shadow/curse
- duration == upstream 3.4s (got 3.4)
- loop == upstream false (got false)
- defaultSeed (9)
- description present
- frameAt/createReferencePlayer
- 4-7 keyframes (7)
- keyframes ascending inside [0, duration] (7 points)
- debug telemetry hook
- same (t, seed, facing) reproduces the same effect trace
- reverse jump-to-time == forward play (no cross-frame state)
- an old plan can be re-drawn unchanged after another frame (jump-safe closures)
- a different seed changes the randomised detail
- renders non-empty at all 8 facings
- eight directions differ (8/8 effect hashes) — the vortex / aura / ground zap follows facing
- every fillRect is on integer design pixels (0 bad)
- one-shot has content items 1ms before duration
- one-shot still paints pixels 1ms before duration (109 fills)
- frameAt(duration) returns []
- frameAt(duration + 1.5) returns [] (cleanup)
- real scene host orders the frame (5 entries)
- every draw item honours the layer contract
- legacy host (characterPixels:null) still draws (652 fills)
- legacy host item ids are unique
- single frame 0.73ms < 40ms
- skull centre == target hit anchor + 17.5 world z (0.00e+0 err)
- painted skull glyph bbox centre sits on the billboard centre within 1px (241,69 vs 241,69)
- the glyph is centred on the world anchor projection (screen offset 1.10 px incl. the 1px bob)
- the skull billboard sits above the head on screen (skull cy 69 < head 85.0)
- the skull hangs 17.5 world units above the hit anchor
- 242/242 skull glyph pixels are painted exactly as modelled
- no skull before the 0.55s stamp
- skull visible right after the stamp
- skull hands over to the bone chunks at 1.98s
- 0.56s stamp frame is white (572/708 skull pixels white)
- 0.9s skull is bone again with 39 dark burning sockets (0 white pixels left)
- no cracks before 1.72s (0, 0)
- cracks spread progressively after 1.72s (6 -> 18 -> 18 cells)
- the flood grows head-down (4 -> 137 -> 193 body pixels)
- the flood front runs from the crown to the feet (bottom row 71 -> 86 -> 95)
- the flood always starts at the body crown (top row 70/71/71 vs crown 70/71/71)
- at 1.0s the flood covers the whole body (193/193)
- 171/193 cursed body pixels carry the modelled void colour (rest = skull / rim paint over them)
- 128/129 cursed pixels below the skull billboard are painted exactly as modelled (>90%)
- the curse has fully ebbed by 3.0s
- aura uses relativeOrder -1 (behind) / +1 (in front) on the target
- back item < target < front item in the depth order
- both aura layers paint
- the aura ring is split over both depth halves (near 13, far 13)
- the skull breaks into 18 bone chunks
- bone chunks fly with real world z (max 40.4)
- every bone chunk is a world item with its own ground point (18)
- all bone chunks are cleaned up by 3.2s
- no chunk items remain on the tail frame
- shadow pool is a ground item anchored on the target feet
- the pool paints on the floor under the feet (291 fills)
- the shadow stain still paints 1ms before duration (109 fills)
- the pool stain alpha 0.100 is still alive at the last frame
- eight directions differ (8/8 effect hashes)
- legacy host: body snapshot reports fallback
- legacy host: skull/aura/pool still draw
- createReferencePlayer creates the runtime player
- original length == sample duration (3.4s)
- original composites a full-size frame
- original seek is deterministic
- original dispose releases the player

## 集成收口补充（集成会话，2026-12-05）

- 注册表/矩阵/构建/发布由集成会话统一完成：`samples/index.mjs` + `gallery/sources/oblique.mjs` 各 +33 条，
  矩阵 §3 `delivered-g6`（24）与 `delivered-g8`（9），§4.4 已交付 33/33，画廊 additions 33。
- **集成期修正（2 条整数像素缺陷，来自全量扫描 `interface` 泛化用例）**：
  - `crit-number`：CRIT 标签的 `labelDy` 是浮点缓动，叠加到已取整的锚点后泄漏 1/3 像素行 → 对 `labelDy`
    取整（`Math.round`），标签行填充回到整数网格。
  - `resurrection`：光晕十字的 4 个 1px 刻度用了未取整的光晕中心 `cx/cy + HALO_RY` → 先取整中心再画。
  - 证据：全量 149 样板 × 1069 关键帧扫描 0 个分数填充；`node work/oblique/samples/test.mjs`
    → 21/21 组套件 / 7696 checks / 0 failures；`batch1-grow-g4/g5` 与本线 9 套件全绿；画廊构建 +
    交付门禁 10/10 + 历史审计 PASS。
- 浏览器验收：`verify-delivery-browser.mjs --uids-file <33 UIDs> --require-uid-search` 33/33 条
  （搜索/可播/横版原版关联），截图与 report 在 `work/tmp/delivery-browser/`。
