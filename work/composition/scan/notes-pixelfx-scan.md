# Pixelfx 全量特效构成扫描与证据（pixelfx-scan）

调查对象：`references/pixelfx`（上游 patch-gg/pixelfx 固定 checkout，commit `5294518ce7c72e48b6100a744596e0acf57f2826`）。
数据契约：`work/composition/schema/CONTRACT.md`（§1 分类 / §3 资产 / §4 项目 / §5 depth）。

## 1. 交付物与命令

| 文件 | 说明 |
|---|---|
| `work/composition/scan/scan-pixelfx.mjs` | 零依赖 Node 扫描脚本；默认 = 静态扫描 + 逐条动态导入/出帧探针 + 4 个运行时样本；`--check` 重新生成并与磁盘 JSON 比对（不一致 exit 1）。chain cue 值、chain 转发的 drawBack、light buffer 使用与可播性都依赖动态 pass，因此没有"只静态"的生成模式（`--no-runtime` 会直接报错退出，避免写出降级数据） |
| `work/composition/data/pixelfx-assets.json` | 244 条资产（CONTRACT §3；features 额外带合并方要求的 `drawBackStyle` 字段） |
| `work/composition/data/pixelfx-project.json` | 项目记录（CONTRACT §4） |
| `work/composition/scan/overrides-pixelfx.json` | 23 条人工复核标记（depth=source + 复核结论）；未覆盖任何分类结果 |
| `work/tmp/pixelfx-scan/*.png`、`fireball-throw-probe.json`、`runtime-summary.json` | 运行时验证产物（临时目录，已 gitignore） |

实际跑过的命令（Node v25.8.1，Windows）：

```text
node work/composition/scan/scan-pixelfx.mjs            # 生成 + 自检，退出码 0
node work/composition/scan/scan-pixelfx.mjs --check    # 再生成并与磁盘比对：exit 0（数据可复现）
```

`--check` 全流程（含 4 个样本出帧 + PNG 编码）本机约 **11–13 s**（full run 实测 11.3 s）；其中枚举 + 静态解析约 0.5 s，其余是动态导入与出帧。

## 2. 枚举复核（244）

- `src/fx/index.js` 的 `effects` 映射解析出 **244** 个 id；对 `src/fx/<分类>/<名字>.js` 目录扫描同样得 **244** 个（排除 `_lib.js`；`index.js`/`categories.js` 不是特效），两个集合**完全一致**。21 个分类。
- commit 校验：实际 `git -C references/pixelfx rev-parse HEAD` = `5294518ce7c72e48b6100a744596e0acf57f2826`，与交接 SHA 一致。
- 244 条全部可被动态 `import` 并通过 `createFx` 实例化、`update+draw(back/front)` 出帧；`standalonePlayable` 全为 `true`（无 `unverified` 条目）。

## 3. 分类结果（实际计数）

| category | 数量 | 说明 |
|---|---|---|
| `choreographed` | **12** | 全部是 `moves/*`，全部调用 `chain([...])`；multi **8** / single **4**（共 31 个 cue，涉及 21 个不同子件模块） |
| `layered` | **178** | 有独立 back/front 层（drawBack）149（其中 80 个还同时有 ≥2 发射器）+ 仅因内部 ≥2 个独立发射器（无 drawBack）29 |
| `overall` | **54** | 单入口且无 drawBack、发射器实例 <2（46 pure + 8 sim） |
| `unverified` | **0** | 全部有条目/运行证据 |

depth：`source` **23**（人工逐条读过的 12 moves + 11 条抽样）、`batch` **221**、`sample` **0**。
形态：pure **112** / sim **132**。loop:true **108**。act 导出 **73**。actor（均为 2）**73**，其余 171 无 actor。
features.emitters 分布（构造点计数，`new Particles/Bits/Lights/Blazes`）：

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
| drawBack | 66 | **模块自带 149 = 66 export + 83 create-return**；加 12 个 moves 由 `chain()` 转发 → 运行时 161 | ✗ 口径差异，见下 |
| emitter 分布 | — | 0:124/1:11/2:68/3:36/4:5 | 与 lead 独立复核一致 |

**drawBack 66/149 差异来源**（重要）：docs/01 的 66 只数了顶层 `export function drawBack`，即纯函数型特效；
另有 **83 个模拟型特效把 `drawBack(p)` 写在 `create()` 返回对象上**（例如 `ice/frost-nova` L187、`explosions/barrel-explosion` L133），
运行时同样由 `createFx.draw()` 调用，docs/01 漏计。识别时不能只用 `grep drawBack`（会把 `blazes.drawBack(p)` 这类调用点也算进去）：
本脚本要求 `export function|const drawBack` 或**行首（允许缩进）`drawBack(` / `drawBack:`**，排除 `xxx.drawBack(` 调用。
244 条中另有 83 条确实没有后层（drawBackStyle=null）。`features.drawBackStyle`（合并方要求的等价字段）取值为
`export` 66 / `create-return` 83 / `chain` 12（moves，`src/core/chain.js` L37-38 把子件 drawBack 转发到同一 `draw(each,"back")`）/ null 83。

## 5. 12 个 moves 明细（cue 来自运行时捕获 + 源码逐条核对）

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

`controls`：chain cue 实际能控制 **start（t）、end（until，仅 9/31 个 cue 设了 until）、position（x/y，逐帧写回实例 options）、lifecycle（创建/更新/标记 over）**；
**不能**控制子件 anchor（子件用自身 `meta.origin`），也不能替换子件的内部状态。31 个 cue 中 7 个 cue 的 x 或 y 是源码函数（已按"源码字符串"记录，如 `(t) => 28 + (t - THROW) * SPEED`）。

**关键复核**：`src/fx` 内除 12 个 moves 外，没有任何效果 import 其它特效模块（`effectImports > 0` 的条目 = 0 个非 moves）。
即 Pixelfx 的"可独立实例化、按时间/位置调度的子件"**只存在于 moves**；其余 232 条都是单入口（layered / overall）。

## 6. 判据实现与易误判项

1. **枚举入口**：优先解析 `src/fx/index.js` 的 `effects` 对象键，并与目录扫描交叉验证；两者都有则只按 index 顺序输出（moves 在前，与源码一致）。
2. **meta 解析**：`export const meta = {...}` 与 `screenMeta({...})`（transitions 等）两种都支持；先定位 `export const meta =` 后的第一个 `{`，再做字符串/注释感知的括号配对；name/loop/actor/options 键从对象文本提取，并与运行时 `mod.meta` 交叉校验（不一致即报错）。
3. **形态**：`export function draw` → pure；`export function|const create` → sim（moves 的 `chain([...])` 属于 create）。无其它形态。
4. **drawBack 三种来源**（见 §4）：export 顶层函数 / create 返回对象方法 / moves 的 chain 转发；用行首约束排除 `xxx.drawBack(` 调用点（`barrel-explosion`、`big-explosion`、`small-explosion`、`meteor` 里都有 `blazes.drawBack(p)` 调用）。
5. **发射器计数**：只数构造点 `new Particles|Bits|Lights|Blazes(`，`new Rng` 不计。`Lights` 是 light 缓冲写入器，按 CONTRACT §3 也算发射器实例 → 出现 `Particles+Lights` 的 2 实例效果会判 layered；仅此原因（无 drawBack）判 layered 的有 **29** 条，已在项目 notes 说明，便于合并方按需重解释。
   注意 PowerShell `Select-String -SimpleMatch` 是按"匹配行"计数而非按出现次数，同一行两个 `new` 会少数 4 个构造点；本脚本按全局正则出现次数计（275）。
6. **additiveLight 判定**：先看模块源码（`new Lights` / `lights.add(` / `.glow(` / `.glowLine(` / `p.light(`），为 false 时再用运行时探针沿时间轴 12 个采样点渲染、检查 `frame.light` 是否被写入——因为部分特效（如 `fire/torch` 走 `_lib.burn()`）的光是在共享 helper 里写的，只读模块源码会漏判。
7. **chain cue 捕获**：不靠手写正则猜参数，而是用 `node:module registerHooks` 在加载 `src/fx/moves/*.js` 时把 `chain([...])` 换成本脚本的记录代理（代理内部仍调用真实 `chain`），从而拿到**运行时真实 cue 数组**（含 pistol-shots 用 `SHOTS.flatMap` 展开的 9 条、`until: THROW` 之类的常量求值结果）；子件模块则用「动态 import 的 namespace 对象恒等 `===`」映射回 effect id，不依赖源码文本。源码侧的 cue 对象字面量再用括号感知 parser 抽出 `palette: "PAL.fire"` 这类无法从运行时还原源码写法的 options。
8. **注释与字符串**：所有静态正则都在"注释替换为空格、保留偏移/换行"后的代码上跑，避免注释里的示例代码（如 `drawBack` 的说明、`new Particles` 注释）误计数。
9. **duration 表达式**（`HIT + 5.4` 等）按源码原样记录到 meta 的 static 证据 note 里（CONTRACT §3 的资产字段没有 duration）；运行时直接用导入后的 `meta.duration` 出帧/采样。
10. **moves 的 features.drawBack/emitters**：move 模块自身不绘制，drawBack 由 chain 转发（真），发射器数记 0；`additiveLight` 取"任一子件运行时写 light"。

## 7. 人工复核清单（23 条，depth=source）

理由与行号证据见 `work/composition/scan/overrides-pixelfx.json` 的 `effects[].review`（每条都会在资产 evidence 里追加一条 note 前缀为「人工复核」的 static 证据）：

- 12 个 moves 全部逐条读过：核对 cue 数量/时间/位置/options、act 与 cue 的时间对齐、子件是否在 244 条内。
- `ice/frost-nova`（layered 对照，见 §8）、`explosions/barrel-explosion`（4 个发射器 + create-return drawBack）、`ui/damage-number`（Particles+Lights 两层 + 数字本体）。
- 抽样覆盖四类：`fire/torch`（pure+loop，overall）、`fire/fireball`（pure，0 发射器，overall）、`holy/halo`（pure+onBody，overall）、`arcane/spell-charge`（pure+loop，overall）、`melee/sword-slash`（sim，1 发射器，overall）、`impacts/hit-flash`（sim，1 Lights，overall）、`ice/ice-crystal`（pure+export drawBack，layered）、`transitions/burn-away`（sim，2×Particles+Lights，无 drawBack，layered）。
- 复核结论：**没有条目需要人工改判 category**；脚本机械判据与人工阅读一致。唯一需要人工补充的是"多发射器"判据的解释（§6.5）。

## 8. 内部拆层对照：`ice/frost-nova` 为什么不能单播子件

- `src/fx/ice/frost-nova.js`：`export function create(o)`（L80，单个入口）→ 返回对象里有 `drawBack(p)`（**L187-193**）与 `draw(p)`（**L194** 起）。两个方法都读写同一份闭包状态（`t`、`sites`、`ps`/`bits`/`lights`、`released`）。
- `src/core/fx.js` **L76-83**：`createFx().draw(frame, layer)` 先 `if (layer !== "front" && impl.drawBack) impl.drawBack(p, tt, opts)`（layer=back），再 `if (layer !== "back") impl.draw(p, tt, opts)`（layer=front）。即"后层/前层"只是**同一个 draw 入口按 layer 分两次调用**。
- 因此 frost-nova 的 back 层（地面霜、背面冰晶、身后粒子）不是子件：没有独立模块文件/独立 `meta`/独立 `createFx` 入口，无法单独实例化、单独给时间或位置；`drawBack` 只是同一入口的另一层。内部 3 个发射器（L83 `new Particles`、L84 `new Bits` + `new Lights`）共享同一 update/闭包状态，也不能单独调度。→ `layered`（非 `choreographed`）。

## 9. 运行时验证摘要

命令：`node work/composition/scan/scan-pixelfx.mjs`（内部用上游 `references/pixelfx/tools/lib/fxlib.mjs` 的 `loadEffect` / `renderFrames` / `contactSheet`；零依赖，自带 PNG 编码）。

| 样本 | 帧数 / 非空帧 | 尺寸 @fps | loop | load+render 耗时 |
|---|---|---|---|---|
| ice/frost-nova（纯模拟 + drawBack，对照） | 103 / 102 | 288×192 @30 | 否 | 625.7 ms |
| moves/fireball-throw（3 子件 chain） | 205 / 193 | 356×244 @30 | 否 | 1314.9 ms |
| fire/torch（纯函数 loop） | 60 / 60 | 72×120 @30 | 是 | 198.5 ms |
| explosions/barrel-explosion（4 发射器 + drawBack） | 157 / 156 | 300×240 @30 | 否 | 1527.1 ms |

空帧位置已核对：frost-nova 仅末帧（t=3.4，融化结束）；fireball-throw 为空的是第 0-2 帧（t<0.08 蓄力开始前）与第 196-204 帧（招式收尾后）；barrel-explosion 仅末帧（t=5.2）。联系表：`work/tmp/pixelfx-scan/ice-frost-nova.png`、`moves-fireball-throw.png`、`fire-torch.png`、`explosions-barrel-explosion.png`（各 16 格，含角色/背景，肉眼确认火焰、冰晶、爆炸、角色受击均正常渲染）。

### fireball-throw 子件调度探针（`createFx` 记录代理，30 fps × 96 帧，`work/tmp/pixelfx-scan/fireball-throw-probe.json`）

父 move origin=(64,198)；探针记录每个子件实例的 create 时刻（父 move 的 t）与每次 draw 时的 `opts.x/opts.y`、`t`（下表 x 为帧空间值，括号内为去掉父 origin 后的局部 cue 偏移）：

| 子件 | create@父 t | draws | t 范围 | x | y |
|---|---|---|---|---|---|
| arcane/spell-charge（Palette=PAL.fire, seed=1） | **0.100** | 52 | 0.017–0.850 | 64（局部 0） | 198（局部 0） |
| fire/fireball（seed=2） | **0.967** | 28 | 0.008–0.442 | 97.67→245（局部 33.67→181） | 176（局部 -22） |
| explosions/small-explosion（seed=3） | **1.433** | 108 | 0.017–1.783 | 254（局部 190） | 198（局部 0） |

结论：三个子件在**不同父时间点被 chain 创建**（0.100 / 0.967 / 1.433 秒），且 chain 在每帧 draw 前把 cue 的 x/y 函数结果写进各自实例的 `options`（fireball 的 x 从 33.67 线性推进到 181，爆炸固定在 190）——这直接证明子件可被独立实例化并按时间/位置调度，是 `choreographed` 的运行证据；也证明 move 本身没有自己的绘制内容。

## 10. 限制与待核实

- 244 条中 221 条为 `depth=batch`：结构字段（meta/形态/act/drawBack/发射器/import）由脚本机械提取并用运行时导入交叉校验，但没有逐条人工精读绘制细节；分类判据是机械的（drawBack 定义 / ≥2 发射器构造点），个别"可辨识阶段"的边界（例如纯函数内部的多次子绘制）可能见仁见智，已在 reason 里写明依据。
- 运行验证只覆盖 4 个样本；其余 240 条只验证了 `createFx + 12 采样点 update/draw` 不抛错、light buffer 行为，未逐帧评估视觉质量。
- act 的时序/命中参数（docs/01 actTiming）未展开，只记录"是否导出 act"。
- docs/01 的 drawBack=66 已确认是"只数 export 形式"的漏计口径；建议报告中改用"模块自带 149 / 运行时 161"并注明差异。