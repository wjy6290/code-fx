# 05 · 跨引擎导出方案：`color` / `light` / `index` 三图 + 引擎侧还原

> **状态：P0 已执行（2026-12）。** `tools/sprite-sheets.mjs` 把三图导出 + 色板 + 逐像素自检做完，全量 246 个特效跑通（实测见 §3）。
> **待做：P1 Godot / P2 Unity 验证工程**（引擎侧还原，见 §4 分阶段计划）。
> 目标不是"能把特效导进引擎"（那现在就能：精灵表 + Aseprite JSON），而是**把精灵表丢掉的两样东西补回来**：
> ① 加色光（light buffer）；② 运行时换色（palette ramp）。
> 前置阅读：[`02-platform-integration.md`](02-platform-integration.md) §4.1（损失清单）、[`01-pixelfx-core-architecture.md`](01-pixelfx-core-architecture.md) §1（双缓冲）。

---

## 0. 一句话方案

现有导出器把 `color` 和 `light` 用 `composite()` 合成成一张 RGBA 图，像素风格的"发光"就退化成了半透明颜色。
三图方案把这件事拆开：

```
帧数据 ──┬─► color.png    （不透明/半透明颜色层，已做 alpha 抖动）
         ├─► light.png    （加色光层：RGB 光照强度，无 alpha 语义）
         └─► index.png    （每个像素的"调色板级数"索引，255 = 不是 ramp 色）
                 └─► palette.json（每级 ramp 的颜色，可运行时替换）
```

引擎里：

```
final = blend(color, index→ramp, background) + light * lightStrength   （additive）
```

- 换色 = 换 `palette.json`（或 shader uniform），**不需要重新烘焙**；
- 发光 = `light.png` 用 additive 混合叠上去，**恢复"热核比色块亮"的表现**；
- 每实例变化（seed/角度）仍需烘焙多版本，但换色、调 light 强度、调帧率都不再需要重烘。

---

## 1. 现状盘点（已核实）

| 现有能力 | 位置 | 结论 |
|---|---|---|
| 逐帧 `color` / `light` 两个 `Uint32Array` 已存在 | `src/core/fx.js` `createFrame()` | 数据本来就齐全，只是没分别导出 |
| `composite(f, out, bg, lightK)` 把光加进颜色 | `src/core/fx.js:100` | 导出器可以**绕过**它，分别取两块 buffer |
| 现有导出：透明网格 PNG + Aseprite JSON + `meta.pixelfx` | `tools/lib/fxlib.mjs` `spriteSheet()` | 只有一张图；`light` 已被合并 |
| 精灵表尺寸/透视：`frameSize`、`pivot`、`columns`、`fps`、`loop`、`act` | 同上 | 这些继续沿用，JSON 结构只需**新增字段**，不破坏现有导入器 |
| 特效取色方式 | `src/fx/**.js` | 绝大多数像素来自 `fit(palette, n)` 的 ramp 取色（`C[i]`），少数是 `WHITE`/`mix()`/常量色 |
| 渲染端（Node）零依赖 | `tools/lib/png.mjs` | 新增导出器同样不需要第三方库 |

**关键难点（决定 index 方案能不能成）**：`Painter` 只写"最终颜色"，不记录"这是 ramp 的第几级"。因此 index 图只能**事后反查**。

---

## 2. 方案设计

### 2.1 三张图 + 一个色板文件

| 文件 | 内容 | 格式 |
|---|---|---|
| `<name>.png` | color 层，逐帧网格（现状不变） | RGBA8，透明背景 |
| `<name>.light.png` | light 层，同样布局；RGB = 该像素的光强（0..255），A 恒为 255 | RGBA8（或 RGB8 更省） |
| `<name>.index.png` | 每像素 ramp 索引：0..N-1 = 第几级；255 = literal（不是 ramp 色）；254 = 空像素 | 单通道（PNG 灰度） |
| `<name>.palette.json` | `{ ramps: [[hex...], ...], indexOf: {...} }`，ramp 数与索引图对应 | JSON |
| `<name>.json` | 现有 Aseprite JSON + 新增 `meta.pixelfx.layers` 描述三图关系 | JSON |

索引图为什么是"调色板级数"而不是"具体色号"：**换色的粒度就是 ramp 级数**。一个火焰的 8 级 ramp 换成冰蓝 8 级 ramp，索引图不变，只换 `palette.json`。

### 2.2 反查算法（导出器侧，Node）

```js
// 伪代码：在 renderFrames 拿到一帧的 bare.color 之后
const rampColors = new Map();            // 颜色 -> (rampId << 8) | step   （特效默认 palette 与已知 ramp）
for (const [name, ramp] of Object.entries(PAL)) { ... }        // core 内置 23 套
for (const [i, c] of fit(options.palette, 8).entries()) { ... } // 该特效自己的 palette

for each pixel p:
  c = frame.color[p]
  if (c === 0)                       idx = 254                    // 空
  else if (rampColors.has(c))        idx = rampColors.get(c)      // 精确命中 ramp
  else                               idx = 255                    // literal，保留原色
```

- **精确命中率预期较高**：特效几乎都是 `C[i]` 直接取色，`fit()` 不插值（`at()` 挑颜色），所以颜色值就是 ramp 里的 16 进制值。
- **命中不了的**：`WHITE`、`mix(a,b,t)` 的中间色、`scale(c,k)` 变暗色、`SMOKE_RAMP`/`FIRE_RAMP` 这类内部 ramp。对这些：
  1. 若属于已知内置 ramp（`sim.js` 的 `FIRE_RAMP`/`SMOKE_RAMP`、`color.js` 的 `PAL`），也登记进 `rampColors`，索引指向对应 ramp；
  2. 否则标 255，并在 `literal.png`（或 color.png 本身）保留原色，引擎里 `index==255` 时直接用 color.png 的颜色。
- **透明/半透明像素**：`color` 的 alpha 已经由 4×4 Bayer 抖动写成 0 或 255（`put()` 的语义），所以 alpha 只有"有/无"两种，索引图不需要额外处理；真半透明（`blendPx`）产生的 alpha 中间值，标 255 走 literal 路径。
- **自检**：导出后立即用"索引图 + palette"重放一遍，与 `composite(color, light)` 的结果**逐像素比对**，要求 100% 一致（或明文报告 literal 像素占比）。这是这个方案唯一的硬验收。

### 2.3 引擎侧还原

#### Godot 4.x

1. 导入：Aseprite JSON（`godot-aseprite-wizard` 或自写 `EditorImportPlugin`），`pivot` → `Sprite2D.offset`，`fps` → `AnimatedSprite2D.speed_scale`。
2. 换色 shader（CanvasItem）：index 图已按 `rampId<<4 | step` 编码（见 §2.2 / §3.1），主色板是 `rampId == 0`：

```glsl
shader_type canvas_item;
uniform sampler2D index_map : filter_nearest;   // 与 color 图同 rect
uniform vec4 ramp[16];                          // palette.json 的 ramps[0]（role=main），可运行时改
uniform int ramp_len = 8;

void fragment() {
  vec4 c = texture(TEXTURE, UV);
  int idx = int(texture(index_map, UV).r * 255.0 + 0.5);
  vec4 col = c;
  if (idx < 240) {                              // 0..239 = rampId<<4 | step
    int ramp_id = idx >> 4, step = idx & 15;
    if (ramp_id == 0) col = ramp[min(step, ramp_len - 1)];   // 只换主色板；aux/sub/core 可按角色另做 LUT
  }
  COLOR = col * c.a;                            // 保留 alpha（抖动/半透明已烘进 alpha）
}
```

> 多色板（aux / sub / core）不要塞 uniform 数组：把 `palette.json` 的 ramps 烘成一张 `16 x N` 的 LUT 纹理，`ramp_id` 当行号采样即可。
3. 光层：同一帧的 `light.png` 用第二个 `Sprite2D` + `CanvasItemMaterial.blend_mode = BLEND_MODE_ADD`，`modulate` 控强度，`show_behind_parent`/`z_index` 控制层级。
4. 动作：读 `meta.pixelfx.act`（`windup`/`freeze`/`shake`/`push`），在 GDScript 里实现 hit-stop（`Engine.time_scale = 0` 或暂停节点）+ 位移抖动；这一层不需要 pixel 数据。

#### Unity 2022.3+

1. 导入：`com.unity.2d.aseprite`（官方 Aseprite Importer）读 `frames/duration`，生成 `Sprite[]`。
2. 换色：`Shader Graph` 或手写 `Sprite` shader，采样 index 图 → 解码 `rampId = idx >> 4 / step = idx & 15` → 查 `Texture2D paletteLut`；或最简单：`MaterialPropertyBlock` + 1D LUT 纹理。
3. 光层：第二个 `SpriteRenderer` + additive 材质，或 `CommandBuffer` 叠加；`light.png` 通道当作自发光强度。
4. 动作：`MonoBehaviour EffectPlayer` 读 `meta.pixelfx.act`，实现 `Freeze(seconds)`/`Shake`/`TargetHit`。

#### 其它引擎（LÖVE / Bevy / GameMaker / Defold）

不写 shader 也能落地：CPU 合成参考实现（每帧 `color` 与 `light` 两张图逐像素相加）——但要接受 CPU 成本；适合验证正确性，不适合量产。优先级放在 Godot/Unity 之后。

### 2.4 需不需要改上游 core？

**不需要。** 实现上连"给 `fxlib.spriteSheet()` 加 `{ layers: true }`"这个可选改动都没做：`tools/sprite-sheets.mjs` 完全独立，只 import 沙箱的 `renderFrames`/`allIds`/`loadEffect` 和 `frame.color`/`frame.light`/`composite`，沙箱保持上游原样（`setup.mjs --force` 重建不会丢我们的改动）。

---

## 3. P0 实现与实测（已完成）

### 3.1 交付物：`tools/sprite-sheets.mjs`

```bash
node tools/sprite-sheets.mjs --layers --out work/export   # 全量 246 个特效
node tools/sprite-sheets.mjs --layers fire ice/torch      # 按 id / 分类 / glob 过滤
```

每个特效输出 `<out>/<分类>/<名字>.{png,light.png,index.png,palette.json,json}`：三图共用同一网格（同 `columns`/`rows`/`frameSize`，`trimmed:false`，禁止 trimming）；`json` 是扩展版 Aseprite JSON（`meta.pixelfx.layers` 描述三图关系），标准字段仍指向 color 图，旧导入器不受影响。

### 3.2 索引编码（8 bit）

| 值 | 含义 |
|---|---|
| `0..239` | `rampId << 4 \| step`：第 `rampId` 套色板的第 `step` 级（`rampId 0..14`、`step 0..15`） |
| `254` | 空像素（color 图 alpha = 0） |
| `255` | literal：原样取 color 图 RGBA |

`255` 覆盖两类像素：**半透明**（`blendPx` 产生 0 < alpha < 255，索引图表达不了 alpha），以及**无法反查**的颜色（`mix()`/`scale()` 派生中间色、`WHITE`、固定墨色等不属于任何已登记色板的颜色）。

### 3.3 色板收集（按优先级，先命中先赢）

1. 自身 `options.palette` → role `main`（**换色主目标**）
2. 自身其它 ramp 选项（`smoke`/`sparks`/`stone`…）→ `aux`
3. 组合/嵌套特效的调色板（如 `moves/sword-combo` 会画 `melee/*`、`impacts/*` 的特效）→ `sub`
4. 源码里实际引用的核心 ramp（`FIRE_RAMP`、`SMOKE_RAMP`、`PAL.*`）→ `core`

完全相同的色板自动去重；单特效最多 15 套、每套最多 16 级，超出时重采样或降级为 literal（写入 `palette.json.dropped`）。

### 3.4 自检（三层，必须 100%）

| 检查 | 内容 |
|---|---|
| 索引重放 | `index + palette` 反推 color 缓冲区，逐像素相等（literal 走 color 图） |
| 合成等价 | `composite(replay.color, replay.light)` 与渲染器 `composite(bare.color, bare.light)` 逐像素相等 |
| PNG 回读 | 编码后立即解码 PNG，与图层原始字节逐字节相等（覆盖新写的灰度索引编码器） |

另用 Pillow 独立解码抽查（含 4800×4320 的大图集）与 Node 端原始字节一致，确认自检不是"自己验自己"。

### 3.5 实测（2026-12，Node v24.18，本机）

- **246/246 导出成功**，0 失败；耗时 **317.9 s**；产物 **1232 个文件 / 195.6 MB**（可再生，已在 `.gitignore` 忽略）
- 不透明像素 **46,449,280**：ramp 命中 **53.65%**，literal **46.35%**
- 半透明像素 **165,762,771**：必然 literal（`blendPx` 体积）
- literal > 20% 的特效 **75 个**，清单见 `work/export/report.md`。高 literal 集中在三类：全屏转场（屏幕空间渐变）、UI（固定墨色）、晶体/岩土类（`mix/scale` 派生明暗）——属 §5 风险 1 的已知形态，不是色板收集缺口
- 三层自检 **246/246 通过**

### 3.6 产物怎么用（引擎侧）

- color 图当普通 Aseprite 精灵表导入，取 `pivot`/`fps`/`act`；
- light 图用第二个 additive Sprite 叠放，`modulate` 调强度；
- index 图配合换色 shader（§2.3）：换色 = 换 `palette.json`/uniform，不必重烘；
- 只有 role=`main` 的色板是标准换色目标；`aux`/`sub`/`core` 建议按需映射（例如按亮度插值到新色板），literal 保持原色。

---

## 4. 分阶段计划与验收

| 阶段 | 交付 | 验收标准 | 预估 |
|---|---|---|---|
| **P0 导出器（Node）** ✅ 已完成 | `tools/sprite-sheets.mjs`：`--layers` 导出三图 + palette.json + 扩展 JSON；对全部 246 个特效跑一遍 | ① 246/246 导出成功（实测通过）；② 索引重放 + `composite` 等价 + PNG 回读三层逐像素 100% 一致（实测通过）；③ 报告每个特效的 literal 像素占比（`work/export/report.md`，>20% 的 75 个已列出） | 已完成（317.9 s / 195.6 MB） |
| **P1 Godot 4 验证工程** | `godot-demo/`：一个场景，加载 3 个代表特效（`fire/torch` loop、`impacts/crit-hit` one-shot、`ice/frost-nova` act），换色下拉框、光照强度滑杆 | ① 导入无破图，播放 30fps；② 换 palette 即时生效；③ additive 光层与 Node 端截图肉眼一致；④ act 的 hit-stop 生效 | 1–2 天 |
| **P2 Unity 验证工程** | `unity-demo/`：同上（Aseprite Importer + shader LUT + 第二 SpriteRenderer） | 同上 | 1–2 天 |
| **P3 批量与回归（可选）** | 无需单独工具：P0 内置自检已覆盖——每特效做「索引+色板重放 == color 缓冲区」「`composite(color,light)` == 渲染器输出」「PNG 回读 == 图层字节」三层逐像素比对 | 全量 246/246 通过（literal 不豁免：literal 像素要求与 color 图完全一致） | ✅ 已覆盖 |

**先做 P0 + Godot（P1）**：Godot 免费、导入链最短，能最快验证"三图 + additive + 换色"是否真的成立；Unity 放到 P2 复用同一套数据即可。

---

## 5. 风险与开放问题

| # | 风险 | 影响 | 缓解 |
|---|---|---|---|
| 1 | **literal 像素占比高**（`mix`/`scale`/`WHITE` 混用多） | 换色时这些像素不变，画面会"半换色" | P0 已出统计：全量 literal 46.35%，75 个特效 >20%（多为全屏转场 / UI / 晶体明暗派生色）；这些特效退化为"整体换色近似"或改用 ② 多套烘焙 |
| 2 | 半透明体积（烟/雾）的颜色来自 `disc/blendPx`，alpha 中间值 | index 无法表达半透明 | 这些像素保留 literal（color.png 本身就是半透明色），换色时不变；或接受"烟不换色" |
| 3 | 图集内存变大（三张图 ≈ 1.5–2×） | 移动端压力 | light/index 可用更低分辨率（light 本身模糊，可 1/2 采样） |
| 4 | 帧裁剪 / 图集自动打包 | 三张图必须**同 rect** | 导出器写死同布局，禁止 trimming（现有导出就是 `trimmed:false`） |
| 5 | Aseprite JSON 兼容性 | 部分导入器只认单图 | 三图关系放在 `meta.pixelfx.layers`，标准字段保持单图语义（color 为主图） |
| 6 | 引擎 shader 精度（ramp 查表） | 换色出现色阶跳变 | ramp 本来就是 8 级、不插值，按 index 直接取色即可 |
| 7 | `act` 数据只有时序没有像素 | 宿主需自己实现受击表现 | 已经如此（现状即可用），P1/P2 里写一个最小 `EffectPlayer` 参考实现 |
| 8 | 未来上游 core 升级 | 导出器耦合内部字段 | 只依赖 `frame.color`/`frame.light`/`composite` 三个稳定接口 |

---

## 6. 本方案**不**包含（避免范围蔓延）

- 不做实时 JS 运行时嵌入（GodotJS / Puerts）——那是 [`02`](02-platform-integration.md) §3 的另一条路，成本和风险更高。
- 不做运行时逐帧换 seed（需烘焙多版本，属于内容生产策略）。
- 不改上游 `tools/`，我们的导出器独立；沙箱里的改动仅用于验证。
- 不做 GPU 粒子/体积光等引擎原生特效——目标是"把 pixelfx 的像素特效原样搬进去"。

---

## 7. 执行前需要准备（另一台设备）

1. Node ≥ 18（导出器）；
2. Godot 4.x（P1）、Unity 2022.3+ / 6（P2）；
3. 本仓库 + `node tools/setup.mjs`（装上游 + 沙箱）；
4. 已知基准：Node 端对每个特效渲染一帧的结果图（`work/pixelfx-sandbox/records/`），作为引擎侧比对的 ground truth。

---

*相关文档：[`01` 内核](01-pixelfx-core-architecture.md) · [`02` 平台接入](02-platform-integration.md) · [`03` 自创特效实测](03-authoring-log.md) · [`04` 路线对比](04-comparison.md)*