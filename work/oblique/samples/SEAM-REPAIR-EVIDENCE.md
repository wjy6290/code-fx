# 循环接缝返修证据（GP2 + G3，2026-12-05）

分支：`codex/fx-oblique-full` ｜ 基线：`15d79c1`（验收轮）→ 返修提交 `986343e`
专项回归：`node work/oblique/samples/test/grow-seam-repair.test.mjs`（34 checks，0 failures）

## 1. 复现条件

- `seed = 1`；样本周期：fish-school 4.8s、jellyfish 3.2s、spell-charge 1.6s、frost-breath 1.2s、water-jet 1.0s。
- 边界相邻帧：`t = duration − step` 与 `duration + step`，以及第二边界 `2·duration ± step`；`step = duration / 240`（样板 240 Hz 相位网格）。
- 普通相邻帧基线：同一 `step` 的 13 个相位（0.05…0.95，间隔 0.075）成对比较，取最大/最小值。
- 图层分开取证：共享水体前景气泡（`water-bubbles` screen 项）、角色实际像素（`plan.entries` 中 actor 绘制）、
  手部/命中/脚点挂点（`resolveAnchor`，按样板自己查询的 loop-local 时间）、效果本体（`plan.items.all`）。

## 2. 修复前（`15d79c1`，宿主旧实现 + 旧样板）

| 指标 | fish-school | jellyfish | spell-charge | frost-breath | water-jet |
|---|---|---|---|---|---|
| 同相位帧 `t / t+D / t+2D` 逐位一致 | 否 | 否 | 否 | 否 | 否 |
| 共享前景气泡边界帧位置交叠（vs 普通帧最小交叠 41.1%） | **0.0%**（边界 158 个位置全部换位 → onlyA 158 + onlyB 158 = **316/316**） | **0.0%**（同样 **316/316**） | — | — | — |
| 挂点跨周期漂移（`resolveAnchor(...,t)` vs `t+D` 最大，世界单位） | **3.785** | **3.268** | **4.191** | **3.899** | **4.111** |
| 边界挂点步进 vs 普通步进（世界单位） | 1.803 vs 0.308 | 1.016 vs 0.257 | 2.184 vs 0.145 | 2.386 vs 0.111 | 2.220 vs 0.093 |
| 角色像素边界变化 vs 普通最大 | 5.7% vs 5.6%（旧宿主下角色仍用绝对时间，仅数值巧合） | 5.6% vs **0.0%** | 5.6% vs 5.7% | 0.0% vs 5.6% | 0.0% vs 5.8% |
| 效果本体边界变化 vs 普通最大 | 3.6% vs 49.6% | **71.5% vs 75.2%**（水母自身触手层另测：边界 217→389 / 235→527 像素，普通 203→204 / 264→267） | 93.1% vs 94.3% | 71.0% vs 66.3% | 63.7% vs 64.4% |

复现命令（返修前状态由旧宿主 scene/layout + 当前样板运行）：`node work/oblique/samples/test/grow-seam-repair.test.mjs`，
原始日志 `work/tmp/seam-before-host.log`（before）与 `work/tmp/seam-after.log`（after）。

## 3. 修复内容

1. **共享水体前景气泡**（`work/oblique/scene/scene.mjs`）：每颗气泡每循环上升 **整数个行程**（1/2 次，替代 0.55–1.1 次），
   并在顶端/底端做边缘 alpha 淡出/重生（`edgeFade = min(1, p·8, (1−p)·8)`），回绕处既不换位也不跳变。
2. **jellyfish**（`work/oblique/samples/fx/jellyfish.mjs`）：`jellyAt` 先把负的滞后时间（触手采样 `clock − lag`）回绕到
   `[0, duration)`；自身浮游微粒/气泡改整数行程 + 边缘淡出（与共享气泡同口径）。
3. **fish-school**（`work/oblique/samples/fx/fish-school.mjs`）：光束内上升微粒改整数行程 + 边缘淡出。
4. **可连续回绕姿态时钟（opt-in）**（`work/oblique/scene/{layout,scene}.mjs`）：样板声明
   `export const scene = { poseClock: true }` 后，宿主在 `sample.loop` 下用 `poseTime = t mod duration` 绘制角色、
   解析挂点与 `characterPixels`；`hand`/`hit` 的摆动取每循环整数周期、抬眼在回绕处平滑归零。
   当前启用：G3 `spell-charge`、`frost-breath`、`water-jet` 与 GP2 `fish-school`、`jellyfish`；
   **一次性样板与未启用的循环样板保持原绝对时间时序**（既有 221 条样板断言不变）。
5. **spell-charge 电弧扰动**（`work/oblique/samples/fx/spell-charge.mjs`）：电弧 bolt salt 由 `Math.round(phase*14)`
   改为 `% 14`，使回绕处 salt 从 14 回到 0 时保持同一扰动序列（相位/扰动周期闭合）；`handAt`/`moteAt`/`ringAt`
   保留并由测试断言周期闭合。

## 4. 修复后（本提交实测）

| 指标 | fish-school | jellyfish | spell-charge | frost-breath | water-jet |
|---|---|---|---|---|---|
| 同相位帧逐位一致 | 是 | 是 | 是 | 是 | 是 |
| 共享前景气泡边界交叠 vs 普通帧最小交叠（30.4%） | **38.0%** | **38.0%** | — | — | — |
| 挂点跨周期漂移 | 3.55e-15 | 5.02e-15 | 5.02e-15 | 3.55e-15 | 0 |
| 边界挂点步进 vs 普通步进 | 0.183 vs 0.206 | 0.183 vs 0.206 | 0.183 vs 0.206 | 0.183 vs 0.206 | 0.183 vs 0.206 |
| 角色像素边界变化 vs 普通最大 | 13.7% vs 19.2% | 13.7% vs 19.2% | 13.7% vs 19.2% | 13.7% vs 19.2% | 13.7% vs 19.2% |
| 效果本体边界变化 vs 普通最大 | 3.6% vs 49.6% | 71.5% vs 75.2% | 82.5% vs 93.0% | 65.4% vs 72.0% | 56.5% vs 65.2% |
| 水母触手层边界像素（back/front） | — | 217→215 / 235→259（普通 203→204 / 264→267） | — | — | — |

全部 34 条断言通过（`ok 1 suite, 34 checks, 0 failures`）；同相位确定性、跨两个周期、边界相邻帧与普通相邻帧
比较均按图层分别取证；可视化帧证据见 `work/tmp/seam-after.log` 以及 `node ... grow-seam-repair.test.mjs` 输出的
`seam-record` JSON（逐样本每层 boundary1/boundary2 的 positions/common/onlyA/onlyB/changed 数值）。

## 5. 证据文件

- `work/tmp/seam-before-host.log` — 修复前记录（含每层数值与失败断言）
- `work/tmp/seam-after.log` — 修复后 34 checks 全绿输出
- `work/tmp/repair-seam.log`、`work/tmp/repair-gp2b.log`、`work/tmp/repair-g3b.log` — 受影响专项复跑
- `work/tmp/repair-samples2.log` — 样板总测（8 in-process + 37/37 组套件 / 11368 checks）
- `work/tmp/repair-gallery-test2.log` — 画廊总测（headless Chrome）
- `work/tmp/prov-evidence/` — 出处门禁 LF/CRLF 双检出与负例日志
