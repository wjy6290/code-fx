# pixelfx 内核拆解：244 个像素特效是怎么用 2.6k 行代码跑起来的

> 研究对象：`references/pixelfx`（patch-gg/pixelfx，MIT，v0.3.1，约 1 万 star）
> 本文只谈**内核与工程结构**，平台接入见 [`02-platform-integration.md`](02-platform-integration.md)，横向技术路线对比见 [`04-comparison.md`](04-comparison.md)。

---

## 0. 结论摘要

1. **它不是"素材库"，而是一个微型渲染器 + 一套特效 DSL。** 素材库要做到 244 个特效得是几十万行资源量级；这里只用了 **2,646 行 core + 41,744 行特效代码**（平均 147 行/个）。
2. **核心只有两个缓冲区**：`color`（像素色，可不透明/抖动半透明/真半透明）和 `light`（加色光）。"像素画的高级感"有一半来自 `light` 这一层，而不是靠多画像素。
3. **特效分两类**：纯函数型 `draw(p, t, o)`（时间决定一切，天然无缝循环）和模拟型 `create(o)`（真粒子物理，120Hz 子步进保证任意帧率下一致）。精确计数：纯函数型 **112** 个、模拟型 **132** 个（互斥、无重叠；其中 12 个是 `moves`——由 `chain` 把别的特效串成连招），循环 **108** 个、带 `act` 的 **73** 个、带 `drawBack` 的 **66** 个。
4. **确定性是硬约束**：所有随机数来自 seed（mulberry32 + 无状态 hash），`check.mjs` 会直接判"同一 t 画两次结果不同"为 FAIL。这是"可反复迭代 + 可回放 + 可做网络同步/录像"的前提。
5. **`act` 层是他们真正的护城河**：把"身体表演（蓄力/冻结/受击/收招）"做成数据，和特效本体解耦，还能随精灵表一起导出给宿主引擎。业界特效库通常只管"火花"，不管"打击感"。
6. **工具链把"制作流程"也代码化了**：渲染联系表 → 看图 → 改 → 自动质检，这条回路是 AI 能持续产出合格特效的关键（详见 `03-authoring-log.md` 的实测）。

---

## 1. 数据模型：Frame 与双缓冲

```js
// src/core/fx.js
createFrame(w, h, ox, oy) → {
  w, h, ox, oy,                    // ox/oy: 该帧左上角在世界空间的位置（滚动/相机用）
  color: Uint32Array(w * h),       // 像素色，0 = 空；32 位整数按内存序排成 R,G,B,A
  light: Uint32Array(w * h),       // 加色光，0 = 无光
}
```

三个关键决策：

| 决策 | 做法 | 好处 |
|---|---|---|
| 32 位整数色 | 内存布局刻意与 `ImageData` 的字节序一致（`(a<<24)|(b<<16)|(g<<8)|r`） | `new ImageData(new Uint8ClampedArray(buf.buffer), w, h)` 零拷贝上屏；WebGL 直接 `texSubImage2D` |
| 颜色 0 表示"无" | `Painter.put()` 遇到 `c===0` 直接 return | 特效**永远不会擦除**已有像素，多层叠加天然安全 |
| 光独立成缓冲 | 光只做加色累加，不参与 alpha | 热核/边缘光不会把像素色"洗成灰"；同一份 color 可以配不同强度的光（`light` 选项 0..1+） |

`composite(f, out, bg, lightK)` 是唯一的合流点：

- `bg = null`：保持 alpha（导出透明精灵表用），此时若带光，会做一遍 **premultiply → 加光 → 除以新 alpha** 的处理，保证"加色光"在透明背景上也能读成亮。
- `bg = 颜色`：先做 color 的 alpha 混合，再 `min(255, c + light*lightK)` 加色。

`color` 里的"半透明"有三种，用途完全不同：

| 写法 | 实现 | 用在 |
|---|---|---|
| `p.px()` / `p.dot(x,y,c,a)` | alpha 走 **4×4 Bayer 有序抖动**（`BAYER[(sy&3)<<2|(sx&3)]`），只写整像素 | 硬边像素的淡出、余烬消散 |
| `p.blend()` | 真 alpha 混合（`blendPx`），保留结果自身 alpha | 烟雾、水汽、雾气这类"体积" |
| `p.light()` | 只写 light 缓冲 | 光晕、火花的核心亮度 |

> 这一点很值得抄：**"像素画需要抖动，体积感需要真 alpha"** 是两套东西，混用就出"棋盘格烟雾"（AUTHORING.md 明确把这列为质量红线）。

---

## 2. 坐标系统与像素对齐

- 特效在**局部空间**作画：`(0,0)` 是锚点（角色脚下、撞击点、火把底部、枪口），`x` 右 `y` 下，1 单位 = 1 px。特效不知道自己在屏幕哪里。
- `Painter.place(x, y, flip, angle)` 负责摆放：`flip` 镜像、`angle` 旋转。所有图形最终都走 `each(x0,y0,x1,y1,fn)`：把局部包围盒的 4 个角变换到屏幕空间求 AABB，然后**逐屏幕像素中心反变换回局部空间**，再判断是否在形状内。

```js
each(x0,y0,x1,y1, fn) {
  // 遍历屏幕像素 → fn(lx, ly, sx, sy)，lx/ly 是该像素中心的局部坐标
}
```

这带来两个不显眼但重要的性质：

1. **镜像/旋转永远落在整像素格上**（`cellX/cellY` 用 `Math.floor(toX(x+0.5,y+0.5))`），不会出现半个像素的模糊；
2. 形状的着色参数可以传**函数**（`c`、`a` 可以是 `(d, angle) => color`，`u/v` 沿形状参数化），这是"1px 级渐变/光照"能写出来的根本原因，而不是靠多贴几张图。

---

## 3. Painter：四层绘制 API

`src/core/painter.js`（353 行）是所有特效唯一依赖的画笔。按抽象层次分四层：

| 层 | API | 说明 |
|---|---|---|
| **像素** | `px / dot / blend / light` | 单像素，`dot` 抖动淡出，`blend` 真半透明，`light` 加光 |
| **形状** | `line / polyline / beam / circle / ellipse / ring / arc / rect / poly / tri` | 全走 `each`，颜色/透明度可传函数（`(d,angle)`、`(u,v)`） |
| **着色器** | `shade(x0,y0,x1,y1, fn)` | 逐像素 shader：`fn(x,y,out)` 返回颜色或写 `out.c/out.a/out.l/out.k`。`beam`、`ring`、`crystal` 都建在它上面 |
| **语义件** | `sprite(rows,pal,...)` / `text()` / `mask()` / `outline()` / `glow / glowLine / glowRing` | 字符画小 sprite（可直接写在源码里）、3×5/5×7 像素字体、剪影填充与描边、三种光 |

再加一个 `get(x,y)` 读回像素（"特效可以看见自己画了什么"），以及 `disc()`（真半透明圆盘，烟雾基础件）。

`Painter` 按帧缓存（`WeakMap`），`painterFor(frame)` 复用，避免每帧分配。

---

## 4. 特效运行时：`createFx`

```js
const fx = createFx(mod, { x, y, flip, angle, seed, palette, light, ...该特效自己的 options });
fx.update(dt);            // 推进
fx.draw(frame, "back");   // 角色之后 / 之前
fx.draw(frame, "front");
fx.stop(); fx.done();
```

它做的 6 件事：

1. **选项合并**：`resolveOptions(meta, o)` = `meta.options` ⊕ 调用方；任何"色板数组"型选项若长度与默认不同，自动用 `fit()` 重采样到默认长度（所以特效内部可以放心 `C[5]` 下标）。`meta.actor` 存在时自动注入 24×38 的 stock actor。
2. **模拟子步进**：`n = ceil(dt * 120)`，把一帧切成 n 步跑 `update`。**物理表现与宿主帧率无关**——30fps 和 144fps 下火花轨迹一致，这是很多 2D 粒子系统做不到的。
3. **时间语义**：循环特效 `t % duration`；一次性特效 `min(t, duration)`（AUTHORING 契约要求"t = duration 时必须画空"，`check.mjs` 会断言）。
4. **分层绘制**：`drawBack` → 角色后面；`draw` → 角色前面。粒子系统内部再按"软粒子(SMOKE/VAPOUR/DUST)或 PF.BACK 标记"自动分到 back 层。
5. **淡出**：`stop()` 记录 `stopAt`，之后 `p.fade` 在 0.3s 内线性到 0（循环特效用它优雅退场）。
6. **结束判定**：一次性看 `t >= duration`，循环看 `fade` 走完。

---

## 5. 两种特效形态（这是全库最重要的抽象）

```js
// A. 纯函数型（112 个）：帧 = f(t)，没有状态
export function draw(p, t, o) { ... }        // 可再加 drawBack
export function create(o) { ... }            // B. 模拟型（132 个）：状态机 + 粒子

// B 的返回
{ update(dt), draw(p), drawBack?(p) }
```

| | 纯函数 `draw(p,t,o)` | 模拟 `create(o)` |
|---|---|---|
| 适用 | 循环（火把、瀑布、传送门、极光）、时间函数形状（光束、护盾、扫描线）、有固定节奏的一次性（UI 弹出） | 一次性冲击（爆炸、命中、碎裂）、需要真实物理的（火花反弹、碎片翻滚、烟雾上升） |
| 循环无缝 | 数学上保证（`cycle` / `loopNoise` / `tileFbm` 滚动整周期） | 不适用（粒子有历史） |
| 任意跳帧 | 可以（录像/暂停后恢复/网络同步友好） | 不行（必须按顺序步进） |
| 代码量 | 通常更短 | 通常更长 |

为什么这个二分法重要：**它把"可静态化"的部分和"必须模拟"的部分分开**。前者可以随便 seek、可烘焙成表；后者用固定 120Hz 子步进换一致性。两者共用同一个 `meta`、同一个 `Painter`、同一条导出管线，所以库可以混装。

---

## 6. 工具箱 `sim.js`：把"逼真的便宜方法"标准化

`src/core/sim.js`（442 行，改编自 Hugo Duprez 的 MIT 代码）提供的不是通用粒子引擎，而是**12 种美术化的粒子类型**：

`P.SPARK`（速度拉伸的双色拖尾 + 重力 + 地面反弹 + 光）、`MOTE`（带暗尾）、`STREAK`（加速虚线，蓄能）、`FLAKE`（飘落小点，大的画十字）、`VAPOUR` / `DUST`（软半透明团，膨胀变淡）、`SMOKE`（三个软盘叠出"体+核+亮顶"，走 `SMOKE_RAMP`）、`FIRE`（火球沿 `FIRE_RAMP` 冷却，`PF.SMOKES` 死亡转烟）、`BRAND`（带火碎块，落地触发 `onLand` 生成火点）、`GRIT`（碎渣，反弹一次就停）、`EMBER`（上升游走冷却）、`STAR`（闪烁十字）。

配套件：

- `Bits`：刚性碎片，`SHARD`（一条线上的碎冰）/ `CHUNK`（带明暗面的方块，会翻滚、反弹、静止）/ `DRIP`（水滴，落地即消失）。
- `Lights`：光斑寿命数组，`k` 按 `(life/max)²` 衰减（**光是"啪"一下然后快速暗下去**，这就是打击感）。
- `Blazes`：在落点持续喂火苗的小火堆。
- 组合件：`sparkle()` 星芒、`flare()` 8 光芒、`band()` 倾斜平面上的环（`sy=0.16` 躺地上，`keep` 回调把后半环分到 back 层 → **伪 3D 深度**）、`crystal()` 有棱有面的冰晶/岩刺。

工程细节值得注意的两个：

- `spawn(kind, x, y, vx, vy, life, color, size, delay, flag)` —— **`delay` 让"编排"可以写在数据里**，不用自己写时间轴；`flag` 位掩码控制 `SMOKES/BIG/BACK`。
- `GRAVITY = 950 px/s²`，作者提醒 Hugo 原代码用世界单位（2 unit = 1 px），移植时要减半——这类"隐含单位约定"是跨库复用代码的主要坑。

---

## 7. 确定性：三种随机，各司其职

```js
new Rng(seed)          // mulberry32 有状态序列：给"每个粒子不同"用（spawn 时抽一次，之后只存结果）
rand(...ns)            // 无状态哈希：给"每像素/每帧可重复"用（噪声、抖动、闪烁）
rng(...ns)             // 由 hash 派生一个 Rng
```

- 模拟型特效里 `Rng` 只在 `create`/`spawn` 时用，之后粒子存的是数值，所以**同 seed 两次运行完全一致**（`check.mjs` 会跑两次比对）。
- 纯函数型特效里不允许用有状态 Rng，只能用 `rand/noise`：`noise(x, seed)`、`noise2`、`fbm`、`tileNoise`（**晶格按 px/py 周期重复**的噪声）、`tileFbm`、`loopNoise(phase)`（在噪声空间走一个圆 → 天然首尾相接）。
- `hash()` 是 32 位整数混合（`imul` + xorshift），跨平台一致，不受 JS 引擎实现影响。

> 这三件套是"纯代码特效"能工程化的核心：没有它，改一行代码后第 40 帧就变了，没法做回归对比，也没法让 AI 迭代。

---

## 8. 调色板系统：换色的正确姿势

`color.js` 内置 **23 套色相偏移的 ramp**（fire/ember/lava/smoke/dust/ice/water/electric/volt/poison/holy/heal/arcane/shadow/blood/earth/stone/gold/leaf/wood/metal/bone/neon/cyber/matrix/candy/night），全是"暗色偏冷/深、亮色偏暖/白"的 6~8 级梯度。

- `fit(ramp, n)`：把任意长度 ramp 重采样到 n 级（保留两端），所以特效内部可以硬编码 `C[5]`。
- `at(ramp, t)`：**不插值**，直接取级——"像素画是挑颜色，不是在两色之间渐隐"。
- `blend(ramp, t)`：插值，只给光用（光是连续量，可以平滑）。
- `scale(c, k)` / `mix(a,b,t)` / `luma(c)`：变暗、混色、感知亮度（`act.js` 用它做"特效色跟着身体明暗走"）。

`resolveOptions` 自动做重采样，所以换色对使用者就是一行：

```bash
node tools/render.mjs fire/torch --opts '{"palette":["#102","#215","#43a","#8cf","#fff"]}'
```

---

## 9. `act` + `rig`：动作编排层（约 1,000 行，是别人没有的部分）

### 9.1 骨架：3D 骨架 → 像素 sprite

`rig.js`（516 行）用一个**真 3D 骨架**（骨盆→脊柱→肩，骨长固定）解算姿势，再光栅化成 24×38 的像素角色：手/脚是"该去哪"的目标点，肘、膝、肩用 IK 解出来，深度决定谁在前。好处是角色能真的转身、扭腰、抬手过头，而不是"贴图换帧"。

- 姿势字段约 20 个（`POSE_KEYS`）：`x,y`（整体位移）、`crouch, lean, twist, turn, yaw`（身体）、`hx,hy`（头）、`fx,fy,fz / bx,by,bz`（近/远手目标）、`ffx,ffy / fbx,fby`（手指）、`weapon, sa, two`（武器与角度、双手握）、`armsFront, toeF, toeB, face, ghost, wl, wz, pull, nocked`。
- `STAND` 是默认站姿；`shortfall(pose)` 检查"手超出臂长多少"（>3.5px 就提示"把人往前挪"）。
- `posed(pose)` 输出该姿势的所有像素（`xs/ys/color/src/n` 与包围盒），`skeleton(pose)` 给出 3D 关节，`posedParts(pose)` 把每个部件单独画出来。

### 9.2 时间轴：12fps 步进 + 四种到达方式

```js
export const act = {
  target: { x: 76 },
  poses: [[-0.34, READY], [-0.04, {...}], [0.36, HIGH], [0.42, SLAM, "snap"], [2.6, EASE], [3.4, READY]],
  hits:  [{ t: 0.42, stop: 0.1, shake: 0.26, amp: 2, target: false },
          { t: 0.66, push: 0.9, straw: 6, skin: "ice", shiver: 1.7 }],
  dust:  [{ t: 0.42, x: 10, n: 5, dir: 1, c: "#d8f2ff" }],
};
```

- **时间是特效自己的时间**：`t=0` 是特效第一帧，负数 key = 蓄力（在特效开始前就动）。
- **姿势插值只插数字**，非数字字段在后一个 key 处切换；`hx/hy/lean/crouch/wl` 若后一个 key 没写会缓动回默认。
- **12fps 步进**：`stepped = t0 + floor((t-t0)*12)/12` —— 四肢按 1/12 秒的格跳，读起来像手绘 sprite；而脚下的位移 `x,y` 保持平滑。这是"Hollow Crown"的技能演出做法（MIT）。
- 到达方式：默认 smoothstep、`"out"`（快进慢停）、`"in"`、`"snap"`（保持上一姿势，到点瞬间切换）、`"line"`。
- `isHeld()`：两个相邻 key 几乎一样且间隔 >0.4s 时，自动加"呼吸"（上下 1px 微动），没人让它动时角色不会像木头。

### 9.3 受击：冻结、震屏、弹簧靶

`Target` 是一个**弹簧阻尼系统**：`omega += (-60*theta - 3.4*omega)*dt`，命中给 `omega += push`，角度被 clamp 在 ±0.4 rad；再叠加 `flash`（白闪）、`skin`（char/ice/shadow/holy/red/shock/poison 染色）、`shiver`（受击抖动）、`straw`（草屑飞溅，落地停住）。

`hits` 每条的字段就是"打击感参数表"：`t`（命中时刻）、`stop`（冻结秒数，0.03~0.2，超过 0.3 会被 check 提示"像卡住"）、`shake/amp`（震屏时长与幅度）、`push`（弹簧推力）、`straw`（草屑数）、`flash`、`skin`、`shiver`、`at`（打第几个目标）。

### 9.4 `onBody`：让特效"跟着身体动"

这是最巧的一段（`createAct.draw()` 里约 120 行）：

1. 把特效先画到一张**站立姿势**的临时帧上（`A`），再把 stock actor 画上去（`B`，包含了特效对身体的染色/描边）；
2. 用预先算好的 `NEAREST[38*24]` 查表：站立 sprite 的每个像素 → 姿势 sprite 里"最近的、属于身体的那一格"；
3. 逐像素搬运，并用 `carry()` 按**目标像素自身明暗**调整亮度（`k = clamp(lum(own)/lum(rest), 0.45, 1.5)`），于是冻住/中毒/扫描线这些效果会跟着角色一起弯、一起转，且高光仍在受光面；
4. 身体之外的像素（地面霜、冲击波）按"腰带以上跟身体走、以下留在地上"的 `shiftOf(ly)` 规则处理（`follow: 0` 可关掉跟随）；
5. 残影（`ghost`）不写 color 而写 **light 缓冲**，所以残影只会"发亮"，不会把后面糊成一片灰。

### 9.5 数据契约：`actTiming(act)`

给"有自己角色"的游戏用，不跑这套 rig 也能拿到演出数据：

```js
{ windup, recovery, onBody, targets: [x...], hits: [{t, freeze, shake, amp, push, skin, at}], poses: [{t, how, pose}] }
```

这个对象会被写进精灵表 JSON 的 `meta.pixelfx.act` 里。所以一个 Godot 项目可以：**只吃精灵表 + 读 JSON 里的 windup/freeze**，然后用自己的角色动画实现同样的打击感——零 JS 参与。

---

## 10. 组合层：`chain` / moves

`chain.js` 让"招式 = 特效的序列"：

```js
export const create = chain([
  { fx: charge,   t: 0.08, until: THROW, palette: PAL.fire },
  { fx: fireball, t: THROW, until: HIT, x: (t) => 28 + (t - THROW) * SPEED, y: -22 },
  { fx: blast,    t: HIT,   x: TX },
]);
```

- 每个 cue 有 `t`（开始）、`until`（结束）、可选的 `x(t)/y(t)` 位置函数（飞行物就是这么做的）、`palette` 覆盖。
- `shiftKeys` / `shiftHits` 把别的特效的 `act` 平移复用——"12 个 moves 串联 244 个特效"靠的就是这些。

---

## 11. 输出管线（tools/）

```
loadEffect(id)  →  import() 时加 ?v=mtime 破缓存，补默认 meta
      ↓
renderFrames   →  按 fps 逐帧：clearFrame → draw(bare) / draw(shown,"back")+actor+draw(shown,"front")
      ↓            →  composite() 出 RGBA；bare 帧保留透明度供精灵表用
      ├─ contactSheet → 拼格 + 标签 + 像素文字 → 自写 PNG 编码（tools/lib/png.mjs，仅用 zlib，零依赖）
      ├─ spriteSheet  → 透明网格 PNG + Aseprite JSON（frames/rect/duration + meta.pixelfx{id,fps,loop,pivot,columns,act}）
      └─ writeVideo   → 原始 RGBA 管给 ffmpeg 出 GIF/MP4（可选，没有 ffmpeg 就跳过）
```

两个不起眼但很实用的工具行为：

- `edgeFade()`：把画布边缘 8px 的光渐隐，否则在游戏里会看到"一个方形的光斑"。
- `isScreen(meta)`：`size ≥ 320 且 16:9` 的特效（转场、天气）视为全屏，不做边缘淡出。

---

## 12. `check.mjs`：把"眼睛才能发现的问题"变成断言

216 行，跑全库约几百毫秒到几秒。检查项：

| 类别 | 具体断言 |
|---|---|
| meta 完整性 | name/desc(≥12 字符)/tags/size(8..480)/origin/duration(0..12s)/bg 合法；options 不得占用保留字 `x,y,flip,angle,light` |
| 确定性 | 源码里出现 `Math.random` 直接 FAIL；同一 t 画两次必须完全一致；模拟型同 seed 跑两遍必须一致 |
| 出画布 | 画布外扩 24px 的缓冲里统计溢出像素（还会换 2/3/7 三个 seed 复查），提示"加大 size 或移 origin" |
| 一次性收尾 | `t = duration` 时画布内必须 0 像素 |
| 循环接缝 | 逐帧对比，最后一帧→第一帧的变化量不得超过"正常相邻帧变化"的 2 倍（且 >12px 才算问题） |
| 短色板 | 传 4 级 palette 时不能画出 `undefined/NaN` 颜色（抓没走 `fit()` 的代码） |
| 性能 | 单帧中位数 > 4ms 警告（README 的预算线是 2ms） |
| act 数据 | key 时间递增、pose 字段名合法、命中时间落在 act 内、`stop > 0.3s` 警告、循环 act 首尾手部差 > 2px 警告、相邻 12fps 步手部跳动 > 30px 警告、`shortfall > 3.5px` 提示"人往前挪"、act 必须能跑完 |

> 这套检查是"AI 能独立迭代"的基础设施：模型看不见 12fps 的手部跳变，但脚本能。

---

## 13. 量化与工程指标（实测/统计）

| 指标 | 数值 |
|---|---|
| core | 15 文件 / **2,646 行（含空行）· 2,541 行非空 · 2,410 行代码** / 130 KB 源码，**零运行时依赖、零 DOM、零 Node API**（口径说明：`04-comparison.md` 里的 2,541 行即"非空行"口径） |
| 特效 | 244 个 / 21 分类 / 41,744 行；最长 412 行（`spawn/summon-rise`），平均 147 行 |
| 分类分布 | 每类 10~13 个（刻意均匀，方便按主题整包导出） |
| 依赖 | 仅 devDependency: esbuild（打 gallery 用）；GIF/MP4 需要系统 ffmpeg（可选） |
| 帧率 | 特效 `meta.fps` 多 30/60；模拟步进固定 120Hz；act 姿态 12fps |
| 画布 | 特效多为 96~320px 宽，转场 320×180；超出由 `meta.size` 约束 |
| 性能 | 作者预算 <2ms/帧；check 在 4ms 报警 |
| **实测帧成本**（Node v25，`draw + composite`） | `ice/frost-nova`（288×192，模拟型，205 帧）：**中位 0.70ms / p90 1.78ms**；`fire/torch`（72×120，纯函数）：0.46ms；`melee/sword-slash`（136×104）：0.16ms |
| **实测确定性** | 同 seed 两个实例各跑 90 帧后，`color`/`light` 两个缓冲逐字节相同 ✅ |
| **实测宿主无关** | 纯 Node（`document`/`window` 均 undefined）下直接 import core 并出帧 ✅，脚本见 `work/verify-core-node.mjs` |
| 包管理 | **未发布到 npm registry**（`registry.npmjs.org/pixelfx` 返回 404），只能 `npm i github:patch-gg/pixelfx` 或直接拷源码 |

---

## 14. 设计取舍与已知的坑

1. **没有帧间插值**：像素画不插值。所有"顺滑"都靠 12fps 姿态步进 + 1~2 帧白热帧 + 缓动函数在数值层实现。
2. **光是加色的，不是混合模式**：`composite` 只在最后一步加光。想用 `screen/overlay` 这类混合，得自己改 `composite`。
3. **一帧共享两块 buffer**：多特效叠一帧时按 `drawBack / 角色 / drawFront` 三段绘制顺序，**深度由调用方决定**，特效内部没有 z 序（`band()` 用 `keep` 回调手动分前半环/后半环）。
4. **合成器不处理"角色遮挡"**：`draw(frame,"back")` 只是"画在角色之前"，需要宿主自己先画特效 back、再画角色、再画特效 front。
5. **`meta.size` 是硬边界**：`check` 只警告溢出，真溢出到游戏里就是被裁掉。光晕尤其容易溢出（`glow` 半径大），所以要留边。
6. **`onBody` 依赖固定的 24×38 站立 sprite**：换成自己的角色尺寸，`NEAREST` 映射表和 `REST_MASK` 就得重建（`act.js` 顶部是硬编码 24/38）。
7. **`rig` 的姿势是"美术调出来的"**：`act` 里的常数（`fx: 12, fy: -19`）都是按 24×38 手调的经验值，换体型/比例就要重调，不能自动适配。
8. **palette 长度假设**：特效内部若直接 `palette[6]` 而不走 `fit()`，短色板会画出 undefined——`check.mjs` 专门抓这一条，说明这个坑很常见。
9. **`Painter.line()` 遇到 NaN 会死循环（实测确认，core 真 bug；本项目已修复）**：`line()` 用 `for(;;)` + `if (sx === ex && sy === ey) break` 收尾，一旦任一坐标是 `NaN`（例如姿势/旋转角字段忘了初始化），`NaN !== NaN` 永远不成立、步进也不推进 → 进程 100% CPU 挂死且无报错。`each()` 因为先夹了画布范围不会挂，唯独 `line()` 会。**修复方式**：`patches/painter.js` 在入口加 `if (!Number.isFinite(...)) throw ...`，由 `tools/setup.mjs` 自动覆盖进沙箱；验证与细节见 [`03`](03-authoring-log.md) §6。

---

## 15. 如果要自研内核：分阶段最小可行集

按"删到不能再删"的顺序，每一层都能独立产出价值：

| 阶段 | 内容 | 代码量级 | 能做什么 |
|---|---|---|---|
| **MVP-0** | `Frame`（双 buffer）+ `Painter`（px/dot/blend/line/ring/glow/shade）+ `composite` | ~500 行 | 纯函数型特效：火焰、护盾、传送门、UI 闪光；可无缝循环 |
| **MVP-1** | + `math`（Rng/hash/noise/fbm/tile/loopNoise/ease）+ `color`（ramp/fit/at/scale/luma）+ 粒子与碎片 | +700 行 | 一次性冲击：爆炸、命中、碎裂、烟尘 |
| **MVP-2** | + 骨架/姿势/act（可先用 2D 关节或直接帧动画代替）+ 打击感参数 | +1,000 行 | 带角色表演的招式；这是"看起来像游戏"的分水岭 |
| **MVP-3** | + 导出（精灵表/图集 JSON）+ 自动质检 + 联系表渲染 | +500 行 | 形成"看图迭代"的闭环，才能交给 AI 批量生产 |

对比：pixelfx 的 core 是 2,646 行，其中真正"不可替代"的约 1,700 行（painter + fx + sim + math/color），其余（rig/act/chain/actor/font/scene）是增强层。

---

## 16. 可直接复用 / 需要改写 / 不要照抄

**直接复用（MIT，抄代码或抄结构都行）**

- 双 buffer（color + light）+ 32 位色 + `ImageData` 兼容的内存布局；
- `put()` 忽略 0 → 特效永不擦除的叠加语义；
- Bayer 抖动 alpha（硬像素淡出）+ 真 alpha（体积感）两套并存；
- `each()` 的"逐屏幕像素反变换"实现（旋转/镜像像素精确）；
- `resolveOptions` 的 palette 自动重采样（`fit`）；
- 三种随机（有状态 Rng / 无状态 hash / 循环噪声 `tileNoise`/`loopNoise`）；
- `check.mjs` 的检查项清单（即使不用它的代码，这套断言值得照抄）；
- 精灵表 JSON 里附 `meta.pixelfx`（fps/loop/pivot/act 时序）的做法。

**需要改写**

- `sim.js` 的粒子类型偏"火焰/魔法"审美，做科幻/机械/水体会需要另一套 `P`；
- `act`/`rig` 强绑定 24×38 灰模，要接自己的角色必须重做映射；
- `composite` 只支持"色 + 加色光"，要做 bloom/调色/描边得换实现（或上 WebGL）。

**不要照抄**

- 用 `Math.random` / `Date.now` 的任何"看起来能用"的写法（破坏确定性）；
- 把 smoke 画成抖动棋盘格（AUTHORING 明列为红线）；
- 一次性特效"到时间突然消失"（必须画空/淡出）；
- 在特效里直接读屏幕像素做逻辑（`get()` 只适合少数"看见自己"的效果，会破坏纯函数性）。

---

*参考：`references/pixelfx/docs/AUTHORING.md`（作者契约与质量红线）、`references/pixelfx/src/core/*`、`references/pixelfx/tools/*`。行数与计数由本次实测（脚本 `work/count.mjs`、`work/verify-core-node.mjs`）得出，与 README 的 244 个特效一致。*