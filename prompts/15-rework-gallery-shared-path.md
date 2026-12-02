# 15 · 画廊 Jeff 共享检出路径返修

继续 code-fx 的 `codex/fx-gallery`，复验基线为 `7aaa5d3`。画廊集成总测 23/23，Jeff 绝对路径 17/17。处理相对 `JEFF_FX_CHECKOUT` 使测试误报的剩余问题。

## 复现和修复

- `gallery/test/jeff.test.mjs:144` 从环境变量读取检出目录，`prepare({ root: ROOT, checkoutDir: checkout })` 已正确使用它。断言在第 182–190 行把生成导入解析成绝对路径，却用 `normalize(join(checkout, ...))` 生成相对的期望值。
- 在当前工作树没有默认 `work/reference/jeff-fx-forge` 的条件下，给 `JEFF_FX_CHECKOUT` 传指向真实共享检出的相对路径。上次复验在临时集成工作树用 `../../reference/jeff-fx-forge`，固定版本核对和实际加载成功，同一来源断言失败，测试总计 16/17。
- 从当前调用目录解析环境变量，使适配器调用和期望导入使用同一绝对路径表示。保留断言确实从所选检出导入 `src/core/renderer.js` 的约束。按照平台语义比较路径，并支持含空格的 Windows 路径。同步 `gallery/README.md` 中的路径示例与实际行为。

## 验收

1. 共享检出保持 Jeff 固定版本 `692db658bed853ffb4258f47852253ffcd51c8a9`。在无默认副本的工作树分别传指向同一检出的绝对和相对 `JEFF_FX_CHECKOUT`，各运行一次 `node gallery/test/jeff.test.mjs`，均应 17/17 或更高。报告实际使用的两种路径和导入证据。若验证工作树有默认副本，再覆盖未设置变量的默认行为。
2. 在验证工作树用真实目录与样板重跑 `node gallery/build.mjs --reference-dir <共享参考目录>` 和 `node work/gallery-test.mjs`。记录实际输入 SHA、旧清单 247 项、两个并排组和新增像素四项的结果。真实目录以盘点会话交接的完整 SHA 为准。
3. 生产产物若有实质差异，按 `AGENTS.md` 同步提交两份画廊产物。仅构建时间戳变化时沿用现有产物。截图和日志放到被忽略的目录。

## 提交

先读 `AGENTS.md`，执行 `git fetch origin`、`git status -sb`，沿已发布的 `codex/fx-gallery` 历史续做。将本轮改动限定在 Jeff 验证代码和相关画廊说明。提交前再次 fetch，运行 `git diff --check`，按实际文件暂存，用 `type(scope): subject` 提交后正常推送原任务分支并核对远端完整 SHA。Codex 负责最终集成 `main`。回报新 SHA、变更文件、两种路径的测试结果及集成报告。
