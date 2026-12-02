# code-fx —— 纯代码像素特效研究 + 单文件画廊

研究**开源与自创的纯代码特效**（不依赖美术素材、由代码逐帧生成的像素 VFX）：它们怎么设计、能用在哪些平台、怎么用 AI 批量生产，并把研究成果落成一个**可以搜索/筛选/实时播放 247 个特效的单 HTML 画廊**。

上游参考：[`patch-gg/pixelfx`](https://github.com/patch-gg/pixelfx)（244 个特效，MIT）。本项目另含 **3 个自创特效**，发现/复现并**修复了 1 个上游 core bug**，另加了一组**上游补丁**（`patches/`）。

- **在线画廊**：<https://wjy6290.github.io/code-fx/>（GitHub Pages，push 到 `main` 自动更新）
- **仓库**：<https://github.com/wjy6290/code-fx>（Public）

![画廊截图](docs/images/gallery.png)

> 画廊是**单个自包含 HTML**（约 1.2 MB，内联了 core 与全部特效），双击即可打开，不需要服务器、不需要联网。

---

## 目录

```
code-fx/
├─ index.html                   Pages 首页（1 秒跳转到画廊）
├─ gallery/                    单文件画廊
│  ├─ build.mjs                扫描全部特效 → 读 meta → esbuild 打包 → 内联成 index.html
│  ├─ app.js                   画廊前端（懒加载渲染、搜索、标签筛选、换色、详情）
│  ├─ template.html            HTML/CSS 模板
│  ├─ index.html               ← 构建产物（已提交，可直接打开/放 GitHub Pages）
│  └─ manifest.json            构建产物：全部特效的元数据清单
├─ fx/                         我们自己的原创特效（覆盖到 pixelfx 沙箱的 src/fx）
│  ├─ impacts/splinter-burst.js   模拟型 one-shot：重击砸裂木桩
│  ├─ weather/cinder-drift.js     纯函数型 loop：篝火余烬
│  └─ moves/thousand-swords.js    终极技：万剑归宗（剑阵 → 剑雨 → 聚气 → 主剑天降 → 消散）
├─ runtime/                     HTML 游戏运行时（零依赖：core 副本 + player + 注册表 + demo + 测试），见 docs/08
├─ style/canvas2d/              第二风格线 spike：Canvas2D 卡通渲染器 + Ember Slash + 像素/卡通对照，见 docs/09
├─ prompts/                     并行开发会话提示词（HTML runtime / Canvas2D 风格线）
├─ patches/                    上游补丁（整文件覆盖，MIT）
│  ├─ painter.js               + Painter.line(NaN) 有限数守卫（修死循环）
│  └─ check.mjs                + check --strict（warning 非 0 + 结尾 pop 规则）
├─ tools/
│  ├─ setup.mjs                一次装好：克隆上游 + 建沙箱 + 覆盖 fx/ + 打 patches/
│  ├─ apply-patches.mjs        应用/校验 patches（setup 自动调用）
│  ├─ cdp-shot.mjs             通过 CDP 给页面截图/取控制台错误（本沙箱 chrome --screenshot 不可用）
│  ├─ sprite-sheets.mjs        三图精灵表导出（color / light / index + palette，逐像素自检），见 docs/05
│  ├─ fetch-references.mjs     按需拉取 docs/07 的参考项目到 work/reference/（不入库，--list 查看）
│  └─ …                        见「验证脚本」
├─ docs/                       研究文档（01–09）+ 文档用图
├─ work/                       实验与验证（sandbox 与渲染产物不入库，脚本入库）
└─ references/pixelfx/         上游 checkout（不入库，由 setup 生成）
```

---

## 快速开始

```bash
# 0) 需要 Node ≥ 18
node tools/setup.mjs          # 克隆上游 pixelfx + 建 work/pixelfx-sandbox + 覆盖 fx/ 里的自研特效

# 1) 打开画廊（无构建步骤，直接开）
#    gallery/index.html        双击即可
# 或重新构建（改了特效/加了新特效后）
cd gallery && npm install && node build.mjs

# 2) 渲染单个特效的联系表（看每个采样帧）
node work/pixelfx-sandbox/tools/render.mjs fire/torch --zoom 3
#    → work/pixelfx-sandbox/records/fire/torch/contact.png

# 3) 质检 / 导出精灵表
node work/pixelfx-sandbox/tools/check.mjs weather/cinder-drift
node work/pixelfx-sandbox/tools/render.mjs ice/frost-nova --sheet

# 4) 三图导出（color / light / index + palette.json，换色只需换色板，自带逐像素重放自检）
node tools/sprite-sheets.mjs --layers --out work/export

# 5) HTML 游戏运行时（浏览器）：播放器 + 注册表 + demo，零依赖零构建
node runtime/serve.mjs          # → http://127.0.0.1:8123/runtime/demo.html
node runtime/test.mjs           # 无 DOM 验收测试（确定性/换色/结束即空/大帧）

# 6) 第二风格线 spike（Canvas2D 卡通）：像素 vs 卡通同屏对照
node style/canvas2d/serve.mjs   # → http://127.0.0.1:8124/style/canvas2d/demo.html
```

---

## 画廊（`gallery/index.html`）

- **247 个特效全部实时渲染**：滚动到时才创建帧缓冲并播放，离开视口释放；30fps 上限；无需视频素材。
- **搜索**：`/` 聚焦，匹配 id / 名称 / 描述 / 标签。
- **通用标签筛选**（饼图式多选：同组 OR、跨组 AND）：
  - 分类（21 类）、形态（模拟型 / 纯函数型）、循环（无缝循环 / 一次性）、特性（带动作编排 / 含替身角色）、来源（自研 / 上游）；
  - **内容标签云**：从每个特效的 `meta.tags` 自动汇总（`fire`、`impact`、`magic`…），带出现次数，可滚动。
- **全局换色**：默认 / 冰蓝 / 毒绿 / 黄金 / 灰白 / 糖果——所有特效实时换 palette（`fit()` 重采样），验证"参数化"能力。
- **详情**：点卡片 → 大图播放 + 完整 meta（形态、时长、画布、原点、调色板阶数、seed、act 命中点数、全部标签），可重播、改 seed。
- **新增特效即入画廊**：把文件放到 `fx/<分类>/<名字>.js`（遵守 pixelfx 的 `meta` 契约）→ `node tools/setup.mjs` → `node gallery/build.mjs`，它会自动出现在列表里，标签自动汇总。

标签来源分两层：**通用标签**由构建脚本从 meta 自动派生（分类/形态/循环/act/角色/来源），**内容标签**直接取 `meta.tags`——新增特效只要写好 `meta.tags`，就自动获得可搜索的标签。

---

## 研究文档

| 文档 | 内容 |
|---|---|
| [`01 内核拆解`](docs/01-pixelfx-core-architecture.md) | 双缓冲渲染器、Painter API、粒子工具箱、确定性、act 动作层、工具链、自研 MVP 分层（372 行） |
| [`02 平台接入矩阵`](docs/02-platform-integration.md) | 哪些平台能直接跑、哪些只能烘焙精灵表/移植；烘焙损失与三图补偿思路（273 行） |
| [`03 自创特效实测`](docs/03-authoring-log.md) | 用它的方法论做 2 个原创特效：11 轮迭代日志、换色验证、流程评估、core bug 复现（224 行） |
| [`04 技术路线横向对比`](docs/04-comparison.md) | pixelfx / Sprite Fusion / Hollow Crown / shader / 引擎粒子 / 骨骼动画，10 维矩阵 + 选型建议（348 行） |
| [`05 三图导出方案`](docs/05-three-texture-export-plan.md) | **P0 已落地**：`tools/sprite-sheets.mjs` 导出 color / light / index + palette 并逐像素自检；Godot / Unity 侧 additive 与运行时换色（P1/P2）待做 |
| [`06 特效资产池扩充`](docs/06-effect-asset-expansion.md) | **两条方向可行性研究**：① 同风格新形式（万剑归宗原型，已入库）② 非像素风格（超采样 / Canvas2D 卡通 / WebGL 写实 PoC）+ 方案与开发顺序建议 |
| [`07 参考项目清单`](docs/07-vfx-reference-projects.md) | GitHub 高星代码特效项目（像素 / 卡通 / 写实 / 编辑器 / 学习合集），含星数、许可与「看什么」 |
| [`08 HTML 游戏运行时`](docs/08-html-runtime.md) | `runtime/`：内核副本 + 播放器 API + 特效注册表 + demo + Node 无 DOM 测试；零依赖、零构建，游戏可直接 `import` |
| [`09 Canvas2D 卡通风格线`](docs/09-canvas2d-style-line.md) | 第二风格线 spike：零依赖 Canvas2D 渲染器 + Ember Slash 样板特效 + 像素/卡通同屏对照；结论与立项建议 |

### 三句话结论

1. pixelfx 不是素材库，是「双缓冲微型渲染器 + 特效 DSL」：**2.6k 行 core 撑起 244 个特效**（平均 147 行/个），零依赖、零 DOM。
2. 它能在**任何 JS 运行时**直接跑（浏览器 / Phaser / Cocos / Node…）；Godot 原生、Unity 原生等只能**精灵表烘焙**或**移植约 720 行内核**。
3. 它真正的护城河是**契约 + 工具链**（确定性 seed、联系表、`check` 质量门、精灵表 + act 时序导出）——没有机器可判的验收，AI 生成的特效无法收敛。

---

## 验证脚本

| 脚本 | 用途 |
|---|---|
| `work/verify-core-node.mjs` | 纯 Node（无 DOM）下 import core 出帧 + 确定性 + 帧成本（frost-nova 中位 0.70ms/帧） |
| `work/count.mjs` / `count-lines.mjs` / `count-tools.mjs` | 特效类型/行数口径/工具链规模统计 |
| `work/palette-swap.mjs` | 绕开 Windows 命令行 JSON 引号问题，直接调 fxlib 做换色/换 seed 验证 |
| `work/line-nan-*.mjs` | 复现上游 core 的 `Painter.line(NaN)` 死循环，并验证 `patches/painter.js` 修复后变成可诊断错误 |
| `work/end-pop-analysis.mjs` | 全库一次性特效的「最后一帧残留 vs 峰值」分析，用来校准 `--strict` 的 end-pop 阈值 |
| `work/gallery-test.mjs` | 通过 CDP 对画廊做交互冒烟测试（数量/筛选/搜索/详情/真实像素/控制台错误） |
| `tools/cdp-shot.mjs` | 通过已有 headless Chrome 的 CDP 截图并收集控制台错误 |
| `tools/apply-patches.mjs` | 应用/校验 `patches/`（`--check` 只校验）；`setup.mjs` 会自动调用 |
| `tools/sprite-sheets.mjs` | **三图导出（P0）**：每个特效输出 color / light / index 三张对齐图 + `palette.json` + 扩展 Aseprite JSON，并对索引重放、`composite` 等价做逐像素自检；跑完全量出 `report.md` |
| `tools/fetch-references.mjs` | **参考项目按需拉取**：`--list` 看清单，`--only/--category/--all` 浅克隆到 `work/reference/`（不入库，用完可删） |
| `runtime/test.mjs` | **HTML 运行时验收**：3 个特效 × 20 帧 + 确定性/换色/结束即空/大帧/浏览器安全，共 14 项断言 |

---

## 上游补丁（`patches/`）

启动时 `node tools/setup.mjs` 会自动把 `patches/` 里的两个整文件覆盖进沙箱（`work/pixelfx-sandbox`），
因此渲染、质检、画廊构建用的都是打过补丁的版本；上游 `references/pixelfx` 保持原样，便于对比。

| 补丁 | 改动 | 为什么 |
|---|---|---|
| `patches/painter.js` | `Painter.line()` 入口加 `Number.isFinite` 守卫，非有限坐标直接抛错 | 上游这里会 `for(;;)` 死循环（`NaN !== NaN` 永不收尾），进程 100% CPU 且无栈；本项目实测踩到 |
| `patches/check.mjs` | 新增 `--strict`：warning 也非 0 退出；一次性特效「最后一帧」的可读像素不得超过 max(24, 峰值的 5%) | 原 check 只有 FAIL 才非 0，CI 拦不住警告；结尾「pop」是静态联系表看不出的质量坑（按"最后一帧 vs 峰值"判，避免误杀健康淡出） |

```bash
node tools/apply-patches.mjs            # 应用 + 校验
node tools/apply-patches.mjs --check    # 只校验
node work/pixelfx-sandbox/tools/check.mjs --strict ice/frost-nova
```

对当时的全库 246 个特效跑 `--strict` 的实测结果：**244 pass / 2 fail / 4 warnings**（`work/strict-report.txt`）——
2 个 fail 是上游自身的结尾 pop（`impacts/blunt-hit`、`nature/boulder`），4 个 warning 是天气类的慢帧（4.1–4.8ms/帧）。
也就是说这条规则确实能挑出「静态联系表看不出来」的问题，而不会误杀健康的淡出。

两个补丁都是上游文件的整文件副本（MIT，署名见 `NOTICE.md`），不做 `.patch` 文本拼接，避免半途失败。

---

## 多设备同步

> **强制协作规则**（细则见 [AGENTS.md](AGENTS.md)）：本仓库在多台设备上并行开发。
> **改动前必须先 `git pull`**（远端有新提交时先拉取再改）；**改动后必须提交并 `git push`**，始终保持双端同步。
> 上游更新带来新特效时，`gallery/` 的重建产物（`index.html` + `manifest.json`）要**与改动一起提交**。

本仓库**不入库**两类可再生内容：上游 checkout（`references/pixelfx`）与沙箱（`work/pixelfx-sandbox`）。新设备上：

```bash
git clone https://github.com/wjy6290/code-fx.git code-fx && cd code-fx
node tools/setup.mjs        # 装上游 + 沙箱 + 覆盖 fx/ + 打 patches
cd gallery && npm install && node build.mjs   # 需要重新构建画廊时
```

`gallery/index.html` 已提交，克隆后可直接打开；push 到 `main` 后 GitHub Pages 会自动重新部署
（在线画廊：<https://wjy6290.github.io/code-fx/>）。

### 首次建立 GitHub 远端（一次性）

```bash
# 1) 在浏览器打开 https://github.com/new 建一个空仓库（不要勾选 README/gitignore/license）
#    建议仓库名: code-fx
# 2) 在本目录执行：
git remote add origin https://github.com/<你的账号>/code-fx.git
git push -u origin main        # 第一次会弹出 GitHub 登录（Git Credential Manager），授权一次即可
# 之后每次同步只需：
git push
```

> 注意：本仓库不包含上游源码，所以仓库很小（约 3 MB，主要是 `gallery/index.html` 与文档图片）；
> 拉下来之后必须先跑 `node tools/setup.mjs` 才能重新构建/渲染。

---

## 许可与致谢

- 本项目代码：MIT（`fx/` 下的自创特效同样 MIT）。
- 上游 [patch-gg/pixelfx](https://github.com/patch-gg/pixelfx)：MIT；`src/core/sim.js` 与部分特效改编自 Hugo Duprez 的 [Sprite Fusion pixel-art VFX](https://www.spritefusion.com/pixel-art-vfx)（MIT），`act` 手法借鉴自 [Hollow Crown](https://github.com/rehan-remade/hollow-crown)（MIT），详见 `references/pixelfx/NOTICE.md`。
- `gallery/` 里的 Patch Pixel 字体属于上游，不在 MIT 范围内（本项目的画廊使用系统字体）。