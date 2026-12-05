# code-fx —— 纯代码特效研究 + 单文件画廊

研究开源与自研的纯代码特效，涵盖像素、Canvas2D 卡通和 WebGL2 写实风格，并用独立的「视角」轴收录固定镜头斜俯视样板。单 HTML 画廊收录 **47 个项目的 1,972 条特效**，包括 **507 条实时播放、392 条离线动画、244 条复用规范动画、651 条官方链接和 178 条仅索引**；每条另有固定版本的机器可读处置记录与证据，原 8 条 Codex 代表预览内嵌在单文件 HTML 中。

画廊内有 **7 个自研像素特效、2 个卡通特效、2 个写实特效和 221 条斜俯视像素条目**（斜俯视只改变视角、风格仍是像素；含首轮 3 条样板、Batch-1 20 条与全量扩充 198 条，共 232 个自研条目）。像素运行时基于 [`patch-gg/pixelfx`](https://github.com/patch-gg/pixelfx)（MIT），`patches/` 包含内核修复和质检补丁。

- **在线画廊**：<https://wjy6290.github.io/code-fx/>（GitHub Pages，push 到 `main` 自动更新）
- **仓库**：<https://github.com/wjy6290/code-fx>（Public）

![早期像素画廊截图](docs/images/gallery.png)

> 双击 `gallery/index.html` 即可离线使用搜索、筛选、实时播放及已内联的离线预览。跳转到外部官方链接时需要联网。

---

## 目录

```
code-fx/
├─ index.html                   Pages 首页（1 秒跳转到画廊）
├─ gallery/                    单文件画廊
│  ├─ build.mjs                读取参考目录和播放器输入，构建单文件输出（含交付覆盖门禁）
│  ├─ app/main.js              画廊前端（懒加载渲染、搜索、筛选、换色、详情）
│  ├─ app/players/oblique.js   斜俯视实时播放器（复用任务 22 场景 / 任务 23 样板）
│  ├─ sources/oblique.mjs      斜俯视样板 → 画廊稳定 UID 注册表
│  ├─ lib/effect-coverage.mjs  新增特效交付覆盖门禁（构建 + 测试共用）
│  ├─ test/                    来源/风格/覆盖率测试（含 effect-coverage.test.mjs 交付门禁）
│  ├─ template.html            HTML/CSS 模板
│  ├─ index.html               ← 构建产物（已提交，可直接打开/放 GitHub Pages）
│  └─ manifest.json            构建产物：元数据、输入版本和覆盖统计
├─ catalog/references.json      参考项目和条目目录
├─ fx/                         7 个原创像素特效（覆盖到 pixelfx 沙箱的 src/fx）
├─ runtime/                     HTML 游戏运行时（零依赖：core 副本 + player + 注册表 + demo + 测试），见 docs/08
├─ style/canvas2d/              卡通渲染器、雷击与火球投掷，以及 Ember Slash 样板
├─ style/webgl2/                写实渲染器、雷击与火球投掷
├─ prompts/                     并行开发与验收会话提示词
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
├─ docs/                       研究文档与用图（01–10）
├─ work/                       实验与验证（sandbox 与渲染产物不入库，脚本入库）
│  ├─ oblique/                 任务 22 斜俯视场景播放器 + 任务 23 斜俯视像素样板（画廊内联）
│  └─ …                        其余实验、验收脚本与产物
└─ references/pixelfx/         上游 checkout（不入库，由 setup 生成）
```

---

## 快速开始

直接体验时打开 [画廊](gallery/index.html)。需要重新构建时，从仓库根目录运行以下命令（需 Git、Node.js 和 npm）。构建会核对 Jeff FX 和 Pixel VFX Codex 的固定提交，可通过 `--reference-dir` 复用共享检出。 [完整构建说明](gallery/README.md)

```bash
node tools/setup.mjs
npm --prefix gallery ci
node tools/fetch-references.mjs --pinned --only jeff-fx-forge pixel-vfx-codex
node gallery/build.mjs
```

```bash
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

# 6) 预览两条非像素风格线
node style/canvas2d/serve.mjs   # → http://127.0.0.1:8124/style/canvas2d/preview.html
node style/webgl2/serve.mjs     # → http://127.0.0.1:8125/style/webgl2/preview.html
```

---

## 画廊（`gallery/index.html`）

- 按风格、视角、项目、预览方式、分类和内容标签筛选。按 `/` 聚焦搜索，支持名称、ID、来源项目与源码路径。
- 实时卡片进入视口才创建播放器，离开时释放。详情显示出处和许可，按条目能力提供改 seed、换色和重播。
- 雷击与火球投掷都可以并排对照像素、卡通、写实版本，共用同一时间轴。
- 221 条斜俯视像素条目（首轮 3 条样板：治疗阵 / 火球投掷 / 残影回锋；Batch-1 20 条空间改编：营火、瀑布、拾取光柱、连锁闪电、奥术光束、三段连击、上勾拳、重落、冰刺、大爆炸、追踪导弹、激光栅栏、黑洞、角色瓦解、眩晕、伤害数字、斜雨、圣盾、根须缠绕、蝙蝠；全量扩充 198 条由 A–F 六线交付，覆盖 pixelfx 244 条上游适配清单的全部 221 条待处理 UID：G2–G10 空间改编 198 条 + G10 screen-compat 18 条与 GP1 天空 5 条保留原 UID，适配矩阵 221/221 收口）构成独立于风格的视角轴：卡片实时播放（103 条循环条目带循环标记并按周期回绕），详情支持八方向、暂停/重播和拖动时间轴，并可从「打开横版原版 →」跳到对应横版条目；场景为 320×180 设计分辨率，整数倍最近邻放大。21 个代表案例（含保留原 UID 的虹膜屏幕兼容）的验收表见 [`work/oblique/samples/BATCH1-ACCEPTANCE.md`](work/oblique/samples/BATCH1-ACCEPTANCE.md)，244 条上游适配清单见 [`work/oblique/samples/BATCH1-ADAPTATION-MATRIX.md`](work/oblique/samples/BATCH1-ADAPTATION-MATRIX.md)。
- 新增特效必须走同一交付契约：源文件、画廊登记（稳定 UID + 来源/风格/视角）、可播放预览、manifest/覆盖记录与重建产物在同一交付中提交，`node gallery/build.mjs` 与 `node gallery/test/effect-coverage.test.mjs` 强制校验（详见 [gallery/README.md](gallery/README.md) 与 [AGENTS.md](AGENTS.md) §6）。离线预览会在构建期真正解码外置/内嵌 PNG 并按 UID 核对构建条目、运行时与最终清单是同一资产（帧尺寸/帧数/帧率一致）。新增自研像素特效时，在 `fx/<分类>/<名字>.js` 导出 pixelfx `meta`，然后重新运行 `node tools/setup.mjs` 并构建；卡通与写实资产通过对应的 `catalog.js` 注册；斜俯视样板另需注册 `work/oblique/samples/index.mjs` 与 `gallery/sources/oblique.mjs`。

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
| [`10 特效构成与重组`](docs/10-effect-composition.md) | 单体、内部分层和独立子件的核查，以及火球投掷的重组验证 |

实现与来源可查阅 [参考项目目录](catalog/references.json)、[Canvas2D 风格说明](style/canvas2d/README.md) 和 [WebGL2 风格说明](style/webgl2/README.md)。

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
| `work/gallery-test.mjs` | 通过 CDP 对画廊做交互冒烟测试（数量/筛选/搜索/详情/真实像素/控制台错误），含斜俯视卡片、视角筛选、详情控件与 HTTP 子路径 |
| `gallery/build.mjs` | 构建单文件画廊；3f2 段执行「新增特效交付覆盖」门禁，漏登记/重复 UID/无可播资产直接失败 |
| `gallery/test/effect-coverage.test.mjs` | 交付覆盖门禁单元测试：34 个自研源文件 → 画廊条目 → 播放器 → 清单全链路，10 项检查（含故意漏登记/重复 UID/无可播资产/无效引用/离线资产 UID 不一致等必须失败的反例） |
| `gallery/test/offline-media.test.mjs` | 正式构建回归：真实两帧 PNG 离线条目可构建并在 headless Chrome 换帧；只有文件头的坏图集、未知 PNG 关键块、损坏内嵌 PNG 必须构建失败（且失败在写画廊产物前） |
| `gallery/tools/audit-coverage.mjs --check` | 历史覆盖审计：锁定 1,751 条基线 UID 与完整清单新增 UID 逐条核对（理由/来源/校验和），漏基线/伪造新增/不可播新增失败 |
| `work/oblique/samples/test.mjs` | 221 条斜俯视像素条目的接口/渲染/横版原版播放器验收：8 个既有套件 + batch1 通用契约 + 37 个分组/线级套件（含 2026-12-05 接缝返修 `grow-seam-repair`）（每项均含接口/确定性/跳帧/八方向/整数像素/循环接缝或一次性尾段/特例断言） |
| `work/oblique/samples/tools/verify-matrix.mjs` | 244 条斜俯视适配矩阵校验（12 组断言，**需先 `node tools/setup.mjs`** 读取 `references/pixelfx` 上游清单）：§3 覆盖/唯一性/列对齐、交付对账 `2 + 21 + D + P = 244`、增量交付证据、样板/画廊注册表对账、keep-UID 横版卡片保留、§4.4 进度与 §5 异常项覆盖、§2.1 能力表、摘要常量；支持 `--json`，缺上游退出码 2 |
| `work/oblique/scene/test.mjs` | 固定镜头斜俯视场景播放器验收：投影/排序/挂点/八方向/独立夹具/多目标/角色位移/道具锚点/screen 层/replaceActor/characterPixels/水下体积 NEW-1（47 checks） |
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
> 新增特效还必须遵守**交付契约**（[AGENTS.md](AGENTS.md) §6）：源文件、画廊登记、可播放预览、manifest/覆盖记录与重建产物在同一次交付完成，并通过 `node gallery/build.mjs` 与 `node gallery/test/effect-coverage.test.mjs`。

上游检出 `references/pixelfx/`、参考项目检出 `work/reference/` 和沙箱 `work/pixelfx-sandbox/` 是本地可再生内容。新设备克隆仓库后，按 [构建说明](gallery/README.md) 准备沙箱、构建依赖和两个固定版本的外部来源。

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

---

## 许可与致谢

- 本项目代码：MIT（`fx/` 下的自创特效同样 MIT）。
- 上游 [patch-gg/pixelfx](https://github.com/patch-gg/pixelfx)：MIT；`src/core/sim.js` 与部分特效改编自 Hugo Duprez 的 [Sprite Fusion pixel-art VFX](https://www.spritefusion.com/pixel-art-vfx)（MIT），`act` 手法借鉴自 [Hollow Crown](https://github.com/rehan-remade/hollow-crown)（MIT），详见 `references/pixelfx/NOTICE.md`。
- `gallery/` 里的 Patch Pixel 字体属于上游，不在 MIT 范围内（本项目的画廊使用系统字体）。
