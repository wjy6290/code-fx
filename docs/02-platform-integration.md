# pixelfx 能跑到哪些平台上？—— 接入方式与代价矩阵

> 直接回答用户最关心的那句：**它不是"只能 HTML 网页用"。** 严格说它是"**纯 ESM/JS 库，零依赖、零 DOM、零 Node API**"，所以凡是能跑 JS 的运行时都能直接跑；不能跑 JS 的原生引擎（Godot 原生、Unity 原生、UE、GameMaker…）则必须走**精灵表烘焙**或**移植内核**两条路。
> 本文给出四类接入方式、逐个平台的结论、以及"烘焙后损失了什么"的工程账。

---

## 0. 一页结论

| 平台 / 场景 | 能不能**直接**用运行时 API | 推荐方式 | 说明 |
|---|---|---|---|
| 浏览器（原生 canvas / WebGL） | ✅ 直接 | 直接 import ESM | 核心场景；`ImageData` 零拷贝上屏 |
| Phaser / PixiJS / three.js / Babylon.js / Kaplay | ✅ 直接 | 直接 import；帧缓冲转纹理 | 都是 JS 渲染器，pixelfx 只负责产出 RGBA |
| Cocos Creator 3.x（含 native 包） | ✅ 直接（脚本层是 TS/JS） | 直接 import；`Texture2D.uploadData` | 原生包用 V8 跑脚本，核心库无 DOM 依赖 |
| Construct 3 / 各类 HTML5 小游戏平台 | ✅ 直接 | 直接 import | 浏览器内 JS |
| 微信 / 抖音 / 字节小游戏 | ⚠️ 基本可用 | 直接 import + 适配 canvas | 需确认 `ImageData`/`putImageData` 支持，一般有 |
| Node / Deno / Bun（无头烘焙、CI） | ✅ 直接 | 直接 import（tools 就是这么跑的） | 生产精灵表、批量渲染、回归对比 |
| Electron / Tauri(webview) / PWA | ✅ 直接 | 同浏览器 | |
| **Unity 原生（C#）** | ❌ 不能 | 精灵表（官方 Aseprite Importer / 自写）或 C# 移植 | C# 侧没有 JS 运行时 |
| Unity WebGL | ⚠️ 桥接（仅 Web 构建） | `.jslib` / JS 插件与 C# 互调 | 只在浏览器里成立，且跨语言传像素有成本 |
| **Godot 原生（GDScript / C#）** | ❌ 不能 | 精灵表（Aseprite 导入插件）或 GDScript 移植 | 4.x 没有内置 JS |
| Godot Web 导出 | ⚠️ 桥接（仅 Web 构建） | `JavaScriptBridge.eval/get_interface` + 自定义 HTML shell 预加载 pixelfx | 同上，且需要把像素回传成 PackedByteArray |
| Godot 原生 + **GodotJS** 插件 | ⚠️ 可行（实验性） | 插件内嵌 V8/QuickJS/JavaScriptCore 跑 JS | 核心库无 DOM，理论上可直接跑；项目自述"仍测试中" |
| **Unreal Engine** | ❌ 不能 | 精灵表 → Paper2D Flipbook / 材质 | 无 JS 运行时，无成熟移植 |
| **GameMaker** | ❌ 不能 | 精灵表 + 手写帧数据转换 | 导入条带图容易，JSON 需转 GML |
| **Defold** | ❌ 不能 | 精灵表 → Atlas / Aseprite 导入插件 | HTML5 构建里可用 `html5` 模块跑 JS，但像素回传不划算 |
| **LÖVE（Lua）/ Bevy（Rust）/ 其他** | ❌ 不能 | 精灵表（Lua/Rust 侧读 JSON）或移植 | |
| **Aseprite 本体** | — | 直接打开导出的 JSON/PNG | 因为导出的是 Aseprite 格式 |

**一句话**：**Web/JS 项目 = 库；原生引擎项目 = 素材管线（或移植）。**

---

## 1. 证据：为什么说它"零宿主依赖"

本次实测（在 `references/pixelfx` 上 grep）：

| 检查 | 结果 |
|---|---|
| `src/` 里 `require(` / `from "node:` / `document.` / `window.` / `globalThis.` | **0 处** |
| `src/` 里 `performance` | **0 处**（只在 `tools/check.mjs` 用） |
| `src/` 使用的宿主能力 | 只有 `Uint32Array`（12 个文件）、`Uint8ClampedArray`（2 个文件）、`Math`、`Map/WeakMap/Set` |
| `tools/` 里 | `node:fs / node:path / node:url / node:child_process / node:zlib / node:http` —— **工具链才需要 Node** |
| npm 发布 | `registry.npmjs.org/pixelfx` → **404**（未发布），安装只能 `npm i github:patch-gg/pixelfx` 或拷源码 |
| 运行时依赖 | **0**（devDependency 只有 esbuild，且只给 gallery 打包用） |
| ffmpeg | 仅 `--gif/--mp4` 可选依赖，缺失时工具会跳过 |

也就是说：

```
src/core/*.js  +  src/fx/**.js          →  任何 JS 引擎（浏览器/Node/Cocos/GodotJS/小游戏）
tools/**                                 →  只有 Node 能跑（烘焙、渲染、质检）
```

这条分界线非常重要：**"创作/烘焙"必须 Node，"播放"可以任意 JS 运行时**。

---

## 2. A 类：直接运行（JS 运行时）

### 2.1 浏览器 canvas（最简路径）

```js
import { createFrame, clearFrame, createFx, composite } from "pixelfx";        // = src/core/index.js
import * as frostNova from "pixelfx/fx/ice/frost-nova";                        // = src/fx/ice/frost-nova.js

const frame = createFrame(320, 180);              // 你的游戏像素分辨率；ox/oy 跟相机走
const img = new ImageData(320, 180);
const fx = createFx(frostNova, { x: 160, y: 140, flip: false, seed: 4 });

function tick(dt) {
  fx.update(dt);
  clearFrame(frame);
  fx.draw(frame, "back");   // 角色后面
  drawCharacters();
  fx.draw(frame, "front");  // 角色前面
  composite(frame, img.data, backgroundColor);   // 颜色 + 加色光
  ctx.putImageData(img, 0, 0);                    // ctx.imageSmoothingEnabled = false
  fx.done() && drop(fx);
}
```

要点：

- `frame.color` 的 32 位布局**按位就等于 ImageData 字节序**，所以 `composite` 出来的就是可直接 `putImageData` 的 RGBA —— 不需要任何转换。
- 放大的正确姿势：小画布 `putImageData` 后 `drawImage` 放大，或 CSS `image-rendering: pixelated`。
- 多个特效共用一张 frame 时，按 `back → 角色 → front` 三段画；深度由你的绘制顺序决定。

### 2.2 WebGL / Phaser / PixiJS / three.js / Babylon / Kaplay

核心库不变，只是"上屏"方式从 `putImageData` 换成**上传纹理**：

```js
// 伪代码：每帧把合成结果作为 RGBA 纹理上传
const data = new Uint8Array(w * h * 4);
composite(frame, data, null);          // 透明背景也行
texture.needsUpdate = true;            // three.js DataTexture / Pixi BufferImageSource / Phaser 自定义纹理
```

- 性能：320×180 = 230,400 字节/帧，60fps 约 13.8 MB/s 的上传量，现代浏览器完全可接受；但**同一帧不要重复上传**（一个主 frame 传一次，特效都画在里面）。
- 如果游戏本身就是像素风小分辨率，直接把 pixelfx 画在游戏的主 frame 上，比"特效单独一层"更省。

### 2.3 其它 JS 运行时

| 运行时 | 结论 | 备注 |
|---|---|---|
| Cocos Creator 3.x | ✅ 脚本层是 TS，原生包用 V8 执行 | 渲染侧把 RGBA 塞进 `Texture2D.uploadData`；不要用 `canvas.toDataURL` 那种慢路径 |
| Construct 3 | ✅ 支持 JS 脚本 | 需要一个 canvas 后备层 |
| 微信/抖音小游戏 | ⚠️ 基本可用 | 关注 `ImageData`/`putImageData` 的兼容与内存限制；建议降分辨率 |
| Electron / Tauri / PWA | ✅ 同浏览器 | Tauri 用系统 webview，注意 WebGPU/WebGL 差异 |
| Node / Deno / Bun | ✅ 可直接跑（tools 即证明） | headless 烘焙、批量出图、CI 回归 |

### 2.4 特例：Unity WebGL / Godot Web 导出（"桥接"，仍只在浏览器）

- **Unity WebGL**：C# 与页面 JS 只能通过 JS 插件互调（`.jslib` + `DllImport`/`SendMessage`），像素数据回传要序列化。Unity 官方文档明确这是 Web 平台的交互方式（[Interaction with browser scripting](https://docs.unity3d.com/2022.3/Documentation/Manual/webgl-interactingwithbrowserscripting.html)）。勉强能跑，但"在 WebGL 里再嵌一个 JS 特效库"性价比很低。
- **Godot Web 导出**：`JavaScriptBridge` 单例（[文档](https://docs.godotengine.org/en/stable/tutorials/platform/web/javascript_bridge.html)）提供 `eval` / `get_interface` / `create_callback`，可以在自定义 HTML shell 里先 `import` pixelfx、挂到 `window`，再让 GDScript 调；像素数据用 base64 或 `PackedByteArray` 回传。**同样只在 Web 构建里成立。**
- 结论：如果你想在 Unity/Godot 里用它，**别为 Web 构建设计架构**，直接看第 4 节（精灵表）。

---

## 3. B 类：内嵌 JS 运行时（原生跑 JS，可行但有代价）

| 引擎 | 方案 | 成熟度 | 代价 |
|---|---|---|---|
| Godot 4.x | [GodotJS](https://github.com/godotjs/GodotJS)：V8 / QuickJS / JavaScriptCore 多后端，MIT | 自述"核心功能可用，仍在测试" | GDExtension 编译、包体增大（V8 十几 MB）、调试成本；把 `Uint8Array` 塞进 `ImageTexture` 每帧仍有跨语言拷贝 |
| Unity | Puerts / ClearScript(V8) / Jint | Puerts 生产可用 | 包体、GC、iOS AOT 限制、跨语言 typed array 支持需逐项验证 |
| Unreal | V8 插件类方案（无官方支持） | 未核实 | 不建议 |
| Defold | HTML5 构建里 `html5` 模块跑 JS | 浏览器限定 | 像素回传麻烦 |
| Cocos Creator | 本身就跑 JS（原生 V8） | ✅ | 无额外代价 |

> 判断标准：**如果你的项目已经有 JS 运行时（Cocos、GodotJS、Electron、网页游戏），直接跑；否则为此引入一个 JS 引擎，几乎一定不如"精灵表"或"移植 900 行"划算。**

---

## 4. C 类：精灵表烘焙（任何引擎，零代码接入）

这是给原生引擎供货的**默认推荐路径**。

```bash
node tools/render.mjs ice/frost-nova --sheet            # 单个：透明 PNG 网格 + Aseprite JSON
node tools/render.mjs fire --sheet                      # 整类
node tools/sheets.mjs                                   # 全库导出到 sheets/
node tools/act.mjs melee/sword-slash --sheet            # 连角色动作一起烘焙成图（含受击/收招）
```

产出：

```json
{
  "frames": [ { "frame": { "x": 0, "y": 0, "w": 288, "h": 192 }, "duration": 33 } ],
  "meta": {
    "app": "https://github.com/patch-gg/pixelfx",
    "frameTags": [{ "name": "frost-nova", "from": 0, "to": 102 }],
    "pixelfx": {
      "id": "ice/frost-nova", "fps": 30, "loop": false,
      "frameSize": [288, 192], "pivot": [144, 150], "columns": 11,
      "act": { "windup": 0.34, "recovery": 0.8, "onBody": false,
               "hits": [{ "t": 0.42, "freeze": 0.1, "shake": 0.26, "amp": 2 }],
               "poses": [ { "t": -0.34, "how": "smooth", "pose": {...} } ] }
    }
  }
}
```

各引擎怎么吃：

| 引擎 | 导入方式 | 备注 |
|---|---|---|
| **Aseprite** | 直接打开导出的 JSON + PNG | 因为它就是 Aseprite 格式，可再编辑/加 tag |
| **Godot 4** | Aseprite 导入插件（如 [godot-aseprite-wizard](https://github.com/viniciusgerevini/godot-aseprite-wizard)），或自写 `SpriteFrames` 生成器 | `pivot` → `Sprite2D.offset`；`fps` → `AnimatedSprite2D.speed_scale`；`freeze/shake` 自己实现 |
| **Unity** | 官方 2D Aseprite Importer（`com.unity.2d.aseprite`）或自写 ScriptedImporter | 注意：批次导入时要按 `pivot` 设 `Sprite.pivot` |
| **GameMaker** | 导入条带图（strip），JSON 转 GML 数组 | GameMaker 没有 Aseprite 导入器，需要小脚本 |
| **Defold** | Atlas + Aseprite 导入插件 | `pivot` 手工设 |
| **LÖVE** | `Image` + `Quad`，JSON → Lua table | 简单 |
| **Bevy** | TextureAtlas / bevy_aseprite 类 crate（未核实具体 crate 维护状态） | |
| **Unreal** | Paper2D Flipbook，或材质做 UV 动画 | 需要把网格转成 flipbook |
| **Any / 自研** | 读 JSON 的 `frames[].frame` + `duration` 即可 | 格式足够简单 |

### 4.1 烘焙版会损失什么（工程账）

| 损失 | 原因 | 缓解方式 |
|---|---|---|
| **加色光丢失** | 精灵表只能烘焙成 RGBA（光变成带 alpha 的颜色），在亮背景上会"发灰" | ① 只用于暗背景；② **增强导出器：把 `color` 和 `light` 分别导出两张图**，引擎里用 additive 混合还原（pixelfx 内部本来就是双缓冲，只是导出器没拆） |
| **运行时换色丢失** | palette 在烘焙时已固化 | ① 导出多套 palette 变体；② **增强导出器：额外导出一张"ramp 索引图"**，引擎 shader 按索引查 ramp → 真正运行时换色 |
| **seed 变化丢失** | 每个变体都要单独烘 | 只烘 2~3 个常用变体；或要求"运行时才需要变化"的效果走移植 |
| **内存/显存** | 每帧都是整张画布，未裁剪 | 估算：288×192、3.4s@30fps ≈ 103 帧 ≈ **22 MB 未压缩 RGBA**；96×72 的 1s@30fps ≈ 31 帧 ≈ **0.86 MB**。大特效必须降 fps、缩短时长或运行时重放 |
| **act 只是数据** | 冻结/震屏/受击反应需要宿主实现 | 读 `meta.pixelfx.act`，在引擎里做 hit-stop（暂停 update）+ 震屏 + 目标受击动画；这块本来就不可能"导出" |
| **不能 seek/随机** | 一次性特效是顺序播放 | 对"命中减速/时间缩放"需求，用引擎自己的动画播放器（一般都支持变速） |

> **给 code-fx 的启发**：如果我们的目标是"同一套特效既能在 Web 里实时跑、又能给 Godot/Unity 供货"，导出器应该一次出 **3 张图 + 1 个 JSON**：`color.png`、`light.png`、`index.png`（ramp 索引）+ `meta`。这样加色光和运行时换色两个最大的损失都能补回来，而核心库不用改。

---

## 5. D 类：移植内核（要"原生运行时"就只能这样）

### 5.1 移植量评估

| 模块 | 行数 | 移植难度 | 备注 |
|---|---|---|---|
| `painter.js` | 353 | ★★☆ | 逻辑直白；目标语言的逐像素 API 是唯一坑（见下） |
| `fx.js` | 131 | ★☆☆ | 帧/合成 |
| `color.js` + `math.js` | 239 | ★☆☆ | ramp/噪声/缓动，纯数学 |
| `shapes.js` + `font.js` | 143 | ★★☆ | 形状/像素字体 |
| `sim.js` | 442 | ★★★ | 粒子物理，要逐条对照 |
| `act.js` + `rig.js` + `poses.js` | 1,026 | ★★★★ | 3D 骨架 + 姿势数据，工作量大且需要美术调 |
| `chain.js` + `actor.js` + `scene.js` | 204 | ★☆☆ | 组合/角色/背景 |

**合理分期**：

1. **先移 `painter + fx + color + math`（约 720 行）** → 纯函数型特效就能跑（火焰、护盾、传送门、UI）。
2. 再加 `sim`（442 行）→ 一次性冲击也能跑。
3. `act/rig` 最后做；如果只为"打击感"，其实**读精灵表 JSON 里的 `act` 数据 + 引擎自带动画**就够了，不必移植骨架。

### 5.2 各语言移植的性能陷阱

| 语言/引擎 | 陷阱 | 正确做法 |
|---|---|---|
| GDScript | `Image.set_pixel()` 极慢（每像素一次函数调用） | 用 `PackedByteArray` 直接写 buffer，最后 `Image.create_from_data()` |
| C# / Unity | `Texture2D.SetPixels32` 每帧要走托管↔原生 | 用 `GetNativeTexturePtr` + `SetPixels32` 到 `Color32[]` 池化复用，或 `Graphics.CopyTexture` |
| Lua (LÖVE) | 逐像素 Lua 循环慢 | 用 `ImageData:mapPixel` 的回调也慢；建议用 `love.image.newImageData` + 批量 FFI 或直接走精灵表 |
| Rust (Bevy) | 无问题 | 直接搬算法即可 |
| C++ (UE/GDExtension) | 无问题 | 可把 JS 翻译成 C++ 后做 SIMD 优化 |

---

## 6. 决策树

```
你的项目跑 JS 吗？
├─ 是（浏览器/Cocos/Electron/小游戏/Node/Cocos native）
│   └─ 直接 import pixelfx，按第 2 节接入。完。
└─ 否（Godot 原生 / Unity 原生 / UE / GameMaker / Defold / LÖVE / Bevy）
    ├─ 特效是否需要"运行时换色 / 每实例不同 seed / 跟随动态目标"？
    │   ├─ 否 → 精灵表烘焙（第 4 节）。C/Python/Node 脚本跑一次，产出 PNG+JSON。
    │   └─ 是 → 二选一：
    │        ├─ 增强导出器（color/light/index 三图）→ 引擎里用 shader 还原（推荐，改动最小）
    │        └─ 移植 painter+fx+color+math（约 720 行）→ 引擎内实时生成
    └─ 需要"角色表演（蓄力/冻结/受击/收招）"？
        ├─ 否 → 只播特效即可
        └─ 是 → 读 JSON 里的 meta.pixelfx.act，在引擎里实现 hit-stop + 目标动画（不用移植 rig）
```

---

## 7. 给 code-fx 的落地建议

| 我们的目标 | 建议路线 | 工作量 |
|---|---|---|
| **研究/演示/网页版 gallery** | 直接用 pixelfx 的 core + 工具链（已 clone 到 `references/pixelfx`） | 0（已有） |
| **自研一套内核（不依赖 pixelfx）** | 按 `01` 文档第 15 节分层实现；先做 MVP-0 + MVP-1 | 1,200 行左右 |
| **给 Godot 项目供货** | 精灵表 + act JSON；再增强导出器出 `light.png`（additive 图层） | 1~2 天（脚本层） |
| **给 Unity 项目供货** | 同上，用官方 Aseprite Importer；`index.png` + shader 换色 | 2~3 天 |
| **需要在原生引擎里实时换色** | 移植 `painter + fx + color + math`（约 720 行）到目标语言 | 3~5 天/语言 |
| **需要完整 act（角色表演）** | 不建议移植 rig；读 act 数据 + 引擎动画实现 | 取决于宿主动画系统 |

---

## 8. 核实状态

| 事实 | 状态 |
|---|---|
| `src/` 零 DOM/Node 依赖、只用 TypedArray | ✅ 本次 grep 实测 |
| 纯 Node（无 DOM）下直接 import core 并渲染 | ✅ 本次实测：Node v25.8.1，`document`/`window` 均为 undefined，frost-nova 205 帧 `draw+composite` 中位 **0.70ms/帧**，同 seed 两实例输出逐字节相同；脚本 `work/verify-core-node.mjs` |
| `pixelfx` 未发布到 npm registry（只能 GitHub 安装） | ✅ `https://registry.npmjs.org/pixelfx` 返回 404 |
| Godot 的 JS 互操作只在 Web 导出可用（`JavaScriptBridge`） | ✅ 官方文档存在该单例；Web-only 是其既有语义，未逐行摘录 |
| GodotJS 支持 V8/QuickJS/JavaScriptCore、MIT、仍测试中 | ✅ 抓取其 README 确认 |
| Unity 的浏览器互操作只在 Web 构建（`.jslib` 等） | ✅ 官方 Manual“Interaction with browser scripting”确认 |
| Godot Aseprite 导入插件 / Unity 官方 Aseprite Importer | ⚠️ 存在性为常识；具体包版本/分支未逐一核实 |
| Cocos Creator 原生包用 V8 跑脚本 | ⚠️ 经验判断，未抓文档核实 |
| 微信小游戏 `ImageData` 兼容性 | ⚠️ 未核实，建议实测 |
| GodotJS 上跑 pixelfx 的实测 | ⚠️ 未实测（本环境无 Godot） |

*相关文档：`01-pixelfx-core-architecture.md`（内核）、`03-authoring-log.md`（创作流程实测）、`04-comparison.md`（技术路线横向对比）。*