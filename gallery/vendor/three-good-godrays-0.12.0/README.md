# three-good-godrays 0.12.0（固定本地副本，未修改）

- npm 包：`three-good-godrays@0.12.0`
- 许可：Zlib（Copyright © 2022 Casey Primozic，改编自 https://github.com/N8python/goodGodRays，全文见 `LICENSE`）
- 上游：https://github.com/ameobea/three-good-godrays
- 来源：`https://cdn.jsdelivr.net/npm/three-good-godrays@0.12.0/build/three-good-godrays.esm.js`
  （three.js `examples/webgl_postprocessing_godrays.html` 的 import map 实际引用）
- 本地获取：`work/tmp/npm/goodrays/package/`（预先下载的 `three-good-godrays-0.12.0.tgz`，未联网）

文件与 SHA256：

| 文件 | 字节 | SHA256 |
|---|---|---|
| `build/three-good-godrays.esm.js` | 39081 | `610536cdfbf7ecf60953f8d2c76559104c0e45fe052ee5f4e635dc78d4bc1ab7` |
| `LICENSE` | 955 | `0bd2424efc74db216c49ac37cde475856a36a9e0911762cc41b6bf238340de40` |
| `package.json` | 2271 | `1aae17c3951072ddf7f432a7afbb39d14fa501aa442240ae96aea3426197e5ad` |

烘焙时该文件由本地静态服务器挂在 `/vendor/three-good-godrays-0.12.0/build/three-good-godrays.esm.js`，
示例页 import map 的 jsDelivr URL 被改写为该本地路径（`"goodrays"` 一项）。文件字节与 npm 发布物一致，
没有重新打包或改写。该模块以裸模块名 `three` / `postprocessing` 导入，由同一 import map 解析到本地检出
与上面的 `postprocessing-6.39.1`。