# 斜俯视第二批 F 线：G10 屏幕兼容（18 条）+ GP1 天空 index-only（5 条）验收表

> 分支/工作树：`codex/fx-oblique-grow-f-g10-gp1` @ `G:/personal ai project/code-fx-worktrees/fx-oblique-grow-f-g10-gp1`
> 基线：已验收 `f73b1f739149395bfbf0b430278652b9f37ad12e`（batch-1 返修二轮收口）；上游：`patch-gg/pixelfx @ 5294518ce7c72e48b6100a744596e0acf57f2826`（244 条，MIT）
> 范围：`BATCH1-ADAPTATION-MATRIX.md` §3 pending 行中 `dispatch G10`（18 条）+ `dispatch GP1`（5 条）= **23 条**（另加 `transitions/iris` 作为 harness 回归案例，不重复计数）
> 交付口径：**全部 keep-UID / index-only，不新增画廊卡片或 UID**；构建、共享文件与发布由集成会话统一处理（本线只交源码/测试/验收表与回写建议）
> 开发契约：`work/oblique/samples/BATCH1-CONTRACT.md`（§1 模块、§7 循环、§10 验收、§11 所有权）；矩阵 §5.1/§5.2/§5.3、AC-SC-1..4、AC-SKY-1..4

## 0. 结果摘要

| 项 | 结果 |
|---|---|
| G10 屏幕兼容（keep-UID） | 18 条全部逐条验证：相位表由上游源码常量派生（测试正则回查 vendored 源），原版帧透明背景 source-over 到**同一张真实斜俯视场景帧**，逐条 45–125 checks（G10 18 条 56–125，iris 回归 45；见 §5） |
| iris 回归 | `pixelfx:transitions/iris` 用同一 harness 回归 45 checks（§5 第 19 行），原 `iris-compat.test.mjs` 57 checks 仍全绿 |
| GP1 天空 index-only | 5 条逐条验证：meta/源码证据、两个 oblique 注册表均无该 UID、横版画廊卡片保留且可播；测试 129 checks（§6） |
| 新增画廊条目/UID | **0**（G10 keep-UID；GP1 不排期）。`gallery/manifest.json` 不变：total 1774 / pixelfx 244 / oblique 23 |
| 新增共享能力 | **0**（复用已落地 C7 screen 层与 runtime/player.js；本线新增的只是测试侧 harness/场景光栅化/探针工具，不是场景能力） |
| screen-compat 测试 | `node work/oblique/scene/test/screen-compat.test.mjs` → **19/19 cases, 1554 checks, 0 failures（9.42s）** |
| sky-index 测试 | `node work/oblique/scene/test/sky-index.test.mjs` → **129 checks, 0 failures（0.49s）** |
| 回归 | `samples/test.mjs` 1272 checks / `scene/test.mjs` 42 checks / `iris-compat.test.mjs` 57 checks，全部 0 failures |
| 确定性 | 同命令两次复跑，除耗时行外 `ok` 行逐行一致；原版帧同 (t,seed) seek 两次/乱序 seek 均同 hash |

## 1. 口径与验收规则

### 1.1 G10 keep-UID screen-compat

G10 的 18 条上游效果都是**屏幕空间合成**（transitions 为 `screenMeta` 全屏 320x180 origin [0,0]、bg "sky"；HUD ui/* 与 impacts/impact-frame 是原生小画布部件）。固定镜头斜俯视场景没有它们的可承载空间面，因此：

1. **原样复用**：vendored 原版模块（byte-identical，见 §2）经 `runtime/player.js` 播放，`background:"none"` 使未绘制像素保持透明；
2. **原生尺寸、屏幕锚点**：不缩放、不重绘。完整帧效果落在设计屏 (0,0)（320x180）；HUD 部件按 `native-center` 放在 320x180 设计屏中央（例如 achievement 220x72 → (50,54)、countdown 152x136 → (84,22)），保留其 `meta.origin` 在原生画布内的屏幕锚点语义；
3. **真实场景合成**：source-over 叠到 `work/oblique/scene` 官方场景宿主（`createObliqueScene`）渲染的**同一张固定斜俯视帧**上（`sword-combo` t=0.56 seed=6 facing=e；1422 个 fillRect、256 色、opaque 100%）；
4. **keep-UID**：不新建 `code-fx:oblique/*`，`gallery/sources/oblique.mjs` 与 `work/oblique/samples/index.mjs` 均不得出现该 UID；gallery 横版卡片原样保留。

| 验收项 | 落地断言 |
|---|---|
| AC-SC-1 相位表 | 每条 `phases` 由上游源码常量派生（如 blinds: `SHUT0/OPEN0/STEP/TURN/FADE`；crt-off: `SQ0/SQ1/LN1/ON0/ON1/OPEN1`），测试在 vendored 源码中逐个正则核对常量、断言相位连续且结束于 `meta.duration`；`keyTimes` ≥4 覆盖起手/命中/收尾 |
| AC-SC-2 组成证据 | 每个关键时点断言 alpha 覆盖率 + 固定设计像素探针；再对同一帧做 source-over 合成，断言 hidden/partial/sceneVisible 比例、半透明探针的颜色混合（`scene*(1-α)+overlay*α`，误差 ≤1），以及原生画布外场景逐字节不变 |
| AC-SC-3 keep-UID | 两条注册表（samples id/referenceEffectId、oblique entries + 去注释源码）均不含 UID；manifest 中该 UID 的横版条目仍在、`preview:"live"`、`source:"upstream"`、`playback:"pixelfx"`、无 `perspective` |
| AC-SC-4 可复现 | 同 (t,seed) 两次 seek 同 hash；乱序 seek（0.2→0.7→0.2）帧一致；每条 ≥8 断言（实际 46–123）；duration 时 overlay 全空且场景逐字节恢复 |

### 1.2 GP1 index-only

5 条天空/背景美术（极光、云、神光、流星、日食）的画面本身就是天空：上游 `bg:"sky"`，origin 在侧视帧底部/画布中心，元素在天空坐标系内布局。固定俯视机位只看地面，**没有天空面**，因此不得编造空间映射：

- 保留上游横版卡片与源码索引，不新增 oblique 卡片/UID、不做空间重建；
- 逐条验证 AC-SKY-1..4：不在两个 oblique 注册表；横版卡片保留且可播（原版渲染冒烟）；矩阵行 handling=not-spatial index-only 且 notes 带 dispatch GP1、§4.2/§5.3 索引到 UID；GP1 集合恰为这 5 条且与 G2..G10 批次无交集。

### 1.3 30fps 固定步长注意（口径，不是缺陷）

`runtime/player.js` 的 seek 用 1/30s 固定步长从 0 重放，某些目标时刻会落在常量阈值前一个 tick（例如 `seek(0.2)` 实际累计 0.19999999999999998，health-bar 的 HIT 尚未触发；`seek(1.24)` 仍是 digit-2 最后一帧）。因此：**相位边界与 keyTimes 用源码常量**，而**期望帧探针取常量后 10–20ms**（如 0.21/1.26/1.87），两者在案例里分别记录，测试可复现。

## 2. 交付物与文件清单

| 文件 | 说明 |
|---|---|
| `work/oblique/scene/screen-compat.mjs` | 通用 harness（由 `iris-compat.mjs` 泛化）：原生尺寸居中放置、透明 overlay 播放、真实场景 draw-list 光栅化、source-over 合成、alpha/覆盖率/探针统计、keep-UID 兼容记录 |
| `work/oblique/scene/screen-compat/define.mjs` | 案例 schema 与严格校验（必填字段、相位连续、keyTimes、expectations 语法） |
| `work/oblique/scene/screen-compat/cases/index.mjs` | 案例注册表（transitions + ui + iris 三组） |
| `work/oblique/scene/screen-compat/cases/transitions.mjs` | G10/S1：blinds + 8 条 transitions 案例（1661 行） |
| `work/oblique/scene/screen-compat/cases/ui.mjs` | G10/S2：achievement/impact-frame + 7 条 HUD 案例（1787 行） |
| `work/oblique/scene/screen-compat/cases/iris.mjs` | `transitions/iris` 回归案例 |
| `work/oblique/scene/test/screen-compat.test.mjs` | G10 独立测试/断言引擎（19 案例、1554 checks；`--only=<substr>` 可单独跑） |
| `work/oblique/scene/test/sky-index.test.mjs` | GP1 独立测试（5 条逐条、129 checks，含矩阵扫描与横版可播冒烟） |
| `work/oblique/scene/tools/screen-compat-probe.mjs` | 探针工具（测量/取证；支持 --times/--pixels/--canvas-pixels/--rows/--cols） |
| `work/oblique/samples/vendor/pixelfx/src/fx/{transitions,ui,impacts,weather,shadow}/*.js` | 新增 vendored 上游模块 23 个（byte-identical，见 PROVENANCE.md Batch-2 additions） |
| `work/oblique/samples/vendor/pixelfx/PROVENANCE.md` | 追加 Batch-2 23 文件的 blob/checkout 双表与 SHA-256 |

## 3. 方法与可复现命令

固定真实斜俯视场景帧：官方场景宿主 `work/oblique/scene/index.mjs` 的 `createObliqueScene`，sample `sword-combo`（`work/oblique/samples/fx/sword-combo.mjs`）、t=0.56、seed=6、facing=e；draw-list 经 `rasterizeSceneCalls` 还原成 320x180 RGBA（opaque 100%、256 色、sceneHash=2374937312）。**所有 18+1 条案例共用这同一张场景帧**。

```bash
# G10：全量 / 单条（例）
node work/oblique/scene/test/screen-compat.test.mjs
node work/oblique/scene/test/screen-compat.test.mjs --only=blinds

# GP1：5 条逐条 + 矩阵/注册/横版卡片校验
node work/oblique/scene/test/sky-index.test.mjs

# 探针（测量任意案例任意时刻的覆盖率/探针/合成统计）
node work/oblique/scene/tools/screen-compat-probe.mjs pixelfx:transitions/blinds --times 0,0.2,0.5,1.0,1.4,1.9 --pixels=160,90;160,18;8,8

# 按 UID 的屏幕合成预览：19 条 keep-UID 在固定真实场景帧上的合成 PNG + 自包含 HTML 接触表
#   输出默认 work/tmp/screen-compat-preview/（gitignored）；PNG 每 UID 每相位一张，index.html 内联全部图片
node work/oblique/scene/tools/screen-compat-preview.mjs
node work/oblique/scene/tools/screen-compat-preview.mjs --uid pixelfx:ui/achievement --times 0.2,0.6,1.2
node work/oblique/scene/tools/screen-compat-preview.mjs --group transitions --scale 2

# 浏览器验收 keep-UID 的 18+5 条横版卡片（画廊搜索/卡片可播/无 perspective；无新增斜俯视卡片）
node work/oblique/samples/tools/verify-delivery-browser.mjs --uids-file <uid-list.txt> --keep-uid --no-preview

# 回归
node work/oblique/samples/test.mjs        # 1272 checks
node work/oblique/scene/test.mjs          # 42 checks
node work/oblique/scene/test/iris-compat.test.mjs  # 57 checks
```

## 4. 代表先行证据（transitions/blinds 与 ui/achievement 的实景复用）

### 4.1 `pixelfx:transitions/blinds`（S1 代表）

- 相位（源码常量派生）：settle 0–0.08；shutters-close 0.08–0.918（`SHUT0+(N-1)*STEP+TURN`）；hold-closed 0.918–1.02；uncover 1.02–1.75（`OPEN0+(N-1)*OSTEP+OTURN`）；fade-out 1.75–2.0（`FADE1`）。
- 实景复用证据：t=0.2 中缝（160,90）完全透明、slat 行不透明 27.2%、隐藏场景 27.2%；t=0.5 中缝被上游 ink #0b0a10 填充（α255、RGB 11,10,16）、整体遮罩 87.8%、缝隙透光 α71 处场景按 1-α 透出（混合误差 ≤1）；t=0.918/1.02 全屏 100% ink；t=1.4 中心为暖光（非 ink）、顶部行已透空；t=1.8 场景恢复 93.3%；t=1.99 清空且场景逐字节恢复。
- 专项断言（节选）：相位 9 个常量全部命中 vendored 源码；闭合段覆盖单调升、开启段单调降；中缝 0→ink 的关闭过程；缝隙透光混合公式。

### 4.2 `pixelfx:ui/achievement`（S2 代表）

- 相位（源码常量派生）：slide-in 0–0.2（`IN`）；medal-pop 0.2–0.26（`MEDAL`）；toast-hold 0.26–0.95（`SHINE`）；shine-sweep 0.95–1.31（`SHINE+0.36`）；hold 1.31–1.92（`OUT`）；slide-out 1.92–2.4；实际 2.16s（`OUT+0.24`）后清空。
- 实景复用证据：原生 220x72 画布居中于设计屏 (50,54)，面板位于设计 x 95..225 / y 73..107；t=0 toast 在右侧滑入（设计 (250,90) α255、(110,90) α0），t=0.2 到位（反之）；t=0.2 遮罩 27.8%、场景隐藏 7.65%、场景可见 92.35%；medal pop 后出现 421 translucent 光点；面板外/原生画布外像素保持透明，设计 (20,20) 与场景逐字节相同；t=2.2 已清空。
- 专项断言（节选）：滑入方向（右侧→锚点）；原生尺寸/锚点边界；medal pop 前 translucent=0 → 后 >200；画布外场景不变。

## 5. G10 逐条验收表（18 条 + iris 回归）

> 每条唯一标识 = **原版 upstream UID**（keep-UID，无新 sampleId/新卡片）；分类与标签沿用上游 meta（见 §5.1 汇总）；文件路径 = `work/oblique/scene/screen-compat/cases/<group>.mjs` 中的案例 + vendored 原版源码 `work/oblique/samples/vendor/pixelfx/src/fx/<category>/<name>.js`。
> 关键实测样本：固定真实斜俯视场景帧（sword-combo t=0.56 seed=6 facing=e，sceneHash=2374937312）；遮罩/透光 = overlay 原生帧 alpha 覆盖率，场景隐藏/可见 = 合成后 320x180 全屏比例。

| # | 原版 UID（=兼容入口） | 交付口径 | 分组 | 原生画布→设计锚点 | 专项断言（检出该案例特有错误） | 相位表（源码常量派生） | 关键时点 | 关键实测（真实斜俯视场景合成） | 断言数 |
|---:|---|---|---|---|---|---|---|---|---:|
| 1 | `pixelfx:transitions/blinds` | **keep-UID**，无新卡片 | G10/S1 | 320x180 → 设计(0,0) | 相位常量 N/SHUT0/OPEN0/STEP/TURN/FADE 全部命中 vendored 源码；中缝 t=0.2 α=0 → t=0.5 上游 ink #0b0a10；t=1.4 中缝为暖光非 ink；缝隙透光 α71 且场景按 1-α 透出（混合误差 ≤1）；闭合段覆盖单调升、开启段单调降 | settle:0–0.08 / shutters-close:0.08–0.918 / hold-closed:0.918–1.02 / uncover:1.02–1.75 / fade-out:1.75–2 | 0s start: edge-on slats, dust in the light；0.08s shutters begin tilting shut；0.918s all 12 slats turned shut (fully inked)；1.02s slats begin tilting open again；1.75s all slats open；1.94s fade complete (overlay cleared) | t=0: 遮罩0.0%+透光0.0%，场景隐藏0.0%/可见100.0%；t=0.08: 遮罩6.7%+透光0.0%，场景隐藏6.7%/可见93.3%；t=0.918: 遮罩100.0%+透光0.0%，场景隐藏100.0%/可见0.0%；t=1.02: 遮罩100.0%+透光0.0%，场景隐藏100.0%/可见0.0%；t=1.75: 遮罩6.7%+透光0.0%，场景隐藏6.7%/可见93.3%；t=1.94: 遮罩6.7%+透光0.0%，场景隐藏6.7%/可见93.3% | 68 |
| 2 | `pixelfx:transitions/burn-away` | **keep-UID**，无新卡片 | G10/S1 | 320x180 → 设计(0,0) | 烧边自四角向内（t=0.6 四角 α255、中心 0）；封盖=上游 ink（96.5% 像素）；中心闷烧热斑 487/502 在中心框；POP 后中心先开通、四角仍遮；覆盖 0.3→45.1→77.3→96.1% | burn-in:0–1.18 / seal:1.18–1.35 / hold:1.35–1.5 / smoulder:1.5–1.8 / burn-open:1.8–2.62 / afterglow:2.62–3 | 0s start: fire already lights the screen edges；0.6s fire eats inward from the edges, centre still clear；1.18s close: last of the picture burns in, cover fully opaque；1.35s cover sealed to the effect's ink；1.7s smoulder: char cracks glow in the middle；1.8s pop: the hole bursts open at the heart；2.62s open: cover fully burned away；2.9s last embers die out；3s end: overlay cleared at the effect duration | t=0: 遮罩0.0%+透光0.8%，场景隐藏0.0%/可见99.2%；t=0.6: 遮罩45.1%+透光27.0%，场景隐藏45.1%/可见28.0%；t=1.18: 遮罩100.0%+透光0.0%，场景隐藏100.0%/可见0.0%；t=1.35: 遮罩100.0%+透光0.0%，场景隐藏100.0%/可见0.0%；t=1.7: 遮罩100.0%+透光0.0%，场景隐藏100.0%/可见0.0%；t=1.8: 遮罩100.0%+透光0.0%，场景隐藏100.0%/可见0.0%；t=2.62: 遮罩0.1%+透光8.0%，场景隐藏0.1%/可见91.9%；t=2.9: 遮罩0.0%+透光0.0%，场景隐藏0.0%/可见100.0%；t=3: 遮罩0.0%+透光0.0%，场景隐藏0.0%/可见100.0% | 84 |
| 3 | `pixelfx:transitions/crt-off` | **keep-UID**，无新卡片 | G10/S1 | 320x180 → 设计(0,0) | 暗条上下合拢（x=8 不透明行 0→22→114→179）；收缩为中线亮线 432 lit px/均值 90.2；缩点 656 非 ink px 全在中心 50px 内；开机余辉滚动带最亮行 9@1.5s→83@1.7s；1.5s 全屏纯光无遮挡（57600 全 translucent） | standby:0–0.06 / squeeze:0.06–0.34 / line-to-dot:0.34–0.56 / dot:0.56–1.06 / dot-to-line:1.06–1.16 / reopen:1.16–1.42 / warm-up:1.42–2 | 0s start: picture intact, overlay empty；0.2s squeeze: dark bars close in on the bright strip；0.34s squeezed to a single white-hot scanline；0.7s the line has shrunk to a dot；0.86s dot afterglow gone: black hold；1.06s switch-on glint at the centre；1.42s picture restored (overlay cleared)；1.7s warm-up glow and refresh band over the picture；2s end: overlay cleared at the effect duration | t=0: 遮罩0.0%+透光0.0%，场景隐藏0.0%/可见100.0%；t=0.2: 遮罩12.2%+透光5.6%，场景隐藏12.2%/可见82.2%；t=0.34: 遮罩100.0%+透光0.0%，场景隐藏100.0%/可见0.0%；t=0.7: 遮罩100.0%+透光0.0%，场景隐藏100.0%/可见0.0%；t=0.86: 遮罩100.0%+透光0.0%，场景隐藏100.0%/可见0.0%；t=1.06: 遮罩99.5%+透光0.1%，场景隐藏99.5%/可见0.4%；t=1.42: 遮罩0.0%+透光0.0%，场景隐藏0.0%/可见100.0%；t=1.7: 遮罩0.0%+透光100.0%，场景隐藏0.0%/可见0.0%；t=2: 遮罩0.0%+透光0.0%，场景隐藏0.0%/可见100.0% | 83 |
| 4 | `pixelfx:transitions/diamond-wipe` | **keep-UID**，无新卡片 | G10/S1 | 320x180 → 设计(0,0) | 斜向波前（t=0.2 TL255/BL5/TR0）；生长 0.7→92.4%、退场 100→96.9→75.7→51.3→28.0→5.8%；OUT0 完全锁定 ink（57600/57600）；生长白棱脊 1322px；退场同方向（1.5s BL=0、BR=255） | wave-in:0–0.66 / settle:0.66–0.9 / hold:0.9–1.05 / wave-out:1.05–1.56 / settle-out:1.56–2 | 0s start: no diamonds yet；0.2s first faceted diamonds swell in at the left；0.66s the growing wave reaches the far corner；0.9s all facets have locked to black；1.05s hold ends (OUT0): facets rise again；1.5s out-wave: left is clear, bottom right still locked；1.8s last glints wink out；1.9s overlay cleared before the declared duration | t=0: 遮罩0.0%+透光0.0%，场景隐藏0.0%/可见100.0%；t=0.2: 遮罩12.8%+透光2.4%，场景隐藏12.8%/可见84.8%；t=0.66: 遮罩98.9%+透光0.5%，场景隐藏98.9%/可见0.7%；t=0.9: 遮罩100.0%+透光0.0%，场景隐藏100.0%/可见0.0%；t=1.05: 遮罩100.0%+透光0.0%，场景隐藏100.0%/可见0.0%；t=1.5: 遮罩51.3%+透光9.4%，场景隐藏51.3%/可见39.4%；t=1.8: 遮罩0.3%+透光2.8%，场景隐藏0.3%/可见96.9%；t=1.9: 遮罩0.0%+透光0.0%，场景隐藏0.0%/可见100.0% | 67 |
| 5 | `pixelfx:transitions/glitch-wipe` | **keep-UID**，无新卡片 | G10/S1 | 320x180 → 设计(0,0) | 横向撕裂带（t=0.45 31 行整行不透明 run，却仅覆盖 28.2%）；RGB 错位 ghosts magenta #ff2d6f 200px / cyan #4ce8d8 165px / white 271px，1.08s 归 0；黑场全 ink；tick 量化 0.450 与 0.451 同 hash、0.455 不同 | armed:0–0.03 / tear-in:0.03–0.78 / black-hold:0.78–0.98 / tear-out:0.98–1.66 / done:1.66–1.8 | 0s start: no bands torn yet；0.18s first band torn from the left；0.45s torn edges split into magenta/cyan ghosts；0.72s nearly all bands black；0.78s IN1: fully inked；1s signal still spits in the black hold；1.35s out-wave: bands tear back out；1.66s overlay cleared at OUT1 | t=0: 遮罩0.0%+透光0.0%，场景隐藏0.0%/可见100.0%；t=0.18: 遮罩1.2%+透光0.2%，场景隐藏1.2%/可见98.6%；t=0.45: 遮罩28.2%+透光2.9%，场景隐藏28.2%/可见69.0%；t=0.72: 遮罩93.3%+透光1.1%，场景隐藏93.3%/可见5.5%；t=0.78: 遮罩100.0%+透光0.0%，场景隐藏100.0%/可见0.0%；t=1: 遮罩100.0%+透光0.0%，场景隐藏100.0%/可见0.0%；t=1.35: 遮罩73.4%+透光2.7%，场景隐藏73.4%/可见23.9%；t=1.66: 遮罩0.0%+透光0.0%，场景隐藏0.0%/可见100.0% | 70 |
| 6 | `pixelfx:transitions/pixel-dissolve` | **keep-UID**，无新卡片 | G10/S1 | 320x180 → 设计(0,0) | 方块散点（t=0.22 690 段不透明 run 仅覆盖 14.3%）；粒度顺序 294 个满 5px cell vs 5 个满 20px cell（0.017）→锁定 57600 ink；尾部细块 360×5px vs 11×20px | armed:0–0.04 / wink-in:0.04–0.8 / lock:0.8–0.97 / hold:0.97–1.12 / wink-out:1.12–1.85 / tail:1.85–2.2 | 0s start: empty；0.22s fine blocks scatter in；0.55s blocks gather into growing patches；0.8s IN1: the last cells wink in；0.97s all blocks settled to ink；1.12s OUT0: the blocks start winking out；1.45s big blocks are gone, fine dust remains；1.9s last small blocks sparkle away；2.2s end: overlay cleared at the effect duration | t=0: 遮罩0.0%+透光0.0%，场景隐藏0.0%/可见100.0%；t=0.22: 遮罩14.3%+透光9.7%，场景隐藏14.3%/可见75.9%；t=0.55: 遮罩58.6%+透光10.0%，场景隐藏58.6%/可见31.4%；t=0.8: 遮罩95.1%+透光4.9%，场景隐藏95.1%/可见0.0%；t=0.97: 遮罩100.0%+透光0.0%，场景隐藏100.0%/可见0.0%；t=1.12: 遮罩100.0%+透光0.0%，场景隐藏100.0%/可见0.0%；t=1.45: 遮罩54.4%+透光19.6%，场景隐藏54.4%/可见26.1%；t=1.9: 遮罩4.0%+透光15.2%，场景隐藏4.0%/可见80.8%；t=2.2: 遮罩0.0%+透光0.0%，场景隐藏0.0%/可见100.0% | 68 |
| 7 | `pixelfx:transitions/shatter-wipe` | **keep-UID**，无新卡片 | G10/S1 | 320x180 → 设计(0,0) | 玻璃下落 2.8→12.8→25.6→52.8%（t=0.3 row8=255、row171=0）；落地 99.5%；弹跳（底行 α 255→37→255）；裂纹 1479 bright px@1.4、burst 前白闪 2735@1.62；碎块 1472 段 run/47.3%；重力质心 y 99.2@2.0→157.6@2.5 | pane-fall:0–0.55 / pane-bounce:0.55–1.009 / rest:1.009–1.32 / cracks-race:1.32–1.62 / burst:1.62–2.326 / fall-away:2.326–2.8 | 0s start: pane falling above the screen；0.3s pane covers the top of the picture；0.55s land: pane fully covers the screen；0.7s first bounce: the bottom strip shows through again；1.1s bounces settled: full dark pane；1.32s crack: impact flash, cracks race out；1.62s break: the pane bursts into shards；2s shards tumbling and falling；2.5s last shards drop off the screen；2.8s end: overlay cleared at the effect duration | t=0: 遮罩0.0%+透光0.0%，场景隐藏0.0%/可见100.0%；t=0.3: 遮罩29.5%+透光4.6%，场景隐藏29.5%/可见65.9%；t=0.55: 遮罩99.5%+透光0.5%，场景隐藏99.5%/可见0.0%；t=0.7: 遮罩90.7%+透光9.2%，场景隐藏90.7%/可见0.1%；t=1.1: 遮罩100.0%+透光0.0%，场景隐藏100.0%/可见0.0%；t=1.32: 遮罩100.0%+透光0.0%，场景隐藏100.0%/可见0.0%；t=1.62: 遮罩100.0%+透光0.0%，场景隐藏100.0%/可见0.0%；t=2: 遮罩47.3%+透光9.5%，场景隐藏47.3%/可见43.2%；t=2.5: 遮罩5.4%+透光1.0%，场景隐藏5.4%/可见93.6%；t=2.8: 遮罩0.0%+透光0.0%，场景隐藏0.0%/可见100.0% | 79 |
| 8 | `pixelfx:transitions/slash-wipe` | **keep-UID**，无新卡片 | G10/S1 | 320x180 → 设计(0,0) | 刀口斜率=上游 SL=0.55（last opaque x 176@y30→99@y170）；第二道切口 slope 1.729；扫过覆盖 9.4→45.2→76.4→97.0→100%；CUT 前纯 ink；分裂 92.9→61.3→20.5→0.2%、1.275s 缝中透明且角楔仍在 | wind-up:0–0.06 / blade-sweep:0.06–0.68 / cover:0.68–0.84 / second-cut:0.84–1.08 / split-apart:1.08–1.7 | 0s start: only a glint at the screen corner；0.17s blade mid-sweep: a diagonal edge cuts the frame；0.68s the cover is complete；0.84s second cut: a smear rips along the '\' diagonal；1.08s split: the cover breaks into two halves；1.275s halves fly apart, corner wedges remain；1.53s last shard；1.66s overlay cleared | t=0: 遮罩0.0%+透光0.1%，场景隐藏0.0%/可见99.9%；t=0.17: 遮罩45.2%+透光4.2%，场景隐藏45.2%/可见50.6%；t=0.68: 遮罩100.0%+透光0.0%，场景隐藏100.0%/可见0.0%；t=0.84: 遮罩100.0%+透光0.0%，场景隐藏100.0%/可见0.0%；t=1.08: 遮罩100.0%+透光0.0%，场景隐藏100.0%/可见0.0%；t=1.275: 遮罩61.3%+透光8.0%，场景隐藏61.3%/可见30.7%；t=1.53: 遮罩0.2%+透光0.0%，场景隐藏0.2%/可见99.8%；t=1.66: 遮罩0.0%+透光0.0%，场景隐藏0.0%/可见100.0% | 87 |
| 9 | `pixelfx:transitions/star-iris` | **keep-UID**，无新卡片 | G10/S1 | 320x180 → 设计(0,0) | 星形射线：R=80 环恰好 5 段透明弧 53/55/54/53/53°；闭合 0.4→7.7→49.3→97.8→100%、重开 100→99.3→83.9→23.4→0.1%；金色环带四色像素计数；shut glint 与 reopen flash 均落 focus (160,96) 且纯白 | closing:0–0.98 / shut:0.98–1.16 / reopening:1.16–2 / afterglow:2–2.2 | 0s start: star open wide, picture untouched；0.22s only the dark notches at the screen edges；0.5s five-point star hole spinning shut；0.7s star shrunk to a pale pool；0.98s shut: fully inked with a closing glint；1.16s reopen flash at the heart；1.6s star sweeping open across the frame；1.9s hole up to the screen edges；2s end: star past RMAX-2, overlay cleared at OPEN1 | t=0: 遮罩0.0%+透光0.0%，场景隐藏0.0%/可见100.0%；t=0.22: 遮罩0.4%+透光0.0%，场景隐藏0.4%/可见99.6%；t=0.5: 遮罩49.3%+透光0.0%，场景隐藏49.3%/可见50.7%；t=0.7: 遮罩97.8%+透光2.0%，场景隐藏97.8%/可见0.2%；t=0.98: 遮罩100.0%+透光0.0%，场景隐藏100.0%/可见0.0%；t=1.16: 遮罩100.0%+透光0.0%，场景隐藏100.0%/可见0.0%；t=1.6: 遮罩23.4%+透光0.9%，场景隐藏23.4%/可见75.7%；t=1.9: 遮罩0.0%+透光0.0%，场景隐藏0.0%/可见100.0%；t=2: 遮罩0.0%+透光0.0%，场景隐藏0.0%/可见100.0% | 81 |
| 10 | `pixelfx:ui/achievement` | **keep-UID**，无新卡片 | G10/S2 | 220x72 → 设计(50,54) | toast 右侧 t=0 (250,90) α255 → t=0.2 α0、锚点左部反之（滑入而非淡入）；面板像素严格在 220x72 原生画布内、面板外即透明（未拉伸）；画布外场景逐字节不变；medal pop 前 translucent=0 → t=0.4 >200；2.2s 已清空 | slide-in:0–0.2 / medal-pop:0.2–0.26 / toast-hold:0.26–0.95 / shine-sweep:0.95–1.31 / hold:1.31–1.92 / slide-out:1.92–2.4 | 0s start: toast sliding in from the right；0.2s settled: toast at its screen anchor；0.26s medal pops onto the toast；0.95s shine sweeps the toast；1.92s toast starts sliding away；2.16s toast gone (overlay cleared) | t=0: 遮罩14.0%+透光0.0%，场景隐藏3.9%/可见96.1%；t=0.2: 遮罩27.8%+透光0.0%，场景隐藏7.6%/可见92.3%；t=0.26: 遮罩27.8%+透光0.0%，场景隐藏7.6%/可见92.3%；t=0.95: 遮罩27.8%+透光0.0%，场景隐藏7.6%/可见92.3%；t=1.92: 遮罩27.8%+透光0.0%，场景隐藏7.6%/可见92.3%；t=2.16: 遮罩2.7%+透光0.0%，场景隐藏0.7%/可见99.3% | 56 |
| 11 | `pixelfx:impacts/impact-frame` | **keep-UID**，无新卡片 | G10/S2 | 320x180 → 设计(0,0) | 8 帧阶梯：f0/f2 均 57600 全屏、中心白→黑（反色）；f0/f1 白占比>50%、f2/f3 黑占比>50%、同对 hash 不同；f4..f7 纯白速度线且占比单调 33.2→0.56%；恰在 8/30s 清空 | white:0–0.067 / inverted:0.067–0.133 / pull-out:0.133–0.3 | 0s frame 0: white burst (paper)；0.067s frame 2: inverted ink；0.133s frame 4: speed lines pull out；0.2s frame 6: lines thin out；0.267s frame 8: overlay cleared | t=0: 遮罩100.0%+透光0.0%，场景隐藏100.0%/可见0.0%；t=0.067: 遮罩100.0%+透光0.0%，场景隐藏100.0%/可见0.0%；t=0.133: 遮罩33.2%+透光0.0%，场景隐藏33.2%/可见66.8%；t=0.2: 遮罩4.8%+透光0.0%，场景隐藏4.8%/可见95.2%；t=0.267: 遮罩0.0%+透光0.0%，场景隐藏0.0%/可见100.0% | 65 |
| 12 | `pixelfx:ui/coin-collect` | **keep-UID**，无新卡片 | G10/S2 | 176x116 → 设计(72,32) | HUD 展开前后 (194,57) 0→255；金币金→爆白；空中金币 opaque 404(0.7s)/346(1.0s)→0(1.76s)；x12 vs x22 文本 crop 各 >500 opaque 且 hash 不同；icon 落币白闪 120/120 vs 8/120；画布外 4 点场景相同 | intro:0–0.3 / burst:0.3–0.58 / coins-fly:0.58–2 / fold:2–2.2 / after-fold:2.2–2.45 | 0s start: big coin bobs over its floor shadow, HUD not unfolded yet；0.3s burst: the coin pops into a white disc, a floor ring and stars；0.58s first coin starts its arc into the HUD counter；1.255s last coin (10/10) launches (FLY0 + 9*GAP)；1.535s last coin ticks the counter from x12 to x22；2s counter starts folding away (FOLD)；2.2s counter gone (FOLD + 0.2s, before duration 2.45s) | t=0: 遮罩0.9%+透光2.4%，场景隐藏0.3%/可见98.8%；t=0.3: 遮罩9.6%+透光17.8%，场景隐藏3.4%/可见90.3%；t=0.58: 遮罩9.9%+透光7.0%，场景隐藏3.5%/可见94.0%；t=1.255: 遮罩7.3%+透光4.1%，场景隐藏2.6%/可见96.0%；t=1.535: 遮罩6.5%+透光1.1%，场景隐藏2.3%/可见97.3%；t=2: 遮罩6.4%+透光0.0%，场景隐藏2.3%/可见97.7%；t=2.2: 遮罩0.0%+透光0.0%，场景隐藏0.0%/可见100.0% | 94 |
| 13 | `pixelfx:ui/combo-counter` | **keep-UID**，无新卡片 | G10/S2 | 208x100 → 设计(56,40) | 不透明质心 x 142.7→154.5→169.3（左→中冲入）；slam 白闪 1170 纯白 vs 293；BEAT 白 781 vs 260；计时条亮像素 80→40→0（右往左消耗）；1.35s 只剩速度线 1.80%、translucent 0；画布外不变 | rocket-in:0–0.1 / slam-flash:0.1–0.17 / hold-pulse:0.17–1.1 / whoosh-out:1.1–1.3 / after:1.3–1.45 | 0s start: x5 COMBO rockets in from the left with speed lines and smears；0.1s slam: white star + ring flash behind the count, white words；0.17s slam flash over, the ring rolls out；0.5s pulse beat: the count throbs and the combo timer bar is full；1.1s whoosh out: the timer is spent, the words start leaving；1.3s words gone, only speed lines | t=0: 遮罩8.8%+透光6.2%，场景隐藏3.2%/可见94.6%；t=0.1: 遮罩14.8%+透光10.3%，场景隐藏5.4%/可见90.9%；t=0.17: 遮罩14.2%+透光28.0%，场景隐藏5.1%/可见84.8%；t=0.5: 遮罩13.0%+透光18.4%，场景隐藏4.7%/可见88.7%；t=1.1: 遮罩12.7%+透光9.8%，场景隐藏4.6%/可见91.9%；t=1.3: 遮罩2.7%+透光0.0%，场景隐藏1.0%/可见99.0% | 63 |
| 14 | `pixelfx:ui/confetti` | **keep-UID**，无新卡片 | G10/S2 | 200x140 → 设计(60,20) | 左/右炮按序白闪（0.12s 77 vs 11；0.28s 10 vs 83）；纸屑从炮口升到上半区 0→365→0；落地板带 102→267、天空仅 60；3.3s 全清；画布外不变 | pop-left:0–0.1 / pop-right:0.1–0.26 / flutter:0.26–2.5 / fade:2.5–3.3 / after:3.3–3.4 | 0s start: both party poppers stand idle in the lower corners；0.1s left popper bangs (POPPERS[0].t)；0.26s right popper bangs (POPPERS[1].t)；0.9s both bursts have stalled, the paper flutters；2.5s the popper cones start fading out；3.3s paper fully faded (overlay cleared) | t=0: 遮罩0.5%+透光0.0%，场景隐藏0.3%/可见99.8%；t=0.1: 遮罩0.5%+透光0.0%，场景隐藏0.3%/可见99.8%；t=0.26: 遮罩2.0%+透光16.2%，场景隐藏1.0%/可见91.1%；t=0.9: 遮罩3.8%+透光3.0%，场景隐藏1.9%/可见96.7%；t=2.5: 遮罩2.4%+透光0.4%，场景隐藏1.1%/可见98.7%；t=3.3: 遮罩0.0%+透光0.0%，场景隐藏0.0%/可见100.0% | 81 |
| 15 | `pixelfx:ui/countdown` | **keep-UID**，无新卡片 | G10/S2 | 152x136 → 设计(84,22) | 3/2/1 轮廓 opaque 567/565/333 且三帧 hash 互异；每拍环白闪 3090 vs 262；灯带排空 672→273；GO! 切绿色调 (58,97,49)、绿像素>200 而数字帧 0；画布外不变 | digit-3:0–0.62 / digit-2:0.62–1.24 / digit-1:1.24–1.86 / go:1.86–2.64 / exit:2.64–3.1 | 0s 3 slams in on a white-hot first frame；0.62s 2 slams in, the fuse ring refills white；1.24s 1 slams in (the last digit is narrower than 3/2)；1.86s GO!: the green word bursts out of the blown-out ring；2.64s GO! pops out and grows white；3.05s overlay cleared | t=0: 遮罩19.8%+透光0.2%，场景隐藏7.1%/可见92.8%；t=0.62: 遮罩19.8%+透光4.9%，场景隐藏7.1%/可见91.1%；t=1.24: 遮罩11.5%+透光2.9%，场景隐藏4.1%/可见94.8%；t=1.86: 遮罩9.9%+透光4.3%，场景隐藏3.6%/可见94.9%；t=2.64: 遮罩10.5%+透光5.0%，场景隐藏3.8%/可见94.4%；t=3.05: 遮罩0.0%+透光0.0%，场景隐藏0.0%/可见100.0% | 119 |
| 16 | `pixelfx:ui/health-bar-hit` | **keep-UID**，无新卡片 | G10/S2 | 160x64 → 设计(80,58) | 同一血条像素三态：红→pale(255,233,194)→暗 track(25,20,36)；健康区保持红；白排血边向左移动；心形命中白闪/边框命中红闪；面板折叠过冲 22.66→25.23%；画布外不变 | unfold:0–0.2 / hit-flash:0.2–0.27 / chunk-hold:0.27–0.62 / drain:0.62–1.05 / hold:1.05–1.62 / fold:1.62–1.8 / after:1.8–2 | 0s start: the HUD panel has not unfolded yet；0.2s hit: the frame flashes red, the lost chunk flashes white, the heart jumps；0.27s hit flash over: the lost chunk is pale and holds；0.62s the pale chunk starts draining behind the sparking edge；1.05s drained down to the new value；1.62s panel folds away；1.8s panel gone (before duration 2.0s) | t=0: 遮罩0.0%+透光0.0%，场景隐藏0.0%/可见100.0%；t=0.2: 遮罩22.7%+透光3.1%，场景隐藏4.0%/可见95.4%；t=0.27: 遮罩22.7%+透光23.6%，场景隐藏4.0%/可见91.8%；t=0.62: 遮罩22.7%+透光3.1%，场景隐藏4.0%/可见95.4%；t=1.05: 遮罩22.7%+透光3.1%，场景隐藏4.0%/可见95.4%；t=1.62: 遮罩22.7%+透光3.1%，场景隐藏4.0%/可见95.4%；t=1.8: 遮罩0.0%+透光0.0%，场景隐藏0.0%/可见100.0% | 98 |
| 17 | `pixelfx:ui/heart-lost` | **keep-UID**，无新卡片 | G10/S2 | 96x88 → 设计(112,46) | 中心红(255,66,66)→白闪→暗裂纹(96,29,28)→白（裂开）；两半向外翻出后消失；空 socket 196→73→0 淡出；命中 halo 2585 translucent px；画布外不变 | whole-beat:0–0.14 / white-flash:0.14–0.24 / crack:0.24–0.5 / tumble:0.5–0.95 / socket-fade:0.95–1.4 / after:1.4–1.5 | 0s whole heart beats, glint on its left lobe；0.14s hit: the whole heart flashes white and jolts；0.24s the crack starts running down the middle；0.5s split: the heart breaks into two white-flashing halves；0.95s the halves are gone, only the dark socket is left；1.4s socket faded (overlay cleared before duration 1.5s) | t=0: 遮罩2.3%+透光2.9%，场景隐藏0.3%/可见99.2%；t=0.14: 遮罩2.5%+透光30.6%，场景隐藏0.4%/可见95.2%；t=0.24: 遮罩2.7%+透光14.0%，场景隐藏0.4%/可见97.5%；t=0.5: 遮罩3.0%+透光48.0%，场景隐藏0.4%/可见92.5%；t=0.95: 遮罩3.6%+透光0.7%，场景隐藏0.5%/可见99.4%；t=1.4: 遮罩0.0%+透光0.0%，场景隐藏0.0%/可见100.0% | 95 |
| 18 | `pixelfx:ui/quest-complete` | **keep-UID**，无新卡片 | G10/S2 | 204x92 → 设计(58,44) | 缎带自中间向两端展开（中心 α255、(90,100) α0）；文本 crop 三态 hash 互异；band 白闪 115→249；印章红(173,38,50)→金(255,255,110)；勾号 0.9s 非白/1.3s 白；卷回 2709→2029 opaque 且旧左端空 | unroll:0–0.32 / type-on:0.32–0.95 / hold-seal:0.95–2 / roll:2–2.34 / after:2.34–2.6 | 0s start: nothing painted yet (ribbon length 0)；0.32s ribbon fully unrolled from the middle, tails out；0.632s last letter of QUEST COMPLETE has typed on；0.95s the gold seal stamps down；2s the seal pops off the ribbon；2.08s the ribbon starts rolling back up；2.34s ribbon gone (before duration 2.6s) | t=0: 遮罩0.0%+透光0.0%，场景隐藏0.0%/可见100.0%；t=0.32: 遮罩12.7%+透光5.9%，场景隐藏4.1%/可见94.0%；t=0.632: 遮罩13.9%+透光24.2%，场景隐藏4.5%/可见87.6%；t=0.95: 遮罩14.3%+透光25.1%，场景隐藏4.7%/可见87.2%；t=2: 遮罩14.4%+透光28.2%，场景隐藏4.7%/可见86.1%；t=2.08: 遮罩15.0%+透光28.8%，场景隐藏4.9%/可见85.7%；t=2.34: 遮罩0.0%+透光0.0%，场景隐藏0.0%/可见100.0% | 125 |
| 19 | `pixelfx:transitions/iris` | **keep-UID**，无新卡片 | 回归 | 320x180 → 设计(0,0) | 8 个相位常量命中源码；t=0.5 洞外 ink/洞内 spotlight α127、混合权重 50.2% 误差 0.31；SHUT..POP 100% 遮挡；t=1.5 场景恢复 93.8%；t=1.9 清空 | closing:0–0.62 / holding:0.62–0.99 / shut:0.99–1.2 / reopening:1.2–2.2 | 0s start: hole open wide, no ink；0.62s close: hole reaches held radius RS=24；0.99s shut: fully inked screen；1.2s pop: flash pops the hole open；1.75s open: hole covers the screen again；2.19s end: overlay cleared | t=0: 遮罩0.0%+透光0.1%，场景隐藏0.0%/可见100.0%；t=0.62: 遮罩96.9%+透光3.1%，场景隐藏96.9%/可见0.0%；t=0.99: 遮罩100.0%+透光0.0%，场景隐藏100.0%/可见0.0%；t=1.2: 遮罩100.0%+透光0.0%，场景隐藏100.0%/可见0.0%；t=1.75: 遮罩0.0%+透光0.0%，场景隐藏0.0%/可见100.0%；t=2.19: 遮罩0.0%+透光0.0%，场景隐藏0.0%/可见100.0% | 45 |

### 5.1 分类与标签（沿用上游 meta，登记时无需新分类）

| UID | category | tags（上游 meta.tags） |
|---|---|---|
| `pixelfx:transitions/*`（9） | transitions | transition / screen / wipe 及各风格标签（blinds、burn、crt、diamond、glitch、iris、pixel、shatter、slash、star） |
| `pixelfx:ui/achievement`、`quest-complete`、`countdown`、`combo-counter`、`health-bar-hit`、`heart-lost`、`coin-collect`、`confetti` | ui | ui / hud / toast / banner / counter / health / heart / coin / confetti / 各自代表标签 |
| `pixelfx:impacts/impact-frame` | impacts | impact / hit / anime / manga / flash / speed-lines / screen |

> 因为 G10 是 keep-UID（横版 pixelfx 卡片即交付条目），**不需要**在 `gallery/sources/oblique.mjs` 或 samples 索引里新增任何登记；上表仅用于矩阵/文档核对。

### 5.2 G10 18 条一次性验收明细（阶段 / 确定性跳帧 / 结束清场 / 实景合成关键帧 / 原版入口）

> 由 `node work/oblique/scene/test/screen-compat.test.mjs` 的 `screen-compat-record` 逐 UID 生成（19 案例 = 18 条 G10 + iris 回归）；
> 关键帧统计 = 原始 effect 透明帧 source-over 到同一张真实斜俯视场景帧（sword-combo t=0.56 seed=6 facing=e）后的 320×180 全屏比例；
> 确定性跳帧 = AC-SC-4 的「同 t 两次 / 乱序 seek 同 hash」逐案例断言；清场 = duration 时刻 overlay 透明度 0 且场景逐字节恢复。

| # | 原版 UID（=兼容入口，keep-UID） | 生命周期 | 阶段表（源码常量派生） | 确定性跳帧 | 结束清场 | 实景合成关键帧（起手→中段→收尾） | 现有原版播放入口（gallery manifest） |
|---:|---|---|---|---|---|---|---|
| 1 | `pixelfx:transitions/blinds` | loop=false · 2s | settle:0–0.08 / shutters-close:0.08–0.918 / hold-closed:0.918–1.02 / uncover:1.02–1.75 / fade-out:1.75–2 | 同 t 两次 + 乱序 seek 同 hash（AC-SC-4，68 checks） | t=2 遮罩 0.0% / 透光 0.0% / 场景恢复 100.0% | t=0.08 遮罩6.7%/场景可见93.3%；t=1.02 遮罩100.0%/场景可见0.0%；t=1.94 遮罩6.7%/场景可见93.3% | `pixelfx:transitions/blinds`（横版 live 原样保留） |
| 2 | `pixelfx:transitions/burn-away` | loop=false · 3s | burn-in:0–1.18 / seal:1.18–1.35 / hold:1.35–1.5 / smoulder:1.5–1.8 / burn-open:1.8–2.62 / afterglow:2.62–3 | 同 t 两次 + 乱序 seek 同 hash（AC-SC-4，84 checks） | t=3 遮罩 0.0% / 透光 0.0% / 场景恢复 100.0% | t=0.6 遮罩45.1%/场景可见28.0%；t=1.7 遮罩100.0%/场景可见0.0%；t=2.9 遮罩0.0%/场景可见100.0% | `pixelfx:transitions/burn-away`（横版 live 原样保留） |
| 3 | `pixelfx:transitions/crt-off` | loop=false · 2s | standby:0–0.06 / squeeze:0.06–0.34 / line-to-dot:0.34–0.56 / dot:0.56–1.06 / dot-to-line:1.06–1.16 / reopen:1.16–1.42 / warm-up:1.42–2 | 同 t 两次 + 乱序 seek 同 hash（AC-SC-4，83 checks） | t=2 遮罩 0.0% / 透光 0.0% / 场景恢复 100.0% | t=0.2 遮罩12.2%/场景可见82.2%；t=0.7 遮罩100.0%/场景可见0.0%；t=1.06 遮罩99.5%/场景可见0.4% | `pixelfx:transitions/crt-off`（横版 live 原样保留） |
| 4 | `pixelfx:transitions/diamond-wipe` | loop=false · 2s | wave-in:0–0.66 / settle:0.66–0.9 / hold:0.9–1.05 / wave-out:1.05–1.56 / settle-out:1.56–2 | 同 t 两次 + 乱序 seek 同 hash（AC-SC-4，67 checks） | t=2 遮罩 0.0% / 透光 0.0% / 场景恢复 100.0% | t=0.2 遮罩12.8%/场景可见84.8%；t=1.05 遮罩100.0%/场景可见0.0%；t=1.8 遮罩0.3%/场景可见96.9% | `pixelfx:transitions/diamond-wipe`（横版 live 原样保留） |
| 5 | `pixelfx:transitions/glitch-wipe` | loop=false · 1.8s | armed:0–0.03 / tear-in:0.03–0.78 / black-hold:0.78–0.98 / tear-out:0.98–1.66 / done:1.66–1.8 | 同 t 两次 + 乱序 seek 同 hash（AC-SC-4，70 checks） | t=1.8 遮罩 0.0% / 透光 0.0% / 场景恢复 100.0% | t=0.18 遮罩1.2%/场景可见98.6%；t=0.78 遮罩100.0%/场景可见0.0%；t=1.35 遮罩73.4%/场景可见23.9% | `pixelfx:transitions/glitch-wipe`（横版 live 原样保留） |
| 6 | `pixelfx:transitions/pixel-dissolve` | loop=false · 2.2s | armed:0–0.04 / wink-in:0.04–0.8 / lock:0.8–0.97 / hold:0.97–1.12 / wink-out:1.12–1.85 / tail:1.85–2.2 | 同 t 两次 + 乱序 seek 同 hash（AC-SC-4，68 checks） | t=2.2 遮罩 0.0% / 透光 0.0% / 场景恢复 100.0% | t=0.22 遮罩14.3%/场景可见75.9%；t=0.97 遮罩100.0%/场景可见0.0%；t=1.9 遮罩4.0%/场景可见80.8% | `pixelfx:transitions/pixel-dissolve`（横版 live 原样保留） |
| 7 | `pixelfx:transitions/shatter-wipe` | loop=false · 2.8s | pane-fall:0–0.55 / pane-bounce:0.55–1.009 / rest:1.009–1.32 / cracks-race:1.32–1.62 / burst:1.62–2.326 / fall-away:2.326–2.8 | 同 t 两次 + 乱序 seek 同 hash（AC-SC-4，79 checks） | t=2.8 遮罩 0.0% / 透光 0.0% / 场景恢复 100.0% | t=0.3 遮罩29.5%/场景可见65.9%；t=1.32 遮罩100.0%/场景可见0.0%；t=2.5 遮罩5.4%/场景可见93.6% | `pixelfx:transitions/shatter-wipe`（横版 live 原样保留） |
| 8 | `pixelfx:transitions/slash-wipe` | loop=false · 1.7s | wind-up:0–0.06 / blade-sweep:0.06–0.68 / cover:0.68–0.84 / second-cut:0.84–1.08 / split-apart:1.08–1.7 | 同 t 两次 + 乱序 seek 同 hash（AC-SC-4，87 checks） | t=1.7 遮罩 0.0% / 透光 0.0% / 场景恢复 100.0% | t=0.17 遮罩45.2%/场景可见50.6%；t=1.08 遮罩100.0%/场景可见0.0%；t=1.53 遮罩0.2%/场景可见99.8% | `pixelfx:transitions/slash-wipe`（横版 live 原样保留） |
| 9 | `pixelfx:transitions/star-iris` | loop=false · 2.2s | closing:0–0.98 / shut:0.98–1.16 / reopening:1.16–2 / afterglow:2–2.2 | 同 t 两次 + 乱序 seek 同 hash（AC-SC-4，81 checks） | t=2.2 遮罩 0.0% / 透光 0.0% / 场景恢复 100.0% | t=0.22 遮罩0.4%/场景可见99.6%；t=0.98 遮罩100.0%/场景可见0.0%；t=1.9 遮罩0.0%/场景可见100.0% | `pixelfx:transitions/star-iris`（横版 live 原样保留） |
| 10 | `pixelfx:ui/achievement` | loop=false · 2.4s | slide-in:0–0.2 / medal-pop:0.2–0.26 / toast-hold:0.26–0.95 / shine-sweep:0.95–1.31 / hold:1.31–1.92 / slide-out:1.92–2.4 | 同 t 两次 + 乱序 seek 同 hash（AC-SC-4，56 checks） | t=2.4 遮罩 0.0% / 透光 0.0% / 场景恢复 100.0% | t=0 遮罩14.0%/场景可见96.1%；t=0.95 遮罩27.8%/场景可见92.3%；t=2.16 遮罩2.7%/场景可见99.3% | `pixelfx:ui/achievement`（横版 live 原样保留） |
| 11 | `pixelfx:impacts/impact-frame` | loop=false · 0.3s | white:0–0.067 / inverted:0.067–0.133 / pull-out:0.133–0.3 | 同 t 两次 + 乱序 seek 同 hash（AC-SC-4，65 checks） | t=0.3 遮罩 0.0% / 透光 0.0% / 场景恢复 100.0% | t=0 遮罩100.0%/场景可见0.0%；t=0.133 遮罩33.2%/场景可见66.8%；t=0.2 遮罩4.8%/场景可见95.2% | `pixelfx:impacts/impact-frame`（横版 live 原样保留） |
| 12 | `pixelfx:ui/coin-collect` | loop=false · 2.45s | intro:0–0.3 / burst:0.3–0.58 / coins-fly:0.58–2 / fold:2–2.2 / after-fold:2.2–2.45 | 同 t 两次 + 乱序 seek 同 hash（AC-SC-4，94 checks） | t=2.45 遮罩 0.0% / 透光 0.0% / 场景恢复 100.0% | t=0 遮罩0.9%/场景可见98.8%；t=1.255 遮罩7.3%/场景可见96.0%；t=2 遮罩6.4%/场景可见97.7% | `pixelfx:ui/coin-collect`（横版 live 原样保留） |
| 13 | `pixelfx:ui/combo-counter` | loop=false · 1.45s | rocket-in:0–0.1 / slam-flash:0.1–0.17 / hold-pulse:0.17–1.1 / whoosh-out:1.1–1.3 / after:1.3–1.45 | 同 t 两次 + 乱序 seek 同 hash（AC-SC-4，63 checks） | t=1.45 遮罩 0.0% / 透光 0.0% / 场景恢复 100.0% | t=0 遮罩8.8%/场景可见94.6%；t=0.5 遮罩13.0%/场景可见88.7%；t=1.3 遮罩2.7%/场景可见99.0% | `pixelfx:ui/combo-counter`（横版 live 原样保留） |
| 14 | `pixelfx:ui/confetti` | loop=false · 3.4s | pop-left:0–0.1 / pop-right:0.1–0.26 / flutter:0.26–2.5 / fade:2.5–3.3 / after:3.3–3.4 | 同 t 两次 + 乱序 seek 同 hash（AC-SC-4，81 checks） | t=3.4 遮罩 0.0% / 透光 0.0% / 场景恢复 100.0% | t=0 遮罩0.5%/场景可见99.8%；t=0.26 遮罩2.0%/场景可见91.1%；t=2.5 遮罩2.4%/场景可见98.7% | `pixelfx:ui/confetti`（横版 live 原样保留） |
| 15 | `pixelfx:ui/countdown` | loop=false · 3.1s | digit-3:0–0.62 / digit-2:0.62–1.24 / digit-1:1.24–1.86 / go:1.86–2.64 / exit:2.64–3.1 | 同 t 两次 + 乱序 seek 同 hash（AC-SC-4，119 checks） | t=3.1 遮罩 0.0% / 透光 0.0% / 场景恢复 100.0% | t=0 遮罩19.8%/场景可见92.8%；t=1.24 遮罩11.5%/场景可见94.8%；t=2.64 遮罩10.5%/场景可见94.4% | `pixelfx:ui/countdown`（横版 live 原样保留） |
| 16 | `pixelfx:ui/health-bar-hit` | loop=false · 2s | unfold:0–0.2 / hit-flash:0.2–0.27 / chunk-hold:0.27–0.62 / drain:0.62–1.05 / hold:1.05–1.62 / fold:1.62–1.8 / after:1.8–2 | 同 t 两次 + 乱序 seek 同 hash（AC-SC-4，98 checks） | t=2 遮罩 0.0% / 透光 0.0% / 场景恢复 100.0% | t=0.2 遮罩22.7%/场景可见95.4%；t=0.62 遮罩22.7%/场景可见95.4%；t=1.62 遮罩22.7%/场景可见95.4% | `pixelfx:ui/health-bar-hit`（横版 live 原样保留） |
| 17 | `pixelfx:ui/heart-lost` | loop=false · 1.5s | whole-beat:0–0.14 / white-flash:0.14–0.24 / crack:0.24–0.5 / tumble:0.5–0.95 / socket-fade:0.95–1.4 / after:1.4–1.5 | 同 t 两次 + 乱序 seek 同 hash（AC-SC-4，95 checks） | t=1.5 遮罩 0.0% / 透光 0.0% / 场景恢复 100.0% | t=0 遮罩2.3%/场景可见99.2%；t=0.24 遮罩2.7%/场景可见97.5%；t=0.95 遮罩3.6%/场景可见99.4% | `pixelfx:ui/heart-lost`（横版 live 原样保留） |
| 18 | `pixelfx:ui/quest-complete` | loop=false · 2.6s | unroll:0–0.32 / type-on:0.32–0.95 / hold-seal:0.95–2 / roll:2–2.34 / after:2.34–2.6 | 同 t 两次 + 乱序 seek 同 hash（AC-SC-4，125 checks） | t=2.6 遮罩 0.0% / 透光 0.0% / 场景恢复 100.0% | t=0.32 遮罩12.7%/场景可见94.0%；t=0.95 遮罩14.3%/场景可见87.2%；t=2.08 遮罩15.0%/场景可见85.7% | `pixelfx:ui/quest-complete`（横版 live 原样保留） |

> iris 回归（`pixelfx:transitions/iris`，非 G10 18 条）沿用同一 harness：45 checks，keep-UID 与清场断言保持通过；原 iris 深测 `iris-compat.test.mjs` 57 checks 不回归。
## 6. GP1 逐条验收表（5 条 index-only）

| # | 原版 UID（=交付条目，横版卡片） | 名称 | 上游 meta（原生画布/origin/bg/loop/duration） | 专项断言（检出"不可斜俯视重建"的违例） | 横版可播冒烟（保留卡片） |
|---:|---|---|---|---|---|
| 19 | `pixelfx:shadow/eclipse` | Eclipse | size [160,144] / origin [80,72] / bg sky / loop true / duration 4s | meta 160x144/origin[80,72]/loop 4s/bg sky 与源码一致；origin 为原生天空画布中心（月/日冕/钻石光围绕中心绘制、无地面接触）；矩阵行 not-spatial index-only+dispatch GP1；§4.2/§5.3 索引；不在两个 oblique 注册表；横版卡片 live/upstream/无 perspective；横版可播两帧 100% 不透明、3152/3341 色、同 t hash 相同、跨周期同相 | t=0.4s: 100.0% 不透明/3152 色；t=2.2s: 100.0% 不透明/3341 色 |
| 20 | `pixelfx:weather/aurora` | Aurora | size [320,180] / origin [160,180] / bg sky / loop true / duration 12s | meta 320x180/origin[160,180]/loop 12s 与源码一致；origin 为侧视帧底部中心，极光帘横跨 y=-132/-88/-38、150 颗星填满 y=-180..-5（效果本身即天空背景，无地面平面）；矩阵/注册/横版卡片同口径；横版可播两帧 100% 不透明、5801/6767 色、确定性/跨周期同相 | t=1.2s: 100.0% 不透明/5801 色；t=6.6s: 100.0% 不透明/6767 色 |
| 21 | `pixelfx:weather/clouds` | Clouds | size [320,180] / origin [160,180] / bg sky / loop true / duration 12s | meta 320x180/origin[160,180]/loop 12s 与源码一致；origin 为底部中心，月亮 (92,-128)、三层云在 y=-150..-30 的天空漂移（夜空背景而非世界平面效果）；矩阵/注册/横版卡片同口径；横版可播两帧 100% 不透明、1151/762 色、确定性/跨周期同相 | t=1.2s: 100.0% 不透明/1151 色；t=6.6s: 100.0% 不透明/762 色 |
| 22 | `pixelfx:weather/god-rays` | God rays | size [320,180] / origin [160,170] / bg sky / loop true / duration 10s | meta 320x180/origin[160,170]/loop 10s 与源码一致；origin 把地平线放在侧视帧底部，太阳在画面外 (-230,-300)、光柱在屏幕空间前后排布（相机空间天空光，无斜俯视地面承载面）；矩阵/注册/横版卡片同口径；横版可播两帧 100% 不透明、3470/4464 色、确定性/跨周期同相 | t=1s: 100.0% 不透明/3470 色；t=5.5s: 100.0% 不透明/4464 色 |
| 23 | `pixelfx:weather/shooting-stars` | Shooting stars | size [320,180] / origin [160,180] / bg sky / loop true / duration 10s | meta 320x180/origin[160,180]/loop 10s 与源码一致；origin 为底部中心，银河带 + 130 星填满整片天空、7 颗流星在 y=-176..-150 掠过（效果即夜空本身，无地面平面）；矩阵/注册/横版卡片同口径；横版可播两帧 100% 不透明、1522/2210 色、确定性/跨周期同相 | t=1s: 100.0% 不透明/1522 色；t=5.5s: 100.0% 不透明/2210 色 |

### 6.1 环境背景复用结论（逐条，GP1）

> 逐条结论由 `sky-index-record` 生成：每条保留原 UID 的横版卡片、不做 oblique 空间映射；证据 = 注册表/清单不含 oblique UID + 横版卡片 live + 真实横版原版冒烟（两帧不透明、可复现、loop 跨周期同相）。

- `pixelfx:shadow/eclipse`（shadow）— 环境背景复用：天空/背景美术本身就是画面（`bg:"sky"`、origin 位于侧视帧底部/画布中心），固定俯视机位没有天空承载面 → 保留横版卡片与源码索引，不新增 oblique UID、不编造空间映射（index-only）。 上游证据：origin [80,72] is the centre of its native 160x144 sky frame: the eclipse (black moon, corona, diamond bead) is painted around that centre with no ground-plane contact — a fixed top-down camera has no sky surface to carry it。 可复验：`node work/oblique/scene/test/sky-index.test.mjs` 中 `Eclipse` 案例（meta size 160×144 / bg `sky` / origin `[80, 72]` / loop true）；横版卡片 `pixelfx:shadow/eclipse` 保持 live 可播；冒烟帧：t=0.4 不透明100.0%/3152色/hash=1179094341；t=2.2 不透明100.0%/3341色/hash=1087547911。
- `pixelfx:weather/aurora`（weather）— 环境背景复用：天空/背景美术本身就是画面（`bg:"sky"`、origin 位于侧视帧底部/画布中心），固定俯视机位没有天空承载面 → 保留横版卡片与源码索引，不新增 oblique UID、不编造空间映射（index-only）。 上游证据：origin [160,180] is the bottom centre of the 320x180 side-view frame: curtains hang from y=-132/-88/-38 up the whole sky and a 150-star field fills y=-180..-5 — the effect IS the sky backdrop, with no ground plane to project。 可复验：`node work/oblique/scene/test/sky-index.test.mjs` 中 `Aurora` 案例（meta size 320×180 / bg `sky` / origin `[160, 180]` / loop true）；横版卡片 `pixelfx:weather/aurora` 保持 live 可播；冒烟帧：t=1.2 不透明100.0%/5801色/hash=2519046634；t=6.6 不透明100.0%/6767色/hash=4057463685。
- `pixelfx:weather/clouds`（weather）— 环境背景复用：天空/背景美术本身就是画面（`bg:"sky"`、origin 位于侧视帧底部/画布中心），固定俯视机位没有天空承载面 → 保留横版卡片与源码索引，不新增 oblique UID、不编造空间映射（index-only）。 上游证据：origin [160,180] is the bottom centre: the moon sits at (92,-128) and three cloud layers drift through y=-150..-30 of the side-view sky; it is a night-sky backdrop, not a world-plane effect。 可复验：`node work/oblique/scene/test/sky-index.test.mjs` 中 `Clouds` 案例（meta size 320×180 / bg `sky` / origin `[160, 180]` / loop true）；横版卡片 `pixelfx:weather/clouds` 保持 live 可播；冒烟帧：t=1.2 不透明100.0%/1151色/hash=1035840965；t=6.6 不透明100.0%/762色/hash=4007613167。
- `pixelfx:weather/god-rays`（weather）— 环境背景复用：天空/背景美术本身就是画面（`bg:"sky"`、origin 位于侧视帧底部/画布中心），固定俯视机位没有天空承载面 → 保留横版卡片与源码索引，不新增 oblique UID、不编造空间映射（index-only）。 上游证据：origin [160,170] puts the horizon at the bottom of the 320x180 side-view frame; the sun is above the frame at (-230,-300) and the shafts fall front-to-back in screen space — the panel is camera-space sky light, so there is no oblique ground surface to rebuild it on。 可复验：`node work/oblique/scene/test/sky-index.test.mjs` 中 `God rays` 案例（meta size 320×180 / bg `sky` / origin `[160, 170]` / loop true）；横版卡片 `pixelfx:weather/god-rays` 保持 live 可播；冒烟帧：t=1 不透明100.0%/3470色/hash=834490067；t=5.5 不透明100.0%/4464色/hash=3762413310。
- `pixelfx:weather/shooting-stars`（weather）— 环境背景复用：天空/背景美术本身就是画面（`bg:"sky"`、origin 位于侧视帧底部/画布中心），固定俯视机位没有天空承载面 → 保留横版卡片与源码索引，不新增 oblique UID、不编造空间映射（index-only）。 上游证据：origin [160,180] is the bottom centre of the side-view frame: a milky star band + 130 stars fill the whole sky and seven meteors burn through y=-176..-150 — the effect is the night sky itself, with no ground plane。 可复验：`node work/oblique/scene/test/sky-index.test.mjs` 中 `Shooting stars` 案例（meta size 320×180 / bg `sky` / origin `[160, 180]` / loop true）；横版卡片 `pixelfx:weather/shooting-stars` 保持 live 可播；冒烟帧：t=1 不透明100.0%/1522色/hash=1594081806；t=5.5 不透明100.0%/2210色/hash=1594681420。

> GP1 共 5 条，全部保留原 UID；`sky-index.test.mjs` 129 checks 逐条通过；矩阵 §3 status = `verified-gp1`、handling = `not-spatial index-only`。
## 7. keep-UID 与画廊不变证据

- `work/oblique/samples/index.mjs` 的 `samples`（id / referenceEffectId）不含 19 个 keep-UID 中任何一个；`gallery/sources/oblique.mjs` 的 `entries` 与去 `//` 注释后的源码同样不含。
- `gallery/manifest.json`：每个 keep-UID 的横版条目仍存在，`preview:"live"`、`source:"upstream"`、`playback:"pixelfx"`、无 `perspective`；size/origin/duration/fps/loop 与 upstream meta 一致。F 线本身不改变清单；集成全部 A–F 后最终清单 total 1972（pixelfx 244 / oblique 221），G10/GP1 仍不新增卡片。
- GP1 5 条横版卡片额外做了真实渲染冒烟（§6 最后一列）：两帧 100% 不透明、数百至数千色、同 t 可复现、loop 跨周期同相。

## 8. 实跑结果（本工作树，2026-12-05）

| 命令 | 结果 |
|---|---|
| `node work/oblique/scene/test/screen-compat.test.mjs` | **ok 19/19 cases produced acceptance evidence；1554 checks，0 failures（9.42s）**；§5.2 表由该 record 逐 UID 生成 |
| `node work/oblique/scene/test/sky-index.test.mjs` | **129 checks，0 failures（0.49s）**；GP1 集合恰 5、与 G2..G10 无交集、矩阵/注册/横版卡片全部通过；§6.1 结论由该 record 生成 |
| `node work/oblique/samples/test.mjs` | 8 in-process + 36/36 分组/线级套件，11368 checks，0 failures（扩充收口；新增 `grow-seam-repair`） |
| `node work/oblique/scene/test.mjs` | 47 checks，0 failures（含 NEW-1 水体与循环姿态时钟） |
| `node work/oblique/scene/test/iris-compat.test.mjs` | 57 checks，0 failures（原 iris 深测不回归） |
| `node work/oblique/samples/test/grow-seam-repair.test.mjs` | 34 checks，0 failures（GP2 共享前景气泡、G3 角色像素/手部挂点/效果本体周期回绕；修复前气泡 0% 位置交叠、锚点跨周期漂移 3.2–4.2 世界单位） |
| `node gallery/build.mjs` + `effect-coverage` + `audit-coverage --check` | 构建 1972 条 / oblique 221；交付门禁 10/10；历史审计 PASS（1751 基线保持） |
| `node work/gallery-test.mjs` | 50/50 通过（全量画廊，221 张斜俯视卡；含 18 条 keep-UID 详情交互） |
| `node gallery/test/offline-media.test.mjs` | 5/5 通过（与画廊总测串行复跑） |
| 复跑一致性 | screen-compat 两次运行的确定性 ok 行逐行一致；各案例 elapsed 67–3637ms（纯函数快、含粒子模拟的 impact-frame/burn-away 较慢） |

## 9. 集成交接（共享文件与发布由集成会话处理）

本线**未修改**矩阵、`gallery/**`、`work/oblique/samples/{index.mjs,lib/**,README.md}`、`work/oblique/scene/{index.mjs,scene.mjs,layout.mjs,test.mjs}` 等共享文件。集成时需要：

### 9.1 需要回写的矩阵（BATCH1-ADAPTATION-MATRIX.md）

1. §3 的 23 行 status：18 条 G10 pending → `batch-2；keep-UID screen-compat`（保持原 UID），5 条 GP1 pending → `batch-2；index-only`（不排期、横版卡片保留）；notes 可追加本文件路径作为证据。
2. §0.1 交付对账：`244 = 2（首轮）+ 20（batch-1 空间）+ 1（batch-1 iris）+ 18（G10）+ 5（GP1）+ 198（pending）`；pending 221→198。
3. §0.2 handling×状态交叉表：screen-compat pending 18→0（delivered 19，含 iris）；not-spatial index-only pending 5→0（delivered 5）；spatial-adapt pending 196 不变。
4. §4.1 分批总览：G10 18→0、GP1 5→0、合计 221→198（并在两行加"已交付（F 线）"）。
5. §5.0 派发总表：S1/S2/SKY 状态改为"已交付（F 线，见 SCREEN-COMPAT-ACCEPTANCE.md）"；§5.5 完成判据 1/2/3 标记完成。
6. §2.1/§2.3 能力覆盖：C7 screen 层的"剩余依赖量"可更新为 0（18 条 screen-compat 已交付）；C7 仍是 available/landed，**无新能力**。

### 9.2 发布/构建（集成执行）

- 本线新增 0 卡片、0 UID，构建产物预计无变化（`gallery/manifest.json` total 仍 1774），但请按流程跑 `node gallery/build.mjs` + `node gallery/test/effect-coverage.test.mjs` + `node gallery/tools/audit-coverage.mjs --check` 复核。
- 建议把两条新测试加入 CI/README 命令清单（由集成决定）：
  `node work/oblique/scene/test/screen-compat.test.mjs`、`node work/oblique/scene/test/sky-index.test.mjs`。
- vendored 新增 23 个上游文件已登记 PROVENANCE.md（Batch-2 additions，blob/checkout 双表）；无新 `_lib.js`。

### 9.3 新能力需求

**无。** C7 screen 层、`runtime/player.js` 透明背景、官方场景宿主均可直接复用；本线新增的 `rasterizeSceneCalls`/`screen-compat-probe.mjs` 是测试侧工具，不改变场景接口。

## 10. 已知上游事实与未决项（不阻塞）

1. **quest-complete 文本溢出缎带**：上游 `"QUEST COMPLETE"` 在 TS=2 时宽 162px，而缎带只有 2·L=132px，上游自身裁剪守卫会裁掉首/尾字母。screen-compat 原样保留上游绘制，未做"修复"；若产品侧要改，需改上游或另立案例。
2. **固定步长 seek 落点**：见 §1.3；期望帧探针取常量后 10–20ms，相位/关键时点仍用源码常量。
3. **burn-away / slash-wipe t=0 自带少量边缘暖光**（459/80 translucent px）：原版如此，t=0 期望不是"全透明"而是对应小比值。
4. **shatter-wipe burst 相位终点**用 `BREAK+hypot(W,H)/WAVE` 作上界（impact 在屏内，真实最后碎块破裂更早），案例 `record.derivation` 已注明。
5. 无其它未决依赖；G10 18 条 + GP1 5 条均已逐条交付并有独立测试。
