# gallery/vendor —— 离线烘焙用的固定第三方 ECMAScript 模块

这里存放 three.js 官方 examples 在运行时通过 import map 从 jsDelivr CDN 引入的第三方模块的**固定副本**。
烘焙脚本 `gallery/tools/bake-three-media.mjs` 的本地 node:http 服务器把示例页 import map 里的 CDN URL
重写为下面的本地 `/vendor/...` 路径后再加载页面（headless Chrome 同时用
`--host-resolver-rules=MAP * ~NOTFOUND` 阻断一切外部域名），因此烘焙过程**不联网**，产物可重复。

发布物只有 `gallery/media/three/*.png` 预渲染帧；本目录的模块只用于本地烘焙，不进入画廊运行时
（`gallery/build.mjs` 不打包它们）。

| 目录 | npm 包 | 版本 | 许可 | 上游仓库 |
|---|---|---|---|---|
| `postprocessing-6.39.1/` | `postprocessing` | 6.39.1 | Zlib（见 `LICENSE.md`） | https://github.com/pmndrs/postprocessing |
| `three-good-godrays-0.12.0/` | `three-good-godrays` | 0.12.0 | Zlib（见 `LICENSE`） | https://github.com/ameobea/three-good-godrays |

每个目录的 `README.md` 记录文件清单、SHA256 与获取方式；`package.json` 保留 npm 原始版本元数据；
许可全文随包保留（Zlib 允许再分发，要求保留版权与许可声明）。文件**未做任何修改**，仅带 `build/` 下
示例 import map 实际引用的那个 build 文件（不是 `postprocessing.js` 的 UMD/CJS 构建——示例 import map
引用的是 `build/index.js` 这个 ESM 入口）。仓库根 `.gitattributes` 对本目录使用 `-text`，确保 Windows
`core.autocrlf=true` 的检出也保持原始 LF 字节与索引中的 SHA256。

取得方式（本次不联网，直接复制自预先下载的 npm tarball）：

- `work/tmp/npm/post/package/` ← `postprocessing-6.39.1.tgz`
- `work/tmp/npm/goodrays/package/` ← `three-good-godrays-0.12.0.tgz`

`gallery/tools/bake-three-media.mjs --check` 与 `gallery/test/three-media.test.mjs` 会重新计算这些文件的
SHA256 并与 `gallery/sources/media-three.json` 里的记录比对。