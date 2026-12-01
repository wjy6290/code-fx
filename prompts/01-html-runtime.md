# 任务：为 code-fx 做一个零依赖的 HTML 游戏运行时（runtime）

你是 code-fx 项目的开发 agent。工作区：`E:\AIProject\code-fx`（Windows / PowerShell 5.1 / Node v24 在 PATH）。

## 0. 先读这些（必须）

1. `AGENTS.md`：项目强制规则（改动前 fetch/pull，改动后 commit + push；不强推 main；画廊产物随 fx 改动一起提交）。
2. `README.md`、`docs/01-pixelfx-core-architecture.md`：项目是什么、内核怎么组织。
3. `docs/06-effect-asset-expansion.md` §1/§2：内核能力与已确认决策（序列帧只留档、网页游戏直接用 JS 特效）。
4. `docs/07-vfx-reference-projects.md`：参考项目（用 `node tools/fetch-references.mjs --only pixelfx` 拉上游参考）。

## 1. 现状

- `work/pixelfx-sandbox/` 是上游 pixelfx 的沙箱（`node tools/setup.mjs` 生成，**可再生，不要修改**）：内核在 `work/pixelfx-sandbox/src/core/`（`index.js` 汇总导出；`fx.js` 有 `createFrame/clearFrame/createFx/composite`）。
- 我们的特效在 `fx/`：`moves/thousand-swords.js`（万剑归宗，纯函数型）、`impacts/splinter-burst.js`（模拟型）、`weather/cinder-drift.js`（循环型）。
- 画廊 `gallery/` 是单文件 HTML，但它把内核打包内联了；**我们要的是一个可被游戏直接 import 的轻量运行时**，不是画廊。
- 现有工具：`tools/setup.mjs`、`tools/sprite-sheets.mjs`、`tools/fetch-references.mjs`。

## 2. 并行冲突约定（重要）

另一个会话正在并行开发 `style/canvas2d/**`（卡通风格线）。你必须：

- 从最新 `origin/main` 创建并切换到分支 **`feat/html-runtime`**。
- **只写**：`runtime/**`、`docs/08-html-runtime.md`（新建）。
- **不要改**：`README.md`、`docs/06-effect-asset-expansion.md`、`gallery/`、`fx/`、`work/pixelfx-sandbox/src/core`、`style/**`。
- 完成后 push 自己的分支（`git push -u origin feat/html-runtime`），**不要合并 main**。
- 最终回复：分支名、commit hash、文件清单、验证证据、已知限制。

## 3. 交付物（全部零依赖，不 npm install）

### 3.1 `runtime/core/` —— 可独立进游戏的内核副本

- 从 `references/pixelfx/src/core` 复制（若未生成，先跑 `node tools/setup.mjs`，再从 `work/pixelfx-sandbox/src/core` 复制）。建议整个 `src/core/*.js` 全带上（约 2.6k 行，零依赖）。
- 保留上游 MIT 版权头；在 `runtime/README.md` 和仓库 `NOTICE.md` 里注明来源（参考 `NOTICE.md` 现有写法）。
- `runtime/core/index.js` 汇总导出（可直接用上游的 index.js）。
- **runtime 不能依赖 `work/` 目录**——游戏项目只拷 `runtime/` + `fx/` 就能跑。

### 3.2 `runtime/player.js` —— 播放器 API

至少提供：

```js
const player = createPlayer({ canvas, scale: 2, fps: 30, background: "ground" }); // 或 width/height
player.register(id, effectModule);            // 也支持一次性 registerAll
player.play("moves/thousand-swords", { x, y, seed, palette, accent, options, loop });
player.pause() / player.resume() / player.stop();
player.seek(t);                                // 纯函数型精确；模拟型按固定步长推进
player.update(dtSeconds);                      // 固定步长累加器（30Hz 模拟，60Hz 渲染不可穿透）
player.render();                               // ImageData -> 离屏 canvas -> 最近邻放大 -> 目标 canvas
player.setPalette(palette) / player.setSeed(n); // 热切换（重建实例）
player.onDone(cb);
player.stats;                                  // { ms, fps } 最近 60 帧 draw+composite 耗时
```

实现要点：

- 用 core 的 `createFrame/clearFrame/createFx/composite/backdrop`；`ImageData` + `putImageData` + 离屏 canvas 做缩放（`imageSmoothingEnabled = false`）。
- one-shot 结束自动停（`fx.done()`）；loop 型按 `meta.loop` 循环。
- 不要每帧 new 大数组（帧缓冲/ImageData 复用）。
- 浏览器安全：player.js 只 import `./core/index.js`，**不得** import `node:fs` 等 Node API。

### 3.3 `runtime/effects.js` —— 特效注册表

用相对 ESM import re-export 我们的三个特效（不要复制特效源码，避免漂移）：

```js
export { default as ... }  // 或按 id 映射
import * as swords from "../fx/moves/thousand-swords.js";
```

导出 `createRegistry()` 返回 `Map<id, module>`。

### 3.4 `runtime/demo.html` —— 浏览器演示页（自证）

- 选特效、palette 切换（至少 3 套）、seed 重掷、play/pause/stop、时间滑杆（seek）、循环开关。
- 页面显示：当前特效、`draw+composite` ms/帧（最近 60 帧均值）、fps、canvas 尺寸。
- 至少演示 `moves/thousand-swords` + `weather/cinder-drift` 两个。
- 页面里捕获并显示 JS 错误（红色文本），保证截图能证明「无报错」。

### 3.5 `runtime/serve.mjs` —— 静态服务器

- `node runtime/serve.mjs [port=8123]`，服务**仓库根目录**（这样 `runtime/demo.html` 能 import `../fx/...` 与 `./core/...`）。
- 参考 `work/pixelfx-sandbox/tools/serve.mjs` 的写法（40 行内），不要复制粘贴它的 import 路径（它服务沙箱根目录）。

### 3.6 `runtime/test.mjs` —— Node 无 DOM 测试

- 加载 `runtime/core` + `runtime/effects`，对每个特效渲染 20 帧；
- 断言：① 有非空像素；② 同 seed/同 t 两次输出逐字节一致；③ 换 palette 后输出不同；④ one-shot 在 `t≥duration` 后为空；⑤ 大帧不抛异常。
- 输出 `ok <id> frames=N` 之类的清单，失败退出码 1。

### 3.7 `runtime/README.md` + `docs/08-html-runtime.md`

- API 参考 + 最小接入示例（HTML 游戏里如何 import、起固定步长循环、canvas 尺寸/缩放、调色板/seed、性能数据）。
- 与「序列帧/引擎移植」的关系（引 docs/05、docs/06 §3.4 的决策：网页运行时优先，序列帧只留档）。
- 已知限制（act 角色表演暂不支持，留钩子；模拟型 seek 的精度）。

## 4. 验收（缺一不可，最终回复贴证据）

1. `node runtime/test.mjs` 通过（贴完整输出）。
2. `node runtime/serve.mjs` 后，用无头 Chrome 截图 demo 页至少 3 张：播放中（万剑归宗中段）、换色后、循环特效；**用 read_image 亲眼确认非空白/非报错页**。
   截图命令参考（PowerShell）：
   ```powershell
   $chrome = 'C:\Program Files\Google\Chrome\Application\chrome.exe'
   & $chrome --headless=new --disable-gpu --hide-scrollbars --user-data-dir=$env:TEMP\cr-runtime --window-size=1600,900 --virtual-time-budget=6000 --screenshot="$PWD\work\tmp\runtime-1.png" "http://127.0.0.1:8123/runtime/demo.html"
   ```
3. 页面显示实测 ms/帧（贴三个特效的数据）。
4. **独立运行验证**：把 `runtime/` + `fx/` 复制到 `work/tmp/standalone/`（不含 work/ 其它内容），从该目录起服务器再截图一次，证明不依赖沙箱。
5. 分支 push 成功（贴 `git log --oneline -1` 与 push 输出）。

## 5. 硬性约束

- 零依赖：不 `npm install`、不引第三方库。
- 不改 `README.md` / `docs/06` / `gallery/` / `fx/` / `style/` / 沙箱 core。
- 不提交 `work/` 产物（`work/tmp/`、`work/reference/` 已 gitignore）。
- 不合并 main、不强推。
- 动作/角色表演（act）本阶段不做，只留 API 位置与文档说明。
- PowerShell 5.1 注意：npm 用 `.cmd`；命令行里避免复杂 JSON 引号（写脚本文件代替）。

## 6. 允许的参考

- 上游内核：`references/pixelfx`（MIT）——运行时就是对它的合法封装，注意署名。
- 画廊的播放代码 `gallery/app.js` 可参考其懒加载/渲染思路，但不要去改它。
- 网络抖动时：`git -c http.proxy=http://127.0.0.1:11047 push ...`（本机代理）。

完成后用中文回复：分支名、commit、文件清单、验证证据（测试输出 + 截图路径 + 性能数据）、已知限制、建议下一步。