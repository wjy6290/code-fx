# DeepSeek Harness 开发任务 · 补齐画廊内的动画预览

继续此前的 04「多来源画廊」工作。目标是让当前目录中**每个经核查可接入的现有条目**都能在画廊内看到真实动画，覆盖完整现有目录。以来源分组复用适配和烘焙流程。先接哪一批由你安排，最后按逐项结果交付全量验收。

## 基线与协作

- 阅读仓库 `AGENTS.md`、`prompts/04-multi-source-gallery.md`、`prompts/19-fix-gallery-preview-labels.md` 的链接分类修复、`gallery/README.md`、`gallery/sources/CONTRACT.md`、`docs/07-vfx-reference-projects.md` 和 `catalog/references.json`。执行 `git fetch origin`、`git status -sb`、`git rev-list --left-right --count HEAD...origin/main`。由 Codex 先验收并合入 prompt 19，拿到其准确 SHA 后用 `git merge-base --is-ancestor <修复SHA> origin/main` 验证。正式开发从包含该修复的最新 `origin/main` 创建独立 worktree 和新分支 `codex/fx-gallery-animation-coverage`。
- `ba0e5db` 的基线是 47 个项目、1,751 条目录记录，286 条实时、8 条离线、947 条标为官方链接、510 条仅索引。prompt 19 将其中 7 条无 URL 的伪链接归到仅索引，调整后是 940 条链接和 517 条索引，原 294 条能播放的资产继续可用。以锁定基线 manifest 的 UID 与实际核对结果为准。分支开展期间主线若又更新，先同步并核查范围。
- 写入限 `gallery/**`、`work/gallery-test.mjs`、必要的 `README.md` 与 `NOTICE.md`。允许更新项目已有目录中本任务所需的发布资产和元数据。参考检出可跨 worktree 只读共享，路径和 SHA 写入交接。发现目录或许可数据需修订时，在逐项清单中记录原字段、拟修订值和依据，保持原参考目录的项目与条目身份。

## 逐项覆盖

1. 为基线每个 UID 提供一条机器可读的处置记录，包含项目、原模式、最终模式、来源路径或原始 URL、固定提交及证据。最终模式可区分保留实时、保留离线、新增实时、新增离线、复用规范条目与保留外链或索引。提供可重复校验入口，确保 1,751 条正好各有一个结论。
2. 核查原链接与索引两组全部条目。`recommendedUse` 只用于排序，不能代替逐项判定。对每个确有特效内容、可获取并可在许可条件下分发的条目，选择实时适配或本地预渲染。检查固定版本的代码、示例输入、素材及其许可，保留所需署名或许可文本。记录渲染入口、固定参数、素材路径、帧数和时点。确实无法接入的项须逐项说明具体原因和证据，例如缺少哪一份素材许可、依赖哪一个无法取得的引擎或运行环境、哪个固定来源打不开，或本条本身只是框架功能或静态资料。需要另付费、使用专有宿主或依赖用户许可决策时列明，保留原入口。
3. Pixel VFX Codex 剩余 130 条可先用现有烘焙流程验证，保留现有 8 条。继续核查 Canvas Confetti、BeanFX、Effekseer、SpriteFX 等全目录中的可行项，并按同一来源共享适配器、离线渲染和打包方式。把 244 条 PixelForge 重复记录接到已有 Pixelfx 规范条目的动画。重复卡片保留自身名称、来源和许可，只引用现有播放对象或媒体。目录条目数保持可对账，规范资产和媒体覆盖统计按唯一 ID 计算，另报复用条目数。
4. 保持单个画廊入口。原有内联播放器继续支持单独双击 `index.html`。新增大批媒体可作为相对路径的发布文件，完整目录双击即能在 `file://` 播放，GitHub Pages 的项目子路径也能加载。加载元数据和文件的方式要实测两种环境，避免要求本地服务器才能打开完整目录。允许缺失的外置媒体给出明确状态并回退到出处，现有播放器仍可用。避免单一 HTML 随大批媒体膨胀，控制资产体积、解码和常驻内存。仅在可见区域或打开详情后加载播放，离屏停播并释放资源，保留现行 WebGL2 上下文预算。使用同目录发布资源和已有播放组件，禁止把第三方 CDN、iframe、网页截图、单张静态图或通用占位动画计作新增动画。保留现有外链操作与原交互布局。

## 构建、验收与交接

从分支 worktree 根目录操作。已有固定版本共享检出时，核对 SHA 后使用带引号的相对或绝对路径。默认取源与构建如下。

```bash
git fetch origin
git status -sb
git rev-list --left-right --count HEAD...origin/main
npm --prefix gallery ci
node tools/setup.mjs
node tools/apply-patches.mjs --check
node tools/fetch-references.mjs --pinned --only jeff-fx-forge pixel-vfx-codex
node gallery/build.mjs
node work/gallery-test.mjs
node gallery/test/jeff.test.mjs
node gallery/test/codex.test.mjs
node gallery/test/style.test.mjs
node gallery/tools/bake-codex-previews.mjs --check --checkout work/reference/pixel-vfx-codex
git diff --check
```

- 其他来源按实际项目 ID 使用 `node tools/fetch-references.mjs --pinned --only <项目ID>`，或使用共享检出。构建可用 `node gallery/build.mjs --reference-dir "<共享参考父目录>"`。用 `git -C "<共享参考父目录>/<项目ID>" rev-parse HEAD` 与目录 SHA 核对。来源测试通过 `JEFF_FX_CHECKOUT`、`CODEX_CHECKOUT` 指向各自子目录。为新增的烘焙或适配流程提供对固定输入的完整生成命令和只读校验命令。
- 对每个新增动画在源或发布资产上自动验证至少两帧含实际内容且像素有变化，记录时点、非空像素或可复核的等价指标、帧哈希及媒体摘要。规范条目的复用记录核对目标可播与出处独立。按来源与全库分别统计原有保留、新增实时、新增离线、复用和仍留外链/索引的个数。列出总覆盖，并说明所有未内播或未能核实的条目，避免把未处理的可行项写成验收通过。
- 用浏览器在完整目录的 `file://` 和模拟 GitHub Pages 项目子路径的本地 HTTP 两种方式验收。每个新增来源和播放方式至少有实际画面换帧样本，覆盖缩略图、详情、离屏、缺文件回退和真实项目链接。回归原 294 条的清单及代表画面、三风格对照、WebGL2 降级，核对运行期间无异常和无第三方请求。对照旧 HTML 及最终产物字节数，报告 HTML、新增发布资产总量、单项最大尺寸和首次加载实际请求。发布文件需符合普通 Git 的 100 MB 单文件上限和 GitHub Pages 的 1 GB 站点上限。需要时按来源拆分媒体图集。验收合入后由 Codex 再核对 Pages。 [仓库限额](https://docs.github.com/en/repositories/creating-and-managing-repositories/repository-limits) · [Pages 限额](https://docs.github.com/en/pages/getting-started-with-github-pages/github-pages-limits)
- 分支提交只包含源码、许可、逐项机器可读交付数据、构建产物 `gallery/index.html` 和 `gallery/manifest.json`，以及画廊实际引用且获准发布的媒体（如帧图集）。本地上游检出、依赖、截图、日志和临时验证输出留在忽略目录。逐个 `git add`，按 `type(scope): subject` 提交，推送 `git push -u origin codex/fx-gallery-animation-coverage`。执行 `git fetch origin`、`git status -sb`、`git rev-parse HEAD`、`git ls-remote --exit-code origin refs/heads/codex/fx-gallery-animation-coverage`，核对本地和远端 SHA。保留已发布历史，主线合并与发布由 Codex 负责。
- 交付时给出远端分支与 SHA、基线 SHA、逐项清单路径、各来源和全库覆盖、验证命令与结果、产物大小、剩余条目和证据。遇到阻碍要写清影响范围与具体原因，继续完成其余可行条目。
