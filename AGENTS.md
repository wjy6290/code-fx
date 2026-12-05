# AGENTS.md —— code-fx 核心协作规则

> 本文件会在每次会话自动加载。**规则优先级高于个人偏好**；与用户当次指令冲突时以用户指令为准，但必须提示风险。
> 项目背景、目录结构、构建与验证命令详见 [README.md](README.md)。

- 本地工作目录：`E:\AIProject\code-fx`（另一台设备上路径不同，仓库相同）
- 远端：`origin` = <https://github.com/wjy6290/code-fx>，主分支 `main`
- 在线画廊：<https://wjy6290.github.io/code-fx/>（push 到 `main` 后 GitHub Pages 自动部署）

## 1. 铁律：先拉后改，改完必推

本仓库由**两台设备**共同开发，GitHub `origin/main` 是唯一同步点。任何改动都必须遵守下面的循环。

### 1.1 动手改任何文件之前：先检查远端

```bash
git fetch origin
git status -sb                                          # 当前分支与偏离情况
git rev-list --left-right --count HEAD...origin/main    # 输出 "ahead  behind"
```

- **behind > 0（远端有新提交）→ 必须先拉取**：`git pull --rebase origin main`，拉完再改。
- 拉取有冲突：解决冲突并 `git rebase --continue` 完成后再开始改动；**禁止在冲突/半途状态下继续写代码**。
- ahead > 0 且 behind > 0（两台设备都提交过）：同样先 rebase 到 `origin/main`，再继续。
- **禁止跳过此检查直接改文件**——另一台设备随时可能已经推送。

### 1.2 改完之后：必须提交并推送，只提交本地不算完成

```bash
git add <本次改动的具体文件>        # 按文件逐个 add，不用 git add -A 盲加
git commit -m "type(scope): subject"
git push origin main
```

- **必须 `git push` 成功**，双端才算同步。
- 推送失败（网络 / 凭据 / 非快进）时：先自行修复；修不了要**明确告知用户失败与原因**，不得把"只提交了本地"当成已完成。
- 被远端拒绝（非快进）：`git pull --rebase origin main` 后重推。
- 推送后复核：`git fetch origin && git status -sb` 应显示 `## main...origin/main`（无 ahead/behind）。
- 提交信息一行 `type(scope): subject`，type ∈ `feat|fix|refactor|perf|test|docs|chore`，subject ≤ 72 字符。
  例：`feat(fx): 新增 impacts/ground-crack 特效`、`docs(gallery): 更新标签说明`。

## 2. 上游更新与画廊产物的提交规则

`tools/setup.mjs` 拉的是上游 `patch-gg/pixelfx` 的 **main 最新版**（不是锁定版本），上游会持续新增特效，因此：

| 情况 | 处理 |
|---|---|
| 改了 `fx/`（新增/修改特效）或改动画廊 | `node tools/setup.mjs` → `node gallery/build.mjs`，**把 `gallery/index.html` + `gallery/manifest.json` 与源码改动一起提交**（同一逻辑提交，或紧邻提交） |
| 上游更新带来新特效（构建日志 `[gallery] N effects` 变大） | 同上：**画廊产物必须一起提交**，保证在线画廊与实际特效一致 |
| 特效数量与内容都没变，构建只改了 `manifest.json` 的 `generated` 时间戳 | `git restore gallery/` 还原，**不提交**无意义的产物 diff |
| 只改文档 / 工具（不碰特效与画廊） | 不需要重建画廊 |
| 改了 `patches/` | 补丁是上游文件的整文件副本（MIT），同步更新 [NOTICE.md](NOTICE.md) 署名；改完跑 `node tools/apply-patches.mjs --check` |

判断上游是否带来新特效：对比构建日志的特效数与已提交 `gallery/manifest.json` 的 `effects.length`。

新增特效的交付要求（源文件 + 画廊条目 + 可播预览 + 清单/覆盖记录 + 重建产物）见第 6 节，并由构建与测试强制校验。

## 3. 提交前的最小验证（按改动面选择）

```bash
node tools/apply-patches.mjs --check                      # 补丁完好（任何改动都建议跑）
node work/pixelfx-sandbox/tools/check.mjs --strict <id>   # 改动涉及的特效逐个过质量门
node gallery/build.mjs                                    # 涉及 fx/ 或画廊时必须构建成功（含 5b 交付覆盖门禁）
node gallery/test/effect-coverage.test.mjs                # 新增特效交付覆盖门禁（10 checks，含故意漏登记/无效引用等失败用例）
node gallery/test/offline-media.test.mjs                  # 正式构建回归：真实两帧图集可构建并在浏览器换帧；未知关键块/文件头坏图集/内嵌损坏被拦截
node gallery/tools/audit-coverage.mjs --check             # 历史覆盖审计：锁定 1,751 条基线 UID + 当前完整清单的新增 UID（逐条理由/来源/哈希）
node work/oblique/samples/test.mjs                        # 221 条斜俯视样板：接口/渲染/横版原版播放器 + batch1 通用契约 + 37 个分组/线级套件（8 in-process + 37 套件，11368 checks；数量随 samples 数组增长）
node work/oblique/samples/test/grow-seam-repair.test.mjs  # 循环接缝返修：GP2 气泡/水母微粒亮度颜色 + G3 电弧端点/姿态时钟 + moveAt 组合（52 checks）
node work/oblique/scene/test.mjs                          # 斜俯视场景播放器/排序/挂点/八方向/多目标/位移/道具锚点/screen 层/水下体积（47 checks）
node work/oblique/samples/tools/verify-matrix.mjs         # 244 条适配矩阵全量校验（12 组断言；新检出可运行，先跑 tools/setup.mjs 取上游检出）
node work/oblique/samples/tools/sync-vendor-provenance.mjs --check  # vendor 逐字节 + PROVENANCE 再生成校验（0/1/2；--write 重生成）
node work/oblique/samples/tools/sync-vendor-provenance.mjs --self-test # 出处门禁自检：LF/CRLF 检出等价 + 非换行字节改动负例
node work/oblique/samples/tools/verify-delivery-browser.mjs --uids-file <uids>  # 交付批次无头 Chrome：画廊搜索/可播/横版原版关联（keep-UID 批次加 --keep-uid）
node work/oblique/scene/test/screen-compat.test.mjs       # G10 keep-UID 屏幕兼容 19 cases/1554 checks（含 iris 回归）
node work/oblique/scene/test/sky-index.test.mjs           # GP1 天空 index-only 5 条/129 checks
node work/oblique/scene/tools/screen-compat-preview.mjs   # 按 UID 的屏幕合成预览：PNG + HTML 接触表（默认 work/tmp/）
node work/verify-core-node.mjs                            # 动了 core/ 或补丁时
```

验证不通过 → 修到通过再提交；确实无法通过时，在提交信息与给用户的回复中写明原因。

覆盖账本以 `gallery/coverage/baseline-1751.json` 的 1,751 条历史记录为基线（`animation-coverage.json` 的 `baseline` 记录），**不得改写、减少或重排**；之后交付的新特效作为 `additions` 追加（当前 221 条斜俯视，合计 1,972），当前总数以实际构建的 `manifest.counts.total` 为准。

## 4. 可再生内容与禁止事项

**不入库**（已在 `.gitignore`）：`references/pixelfx/`、`work/pixelfx-sandbox/`、`node_modules/`、`gallery/.gen/`、截图 / 日志等产物。
若 `git status` 里出现这些路径，说明忽略规则被破坏，先修 `.gitignore`。

明确禁止：

- `git push --force` / 强推 `main`（会覆盖另一台设备的提交）。
- 把上游 checkout、沙箱、依赖、截图等本地产物提交入库。
- 在有未解决冲突、或工作区含来源不明的改动时继续改动或提交。
- 改完不推送就宣告"完成"。

## 5. 会话开始检查清单

1. `git fetch origin` → 落后就 `git pull --rebase origin main`。
2. 确认 `git status` 干净；若有不是自己造成的改动，先问用户再动。
3. 开始改动；改完按第 1.2 节提交并推送。

## 6. 新增特效必须同步接入画廊（强制）

任何「新增特效」的交付（同一提交，或与重建产物紧邻的提交）都必须同时包含以下四项；缺任一项即视为未完成：

1. **源文件**：特效实现本身，放在对应的自研源文件根目录。
2. **画廊登记**：以稳定 UID 登记为画廊条目，带来源（自研 `code-fx`）、风格、适用视角（机器值 + 中文标签）与分类/标签。**视角独立于风格**：斜俯视条目的 `style` 仍是 `"pixel"`，另带 `perspective: "oblique"`；没有视角字段的条目是普通横版。
3. **可播放预览**：实时可跑的特效接实时播放器；依赖特殊宿主、无法实时运行的特效，必须在同一交付中烘焙真实离线帧（画廊预览方式 `offline` / 离线预览），不能只留官方链接或源码索引。
4. **清单与覆盖记录 + 重建产物**：`gallery/manifest.json` 的逐条记录、`gallery/coverage/animation-coverage.json`（1,751 条基线之外的 `additions`），以及和源码一起提交的 `gallery/index.html`、`gallery/manifest.json`。

当前与今后必须覆盖的三类自研源文件根：

| 类型 | 源文件位置 | 画廊登记 | 稳定 UID |
|---|---|---|---|
| 自研像素 | `fx/<分类>/<名字>.js` | pixelfx 扫描自动收录 | `code-fx:<分类>/<名字>` |
| 自研卡通 / 写实 | `style/canvas2d/effects/*.js` 与 `style/webgl2/effects/*.js` | 对应 `catalog.js` 注册表 | `code-fx:canvas2d:<名字>` / `code-fx:webgl2:<名字>` |
| 自研斜俯视 | `work/oblique/samples/fx/*.mjs` | `work/oblique/samples/index.mjs` 的 `samples` + `gallery/sources/oblique.mjs` 的 `entries` | `code-fx:oblique/<sampleId>` |

**强制门禁**（`gallery/lib/effect-coverage.mjs`）：

- 构建期接在 `node gallery/build.mjs`（5b 段）：源文件漏登记、UID 重复、没有可播资产、斜俯视缺 `perspective`/横版原版关联、清单未逐条覆盖，任一情况**构建直接失败**；
- 引用完整性：横版关联（`referenceEffectId`）必须指向**另一条**、可播放、**非斜俯视**的横版条目（自引用、指向另一条斜俯视、指向不可播条目都失败）；实时引用必须对应当前 UID 自己的播放器（pixelfx 模块/风格注册表条目/斜俯视样板 id 必须匹配，串用其他播放器失败）；
- 离线预览：构建时必须**真正解码**外置 PNG（`gallery/media/**`/fixtures 下的绝对文件）与内嵌 PNG data URL：检查签名、chunk/CRC、关键块白名单（IHDR/PLTE/IDAT/IEND；未知关键块直接失败）、IDAT zlib 解压、扫描线长度与过滤字节，并验证解码尺寸 == `frames×width × height`；保留签名/IHDR/IEND、删除 IDAT 的「只有文件头」坏图集和 IHDR 后插入 CRC 正确的未知关键块都必须构建失败（不能只查 PNG 头）；
- UID 一致性：按 UID 核对构建条目 `offline`/清单 `media`/运行时 `offlineData` 指向同一资产——外置按相对 src 身份、内嵌按**完整解码像素身份**（含 IHDR/PLTE/tRNS/扫描线，调色板换图不能混过）；帧 `width`/`height`、`frames`、`fps`、`duration` 与 `loop` 标记必须三者一致；清单/运行时指向另一张合法图集、尺寸/帧率/时长/循环漂移、内嵌换图都失败；
- 构建期会解码全部已发布离线媒体（外置帧条 + 原内嵌预览），任一图集无法解码/布局不符即构建失败；
- 最终清单行必须与构建期条目一致：不允许只改清单降级 preview、删除/改写引用或播放器引用；
- 测试入口 `node gallery/test/effect-coverage.test.mjs` 固定 10 项检查，覆盖上述正反例（含真实外置帧条/真实内嵌 PNG 正例）；`node gallery/test/offline-media.test.mjs` 用真实 `node gallery/build.mjs` 构建隔离仓库并在 headless Chrome 验证两帧换帧，同时验证未知关键块/坏图集/内嵌损坏被拦截且失败发生在写画廊产物前；`node work/gallery-test.mjs` 也回归同一批不变量；
- 历史审计 `node gallery/tools/audit-coverage.mjs --check`：按锁定基线 UID 核对原 1,751 条记录，并核对完整清单中基线之外的新增 UID（`additions`，必须可播）；原有逐条 reasons/来源/哈希校验保持不变。归档账本的解释见 §3；
- 新增视角时，在 `gallery/lib/model.mjs` 增加 `PERSPECTIVES` / `PERSPECTIVE_CN`，并在注册表、构建与门禁中接线；视角与风格正交，不并入风格变体组。

**研究原型**不是交付特效，可以不进画廊，但必须在 `RESEARCH_ONLY_SOURCES`（`gallery/lib/effect-coverage.mjs`）中逐条写出 `sourcePath` 与理由；排除项指向不存在的文件同样会让门禁失败。研究原型转正时按上面四项补齐。