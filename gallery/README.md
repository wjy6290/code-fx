# gallery —— 多来源、三风格的单文件特效画廊

构建产物 `index.html` 是**一个自包含 HTML**：双击即可离线打开（`file://`），不需要服务器、不需要联网。
它把以下来源合并成一个可搜索/筛选/播放的入口，并对同一技能的像素、卡通、写实版本建立关联：

| 来源 | 项目 ID | 固定版本 | 接入方式 |
|---|---|---|---|
| 本仓库自研像素特效（`fx/`） | `code-fx` | 本仓库 | 实时播放（pixelfx 内核） |
| pixelfx 上游特效（`references/pixelfx`，由 `tools/setup.mjs` 拉取） | `pixelfx` | 实际检出 SHA（写入 manifest） | 实时播放（pixelfx 内核） |
| Canvas2D 卡通风格线（`style/canvas2d/catalog.js`） | `code-fx` | 风格会话分支 | 实时播放（条目 `create({canvas,seed,palette})`） |
| WebGL2 写实风格线（`style/webgl2/catalog.js`） | `code-fx` | 风格会话分支 | 实时播放（共享 WebGL2 渲染池，最多 4 个上下文） |
| [Jeff FX](https://github.com/jeffstudio-dev/Jeff-FX-forge)（31 个 preset） | `jeff-fx-forge` | `692db658bed853ffb4258f47852253ffcd51c8a9` | 实时播放（上游 `makeJob()` 原生帧，不依赖演示舞台） |
| [Pixel VFX Codex](https://github.com/888wing/pixel-vfx-codex)（138 条 PXFX 定义） | `pixel-vfx-codex` | `7636ee640563ecdb018e3afb6e8a92f260e4f4bc` | 代表条目打包**离线预览帧**；其余提供官方预览链接/源码索引 |
| 参考目录中的其他项目 | 各自项目 ID | 见 `catalog/references.json` | 官方链接或仅索引（项目级入口始终存在） |

## 全新检出：准备与构建

```bash
# 0) 需要 Node ≥ 18（本仓库在 Node 25 上验证）
git clone https://github.com/wjy6290/code-fx.git code-fx
cd code-fx

# 1) pixelfx 上游 + 沙箱 + fx/ 覆盖 + patches
node tools/setup.mjs
node tools/apply-patches.mjs --check

# 2) 画廊构建依赖（只有 esbuild 一个；lockfile 已提交，CI/新设备用 ci）
npm --prefix gallery ci

# 3) 固定版本的外部来源（Jeff FX / Pixel VFX Codex）
#    参考目录会话交付的取源工具（合入后可用 --pinned 从目录读取 SHA）：
node tools/fetch-references.mjs --list
node tools/fetch-references.mjs --only jeff-fx-forge --pinned --out work/reference
node tools/fetch-references.mjs --only pixel-vfx-codex --pinned --out work/reference

#    如果当前分支的取源工具还没有 --pinned，用等价的显式命令：
git clone https://github.com/jeffstudio-dev/Jeff-FX-forge.git work/reference/jeff-fx-forge
git -C work/reference/jeff-fx-forge checkout 692db658bed853ffb4258f47852253ffcd51c8a9
git clone https://github.com/888wing/pixel-vfx-codex.git work/reference/pixel-vfx-codex
git -C work/reference/pixel-vfx-codex checkout 7636ee640563ecdb018e3afb6e8a92f260e4f4bc

# 4) 参考目录：优先使用参考会话交付的 catalog/references.json；
#    没有时构建自动使用已提交的契约夹具 gallery/fixtures/references.fixture.json。
node gallery/build.mjs                 # -> gallery/index.html + gallery/manifest.json
# 共享其它会话的参考检出目录时可指定：
node gallery/build.mjs --reference-dir "D:/shared/code-fx/work/reference"

# 5) 可复现浏览器验收（自动启动本机 headless Chrome，file:// 离线运行）
node work/gallery-test.mjs
#    来源级测试（共享检出用环境变量，不要求工作树里有默认副本）：
#    环境变量支持绝对路径，也支持相对当前命令行目录（process.cwd()）的路径；含空格时整体加引号。
#      bash:      JEFF_FX_CHECKOUT=work/reference/jeff-fx-forge CODEX_CHECKOUT=work/reference/pixel-vfx-codex \
#                 node gallery/test/jeff.test.mjs && node gallery/test/codex.test.mjs
#      PowerShell: $env:JEFF_FX_CHECKOUT="work/reference/jeff-fx-forge"; $env:CODEX_CHECKOUT="work/reference/pixel-vfx-codex"
#                 node gallery/test/jeff.test.mjs; node gallery/test/codex.test.mjs
#      相对路径示例（从仓库根目录）：JEFF_FX_CHECKOUT="../shared/code-fx/work/reference/jeff-fx-forge"
#      含空格的绝对路径示例：JEFF_FX_CHECKOUT="G:/personal ai project/code-fx/work/reference/jeff-fx-forge"
node gallery/tools/bake-codex-previews.mjs --check --checkout work/reference/pixel-vfx-codex
```

构建前会核对：

- `work/pixelfx-sandbox` 是否存在（缺失时提示 `node tools/setup.mjs`）；
- `style/canvas2d/catalog.js`、`style/webgl2/catalog.js` 是否存在（缺失时用 `gallery/fixtures/style/*.catalog.mjs`
  契约夹具，并在 `manifest.inputs.styles` 标注 `fixture: true`）；
- `work/reference/jeff-fx-forge`、`work/reference/pixel-vfx-codex` 的实际 `git HEAD` 是否等于锁定 SHA；
  不符或缺失时构建失败，并打印该项目的准备/修复命令；
- `catalog/references.json` 的结构与字段（id/name/style/sourcePath、style 枚举、连接键唯一性）。

**新设备可以只准备自己负责的子集**：只重建画廊时需要 pixelfx 沙箱 + 两个外部固定版本检出；只验证数据时
可把别人的 `work/reference` 通过 `--reference-dir` 指过来（`work/reference/` 不入库）。

## 当前构建（任务分支检查点）

`gallery/index.html` / `gallery/manifest.json` 在本分支按**默认输入**生成（参考目录与风格会话尚未合入主线，
所以目录用契约夹具、风格线用契约夹具；两个外部来源用固定版本检出）：

| 项 | 值 |
|---|---|
| 条目总数 | 420（像素 416 / 卡通 2 / 写实 2） |
| 播放方式 | 实时 282（pixelfx 244 + 自研 3 + 风格夹具 4 + Jeff 31）· 离线预览 8 · 官方链接 130 · 仅索引 0 |
| 项目入口 | 47 个来源项目（来源项目索引里可看固定版本、许可、状态、条目数） |
| 旧画廊基线 | 247 条（上游 244 + 自研 3）全部保留；上游本轮增量为 0 |
| 同技能关联 | 2 组（`pixelfx:lightning/lightning-strike`、`pixelfx:moves/fireball-throw`，各含像素/卡通/写实三版） |
| 输入版本 | pixelfx `5294518c…`（随 `tools/setup.mjs`）、Jeff FX `692db658…`、Pixel VFX Codex `7636ee64…`、目录夹具 `gallery/fixtures/references.fixture.json` |
| 体积 | `index.html` ≈ 2.7 MB（内联渲染代码 + 8 条离线预览帧 0.37 MB + 全部许可正文） |

清单兼容：旧 247 条对外字段与 `68ba18f` 清单逐项一致——模拟型 `form: "simulated"`、纯函数型 `"pure"`，
`tags` 只含上游原始内容标签且顺序不变，`size/origin/duration/fps/loop/act/actor/source/lines` 不变；
新增的内部筛选标签（`cat:`/`style:`/`project:`/`loop:`/`form:`/`feat:` 等）不再泄漏进 manifest。

**集成复验（独立验证 worktree，未提交产物）**：在临时 worktree 中汇合真实输入后重建：

| 输入 | SHA |
|---|---|
| 像素特效 `codex/fx-pixel-effects`（4 个新增） | `98477188118cfa2c53d22e4eae0c3184feae28de` |
| 参考目录 `codex/fx-reference-intake`（47 项目 1743 条） | `2e403492cad79701eda908e253c237e26f9fbb94` |
| Canvas2D 卡通 `codex/fx-cartoon-effects`（真实注册表） | `48c0c394966adc6ab3899447ba382c82fd06cdf1` |
| WebGL2 写实 `codex/fx-realistic-effects`（真实注册表） | `966ff4daf351d8ed1fefb1ed7796f51631c70e2d` |
| 画廊分支（返修 + 本轮 Jeff 路径修复） | `9fa4b66`（复验时；含 `5868735`） |

结果：画廊 **1751 条**（实时 286 / 离线 8 / 官方链接 947 / 仅索引 510，47 项目；像素扫描 251 = 244 上游 + 7 自研，
其中 4 个为新增；31 个 Jeff FX 实时、8 个 Codex 离线预览；目录覆盖 1743/1743）。`manifest.inputs.catalog.kind`
为 `delivered`、两个风格注册表 `fixture: false`、`pixelfx.ours = 7`。`node work/gallery-test.mjs` **23/23**，
`gallery/test/jeff.test.mjs` **17/17**、`codex.test.mjs` **17/17**、`style.test.mjs` **12 checks**，
`bake-codex-previews.mjs --check --checkout <共享检出>` 通过；共享检出-only 环境（工作树内无
`work/reference` 副本）下用 `JEFF_FX_CHECKOUT` / `CODEX_CHECKOUT` 复验通过。

Jeff 共享检出路径本轮额外覆盖：在**无默认 `work/reference/jeff-fx-forge` 副本**的验证工作树中，
`JEFF_FX_CHECKOUT` 分别传共享检出的**绝对路径**与**相对当前调用目录的路径**
（`..\code-fx\work\reference\jeff-fx-forge`）各跑一次 `jeff.test.mjs`，均 **17/17**；测试会把相对路径解析成
绝对路径后传给适配器，并断言生成入口确实从该检出导入 `src/core/renderer.js`（证据
`work/tmp/integration2/jeff-relative-evidence.json`）。任务工作树有默认副本时，未设置环境变量的默认行为同样 17/17。

```bash
# 复现集成复验（示例：临时 worktree 内）
git checkout origin/codex/fx-pixel-effects -- fx
git checkout origin/codex/fx-reference-intake -- catalog/references.json
git checkout origin/codex/fx-cartoon-effects -- style/canvas2d
git checkout origin/codex/fx-realistic-effects -- style/webgl2
node tools/setup.mjs
node gallery/build.mjs --reference-dir <共享参考目录>
node work/gallery-test.mjs
```

本轮提交的 `gallery/index.html` / `gallery/manifest.json` 仍按**默认夹具输入**重建（任务分支不含真实目录/风格
资产），Codex 在分支汇合后用上面流程重建即可切到真实输入。参考目录/风格分支若继续更新，以
`manifest.inputs` 实际记录为准。

## 验证

```bash
node work/gallery-test.mjs                  # 画廊总验收：清单不变量 + file:// 浏览器交互（自动启动本机 Chrome）
node gallery/test/jeff.test.mjs             # Jeff FX 31 preset（JEFF_FX_CHECKOUT 指定共享检出）
node gallery/test/codex.test.mjs            # Codex 138 条（CODEX_CHECKOUT 指定共享检出）
node gallery/test/style.test.mjs            # 风格播放层 + WebGL2 池（可用 --no-browser 跳过浏览器部分）
node gallery/tools/bake-codex-previews.mjs --check --checkout work/reference/pixel-vfx-codex
```

| 入口 | 参数 | 说明 |
|---|---|---|
| `gallery/build.mjs` | `--reference-dir <dir>` / `--catalog <file>` / `--no-minify` | 构建读取共享参考检出与目录；缺省 `work/reference`、`catalog/references.json` → 夹具 |
| `gallery/tools/bake-codex-previews.mjs` | `--check` / `--checkout <dir>` / `--out <dir>` | `--checkout` 与构建的 `--reference-dir` 是两套入口：前者准备 Codex 子检出，后者是父目录 |
| `gallery/test/jeff.test.mjs` | 环境变量 `JEFF_FX_CHECKOUT` | 绝对或相对路径（相对路径从调用目录解析，与 Node `path.resolve` 一致）；选中目录必须存在且 HEAD 为固定 SHA，测试把同一绝对路径显式传给适配器并核对生成入口确实从该检出导入 `src/core/renderer.js` |
| `gallery/test/codex.test.mjs` | 环境变量 `CODEX_CHECKOUT` | 同上；离线资产 JSON 比较按 LF 换行契约（Windows CRLF 检出可复验） |

前两个来源测试默认从 `work/reference/<project>` 读取固定版本检出，也可用 `JEFF_FX_CHECKOUT` /
`CODEX_CHECKOUT` 指向共享只读检出（绝对路径或相对调用目录的路径均可；含空格路径注意引号）。烘焙校验用
`--checkout` 参数，构建的 `--reference-dir` 同样支持相对/绝对路径。浏览器部分需要本机 Chrome（或 `CHROME_PATH`）。
总验收 `node work/gallery-test.mjs` 的截图与 JSON 证据写到 `work/tmp/gallery-test/`。

## 构建流程

1. 扫描 `work/pixelfx-sandbox/src/fx/**`（上游 + `fx/` 覆盖的自研特效），保留原有 `分类/名称` ID；
2. 读取两个风格注册表（真实 `catalog.js` 或夹具），每条 `{id,name,category,duration,loop,size,origin,tags,referenceEffectId,create}`；
3. 通过 `gallery/sources/*.mjs` 适配器加载 Jeff FX（生成浏览器入口，剥离 `src/stage` 演示素材）与
   Pixel VFX Codex（Node 无 DOM 读取 138 条定义、烘焙代表条目离线预览帧）；
4. 读取参考目录（真实或夹具），把**每条已发现特效**变成可搜索条目：能实时/离线播放的标注播放方式，
   其余按目录数据落到「官方链接」或「仅索引」；目录里有 `canonicalEffectId` 的重复条目保留全部来源并标记；
5. 校验 ID / 连接键唯一、`referenceEffectId` 指向有效条目、实时条目字段完整、目录条目 100% 覆盖；
6. 生成 `gallery/.gen/entry.js` 入口，esbuild 打包成 IIFE，与数据、许可正文、离线预览帧一起内联进
   `gallery/template.html` → `gallery/index.html`；
7. 同时写 `gallery/manifest.json`（保留旧字段语义，扩展来源/风格/预览方式/变体/输入版本/统计）。

```bash
node gallery/build.mjs --no-minify    # 调试：不压缩，报错栈可读
```

## 交互

| 操作 | 效果 |
|---|---|
| 搜索框（`/` 聚焦） | 匹配名称、英文名、ID、标签、来源项目、别名、固定源码路径 |
| 筛选 chip | 风格 / 来源 / 来源项目 / 分类 / 预览方式 / 形态 / 循环 / 特性 / 内容标签；同组 OR、跨组 AND |
| 点击卡片 | 详情：大图播放、完整来源与许可、seed/换色（按条目能力）、同技能风格切换；离线/链接/索引条目显示对应操作 |
| 「并排对照」 | 同技能像素/卡通/写实三版共用**同一绝对时间轴**（雷击 0.76/1.04/1.26s，火球 0.08/0.95/1.41s），各自按自身时长/循环收尾 |
| 顶部下拉 | 全局换色（6 套 palette，仅对声明支持的条目生效）、显示倍率 1x–4x |
| 复选框 | 替身角色（pixelfx 的 `meta.actor`）、自动重播 |
| 暂停 | 停掉所有卡片/详情/对照的时间推进（最后一帧保留） |
| Esc | 关闭详情/对照、失焦搜索框 |

可见区域才创建播放器：离开视口即释放。写实条目走共享 WebGL2 池（最多 4 个上下文、按优先级排队），
滚动很多写实卡片不会耗尽上下文；WebGL2 不可用时写实条目显示信息与出处，其他来源继续播放。

## 新增来源 / 更新版本

- 上游 pixelfx 更新：`node tools/setup.mjs` → 重新构建；`manifest.inputs.pixelfx` 会记录本次实际检出数量、
  SHA 与相对未改前基线（247 条）的上游增量。
- 风格线：风格会话交付 `style/canvas2d/catalog.js`、`style/webgl2/catalog.js` 后直接构建，夹具自动让位；
  `referenceEffectId` 指向 `pixelfx:<分类>/<名称>` 即可自动加入同技能对照。
- 外部来源：在 `gallery/sources/` 增加适配器（构建期元数据 + 浏览器入口），并在参考目录里给出
  `<projectId>:<sourceEffectId>` 连接键；离线预览帧放 `gallery/previews/<projectId>/`。
- 参考目录更新：把参考会话的 `catalog/references.json` 合入后重新构建，`manifest.inputs.catalog` 会记录
  文件 sha256 与实际使用的项目/条目数。

## 离线预览帧（Pixel VFX Codex）

`gallery/previews/pixel-vfx-codex/` 是为代表性条目预渲染的横向帧条 PNG + `index.json`（帧数/fps/时长/
逐帧哈希），由 `node gallery/tools/bake-codex-previews.mjs` 从固定版本源码在 Node 中生成（无需浏览器），
许可正文与固定 SHA 随构建写入 HTML 的「许可与署名」。重新生成：

```bash
node gallery/tools/bake-codex-previews.mjs --checkout work/reference/pixel-vfx-codex
node gallery/tools/bake-codex-previews.mjs --check --checkout work/reference/pixel-vfx-codex
node gallery/test/codex.test.mjs
```

`index.json` 是文本产物，生成与比较统一按 **LF** 契约：Windows 默认 CRLF 检出在比较前会被归一化为 LF，
但 JSON 内容漂移仍会失败；PNG 始终按字节严格比对。

## 已知限制

- 一次性特效播完会保留最后一帧约 0.7s 再自动重播（关闭自动重播后停住，点击卡片可重播）。
- 画廊统一以 30fps 推进；极快的效果按自身 fps/时长正确计时，但采样帧率受此上限影响。
- 全局换色只对声明支持 palette 的条目生效；固定配色条目在详情里标注「换色 不支持」。
- Jeff FX 为原生帧播放：`job.frame(f)` 按需逐帧渲染，缩略图只在帧号变化时重绘。
- Pixel VFX Codex 的其余条目没有打包代码或帧，只提供官方预览链接/固定源码索引（许可与出处随卡片展示）。
- 参考目录夹具（`gallery/fixtures/references.fixture.json`）只用于参考会话合入前；真实目录合入后以
  `manifest.inputs.catalog.kind === "delivered"` 为准。
- 外部链接不会自动加载，只有用户点击才会打开。

## 验收

```bash
node work/gallery-test.mjs
```

测试从当前仓库推导路径、自动启动 headless Chrome（可用 `CHROME_PATH` 覆盖）、以 `file://` 离线运行；
覆盖清单一致性、目录覆盖、ID 唯一、旧像素特效保留与逐帧变化、来源/风格筛选与搜索、详情/换色/seed/暂停/重播、
Jeff 31 项与代表条目真实帧、Codex 离线预览、同技能并排的共用时间轴与各自收尾、WebGL2 上下文上限与释放、
WebGL2 不可用降级、无 JS 异常与无网络请求；截图与 `results.json` 写入 `work/tmp/gallery-test/`。