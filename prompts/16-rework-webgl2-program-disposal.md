# DeepSeek Harness 返工任务 · WebGL2 Program 实际释放

继续 `code-fx` 的 WebGL2 写实特效分支。上轮已通过初始化失败回滚，本轮只修复成功渲染后最后一个 GPU Program 仍处于绑定状态的问题。修改与验证限在 `style/webgl2/**`，保留现有特效、公开接口和宿主调度方式。

## 在已有分支上续做

进入 `codex/fx-realistic-effects` 已有的独立 worktree。阅读 `AGENTS.md`、`prompts/12-rework-webgl2-effects.md`、`style/webgl2/API.md`，执行 `git fetch origin`、`git status -sb`、`git rev-list --left-right --count HEAD...origin/codex/fx-realistic-effects`。用 `git merge-base --is-ancestor 966ff4d HEAD` 核对验收基线仍在历史中。远端有更新时在干净工作区同步该远端分支，保留已发布历史。以该分支上的新提交交付，主线集成由 Codex 处理。

## 修复并验证资源实际释放

在 Chrome 158、RTX 4070、ANGLE D3D11 的实测中，`style/webgl2/base/post.js:260` 在最后一次渲染调用 `this.copy.use()`。当时 `gl.getParameter(gl.CURRENT_PROGRAM)` 与实例的 `fx.post.copy.program.program` 是同一对象。`style/webgl2/base/gl.js:182` 的 `Program.dispose()` 调用删除后，雷击和火球各自的 copy Program 仍处于当前绑定状态，`DELETE_STATUS` 为 `true`，`gl.isProgram(program)` 也仍为 `true`。再手动执行 `gl.useProgram(null)` 后，`gl.isProgram(program)` 才变为 `false`。

- 在 Program 的释放路径检查当前绑定的对象。只有当前绑定正是这个 Program 实例持有的对象时，才先解绑，再完成删除与实例状态清理。宿主自行创建并绑定的其他 Program 要保持绑定、可用。保留 `dispose()` 幂等，保留上下文丢失和构建失败回滚的行为及最初报错。已有 shader 编译失败、链接失败和宿主资源保护用例继续通过。
- 在真实桌面 WebGL2 中对雷击和火球各创建实例、渲染非空帧。释放前抓取 Program 句柄，用 `gl.CURRENT_PROGRAM` 确认由当次实例持有。释放一次后直接断言 `gl.isProgram(program) === false`、当前绑定已清除，再调用一次 `dispose()`，验证同样结果且无异常。断言前禁止在测试侧手动解绑，避免替实现完成释放。以 native WebGL 状态作为验收证据，create/delete 调用计数可作辅助。
- 另做宿主当前 Program 的真实对照。从宿主创建并链接一个独立 Program。在特效渲染后将宿主 Program 绑定为当前，再释放特效。断言宿主 Program 仍是 `CURRENT_PROGRAM`、`gl.isProgram(hostProgram)` 为 `true`、`DELETE_STATUS` 为 `false`，同时属于特效的 copy Program 已实际释放。让验证入口可重复执行并把两类结果写入报告。
- 核对两项原预览、上下文丢失和恢复、无 WebGL2、LDR 和 GPU timer 降级、同一画布重试、回滚等用例。原有 70 项应全过，硬件与 SwiftShader 关键帧对照保持 8/8，新增用例单独报数。记录浏览器和 GPU，以及 native Program 状态。旧探针若在本机仍可见，可参考 `work/tmp/codex-reverify-webgl2-rework-966ff4d/native-program-lifecycle.mjs` 和同目录的 `.json`。用这次运行的新报告验收。

```text
node style/webgl2/verify/run.mjs --evidence work/tmp/webgl2-program-disposal-rework
node tools/apply-patches.mjs --check
git diff --check
```

证据产物放进忽略目录 `work/tmp/`。逐个 `git add` 本轮文件，按 `type(scope): subject` 提交，提交后用 `git diff --check origin/main...HEAD` 复核，执行 `git push origin codex/fx-realistic-effects`。再执行 `git fetch origin`、`git status -sb`、`git rev-parse HEAD`、`git ls-remote --exit-code origin refs/heads/codex/fx-realistic-effects`，核对本地与远端 SHA 一致。禁止强推或合并、推送 `main`。

交付时附分支名、新提交和远端 SHA、修改文件、真实浏览器及 GPU、两项实例的释放断言、宿主当前 Program 保留的断言、正式回归统计和证据路径。仍未通过的项附复现细节。
