# 07 · 代码特效参考项目清单（GitHub，2026-12）

> 用途：给「像素 / 卡通 / 写实」三条风格线提供开源参考。
> 数据：GitHub REST API 实测（2026-12-02），星数会随时间变化；许可以仓库为准。
> 相关性：★★★ = 直接可借鉴或对标；★★ = 技术/美术参考；★ = 边缘相关。
> 清单覆盖本次调研提到的**全部**项目；源码**不入库**，需要时用 §9 的工具按需拉取到 `work/reference/`。

## 1. 像素风 / 代码驱动 VFX（我们的主赛道）

| 项目 | ★ | 许可 | 看什么 |
|---|---|---|---|
| [patch-gg/pixelfx](https://github.com/patch-gg/pixelfx) | 10,357 | MIT | **我们的上游**：244 个代码特效 + 2.6k 行内核 + 工具链（联系表/check/精灵表） |
| [Ttanasart-pt/Pixel-Composer](https://github.com/Ttanasart-pt/Pixel-Composer) | 1,463 | MIT | Node 版像素 VFX 编辑器：节点式编辑、导出——未来做「特效工作台」的参考形态 |
| [jeffstudio-dev/Jeff-FX-forge](https://github.com/jeffstudio-dev/Jeff-FX-forge) | 103 | MIT | **武侠风 31 个纯 JS 像素战斗特效**，气质最接近「万剑归宗」方向，可对照招式编排 |
| [888wing/pixel-vfx-codex](https://github.com/888wing/pixel-vfx-codex) | 7 | NOASSERTION | 138 个像素 VFX：64 游戏特效 + 28 原创终极技 + 10 范围法术（分类/规模参考） |
| [HoangLong256/spritefx](https://github.com/HoangLong256/spritefx) | 28 | MIT | JSON 规格 → 精灵表，带 pixel-art 规则审查（AI 生产 + 导出管线参考） |
| [baenv/beanfx](https://github.com/baenv/beanfx) | 82 | MIT | Claude Code 插件：一句话/参考图生成像素 VFX（AI 批量生产流程） |
| [Suturobery/pixelforge-ai](https://github.com/Suturobery/pixelforge-ai) | 10 | AGPL-3.0 | 本地优先像素工作室 + 244 个 pixelfx 特效 + MCP（注意 AGPL） |
| [winkidney/pixel-art-water-vfx-demo](https://github.com/winkidney/pixel-art-water-vfx-demo) | 94 | — | Godot 4 像素水特效 demo（引擎侧落地参考） |
| [skulitom/Pixelbolt](https://github.com/skulitom/Pixelbolt) | 155 | MIT | JSON recipe → PNG/APNG/图集（导出工具链参考） |
| [elringus/sprite-glow](https://github.com/elringus/sprite-glow) | 2,420 | MIT | HDR outline 精灵发光（Unity shader，发光/卡通边缘参考） |

## 2. 2D 卡通 / 粒子（Canvas2D / WebGL 2D）

| 项目 | ★ | 许可 | 看什么 |
|---|---|---|---|
| [pixijs/pixijs](https://github.com/pixijs/pixijs) | 48,970 | MIT | 2D WebGL 渲染引擎，粒子/滤镜生态成熟（卡通线技术底座候选） |
| [phaserjs/phaser](https://github.com/phaserjs/phaser) | 40,842 | MIT | HTML5 游戏框架，粒子发射器与特效配置思路 |
| [tsparticles/tsparticles](https://github.com/tsparticles/tsparticles) | 9,144 | MIT | 高度可配置的 Web 粒子（烟花/彩带），配置化设计参考 |
| [catdad/canvas-confetti](https://github.com/catdad/canvas-confetti) | 12,875 | ISC | 高性能 Canvas 粒子（小而精的工程范本） |
| [drawcall/Proton](https://github.com/drawcall/Proton) | 2,596 | MIT | 轻量 JS 粒子动画库（API 设计参考） |
| [vaneenige/phenomenon](https://github.com/vaneenige/phenomenon) | 1,847 | MIT | 2kB 低级 WebGL 粒子 API |
| [pixijs/filters](https://github.com/pixijs/filters) | 1,165 | MIT | PixiJS 滤镜集合（发光/模糊/置换，风格化常用） |
| [pixijs-userland/particle-emitter](https://github.com/pixijs-userland/particle-emitter) | 854 | MIT | PixiJS 粒子系统 |

## 3. 3D / 写实 / Web 渲染（写实线搁置中，先收藏）

| 项目 | ★ | 许可 | 看什么 |
|---|---|---|---|
| [mrdoob/three.js](https://github.com/mrdoob/three.js) | 119,988 | MIT | Web 3D 事实标准（写实线技术底座） |
| [BabylonJS/Babylon.js](https://github.com/BabylonJS/Babylon.js) | 26,560 | Apache-2.0 | 完整 3D 引擎，粒子系统/后处理齐备 |
| [playcanvas/engine](https://github.com/playcanvas/engine) | 17,412 | MIT | WebGPU/WebGL2 引擎 |
| [pmndrs/postprocessing](https://github.com/pmndrs/postprocessing) | 3,013 | Zlib | three.js 后处理（Bloom/DOF/色调映射——写实的关键一环） |
| [regl-project/regl](https://github.com/regl-project/regl) | 5,610 | MIT | 函数式 WebGL 封装 |
| [oframe/ogl](https://github.com/oframe/ogl) | 4,773 | — | 极简 WebGL 库 |
| [creativelifeform/three-nebula](https://github.com/creativelifeform/three-nebula) | 1,256 | MIT | three.js 粒子系统引擎 |
| [Alchemist0823/three.quarks](https://github.com/Alchemist0823/three.quarks) | 1,387 | MIT | three.js VFX/粒子引擎 |
| [fand/vfx-js](https://github.com/fand/vfx-js) | 1,210 | MIT | WebGL 特效封装 |
| [squarefeet/ShaderParticleEngine](https://github.com/squarefeet/ShaderParticleEngine) | 868 | MIT | GLSL 粒子引擎 |

## 4. 特效编辑器 / 工具链

| 项目 | ★ | 许可 | 看什么 |
|---|---|---|---|
| [effekseer/Effekseer](https://github.com/effekseer/Effekseer) | 2,307 | MIT | 粒子特效编辑器 + 多引擎运行时（Godot/Unity/UE/Web）——「编辑器 + 运行时」产品形态参考 |
| [Ttanasart-pt/Pixel-Composer](https://github.com/Ttanasart-pt/Pixel-Composer) | 1,463 | MIT | 像素 VFX 节点编辑器（同上） |
| [pixijs-userland/particle-emitter-editor](https://github.com/pixijs-userland/particle-emitter-editor) | 75 | MIT | PIXI 粒子编辑器 |
| [koreezgames/phaser3-particle-editor](https://github.com/koreezgames/phaser3-particle-editor) | 175 | MIT | Phaser 粒子编辑器 |

## 5. 卡通角色 / UI 动画管线（做精致卡通时的补充）

| 项目 | ★ | 许可 | 看什么 |
|---|---|---|---|
| [airbnb/lottie-web](https://github.com/airbnb/lottie-web) | 32,751 | MIT | After Effects → JSON → 运行时（UI/图标动效） |
| [EsotericSoftware/spine-runtimes](https://github.com/EsotericSoftware/spine-runtimes) | 5,390 | — | 2D 骨骼动画运行时（角色/特效绑定） |
| [rive-app/rive-flutter](https://github.com/rive-app/rive-flutter) | 1,542 | MIT | Rive 运行时（交互式矢量动画；Web 有 canvas runtime） |
| [rive-app/rive-react](https://github.com/rive-app/rive-react) | 1,197 | MIT | Rive 的 React/Web 运行时 |

## 6. 学习 / 合集 / Unity GPU VFX 参考

| 项目 | ★ | 许可 | 看什么 |
|---|---|---|---|
| [patriciogonzalezvivo/thebookofshaders](https://github.com/patriciogonzalezvivo/thebookofshaders) | 7,088 | — | 着色器入门圣经 |
| [lettier/3d-game-shaders-for-beginners](https://github.com/lettier/3d-game-shaders-for-beginners) | 20,179 | — | SSAO/DOF/光照教学 |
| [terkelg/awesome-creative-coding](https://github.com/terkelg/awesome-creative-coding) | 15,679 | — | 创意编程合集 |
| [keijiro/Skinner](https://github.com/keijiro/Skinner) | 3,595 | MIT | Unity 骨骼特效（GPU 蒙皮 VFX） |
| [keijiro/Kino](https://github.com/keijiro/Kino) | 2,424 | MIT | Unity 后处理特效集 |
| [keijiro/KinoGlitch](https://github.com/keijiro/KinoGlitch) | 2,830 | MIT | Unity 故障风特效 |
| [keijiro/NoiseShader](https://github.com/keijiro/NoiseShader) | 1,384 | MIT | 噪声着色器库 |
| [keijiro/Klak](https://github.com/keijiro/Klak) | 2,010 | MIT | Unity 创意编程库（GPU 粒子/驱动） |
| [QianMo/Awesome-Unity-Shader](https://github.com/QianMo/Awesome-Unity-Shader) | 4,362 | — | Unity shader 合集 |
| [ConfettiFX/The-Forge](https://github.com/ConfettiFX/The-Forge) | 5,869 | Apache-2.0 | 跨平台渲染框架（渲染管线参考） |
| [shader-effects-inc/shaders](https://github.com/shader-effects-inc/shaders) | 6,101 | MIT | 面向 agent 的 shader 集合（相关性待评估） |

## 7. 最值得先读的 5 个

1. **pixelfx**——上游，做法与工具链直接对标（我们已有完整方法论）。
2. **Jeff-FX-forge**——武侠像素战斗特效，气质最接近我们要做的方向，可学招式编排与代码组织。
3. **Pixel-Composer**——编辑器形态；未来若做「特效工作台/批量生产线」优先参考。
4. **pixijs + tsparticles**——2D 卡通风的工程与配置化参考（Canvas2D/WebGL2D 路线）。
5. **three.js + pmndrs/postprocessing**——若将来重启写实线，Bloom/色调映射/后处理直接复用。

## 8. 许可提醒

- **MIT / Apache-2.0 / ISC / Zlib**：可安全参考、复用、二次开发（保留版权声明）。
- **GPL / AGPL / NOASSERTION / 无许可证**：**只做思路参考，不要直接拷代码**（AGPL 尤其注意网络分发传染性）。
- 转载/借用美术或代码时，在 [NOTICE.md](../NOTICE.md) 补署名（同 `patches/` 的做法）。

## 9. 怎么按需拉取（不进本仓库）

清单里的项目**一律不入库**，需要参考时再拉取；拉下来放在 `work/reference/`（已 gitignore），用完可删。

**用工具（推荐）**——[`tools/fetch-references.mjs`](../tools/fetch-references.mjs) 内置本清单：

```bash
node tools/fetch-references.mjs --list                          # 看清单（按类别分组）
node tools/fetch-references.mjs --only pixelfx jeff-fx-forge    # 按 key 拉取
node tools/fetch-references.mjs --category pixel                # 按类别：pixel|2d|3d|tools|anim|learn
node tools/fetch-references.mjs --all --depth 1                 # 全量（较大，慎用）
node tools/fetch-references.mjs --only pixi --update            # 更新已拉取的
node tools/fetch-references.mjs --only pixi --proxy http://127.0.0.1:11047   # 网络抖动时
```

**手动**：

```bash
mkdir -p work/reference
git clone --depth 1 https://github.com/<owner>/<repo>.git work/reference/<key>
# 固定版本：git -C work/reference/<key> fetch --depth 1 origin <tag> && git -C work/reference/<key> checkout <tag>
rm -rf work/reference/<key>        # 用完即删
```

注意：
- **不要用 submodule、不要提交参考源码**；仓库只保留「清单 + 拉取工具」。
- 许可：MIT / Apache-2.0 / ISC / Zlib 可安全借鉴代码；GPL / AGPL / NOASSERTION / 无许可**只参考思路**。
- 引用/改编后在 [NOTICE.md](../NOTICE.md) 补署名（同 `patches/` 的做法）。

---

*相关文档：[`06` 资产池扩充可行性](06-effect-asset-expansion.md) · [`02` 平台接入](02-platform-integration.md)*