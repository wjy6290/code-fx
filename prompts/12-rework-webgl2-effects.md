# DeepSeek Harness 返工任务 · WebGL2 初始化失败清理

继续 `code-fx` 的 WebGL2 写实特效分支。两项特效当前的正式浏览器测试通过，本轮修复 WebGL2 初始化失败时 GPU 资源残留，并补回归验证。交付范围限 `style/webgl2/**`，沿用现有画面、接口、效果和性能口径。

## 在现有分支上续做

- 阅读仓库 `AGENTS.md`、`prompts/07-webgl2-effects.md` 和 `style/webgl2/API.md`。进入已经存在的 `codex/fx-realistic-effects` 独立 worktree，先执行 `git fetch origin`、`git status -sb` 和 `git rev-list --left-right --count HEAD...origin/codex/fx-realistic-effects`。检查已审核的 `99bf2c8` 仍是当前分支历史的一部分。远端有新提交时，在清洁工作区将现有分支同步到其远端跟踪分支，再开始更改。出现来源不明的工作区改动或无法解决的分叉时，说明阻碍并保留现状。
- 在已发布的工作分支上新增提交。主线和 `gallery/` 集成由 Codex 负责。

## 复现和修复范围

本次复验在 RTX 4070、Chrome 158、ANGLE D3D11 上对同一个 canvas 的 WebGL2 上下文计数，并让第 6 次 `compileShader` 使用无效 GLSL，触发粒子 fragment shader 编译失败。着色器和引擎两处初始化都留下了资源。

- `style/webgl2/base/gl.js` 中 `Program` 先编译 vertex shader，再编译 fragment shader。后者失败时，已经成功编译的 vertex shader 还在。检查编译、链接、本地 shader/program 只分配出一部分时的回收，并维持 `FxError` 的 `shader-compile` 分类及可定位信息。
- `style/webgl2/base/engine.js` 中 `_build()` 部分创建失败时，初次构造路径只移除监听器。实测残留 2 个 Program、1 个 Shader、5 个 Buffer、3 个 VAO。同 canvas 后续成功重建并释放，仍留下上述对象。修正构建失败回滚，覆盖父实例已拥有的资源和构造器尚未返回的局部资源。初始化资源归属与释放顺序应清楚，按获取顺序逆向清理。也检查上下文恢复时复用的构建路径，保持上下文丢失、恢复和重复 `dispose()` 的语义。

失败后要保留最初的宿主可识别错误，释放该次创建已经成功取得的资源和监听器。局部释放不能销毁整个 WebGL2 上下文或删除宿主事先创建的对象。同 canvas 上恢复正常输入后应能创建、渲染、释放新实例。现有 `create({ canvas, seed, palette })`、`render(timeSeconds)`、`dispose()`、调试接口及不可用、LDR、计时降级的错误码和行为继续可用。

## 浏览器验收

- 在现有验证入口增加可重复的失败注入。对同一实际 WebGL2 上下文记录资源创建、删除和施加的故障。模拟第 6 次 GLSL 编译失败，明确断言预期的错误码与失败阶段。再覆盖一个涉及更多已取得资源的后段构建或链接失败。记录每次失败前后的应用资源差值，至少包括 Program、Shader、Buffer、VAO，其他在注入路径分配的 GPU 对象也计入。还原注入后验证同 canvas 正常渲染出非空帧，重复 `dispose()`，用资源计数确认回到基线。用注入前已创建的宿主资源确认清理只针对本实例。
- 复跑原有 66 项正式用例及新用例。确认两项的正序/倒序/任意定位、换色、透明结束帧、创建与释放、上下文丢失恢复、无 WebGL2、LDR 降级、无 GPU timer 仍通过。对比原有硬件与 SwiftShader 的 8 张关键帧和容差结果。记录 960×540 同口径 CPU、GPU 中位数与 P95，注明浏览器、实际 GPU、样本和 disjoint；如果当次无法测到有效 GPU timer，注明原因。
- 清理 `effects/fireball-throw.js` 和 `effects/lightning-strike.js` 的文件尾附加空行，让整个工作分支通过 `git diff --check`。如补充首次雷击检查点说明，只依据已有提交、已留存的会话或产物。明确能证实的内容和证据来源，第三方无法核实的历史交付时间保持未核实。

```text
node style/webgl2/verify/run.mjs --port 9477 --evidence work/tmp/codex-reverify-webgl2-rework
node tools/apply-patches.mjs --check
git diff --check
git diff --check origin/main...HEAD
```

最后一项在修复提交后复查。产物放在仓库忽略的 `work/tmp/`。逐个暂存本轮修改的文件，按 `type(scope): subject` 提交，推送 `git push origin codex/fx-realistic-effects`。随后执行 `git fetch origin`、`git status -sb`、`git rev-parse HEAD` 和 `git ls-remote --exit-code origin refs/heads/codex/fx-realistic-effects`，核实本地和远端的新 SHA 一致。禁止强推、合并或推送 `main`。最终回报分支、修改后的远端 SHA、故障注入前后资源计数、同 canvas 重试结果、完整测试与性能报告及关键帧路径。未通过的项附失败细节。
