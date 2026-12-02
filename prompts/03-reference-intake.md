# 补齐参考项目并交付特效目录

你是 code-fx 的 DeepSeek Harness 开发会话。先读 `AGENTS.md`、`README.md`、`docs/07-vfx-reference-projects.md` 和 `tools/fetch-references.mjs`。这次交付可复现的参考项目清单、逐项特效目录和接入验证记录，供画廊会话使用。

## 分支与写入范围

- 分支 `codex/fx-reference-intake`。先执行 `git fetch origin`、`git status -sb`、`git rev-list --left-right --count HEAD...origin/main`。现有工作区有来源不明的改动时保留现场。以最新 `origin/main` 创建独立 worktree。复用任务分支时先检查偏离，尚未推送的提交可 rebase。已有推送的检查点需要吸收新基线时，在任务分支合入最新 `origin/main`。解决冲突后继续。
- 只提交 `tools/fetch-references.mjs`、`docs/07-vfx-reference-projects.md`、`catalog/references.json`。完整参考检出集中放在主仓库已忽略的 `work/reference/`。独立 worktree 的忽略目录各自独立，交接时提供同机器上其他会话可读的绝对路径。验收临时产物放在已忽略的位置。
- 每次交接前再次 fetch，按上面的方式同步新基线并复验。逐个暂存任务文件，按 `type(scope): subject` 提交，例如 `feat(catalog): 补齐参考项目和特效目录`。执行 `git push -u origin codex/fx-reference-intake`，再 fetch 并用 `git rev-parse HEAD` 和 `git rev-parse origin/codex/fx-reference-intake` 核对 SHA，确认 `git status -sb` 干净。遇到非快进，先查远端任务分支新增提交，再安全纳入其历史。Codex 负责验收、合入和推送 `main`。禁止强推。

## 清单与取源

1. 以 `docs/07-vfx-reference-projects.md` 的仓库 URL 去重。现有拉取工具列出 44 个仓库，补上 `squarefeet/ShaderParticleEngine` 和 `keijiro/Klak` 后，预期 46 个不同的参考仓库，含 `patch-gg/pixelfx`，其余 45 个为外部参考。`code-fx` 自研项目单列。Pixel Composer 在文档出现两次，工具和目录各保留一个项目条目。原有 key、参数和默认行为继续可用。
2. 对 45 个外部仓库全部执行浅拉，已有检出时核对其 remote 和 commit，Pixelfx 则核对上游检出并记录版本。结合官方仓库 API 核查目录、示例入口、`LICENSE` 和 `NOTICE`，记录实际审查的完整 commit SHA、可复现文件路径及证据。用 `--out` 选择共享检出目录，正确解析 Windows 绝对路径、含空格的路径和相对路径，例如使用 `path.resolve()`。添加 `--pinned` 选项，从目录读取已锁定的 SHA，支持 `node tools/fetch-references.mjs --only jeff-fx-forge --pinned --out work/reference`，并把用法写入文档。选择固定版本时保留已有检出中的本地改动。网络或仓库问题先重试，仍无法浅拉时可用官方 API 补查，并记录本地检出的具体阻塞、已核查范围和可重跑命令。
3. 逐项目列出已发现的特效或单独可运行的 VFX 示例。按官方资产注册表、preset、示例入口等核对数量。引擎、编辑器、教学项目仅登记能明确识别的特效或 VFX 示例，有独立示例也应逐项列出。项目没有匹配项时保留项目并说明原因。对 AGPL、许可证不明或素材权利受限的条目保留可核实的索引与链接。已知 `Pixelforge AI` 收录 Pixelfx，逐项确认可辨认的重复并标记规范条目，数据保留原始来源。
4. 完整枚举 Jeff FX 上游 31 个 preset，分组预期武侠与忍术 11、重火力 4、烟花 16。验证固定版本 [`692db658`](https://github.com/jeffstudio-dev/Jeff-FX-forge/tree/692db658bed853ffb4258f47852253ffcd51c8a9) 或另一个已核查的完整 SHA。核对 `src/index.js` 的 `list()`、`makeJob()` 和 RGBA 输出，取 `flying_dragon`、`taiji_formation`、`grenade_frost`、`firework_willow` 等样本验证早、中、晚帧，记录尺寸、持续时间、输出非空、seed 与主色板支持，以及最小依赖路径。点名说明 `src/index.js` 的舞台依赖和去除该依赖的入口选择。保留上游 [`NOTICE.md`](https://github.com/jeffstudio-dev/Jeff-FX-forge/blob/692db658bed853ffb4258f47852253ffcd51c8a9/NOTICE.md) 的素材范围和相关署名信息。画廊使用独立特效，展示角色、字体、场景素材仍按原项目所列范围执行。
5. 核对 Pixel VFX Codex 的 138 个条目与所属 pack。GitHub API 的 SPDX 值 `NOASSERTION` 是检索线索。以固定版本 [`LICENSE`](https://github.com/888wing/pixel-vfx-codex/blob/7636ee640563ecdb018e3afb6e8a92f260e4f4bc/LICENSE) 正文确认 Pixel VFX Codex 的 MIT 授权、00GameDevs 对原始特效代码和目录元数据的声明，以及 Amir Mushich 的 pixel-plays 引擎署名。区分原版与再创作条目，逐项标记已核实的依赖及可展示范围。记录 `PXFX.define` 与其独立渲染器接入成本、实际可复现样本和适合的展示方式。

## 交接文件

`catalog/references.json` 的顶层包含 `projects` 数组。每个项目至少有 `id`、`repo`、`commit`、`status` 和 `effects`。`repo` 用官方仓库 URL，已核查的 `commit` 用完整 SHA，确实无法取得时用 `null` 并给出具体原因。建议采用项目状态 `available`、`reference-only`、`blocked`，用额外字段记录许可证、许可证据、查验范围和原因。项目 ID 至少包含 `pixelfx`、`jeff-fx-forge`、`pixel-vfx-codex`、`code-fx`。

每条特效至少有 `id`、`name`、`style`、`sourcePath`，可选 `previewUrl` 使用官方预览链接。`id` 在项目内稳定唯一，使用原始 ID，Pixelfx 保留原本的 `分类/名称`。`style` 取 `pixel`、`cartoon`、`realistic`、`other`、`unknown`。若需补充可用字段，可记录授权证据、常用标签、可展示方式、适配状态、实际样本与 `canonicalEffectId`。项目及条目的连接键是 `<projectId>:<sourceEffectId>`，包含 `pixelfx:lightning/lightning-strike` 与 `pixelfx:moves/fireball-throw`。请在文档附字段说明和能够复制运行的取源、验证命令。

为每种条目记录可交给画廊实现的建议和理由。建议按可原生运行、需适配、许可覆盖的预渲染离线预览、仅官方预览链接、仅资料索引、归并重复说明。记录每个项目发现、适配候选、离线预览、链接、仅索引、重复、阻塞的数量及未采用原因。没有官方预览 URL 的条目可用固定提交源码链接索引。链接和索引条目的数量与实际可播放的数量分别汇总。

## 提前交接

优先完成清单补齐、目录契约、两条 Pixelfx 连接键以及 Jeff FX 和 Pixel VFX Codex 的核查。准备好代表样本和可复现取源命令后立即提交、推送并核对远端 SHA，通知画廊、样板和集成会话使用该检查点，当时尚在核查的其他项目要标明进度。之后在同一分支继续完成其余检出和清点，发布最终 SHA。

## 验收与回复

- 验证 `node tools/fetch-references.mjs --list` 的 46 个参考仓库、指定键拉取、固定 SHA 重现、`--out` 的 Windows 绝对及相对路径行为，以及现有查询参数的兼容性。需要时先用 `node tools/setup.mjs` 准备 Pixelfx 沙箱，再跑 `node tools/apply-patches.mjs --check` 并汇报结果。
- 用脚本校验目录结构、唯一键、必填字段、style 枚举、可追溯的 `sourcePath`、重复指向有效性和统计。核对 Jeff 31 项、Codex 138 项的枚举和差异说明，并验证两条 Pixelfx 连接键存在。报告基于工具或官方入口实际采集的数量。
- 推送后给出远端分支及精确 SHA、改动文件、已查验项目和条目的分类统计、可复现命令、代表样本的实测输出、需画廊确认的事项和仍未通过的检查。向画廊会话交接 `catalog/references.json` 的精确 SHA、共享检出的本机绝对路径、最先可接入的固定版本和入口，以及另一台设备仅重现所需项目的命令。
