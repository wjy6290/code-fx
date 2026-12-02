# style/webgl2 · 接口契约（宿主接入 / 预览 / 验证共用）

> 本文件是本次 WebGL2 写实特效线的**冻结契约**。底座（`base/`）、特效（`effects/`）、
> 独立预览（`preview.html` + `preview/`）与验证脚本（`verify/`）都按此实现，互不越界。
> 最终使用说明见 [README.md](README.md)；本文件在交付时保留，作为接入与验证的详细规格。

## 1. 目录与写入范围

```
style/webgl2/
├─ catalog.js             画廊/宿主入口：entries[]（唯一对外入口，纯模块，无 DOM 副作用）
├─ API.md                 本契约
├─ README.md              使用说明（接入约定 / 验证方式 / 时序映射 / 出处）
├─ base/                  最小渲染底座：确定性随机、调色板、GL 能力/资源、HDR 场景 + 泛光 + 色调映射、
│                         软粒子、线段/闪电通道、全屏 pass、上下文生命周期         [lead]
├─ effects/               两个特效（自有 GLSL 与程序化画法）                        [lead]
├─ preview.html           独立桌面浏览器预览页（单页）                              [preview]
├─ preview/preview.js     预览页逻辑（可选拆成多个模块，同目录）                    [preview]
├─ serve.mjs              零依赖静态服务器（服务仓库根目录）                        [preview]
├─ verify/                浏览器验证脚本 + 自己的 harness 页面 + 报告输出            [verify]
└─ work/tmp/fx-webgl2/    可再生证据（截图/性能日志/report，gitignored，不入库）
```

跨模块只通过 `catalog.js` 的公开契约（本文 §2–§6）耦合；`verify/` 不读 `preview/` 内部状态，
`preview/` 不读 `base/` 内部。除 `style/webgl2/**` 外不改任何文件（`gallery/` 产物与主线由 Codex 处理）。

## 2. catalog.js（宿主唯一入口）

```js
import { entries, PALETTES, FxError, FX_ERROR } from "./style/webgl2/catalog.js";

export const entries = [
  {
    id: "webgl2:lightning-strike",              // 稳定 ID
    name: "Lightning Strike",
    category: "lightning",                      // "lightning" | "moves"
    duration: 3,                                // 秒；一次性
    loop: false,
    size: [960, 540],                           // 设计画布（桌面基线）
    origin: [480, 442],                         // 设计画布内像素坐标（见 §6 锚点）
    tags: ["lightning", "electric", "storm", "strike", "ground", "impact", "one-shot", "realistic"],
    referenceEffectId: "pixelfx:lightning/lightning-strike",
    create,                                     // ({canvas, seed, palette}) => instance
    defaultSeed: 5,                             // 可选元数据（宿主可忽略）
    defaultPalette: "storm",                    // 可选元数据（宿主可忽略）
  },
  // fireball 条目同构：id "webgl2:fireball-throw"，category "moves"，
  // referenceEffectId "pixelfx:moves/fireball-throw"，duration 4.2
];
```

- **导入时零副作用**：不在模块顶层访问 `document` / `window` / 创建 canvas 或 GL 上下文；Node 下可直接
  `import` 读元数据（画廊构建时会这么做）。`create` 里才允许碰 canvas/GL。
- `FxError`：`class FxError extends Error { code, detail }`（`name === "FxError"`）。`FX_ERROR` 是 code 常量表：

  | code | 含义 | 宿主处理 |
  |---|---|---|
  | `webgl2-unavailable` | 拿不到 `webgl2` 上下文（不支持/被禁用/创建失败） | 卡片局部报错，不创建实例 |
  | `invalid-canvas` | `create` 没拿到可用 canvas | 编程错误，宿主修 |
  | `webgl2-lost` | 创建完成后立刻发现上下文丢失（罕见） | 重建实例或等待恢复 |

  宿主可 `err instanceof FxError` / `err.code` 识别；`message` 面向用户，`detail` 面向日志（含 gl 报错等）。
- `PALETTES`：`{ [entryId]: { [name]: string[] } }`，值为 CSS hex 数组。默认配色见 §6；
  `create` 的 `palette` 参数接受 **hex 数组** 或 **PALETTES 里的名字**。

## 3. create 与实例契约

```js
const inst = entry.create({ canvas, seed, palette });   // 可能同步 throw FxError
inst.render(t);      // 在设计时间轴上渲染 t 秒；返回 boolean
inst.dispose();      // 释放全部 GL 资源与监听器；可重复调用
```

- `canvas`：宿主提供的可见 `<canvas>`。**上下文只在 create 时获取**（即宿主决定创建可见预览时）；
  同一页面多个卡片由宿主控制实例数量（建议 ≤4 个 WebGL2 上下文，或单 canvas 复用切换）。
- `seed`：任意有限数字，缺省 `entry.defaultSeed`。`palette`：缺省 `entry.defaultPalette`。
- `render(t)`：纯函数式渲染——画面只由 `(seed, palette, canvas.width/height, t)` 决定，**不累加状态**；
  相同输入同机应逐字节一致，正序/倒序/任意跳转一致。`render` 每帧先清旧帧再画。
  - `t` 非有限或 `t < 0` 或 `t > duration` → 画**全透明空帧**（RGBA 0,0,0,0），返回 `false`。
  - `t === duration` 视为超时（空帧），与画廊「结束即空」约定一致。
  - 上下文丢失期间：不发 GL 调用、返回 `false`；恢复后自动重建内部资源，继续可渲染。
  - canvas 尺寸（`canvas.width/height`）改变时自动重建渲染目标；`0×0` 时返回 `false`。
- **尺寸映射**：内部固定 960×540 设计坐标，按 `cover`（等比放大、居中裁切）映射到宿主 canvas 像素；
  改变 canvas 宽高比不改变锚点相对设计画布的位置。宿主应设置 `canvas.width/height`（而非只改 CSS）。
- **透明度/合成**：效果有效时段内画面为不透明场景（alpha=1，含环境背景）；首尾各有 ~0.1–0.3s 的
  alpha 淡入/淡出，超时帧全透明。宿主按普通 canvas 合成即可（`premultipliedAlpha:false` 输出直通 alpha）。
- `dispose()`：删除自己创建的 program / buffer / texture / framebuffer / VAO 与事件监听器；**不销毁
  canvas 上下文**（宿主可能复用同一 canvas 创建下一个实例）。dispose 后 `render` 返回 `false`，不 throw。
  可重复调用；`dispose()` 之后同一 canvas 立刻再 `create()` 必须可用（验证项）。
  释放 Program 时会检查 native `CURRENT_PROGRAM`：**仅当当前绑定正是本实例持有的该 Program 时**先解绑再删除
  （否则 WebGL 会延迟释放仍绑定的对象）；若当前绑定是宿主/其他实例的 Program，则保持其绑定与可用性不变。
- **初始化失败语义**：`create()` 内部（如 shader 编译/链接、render target 分配）失败时，必须按获取顺序**回滚
  本次创建已经取得的全部 GL 资源与监听器**，并保留最初的 `FxError`（code 分类与失败阶段/label 可定位）；
  **不得销毁 canvas 上下文，也不得删除宿主在创建前已持有的 GL 对象**。宿主修正参数后可在同一 canvas 重新
  `create()`（验证项：故障注入 + 资源计数，见 §8）。

## 4. 调试 / 验证扩展（宿主可忽略，verify/与 preview/ 使用）

实例上额外提供（不属于画廊必需接口）：

```js
inst.status()   // {
                //  id, duration, seed, palette, width, height,
                //  webgl2: true, hdr: boolean, timerQuery: boolean,
                //  renderer: string, glVersion: string,
                //  capabilities: { colorBufferFloat, colorBufferHalfFloat, timerQuery, debugRenderer },
                //  lost, recovered, disposed, frames, lastDrawMs }
inst.readPixels()  // Uint8Array | null：上一帧最终 RGBA8（canvas 像素尺寸），用于哈希/差异
inst.hashFrame()   // string | null：readPixels 的 FNV-1a 32 位十六进制
inst.getGpuStats() // { available, reason, samples, medianMs, p95Ms, disjointSamples, totalSamples }
inst.loseContext() / inst.restoreContext()  // boolean（WEBGL_lose_context 调试用；不支持返回 false）
```

- `lastDrawMs` 为最近一次 `render()` 的 CPU 提交耗时（`performance.now()` 差，不含 GPU）。
- `getGpuStats()`：仅当 `EXT_disjoint_timer_query_webgl2` 可用且采样成功才 `available:true`；
  否则 `available:false, reason:"..."`（如 `ext-disjoint-timer-query-missing`）。
  引擎在每帧首尾各插一个 timer query，异步回读；**回读时 `GPU_DISJOINT_EXT` 为真则整帧样本丢弃**并计入
  `disjointSamples`。`samples` 为有效样本数，`medianMs/p95Ms` 为有效样本统计。
- `readPixels()` 读的是引擎内部的呈现 FBO（RGBA8），不是默认帧缓冲，因此不需要 `preserveDrawingBuffer`，
  且与提交给 canvas 的内容一致；`render()` 之后同步可读。

## 5. 能力、降级与上下文丢失

| 能力 | 用途 | 缺失时 |
|---|---|---|
| `webgl2` | 全部 | `create` throw `FxError("webgl2-unavailable")`；预览页显示原因 |
| `EXT_color_buffer_float` / `EXT_color_buffer_half_float` | HDR 场景 FBO（RGBA16F） | 自动降级 RGBA8（`status().hdr=false`）：泛光阈值按 LDR 重标定，亮部不再 >1；仍可播放 |
| `EXT_disjoint_timer_query_webgl2` | GPU 帧时间 | `getGpuStats().available=false` + `reason`；预览页显示「GPU 时间不可测」并只报 CPU/rAF |
| `WEBGL_lose_context` | 丢失/恢复验证 | `loseContext()/restoreContext()` 返回 false；恢复机制仍监听真实丢失事件 |

- `webglcontextlost`：`preventDefault()`、置 `lost=true`、停止发 GL 调用（`render` 返回 false）。
- `webglcontextrestored`：清空失效缓存、重建 program/buffer/texture/FBO、恢复渲染；`status().recovered=true`。
- 宿主也可在丢失后 `dispose()` 旧实例并 `create()` 新实例（两条路径都验证）。

## 6. 两个特效的锚点与时序（冻结）

设计画布均 960×540（desktop baseline）。`t` 为设计时间轴秒。

### 6.1 `webgl2:lightning-strike`（duration 3.0，一次性）

- `origin = [480, 442]`：**地面锁定中心 / 落点 / 裂纹与焦痕扩散中心**（三者同位）。
- 锚点：地面中心 `G=(480,442)`；引导闪电从画布上方 `y≈-100` 落到 G；地面裂纹、电弧、焦痕都以 G 为中心。
- 时序（与参考 `pixelfx:lightning/lightning-strike` 对齐：3s、首击 0.76、复闪 1.04/1.26）：

  | t | 阶段 |
  |---|---|
  | 0.00–0.12 | 场景淡入；夜空/湿地背景出现 |
  | 0.00–0.76 | 地面法阵预兆：0–0.22 画入、旋转、充能变亮；0.46–0.66 环境变暗；0.15+ 静电上升 |
  | 0.48–0.76 | 顶部阶梯先导（stepped leader）9 步下落；0.62+ 地面流束迎上，0.76 会合 |
  | 0.76 | **主闪击**（k=1）：白色亮芯 + 蓝紫泛光 + 全屏闪 + 轻微震屏 |
  | 1.04 / 1.26 | 两次复闪（k=0.8 / 0.55，提前 ~0.06s 有下行先导），每次伴随裂纹电弧 |
  | 0.76–2.3 | 地面裂纹（Lichtenberg）白热 → 余烬冷却；通道自上而下崩解 |
  | 1.5–3.0 | 烟、余烬、焦痕衰减；2.75–3.0 alpha 淡出至超时全透明 |

  关键证据时点：`0.60`（预兆）、`0.80`（主闪）、`1.30`（复闪）、`2.10`（余波）。

### 6.2 `webgl2:fireball-throw`（duration 4.2，一次性）

- `origin = [240, 430]`：**施法者地面锚点**（供宿主摆角色）。纯视觉特效，角色动作由宿主负责。
- 锚点（设计画布像素）：
  - 施法手位 `H = [252, 322]`（聚火球心；蓄力/发射都在此）
  - 目标落点（地面） `Tg = [700, 430]`；目标标记环画在地面 Tg
  - 爆发中心 `I = [700, 402]`（Tg 上方 28px 的地面爆炸高度）；**飞行末端 = I**（连贯）
- 时序（与参考 `pixelfx:moves/fireball-throw` 对齐：0.08 起蓄力 / 0.95 发射 / 1.41 命中）：

  | t | 阶段 |
  |---|---|
  | 0.00–0.12 | 场景淡入；地面目标标记环出现 |
  | 0.08–0.95 | 聚火：火星/余烬螺旋吸入 H，光球由小变大、脉冲加速，手位光池亮起 |
  | 0.95–1.41 | 飞行（0.46s）：沿 H→I 的抛物线（中点抬高 ~34px），火球亮芯 + 火焰尾迹 + 烟丝 + 火星 |
  | 1.41 | **命中/爆发**：白闪 + 冲击环 + 火球炸开 + 地面尘环 + 火星/碎火 + Tg 焦痕 |
  | 1.41–3.9 | 烟柱上升、余焰抖动、余烬下落、焦痕冷却 |
  | 3.9–4.2 | alpha 淡出至超时全透明 |

  参考尾部（`HIT+5.4 = 6.81s`）含 `act` 角色收尾（受击/脱焦 `HIT+4.8`），本特效去掉角色后压缩为
  `HIT+2.79 = 4.2s`；时序映射与依据写在 README（命中 1.41 与蓄力/发射时点不变，仅尾部压缩）。
  关键证据时点：`0.60`（蓄力）、`1.18`（飞行中）、`1.43`（命中）、`2.30`（余波）。

## 7. 预览页（preview/ 交付物）

- 打开方式：`node style/webgl2/serve.mjs` → `http://127.0.0.1:8125/style/webgl2/preview.html`。
- 单页、单 canvas：两项可选；播放/暂停/重播/时间定位（滑杆 + 键盘）；seed 输入；palette 选择；
  显示状态（WebGL2/HDR/timer、GPU renderer、画布像素尺寸、effect/seed/palette）、
  性能读数（CPU 提交 median/p95、rAF 间隔 median、GPU timer median/p95/有效样本数；
  GPU 不可测时显示原因）、不可用原因（错误码 + message）、上下文丢失/恢复按钮。
- URL 参数（截图/复现/降级验证用，必须实现）：
  `?effect=<id>&t=<sec>&seed=<n>&palette=<name>&frozen=1`（冻结单帧、不启动 rAF）、
  `?nogl=1`（模拟 WebGL2 不可用：getContext('webgl2') 返回 null）、
  `?ldr=1`（模拟无 float color buffer 扩展）、`?notimer=1`（模拟无 timer query 扩展）。
- `window.__FX_PREVIEW__`（供人工/脚本探查）：`{ ready: Promise, entries, instance, error, status(), perf(), setEffect(id), seek(t), play(), pause(), replay() }`。

## 8. 验证脚本（verify/ 交付物）

`node style/webgl2/verify/run.mjs`（零依赖，Node ≥ 20）：

1. 起静态服务器（仓库根目录）+ 启动 headless Chrome（自动找 Chrome；`--chrome`/`CHROME_PATH` 可指定；
   端口可配，默认 9341），CDP 驱动。
2. 用自带的 `verify/harness.html`（import `../catalog.js`，暴露 `window.__VERIFY__`）跑：
   能力探测、正序/倒序/随机跳转哈希一致、同 t 重渲染一致、replay（dispose+recreate）一致、
   palette 换色不同、超时/负时透明空帧（全 0 alpha）、伸缩后回到原尺寸一致、同 canvas 多次 create/dispose、
   上下文丢失/恢复（`WEBGL_lose_context`）、WebGL2 不可用错误码、强制 LDR 降级可渲染、无 timer 时原因串。
3. 用预览页 `?frozen=1&t=...` 抓关键帧截图（两项各 ≥3 个关键时点，960×540）→ `work/tmp/fx-webgl2/shots/`。
4. 性能：960×540、dpr=1、默认 seed：暖机 90 帧，采样 300 帧（固定时间步进紧循环 + rAF 播放各一轮），
   报告 CPU 提交 median/p95、rAF 间隔 median/p95、GPU timer median/p95（剔除 disjoint，注明有效/总样本）；
   无法取得 GPU 时间时标 `unmeasurable` + 原因。写 `work/tmp/fx-webgl2/report.json` + `report.md`。
5. 跨渲染器容差对比（可选，能做则做）：SwiftShader（软件 D3D/GL）与硬件 ANGLE 各抓同一批关键帧，
   按明确口径比较（建议：全图平均绝对差 ≤ 3/255，p99 ≤ 24/255，忽略 alpha=0 区域；差异超限记为失败并给
   实际数值）；无法启动软件渲染时记录 `unverified` + 原因。
6. 控制台 0 error、页面 0 exception；任何失败 `exit 1` 并打印可定位信息。

## 9. 性能口径（报告统一）

- 环境：Windows / Chrome 版本 / GPU / 驱动 / dpr / 画布像素尺寸 / seed / palette / 两项分别报告。
- CPU：`performance.now()` 包住 `render(t)` 的提交耗时（不含浏览器合成/呈现）。
- GPU：`EXT_disjoint_timer_query_webgl2` 首尾 query，异步回读，disjoint 样本整帧丢弃。
- 报告 median 与 p95，采样数与有效样本数；旧 PoC 的 RTX 5090 数据只作背景参考，不作对比结论。