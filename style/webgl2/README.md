# WebGL2 写实特效线 · 雷击 / 火球投掷

> 第三风格线 spike：在 `pixelfx` 像素线与 `canvas2d` 卡通线之外，用**纯 WebGL2 + 程序化画法**做两个写实风格、
> 可实时播放、可任意 seek 的一次性特效，并抽出两项共用的最小渲染底座。
> 两项均以桌面浏览器为基线（设计画布 960×540），角色动画由宿主负责。

| 条目 | `referenceEffectId` | 形态 | 时长 | 落地 |
|---|---|---|---|---|
| `webgl2:lightning-strike` | `pixelfx:lightning/lightning-strike` | 一次性 | 3.0s | 地面法阵预兆 → 阶梯先导 → 主闪 + 两次复闪 → 裂纹/焦痕/烟冷却 |
| `webgl2:fireball-throw` | `pixelfx:moves/fireball-throw` | 一次性 | 4.2s | 手位聚火 → 抛物弹道飞行 → 目标爆发 → 烟柱/余焰/余烬衰减 |

# 截图在 `work/tmp/fx-webgl2/shots/`（gitignored，可再生；首击 0.80s / 命中 1.43s 等关键帧见 §7）。

---

## 1. 目录

```
style/webgl2/
├─ catalog.js                 宿主唯一入口：entries[]（纯模块，导入零副作用）
├─ API.md                     冻结接口契约（目录 / create·render·dispose / 错误码 / 调试 API / 锚点时序 / 验证口径）
├─ README.md                  本文件：接入、降级、时序映射、验证与性能、出处
├─ base/                      两项共用的最小渲染底座（自有 GLSL 与资源管理）
│  ├─ engine.js               Engine：时间驱动、尺寸/生命周期、HDR 场景、bloom 合成、timer query、上下文丢失恢复
│  ├─ gl.js                   上下文/能力检测、Program、FBO/纹理/Buffer、可选扩展降级
│  ├─ post.js                 bright pass → 两级降采样高斯 blur → ACES/曝光/暗角/grain → RGBA8 present
│  ├─ glsl.js                 噪声/fbm/域扭曲、设计坐标变换、ACES 等公共 GLSL 片段
│  ├─ particles.js            实例化软粒子（加色 fire/spark/ember/glint + alpha smoke，程序化 fbm 侵蚀软边）
│  ├─ lines.js                实例化加色线段/辉光条（闪电通道/裂纹/冲击环）+ alpha 阴影线段（焦痕）
│  ├─ fullscreen.js           全屏 pass 与三角形
│  ├─ palette.js              hex → 线性色、任意长度 palette → 8 阶 ramp
│  ├─ rand.js                 确定性整数 hash / xorshift RNG（无 Math.random）
│  ├─ math.js / errors.js     数学工具 / 宿主可识别错误
├─ effects/
│  ├─ lightning-strike.js     雷击特效（自有 BG/环境 shader + 程序化闪电几何 + 裂纹 + 粒子编排）
│  └─ fireball-throw.js       火球投掷（自有 dusk 环境 shader + 闭式弹道/尾迹 + 爆发 + 余焰）
├─ preview.html               独立桌面预览页（单 canvas）
├─ preview/                   预览页逻辑（preview.js / stats.js）
├─ serve.mjs                  零依赖静态服务器（服务仓库根目录，默认 :8125）
└─ verify/                    浏览器验证 harness + CDP 驱动 + 报告脚本（零依赖）
```

**写入边界**：本目录之外没有改动。`gallery/` 两份生成产物与主线合并由 Codex 统一处理。

---

## 2. 快速运行

```bash
# 静态服务器（服务仓库根目录，因为 preview 要 import ES module）
node style/webgl2/serve.mjs                 # → http://127.0.0.1:8125/style/webgl2/preview.html

# 浏览器全量验证（自动找 Chrome、起静态服务器 + headless Chrome、CDP 驱动、写报告）
node style/webgl2/verify/run.mjs            # 产物在 work/tmp/fx-webgl2/（report.md / report.json / shots/）
```

预览页：两项可选；播放/暂停/重播/时间滑杆/键盘（空格、R、←/→）；seed 输入；palette 切换；
状态栏（WebGL2/HDR/timer、GPU renderer、canvas 像素尺寸、effect/seed/palette/时间）；
性能 HUD（CPU 提交 median/p95、rAF 间隔 median/p95、GPU timer median/p95 + 有效/总样本；不可测时显示原因）；
不可用原因（错误码 + message）；上下文丢失/恢复按钮。

截图/复现 URL 参数：`?effect=<id>&t=<sec>&seed=<n>&palette=<name>&frozen=1`（冻结单帧）、
`?nogl=1`（模拟 WebGL2 不可用）、`?ldr=1`（模拟无 float color buffer 扩展）、`?notimer=1`（模拟无 timer query）。

---

## 3. 宿主接入（画廊 / 游戏）

### 3.1 入口与生命周期

```js
import { entries, PALETTES, FxError, FX_ERROR } from "./style/webgl2/catalog.js";

// 1) 只拿元数据：不创建 GL 上下文、不访问 DOM（画廊构建时可在 Node 里 import）
const entry = entries.find((e) => e.id === "webgl2:lightning-strike");

// 2) 卡片真正可见时才创建实例；context 只在这里获取
let inst = null;
try {
  inst = entry.create({ canvas, seed: 5, palette: "storm" }); // palette 也可以是 hex 数组
} catch (err) {
  if (err instanceof FxError && err.code === "webgl2-unavailable") {
    showCardFallback(err.message); // 局部报错，页面其余部分不受影响
    return;
  }
  throw err;
}

// 3) 时间轴由宿主调度：move/pause/seek/replay 全部交给 render(t)
inst.render(0.8);          // 渲染 0.8s；越界/丢失/已 dispose 返回 false
inst.render(0.8);          // 同一 seed/time 同机同浏览器逐字节一致
inst.render(2.5);          // 任意跳转，不依赖上一帧
inst.render(3.0);          // t === duration → 全透明空帧

// 4) 卡片离开视口/切换特效时释放；同一 canvas 可立刻创建下一实例
inst.dispose();            // 可重复调用；释放 program/buffer/texture/fbo 与监听器，不销毁 canvas 上下文
inst = entries[1].create({ canvas, seed: 7 });
```

**单 canvas 复用（画廊推荐）**：整页只保留 1 个 WebGL2 预览 canvas（详情页/hero 位），
切换特效时 `dispose()` 旧实例 → 同一 canvas 上 `create()` 新实例。不要给每张卡片各建一个上下文——
浏览器对同时存活的 WebGL 上下文数量有限制（不同浏览器 8–16 个），且上下文切换有成本。
若确需并行多个可见预览，建议 ≤4 个并复用同尺寸 canvas。

### 3.2 约定

- **确定性**：画面只由 `(seed, palette, canvas.width/height, t)` 决定。粒子/几何全部是**闭式函数**
  （由 seed 预生成出生时间/速度/参数，`render(t)` 时按年龄求位置），不是逐帧模拟，所以倒序/任意跳转/重播都一致。
- **尺寸映射**：内部固定 960×540 设计坐标，按 `cover`（等比、居中裁切）映射到 canvas 像素；
  宿主应设置 `canvas.width/height`（而不是只改 CSS 尺寸），尺寸变化时渲染目标自动重建。
- **透明度**：有效时段内为不透明场景（含环境背景）；首尾有 alpha 淡入/淡出；`t < 0 || t >= duration` 为
  全透明空帧（RGBA 全 0）。画廊按普通 canvas 合成即可（输出直通 alpha）。
- **一次性**：`loop: false`；播放循环由宿主调度（到 duration 后由宿主重播或停住）。
- **配色**：每项提供命名 palette（见 `PALETTES`），也可传任意 `#rrggbb` 数组（任意长度，内部重采样成 8 阶线性 ramp）。
  默认 seed / palette 见 §6。

### 3.3 错误、降级与上下文丢失

| 情况 | 表现 | 宿主处理 |
|---|---|---|
| 不支持/禁用 WebGL2 | `create()` 抛 `FxError`，`code = "webgl2-unavailable"` | 卡片局部显示不可用原因；不要重试创建 |
| 可选扩展缺失（float color buffer） | 自动降级 LDR（`inst.status().hdr === false`），仍可播放，泛光阈值按 LDR 重标定 | 可继续使用，或提示「降级渲染」 |
| 可选扩展缺失（timer query） | `inst.getGpuStats()` → `available:false, reason`；预览 HUD 显示「GPU 时间不可测」 | 只报 CPU/rAF，不要伪造 GPU 数值 |
| 上下文丢失 | 停止绘制（`render()` 返回 false），监听 `webglcontextlost/restored`，恢复后重建全部资源 | 可直接等自动恢复；也可 `dispose()` 后重建实例 |
| dispose 后再 render | 返回 false，不抛错 | — |

`create()` **初始化失败**（如 shader 编译/链接失败）时，会按获取顺序**回滚本次创建已经取得的全部 GL 资源**
（program / shader / buffer / VAO / texture / framebuffer / query）并移除监听器，保留最初的宿主可识别
`FxError`（如 `code = "shader-compile"`，message 含失败阶段与 label）；**不会销毁 canvas 上下文，也不会删除
宿主事先创建的对象**。同 canvas 用正常参数可立即重新 `create()`（验证见 §7.2、§7.3）。

`dispose()` 释放 Program 时会读取 native `CURRENT_PROGRAM`：**只有当前绑定正好是本实例持有的该 Program 时才先
解绑再删除**（WebGL 对仍绑定的 Program 会延迟实际释放）；若当前绑定是宿主或其他实例的 Program，则保持其绑定、
`isProgram` 与 `DELETE_STATUS` 不变。`dispose()` 幂等，dispose 后当前实例不再绑定任何 Program。

上下文丢失恢复的内部行为：`preventDefault()` → 标记 lost → 恢复事件里**重新探测能力**（扩展在丢失后失效）
→ 重建 program/FBO/纹理/buffer → 继续按 `render(t)` 播放。宿主侧也可以选择「丢失即销毁重建」，
两条路径都验证过（见 §8）。

### 3.4 调试/验证扩展（宿主可忽略）

```js
inst.status();        // { id, duration, seed, palette, width, height, webgl2, hdr, timerQuery, renderer,
                      //   capabilities, lost, recovered, disposed, frames, lastDrawMs, error }
inst.readPixels();    // 上一帧最终 RGBA8（canvas 像素尺寸）
inst.hashFrame();     // readPixels 的 FNV-1a 32 位哈希（确定性回归用）
inst.getGpuStats();   // { available, reason, samples, totalSamples, disjointSamples, medianMs, p95Ms }
inst.loseContext();   // / restoreContext()：WEBGL_lose_context 调试用（不支持返回 false）
```

`readPixels()` 读的是引擎内部呈现 FBO（RGBA8），不是默认帧缓冲，因此**不需要 `preserveDrawingBuffer`**，
且与提交给 canvas 的内容一致。完整契约见 [API.md](API.md)。

---

## 4. 渲染底座（只做两项共用的能力）

- **时间驱动**：`Engine.render(t)` 是纯函数；所有特效共享同一套尺寸/时间/资源/后处理调度。
- **HDR 场景 + 降采样泛光**：RGBA16F 场景 FBO → 亮度阈值 bright pass → 半分辨率 + 四分之一分辨率两级高斯 blur
  → 合成时 ACES-ish tone map、曝光、暗角、确定性 grain/dither。缺失 float color buffer 时自动降级 RGBA8。
- **程序化噪声**：值噪声 + fbm + 域扭曲（GLSL，自有实现），用于云、烟、火、地面材质；无贴图资源，运行时生成。
- **软粒子**：实例化 billboard，加色（fire/spark/ember/glint）与 alpha 烟两遍；片元用 fbm 侵蚀软边，
  避免「圆形贴图」感。运动全部闭式，可 seek。
- **实例化线段/辉光条**：给闪电通道、分岔、地面裂纹、冲击环、湿地面反射用；alpha 线段另画焦痕。
- **确定性**：整数 hash（`Math.imul`）做 seed 派生，无 `Math.random`；同一机器相同 seed/time 可逐字节一致。
- **资源与生命周期**：每次 `create()` 的资源归属清晰：effect pass 与底座对象按获取顺序登记，`dispose()` 逆序释放；
  `_build()` 中途失败时按同一逆序回滚本次已取得的资源并重新抛出原始 `FxError`（构造失败不泄漏 GPU 对象，
  也不影响宿主对象与 canvas 上下文）。所有 program/buffer/texture/FBO 由 Engine 统一持有并在 `dispose()` 释放；
  `create` 之外不创建上下文；上下文丢失/恢复、尺寸变化、timer query 都在底座内处理。

---

## 5. 与参考的时序映射

参考源码：上游 `patch-gg/pixelfx` @ `5294518ce7c72e48b6100a744596e0acf57f2826`（MIT，见 §9），
实际读取自 `work/pixelfx-sandbox/src/fx/`（`node tools/setup.mjs` 生成）。

### 5.1 `webgl2:lightning-strike`（3.0s，完全对齐参考时长）

| 参考（3.0s） | 本实现 | 说明 |
|---|---|---|
| 0.48s 先导开始、0.76s 首击 | 0.48 / 0.76 | 同 |
| 1.04s、1.26s 两次复闪（k=0.8 / 0.55） | 1.04 / 1.26（同 k） | 同；复闪前 ~0.06s 有下行先导 |
| 0.76–0.8 地面法阵烧掉、0.46–0.66 环境变暗 | 同 | 法术阵在 0.92s 前完全消失，交接给裂纹/焦痕 |
| 裂纹在首击后 0.35s 内展开、2.3s 后冷却 | 同 | 裂纹 front = REACH × easeOutCubic((t-0.76)/0.35) |
| 通道在末次闪击后自上而下崩解 | 同 | 每个通道采样点有自己的崩解时刻 |
| 时长 3.0s，结束即空 | 同 | 2.78–3.0s alpha 淡出，t≥3.0 全透明 |

锚点：`origin = [480, 442]` = 地面锁定中心 = 落点 = 裂纹/焦痕扩散中心（三者同位，不漂移）。

### 5.2 `webgl2:fireball-throw`（参考 6.81s → 本实现 4.2s，尾部压缩）

参考源码：`THROW = 0.95, FLY = 0.46, HIT = 1.41`，`duration = HIT + 5.4 = 6.81s`；
其中 `HIT + 4.8s` 的受击/脱焦收尾由上游 `act` 的角色动作层处理，本交付为**纯视觉特效**（角色由宿主负责），
因此去掉角色收尾并把纯视觉尾段从 5.4s 压缩到 **2.79s**（`HIT + 2.79 = 4.2s`）：

| 参考 | 本实现 | 说明 |
|---|---|---|
| 0.08s 开始蓄力 | 0.08s | 同 |
| 0.95s 发射（`act` 同时给角色甩手） | 0.95s | 同；角色动作由宿主负责 |
| 1.41s 命中（`act` 给 hit-stop/受击/flinch） | 1.41s | 同；受击表现交给宿主 |
| 1.41s–1.59s 角色受击 snap | 1.41s 命中白闪 + 冲击环 + 爆燃 | 视觉命中不变，角色收尾不在本特效 |
| 尾部烟/余焰到 6.81s | 尾部烟/余焰到 4.2s（压缩比 5.4 / 2.79 ≈ 1.94×） | 纯视觉元素按压缩比做时间映射：参考 `HIT + Δ` → 本实现 `HIT + Δ / 1.94` |
| 时长 6.81s | 4.2s | 3.95–4.2s alpha 淡出，t≥4.2 全透明 |

> 依据：去掉 `act` 后尾部只剩烟/余焰/余烬，继续拉 5.4s 会变成「空等」；压缩后命中时刻、蓄力/发射/命中
> 三个核心锚点完全不变，观众可对齐跨风格/跨版本的关键帧。若宿主需要完整 6.81s，把尾部时间按上表映射即可。

锚点（设计画布像素）：

| 锚点 | 坐标 | 用途 |
|---|---|---|
| 施法者地面锚点（`origin`） | `[240, 430]` | 宿主摆角色/定位特效的根 |
| 施法手位（聚火/发射） | `[252, 322]` | 蓄力球心、发射起点 |
| 目标落点（地面） | `[700, 430]` | 地面目标标记环中心、地面冲击环中心 |
| 爆发中心 | `[700, 402]` | **飞行末端 = 爆发中心**（弹道终点与爆炸中心连续） |

弹道：`x = lerp(Hx, Ix, u)`，`y = lerp(Hy, Iy, u) - 40·sin(πu)`，`u = (t-0.95)/0.46`；
尾迹沿同一路径的闭式位置生成，因此飞行末端与爆发中心无跳变。

---

## 6. 条目元数据（catalog.js）

| 字段 | `webgl2:lightning-strike` | `webgl2:fireball-throw` |
|---|---|---|
| `category` | `lightning` | `moves` |
| `duration` / `loop` | 3.0 / false | 4.2 / false |
| `size` | `[960, 540]` | `[960, 540]` |
| `origin` | `[480, 442]` | `[240, 430]` |
| 默认 seed | `5` | `7` |
| 默认 palette | `storm` | `inferno` |
| 可选 palette | `storm / plasma / toxic / solar` | `inferno / frostfire / toxic / holy` |
| tags | lightning, electric, storm, strike, ground, impact, one-shot, realistic, webgl2 | fire, fireball, projectile, throw, spell, impact, one-shot, realistic, webgl2 |

palette 只影响特效主体色（闪电通道/泛光；火球/火焰/光照池），环境色固定；
换色后同一 seed/time 的画面会变化（验证项）。

---

## 7. 验证与证据

### 7.1 命令

```bash
node style/webgl2/verify/run.mjs          # 全量浏览器验证 + 性能 + 关键帧截图
node style/webgl2/serve.mjs               # 预览页（人工复核）
```

`verify/run.mjs` 会自动：起静态服务器（仓库根目录）→ 启动 headless Chrome（独立 user-data-dir，端口可配）
→ CDP 驱动自带 harness（`verify/harness.html`，直接 import `../catalog.js`）→ 跑断言 → 用预览页抓关键帧
→ 写 `work/tmp/fx-webgl2/report.{md,json}` + `shots/`，任何 FAIL 退出码 1。零依赖（Node ≥20）。

### 7.2 覆盖项

- 能力探测（WebGL2 / float color buffer / timer query / renderer）。
- 确定性：两项各 N≈40 个时点的正序哈希；倒序、随机跳转、同 t 重渲染、同 canvas dispose→recreate 全部逐字节一致；
  palette / seed 改变后哈希不同。
- 透明空帧：`t<0`、`t=duration`、`t>duration` 读像素 RGBA 全 0；越界 `render()` 返回 false。
- 伸缩：960×540 → 640×360 → 1280×720 → 回 960×540，回原尺寸后同 t 哈希一致；非 16:9 可正常渲染。
- 生命周期：同一 canvas 连续 create/dispose 多轮、`dispose()` 幂等、dispose 后 render 返回 false 不抛错。
- 上下文丢失/恢复（`WEBGL_lose_context`）：丢失期 render 返回 false；恢复后 `hdr=true` 且同 t 哈希恢复一致。
- WebGL2 不可用：`create` 抛 `FxError(code="webgl2-unavailable")`；预览页 `?nogl=1` 显示原因。
- 降级：强制无 float color buffer → `hdr=false` 仍可渲染；无 timer query → `getGpuStats().available=false` + reason。
- 关键帧：雷击 `0.60 / 0.80 / 1.30 / 2.10`，火球 `0.60 / 1.18 / 1.43 / 2.30`（960×540 PNG）。
- **初始化失败回滚**：在同一实际 WebGL2 上下文上注入第 6 次 `compileShader` 无效 GLSL（粒子 fragment 失败）
  与第 8 次 `linkProgram` 链接失败（base 已取得大部分资源），断言 `FxError(shader-compile)` + 失败阶段、
  失败前后 GPU 资源的 created/deleted/live 差值（Program/Shader/Buffer/VAO/Texture/Framebuffer/Query 全为 0）、
  宿主预先创建对象仍存活、上下文未丢失；还原注入后同 canvas `create/render/dispose×2` 回到宿主基线。
- **Program 实际释放（native WebGL 状态）**：两项各渲染非空帧后，断言释放前 `CURRENT_PROGRAM` 正是实例 copy Program、
  `DELETE_STATUS=false`；`dispose()` 后 `gl.isProgram(copyProgram)===false`、`CURRENT_PROGRAM===null`，重复 `dispose()`
  结果相同且不抛错（测试侧不解绑，不替实现完成释放）；`Program create/delete` 计数配平、live Δ=0。
- **宿主 Program 保留**：宿主创建并链接独立 Program，在特效渲染后绑定为当前，再释放特效；断言宿主 Program 仍是
  `CURRENT_PROGRAM`、`isProgram=true`、`DELETE_STATUS=false`、`LINK_STATUS=true`，同时特效 copy Program 已实际释放。
- 性能：见 §8 口径。
- 跨渲染器容差（软件渲染可用时）：SwiftShader 与硬件 ANGLE 同批关键帧对比，忽略 alpha=0 像素，
  容差：平均绝对差 ≤ 3/255、p99 ≤ 24/255；起不来则记录 unverified + 原因。

### 7.3 结果与证据位置

复验（2026-12-02，基线 `966ff4d` + 本轮 Program 实际释放修复；运行期间 `style/webgl2` 依赖摘要
`69238ba8f41809a0`，0 文件变化）：

| 项 | 结果 |
|---|---|
| `node style/webgl2/verify/run.mjs --evidence work/tmp/webgl2-program-disposal-rework` | **PASS，exit 0：74 PASS / 0 FAIL / 0 UNVERIFIED**（原 70 项 + 4 项 native Program 生命周期；含双特效、SwiftShader、预览页） |
| 确定性 | 两项各 40 个时点：正序/倒序/随机跳转全部一致；3 个时点全像素逐字节相等；replay 40/40 一致；palette 10/10、seed 10/10 时点哈希不同 |
| 透明空帧 | `t<0 / t=duration / t>duration / NaN / Infinity` 全部 RGBA 全 0、`render()=false` 不抛错 |
| 伸缩 | 960×540 → 640×360 → 1280×720 → 800×540（非 16:9）→ 回 960×540，同 t 哈希恢复一致 |
| 生命周期 | 同 canvas 连续 create/dispose 3 轮有效；dispose 幂等；dispose 后 render=false |
| 上下文丢失/恢复 | 丢失期 render=false 不抛错；恢复后 `hdr=true`、`recovered=true`、同 t 哈希与丢失前完全一致；丢失后 dispose+create 抛 `FxError(webgl2-lost)`（契约允许路径） |
| 降级 | 无 WebGL2 → `FxError(webgl2-unavailable)`；强制无 float color buffer → `hdr=false` 仍渲染；无 timer → `available=false, reason=ext-disjoint-timer-query-missing` |
| 初始化失败回滚 | 第 6 次 compileShader 注入无效 GLSL → `FxError(shader-compile)`「particles (fs): shader 编译失败」，失败前已取得 program 2 / shader 6 / buffer 5 / VAO 3，失败后 live 差值全部 0；第 8 次 linkProgram 注入链接失败 → `FxError(shader-compile)`「fireball/bg: shader program 链接失败」，失败前已取得 program 8 / shader 16 / buffer 8 / VAO 5，失败后 live 差值全部 0；宿主 texture/buffer/framebuffer/VAO 全部存活、contextLost=false；还原注入后同 canvas create/render/dispose×2，帧非空（hash `52c44010`）且 live 回到宿主基线 |
| **Program 实际释放** | 雷击（hash `52c44010`）/ 火球（hash `7d3c499f`）各渲染非空帧：释放前 `CURRENT_PROGRAM` 即实例 copy Program、`DELETE_STATUS=false`；`dispose()` 后 `isProgram(copyProgram)=false`、`CURRENT_PROGRAM=null`，重复 dispose 同且不抛错；Program create=8 / delete=8、liveΔ=0 |
| **宿主 Program 保留** | 宿主 Program 在特效 dispose 后仍为 `CURRENT_PROGRAM`、`isProgram=true`、`DELETE_STATUS=false`、`LINK_STATUS=true`；特效 copy Program `isProgram=false`（两项均 PASS） |
| 关键帧 | 硬件 8 张全 PASS（960×540，alpha=1），hash 与预览页冻结帧 4/4 一致 |
| 跨渲染器 | SwiftShader vs ANGLE D3D11：8/8 帧 PASS；忽略 alpha=0 像素后 mean 0.037–0.986/255（阈值 ≤3）、p99 1–7/255（阈值 ≤24） |
| 控制台 | 0 console error / 0 uncaught exception（负向测试预期错误已单独归类） |

产物（gitignored，可再生）：本轮 `work/tmp/webgl2-program-disposal-rework/report.md`（完整环境/逐项结果/native Program 状态）、
`report.json`、`perf.json`、`shots/hardware/*.png`（8 张）、`shots/swiftshader/*.png`（8 张）、`shots/preview/*.png`；
上轮回归证据另见 `work/tmp/codex-reverify-webgl2-rework/`，预览页证据 `work/tmp/fx-webgl2/preview-check/`（83/83 PASS）。

关键帧时间与证据（960×540）：

| 特效 | t (s) | 阶段 | hashFrame | 证据 |
|---|---|---|---|---|
| lightning-strike | 0.60 | 地面法阵预兆 + 顶部阶梯先导 | `3548244d` | `shots/hardware/lightning-strike-t0.60.png` |
| lightning-strike | 0.80 | 主闪击（白热通道 + 蓝紫泛光 + 全屏闪） | `52c44010` | `shots/hardware/lightning-strike-t0.80.png` |
| lightning-strike | 1.30 | 第二次复闪后的裂纹电弧 | `8749c292` | `shots/hardware/lightning-strike-t1.30.png` |
| lightning-strike | 2.10 | 余波（裂纹冷却 / 烟 / 余烬） | `87f5f31d` | `shots/hardware/lightning-strike-t2.10.png` |
| fireball-throw | 0.60 | 蓄力（手位聚火 + 目标标记环） | `a3e88f79` | `shots/hardware/fireball-throw-t0.60.png` |
| fireball-throw | 1.18 | 飞行中（抛物线弹道 + 尾迹） | `def05829` | `shots/hardware/fireball-throw-t1.18.png` |
| fireball-throw | 1.43 | 命中爆发（白闪 + 冲击环 + 爆燃） | `7d3c499f` | `shots/hardware/fireball-throw-t1.43.png` |
| fireball-throw | 2.30 | 余波（烟柱 / 余焰 / 焦痕） | `ee1f32f6` | `shots/hardware/fireball-throw-t2.30.png` |

> 预览页 `?frozen=1` 的同 t 哈希与上表 4/4 一致；`?nogl=1` 显示 `webgl2-unavailable` 卡片 + 画布覆盖层。
> 预览页 HUD 同口径读数（一次 live 运行：CPU 提交 0.25/0.40ms、rAF 6.90/7.00ms、GPU 0.697/4.147ms，有效 240/345）
> 与正式报告同一量级；正式性能数字以 §8 为准。

---

## 8. 性能口径与实测

- 桌面基线：**960×540**、dpr=1、默认 seed/palette、`canvas.width/height = 960/540`。
- **CPU 提交**：`performance.now()` 包住 `instance.render(t)` 的 JS 提交耗时（不含浏览器合成/呈现）。
- **GPU 帧时间**：`EXT_disjoint_timer_query_webgl2`，每帧首尾各插一个 query、异步回读；
  `GPU_DISJOINT_EXT` 为真的整帧样本丢弃并计入 `disjointSamples`。无扩展/无有效样本时标 `unmeasurable` + 原因，
  不伪造 0。
- **采样协议**：暖机 90 帧 → 固定时间步进紧循环 300 帧（CPU/GPU 主口径）→ rAF 播放 180 帧（rAF 间隔）；
  报告 median 与 p95、有效样本/总样本。
- 环境记录：浏览器版本、OS、GPU/驱动、renderer 字符串、canvas 像素尺寸、seed、palette。

旧 PoC（docs/06 附录 C，RTX 5090 headless，GPU 0.06–0.50ms）仅作背景参考，**不作为本实现的对比结论**。

### 8.1 实测（Chrome 158 headless / Windows 11 26200 / RTX 4070 / ANGLE D3D11 / Node 25.8.1 / 960×540 / dpr=1）

| 特效 | seed / palette | CPU 提交 tight median/p95 | rAF CPU median/p95 | rAF 间隔 median/p95 | GPU timer median/p95 | 有效/总样本 | disjoint |
|---|---|---|---|---|---|---|---|
| lightning-strike | 5 / storm | **0.1 / 0.2 ms**（300/300） | 0.2 / 0.4 ms（180/180） | 6.9 / 7.0 ms（≈144.9fps） | **0.222 / 0.540 ms** | 240 / 398 | 0 |
| fireball-throw | 7 / inferno | **0.0 / 0.1 ms**（300/300） | 0.2 / 0.3 ms（180/180） | 6.9 / 7.0 ms（≈144.9fps） | **0.186 / 0.624 ms** | 240 / 398 | 0 |

> 一次完整 run 的数字（同一机器多次 run 中位数/p95 会有小幅波动，量级稳定；完整字段见 report.md/perf.json）。

说明：
- GPU 有效样本 240/398 是引擎滑动窗口上限（≤240）所致，非丢样；总样本为 query 发起数，disjoint 0。
- rAF 间隔 ≈6.9–7.7ms 是 headless 无 vsync 的合成节拍（同机不同 run 会随系统负载波动），不代表真实屏显帧率；
  真实浏览器 60Hz 下 CPU/GPU 余量约两个数量级。
- GPU p95 高于 median 主要来自前段 shader/驱动暖机与偶发调度尖峰；CPU 提交为纯 JS 成本（特效编排 + 实例数据上传）。
- 无 timer query 的设备只报 CPU/rAF（`available:false + reason`），不伪造 GPU 数值。

---

## 9. 上游出处与复刻范围（许可）

- 参考项目：[`patch-gg/pixelfx`](https://github.com/patch-gg/pixelfx)（MIT）。
  本实现核对参考源码所用的上游提交：**`5294518ce7c72e48b6100a744596e0acf57f2826`**
  （`Link pixelfx's page on Patch (#13)`，2026-11-12；`node tools/setup.mjs` 克隆到 `references/pixelfx`）。
- 参考条目：
  - `pixelfx:lightning/lightning-strike`（`src/fx/lightning/lightning-strike.js`，MIT；
    其 stepped leader / restrike / Lichtenberg 裂纹的节奏设计参考了 Sprite Fusion 的开源 lightning，
    MIT，Copyright (c) 2026 Hugo Duprez）；
  - `pixelfx:moves/fireball-throw`（`src/fx/moves/fireball-throw.js`，链式组合
    `arcane/spell-charge` + `fire/fireball` + `explosions/small-explosion`，MIT）。
- **复刻范围**：只对齐**阶段结构、时序锚点与视觉意图**（法阵→先导→主闪/复闪→余波；蓄力→弹道→爆发→余波）。
  渲染层完全重写：自有 GLSL（噪声/fbm/软粒子/线段辉光/bloom/ACES）、自有程序化几何（闪电通道与分叉、
  Lichtenberg 裂纹、闭式弹道与尾迹）、自有粒子编排；**没有拷贝上游任何像素画法、核心代码或数据**，
  也不使用上游的像素内核/色板/帧缓冲。上游代码仅作只读参考，未进入本目录。
- 本项目代码 MIT；`NOTICE.md` 的既有上游署名不变。

---

## 10. 边界与未验证（诚实清单）

- 只测了 **Chrome 158 / Windows 11 / NVIDIA RTX 4070（ANGLE D3D11）**；Firefox/Safari、移动 GPU、其他显卡未验证。
- 写实风格与 **pixelfx 像素内核/工具链不兼容**：`check --strict`、联系表、三图导出都不适用；
  本线用「浏览器确定性哈希 + 关键帧截图 + 性能口径」替代（见 §7）。
- 同机同浏览器同 seed/time 逐字节一致；**跨 GPU/跨驱动只承诺容差**（差异主要来自浮点/插值/驱动），
  容差见 §7.2；跨 GPU 若要严格回归，需要金帧 + 阈值工具（未实现）。跨渲染器已用 SwiftShader 做过 8/8 容差对比，
  但真实第二块硬件 GPU 未测。
- GPU timer query 依赖扩展；无扩展设备只能报 CPU/rAF。
- 上下文丢失验证用 `WEBGL_lose_context` 扩展模拟，真实 GPU 重置/驱动崩溃未验证。
- 初始化失败回滚用**注入的 shader 编译/链接失败**覆盖（第 6 次 compileShader / 第 8 次 linkProgram，含 base 已取得大部分资源的后段失败）；
  真实 GPU OOM、驱动内部分配失败、上下文创建中途丢失等故障模式未逐一注入验证（回滚走同一套资源登记/逆序释放代码）。
- 设计画布 960×540；宿主非 16:9 时按 cover 裁切（左右或上下会裁掉一部分构图，锚点相对设计画布不变）。
- 角色动画/受击/位移不在本特效内（纯视觉），需宿主叠角色。
