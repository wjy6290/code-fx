# 19 · 修复画廊外链误标

你是之前的 **04 多来源画廊** DeepSeek Harness 会话。基于已经发布的多来源版本（验收基线 `ba0e5db`）修复一处预览状态 Bug。此任务交付后，再进行 `prompts/20-add-gallery-animations.md` 的动画覆盖扩充。

## 复现与修复

`gallery/build.mjs:430` 会把 `recommendedUse` 为 `offline-preview` 的目录条目直接标为 `link`。没有实际离线帧、也没有 `previewUrl` 时，卡片仍显示「官方链接 ↗」，详情没有可打开的官方预览。

真实发布目录中的 7 条受影响项如下。

- BeanFX：`caster-staff-heavenly-tribulation`、`caster-sword-ten-slash`、`caster-sword-space-rift`。
- SpriteGlow：`demo-scene`、`animated-glow`、`tilemap-glow`、`ui-button-glow`。

按实际可用资源决定对外模式。已经接好播放器或帧资源的条目维持 `live` 或 `offline`。索引回退需要真实可用格式的 HTTP(S) `previewUrl` 才能标为 `link`，空值或格式无效时标为 `index`。沿用 `index-only`、重复记录、源码归属和标签。保留目录的 `recommendedUse`，它仍描述未来接入建议。卡片、详情、筛选及 manifest 统计都读同一个最终模式。

## 验收

1. 在真实发布输入上验证 7 个原 ID 都保留，标记为「仅索引」且有固定版本源码入口，详情和卡片没有伪装成可点击官方播放的控件。抽查一个确有 `previewUrl` 的目录条目仍标为官方链接，确认打开的是条目已有的官方地址。
2. 增加针对分类的回归断言，覆盖缺 URL、无效 URL、有合法 URL，以及已有离线动画的优先级。清单不允许任何 `preview: "link"` 条目缺少合法 HTTP(S) `previewUrl`。可沿用 `work/gallery-test.mjs` 和现有测试组织。
3. 同一份 1,751 条发布输入下，预期 **286 实时、8 离线、940 外链、517 索引**。核对条目 ID、旧 247 项兼容、两组三风格对照、`file://` 离线打开和筛选。已有预览继续可用。同步两份 README 中受影响的统计。

## 分支和交付

- 先读 `AGENTS.md`、`gallery/README.md` 和现有构建及卡片逻辑。先 `git fetch origin`、`git status -sb` 并核对相对 `origin/main` 的偏离。在独立工作树从最新 `origin/main` 新建 `codex/fx-gallery-preview-labels`，沿用已发布主线历史。
- 运行 `node tools/setup.mjs`、`node tools/apply-patches.mjs --check`、`npm --prefix gallery ci`、`node gallery/build.mjs --reference-dir <主仓库共享参考目录>`、`node work/gallery-test.mjs`。构建使用正式目录、两个正式风格注册表，以及固定版本 Jeff FX 和 Pixel VFX Codex 检出。测试期间保持共享检出只读。只提交受影响的源码、测试、文档及重建的 `gallery/index.html` 和 `gallery/manifest.json`。
- 提交前 fetch 和 `git diff --check`，按文件暂存，以 `type(scope): subject` 提交，正常推送 `codex/fx-gallery-preview-labels` 并核对远端完整 SHA。回报 7 项明细、四类统计、测试结果及 SHA。Codex 负责复验与合入 `main`。
