# 10 · 多来源画廊返修

你是 code-fx 的 DeepSeek Harness 画廊开发会话。继续原任务 `prompts/04-multi-source-gallery.md`，修复 Codex 在六条分支汇合后复现的画廊问题。原交付 `b8380d8` 在真实目录和风格资产下能构建出 1,751 个可检索条目，筛选与播放已通过浏览器检查。

## 分支与范围

- 执行 `git fetch origin`、`git status -sb`，确认审计版本 `b8380d8` 属于 `origin/codex/fx-gallery` 历史。在原独立工作树同步该任务分支后开工，保留已经发布的提交历史。进入临时集成工作树前确保 Git 状态干净，遇到未知改动先协调。
- 提交范围是 `gallery/**`、`work/gallery-test.mjs`，沿用 `AGENTS.md`。真实目录、像素、卡通和写实分支作为集成测试输入，可在独立验证工作树汇合。任务分支仅提交画廊返修和配套产物。

## 必须返修

1. **基线检查随资产增长正常工作。** `work/gallery-test.mjs:119` 要求 `manifest.inputs.pixelfx.ours === 3`，集成四个新增像素特效后实际为 7。按 `impacts/splinter-burst`、`weather/cinder-drift`、`moves/thousand-swords` 的身份验证三个旧作品保留，并让统计核对实际扫描结果。用 `68ba18f` 的清单复核全部 247 个旧 ID，浏览器检查四个新增 ID（`arcane/rift-pincer`、`melee/afterimage-recall`、`moves/chakram-return`、`projectiles/bank-shot`）都能定位且有真实变化帧。总测应在同时有 3 个旧特效和 4 个新增特效的集成构建通过。
2. **恢复机器可读清单兼容。** `gallery/lib/model.mjs:228–239` 导出旧 PixelFX 条目时把 `form: "simulated"` 变成 `"sim"`，并把自动生成的 `feat:`、`loop:`、`form:` 筛选标签混进原内容 `tags`。保留旧条目对外字段语义，模拟型为 `simulated`，纯函数型为 `pure`，`tags` 延续上游原始内容与顺序。内部筛选表示可独立使用。对照 `git show 68ba18f:gallery/manifest.json` 验证旧 ID、`form`、`tags` 和关键播放元数据，同时检查项目与风格筛选及统计。
3. **修正雷击对照节点。** `gallery/build.mjs:54–56` 的雷击三节点应为 `0.76s`、`1.04s`、`1.26s`，真实 PixelFX 和两个新风格的 `STROKES` 对齐。浏览器测试断言三个标签的精确时间，点复闪标签时验证共享时间轴确实定位。保留火球投掷 `0.08s`、`0.95s`、`1.41s`，测试火球在飞行与命中时三版都有可见变化。
4. **让 Codex 离线烘焙在 Windows 检出后通过。** `gallery/tools/bake-codex-previews.mjs:386` 及 `gallery/test/codex.test.mjs:509` 把 Git 工作树中的 CRLF 和生成 LF 直接比对。复验已证明 8 张 PNG 字节一致，JSON 统一成 LF 后也完全一致。让 CLI 检查和 Node 测试采用同一明确换行契约，在默认 CRLF 检出的 Windows 环境整套通过。保留对真实 JSON 内容漂移和 PNG 字节漂移的失败检查。
5. **修复共享来源的可复验命令。** `gallery/test/jeff.test.mjs:173` 校验了 `JEFF_FX_CHECKOUT` 指向的版本，但调用适配器时漏传该路径。用只准备共享检出、当前工作树无默认 Jeff 副本的方式复测。核对 `gallery/README.md` 中各入口的实际参数。构建用 `--reference-dir`，Codex 烘焙用 `--checkout`，两份来源测试应验证 `JEFF_FX_CHECKOUT` 和 `CODEX_CHECKOUT`，命令行文档与实现对齐。

## 最终验收

- 准备固定版本 Jeff FX 和 Pixel VFX Codex 检出，运行 `node tools/setup.mjs`、`node tools/apply-patches.mjs --check`、`npm --prefix gallery ci`，再运行 `node gallery/build.mjs --reference-dir <共享参考目录>`。分别跑 `node work/gallery-test.mjs`、`node gallery/test/style.test.mjs`、Jeff 与 Codex 来源测试，以及 `node gallery/tools/bake-codex-previews.mjs --check --checkout <Codex检出>`。
- 做一次真实集成复验。像素使用 `codex/fx-pixel-effects` 的 `9847718`，目录、卡通和写实采用当时可验证的任务 SHA，最新返修尚未就绪可先使用首版复验 SHA。最终交接注明准确输入 SHA，`manifest.inputs` 应显示实际交付目录与两个真实注册表。核对 31 项 Jeff FX 实时条目、8 项 Codex 离线预览、目录覆盖及旧作品保留。打开 `file://` 验证项目和风格筛选、两组同技能对照、无浏览器异常、无网络请求和 WebGL2 降级。
- 报告给出任务分支及 SHA、集成输入、实测命令和结果、浏览器证据路径、内容及旧字段对照结果。画廊源码随本任务分支可重建的 `gallery/index.html`、`gallery/manifest.json` 一并提交，说明使用了真实输入还是夹具。两份最终集成产物由 Codex 在汇合后统一重建。
- 提交前 fetch 并检查与最新任务分支及 `origin/main` 的关系。运行 `git diff --check`，按具体文件暂存，用 `type(scope): subject` 提交，正常推送到 `origin/codex/fx-gallery`，复核远端 SHA 与本地一致。主线由 Codex 验收后统一集成。
