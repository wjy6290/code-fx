# Grow-G3 交付交接（code-fx 全量斜俯视扩充 · G3 竖立道具/光束线）

> 制作线：**B（G3）** ｜ 基线（已验收）：`f73b1f739149395bfbf0b430278652b9f37ad12e` ｜ 上游：`pixelfx @ 5294518ce7c72e48b6100a744596e0acf57f2826`
> 工作树：`G:/personal ai project/code-fx-worktrees/fx-oblique-grow-b-g3`（分支 `codex/fx-oblique-grow-g3`）
> 派发依据：`BATCH1-ADAPTATION-MATRIX.md` §3 pending 行末 `dispatch G3` = **37 条**（fire 6 / water 6 / ice 3 / lightning 4 / scifi 6 / spawn 1 / arcane 5 / holy 2 / shadow 2 / nature 2）
> 契约：`BATCH1-CONTRACT.md`（§1 sample 模块、§2 ctx、§3 scene、§4 绘制项、§7 loop、§10 验收、§11 文件所有权）

## 1. 状态

- **37/37 条样板、专项断言、正式场景宿主自测全部完成**：`node work/oblique/samples/test/grow-g3.test.mjs` → **1503 checks, 0 failures（~10s，37 条 × 通用+专项）**。
- 每条都有唯一 `sampleId`、`referenceEffectId`（原版横版 UID）、分类、标签与关键时间点（keyframes ≥4，多数 5-7），并保留可播原版对照（vendored pixelfx 原文件 + `runtime/player.js`，本套件逐条 smoke + seek 可复现 + dispose）。
- 需要新增的**场景宿主能力**：无。全部落在已落地的 C1/C2/C3/C4/C5/C7/C8/C10 上；唯一新增共用物是本线私有的 `fx/_g3.mjs` 助手（下划线前缀，被 `gallery/lib/effect-coverage.mjs` 的斜俯视源扫描跳过，不是画廊源）。
- 需要**集成会话**完成：画廊注册表 37 条 entries、`samples/index.mjs` 的 import/samples、`gallery/coverage/animation-coverage.json` additions 与 `PROVENANCE.md` 追加、构建/浏览器验收/提交发布。已用临时接线探针验证注册结构（见 §7）。

## 2. 文件清单（本线新增，全部在 `work/oblique/samples/` 下）

| 文件 | 说明 |
|---|---|
| `fx/<sampleId>.mjs`（37 个） | 每条样板：`id/name/referenceEffectId/duration/loop/defaultSeed/description/keyframes/frameAt/createReferencePlayer/debug` |
| `fx/_g3.mjs` | 本线共享助手：ms 量化循环/一次性时钟、loop-periodic 噪声、`looped` 闭合粒子、弹道/弹跳、世界空间火焰/水/闪电/符文/立柱图元、固定世界道具锚点、整数像素多边形填充、item 构造器 |
| `test/grow-g3.test.mjs` | 独立验收套件（通用契约 + 37 条专项断言 + 循环跨两周期连续驱动 + 八方向 + 原版播放器） |
| `vendor/pixelfx/src/fx/<cat>/<name>.js`（36 个） | 37 条上游原版源码的逐字节 vendor 副本（`arcane/spell-charge.js` 首批已存在；故新增 36） |
| `GROW-G3-HANDOFF.md` | 本文件（交接/登记/验收信息） |

> `work/tmp/g3-smoke.mjs`、`work/tmp/render-png.mjs`、`work/tmp/vendor-g3.mjs`、`work/tmp/wire-g3-temp.mjs`、`work/tmp/probe-integration.mjs` 为 gitignored 的开发/验证脚本，可复现上面的校验（集成会话需要时可直接跑）。

## 3. 逐条交付表

| sampleId | 名称 | 原版 UID（referenceEffectId） | 新画廊 UID | 分类 | 时长 | 循环 | 保留的主要节拍 | 专项断言要点 |
|---|---|---|---|---|---|---|---|---|
| `brazier` | 火盆 | `pixelfx:fire/brazier` | `code-fx:oblique/brazier` | fire | 3s | loop | 三脚铁火盆/铁碗/呼吸炭堆；火舌/火星/烟柱/地面暖光 | 火盆钉在 caster.feet(t=0)+offset（走路不跟随）；11 条火舌高出盆沿>20；火星/余烬 z 单调上升；盆体上宽下窄；1 ground+3 world、光晕最后；火色≥6/铁色≥3；3s 周期=上游 |
| `candle` | 蜡烛 | `pixelfx:fire/candle` | `code-fx:oblique/candle` | fire | 4s | loop | 铜盘白蜡/长烛泪；蓝焰根安静火苗；光晕尘粒；蜡珠滑落节拍 | 焰根三档出现；火苗始终在烛芯上、高 8..20；相位0蜡珠不可见、0.1 鼓起、0.3..0.85 沿 world z 下滑、0.9 凝结；绘制顺序 地面→光晕→烛体→焰→尘→热核；蜡色≥4/铜色≥3；八方向一致 |
| `torch` | 火把 | `pixelfx:fire/torch` | `code-fx:oblique/torch` | fire | 2s | loop | 铁柱托架/浸油布头；舔动火舌/撕下火团/烟/余烬；铁与地面反光 | 布头在柱顶之上；全部火舌燃于布头之上且峰高>布头+10；火焰以柱地面点排序；暖色≥3 档+铁色出现；2s 周期 |
| `spirit-flame` | 幽魂火 | `pixelfx:fire/spirit-flame` | `code-fx:oblique/spirit-flame` | fire | 3s | loop | 悬浮冷色鬼火：亮边/空心暗核/爬升波/卷曲/冷火星 | 悬浮于 z=26±1.5（离地）；波根不动、上部随相位位移；暗核被亮边包住；暗/亮像素量；3s 循环 |
| `fire-tornado` | 火焰龙卷 | `pixelfx:fire/fire-tornado` | `code-fx:oblique/fire-tornado` | fire | 2s | loop | 旋转火漏斗：贴地窄顶部张开；螺旋火带；甩出火团；脚圈火舌；绕柱余烬 | 半径 3.5<中间<18.5 且脚部<顶部30%；中轴蛇行；前/后余烬均存在且 z>0；深度顺序 后→柱→前；2s 整数 3 圈 |
| `flame-pillar` | 火焰喷柱 | `pixelfx:fire/flame-pillar` | `code-fx:oblique/flame-pillar` | fire | 5s | once | 地面裂缝→火柱喷发→白热→塌落→滚动烟→焦痕 | t=0.3 高度 0、0.6 上升、1.1 达峰、2.2 塌落、2.6 消失；柱脚外扩；热度曲线；起始只有 ground 裂缝；结束前无火光色；碎石 bounceZ≥0；5s 一次性 |
| `bubbles` | 气泡泉 | `pixelfx:water/bubbles` | `code-fx:oblique/bubbles` | water | 4s | loop | 石砾喷口三股气泡上升/膨胀/水面鼓泡破裂；光柱与地面光斑 | 三个喷口；气泡沿 z 只升不落；到达水面环并破裂；上升中膨胀；水面环为独立 world 项；1 ground+3 world；4s |
| `drip` | 滴水 | `pixelfx:water/drip` | `code-fx:oblique/drip` | water | 1.6s | loop | 湿石尖水珠鼓起→脱落→加速坠落→水花/两圈涟漪/小回弹 | 脱落早于落地且都在周期内；水珠半径单调增到 ~3；坠落 z 单调降；落地进入水花；涟漪/回弹在接缝前结束；石尖 z=86（洞顶在镜头外）；1.6s |
| `fountain` | 喷泉 | `pixelfx:water/fountain` | `code-fx:oblique/fountain` | water | 2s | loop | 石盆/近侧石壁；水面焦散；喷柱/12 条抛物水弧/落珠涟漪 | 水柱升至 z=52；12 弧全部落回盆内（最远<水面半径-2）；tau=0 在柱顶、落点回到水面高度；盆面高于地面低于盆沿；绘制顺序 盆后→水柱→盆前；2s |
| `geyser` | 间歇泉 | `pixelfx:water/geyser` | `code-fx:oblique/geyser` | water | 5s | once | 水潭翻涌冒泡→小水柱→主喷发白柱/泡沫水头→成雨落回→蒸汽熄灭 | 蓄势期无柱无头但有 spurt；1.5 接近峰值；3.0<峰值 85%；GONE 后消失；水潭先扩后收；喷发水珠>90% 落回潭内；结束前只剩蒸汽残迹；5s 一次性 |
| `water-jet` | 水枪喷射 | `pixelfx:water/water-jet` | `code-fx:oblique/water-jet` | water | 1s | loop | 沿朝向的定向水柱：手部起喷/上扬下垂/加粗/末端断裂成珠/水雾与地面湿痕 | 起喷点=循环本地时刻手部挂点；方向余弦>0.999；末端 z<起点（下垂）；远端加粗>2 倍；跨周期接缝一致；1s；方向敏感八方向≥6 种 |
| `water-orb` | 水球 | `pixelfx:water/water-orb` | `code-fx:oblique/water-orb` | water | 3s | loop | 悬浮水球：亮边暗水体/内部环流/气泡/前后水珠/地面焦散/腹部滴水 | 球底离地>10；浮动 ±2；水珠分前后两层；滴水周期整除循环（2 次/循环）；滴水阶段表；3s |
| `frost-breath` | 霜息 | `pixelfx:ice/frost-breath` | `code-fx:oblique/frost-breath` | ice | 1.2s | loop | 沿朝向的冰霜吐息锥：霜团膨胀下沉/风线/雪花/冰晶翻滚/口部白热 | 吐息口=循环本地时刻手部挂点；全部霜团在 spread 扇形内；冷雾随年龄下沉；世界尺度 reach 20..60；1.2s；方向敏感八方向≥6 种 |
| `ice-crystal` | 冰晶 | `pixelfx:ice/ice-crystal` | `code-fx:oblique/ice-crystal` | ice | 3s | loop | 悬浮六棱冰晶：缓慢自转/受光面明暗/棱面星芒/霜粒前后环绕/地面投影与冷光 | 悬浮 z≥20；浮动 ±2.5；每循环整数整圈（跨周期棱面重合、1/4 周期不同）；有镜面反光面；3s |
| `icicle-fall` | 冰锥坠落 | `pixelfx:ice/icicle-fall` | `code-fx:oblique/icicle-fall` | ice | 2.6s | once | 挂霜冰锥滴水/颤动/断裂/坠落/砸中→冰片四散滑行/寒霜融化 | 命中点取目标 hit 挂点；0.6 前悬挂不动、之后下坠；命中时刻尖端精确抵达挂点；尖端 z 单调降；冰片弹跳不穿地；冰片按 hit 点地面排序；duration 清空；2.6s 一次性 |
| `ball-lightning` | 球状闪电 | `pixelfx:lightning/ball-lightning` | `code-fx:oblique/ball-lightning` | lightning | 4s | loop | 等离子球闭合世界路径游荡/甩电弧/余辉/低垂对地放电 | 路径严格闭合；一循环内有低垂放电阶段；高度起伏>10；余辉 26/电弧 7；4s |
| `plasma-ball` | 等离子球 | `pixelfx:lightning/plasma-ball` | `code-fx:oblique/plasma-ball` | lightning | 3s | loop | 暗色基座上的玻璃等离子球：核心→玻璃内壁电弧/触壁亮脚/照亮基座 | 玻璃球高于基座；6 条电弧终点都在玻璃内壁（半径恒 8）；3s |
| `spark-arc` | 火花弧 | `pixelfx:lightning/spark-arc` | `code-fx:oblique/spark-arc` | lightning | 2s | loop | 两杆间电弧：脚跟白热→爬升拉长→弯拱→顶端噼啪→重新起弧 | 底端 0..0.8 持续爬升；明显拉长>2 倍；弓形 top>bottom；起弧白热→顶端冷却；断裂窗口>0.82；2s |
| `tesla-coil` | 特斯拉线圈 | `pixelfx:lightning/tesla-coil` | `code-fx:oblique/tesla-coil` | lightning | 2.4s | loop | 铜线圈+钢环：成组电弧齐射/分叉/偶发劈地火花/照亮金属与地面 | 钢环高于铜柱；齐射峰值>0.85；有短暂劈地窗口；7 道电弧；2.4s |
| `energy-core` | 能量核心 | `pixelfx:scifi/energy-core` | `code-fx:oblique/energy-core` | scifi | 2.4s | loop | 钢笼等离子核心：每拍胀大+冲击环/两圈倾斜光环/电弧跳笼柱 | 每循环整数 2 拍；搏动相位一致；4 柱+前后光环；核心在笼内；2.4s |
| `hologram` | 全息投影 | `pixelfx:scifi/hologram` | `code-fx:oblique/hologram` | scifi | 4s | loop | 投影盘+光锥+旋转线框模型/扫描线/数据环/闪烁撕裂/读数 | 模型每循环整圈（跨周期顶点重合）；模型悬浮 z=32、光锥托底；扫描线滚过；读数最终 OK；4s |
| `jetpack` | 喷气背包 | `pixelfx:scifi/jetpack` | `code-fx:oblique/jetpack` | scifi | 2s | loop | 背后双喷口向下：白热核心/激波菱形/火舌/烟团/地面火光 | 喷口在背后（与朝向点积<0）；喷口离地 14；尾焰从喷口到地面；relativeOrder -1 贴身层；2s；方向敏感八方向≥6 种 |
| `scanner` | 扫描仪 | `pixelfx:scifi/scanner` | `code-fx:oblique/scanner` | scifi | 3.2s | loop | 目标胸口扫描 HUD：括号合拢/扫描线下扫/冷却轮廓/读数 OK/松开 | 屏幕层 HUD+世界光晕；锁定后原生宽度 26px 不变；括号由外向内；扫描线在窗口内；读数到 OK；结尾淡出；3.2s |
| `teleporter-pad` | 传送台 | `pixelfx:scifi/teleporter-pad` | `code-fx:oblique/teleporter-pad` | scifi | 2.4s | loop | 钢制传送台：台面发光/光圈外扩/光柱/光环上升/火花上浮 | 台面半径 15、光柱高 40；光环上升；光圈外扩并淡出；光环跨周期闭合；2.4s |
| `tractor-beam` | 牵引光束 | `pixelfx:scifi/tractor-beam` | `code-fx:oblique/tractor-beam` | scifi | 3s | loop | 吊舱光锥：地面碎石掀起→螺旋上升→没入镜头/尘团/光圈爬升 | 吊舱 z=56；光锥下宽上窄>2 倍；碎石 z 上升、半径收拢；碎石从锥底范围内掀起；3s |
| `egg-hatch` | 破壳 | `pixelfx:spawn/egg-hatch` | `code-fx:oblique/egg-hatch` | spawn | 3.1s | once | 斑点蛋三次摇晃→裂纹加深漏暖光→破壳光涌出→壳瓣翻滚落地 | 三次摇晃有倾角且左右交替；每次裂纹+1（0→1→3）；2.12s 破壳；壳瓣外翻落地；duration 清空；3.1s 一次性 |
| `arcane-orb` | 奥术球 | `pixelfx:arcane/arcane-orb` | `code-fx:oblique/arcane-orb` | arcane | 2.4s | loop | 悬浮奥术球：烟紫玻璃/白热核心/涡流/两圈倾斜光环前后环绕 | 悬浮 z≥22；浮动>3；涡流整圈跨周期重合；光环分前后；2.4s |
| `portal` | 传送门 | `pixelfx:arcane/portal` | `code-fx:oblique/portal` | arcane | 2.4s | loop | 竖立裂隙：暗门心/摇晃亮边/纤维螺旋臂/光尘吸入/地面紫光 | 竖立门面不贴地；亮边摇晃；光尘半径单调减；2.4s |
| `rune-circle` | 符文法阵 | `pixelfx:arcane/rune-circle` | `code-fx:oblique/rune-circle` | arcane | 4s | loop | 地面符文法阵：同心环/24 符文追击光/反向方块/脉冲环/光尘 | 法阵在 ground 层；符文旋转；方块反向旋转；24 符文/半径 22；4s |
| `spell-charge` | 法术蓄能 | `pixelfx:arcane/spell-charge` | `code-fx:oblique/spell-charge` | arcane | 1.6s | loop | 手部蓄能：光尘旋入/光环塌缩/光球膨胀/电弧噼啪 | 蓄能点=手部挂点；光环半径递减；光尘半径递减；1.6s；方向敏感八方向≥6 种 |
| `time-stop` | 时间静止 | `pixelfx:arcane/time-stop` | `code-fx:oblique/time-stop` | arcane | 3.6s | once | 竖立钟面：弹开/指针减速→冻结褪色/裂开/碎片下坠 | 转速单调降到 0；冻结后角度不变；钟面从中心弹开；碎片 z 下坠；duration 清空；3.6s 一次性 |
| `holy-pillar` | 圣光柱 | `pixelfx:holy/holy-pillar` | `code-fx:oblique/holy-pillar` | holy | 3.5s | once | 高处圣光张开/光扇汇聚地面印记/脉动/光扇合拢 | 起手无圣光；1s 内张开；合拢；印记先燃后冷；地面印记在 ground 层；duration 清空；3.5s 一次性 |
| `sunburst` | 光耀日轮 | `pixelfx:holy/sunburst` | `code-fx:oblique/sunburst` | holy | 4s | loop | 白热核心/金色日冕/长短光刺旋转呼吸/光点外跑/尖端眨眼 | 光刺整圈跨周期重合且确实转动；光点向外跑；长/短刺交替；悬浮 z≈26；4s |
| `necro-skulls` | 死灵骷髅 | `pixelfx:shadow/necro-skulls` | `code-fx:oblique/necro-skulls` | shadow | 3s | loop | 冷绿鬼火/三颗骷髅倾斜轨道前后环绕/眼窝亮光/鬼烟拖尾 | 三颗骷髅；同刻分前后；悬浮 z>10；轨道跨周期闭合；3s |
| `void-orb` | 虚空之球 | `pixelfx:shadow/void-orb` | `code-fx:oblique/void-orb` | shadow | 3.2s | loop | 悬浮黑球：苍白边缘光爬行/暗紫漩涡/光尘吸入/边缘光线弯折 | 悬浮 z≈28；边缘光爬行；光尘半径递减；3.2s |
| `healing-bloom` | 治愈之花 | `pixelfx:nature/healing-bloom` | `code-fx:oblique/healing-bloom` | nature | 3.3s | once | 嫩芽破土/茎升起/花苞鼓起/绽开金色花心/花瓣逐片飘走 | 茎升起后保持；1.55s 后绽开；绽放光晕；花瓣逐片飘走（最多 6）；duration 清空；3.3s 一次性 |
| `tornado` | 龙卷风 | `pixelfx:nature/tornado` | `code-fx:oblique/tornado` | nature | 2s | loop | 蛇形风柱：贴地窄顶部外翻/风带螺旋/树叶碎屑前后飞旋/尘土/顶部闪电 | 半径递增；中轴蛇行；碎屑分前后；顶部闪电峰值>0.5；2s |

## 4. 通用验收（每条样板都跑）

- **接口/契约**：必填字段、`loop` 与上游一致、keyframes ≥4 且递增、debug 遥测钩子、item `layer` 合法、场景宿主 `buildPlan/renderPlan` 通过。
- **可确定性跳帧**：同 seed 复现；0.2→1.7→0.2 倒序跳帧与顺序完全一致；换 seed 改变随机细节。
- **八方向**：全部可渲染非空；方向敏感（`water-jet`、`frost-breath`、`jetpack`、`spell-charge`）≥6 种不同帧，固定世界/自身轴向效果八方向效果图完全一致。
- **整数像素**：所有 `fillRect` 落在整数设计像素（`nonIntegerFills === 0`）。
- **生命周期**：循环样板跨两个周期效果轨迹哈希严格相等、边界帧连续、每帧非空；一次性样板 `duration-ε` 有内容、`duration` 与 `duration+1.5s` 返回 `[]`。
- **原版对照**：vendored pixelfx 原版播放器 `ready/render/seek 可复现/dispose`，横版原版 duration 与本条一致。
- **性能**：单帧 `frameAt`+宿主渲染 < 45ms（实测全部远低于上限；整套 37 条 1503 断言 ~10s）。

## 5. 原版对照 vendor 追加（PROVENANCE.md 需追加；逐字节等于上游 `5294518c`）

集成会话请把下表追加到 `work/oblique/samples/vendor/pixelfx/PROVENANCE.md` 的 Files 表末尾或新增 "Grow-G3 additions" 小节；验证命令：
`git -C references/pixelfx show 5294518ce7c72e48b6100a744596e0acf57f2826:<upstream path> | sha256sum`。

| file | upstream path | blob bytes | SHA-256 (16) |
|---|---|---:|---|
| `src/fx/fire/brazier.js` | `src/fx/fire/brazier.js` | 5498 | `8f2fc814817b2750` |
| `src/fx/fire/candle.js` | `src/fx/fire/candle.js` | 5847 | `267fb6c01137a704` |
| `src/fx/fire/torch.js` | `src/fx/fire/torch.js` | 3661 | `68050786ef0cbb9d` |
| `src/fx/fire/spirit-flame.js` | `src/fx/fire/spirit-flame.js` | 5240 | `fdf670cb1baeb7da` |
| `src/fx/fire/fire-tornado.js` | `src/fx/fire/fire-tornado.js` | 6175 | `679f2a0231fffa35` |
| `src/fx/fire/flame-pillar.js` | `src/fx/fire/flame-pillar.js` | 11582 | `348910dcff7d5f69` |
| `src/fx/water/bubbles.js` | `src/fx/water/bubbles.js` | 7021 | `09c394ca41163cea` |
| `src/fx/water/drip.js` | `src/fx/water/drip.js` | 6042 | `b024a58d39ddcd66` |
| `src/fx/water/fountain.js` | `src/fx/water/fountain.js` | 8426 | `6df76a2b9a99c4d1` |
| `src/fx/water/geyser.js` | `src/fx/water/geyser.js` | 14844 | `6d72bef805689b54` |
| `src/fx/water/water-jet.js` | `src/fx/water/water-jet.js` | 4643 | `63dbf2653cbb23eb` |
| `src/fx/water/water-orb.js` | `src/fx/water/water-orb.js` | 5864 | `945e1a40366a3462` |
| `src/fx/ice/frost-breath.js` | `src/fx/ice/frost-breath.js` | 6119 | `3d9ef4563c1c8619` |
| `src/fx/ice/ice-crystal.js` | `src/fx/ice/ice-crystal.js` | 6525 | `8872044281a9ed31` |
| `src/fx/ice/icicle-fall.js` | `src/fx/ice/icicle-fall.js` | 12419 | `948d0632ac7e712c` |
| `src/fx/lightning/ball-lightning.js` | `src/fx/lightning/ball-lightning.js` | 4393 | `559d1766a4833cec` |
| `src/fx/lightning/plasma-ball.js` | `src/fx/lightning/plasma-ball.js` | 6030 | `f2f0a3f5f3964cf9` |
| `src/fx/lightning/spark-arc.js` | `src/fx/lightning/spark-arc.js` | 5836 | `5e904fe8138dc30c` |
| `src/fx/lightning/tesla-coil.js` | `src/fx/lightning/tesla-coil.js` | 10977 | `e75d420615852a7d` |
| `src/fx/scifi/energy-core.js` | `src/fx/scifi/energy-core.js` | 9725 | `536a7c7cd3b4a529` |
| `src/fx/scifi/hologram.js` | `src/fx/scifi/hologram.js` | 7036 | `6f7e5ab05283ed71` |
| `src/fx/scifi/jetpack.js` | `src/fx/scifi/jetpack.js` | 5782 | `ce19a44397a98063` |
| `src/fx/scifi/scanner.js` | `src/fx/scifi/scanner.js` | 6930 | `8be1f1a0fdae4660` |
| `src/fx/scifi/teleporter-pad.js` | `src/fx/scifi/teleporter-pad.js` | 5606 | `7f89e54e36f192a9` |
| `src/fx/scifi/tractor-beam.js` | `src/fx/scifi/tractor-beam.js` | 12125 | `1a63f3f3178c6325` |
| `src/fx/spawn/egg-hatch.js` | `src/fx/spawn/egg-hatch.js` | 15875 | `d01d5f88fa7ae46c` |
| `src/fx/arcane/arcane-orb.js` | `src/fx/arcane/arcane-orb.js` | 5952 | `22e7651d13482d95` |
| `src/fx/arcane/portal.js` | `src/fx/arcane/portal.js` | 8931 | `e623a552ef6441bc` |
| `src/fx/arcane/rune-circle.js` | `src/fx/arcane/rune-circle.js` | 5245 | `30ba86abbcc1e2bb` |
| `src/fx/arcane/time-stop.js` | `src/fx/arcane/time-stop.js` | 10350 | `9321448d81549eb5` |
| `src/fx/holy/holy-pillar.js` | `src/fx/holy/holy-pillar.js` | 10792 | `d65de3c0a32bf6c0` |
| `src/fx/holy/sunburst.js` | `src/fx/holy/sunburst.js` | 3497 | `64c28225db3b858a` |
| `src/fx/shadow/necro-skulls.js` | `src/fx/shadow/necro-skulls.js` | 5121 | `5798304bd71979ca` |
| `src/fx/shadow/void-orb.js` | `src/fx/shadow/void-orb.js` | 9180 | `db92a6c6bf55654b` |
| `src/fx/nature/healing-bloom.js` | `src/fx/nature/healing-bloom.js` | 10106 | `ae8d43690d723de9` |
| `src/fx/nature/tornado.js` | `src/fx/nature/tornado.js` | 9496 | `3c001cf25bc81fa5` |

> 36 个新增文件全部为 upstream blob 原样写入（LF），`work/tmp/vendor-g3.mjs` 逐文件对比过 `git show` 字节；7 个既有 vendor 文件与上游一致未改动。`PROVENANCE.md` 本身属于共享文件，本线未改。

## 6. 画廊登记信息（集成会话接线用）

### 6.1 `work/oblique/samples/index.mjs`

在 batch-1 的 `import * as rain from "./fx/rain.mjs";` 之后加：

```js
// ---- grow-G3（dispatch G3，37 条竖立道具/光束）----
import * as brazierG3 from "./fx/brazier.mjs";
import * as candleG3 from "./fx/candle.mjs";
import * as torchG3 from "./fx/torch.mjs";
import * as spiritFlameG3 from "./fx/spirit-flame.mjs";
import * as fireTornadoG3 from "./fx/fire-tornado.mjs";
import * as flamePillarG3 from "./fx/flame-pillar.mjs";
import * as bubblesG3 from "./fx/bubbles.mjs";
import * as dripG3 from "./fx/drip.mjs";
import * as fountainG3 from "./fx/fountain.mjs";
import * as geyserG3 from "./fx/geyser.mjs";
import * as waterJetG3 from "./fx/water-jet.mjs";
import * as waterOrbG3 from "./fx/water-orb.mjs";
import * as frostBreathG3 from "./fx/frost-breath.mjs";
import * as iceCrystalG3 from "./fx/ice-crystal.mjs";
import * as icicleFallG3 from "./fx/icicle-fall.mjs";
import * as ballLightningG3 from "./fx/ball-lightning.mjs";
import * as plasmaBallG3 from "./fx/plasma-ball.mjs";
import * as sparkArcG3 from "./fx/spark-arc.mjs";
import * as teslaCoilG3 from "./fx/tesla-coil.mjs";
import * as energyCoreG3 from "./fx/energy-core.mjs";
import * as hologramG3 from "./fx/hologram.mjs";
import * as jetpackG3 from "./fx/jetpack.mjs";
import * as scannerG3 from "./fx/scanner.mjs";
import * as teleporterPadG3 from "./fx/teleporter-pad.mjs";
import * as tractorBeamG3 from "./fx/tractor-beam.mjs";
import * as eggHatchG3 from "./fx/egg-hatch.mjs";
import * as arcaneOrbG3 from "./fx/arcane-orb.mjs";
import * as portalG3 from "./fx/portal.mjs";
import * as runeCircleG3 from "./fx/rune-circle.mjs";
import * as spellChargeG3 from "./fx/spell-charge.mjs";
import * as timeStopG3 from "./fx/time-stop.mjs";
import * as holyPillarG3 from "./fx/holy-pillar.mjs";
import * as sunburstG3 from "./fx/sunburst.mjs";
import * as necroSkullsG3 from "./fx/necro-skulls.mjs";
import * as voidOrbG3 from "./fx/void-orb.mjs";
import * as healingBloomG3 from "./fx/healing-bloom.mjs";
import * as tornadoG3 from "./fx/tornado.mjs";
```

并在 `samples` 数组 `rain,` 之后加：

```js
  // grow-G3
  brazierG3,
  candleG3,
  torchG3,
  spiritFlameG3,
  fireTornadoG3,
  flamePillarG3,
  bubblesG3,
  dripG3,
  fountainG3,
  geyserG3,
  waterJetG3,
  waterOrbG3,
  frostBreathG3,
  iceCrystalG3,
  icicleFallG3,
  ballLightningG3,
  plasmaBallG3,
  sparkArcG3,
  teslaCoilG3,
  energyCoreG3,
  hologramG3,
  jetpackG3,
  scannerG3,
  teleporterPadG3,
  tractorBeamG3,
  eggHatchG3,
  arcaneOrbG3,
  portalG3,
  runeCircleG3,
  spellChargeG3,
  timeStopG3,
  holyPillarG3,
  sunburstG3,
  necroSkullsG3,
  voidOrbG3,
  healingBloomG3,
  tornadoG3,
```

### 6.2 `gallery/sources/oblique.mjs`

在 `entries` 数组末尾（batch-1 的 rain 条目之后）加 **37 条**（`uid = code-fx:oblique/<sampleId>` 自动派生；`referenceEffectId` 由样板导出）：

```js
  Object.freeze({
    sampleId: "brazier",
    category: "fire",
    tags: Object.freeze(["oblique", "fixed-camera", "pixel", "fire", "elemental"]),
    aliases: Object.freeze(["斜俯视", "固定镜头斜俯视", "oblique"]),
  }),
  Object.freeze({
    sampleId: "candle",
    category: "fire",
    tags: Object.freeze(["oblique", "fixed-camera", "pixel", "fire", "elemental"]),
    aliases: Object.freeze(["斜俯视", "固定镜头斜俯视", "oblique"]),
  }),
  Object.freeze({
    sampleId: "torch",
    category: "fire",
    tags: Object.freeze(["oblique", "fixed-camera", "pixel", "fire", "elemental"]),
    aliases: Object.freeze(["斜俯视", "固定镜头斜俯视", "oblique"]),
  }),
  Object.freeze({
    sampleId: "spirit-flame",
    category: "fire",
    tags: Object.freeze(["oblique", "fixed-camera", "pixel", "fire", "elemental"]),
    aliases: Object.freeze(["斜俯视", "固定镜头斜俯视", "oblique"]),
  }),
  Object.freeze({
    sampleId: "fire-tornado",
    category: "fire",
    tags: Object.freeze(["oblique", "fixed-camera", "pixel", "fire", "elemental"]),
    aliases: Object.freeze(["斜俯视", "固定镜头斜俯视", "oblique"]),
  }),
  Object.freeze({
    sampleId: "flame-pillar",
    category: "fire",
    tags: Object.freeze(["oblique", "fixed-camera", "pixel", "fire", "elemental"]),
    aliases: Object.freeze(["斜俯视", "固定镜头斜俯视", "oblique"]),
  }),
  Object.freeze({
    sampleId: "bubbles",
    category: "water",
    tags: Object.freeze(["oblique", "fixed-camera", "pixel", "water", "elemental"]),
    aliases: Object.freeze(["斜俯视", "固定镜头斜俯视", "oblique"]),
  }),
  Object.freeze({
    sampleId: "drip",
    category: "water",
    tags: Object.freeze(["oblique", "fixed-camera", "pixel", "water", "elemental"]),
    aliases: Object.freeze(["斜俯视", "固定镜头斜俯视", "oblique"]),
  }),
  Object.freeze({
    sampleId: "fountain",
    category: "water",
    tags: Object.freeze(["oblique", "fixed-camera", "pixel", "water", "elemental"]),
    aliases: Object.freeze(["斜俯视", "固定镜头斜俯视", "oblique"]),
  }),
  Object.freeze({
    sampleId: "geyser",
    category: "water",
    tags: Object.freeze(["oblique", "fixed-camera", "pixel", "water", "elemental"]),
    aliases: Object.freeze(["斜俯视", "固定镜头斜俯视", "oblique"]),
  }),
  Object.freeze({
    sampleId: "water-jet",
    category: "water",
    tags: Object.freeze(["oblique", "fixed-camera", "pixel", "water", "elemental"]),
    aliases: Object.freeze(["斜俯视", "固定镜头斜俯视", "oblique"]),
  }),
  Object.freeze({
    sampleId: "water-orb",
    category: "water",
    tags: Object.freeze(["oblique", "fixed-camera", "pixel", "water", "elemental"]),
    aliases: Object.freeze(["斜俯视", "固定镜头斜俯视", "oblique"]),
  }),
  Object.freeze({
    sampleId: "frost-breath",
    category: "ice",
    tags: Object.freeze(["oblique", "fixed-camera", "pixel", "ice", "elemental"]),
    aliases: Object.freeze(["斜俯视", "固定镜头斜俯视", "oblique"]),
  }),
  Object.freeze({
    sampleId: "ice-crystal",
    category: "ice",
    tags: Object.freeze(["oblique", "fixed-camera", "pixel", "ice", "elemental"]),
    aliases: Object.freeze(["斜俯视", "固定镜头斜俯视", "oblique"]),
  }),
  Object.freeze({
    sampleId: "icicle-fall",
    category: "ice",
    tags: Object.freeze(["oblique", "fixed-camera", "pixel", "ice", "elemental"]),
    aliases: Object.freeze(["斜俯视", "固定镜头斜俯视", "oblique"]),
  }),
  Object.freeze({
    sampleId: "ball-lightning",
    category: "lightning",
    tags: Object.freeze(["oblique", "fixed-camera", "pixel", "lightning", "elemental"]),
    aliases: Object.freeze(["斜俯视", "固定镜头斜俯视", "oblique"]),
  }),
  Object.freeze({
    sampleId: "plasma-ball",
    category: "lightning",
    tags: Object.freeze(["oblique", "fixed-camera", "pixel", "lightning", "elemental"]),
    aliases: Object.freeze(["斜俯视", "固定镜头斜俯视", "oblique"]),
  }),
  Object.freeze({
    sampleId: "spark-arc",
    category: "lightning",
    tags: Object.freeze(["oblique", "fixed-camera", "pixel", "lightning", "elemental"]),
    aliases: Object.freeze(["斜俯视", "固定镜头斜俯视", "oblique"]),
  }),
  Object.freeze({
    sampleId: "tesla-coil",
    category: "lightning",
    tags: Object.freeze(["oblique", "fixed-camera", "pixel", "lightning", "elemental"]),
    aliases: Object.freeze(["斜俯视", "固定镜头斜俯视", "oblique"]),
  }),
  Object.freeze({
    sampleId: "energy-core",
    category: "scifi",
    tags: Object.freeze(["oblique", "fixed-camera", "pixel", "scifi", "elemental"]),
    aliases: Object.freeze(["斜俯视", "固定镜头斜俯视", "oblique"]),
  }),
  Object.freeze({
    sampleId: "hologram",
    category: "scifi",
    tags: Object.freeze(["oblique", "fixed-camera", "pixel", "scifi", "elemental"]),
    aliases: Object.freeze(["斜俯视", "固定镜头斜俯视", "oblique"]),
  }),
  Object.freeze({
    sampleId: "jetpack",
    category: "scifi",
    tags: Object.freeze(["oblique", "fixed-camera", "pixel", "scifi", "elemental"]),
    aliases: Object.freeze(["斜俯视", "固定镜头斜俯视", "oblique"]),
  }),
  Object.freeze({
    sampleId: "scanner",
    category: "scifi",
    tags: Object.freeze(["oblique", "fixed-camera", "pixel", "scifi", "elemental"]),
    aliases: Object.freeze(["斜俯视", "固定镜头斜俯视", "oblique"]),
  }),
  Object.freeze({
    sampleId: "teleporter-pad",
    category: "scifi",
    tags: Object.freeze(["oblique", "fixed-camera", "pixel", "scifi", "elemental"]),
    aliases: Object.freeze(["斜俯视", "固定镜头斜俯视", "oblique"]),
  }),
  Object.freeze({
    sampleId: "tractor-beam",
    category: "scifi",
    tags: Object.freeze(["oblique", "fixed-camera", "pixel", "scifi", "elemental"]),
    aliases: Object.freeze(["斜俯视", "固定镜头斜俯视", "oblique"]),
  }),
  Object.freeze({
    sampleId: "egg-hatch",
    category: "spawn",
    tags: Object.freeze(["oblique", "fixed-camera", "pixel", "spawn", "elemental"]),
    aliases: Object.freeze(["斜俯视", "固定镜头斜俯视", "oblique"]),
  }),
  Object.freeze({
    sampleId: "arcane-orb",
    category: "arcane",
    tags: Object.freeze(["oblique", "fixed-camera", "pixel", "arcane", "elemental"]),
    aliases: Object.freeze(["斜俯视", "固定镜头斜俯视", "oblique"]),
  }),
  Object.freeze({
    sampleId: "portal",
    category: "arcane",
    tags: Object.freeze(["oblique", "fixed-camera", "pixel", "arcane", "elemental"]),
    aliases: Object.freeze(["斜俯视", "固定镜头斜俯视", "oblique"]),
  }),
  Object.freeze({
    sampleId: "rune-circle",
    category: "arcane",
    tags: Object.freeze(["oblique", "fixed-camera", "pixel", "arcane", "elemental"]),
    aliases: Object.freeze(["斜俯视", "固定镜头斜俯视", "oblique"]),
  }),
  Object.freeze({
    sampleId: "spell-charge",
    category: "arcane",
    tags: Object.freeze(["oblique", "fixed-camera", "pixel", "arcane", "elemental"]),
    aliases: Object.freeze(["斜俯视", "固定镜头斜俯视", "oblique"]),
  }),
  Object.freeze({
    sampleId: "time-stop",
    category: "arcane",
    tags: Object.freeze(["oblique", "fixed-camera", "pixel", "arcane", "elemental"]),
    aliases: Object.freeze(["斜俯视", "固定镜头斜俯视", "oblique"]),
  }),
  Object.freeze({
    sampleId: "holy-pillar",
    category: "holy",
    tags: Object.freeze(["oblique", "fixed-camera", "pixel", "holy", "elemental"]),
    aliases: Object.freeze(["斜俯视", "固定镜头斜俯视", "oblique"]),
  }),
  Object.freeze({
    sampleId: "sunburst",
    category: "holy",
    tags: Object.freeze(["oblique", "fixed-camera", "pixel", "holy", "elemental"]),
    aliases: Object.freeze(["斜俯视", "固定镜头斜俯视", "oblique"]),
  }),
  Object.freeze({
    sampleId: "necro-skulls",
    category: "shadow",
    tags: Object.freeze(["oblique", "fixed-camera", "pixel", "shadow", "elemental"]),
    aliases: Object.freeze(["斜俯视", "固定镜头斜俯视", "oblique"]),
  }),
  Object.freeze({
    sampleId: "void-orb",
    category: "shadow",
    tags: Object.freeze(["oblique", "fixed-camera", "pixel", "shadow", "elemental"]),
    aliases: Object.freeze(["斜俯视", "固定镜头斜俯视", "oblique"]),
  }),
  Object.freeze({
    sampleId: "healing-bloom",
    category: "nature",
    tags: Object.freeze(["oblique", "fixed-camera", "pixel", "nature", "elemental"]),
    aliases: Object.freeze(["斜俯视", "固定镜头斜俯视", "oblique"]),
  }),
  Object.freeze({
    sampleId: "tornado",
    category: "nature",
    tags: Object.freeze(["oblique", "fixed-camera", "pixel", "nature", "elemental"]),
    aliases: Object.freeze(["斜俯视", "固定镜头斜俯视", "oblique"]),
  }),
```

建议 tags 统一含 `oblique/fixed-camera/pixel/<category>`；可按内容追加 `loop`（30 条循环样板）与 `elemental`。aliases 已含「斜俯视」。

### 6.3 `gallery/coverage/animation-coverage.json`

集成构建会按新登记 UID 生成 additions（37 条，全部 `preview: live`、`perspective: oblique`、`referenceEffectId` 指回上游横版可播条目）；基线 1,751 条不得改写。当前总数以构建 `manifest.counts.total` 为准（应 +37）。

## 7. 集成前已验证的接线探针（无 esbuild 环境）

本工作树没有 `node_modules/esbuild`（`gallery/build.mjs` 依赖），因此**没有**在本线执行正式构建（按分工由集成会话统一构建）。替代验证：临时把 37 条接线进 `samples/index.mjs` + `gallery/sources/oblique.mjs`，运行 `work/tmp/probe-integration.mjs`，结果全绿：

```text
ok effect-coverage: 源文件扫描无错误 (0)
ok 37 条 G3 源文件全部被扫描发现 (missing: none)
ok 37 条 G3 源文件 kind=oblique (wrong: none)
ok 注册表包含 37 条 G3 entries (实际 37, 总 entries 60)
ok 注册表 UID 唯一 (60/60)
ok 注册表总数 60 = 现有 23 + G3 37
ok 37 条注册条目都对应到 kind=oblique 源文件 (37/37)
ok samples 注册表共 60 条 (实际 60)
ok 37 条样板接口完整 (37/37)
ok 37 条 referenceEffectId 都能解析到可播横版原版卡片 (unresolved: none)
INTEGRATION PROBE OK
```

> 探针期间对共享文件的两处临时改动已 `git checkout --` 回滚；本线工作树当前 diff 只含 §2 中本线文件。

## 8. 集成会话验收清单

1. 按 §6 接线 `index.mjs` 与 `gallery/sources/oblique.mjs`，追加 §5 的 PROVENANCE 行；
2. `node work/oblique/samples/test/grow-g3.test.mjs`（应 1503 checks / 0 failures）；
3. `node work/oblique/samples/test.mjs`、`node work/oblique/scene/test.mjs`、`node work/verify-core-node.mjs` 回归；
4. `node gallery/build.mjs`（需先装依赖）→ 必须通过 5b 交付覆盖门禁并生成 `gallery/index.html`/`manifest.json`/coverage additions；
5. `node gallery/test/effect-coverage.test.mjs`（10 checks）、`node gallery/test/offline-media.test.mjs`、`node gallery/tools/audit-coverage.mjs --check`；
6. 浏览器验收（file:// + HTTP 子路径）：23→60 条 oblique 卡片逐条播放；重点看四条方向敏感（water-jet/frost-breath/jetpack/spell-charge）八方向、一次性 7 条（fire/flame-pillar、water/geyser、ice/icicle-fall、spawn/egg-hatch、arcane/time-stop、holy/holy-pillar、nature/healing-bloom）结束清理、屏幕 HUD `scifi/scanner` 的原生尺寸与锚点；
7. 提交/推送与画廊产物同提交（AGENTS.md §1/§6）。

## 9. 本线实现备注（供集成/验收参考）

- **固定道具锚点**：所有 prop 类样板用 `caster.feet(t=0)+常量偏移`（`propSite`），只查询 t=0，施法者移动/换朝向不带动道具；对应断言在各条专项里。
- **方向敏感 vs 固定世界**：`water-jet/frost-breath/jetpack/spell-charge` 用手部挂点的循环本地时刻（`loopClock(t).time`）保证接缝严格；其余按固定世界点或自身轴向，八方向效果图必须完全一致。
- **循环量化**：所有循环样板 `loopClock` 把时间量化到 1ms 再对 duration 取模，跨周期哈希严格相等；一次性样板 `onceClock` 在 `t >= duration` 返回 null → `frameAt` 返回 `[]`。
- **斜俯视重建口径**：地面形状一律逐点投影（`groundDisc/groundRing/runeCircle`），高度内容用世界 z 行（火焰/水柱/光柱/风柱），屏幕内容（scanner HUD、时间钟面、全息/水晶 billboard）才走 `layer:"screen"` 或屏幕面绘制；地面/世界/屏幕三层归属见各条 `plan.counts` 断言。
- **已知取舍**（不阻塞验收）：
  - `bubbles` 用「世界 z 上的水面环”表达水面（固定俯视下水面就是地面平面，原版水下体积 NEW-1 未落地，本线按矩阵约定在陆地上读作气泡泉）；
  - `jetpack` 双喷口按设计贴在施法者背后（relativeOrder -1），俯视下会被角色遮住大半，已通过外扩喷口/地面火光保留可读性；
  - `scanner` 的 HUD 文字用仓库自带 3x5 像素字（MIT 署名已在 NOTICE/README）；
  - `ice-crystal` 每循环整数整圈（而非原版 1/6 圈）以保证 3s 接缝位级严格。
