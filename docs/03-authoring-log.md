# 03 · 自创两个像素特效：用 pixelfx 的方法论压测「纯代码 + AI 迭代」

> 目的：不只看别人怎么做，而是**用它自己的方法论亲手造两个原创特效**，验证这条路的真实手感、成本与瓶颈。
> 产出物在 `work/pixelfx-sandbox/`（上游仓库的一份拷贝 + 我们新增的两个特效）；`references/pixelfx` 全程只读。

---

## 0. 结论摘要

1. **两个特效都通过了它的自动质检**（`check.mjs`: `1 pass, 0 fail, 0 warnings`），都能零改代码换色、换 seed。总产出：**311 行 + 277 行**，从零到干净通过分别用了 **6 轮 / 5 轮**「渲染→看图→改」。
2. **最有效的工具是「联系表 + 真的看图」**，不是任何提示词。模型能靠眼睛抓到的错误（形状读不出来、裂纹像项链、烟雾隐形、落地姿势像十字架）远多于靠推理能想到的。
3. **最缺的能力是「看运动」**：环境里没有 ffmpeg，`--gif/--mp4` 不可用，只能靠联系表的采样帧 + 常量推理。这是本次两个特效最大的质量盲区（尤其一次性特效的最后 0.2s 会不会 pop）。
4. **换色/确定性是这套体系白送的能力**：同一份代码换一套 ramp 就从「篝火余烬」变成「幽蓝魂烬」，从零改动（见 §3.4 图）。
5. **顺手发现并验证了 core 的一个真 bug**：`Painter.line()` 收到 NaN 坐标会**死循环**（进程 100% CPU、无报错）。复现脚本与修复建议见 §6。
6. 审美差距要承认：我们能达到「有阶段、有光、有剪影」的合格线，但离 Sprite Fusion 那条「1x 下每个像素都有信息量」的线还有明显距离（详见 §5）。

---

## 1. 环境与方法

| 项 | 值 |
|---|---|
| 沙箱 | `work/pixelfx-sandbox/`＝上游整库拷贝（不含 `.git`），用它自己的 `tools/` |
| 流程 | `docs/AUTHORING.md` + `skills/pixelfx/SKILL.md`：找参考 → 一句话美术方向 → 起草 → `render` 出联系表 → **read_image 真看图** → 判「最差的一点」→ 修 → 再渲染 → `check` |
| 参照基准 | 库里同类 `impacts/crit-hit`、`impacts/blunt-hit`；`weather/fireflies`、`fire/torch` |
| 渲染 | `node tools/render.mjs <id> [--zoom 3] [--seed N] [--opts ...]`（PNG 自编码，无依赖） |
| 质检 | `node tools/check.mjs <id>` |
| 运动预览 | ⚠️ 不可用：环境无 ffmpeg，`--gif/--mp4` 跳过 |
| 实际耗时 | 特效 A ≈ 90 分钟（含 1 次 NaN 死循环排查）；特效 B ≈ 45 分钟（5 轮） |
| 单向开销 | 渲染 240 帧 + 拼联系表 ≈ **2.98 s**；`check` ≈ **2.25 s** |

两个特效刻意选了**两种形态**，以覆盖两条不同的创作路径：

| | 特效 A | 特效 B |
|---|---|---|
| id | `impacts/splinter-burst` | `weather/cinder-drift` |
| 形态 | 模拟型 `create(o)`（一次性冲击） | 纯函数型 `draw(p,t,o)`（无缝循环） |
| 难点 | 相位编排、碎片物理、落地姿态 | 无状态但要有生命感、循环无接缝 |
| 行数 | 311 | 277 |

---

## 2. 特效 A：Splinter burst —— 一记重击砸裂木桩（模拟型）

**一句话方向**：木桩先抖动、断口沿纹理亮起白热；然后整根炸开成两块大木板、长木刺和锯末；木板翻滚落地后躺平，锯末扬散稀释，碎屑在土尘里淡出。

**参数**：`duration 1.5s` / `fps 30`（46 帧）/ `size [200,136]` / `origin [100,118]`（脚在 y=0，断口 y=-34）/ `bg ground` / `palette` 8 阶暖木色 / `seed 4`。

**相位**：0–0.22 蓄力（抖动 + 断口发热 + 吸尘 + 木屑下漏）→ 0.22 释放（2–3 帧白热断口 + 强光）→ 0.22–0.6 扩散（大木板/碎板/木刺/火花/锯末）→ 0.6–1.5 衰减（落地、躺平、扬尘、闪灭）。

![splinter-burst 联系表](images/splinter-burst.png)

### 2.1 迭代日志（6 轮出图）

| 轮 | 看到什么 | 改了什么 |
|---|---|---|
| 1 | 1x 下像「黑底上的金色碎纸」，蓄力几乎看不见；DUST 粒子读成灰色石块；空中还有孤立十字星 | 换粗锥形木刺；自绘锯末 puffs；强化应力缝（strain seam） |
| 2 | 圆盘状「伤口」浮在空中像一条鱼；灰石块更多；完全不像木头 | 决定加**道具主体**：立着的木桩（轮廓/纹理/磨损顶）；蓄力=抖动+断口发光；释放=整根崩开。同时抓到 NaN 死循环（§6） |
| 3 | 断口白热带读感成功；但下半块悬空没接到地面；落地木板互插成「十字架」立着 | 上下半根高度/中心按断口与地面精确对齐（上 32 / 下 34）；给足分离初速与翻转速度 |
| 4 | 落地仍会站立；木板亮度像荧光橙；锯末偏硬 | 加「落地后向最近的水平角翻倒」；面填色调回 C[4]；加木纹线与明暗两条长边；锯末 alpha 0.3→0.2、半径变大变软 |
| 5 | 视觉过关后 `check`：**1818 px 画出 200×132 画布**（贴地扬尘盘半径到 48）；t=duration 残留 35→40 px | 改成 5 个低矮贴地尘盘；尘盘半径再收；画布高 132→136 |
| 6 | — | `check` 干净通过；再肉眼确认最终帧与冷色帧都成立 |

### 2.2 最终质检

```
$ node tools/check.mjs impacts/splinter-burst
ok    impacts/splinter-burst

1 effects: 1 pass, 0 fail, 0 with warnings
```

契约核查：无 `Math.random`/`Date`；`fit(o.palette, 8)` 全色板可换；`Rng(o.seed)` 全随机；`t=duration` 画空；同 t 两次同帧。

---

## 3. 特效 B：Cinder drift —— 篝火的余烬（纯函数型）

**一句话方向**：火堆熄灭后的现场——一截焦黑的原木横在灰烬里，底下还透出暗红的裂缝；余烬从热处升起、一面升起一面闪灭；薄烟在热气里倾斜上升，灰烬地面泛着一层低低暖光。

**参数**：`duration 8s`（循环）/ `fps 30`（240 帧）/ `size [256,144]` / `origin [128,136]` / `bg ground` / 8 阶暖色 ramp / `seed 3`。

**循环无缝的数学约束**（纯函数型的核心）：

1. 所有周期运动写成 `cyc(t, n, ph) = TAU·n·t/D + ph`，`n` 取**整数** → t=0 与 t=D 完全同值；
2. 每个余烬的竖直进度 `u = fract(t/D · m + phase)`（`m` 整数），**包络 `sin(πu)^0.55` 让它两端都不可见**，所以包裹瞬间没有 pop；
3. 烟/灰用 `loopNoise(t/D)`（在噪声空间走整圆的采样），天然首尾相接；
4. 地面/裂缝的呼吸用整数周期正弦，不叠随机。

### 3.1 迭代日志（5 轮）

| 轮 | 看到什么 | 改了什么 |
|---|---|---|
| 1 | 像「黑底上的橙色灰尘」：地面变成一条亮橙噪点带，烟看不见，热浪看不见，没有主体 | 重建地面为「连贯的炭化土 + 3 处热斑」，加一截**焦木**作为主体，余烬改成从热斑发出 |
| 2 | 焦木读出来了，但裂缝是一串**均匀白点**像项链；地面边缘有一条横贯全宽的亮点线；近处余烬的「+」十字太多 | 裂缝改成连续 1px 发光线（两端抖动淡出）；地面边缘线按热度分段点亮；十字闪光只留给最亮的少数 |
| 3 | 好多了，但裂缝呈**锯齿/闪电形**（`abs(sin)` 的周期性太强），焦木左半几乎全黑没有形 | 裂缝改用 `noise2` 做低频起伏（近直线）；地表行加低频噪声让炭化土有地形感 |
| 4 | 形仍偏「土丘」，缺少木头的端头与纹理；地面边缘仍像撒了点状彩屑 | 焦木端点收成圆头、加断口木刺；body 从 C[0] 抬到 C[1] 让轮廓可读；边缘线只在热度处出现，其余压到 0.12 概率 |
| 5 | 画面有主体、有层次，但地面还缺一点「现场感」 | 加 3 根半埋的焦枝（1px 线 + 埋端余热）、几片低空飘灰；最终 `check` 干净 |

### 3.2 最终质检

```
$ node tools/check.mjs weather/cinder-drift
ok    weather/cinder-drift

1 effects: 1 pass, 0 fail, 0 with warnings
```

### 3.3 最终图

![cinder-drift 联系表](images/cinder-drift.png)

### 3.4 换色验证：同一份代码，一套冷色 palette

![cinder-drift 冷色 palette](images/cinder-drift-cold.png)

零改代码，`palette` 换一组 hex 就从「篝火余烬」变成「幽蓝魂烬」。这是「纯代码特效」相对精灵表最大的优势之一（见 `02-platform-integration.md` §4.1：精灵表方案会失去这个能力）。

---

## 4. 两种形态的实测对比

| | A `splinter-burst`（模拟） | B `cinder-drift`（纯函数） |
|---|---|---|
| 代码量 | 311 行 | 277 行 |
| 状态 | 粒子/碎片/光各自持有状态，必须顺序推进 | 无状态，帧 = f(t) |
| 循环能力 | 不适用 | 数学上无缝（t=0 与 t=D 同帧） |
| 可 seek / 任意跳帧 | ❌ | ✅ |
| 写「时序」的难度 | 高（相位、初速、落地、衰减都要调） | 低（一切是 t 的函数，改系数即可） |
| 写「生命感」的难度 | 低（物理自带变化） | 高（必须手工编排多个不同周期的运动） |
| 迭代轮数 | 6 轮 | 5 轮 |
| 渲染 240 帧 | —（46 帧） | 2.98 s（含拼图） |
| 自动质检 | 2.25 s | 2.25 s |

> 两者都必须遵守同一个 `meta` / 坐标 / 调色板 / 结束即空 的契约——这正是 pixelfx 能把两种形态混装进一个库的原因，也是我们自研内核时应该保留的设计。

---

## 5. 流程评估（诚实版）

### 5.1 真好用的部分

1. **确定性 + seed + palette 是白送的能力**：换色图零改代码成立；`check` 的 4 阶 palette 测试证明没有空洞；同 seed 逐字节可复现。
2. **联系表 + read_image 是唯一真正驱动质量的环节**：「灰色石块」「悬浮鱼形伤口」「落地十字架」「裂缝像项链」「烟雾隐形」这些**只有看图才发现**，推理再仔细也发现不了。
3. **`check.mjs` 抓到了真实的工程问题**：两次出画布、结束非空、循环接缝、固定步长下的确定性、单帧耗时。没有它，`t=duration` 残留这种问题会带到游戏里。
4. **AUTHORING.md 的硬契约省返工**：局部坐标、`t=duration` 画空、相位编排、`fit()` 重采样——都是可以直接写进 lint 的规则。
5. **120Hz 固定步长**让「模拟型」在任意宿主帧率下表现一致，这在真实游戏里是必须的，但很多 2D 粒子库不做。

### 5.2 不好用 / 形同虚设的部分

1. **运动与时序是最大盲区**：没有 ffmpeg，看不到 GIF/MP4。蓄力够不够、hit-stop 的时机、最后的淡出会不会 pop，全靠常量猜。**这是本次质量最大的不确定项**（后来由[单文件画廊](../gallery/README.md)的实时播放弥补）
2. **审美上限由「看过多少像素图」决定**：AI 能保证「有阶段、有对比、有光、有剪影」，但保证不了「每个像素都有信息量」。两个特效都停在「合格」而不是「惊艳」。
3. **skill 的「先找现有特效」在原创任务里要反向用**：本次 `list.mjs` 是用来**避开**撞车，而不是复用。
4. **「先画 3–5 个截然不同的草稿」在单上下文里成本过高**：时间都花在把一个方向改到能用上；对无角色特效，「先加 act 表演」也不适用。
5. **`check.mjs` 只在有问题时输出，退出码永远是 0**：脚本化 CI 需要自己解析日志；「干净通过」要人工读。→ **已用 `--strict` patch 解决**（§6）。
6. **`render.mjs` 没有「只渲染指定时刻」的能力**：想看 hero 帧（0.22s 那两帧）必须出整张联系表，浪费且看不清。
7. **Windows 下 `--opts '{...}'` 的 JSON 引号被 shell 吃掉**（本次用 `node -e`/脚本绕过）：跨平台 CLI 传 JSON 需要转义约定。

### 5.3 与 Sprite Fusion 那条线的差距（自评）

- 同类对照：库里 `impacts/crit-hit`、`impacts/blunt-hit` 在 1x 下有更强的剪影与明暗层次、更多二次运动（碎屑、余烬、地面反馈、光池）；
- 我们的 A 版「爆点」够亮，但大形块的形体细节和落地后的残响偏弱，最后 0.2s 的淡出偏机械；
- B 版氛围与循环成立，但构成上「一个主体 + 一层地面 + 一层粒子」，信息密度低于 Hugo 的同类作品。
- **结论：方法论可复现「合格」，但要到「惊艳」，还需要（a）更多参考图喂养；（b）能看运动的预览工具；（c）人对「最差的一点」的高频判断。**

---

## 6. 发现的 core bug（已独立复现 → **已修复，作为 code-fx patch**）

**位置**：`references/pixelfx/src/core/painter.js` 的 `Painter.line()`（上游 139–153 行）。

**症状**：只要任一坐标是 `NaN`，`sx/ey/dx/dy/err` 全变 `NaN`，而收尾条件是 `if (sx === ex && sy === ey) break;` —— `NaN !== NaN` 永远不成立，`stepx/stepy` 也不会推进 → **无限循环**，进程 100% CPU、无异常无栈，`render.mjs` 直接挂起。

**触发方式**（真实用例）：特效里旋转角字段 `a0` 未初始化（`undefined`），传入 `p.line(a0, ...)` 就触发。

**修复**（本项目 `patches/painter.js`，由 `tools/setup.mjs` → `tools/apply-patches.mjs` 自动覆盖进沙箱）：

```js
line(x0, y0, x1, y1, c, a = 1) {
  // code-fx patch (not upstream): with a non-finite coordinate the Bresenham loop below never satisfies
  // `sx === ex && sy === ey` (NaN !== NaN), so it spins forever at 100% CPU with no stack. Fail loudly.
  if (!Number.isFinite(x0 + y0 + x1 + y1)) throw new Error(`Painter.line: non-finite coordinate (${x0}, ${y0}) -> (${x1}, ${y1})`);
  ...
```

`Painter.each()` 因为先给包围盒夹了画布范围，不会挂；唯独 `line()` 的 `for(;;)` 会。

**修复验证**（同一个 worker 分别跑上游与打过补丁的 core，3 秒未返回即判定死循环）：

```
$ node work/line-nan-runner.mjs
[
 { "target": "upstream core (unpatched)", "hang_confirmed": true,
   "note": "3s 未返回：死循环" },
 { "target": "sandbox core (patched)", "hang_confirmed": false,
   "result": "threw: Painter.line: non-finite coordinate (NaN, 0) -> (10, 10)" }
]
EXIT=0
```

相关脚本：`work/line-nan-worker.mjs`、`work/line-nan-runner.mjs`。

**同批的第二个 patch：`check.mjs --strict`**（`patches/check.mjs`）

- 警告（warning）也返回非 0 → CI 可以拦；
- 新增「结尾 pop」规则：**最后一帧**（`duration - 1/fps`，即游戏真正显示到的最后一帧）剩余的可读像素不能超过 **max(24, 峰值的 5%)**。
  为什么不是"提前 0.15s 必须画空"：先做了一次全库实测——137 个一次性特效里，132 个最后一帧已 <0.5%（很干净），
  但在 `duration-0.15s` 时大多还有一层正在变淡的烟/余烬，那是**健康淡出**，不是 pop。按"提前 0.15s 画空"会误杀 49 个；
  按"最后一帧 vs 峰值"只会挑出真正会突然消失的。
  实测排名前 5：`nature/boulder` 18.9%、`impacts/blunt-hit` 8.2%、`ice/frost-nova` 4.1%、`shadow/dark-explosion` 3.0%、`lightning/zap-hit` 2.3%
  （规则会拦截前两个：boulder 751 px、blunt-hit 164 px 在最后一帧仍可见）。

验证：`node tools/check.mjs --strict impacts/splinter-burst weather/cinder-drift` → `2 pass, 0 fail, 0 warnings [strict]`，退出码 0；
`impacts/blunt-hit` → `164 px on the last frame (8.2% of peak, limit 100): the effect pops off`，退出码 1。

**全库 `--strict` 实测**（`work/strict-report.txt`，246 个特效）：

```
246 effects: 244 pass, 2 fail, 4 with warnings  [strict]
EXIT=1
```

- **2 个 fail**：`impacts/blunt-hit`、`nature/boulder` —— 上游自身的结尾 pop；
- **4 个 warning**：`weather/{clouds,falling-leaves,god-rays,storm}` 单帧 4.1–4.8ms 的慢帧（作者预算 <2ms，check 在 4ms 报警）；
- 说明这条规则确实能挑出"静态联系表看不出来"的问题，且不会误杀健康淡出（132/137 个一次性特效最后一帧已 <0.5%）。

---

## 7. 对自研管线的建议（合并两个特效的经验，按优先级）

| # | 建议 | 为什么 |
|---|---|---|
| 1 | **先造验收工具，再造生成能力**：`check`（确定性/接缝/出画布/结束即空/性能）+ 联系表 | 没有机器可判的验收，AI 生成的特效无法收敛 |
| 2 | **管线自带无 ffmpeg 的动图**（APNG / 动画 WebP） | 运动时序是当前唯一无法用静态图判断的质量维度 |
| 3 | **`render --at 0.20,0.30,1.20 --zoom 4`** 定点/多帧渲染 | 看清 hero 帧与 pop，别为两帧出整张表 |
| 4 | **`Painter` 入口加有限数守卫**，错误里带 `id/t` | 把「静默死循环」变成可诊断错误（本次真踩坑）→ ✅ 已做，`patches/painter.js` |
| 5 | **`check --strict`**：warning 也非 0 退出；强制 one-shot 在 `duration-0.15` 前已无可读像素 | 专治结尾 pop；让 CI 能拦 → ✅ 已做，`patches/check.mjs` |
| 6 | **`list.mjs --similar <draft>`**：按 tags/desc/core 助手打分提示撞车 | 原创任务里「找参考」容易变成「撞车」 |
| 7 | **AUTHORING 增加「道具型 one-shot」约定**（道具只在释放前存在、销毁后靠碎屑淡出、t=duration 必空） | 本次木桩就属于该类，但文档没有明确规矩 |
| 8 | **CLI 传 JSON 用文件/环境变量**，不靠 shell 引号 | Windows/quoted-JSON 是跨平台坑 |

---

## 8. 数据附录

| 项 | 值 |
|---|---|
| 特效 A 文件 | `work/pixelfx-sandbox/src/fx/impacts/splinter-burst.js`（311 行，46 帧，1.5s） |
| 特效 B 文件 | `work/pixelfx-sandbox/src/fx/weather/cinder-drift.js`（277 行，240 帧，8s，loop） |
| 联系表 | `work/pixelfx-sandbox/records/impacts/splinter-burst/contact.png`、`.../weather/cinder-drift/contact.png` |
| 换色/换 seed 验证 | `.../records/_palette-swap/{cold-harbour,seed-7,cinder-cold,cinder-seed11}/contact.png` |
| 渲染耗时 | B：2.98 s（240 帧 + 拼图，PNG 自编码）；A：640 ms（46 帧） |
| 质检耗时 | 2.25 s / 个 |
| 迭代轮数 | A 6 轮、B 5 轮 |
| 复现命令 | `cd work/pixelfx-sandbox && node tools/render.mjs weather/cinder-drift --zoom 3 && node tools/check.mjs weather/cinder-drift` |

*相关文档：[`01` 内核拆解](01-pixelfx-core-architecture.md)、[`02` 平台接入](02-platform-integration.md)、[`04` 横向对比](04-comparison.md)。*