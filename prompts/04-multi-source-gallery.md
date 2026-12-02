# 把画廊扩展为多来源、三风格的特效浏览入口

你是 code-fx 的 DeepSeek Harness 开发会话。先读 `AGENTS.md`、`README.md`、`gallery/README.md`、`gallery/build.mjs`、`gallery/app.js`、`gallery/template.html`、`work/gallery-test.mjs`，再读 `prompts/03-reference-intake.md` 的目录契约。现有画廊是可直接双击打开的单文件，已提供像素特效播放、搜索、筛选、换色和详情。新增的画廊应能发现参考目录里的来源与特效，播放已接入的条目，并把同一技能的像素、卡通、写实版本关联起来。

## 分支与写入范围

- 分支 `codex/fx-gallery`。先执行 `git fetch origin`、`git status -sb`、`git rev-list --left-right --count HEAD...origin/main`。现有工作区有来源不明的改动时保留现场。以最新 `origin/main` 创建独立 worktree。复用任务分支时先检查偏离，尚未推送的提交可 rebase。已有推送的检查点需要吸收新基线时，在任务分支合入最新 `origin/main`。解决冲突后继续。
- 只提交 `gallery/**`、`work/gallery-test.mjs`、根目录 `NOTICE.md`。参考目录和卡通、写实样板由其他会话交付。构建缓存、参考仓库、截图和日志放在已忽略的位置。
- 完成后再次 fetch，按上面的方式同步新基线并复验。逐个暂存任务文件，按 `type(scope): subject` 提交，例如 `feat(gallery): 支持多来源和三种特效风格`。执行 `git push -u origin codex/fx-gallery`，再 fetch 并用 `git rev-parse HEAD` 和 `git rev-parse origin/codex/fx-gallery` 核对 SHA，确认 `git status -sb` 干净。遇到非快进，先查远端任务分支新增提交，再安全纳入其历史。Codex 负责验收、合入和推送 `main`。禁止强推。

## 数据交接与接入顺序

1. 先保留现有 Pixelfx 路径并设计多来源读取、卡片和筛选。可用独立测试夹具验证另一来源及样板注册表的接入。收到参考目录会话的分支 SHA 后，读取该版本的 `catalog/references.json` 与固定版本素材。参考目录分支未合入时，可在专门的验证 worktree 合并后测试，任务提交保持本会话的写入范围。优先只读使用参考会话交接的主仓库 `work/reference/`，先核对依赖的 checkout SHA。共享目录不可读时按交付工具的固定版本用法准备所需项目子集，例如 `node tools/fetch-references.mjs --only jeff-fx-forge --pinned --out work/reference`。交接中列出准确 SHA 和命令。
2. 目录顶层 `projects`，项目具有 `id`、`repo`、`commit`、`status`、`effects`，条目具有 `id`、`name`、`style`、`sourcePath` 和可选 `previewUrl`。项目 ID 包含 `pixelfx`、`jeff-fx-forge`、`code-fx`，以及其他外部来源。风格为 `pixel`、`cartoon`、`realistic`、`other`、`unknown`。读取目录交付的来源、许可、样本、重复、适配标记等可选数据。连接键为 `<projectId>:<sourceEffectId>`。现有 Pixelfx 画廊 ID 保留 `分类/名称`，已经存在的自研条目保留原 ID。外部条目使用带项目命名空间的稳定新 ID，分类根据明确的字段或源条目映射生成。构建时对碰撞给出可定位的错误。
3. 先接 Pixelfx、自研和 Jeff FX。Jeff FX 的上游 `makeJob()` 或同等独立入口给出 `job.frame(f).pixels`、宽高、fps 和帧持续时间。用原生帧保留效果表现，并依据 `job.durations` 处理时序。优先完成飞龙在天、太极阵法、霜冻手雷、垂柳烟花等检测样本，然后以完整 31 个已核准 preset 为目标。共用适配器和定点取源，移除演示舞台对打包入口的依赖。保留授权范围内的实际依赖和完整版权及许可文字，覆盖 `NOTICE.md` 和单独分发的 HTML。当前构建使用 `legalComments: "none"`，需要显式保留声明。示例舞台角色、环境、字体和网页资源需有独立依据。
4. 把参考目录的所有已发现特效纳入可搜索范围。对于已有合适原生渲染或能小幅适配、许可清楚的效果，接入实时播放。遇到适配成本较高但许可覆盖预渲染帧分发的效果，可以打包独立特效的预渲染帧，标记为「离线预览」。其余根据目录数据提供官方预览链接或来源索引。重复效果可并入规范条目，保留各来源并让重复条目也能通过名称和来源被定位。Pixel VFX Codex 以固定版本 `LICENSE` 正文和参考会话的审查结果为准。实测代表条目，写明原始 `PXFX.define` 的场景依赖、接入成本和上游署名。实时、离线预览、外链和仅索引分别标记和计数。项目无审核到的单独特效时仍有项目级入口。

## 卡通和写实资产契约

画廊读取 `style/canvas2d/catalog.js` 和 `style/webgl2/catalog.js`，两个模块均导出 `entries`。每个注册条目包含 `{id, name, category, duration, loop, size, origin, tags, referenceEffectId, create}`。`duration` 以秒计，`size` 和 `origin` 是数值对。`create({canvas, seed, palette})` 返回 `{render(timeSeconds), dispose()}`。时长、生命周期和调色板控制由该条目实际支持的能力决定。

用 `referenceEffectId` 关联同一技能，例如 `pixelfx:lightning/lightning-strike` 和 `pixelfx:moves/fireball-throw`。自研注册表条目的 `projectId` 取 `code-fx`，保留 `canvas2d:lightning-strike`、`canvas2d:fireball-throw`、`webgl2:lightning-strike`、`webgl2:fireball-throw` 的完整注册 ID。以唯一性校验避免与现有或外部条目碰撞。依赖尚未合入时构建现有来源，并用夹具跑同样的注册表契约验证。集成后可从任一技能的详情进入对应变体并并排对照。并排默认用同一个绝对时间轴，方便核对 `0.76s` 或 `1.41s` 等共同节点，单次效果结束后按自身契约收尾，其他效果继续。展示各自时长、循环状态、风格和出处。保持自研标签与风格标签独立。

## 浏览体验与构建

- 支持按风格、来源和既有分类筛选，搜索标题、ID、标签、来源和可核对的别名。保留同组多选和跨组联动、默认搜索与详情可用。来源区分自研、Pixelfx 和具体外部项目，每个外部条目能找到固定出处及许可。
- 保留现有全局设置和详情播放。对可播放的外部或非像素条目，缩略图与详情复用同一渲染契约。应验证重播、暂停、循环和单次结束，已支持的 seed 与换色控制要能改变真实输出。仅索引、官方链接、未支持能力使用如实的状态或对应操作。
- 复用可见区域才创建播放器的机制。为 WebGL2 采用共享渲染池或明确的上下文数量上限，离开视口、关闭详情时清理，避免滚动过多卡片造成上下文丢失。WebGL2 不可用时显示写实条目的相关信息和可执行操作，其他播放继续工作。
- 保持 `gallery/index.html` 可从 `file://` 离线打开。将实时播放所需代码、许可涵盖的离线预览帧和署名一起打包。外部链接由用户主动打开。`gallery/manifest.json` 保留现有字段语义，扩展来源、风格、参考关联、可用预览方式和相应统计。`gallery/README.md` 给出全新检出后安装画廊依赖、准备固定版本外部项目子集、选择共享参考目录并构建的完整命令。构建前核对所需 checkout 路径和 SHA。路径缺失或版本不符时，给出该项目的准备或修复命令。新设备可以单独准备这个子集。实际构建版本、引用来源和变更后的体积列入交接。
- 执行 `node tools/setup.mjs`、`node tools/apply-patches.mjs --check`、`node gallery/build.mjs`。Pixelfx 取源遵循现有流程，记录实际输入 SHA，并与已提交产物核对上游新增和本轮接入的数量。提交画廊源码时一并提交 `gallery/index.html` 与 `gallery/manifest.json`。交接集成验收时，待参考目录和风格会话合入后，Codex 用同一流程生成并提交最终两份产物。

## 验收与回复

- 扩充 `work/gallery-test.mjs` 的可复现浏览器检查，路径从当前仓库推导，兼容本机与其他设备。测试失败返回非零。以 `file://` 离线运行，验证原有特效保留且能播放、来源筛选和搜索、详情弹窗、换色、暂停重播、代表外部条目的真实逐帧变化，以及运行期间无 JS 异常。已有条目数以未改前清单为基线，上游变化单独统计。
- 使用目录数据校验 ID 唯一、来源与清单一致、源条目覆盖和各预览方式数量。验证 Jeff 31 项或逐条报告无法接入的精确原因，抽测代表作品的前中后帧、尺寸、seed 和所支持的换色输出。Pixelfx 的 `--strict` 只用于适用的 Pixelfx 格式项，其他渲染路径用浏览器帧和生命周期核验。
- 验证同技能多个风格的关联、并排、共同时间点及各自的结束行为。以实际可见像素或帧差确认实时和离线预览渲染，滚动多条写实卡片并反复开关详情验证资源释放。实装样板未交付时标明使用的夹具和仍需 Codex 验证的真实条目。记录至少一个浏览画面与同技能对照的验收证据路径。
- 汇报远端分支及精确 SHA、改动文件、各风格及来源的可播放数与索引数、采用的固定版本、执行的命令与实测结果、对照截图或相关证据、未支持的条目和剩余依赖。附另一个会话交接的精确 SHA，便于 Codex 重跑集成验收。
