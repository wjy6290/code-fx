# gallery —— 多来源、三风格的单文件特效画廊

构建产物 `index.html` 是**一个自包含 HTML**：双击即可离线打开（`file://`），不需要服务器、不需要联网。
它把以下来源合并成一个可搜索、筛选和播放的入口，并关联同一技能的像素、卡通和写实版本；视角（当前为固定镜头斜俯视）是**独立于风格**的筛选轴。

| 来源 | 项目 ID | 固定版本 | 接入方式 |
|---|---|---|---|
| 本仓库自研像素特效（`fx/`，7 个） | `code-fx` | 本仓库 | 实时播放（pixelfx 内核） |
| pixelfx 上游特效（`references/pixelfx`，由 `tools/setup.mjs` 拉取） | `pixelfx` | 实际检出 SHA（写入 manifest） | 实时播放（pixelfx 内核） |
| [Canvas2D 卡通风格线](../style/canvas2d/README.md)（2 个） | `code-fx` | 本仓库 | 实时播放（条目 `create({canvas,seed,palette})`） |
| [WebGL2 写实风格线](../style/webgl2/README.md)（2 个） | `code-fx` | 本仓库 | 实时播放（共享 WebGL2 渲染池，最多 4 个上下文） |
| [自研斜俯视像素样板](../work/oblique/samples/README.md)（23 条） | `code-fx` | 本仓库 | 实时播放（任务 22 正式场景播放器 `work/oblique/scene/index.mjs` + 首批 3 条样板与 20 条空间改编 `work/oblique/samples/fx/*.mjs`；风格仍为像素，视角 = 斜俯视） |
| [Jeff FX](https://github.com/jeffstudio-dev/Jeff-FX-forge)（31 个 preset） | `jeff-fx-forge` | `692db658bed853ffb4258f47852253ffcd51c8a9` | 实时播放（上游 `makeJob()` 原生帧，不依赖演示舞台） |
| [Pixel VFX Codex](https://github.com/888wing/pixel-vfx-codex)（138 条 PXFX 定义） | `pixel-vfx-codex` | `7636ee640563ecdb018e3afb6e8a92f260e4f4bc` | 原 8 条代表预览内嵌（单文件可播）；其余 130 条相对 URL 离线帧 |
| [Pixelbolt](https://github.com/skulitom/Pixelbolt)（76 条 recipe） | `pixelbolt` | `d0c6c810c60f096e781593a2367b703e79162a01` | 全部 76 条离线（49 条官方 showcase GIF + 27 条原生 Node CLI 渲染） |
| [SpriteFX](https://github.com/LongNguyenDev/spritefx)（34 条 recipe） | `spritefx` | `e5867cc05f6e1dc6207b8e1c3c65cef75e6ba51a` | 28 条 official gallery GIF + 6 条仓库 Python pipeline 渲染，全部离线 |
| [BeanFX](https://github.com/baenv/beanfx)（8 条） | `beanfx` | `b5b98c6255dcc04c361815e1b6b5070bd44500e5` | 5 条离线（3 条 README GIF + 2 条 docs runtime 原生渲染）；3 条 prompt brief 索引 |
| [Canvas Confetti](https://github.com/catdad/canvas-confetti)（10 个官方 demo 模式） | `canvas-confetti` | `20eebad51dde793070c373d594099a7ed8d96e22` | 10 条确定性 headless Chrome 烘焙离线帧；paths 图标的 CC BY 3.0 署名见 NOTICE |
| [Three.js](https://github.com/mrdoob/three.js)（46 条） | `three` | `8c808ac855be78ef06f37f28f4ef5465254e03c9` | 43 条离线；3 条有具体阻塞证据（静态画面/CC BY-NC 素材） |
| [OGL](https://github.com/oframe/ogl)（8 条） | `ogl` | `385ce65c352c70734a36dc98c787fdd1d30ddb3b` | 8/8 离线；Google Poly 山羊/DeviantArt 水纹用 CC0 生成素材替换后烘焙 |
| [Proton](https://github.com/drawcall/Proton)（36 条） | `proton` | `b4fdef5e5416d70a788978bec0fb4a1be26514b4` | 36/36 离线（本地 examples，15 条合成鼠标输入；testDestroy 浏览器图标用 CC0 生成图标替换） |
| [Shader Particle Engine](https://github.com/squarefeet/ShaderParticleEngine)（14 条） | `shader-particle-engine` | `05c3cbfdb44dff33b7b597452f81c0216da96e59` | 14/14 离线（13 个示例页 + `presets/wheres-the-floor` 自生成宿主页） |
| [Lottie](https://github.com/airbnb/lottie-web)（8 条） | `lottie` | `bede03d25d232826e0c9dca1733d542d8a7754fb` | 8/8 离线（固定 build/player/lottie.js + `goToAndStop` 精确采样） |
| [Particle Editor](https://github.com/pixijs-userland/particle-emitter-editor)（20 条） | `particle-editor` | `b61b1e7b66e79ea2002cda514f2fd0609121f40e` | 20/20 离线（`deploy/index.html#<id>` 深链，只截粒子画布） |
| PixelForge 重复记录（244 条） | `pixelforge-ai` | 见参考目录 | **复用 pixelfx 规范条目的播放器**，保留自身名称/来源/许可 |
| [参考目录](../catalog/references.json)中的其他项目 | 各自项目 ID | 见目录 | 官方链接或仅索引（逐条原因写入 `coverage/animation-coverage.json`） |

## 全新检出：准备与构建

```bash
# 0) 需要 Git、Node.js 与 npm（本轮在 Node 25 上验证）
git clone https://github.com/wjy6290/code-fx.git code-fx
cd code-fx

# 1) pixelfx 上游 + 沙箱 + fx/ 覆盖 + patches
node tools/setup.mjs
node tools/apply-patches.mjs --check

# 2) 画廊构建依赖（只有 esbuild 一个；lockfile 已提交，CI/新设备用 ci）
npm --prefix gallery ci

# 3) 固定版本的外部来源（Jeff FX / Pixel VFX Codex）
node tools/fetch-references.mjs --pinned --only jeff-fx-forge pixel-vfx-codex

# 4) 用仓库内的正式参考目录和风格注册表构建
node gallery/build.mjs                 # -> gallery/index.html + gallery/manifest.json

# 5) 可复现浏览器验收（自动启动本机 headless Chrome，file:// 离线运行）
node work/gallery-test.mjs
```

构建前会核对以下输入。

- `work/pixelfx-sandbox` 是否存在（缺失时提示 `node tools/setup.mjs`）；
- 正式输入包含 `style/canvas2d/catalog.js` 和 `style/webgl2/catalog.js`，可通过 `manifest.inputs.styles` 核对 `fixture: false`；
- 斜俯视注册表 `gallery/sources/oblique.mjs`、样板入口 `work/oblique/samples/index.mjs` 与场景入口 `work/oblique/scene/index.mjs` 必须存在；注册表条目数必须等于样板数组长度，UID 固定为 `code-fx:oblique/<sampleId>`；
- `work/reference/jeff-fx-forge`、`work/reference/pixel-vfx-codex` 的实际 `git HEAD` 是否等于锁定 SHA；
  不符或缺失时构建失败，并打印该项目的准备/修复命令；
- `catalog/references.json` 的结构与字段（id/name/style/sourcePath、style 枚举、连接键唯一性）。

已有两个固定版本的共享检出时，可跳过下载并运行 `node gallery/build.mjs --reference-dir "D:/shared/code-fx/work/reference"`。参数指向同时包含 `jeff-fx-forge/` 和 `pixel-vfx-codex/` 的父目录。重建画廊只需这两个参考检出和 pixelfx 沙箱，其余项目通过已提交的参考目录接入。

## 当前发布版

`gallery/index.html` 和 `gallery/manifest.json` 由正式参考目录、两条风格注册表和固定版本的外部来源生成。

| 项 | 值 |
|---|---|
| 条目总数 | 1,774（基线 1,751 + 新增 23） |
| 播放方式 | 实时 309 · 离线预览 392 · 复用规范动画 244 · 官方链接 651 · 仅索引 178 |
| 项目入口 | 47 个项目，可查看固定版本、许可、状态和条目数 |
| 自研实时特效 | 7 个像素、2 个卡通、2 个写实、23 条斜俯视（风格仍为像素，视角独立） |
| 视角 | `视角 → 斜俯视` 23 条（`perspective: "oblique"`，机器值 + 中文标签；10 条循环 / 13 条一次性） |
| 参考目录覆盖 | `catalog/references.json` 中的 1,743 条均有画廊入口 |
| 动画覆盖 | 唯一可播放资产 701 条（309 实时 + 392 离线）；含复用共 945 条卡片/详情有真实动画 |
| 内嵌预览 | 原 8 条 Codex 代表预览以 data URL 内嵌，复制 `index.html` 到空目录仍可播放 |
| 发布媒体 | 384 个横向帧条 PNG（10,972 帧，约 28.30 MB），相对 URL 懒加载，不内联进 HTML |
| 131 条候选 | 128 条新离线 + 3 条 blocked（three 静态/CC BY-NC），逐 UID 见 `coverage/candidate-dispositions.json`；另接入 SPE preset 1 条 |
| 同技能关联 | 2 组（`pixelfx:lightning/lightning-strike`、`pixelfx:moves/fireball-throw`，各含像素/卡通/写实三版），`counts.variantGroups` 仍为 2；斜俯视条目**不加入**风格变体组，另以 `referenceEffectId` 关联横版原版 |
| 交付覆盖 | 34 个自研源文件（7 像素 + 2 卡通 + 2 写实 + 23 斜俯视）→ 34 个画廊条目 → 清单 1,774 条；3f2 门禁与 `gallery/test/effect-coverage.test.mjs` 通过 |
| 正式输入核对 | `manifest.inputs.catalog.kind` 为 `delivered`，两个风格注册表均为 `fixture: false`；`manifest.inputs.oblique` 记录注册表/样板/场景路径、23 个 UID 与 320×180 设计分辨率。各来源提交 SHA 也记录在 `manifest.inputs` |

逐条处置记录在 [`coverage/animation-coverage.json`](coverage/animation-coverage.json)：基线 1,751 个 UID 每个恰好一条记录，
包含基线模式、最终模式、处置类别、来源路径、固定 commit、媒体/复用证据；1,751 条基线结论逐条保留、不得改写，
本次 23 条斜俯视作为 `additions` 追加（`baselineMode: null`，含 `perspective: "oblique"`、loop 标记与实时播放器证据；首轮 3 条回归样板 + 首批 20 条空间改编），
基线 + 新增 = 1,774。仍留外链或索引的 829 条都有专用
`reasons.json` 记录（固定版本文件/播放入口/素材/许可核查），不是项目级概括。131 条候选另有
[`coverage/candidate-dispositions.json`](coverage/candidate-dispositions.json) 逐 UID 结果与按来源汇总，
由 `gallery/tools/aggregate-candidates.mjs` 生成并可 `--check`。可重复校验入口在 `node work/gallery-test.mjs`
的 “animation coverage ledger…” 与 “131 audited animation candidates…” 用例。

清单兼容：旧 247 条对外字段与 `68ba18f` 清单逐项一致——模拟型 `form: "simulated"`、纯函数型 `"pure"`，
`tags` 只含上游原始内容标签且顺序不变，`size/origin/duration/fps/loop/act/actor/source/lines` 不变；
新增的内部筛选标签（`cat:`/`style:`/`project:`/`loop:`/`form:`/`feat:` 等）不再泄漏进 manifest。

预览模式由同一份最终数据驱动卡片、详情、筛选和 manifest：`link` 一定带合法 HTTP(S) `previewUrl`；
`offline-preview` 建议但无烘焙帧、也无可用 URL 的条目标为 `index`（当前 4 条 SpriteGlow Unity 条目），
卡片和详情只显示固定版本源码索引，不再出现「官方链接/打开官方预览」控件。`reuse` 条目保留自身名称/来源/许可，
播放器解析到 `reuseOf` 的规范实时/离线条目；详情提供「打开规范条目」。有合法 `previewUrl` 的实时/离线/索引条目
仍在详情补充「官方预览」链接，但卡片外跳和占位主按钮仍由最终模式决定。

动画媒体按 `gallery/sources/media-<project>.json` 索引发布：单文件 HTML 只引用相对路径
`media/<project>/<id>.png`，卡片进入视口/打开详情时才加载，离屏释放；同一图集只解码一次。原 8 条 Codex 代表预览
仍以 data URL 内嵌，复制 `index.html` 到空目录可单独播放。详情在媒体未就绪时显示加载状态，加载失败时保持
「预览媒体缺失…保留出处/外链」提示（不会被逐帧状态覆盖）；`file://` 与 GitHub Pages 项目子路径都按文档
相对路径解析。

**历史夹具检查点**采用 `gallery/fixtures/` 中的目录和风格契约样例，共 420 条，用于正式目录和两条风格线集成前的开发验证。发布版按本节正式输入构建。特效构成与重组的研究另见 [研究报告](../docs/10-effect-composition.md)。

## 验证

```bash
node work/gallery-test.mjs                  # 画廊总验收：清单不变量 + file:// 浏览器交互（自动启动本机 Chrome）
node gallery/test/effect-coverage.test.mjs  # 新增特效交付覆盖门禁：10 checks，含故意漏登记/重复 UID/无可播资产/无效引用/离线资产 UID 不一致必须失败
node gallery/test/offline-media.test.mjs    # 正式构建回归：真实两帧图集构建 + headless Chrome 换帧；文件头坏图集/内嵌损坏被拦截
node gallery/tools/audit-coverage.mjs --check # 历史覆盖审计：锁定 1,751 条基线 UID + 完整清单新增 UID，保留逐条理由/来源/哈希
node work/oblique/samples/test.mjs          # 斜俯视 23 条：7 个既有套件 + 首批通用契约套件 + 8 个分组套件（数量随样板数组增长）
node work/oblique/scene/test.mjs            # 斜俯视场景播放器：排序/挂点/八方向/夹具/多目标/位移/道具锚点/screen 层（41 checks）
node gallery/test/jeff.test.mjs             # Jeff FX 31 preset（JEFF_FX_CHECKOUT 指定共享检出）
node gallery/test/codex.test.mjs            # Codex 138 条（CODEX_CHECKOUT 指定共享检出）
node gallery/test/style.test.mjs            # 风格播放层 + WebGL2 池（可用 --no-browser 跳过浏览器部分）
node gallery/test/media-sources.test.mjs --checkout work/reference   # Pixelbolt/SpriteFX/BeanFX 批量 GIF/帧条
node gallery/test/canvas-confetti.test.mjs --checkout work/reference # Canvas Confetti 10 条
node gallery/test/codex-media.test.mjs      # Codex 130 条外部媒体
node gallery/test/pixelbolt-native.test.mjs --checkout work/reference # Pixelbolt 27 条原生 CLI
node gallery/test/beanfx-native.test.mjs --checkout work/reference   # BeanFX 2 条 docs runtime
node gallery/test/ogl-media.test.mjs --checkout work/reference       # OGL 8 条候选
node gallery/test/proton-media.test.mjs --checkout work/reference    # Proton 36 条候选
node gallery/test/asset-overrides.test.mjs --checkout work/reference # 6 条替代素材实际 HTTP 响应/哈希
node gallery/test/three-media.test.mjs --checkout work/reference     # Three 46 条候选（43 media + 3 blocked）
node gallery/test/three-webgpu-probe.test.mjs                        # 真实 CDP 异步 WebGPU adapter 探针回归
node gallery/test/spe-media.test.mjs --checkout work/reference       # SPE 14 条候选
node gallery/test/lottie-media.test.mjs --checkout work/reference    # Lottie 8 条候选
node gallery/test/particle-editor-media.test.mjs --checkout work/reference # Particle Editor 20 条候选
node gallery/tools/aggregate-candidates.mjs --check                  # 131 条候选逐 UID 处置
# 只读复验烘焙（任一失败 exit 1）
node gallery/tools/bake-codex-media.mjs --check --checkout work/reference
node gallery/tools/bake-canvas-confetti.mjs --check --checkout work/reference
node gallery/tools/bake-pixelbolt-native.mjs --check --checkout work/reference
node gallery/tools/bake-beanfx-native.mjs --check --checkout work/reference
node gallery/tools/bake-ogl-media.mjs --check --checkout work/reference
node gallery/tools/bake-proton-media.mjs --check --checkout work/reference
node gallery/tools/bake-three-media.mjs --check --checkout work/reference
node gallery/tools/bake-spe-media.mjs --check --checkout work/reference
node gallery/tools/bake-lottie-media.mjs --check --checkout work/reference
node gallery/tools/bake-particle-editor-media.mjs --check --checkout work/reference
python gallery/tools/bake-gif-previews.py --check --checkout work/reference
node gallery/tools/bake-codex-previews.mjs --check --checkout work/reference/pixel-vfx-codex
node gallery/tools/verify-rebake.mjs --checkout work/reference   # OGL 8/8 + Proton 36/36 两次独立重烘 + 6 条替代响应
node gallery/tools/aggregate-candidates.mjs --check              # 131 候选；LF/CRLF 均可
```

| 入口 | 参数 | 说明 |
|---|---|---|
| `gallery/build.mjs` | `--reference-dir <dir>` / `--catalog <file>` / `--no-minify` | 默认读取 `work/reference` 和正式目录 `catalog/references.json`，可用参数指定其他检出目录或数据文件 |
| `gallery/tools/bake-codex-media.mjs` | `--check` / `--checkout <dir>` / `--out <dir>` | Codex 130 条外部媒体帧条；`--check` 只读重烘焙并逐字节比对 |
| `gallery/tools/bake-canvas-confetti.mjs` | `--check` / `--checkout <dir>` / `--out <dir>` | Canvas Confetti 10 条确定性 headless Chrome 烘焙 |
| `gallery/tools/bake-pixelbolt-native.mjs` | `--check` / `--checkout <dir>` / `--out <dir>` | Pixelbolt 27 条原生 CLI 编译/渲染帧条 |
| `gallery/tools/bake-beanfx-native.mjs` | `--check` / `--checkout <dir>` / `--out <dir>` | BeanFX 2 条 docs runtime 帧条 |
| `gallery/tools/bake-ogl-media.mjs` / `bake-proton-media.mjs` | `--check` / `--checkout <dir>` / `--out <dir>` | OGL 8 / Proton 36 候选离线帧 |
| `gallery/tools/bake-three-media.mjs` | `--check` / `--checkout <dir>` / `--out <dir>` | Three 46 候选（43 离线 + 3 blocked 证据；本地 vendor/CC0 替换） |
| `gallery/tools/bake-spe-media.mjs` / `bake-lottie-media.mjs` | `--check` / `--checkout <dir>` / `--out <dir>` | SPE 14 / Lottie 8 候选离线帧 |
| `gallery/tools/bake-particle-editor-media.mjs` | `--check` / `--checkout <dir>` / `--out <dir>` | Particle Editor 20 候选离线帧 |
| `gallery/tools/aggregate-candidates.mjs` | `--check` | 131 候选逐 UID 处置（media 或具体 blocked 证据） |
| `gallery/tools/verify-rebake.mjs` | `--checkout <dir>` / `--keep` | OGL 8/8 + Proton 36/36 两次独立重烘，对比已发布 PNG/帧哈希；并实际请求 6 条替代素材校验字节/哈希；不改 gallery/ |
| `gallery/tools/bake-gif-previews.py` | `--check` / `--checkout <dir>` / `--out <dir>` / `--project <id>` | GIF 来源（Pixelbolt/SpriteFX/BeanFX）帧条；Pillow 12 |
| `gallery/tools/audit-coverage.mjs` | `--check` / `--baseline-only` / `--reasons-only` / `--coverage <file>` | 历史覆盖审计：锁定基线 1,751 UID + 完整清单新增 UID；逐条核对 reasons/来源/哈希；漏基线/伪造新增/不可播新增失败 |
| `gallery/tools/bake-codex-previews.mjs` | `--check` / `--checkout <dir>` / `--out <dir>` | 内嵌 8 条 Codex 代表预览的生成/校验入口 |
| `gallery/test/jeff.test.mjs` | 环境变量 `JEFF_FX_CHECKOUT` | 绝对或相对路径（相对路径从调用目录解析，与 Node `path.resolve` 一致）；选中目录必须存在且 HEAD 为固定 SHA，测试把同一绝对路径显式传给适配器并核对生成入口确实从该检出导入 `src/core/renderer.js` |
| `gallery/test/codex.test.mjs` | 环境变量 `CODEX_CHECKOUT` | 同上；离线资产 JSON 比较按 LF 换行契约（Windows CRLF 检出可复验） |
| `gallery/test/effect-coverage.test.mjs` | 无参数 | 交付覆盖门禁：34 个自研源文件 → 画廊条目 → 播放器引用 → 最终清单互相覆盖；故意漏登记、重复 UID、无可播资产、无效引用、离线资产 UID/尺寸/帧数/帧率不一致必须失败 |
| `gallery/test/offline-media.test.mjs` | `--keep` | 正式构建回归：隔离仓库加入两帧 PNG 离线条目 → 真实 `gallery/build.mjs` 构建 → headless Chrome 验证 Image 解码与 frameIndex 换帧；文件头坏图集（无 IDAT）、IHDR 后未知关键块、内嵌 PNG 损坏必须构建失败，且失败发生在写画廊产物之前 |

前两个来源测试默认从 `work/reference/<project>` 读取固定版本检出，也可用 `JEFF_FX_CHECKOUT` /
`CODEX_CHECKOUT` 指向共享只读检出（绝对路径或相对调用目录的路径均可；含空格路径注意引号）。烘焙校验用
`--checkout` 参数，构建的 `--reference-dir` 同样支持相对/绝对路径。浏览器部分需要本机 Chrome（或 `CHROME_PATH`）。
总验收 `node work/gallery-test.mjs` 的截图与 JSON 证据写到 `work/tmp/gallery-test/`。

## 构建流程

1. 扫描 `work/pixelfx-sandbox/src/fx/**`（上游 + `fx/` 覆盖的自研特效），保留原有 `分类/名称` ID；
2. 读取两个风格注册表 `style/canvas2d/catalog.js` 和 `style/webgl2/catalog.js`，每条 `{id,name,category,duration,loop,size,origin,tags,referenceEffectId,create}`；
   - 视角线（独立于风格）：读取 `gallery/sources/oblique.mjs`，导入任务 23 的样板 `work/oblique/samples/index.mjs`
     与任务 22 的正式场景播放器 `work/oblique/scene/index.mjs`，校验稳定 UID（`code-fx:oblique/<sampleId>`）、
     样板接口（`frameAt()` / 正数 `duration`）与横版原版关联；每条 `style: "pixel"` + `perspective: "oblique"`；
3. 通过 `gallery/sources/*.mjs` 适配器加载 Jeff FX（生成浏览器入口，剥离 `src/stage` 演示素材）与
   Pixel VFX Codex（Node 无 DOM 读取 138 条定义）；原 8 条代表预览从 `gallery/previews/pixel-vfx-codex/`
   以 data URL 内嵌，其余 130 条读取 `gallery/sources/media-pixel-vfx-codex.json` 的相对媒体；
   同时读取 `gallery/sources/media-*.json` 校验文件、尺寸（宽=frames×frameWidth、高=frameHeight）、帧哈希与许可；
4. 读取参考目录 `catalog/references.json`，把**每条已发现特效**变成可搜索条目：有离线媒体 → `offline`；
   重复条目且规范条目可播放 → `reuse`（绑定 `reuseOf`）；已接播放器 → `live`；其余按实际可用资源决定
   `link`/`index`——只有条目本身带合法 HTTP(S) `previewUrl` 才标为「官方链接」，缺失或格式无效时标为
   「仅索引」并保留固定版本源码入口；目录的 `recommendedUse` 仍记录在 `adaptation` 里；
5. 校验 ID / 连接键唯一、`referenceEffectId`/`reuseOf` 指向有效条目、实时条目字段完整、目录条目 100% 覆盖；
   并执行 **3f2 交付覆盖门禁**（`gallery/lib/effect-coverage.mjs`）：源文件 → 画廊条目 → 播放器引用 →
   最终清单逐条覆盖，漏登记/重复 UID/无可播资产/斜俯视缺 `perspective` 或横版原版关联都直接构建失败；
   再生成 `coverage/animation-coverage.json`：基线 1,751 个 UID 每条一个最终结论、处置类别与证据，
   本次新增的 23 条斜俯视作为 `additions` 追加；
6. 生成 `gallery/.gen/entry.js` 入口（含内联的斜俯视场景播放器与样板），与前端 `gallery/app/main.js`
   一起用 esbuild 打包成 IIFE，再与数据、许可正文一起内联进 `gallery/template.html` → `gallery/index.html`；
   斜俯视运行时随单文件 HTML 内联，**不产生额外网络请求**；批量动画图集只以相对 URL 引用；
7. 同时写 `gallery/manifest.json`（保留旧字段语义，扩展来源/风格/视角/预览方式/变体/输入版本/媒体/覆盖统计）。

```bash
node gallery/build.mjs --no-minify    # 调试：不压缩，报错栈可读
```

## 交互

| 操作 | 效果 |
|---|---|
| 搜索框（`/` 聚焦） | 匹配名称、英文名、ID、标签、来源项目、别名、固定源码路径 |
| 筛选 chip | 风格 / 视角 / 来源 / 来源项目 / 分类 / 预览方式 / 形态 / 循环 / 特性 / 内容标签；同组 OR、跨组 AND |
| 点击卡片 | 详情：大图播放、完整来源与许可、seed/换色（按条目能力）、同技能风格切换；斜俯视条目显示「打开横版原版 →」；离线/链接/索引条目显示对应操作 |
| 斜俯视详情 | 八方向（东 / 东南 / 南 / 西南 / 西 / 西北 / 北 / 东北）、详情内暂停/继续、重播、拖动时间轴 seek（拖动会暂停详情自己的时钟）；桌面按整数倍最近邻放大（验收视口 640×360 = 2× 设计分辨率 320×180）；390px 窄屏按实际可用宽度显示，画布完整可见且弹层不出现横向滚动 |
| 「并排对照」 | 同技能像素/卡通/写实三版共用**同一绝对时间轴**（雷击 0.76/1.04/1.26s，火球 0.08/0.95/1.41s），各自按自身时长/循环收尾 |
| 顶部下拉 | 全局换色（6 套 palette，仅对声明支持的条目生效）、显示倍率 1x–4x |
| 复选框 | 替身角色（pixelfx 的 `meta.actor`）、自动重播 |
| 暂停 | 停掉所有卡片/详情/对照的时间推进（最后一帧保留） |
| Esc | 关闭详情/对照、失焦搜索框 |

可见区域才创建播放器：离开视口即释放；斜俯视卡片同样按视口懒创建/释放。写实条目走共享 WebGL2 池（最多 4 个上下文、按优先级排队），
滚动很多写实卡片不会耗尽上下文；WebGL2 不可用时写实条目显示信息与出处，其他来源继续播放。

## 新增来源 / 更新版本

- 上游 pixelfx 更新：`node tools/setup.mjs` → 重新构建；`manifest.inputs.pixelfx` 会记录本次实际检出数量、
  SHA 与相对未改前基线（247 条）的上游增量。
- 风格线：更新 `style/canvas2d/catalog.js` 或 `style/webgl2/catalog.js` 后重新构建；
  `referenceEffectId` 指向 `pixelfx:<分类>/<名称>` 即可自动加入同技能对照。
- 外部来源：在 `gallery/sources/` 增加适配器（构建期元数据 + 浏览器入口），或提供
  `<projectId>:<sourceEffectId>` 的媒体索引并发布 `gallery/media/<project>/*.png`；离线帧条/图集契约见
  `gallery/sources/media-*.json` 与 `CONTRACT.md`。原 8 条 Codex 内嵌预览由
  `gallery/previews/pixel-vfx-codex/` + `bake-codex-previews.mjs` 维护。
- 参考目录更新：修改 `catalog/references.json` 后重新构建，`manifest.inputs.catalog` 会记录
  文件 sha256 与实际使用的项目/条目数。

## 新增特效交付契约（强制）

> 与 [AGENTS.md 第 6 节](../AGENTS.md) 同一规则；机器校验是 `gallery/lib/effect-coverage.mjs`。

任何新增特效必须**在同一交付**（同一提交，或与重建产物紧邻的提交）里同时包含：

| 必需项 | 说明 |
|---|---|
| 源文件 | 实现本身；研究原型不交付时必须在 `RESEARCH_ONLY_SOURCES` 写明理由 |
| 画廊登记 | 稳定 UID、来源（自研 `code-fx`）、风格、适用视角（机器值 + 中文标签）、分类与标签 |
| 可播放预览 | 实时条目接实时播放器；依赖特殊宿主的条目必须烘焙真实离线帧，不能只留外链/索引 |
| 清单与覆盖 | `gallery/manifest.json` 逐条记录、`gallery/coverage/animation-coverage.json` 的 `additions`（1,751 条基线不改） |
| 重建产物 | `gallery/index.html`、`gallery/manifest.json` 与源码一起提交 |

当前与今后的三类自研源文件根：

| 类型 | 源文件 | 登记 / 播放 | 稳定 UID |
|---|---|---|---|
| 像素 | `fx/<分类>/<名字>.js` | pixelfx 扫描 → 实时播放（pixelfx 内核） | `code-fx:<分类>/<名字>` |
| 卡通 / 写实 | `style/canvas2d/effects/*.js`、`style/webgl2/effects/*.js` | 对应 `catalog.js` → 风格播放器 | `code-fx:canvas2d:<名字>` / `code-fx:webgl2:<名字>` |
| 斜俯视 | `work/oblique/samples/fx/<sampleId>.mjs` | 先注册 `work/oblique/samples/index.mjs`，再登记 `gallery/sources/oblique.mjs` → 场景播放器 | `code-fx:oblique/<sampleId>`（另需 `perspective: "oblique"` 与 `referenceEffectId` 横版原版关联） |

新增斜俯视样板的完整步骤：① 在 `work/oblique/samples/fx/` 加样板并实现共同接口（`id` / `name` / `duration` / `frameAt` / `referenceEffectId`）；② 在 `work/oblique/samples/index.mjs` 的 `samples` 数组注册；③ 在 `gallery/sources/oblique.mjs` 的 `entries` 增加一条（`sampleId` / `category` / `tags` / `aliases`）。漏掉任一步时构建会在 2b 段（样板与注册表数量/接口校验）或 3f2 门禁直接失败，不会静默通过。

**门禁位置与失败条件**：

- 构建期：`node gallery/build.mjs` 的 5b 段执行 `validateEffectCoverage()`。源文件漏登记、UID 重复、实时条目没有可播播放器引用、离线没有真实帧、斜俯视缺 `perspective`/`referenceEffectId` 或原版条目不可播、清单未逐条覆盖、研究原型排除项失效，任一情况直接构建失败；
- 引用完整性：横版关联必须指向**另一条**可播放的非斜俯视横版条目（自引用/指向另一条斜俯视/指向不可播条目失败）；实时引用必须对应当前 UID 自己的播放器（pixelfx 模块 id、风格注册表条目 id、斜俯视 sampleId 必须匹配；串用其他播放器失败）；
- 离线预览：构建时必须**真正解码**外置 PNG 与内嵌 PNG data URL（签名、chunk/CRC、关键块白名单、IDAT zlib 解压、扫描线长度/过滤字节），并验证解码尺寸 == `frames×width × height`；保留签名/IHDR/IEND、删除 IDAT 的「只有文件头」坏图集，以及 IHDR 后插入 CRC 正确的未知关键块，都必须构建失败（不能只查 PNG 头）；
- UID 一致性：按 UID 核对构建条目 `offline`、最终清单 `media`、运行时 `offlineData` 指向同一资产（外置按相对 src、内嵌按完整解码像素身份——含 IHDR/PLTE/tRNS/扫描线，调色板换图不能混过），`width`/`height`/`frames`/`fps`/`duration` 与 `loop` 标记必须一致；清单/运行时指向另一张合法图集、尺寸/帧率/时长/循环漂移、内嵌换图都失败；
- 构建期会解码全部已发布离线媒体（外置帧条 + 原内嵌预览），任一图集无法解码/布局不符即构建失败；
- 最终清单行必须与构建期条目一致（不允许只改清单降级 preview、删除/改写横版关联或播放器引用）；
- 数量由实际输入推导：新增第四斜俯视样板/新增自研像素的验收中，源文件数、斜俯视条目数、筛选结果与清单 additions 均由注册表和 manifest 计算；三个既有 UID 的具体关联作为回归保留；
- 测试：`node gallery/test/effect-coverage.test.mjs` 固定 10 项检查，其中「故意漏登记 / 重复 UID / 无可播资产 / 无效引用 / 清单不一致 / 离线资产 UID、时长、循环标记不一致」均有必须失败的反例，并用真实本地帧条与真实内嵌 PNG 做正例；`node gallery/test/offline-media.test.mjs` 用真实 `gallery/build.mjs` 构建隔离仓库并在 headless Chrome 验证两帧换帧，未知关键块/坏图集/内嵌损坏必须被构建拦截；
- 历史审计：`node gallery/tools/audit-coverage.mjs --check` 按锁定基线 UID 核对 1,751 条历史记录 + 完整清单新增 UID，保留原有逐条理由/来源/哈希校验；漏基线、伪造新增、不可播新增都会失败；
- 总验收：`node work/gallery-test.mjs` 回归同一批不变量（含 `file://` 与 HTTP 子路径下的斜俯视筛选/详情交互）。

新增视角时，在 `gallery/lib/model.mjs` 的 `PERSPECTIVES` / `PERSPECTIVE_CN` 加机器值与中文标签，并在注册表、构建和门禁里接线；视角与风格正交，不并入 `style:` 变体组。

## 动画媒体与内嵌预览

`gallery/media/<project>/*.png` 是按来源拆分发布的横向帧条 PNG，配套 `gallery/sources/media-<project>.json`
记录固定 commit、完整许可正文/署名、源文件 SHA256、帧数/fps/时长/逐帧哈希。页面只引用相对 URL：
`file://` 双击和 GitHub Pages 项目子路径（`/code-fx/gallery/index.html`）都能直接加载；`work/gallery-test.mjs`
两种环境都实测。图像按需加载，最后一张卡片/详情释放后图集缓存立即回收，不会随滚动无限增长。

**内嵌 8 条**：原 Codex 代表预览（fireball 等 8 条）仍以 data URL 内嵌在单文件 HTML 中，把
`gallery/index.html` 单独复制到空目录后逐条可播放；新增 130 条 Codex 与其余来源继续使用相对路径媒体。

复验（只读重烘焙并逐字节比对）：

```bash
node gallery/tools/bake-codex-media.mjs --check --checkout work/reference
node gallery/tools/bake-canvas-confetti.mjs --check --checkout work/reference
node gallery/tools/bake-pixelbolt-native.mjs --check --checkout work/reference
node gallery/tools/bake-beanfx-native.mjs --check --checkout work/reference
python gallery/tools/bake-gif-previews.py --check --checkout work/reference
node gallery/test/media-sources.test.mjs --checkout work/reference
node gallery/test/canvas-confetti.test.mjs --checkout work/reference
node gallery/test/codex-media.test.mjs
node gallery/test/pixelbolt-native.test.mjs --checkout work/reference
node gallery/test/beanfx-native.test.mjs --checkout work/reference
node gallery/tools/bake-codex-previews.mjs --check --checkout work/reference/pixel-vfx-codex
```

## 已知限制

- 一次性特效播完会保留最后一帧约 0.7s 再自动重播（关闭自动重播后停住，点击卡片可重播）。
- 画廊统一以 30fps 推进；极快的效果按自身 fps/时长正确计时，但采样帧率受此上限影响。
- 全局换色只对声明支持 palette 的条目生效；固定配色条目在详情里标注「换色 不支持」。
- Jeff FX 为原生帧播放：`job.frame(f)` 按需逐帧渲染，缩略图只在帧号变化时重绘。
- Pixel VFX Codex 原 8 条内嵌、其余 130 条外置；Pixelbolt 76/76、SpriteFX 34/34、BeanFX 5/8、
  Canvas Confetti 10/10、OGL 8/8、Proton 36/36、Three 43/46、SPE 14/14、Lottie 8/8、Particle Editor 20/20 已接；
  PixelForge 244 条复用 pixelfx 规范条目。剩余 651 条官方链接 + 178 条仅索引，每条原因与核查证据在
  `coverage/animation-coverage.json` / `coverage/reasons.json`。
- 短一次性特效的离线图集延迟加载时，卡片/详情在媒体就绪前不推进计时、不标记结束；图集到达后从 0 正常播放。
  该行为由 HTTP 子路径的 `pixelbolt:slash-hit`（0.486s，图集延迟 2s）回归测试覆盖。
- OGL `mouse-flowmap` 水纹与 `wireframe-shader` 山羊模型、Proton `testDestroy` 浏览器图标没有可核实的上游素材
  许可；已用 `gallery/tools/generated-assets.mjs` 生成的 CC0 水纹/球体/图标在内存中替换后烘焙，原始素材未发布；
  作者/来源/许可已随媒体索引、NOTICE 与 HTML 许可区展示。Three `webgl_postprocessing_3dlut` 与
  `webgl_lensflares` 因 CC BY-NC 素材/静态画面保留 blocked。
- 动画图集按需加载；首屏只请求当前可见卡片的图集（HTTP 子路径实测会随视口变化，见测试证据）。
- 390px 窄屏下斜俯视详情按可用宽度显示（设计画布 320×180 最近邻缩放），不再出现画布裁切/横向滚动；桌面仍取整数倍（验收 2×=640×360）。
- 外部链接不会自动加载，只有用户点击才会打开。
- Canvas Confetti `paths` 图标的 CC BY 3.0 署名见 `NOTICE.md` 与媒体索引；如后续无法核实署名，可撤下该图集并保留官方入口。
- 斜俯视场景固定 320×180 设计分辨率：卡片用 1× 设计画布 + CSS `pixelated`；详情按可用空间取 1–3 倍整数最近邻放大（默认 1680×1400 验收视口断言 640×360 = 2×），不支持非整数缩放。
- 斜俯视样板的横版原版播放器（`createReferencePlayer` / `work/oblique/samples/lib/refplayer.mjs`，依赖 `runtime/player.js`）只服务 `work/oblique/samples/preview.html` 与独立测试；画廊卡片/详情只调用样板的 `frameAt`，不触发该播放器的动态 import，横版原版统一通过详情「打开横版原版 →」跳到画廊里的横版条目。

## 验收

```bash
node work/gallery-test.mjs
```

测试从当前仓库推导路径、自动启动 headless Chrome（可用 `CHROME_PATH` 覆盖）、以 `file://` 离线运行，
并用本地静态服务器模拟 GitHub Pages 项目子路径；覆盖清单一致性、覆盖账本 1,751 基线 UID + 23 条 `additions`
唯一结论、3f2 交付门禁与故意漏登记用例、媒体索引/
文件/帧哈希/许可、原 8 条单文件内嵌预览（复制到空目录逐条播放）、目录覆盖、ID 唯一、旧像素特效保留与逐帧
变化、来源/风格/视角/预览方式筛选与搜索（含 `reuse` 与 `斜俯视`）、详情/换色/seed/暂停/重播、
斜俯视卡片真实换帧与详情八方向/暂停/重播/拖轴、Jeff 31 项与代表条目真实帧、
Codex/新增来源离线帧、卡片与详情按真实源帧换帧、复用条目播放、慢加载状态、缺媒体持续提示与回退、共享/离屏/
关闭/加载中销毁的图集缓存计数与重载、同技能并排的共用时间轴与各自收尾、WebGL2 上下文上限与释放、
WebGL2 不可用降级、首屏按需请求媒体、无第三方请求与无 JS 异常；截图、`results.json` 与 HTTP 子路径证据
写入 `work/tmp/gallery-test/`。
