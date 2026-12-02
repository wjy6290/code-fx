# 21 · 19 返修：恢复详情里的官方预览链接

继续原 **04 多来源画廊**会话，在已发布的 `codex/fx-gallery-preview-labels` 分支上处理验收发现的回归。复验基线为 `df249df342378ea17073ac91be5160b136bfc083`。19 已修正原先的 7 条外链误标，现有测试 27/27。

## 问题与改动范围

`gallery/app/main.js:495` 将详情链接区的「官方预览」限定为 `e.preview === "link"`。上轮浏览器对照确认 Pixelfx 奥术光束、Jeff FX 飞龙在天、Codex 火球的详情链接均被隐藏，清单中的有效 `previewUrl` 仍然存在。共有 286 条实时或离线条目，以及 2 条原有索引条目受影响。

- 恢复 `#detailLinks` 中的「官方预览」补充链接。有合法 HTTP(S) `previewUrl` 时就显示，链接仍指向原地址。复用 `gallery/lib/model.mjs` 的 `validHttpUrl()`。空值或无效地址时隐藏。
- 卡片标签、缩略图外跳、占位区的「打开官方预览」主按钮继续按最终 `preview` 模式决定。保留 7 条无地址条目的「仅索引」状态和固定版本源码，保持目录建议字段及各模式统计。

## 回归检查

- 在 `work/gallery-test.mjs` 加浏览器断言。至少覆盖 `jeff-fx-forge:flying_dragon`（实时）与 `pixel-vfx-codex:fireball`（离线），核对详情「官方预览」链接的 `href` 与条目的 `previewUrl` 一致，播放模式保持原样。也检查 `keijiro-skinner:skinner-debug`，它保留「仅索引」卡片和原有详情补充链接。
- 复跑 7 条无 URL 的检查，确认卡片和详情仍没有假的官方预览入口。复跑现有合法外链条目的点击断言。使用同一份 1,751 条正式目录时，四类统计应为 **286 实时、8 离线、940 外链、517 索引**。
- 使用正式目录、正式风格注册表和固定版本的 Jeff FX、Pixel VFX Codex 检出。运行 `node tools/setup.mjs`、`node tools/apply-patches.mjs --check`、`npm --prefix gallery ci`、`node gallery/build.mjs --reference-dir <共享参考目录>`、`node work/gallery-test.mjs`。确认离线浏览器全套通过，并产出两种播放样例的链接证据。

## 交付

先读 `AGENTS.md`，执行 `git fetch origin`、`git status -sb`，确认 `df249df` 仍在任务分支历史。沿已发布分支续做。提交涉及的代码、测试和本次重新生成的 `gallery/index.html`、`gallery/manifest.json`，按文件暂存并执行 `git diff --cached --check`。正常推送 `codex/fx-gallery-preview-labels`，核对远端完整 SHA，回报用例结果及证据。Codex 复验并合入 `main` 后，再启动 20 动画扩充。
