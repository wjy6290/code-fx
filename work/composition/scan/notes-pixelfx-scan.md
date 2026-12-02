# Pixelfx 全量特效构成扫描与证据（pixelfx-scan）

调查对象：`references/pixelfx`（上游 patch-gg/pixelfx 固定 checkout，commit `5294518ce7c72e48b6100a744596e0acf57f2826`）。
数据契约：`work/composition/schema/CONTRACT.md`（§1 分类 / §3 资产 / §4 项目 / §5 depth）。

## 0. 本轮返工摘要（内部拆层漏判修正）

原脚本只用「drawBack 后层」和「发射器实例数 ≥2」两个判据，漏掉了**同一绘制入口内部的时序阶段**。本轮在默认规则中增加第 3 条判据（可辨识阶段，≥3 判 layered），逐条复核了改造前 54 条 `overall`，结果：

| 分类 | 上一版 | 本版 | 变化 |
|---|---|---|---|
| `choreographed` | 12 | **12** | 不变（moves multi 8 / single 4） |
| `layered` | 178 | **184** | +6 = drawBack 层 149 + 仅多发射器 29 + **新增阶段判据 6** |
| `overall` | 54 | **48** | −6（5 条规则改判 + 1 条人工补判；另 5 条规则候选被人工回退） |
| `unverified` | 0 | **0** | 不变 |

6 条改判 layered：`scifi/scanner`（5 阶段）、`transitions/crt-off`（6 阶段）、`projectiles/muzzle-smg`（6 阶段）为点名项；`impacts/impact-frame`（3 阶段帧阶梯）、`projectiles/muzzle-shotgun`（3 个时间窗）由默认规则判定；`projectiles/muzzle-pistol` 因 `Smoke` 粒子系统不在 emitter 口径内被规则漏判，人工补判。
5 条规则候选被回退 `overall`：`pickups/collect-burst`、`explosions/cartoon-pow`、`lightning/spark-arc`、`scifi/glitch`、`critters/bird`（理由逐条写在 `overrides-pixelfx.json`，见 §6）。
其余结构字段口径不变：act 73、loop 108、pure/sim 112/132、drawBack export 66 + create-return 83 = 149（运行时 161）、emitters 分布 `{"0":124,"1":11,"2":68,"3":36,"4":5}`。

## 1. 交付物与命令

| 文件 | 说明 |
|---|---|
| `work/composition/scan/scan-pixelfx.mjs` | 零依赖 Node 扫描脚本；默认 = 静态扫描 + **新增内部阶段判据** + 逐条动态导入/出帧探针 + 4 个运行时样本；`--check` 重新生成并与磁盘 JSON 比对（不一致 exit 1） |
| `work/composition/data/pixelfx-assets.json` | 244 条资产（CONTRACT §3；features 额外带合并方要求的 `drawBackStyle` 与新增的 `stages`/`stageEvidence`） |
| `work/composition/data/pixelfx-project.json` | 项目记录（CONTRACT §4） |
| `work/composition/scan/overrides-pixelfx.json` | 71 条人工复核覆盖（12 moves + 基线 54 条 overall 逐条 + 5 条既有对照），记录 `depth`/`category`/`review`/`reviewLines`（必要时 `stages`/`stageEvidence`） |
| `work/tmp/pixelfx-scan/*.png`、`fireball-throw-probe.json`、`runtime-summary.json`、`review-table.md` | 运行时验证产物（临时目录，已 gitignore） |

实际跑过的命令（Node v25.8.1，Windows）：

```text
node work/composition/scan/scan-pixelfx.mjs            # 生成 + 自检，退出码 0
node work/composition/scan/scan-pixelfx.mjs --check    # 再生成并与磁盘比对：exit 0（数据可复现）
```

`--check` 全流程（含静态解析 + 动态导入 + 4 个样本出帧 + PNG 编码）本机约 **11–14 s**；其中枚举 + 静态解析（含阶段判据）约 0.6 s，其余是动态导入与出帧。

## 2. 枚举复核（244）

- `src/fx/index.js` 的 `effects` 映射解析出 **244** 个 id；对 `src/fx/<分类>/<名字>.js` 目录扫描同样得 **244** 个（排除 `_lib.js`；`index.js`/`categories.js` 不是特效），两个集合**完全一致**。21 个分类。
- commit 校验：实际 `git -C references/pixelfx rev-parse HEAD` = `5294518ce7c72e48b6100a744596e0acf57f2826`，与交接 SHA 一致。
- 244 条全部可被动态 `import` 并通过 `createFx` 实例化、`update+draw(back/front)` 出帧；`standalonePlayable` 全为 `true`（无 `unverified` 条目）。

## 3. 分类结果（实际计数）

| category | 数量 | 说明 |
|---|---|---|
| `choreographed` | **12** | 全部是 `moves/*`，全部调用 `chain([...])`；multi **8** / single **4**（共 31 个 cue，涉及 21 个不同子件模块） |
| `layered` | **184** | drawBack 层 149（其中 80 个还同时有 ≥2 发射器）+ 仅多发射器 29 + **新增阶段判据 6** |
| `overall` | **48** | 单入口、无 drawBack、发射器实例 <2 且阶段数 <3（改造前 54 条，本轮 6 条改判 layered） |
| `unverified` | **0** | 全部有条目/运行证据 |

depth：`source` **71**（12 moves + 基线 54 条 overall 逐条复核 + 5 条既有对照）、`batch` **173**、`sample` 0。
形态：pure **112** / sim **132**。loop:true **108**。act 导出 **73**。actor（均为 2）**73**，其余 171 无 actor。
`features.stages`（新增）分布：

```text
1:187  3:36  4:13  5:4  6:4        # 57 条检出 ≥3 个内部阶段：其中 6 条阶段判据 layered，
                                   # 其余 51 条本已因 drawBack/多发射器属 layered（分类不变，仅补证据）
```

features.emitters 分布（构造点计数，`new Particles/Bits/Lights/Blazes`，**口径未变**）：

```text
0:124  1:11  2:68  3:36  4:5        # 共 275 个构造点 = Particles 126 + Lights 107 + Bits 38 + Blazes 4
```

drawPasses（纯函数 = draw[+drawBack]；模拟型 = update+draw[+drawBack]）：`1:46  2:103  3:95`。
additiveLight（运行时真实观察 light buffer 是否被写入）：**243** 个 true；唯一 false 是 `impacts/impact-frame`（只写 color 缓冲做白/黑帧冲击，符合源码）。

## 4. 与 docs/01 基线、lead 独立复核的对照

| 项 | docs/01 基线 | 本次实测 | 结论 |
|---|---|---|---|
| 特效总数 | 244 | 244 | ✓ |
| moves 调用 chain() | 12 | 12（均为 `export const create = chain([...])`；pistol-shots 的 cue 参数由 `SHOTS.flatMap` 展开为 9 条） | ✓ |
| moves multi/single | 8 / 4 | 8 / 4 | ✓ |
| `export const act` | 73 | 73 | ✓ |
| loop:true | 108 | 108 | ✓ |
| 纯函数 / 模拟型 | 112 / 132 | 112 / 132（`export function draw` 112；`export function create` 120 + moves 的 `export const create = chain` 12） | ✓ |
| drawBack | 66 | **模块自带 149 = 66 export + 83 create-return**；加 12 个 moves 由 `chain()` 转发 → 运行时 161 | ✗ 口径差异，见下（与上一版一致，未变） |
| emitter 分布 | — | 0:124/1:11/2:68/3:36/4:5 | 与 lead 独立复核一致（口径未变） |
| category 分布 | docs/01 未给 | overall 48 / layered 184 / choreographed 12 | 本版相对上一版仅分类变化（新增阶段判据），其余项逐项不变 |

**drawBack 66/149 差异来源**（重要，未变）：docs/01 的 66 只数了顶层 `export function drawBack`，即纯函数型特效；
另有 **83 个模拟型特效把 `drawBack(p)` 写在 `create()` 返回对象上**（例如 `ice/frost-nova` L187、`explosions/barrel-explosion` L133），
运行时同样由 `createFx.draw()` 调用，docs/01 漏计。识别时不能只用 `grep drawBack`（会把 `blazes.drawBack(p)` 这类调用点也算进去）：
本脚本要求 `export function|const drawBack` 或**行首（允许缩进）`drawBack(` / `drawBack:`**，排除 `xxx.drawBack(` 调用。
244 条中另有 83 条确实没有后层（drawBackStyle=null）。`features.drawBackStyle` 取值为
`export` 66 / `create-return` 83 / `chain` 12（moves，`src/core/chain.js` L37-38 把子件 drawBack 转发到同一 `draw(each,"back")`）/ null 83。

## 5. 基线 54 条 overall 复核表

改造前 `category=overall` 的 54 条逐条重读源码后的结论（行号以 `references/pixelfx` checkout 为准；机器记录见 `overrides-pixelfx.json` 的 `category`/`review`/`reviewLines`）：

| 特效 id | 旧 category | 新 category | 依据（行号 / 理由） |
|---|---|---|---|
| `fire/brazier` | overall | overall | L86-113：基线 54 条复核：纯函数 draw(L86-113) 单入口，火焰/烟/火星/落烬由 _lib.burn()（L94-101）与 looped()（L103-112）连续发射，无独立时间窗阶段、无 drawBack、0 发射器 → 维持 overall |
| `fire/campfire` | overall | overall | L97-186：基线 54 条复核：纯函数 draw(L97-186) 单入口，火舌/烟/火星/余烬都是 looped() 在同一火堆上的持续发射（L122-175），窗口只属于粒子生命周期而非绘制阶段；0 发射器、无 drawBack → overall |
| `fire/candle` | overall | overall | L75-119：基线 54 条复核：纯函数 draw(L75-119) 单入口；蜡油滴落 L90-95 是同一蜡烛视觉的周期子动画（swell/slide/set），不构成内部阶段；无 drawBack、0 发射器 → overall |
| `fire/fire-breath` | overall | overall | L30-99：基线 54 条复核：纯函数 draw(L30-99) 单入口，火舌/烟/火星由 looped() 连续发射，无阶段守卫、无 drawBack、0 发射器 → overall |
| `fire/fire-tornado` | overall | overall | L25-102：基线 54 条复核：纯函数 draw(L25-102) 单入口，漏斗/环火/烟/余烬在同一处连续计算（embers/ring 为前后 z 分层但同属一个程序化系统），无阶段窗口、0 发射器 → overall |
| `fire/fireball` | overall | overall | L48-107：基线 54 条复核：纯函数 draw(L48-107) 单入口，火焰/烟/火星全部由 looped() 在 draw 内按粒子生命周期连续计算（L58-100），没有阶段窗口，无发射器实例、无 drawBack → 维持 overall |
| `fire/flamethrower` | overall | overall | L33-128：基线 54 条复核：纯函数 draw(L33-128) 单入口，喷流/烟/火星连续计算；L119-122 的 COUGH 是一处周期性喷溅子动画，不是可分层阶段；0 发射器、无 drawBack → overall |
| `fire/spirit-flame` | overall | overall | L41-87：基线 54 条复核：纯函数 draw(L41-87) 单入口，鬼火主体/烟/冷火星由 looped() 连续计算；无阶段窗口、无 drawBack、0 发射器 → overall |
| `fire/torch` | overall | overall | L80-90：基线 54 条复核：draw(L80-90) 单入口，火焰本体由 _lib.burn()（L86-90）在 draw 内连续计算，烟/余烬为持续发射系统；无时间窗阶段、无 drawBack、发射器构造点 0 → 维持 overall |
| `explosions/cartoon-pow` | overall | overall | L47-95：基线 54 条复核（规则候选阶段 3，人工回退 overall）：create(L19-96) 单入口，L52 星星主体（缩放缓动 L50 的出现/回弹/缩没）、L70 action lines、L76 impact ring、L78-92 字母逐个落下、L94 sparkle 是同一 POW 爆发体内互相重叠的并发构件（窗口集中在 0.05-0.37s），不是先后可分的内部阶段；仅 1 个 Particles、无 drawBack → overall |
| `water/water-jet` | overall | overall | L26-79：基线 54 条复核：纯函数 draw(L26-79) 单入口，水柱/水花/雾由 cycle 与逐像素计算连续生成，无阶段守卫、无 drawBack、0 发射器 → overall |
| `water/whirlpool` | overall | overall | L33-85：基线 54 条复核：纯函数 draw(L33-85) 单入口，涡流着色 + 两条 cycle 泡沫流是同一连续系统；无独立阶段窗口、无 drawBack、0 发射器 → overall |
| `ice/ice-lance` | overall | overall | L42-98：基线 54 条复核：纯函数 draw(L42-98) 单入口，冰矛本体/冷环/碎片/霜片由 cycle 连续计算，无阶段守卫、无 drawBack、0 发射器 → overall |
| `lightning/ball-lightning` | overall | overall | L27-83：基线 54 条复核：纯函数 draw(L27-83) 单入口，球体/尾迹/电弧连续绘制；L68-75 的 zap 是每周期一次的放电事件（循环相位），不是内部阶段分层；0 发射器、无 drawBack → overall |
| `lightning/plasma-ball` | overall | overall | L43-101：基线 54 条复核：纯函数 draw(L43-101) 单入口，玻璃球/触须/底座连续绘制，无阶段守卫、无 drawBack、0 发射器 → overall |
| `lightning/spark-arc` | overall | overall | L26-95：基线 54 条复核（规则候选阶段 4，人工回退 overall）：纯函数 draw(L26-95) 单入口，L53 climbing / L64 snap / L69 anticipation 是同一循环电弧（P=2s）的循环相位，循环相位不是内部阶段；棒材冷却/烟/火花均在 draw 内连续计算，无 drawBack、0 发射器 → overall |
| `lightning/storm-cloud` | overall | overall | L101-151：基线 54 条复核：纯函数 draw(L101-151) 单入口，云/雨/闪/落雷是同一循环天气系统（BOLT 事件每周期一次），阶段守卫 2<3、0 发射器、无 drawBack → overall |
| `lightning/tesla-coil` | overall | overall | L124-205：基线 54 条复核：纯函数 draw(L124-205) 单入口，弧光 volley/strike 由 plan() 时间表驱动但同属一个连续电弧系统；阶段守卫 2<3、0 发射器、无 drawBack → overall |
| `scifi/glitch` | overall | overall | L46-129：基线 54 条复核（规则候选阶段 3，人工回退 overall）：纯函数 draw(L46-129) 单入口，L104/L123 的 burst 守卫是 BURSTS 时间表（L21 起）驱动的周期性信号破裂调制；角色本体/撕裂/RGB 分离共用同一绘制与状态，无 drawBack、0 发射器 → overall |
| `scifi/hologram` | overall | overall | L32-139：基线 54 条复核：纯函数 draw(L32-139) 单入口，L34 的 GLITCHES 窗口是周期性全息闪烁调制，主体为同一投影视觉；无阶段守卫（1<3）、0 发射器、无 drawBack → overall |
| `scifi/jetpack` | overall | overall | L69-110：基线 54 条复核：纯函数 draw(L69-110) 单入口，双推进器为镜像循环 + Ghosts 尾迹，同一连续视觉；无阶段守卫、0 发射器、无 drawBack → overall |
| `scifi/laser-grid` | overall | overall | L107-159：基线 54 条复核：纯函数 draw(L107-159) 单入口，光束/尘埃/焦痕连续计算（beams(t) 驱动），无阶段窗口、0 发射器、无 drawBack → overall |
| `scifi/scanner` | overall | layered | L81-146：基线 54 条复核（点名项）：纯函数 draw(L81-146) 单入口但内部 5 个可辨识阶段——锁定括号 L84-92（L85 lock/L86 vis）、锁定闪光框 L93-101（lk∈[0,1)，0.3s 窗口）、轮廓逐行冷却 L102-110（t>SCAN0 的 scanT 行时间窗）、扫描线 L111-126（t∈SCAN0..SCAN1）、读数 panel L127-144（leader/百分比/OK，L128-144）；时间常量 L33（LOCK/SCAN0/SCAN1/DONE/LET）驱动；共用同一 draw 入口与 ghosts 状态，子件不能单独实例化 → layered |
| `melee/sword-slash` | overall | overall | L98-137：基线 54 条复核：create(L98-137) 单入口，drawSlash 主刀光 A + 回声 E（L125-126）是同一 helper 的两组参数（同函数内连续调用），tip glint L129/L131 为窗口叠加；仅 1 个 Particles、无 drawBack，规则候选阶段 2<3 → 维持 overall |
| `impacts/hit-flash` | overall | overall | L33-102：基线 54 条复核：create(L33-102) 单入口，beat() 白色/红色/描边/冷却四段（BEATS L30-31、L53-56）是同一受击闪白的颜色衰减，burst（L78-86）与 hit lines（L88-97）为并发叠加；无 drawBack、仅 1 个 Lights → 单次闪白不成阶段，维持 overall |
| `impacts/impact-frame` | overall | layered | L29-75：基线 54 条复核（规则判 layered，人工确认）：create(L29-75) 预生成 8 帧掩码（L35-57）：f<4 为 ink/paper 爆裂帧（0-1 白、2-3 反色，inv=f===2\|\|f===3 L67），f>=4 为纸色速度线拉出（L63-73 按 f 取掩码）；固定帧阶梯共 3 个可辨识阶段（白闪/反色/拉出），共用同一 shade 绘制入口、帧表预计算 → layered |
| `projectiles/arrow` | overall | overall | L31-61：基线 54 条复核：纯函数 draw(L31-61) 单入口，箭体 + beat()/cycle 风痕连续发射；无阶段守卫（1<3）、0 发射器、无 drawBack → overall |
| `projectiles/bullet-tracer` | overall | overall | L27-73：基线 54 条复核：纯函数 draw(L27-73) 单入口，弹体/尾焰/烟/火花连续计算；无阶段守卫、0 发射器、无 drawBack → overall |
| `projectiles/energy-disc` | overall | overall | L19-70：基线 54 条复核：纯函数 draw(L19-70) 单入口，锯齿盘面/电弧/火花连续计算；无阶段守卫、0 发射器、无 drawBack → overall |
| `projectiles/laser-bolt` | overall | overall | L19-57：基线 54 条复核：纯函数 draw(L19-57) 单入口，弹体/脉冲/尾焰连续计算；无阶段守卫、0 发射器、无 drawBack → overall |
| `projectiles/muzzle-pistol` | overall | layered | L27-74：基线 54 条复核（人工改判 layered）：create(L27-74) 单入口，但内部有 2 套独立粒子系统——new Particles（L29，火星/余烬）与 new Smoke（L29，烟云）——外加程序化闪焰两帧窗口 L64-67、弹壳抛物线窗口 L62、光斑 L70-72；共用同一入口/时间状态，子件不能单独实例化。默认 emitter 口径只数 Particles/Bits/Lights/Blazes，Smoke 未计入，故规则仅 2 个时间窗、漏判；据 CONTRACT「各自的发射器/阶段」人工改判 layered |
| `projectiles/muzzle-shotgun` | overall | layered | L39-105：基线 54 条复核（规则判 layered，人工确认）：create(L39-105) 单入口内部 3 个时间窗阶段——延迟抛壳 t∈[shell.t0=0.42, duration-0.05)（L75-80）、闪焰 3 帧 t<3*F1（L83-86）、弹丸流 t<0.2（L88-98）；另有持续烟雾/火星/光斑；同一入口共享 update 时间 t，不能单独调度 → layered |
| `projectiles/muzzle-smg` | overall | layered | L32-91：基线 54 条复核（点名项）：纯函数 draw(L32-91) 单入口，本地 helper shots()（L27-30，按 SHOTS 多发时间窗遍历）被 6 次以不同 life/window 参数调用——pop 光 L36-37（0.2s）、烟 L39-56（2.2s）、弹壳 L58-62（D）、闪焰 L64-70（2*F1）、火星 L72-82（0.3s）、光 L84-90（0.15s），构成 6 个可辨识阶段；时间常量 SHOTS/F1 L25；共用同一 draw 入口与时间状态 → layered |
| `projectiles/plasma-shot` | overall | overall | L24-109：基线 54 条复核：纯函数 draw(L24-109) 单入口，等离子体/尾滴/电晕连续计算；无阶段守卫、0 发射器、无 drawBack → overall |
| `projectiles/rocket` | overall | overall | L76-133：基线 54 条复核：纯函数 draw(L76-133) 单入口，尾焰/烟/火花由 beat() 持续发射；无阶段守卫、0 发射器、无 drawBack → overall |
| `arcane/arcane-beam` | overall | overall | L41-119：基线 54 条复核：纯函数 draw(L41-119) 单入口，光束/脉冲/发射端/末端连续计算（cycle 粒子）；无阶段守卫、0 发射器、无 drawBack → overall |
| `arcane/spell-charge` | overall | overall | L73-133：基线 54 条复核：纯函数 draw(L73-133) 单入口（loop 1.6s），环/条纹/球体/电弧都由 cycle 与 _lib 辅助连续计算，无阶段窗口、无 drawBack、0 发射器 → 维持 overall |
| `holy/halo` | overall | overall | L28-75：基线 54 条复核：纯函数 draw(L28-75) 单入口，光环/glint/尘埃均由 cycle+sparkle 在 draw 内连续计算；无发射器实例、无 drawBack，候选阶段 1<3 → 维持 overall |
| `holy/sunburst` | overall | overall | L35-69：基线 54 条复核：纯函数 draw(L35-69) 单入口，核心/射线/glint/尘埃由 cycle 与逐像素计算连续生成；无阶段守卫、0 发射器、无 drawBack → overall |
| `status/sleep` | overall | overall | L57-102：基线 54 条复核：纯函数 draw(L57-102) 单入口，闭眼/呼吸光/Z 字（NZ 循环 L77-101）/梦尘连续计算；无阶段守卫、0 发射器、无 drawBack → overall |
| `weather/aurora` | overall | overall | L64-105：基线 54 条复核：纯函数 draw(L64-105) 单入口，星空/极光帘/光线由场函数逐帧连续生成；无阶段守卫、0 发射器、无 drawBack → overall |
| `weather/clouds` | overall | overall | L32-41：基线 54 条复核：纯函数 draw(L32-41) 单入口，月亮 + 三层云由 cloud() 连续绘制；无阶段守卫、0 发射器、无 drawBack → overall |
| `weather/shooting-stars` | overall | overall | L37-40：基线 54 条复核：纯函数 draw(L37-40) 单入口，星空 + METEORS 数据表驱动的流星连续绘制（每颗自己的 t0/TRAIN），无绘制阶段守卫、0 发射器、无 drawBack → overall |
| `pickups/collect-burst` | overall | overall | L21-88：基线 54 条复核（规则候选阶段 4，人工回退 overall）：create(L21-88) 单入口，L51 白闪（t<0.07）、L52 十字光（t<0.16）、L60 细环（u1）、L66 软环（u2）是同一拾取爆发在 0-0.5s 内互相重叠的并发构件，twinkles（L71-77，从 t=0 起）与 motes（L79-85，延迟 0.05-0.25）只是粒子生命周期；仅 1 个 Lights、无 drawBack → overall |
| `transitions/blinds` | overall | overall | L37-93：基线 54 条复核：create(L22-93) 单入口，百叶窗闭合/打开由同一 angle() 机制（L16-20 两个分支）正反驱动，各叶片的 t 窗口在数据层；全屏过渡是同一 slat 视觉的镜像过程，无独立层/发射器（Particles 1 个）、无 drawBack → overall |
| `transitions/crt-off` | overall | layered | L16-86：基线 54 条复核（点名项）：纯函数 draw(L29-87) 单入口但内部 6 个可辨识阶段——shape(t) 分段 L20-27（关屏挤压→线→点→黑场→亮线→开屏 6 个返回分支）、开灯暖机辉光 L31-39、压扁画面 L42-53、亮线/亮点 L55-70（dotPhase L56）、点余辉 L71-83、开点弹光 L84-86；时间常量 L17（SQ0/SQ1/LN1/DOT1/ON0/ON1/OPEN1）；同一入口/状态，子件不能单独调度 → layered |
| `transitions/diamond-wipe` | overall | overall | L34-88：基线 54 条复核：纯函数 draw(L34-88) 单入口，每颗钻石的 tin/tout 数据窗口（L28）驱动同一波次覆盖/揭开，两段是同一 lattice 机制的正反镜像；无独立绘制阶段/层、0 发射器、无 drawBack → overall |
| `transitions/glitch-wipe` | overall | overall | L44-101：基线 54 条复核：纯函数 draw(L44-101) 单入口，每条带的 t0/t1、o0/o1 数据窗口（L26）由同一 tear() 机制驱动（L35-42），in/out 是同一撕裂过程的正反段；无独立绘制阶段/层、0 发射器、无 drawBack → overall |
| `transitions/pixel-dissolve` | overall | overall | L62-106：基线 54 条复核：纯函数 draw(L62-106) 单入口，每个 block 的 tin/tout 数据窗口（L36-37）驱动同一 wink in/out 机制，无独立绘制阶段/层、0 发射器、无 drawBack → overall |
| `critters/bat` | overall | overall | L73-106：基线 54 条复核：纯函数 draw(L73-106) 单入口，蝙蝠按 FRAMES 姿态帧与 at(t) 路径连续绘制，cycle 尘埃持续发射；无阶段窗口、0 发射器、无 drawBack → overall |
| `critters/bird` | overall | overall | L102-125：基线 54 条复核（规则候选阶段 3，人工回退 overall）：纯函数 draw(L102-125) 单入口，wing(t)（L33-47）的 3 个 return 是拍翅循环的姿态插值（下扑/上收/滑翔），属同一翅膀动画的相位而非绘制阶段；羽毛/尾羽/粒子连续绘制，无 drawBack、0 发射器 → overall |
| `critters/butterfly` | overall | overall | L121-139：基线 54 条复核：纯函数 draw(L121-139) 单入口，翅膀 fold(t) 姿态 + 光尘 cycle 连续绘制；无阶段守卫、0 发射器、无 drawBack → overall |
| `critters/fish-school` | overall | overall | L86-114：基线 54 条复核：纯函数 draw(L86-114) 单入口，鱼群/气泡/焦散连续计算；无阶段守卫、0 发射器、无 drawBack → overall |
| `critters/jellyfish` | overall | overall | L168-226：基线 54 条复核：纯函数 draw(L168-226) 单入口，钟体脉动（BEAT 周期）+ 触须/气泡连续绘制；两个气泡窗口属粒子生命周期而非绘制阶段（候选 2<3）、0 发射器、无 drawBack → overall |
| 小计 | overall 54 | overall 48 / layered 6 | 6 条改判（scanner、crt-off、muzzle-smg、impact-frame、muzzle-shotgun、muzzle-pistol），48 条维持 overall（其中 collect-burst、cartoon-pow、spark-arc、glitch、bird 5 条系规则候选被人工回退） |

## 6. 新增阶段判据与受影响条目

**判据（写进 `scan-pixelfx.mjs` 的 `detectStages`，仅作用于单入口的 draw/create 主体，moves 不参与）**：在入口内部检测 4 类机械信号，取最大值作为 `features.stages`（≥3 且无独立子件入口 → `layered`）：

1. **顶层时间窗绘制守卫**：draw 主体 brace depth 0 上、条件含 `t` 或其派生变量、块内含绘图调用的 `if` 语句（每条守卫计 1）；如 scanner 的 `if (t > SCAN0)`、`if (t > SCAN0 && t < SCAN1)`。
2. **阶段函数**：模块内以时间为第一参数、且有 ≥3 个 `return` 分支的函数；如 crt-off `shape(t)`（L20-27，6 分支）。
3. **窗口化绘制 helper**：同一模块内本地绘制 helper 以 `t` 为第一参数、被 ≥3 次以不同 life/window 参数重复调用；如 muzzle-smg `shots(t, D, life, fn)` 6 次（0.2 / 2.2 / D / 2F1 / 0.3 / 0.15）。
4. **帧阶梯**：`const f = Math.floor(t / FRAME)` 型帧号与 ≥3 个阈值比较；如 impact-frame 的 8 帧 3 段（阈值 2/3/4）。

阶段数 <3 的条目 `features.stages` 记 1（视为无可分离阶段）；`overrides-pixelfx.json` 可用 `stages`/`stageEvidence` 人工钉值。每条检出的信号与真实行号写入资产 evidence 的「批量扫描：可辨识 N 个内部阶段」及 `features.stageEvidence`；人工复核条目另有「人工复核：」static 证据。

**被规则影响的所有条目及理由**：

- **默认规则改判 layered（5 条）**：
  `scifi/scanner`（5 守卫：L88/L95/L104/L112/L129，+L33 时间常量）、`transitions/crt-off`（shape(t) 6 分支 L20-27 + 7 个顶层守卫）、`projectiles/muzzle-smg`（shots() 6 组窗口 L37/41/59/65/73/85）、`impacts/impact-frame`（帧阶梯 f 阈值 2/3/4，L64）、`projectiles/muzzle-shotgun`（3 个守卫 L75/L83/L88）。
- **规则标出、人工复核回退 overall（5 条，overrides 中 `category: "overall"` + `stages: 1`）**：
  `pickups/collect-burst`（4 个守卫 L51/L52/L60/L66 是同一爆发在 0-0.5s 内互相重叠的并发构件）；
  `explosions/cartoon-pow`（L52/L77/L94 是同一 POW 图形的出现/回弹/缩没 + action lines/ring/字母/闪光的并发叠加）；
  `lightning/spark-arc`（L53/L64/L69/L94 是同一循环电弧的循环相位 climb/snap/anticipation）；
  `scifi/glitch`（L104/L123 是 BURSTS 时间表驱动的周期性破裂调制）；
  `critters/bird`（`wing(t)` L33-47 的 3 个 return 是拍翅循环的姿态插值）。
- **规则漏判、人工补判 layered（1 条）**：`projectiles/muzzle-pistol`——create 内 `new Particles` + `new Smoke` 两套独立粒子系统与闪焰/弹壳/光斑构件；`Smoke` 不属于现有 emitter 计数口径（Particles/Bits/Lights/Blazes），规则只看到 2 个时间窗，人工按 CONTRACT「各自的发射器/阶段」改判。
- **分类不变、仅新增阶段证据（51 条）**：本已因 drawBack/多发射器属 layered 的条目中，有 51 条也被阶段判据检出 ≥3 阶段，例如 `arcane/blink-in`(4)、`arcane/blink-out`(6)、`lightning/thunderclap`(4)、`ui/level-up`(5)、`melee/uppercut`(5)、`transitions/iris`(6) 等；这些条目 category 未变，只补 `features.stages`/`stageEvidence`。
- **明确不按阶段处理**：单次闪白/单纯淡出/颜色衰减（如 `impacts/hit-flash` 的 BEATS 白→红→描边→冷却）、循环相位（spark-arc、ball-lightning 的放电周期）、粒子生命周期窗口（storm-cloud/tesla/aurora 等）都不算内部阶段。

## 7. 3 条点名项：实际行号证据（已逐行复核）

1. **`scifi/scanner`（`src/fx/scifi/scanner.js`）→ layered，stages 5**
   - 时间常量 **L33**：`LOCK = 0.3, SCAN0 = 0.42, SCAN1 = 1.6, DONE = 1.75, LET = 2.5`。
   - 锁定括号 **L84-92**（box 坐标 L84、`lock` 收拢 L85、`vis` L86、四角 bracket 绘制 L88-92）；锁定闪光框 **L93-101**（`lk = (t-LOCK)/0.3` L94，`if (lk >= 0 && lk < 1)` L95）。
   - 轮廓逐行冷却 **L102-110**（`if (t > SCAN0)` L104 逐行 `scanT` 冷却）。
   - 扫描线阶段 **L111-126**（`if (t > SCAN0 && t < SCAN1)` L112，扫过身高的亮带 + 火花）。
   - 读数 panel **L127-144**（`if (vis > 0 && lead > 0)` L129；leader L131、百分比/OK L134、进度条 L138-142、glow L143；注释写"L127-141"，实际绘制/光照代码到 L144，ghosts 在 L145 无条件绘制）。
   - 单一 `export function draw(p,t,o)`（L81）入口，以上阶段共用 `body()/ghosts` 缓存与同一时间状态 → 不能单独实例化子件。
2. **`transitions/crt-off`（`src/fx/transitions/crt-off.js`）→ layered，stages 6**
   - 时间常量 **L17**：`SQ0=0.06, SQ1=0.34, LN1=0.56, DOT1=0.86, ON0=1.06, ON1=1.16, OPEN1=1.42`。
   - `shape(t)` 分段阶段函数 **L20-27**（6 个 `return` 分支：挤压→线→点→黑场→亮线→开屏）。
   - 开灯 warm-up 辉光 **L31-39**（`if (t >= OPEN1+0.02 && t < OPEN1+0.6)`，扫过的亮带 + 扫描线光）。
   - 压扁画面 **L42-53**（上下黑边 L43-44、挤压画面发光 L45-53）。
   - 亮线/亮点 **L55-70**（`h > 0 && w >= 1` L57，白热核心/抖动/静电/光）。
   - 点余辉 **L71-83**（`dotPhase = t >= LN1 && t < ON0` L56，glint L74、拖尾 L76-81）。
   - 开点弹光 **L84-86**（`s = t - ON0; if (s >= 0 && s < 0.14)`）。
   - 单一 `export function draw`（L29）入口，共用 `clipTo` 与同一状态 → layered。
3. **`projectiles/muzzle-smg`（`src/fx/projectiles/muzzle-smg.js`）→ layered，stages 6**
   - `SHOTS = 12, F1 = 1/30` **L25**；`shots(t, D, life, fn)` 多发时间窗 helper **L27-30**。
   - 同 helper 被 6 次不同 life/window 调用：pop 光 **L36-37**（0.2s）、烟 **L39-56**（2.2s）、弹壳 **L58-62**（D）、闪焰 **L64-70**（2×F1，每发 2 帧）、火星 **L72-82**（0.3s）、光 **L84-90**（0.15s）。
   - 单一 `export function draw(p,t,o)`（L32）入口，所有阶段共用同一 `t/D/F` 状态，不能单独调度 → layered。

## 8. 12 个 moves 明细（cue 来自运行时捕获 + 源码逐条核对）

| move | arrangement | cue 数 | cue（t / until / x / y / options） |
|---|---|---|---|
| moves/arrow-shot | multi | 2 | projectiles/arrow 0.56/0.8/x=(t)=>30+(t-LOOSE)*SPEED, y=-28；impacts/hit-spark 0.8/x=170, height=30 |
| moves/dash-strike | multi | 2 | melee/sword-slash 0.16/x=116；impacts/crit-hit 0.22/x=166, height=28 |
| moves/earth-stomp | single | 1 | nature/earth-spike 0.06/x=112 |
| moves/fireball-throw | multi | 3 | arcane/spell-charge 0.08/0.95/palette=PAL.fire；fire/fireball 0.95/1.41/x=(t)=>28+(t-THROW)*SPEED, y=-22；explosions/small-explosion 1.41/x=190 |
| moves/ground-pound | single | 1 | impacts/ground-slam 0.62 |
| moves/holy-smite | single | 1 | holy/smite 0/x=118 |
| moves/ice-lance-throw | multi | 3 | arcane/spell-charge 0.06/0.8/palette=PAL.ice；ice/ice-lance 0.8/1.14/x=(t)=>34+(t-THROW)*SPEED, y=-24；ice/snowflake-burst 1.14/x=170, y=-26 |
| moves/lightning-call | single | 1 | lightning/lightning-strike 0/x=130 |
| moves/meteor-call | multi | 2 | arcane/magic-circle-cast 0；fire/meteor 1.43/x=170 |
| moves/pistol-shots | multi | 9 | 每发（t=0.14/0.42/0.70）：projectiles/muzzle-pistol t/x=28, height=32；projectiles/bullet-tracer t/until=t+0.12/x=(u)=>MX+4+(u-t)*((TX-MX-14)/FLY), y=-32；impacts/hit-spark t+0.12/x=170, height=28 |
| moves/rocket-launcher | multi | 3 | projectiles/muzzle-shotgun 0.6/x=34, height=21；projectiles/rocket 0.6/1.16/x=(t)=>MX+10+(t-FIRE)**1.5*((TX-MX-16)/FLY**1.5), y=-21；explosions/small-explosion 1.16/x=200 |
| moves/sword-combo | multi | 3 | melee/sword-slash 0；melee/double-slash 0.5/x=10；melee/heavy-cleave 1.04/x=20 |

`controls`：chain cue 能控制 **start（t）、end（until，仅 9/31 个 cue 设了 until）、position（x/y，逐帧写回实例 options）、lifecycle（创建/更新/标记 over）**；**不能**控制子件 anchor（子件用自身 `meta.origin`），也不能替换子件的内部状态。

**关键复核**：`src/fx` 内除 12 个 moves 外，没有任何效果 import 其它特效模块（`effectImports > 0` 的条目 = 0 个非 moves）。
即 Pixelfx 的"可独立实例化、按时间/位置调度的子件"**只存在于 moves**；其余 232 条都是单入口（layered / overall）。

## 9. 判据实现与易误判项

1. **枚举入口**：优先解析 `src/fx/index.js` 的 `effects` 对象键，并与目录扫描交叉验证；两者都有则只按 index 顺序输出（moves 在前，与源码一致）。
2. **meta 解析**：`export const meta = {...}` 与 `screenMeta({...})`（transitions 等）两种都支持；先定位 `export const meta =` 后的第一个 `{`，再做字符串/注释感知的括号配对；name/loop/actor/options 键从对象文本提取，并与运行时 `mod.meta` 交叉校验（不一致即报错）。
3. **形态**：`export function draw` → pure；`export function|const create` → sim（moves 的 `chain([...])` 属于 create）。无其它形态。
4. **drawBack 三种来源**（见 §4）：export 顶层函数 / create 返回对象方法 / moves 的 chain 转发；用行首约束排除 `xxx.drawBack(` 调用点（`barrel-explosion`、`big-explosion`、`small-explosion`、`meteor` 里都有 `blazes.drawBack(p)` 调用）。
5. **发射器计数**（口径未变）：只数构造点 `new Particles|Bits|Lights|Blazes(`，`new Rng` 不算。`Lights` 是 light 缓冲写入器，按 CONTRACT §3 也算发射器实例 → 出现 `Particles+Lights` 的 2 实例效果会判 layered；仅此原因（无 drawBack）判 layered 的有 **29** 条。`Smoke`（projectiles/_lib.js 的粒子系统类）**不计入**该口径，因此 `muzzle-pistol` 的 `Particles+Smoke` 未被自动识别（已人工补判，见 §6）。
6. **阶段判据实现细节**（`detectStages`）：
   - 只分析单入口 draw/create 主体；moves 自身不绘制（body 不存在）→ stages=1，构成由 subEffects 记录。
   - 所有静态正则都在"注释替换为空格、保留偏移/换行"后的代码上跑（注释里的示例代码不参与）。
   - 顶层守卫扫描按 brace depth 0 定位，支持无花括号的 `if (…) p.xxx();` 与 `if (…) for (…) {…}` 单语句体；`t` 的来源包括直接比较和 `const`/解构派生变量（传递闭包，如 scanner 的 `gone→vis`、crt-off 的 `shape(t)→{h,w}`）。
   - 阶段函数要求"时间为第一参数 + 被 draw 以 t 调用 + ≥3 个 return"；重复 helper 要求"本地函数 + t 为第一参数 + ≥3 次调用且参数签名至少 2 种"；帧阶梯要求"由 t 派生 + ≥3 个非上界阈值"。
   - 命名时间常量（`LOCK/SCAN0/…`、`SQ0/…`）只在 ≥2 个且被 draw/阶段函数引用时作为附加证据列出，不单独决定分类。
7. **易误判项**（已逐条人工复核并回退/确认）：
   - 循环相位（spark-arc 的 climb/snap/anticipation、ball-lightning 的 zap、storm-cloud 的落雷）不是内部阶段；
   - 周期性调制/事件表（glitch 的 BURSTS、hologram 的 GLITCHES）不是阶段；
   - 姿态/形状插值函数的多 return（bird 的 `wing(t)`）不是阶段；
   - 同一爆发体内互相重叠的并发构件（collect-burst 的 flash/两环、cartoon-pow 的星/线/环/字）不是先后可分的阶段；单次闪白的颜色衰减（hit-flash 的 BEATS）同样不算。
8. **additiveLight 判定**：先看模块源码（`new Lights` / `lights.add(` / `.glow(` / `.glowLine(` / `p.light(`），为 false 时再用运行时探针沿时间轴 12 个采样点渲染、检查 `frame.light` 是否被写入——因为部分特效（如 `fire/torch` 走 `_lib.burn()`）的光是在共享 helper 里写的，只读模块源码会漏判。
9. **chain cue 捕获**：不靠手写正则猜参数，而是用 `node:module registerHooks` 在加载 `src/fx/moves/*.js` 时把 `chain([...])` 换成本脚本的记录代理（代理内部仍调用真实 `chain`），从而拿到**运行时真实 cue 数组**（含 pistol-shots 用 `SHOTS.flatMap` 展开的 9 条、`until: THROW` 之类的常量求值结果）；子件模块则用「动态 import 的 namespace 对象恒等 `===`」映射回 effect id，不依赖源码文本。
10. **duration 表达式**（`HIT + 5.4` 等）按源码原样记录到 meta 的 static 证据 note 里（CONTRACT §3 的资产字段没有 duration）；运行时直接用导入后的 `meta.duration` 出帧/采样。
11. **moves 的 features.drawBack/emitters**：move 模块自身不绘制，drawBack 由 chain 转发（真），发射器数记 0；`additiveLight` 取"任一子件运行时写 light"。

## 10. 人工复核清单（71 条，depth=source）

理由与行号证据见 `work/composition/scan/overrides-pixelfx.json` 的 `effects[].review`（每条都会在资产 evidence 里追加一条 note 前缀为「人工复核」的 static 证据）：
- **12 个 moves** 全部逐条读过：核对 cue 数量/时间/位置/options、act 与 cue 的时间对齐、子件是否在 244 条内。
- **基线 54 条 overall 逐条复核**（§5，本轮新增）：3 条点名项 + impact-frame/shotgun 规则改判 layered，muzzle-pistol 人工补判 layered，其余维持 overall；5 条规则候选逐条写明回退理由。
- **5 条既有对照**：`ice/frost-nova`（layered 对照，见 §11）、`explosions/barrel-explosion`（4 个发射器 + create-return drawBack）、`ui/damage-number`（Particles+Lights 两层 + 数字本体）、`ice/ice-crystal`（export drawBack 两层）、`transitions/burn-away`（3 个发射器、无 drawBack）。

## 11. 内部拆层对照：`ice/frost-nova` 为什么不能单播子件

- `src/fx/ice/frost-nova.js`：`export function create(o)`（L80，单个入口）→ 返回对象里有 `drawBack(p)`（**L187-193**）与 `draw(p)`（**L194** 起）。两个方法都读写同一份闭包状态（`t`、`sites`、`ps`/`bits`/`lights`、`released`）。
- `src/core/fx.js` **L76-83**：`createFx().draw(frame, layer)` 先 `if (layer !== "front" && impl.drawBack) impl.drawBack(p, tt, opts)`（layer=back），再 `if (layer !== "back") impl.draw(p, tt, opts)`（layer=front）。即"后层/前层"只是**同一个 draw 入口按 layer 分两次调用**。
- 因此 frost-nova 的 back 层不是子件：没有独立模块文件/独立 `meta`/独立 `createFx` 入口，无法单独实例化、单独给时间或位置 → `layered`。新增的阶段判据同理：scanner/crt-off/muzzle-smg 的阶段也只是同一入口内部的时间窗，不能单独调度。

## 12. 运行时验证摘要

命令：`node work/composition/scan/scan-pixelfx.mjs`（内部用上游 `references/pixelfx/tools/lib/fxlib.mjs` 的 `loadEffect` / `renderFrames` / `contactSheet`；零依赖，自带 PNG 编码）。

| 样本 | 帧数 / 非空帧 | 尺寸 @fps | loop | load+render 耗时 |
|---|---|---|---|---|
| ice/frost-nova（纯模拟 + drawBack，对照） | 103 / 102 | 288×192 @30 | 否 | ~0.6 s |
| moves/fireball-throw（3 子件 chain） | 205 / 193 | 356×244 @30 | 否 | ~1.1 s |
| fire/torch（纯函数 loop） | 60 / 60 | 72×120 @30 | 是 | ~0.6 s |
| explosions/barrel-explosion（4 发射器 + drawBack） | 157 / 156 | 300×240 @30 | 否 | ~1.3 s |

空帧位置已核对：frost-nova 仅末帧（t=3.4，融化结束）；fireball-throw 为空的是第 0-2 帧（t<0.08 蓄力开始前）与第 196-204 帧（招式收尾后）；barrel-explosion 仅末帧（t=5.2）。联系表：`work/tmp/pixelfx-scan/ice-frost-nova.png`、`moves-fireball-throw.png`、`fire-torch.png`、`explosions-barrel-explosion.png`（各 16 格，含角色/背景，肉眼确认火焰、冰晶、爆炸、角色受击均正常渲染）。

### fireball-throw 子件调度探针（`createFx` 记录代理，30 fps × 96 帧，`work/tmp/pixelfx-scan/fireball-throw-probe.json`）

父 move origin=(64,198)；探针记录每个子件实例的 create 时刻（父 move 的 t）与每次 draw 时的 `opts.x/opts.y`、`t`（下表 x 为帧空间值，括号内为去掉父 origin 后的局部 cue 偏移）：

| 子件 | create@父 t | draws | t 范围 | x | y |
|---|---|---|---|---|---|
| arcane/spell-charge（Palette=PAL.fire, seed=1） | **0.100** | 52 | 0.017–0.850 | 64（局部 0） | 198（局部 0） |
| fire/fireball（seed=2） | **0.967** | 28 | 0.008–0.442 | 97.67→245（局部 33.67→181） | 176（局部 -22） |
| explosions/small-explosion（seed=3） | **1.433** | 108 | 0.017–1.783 | 254（局部 190） | 198（局部 0） |

结论：三个子件在**不同父时间点被 chain 创建**（0.100 / 0.967 / 1.433 秒），且 chain 在每帧 draw 前把 cue 的 x/y 函数结果写进各自实例的 `options`（fireball 的 x 从 33.67 线性推进到 181，爆炸固定在 190）——这直接证明子件可被独立实例化并按时间/位置调度，是 `choreographed` 的运行证据；也证明 move 本身没有自己的绘制内容。

## 13. 运行摘要

```text
node work/composition/scan/scan-pixelfx.mjs          → exit 0；wrote 244 assets + project；self-check OK
node work/composition/scan/scan-pixelfx.mjs --check  → exit 0；data on disk matches the regenerated data
category {"choreographed":12,"overall":48,"layered":184}
depth    {"source":71,"batch":173}
stages   {"1":187,"3":36,"4":13,"5":4,"6":4}
layered  184 = drawBack 149 + emitters-only 29 + stages 6
```

## 14. 限制与待核实

- 244 条中 173 条为 `depth=batch`：结构字段与阶段信号由脚本机械提取并用运行时导入交叉校验，但没有逐条人工精读绘制细节；阶段判据的"并发构件 vs 时序阶段"边界存在见仁见智空间，54 条基线 overall 与 12 moves 已逐条复核，其余条目的阶段证据为机械检出（`features.stageEvidence` 保留原始行号，便于复查）。
- 运行验证只覆盖 4 个样本；其余 240 条只验证了 `createFx + 12 采样点 update/draw` 不抛错、light buffer 行为，未逐帧评估视觉质量。
- act 的时序/命中参数（docs/01 actTiming）未展开，只记录"是否导出 act"。
- docs/01 的 drawBack=66 已确认是"只数 export 形式"的漏计口径；建议报告中沿用"模块自带 149 / 运行时 161"并注明差异。