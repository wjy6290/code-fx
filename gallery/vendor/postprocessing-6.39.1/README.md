# postprocessing 6.39.1（固定本地副本，未修改）

- npm 包：`postprocessing@6.39.1`
- 许可：Zlib（Copyright © 2015 Raoul van Rüschen，全文见 `LICENSE.md`）
- 上游：https://github.com/pmndrs/postprocessing
- 来源：`https://cdn.jsdelivr.net/npm/postprocessing@6.39.1/build/index.js`（three.js
  `examples/webgl_postprocessing_godrays.html` 的 import map 实际引用的入口）
- 本地获取：`work/tmp/npm/post/package/`（预先下载的 `postprocessing-6.39.1.tgz`，未联网）

文件与 SHA256：

| 文件 | 字节 | SHA256 |
|---|---|---|
| `build/index.js` | 633319 | `e60a269a663f9cf4dcf8848a6571782dd9494ca7e84d6331c987cb4a984b3f9d` |
| `LICENSE.md` | 858 | `b7650918449bd5fb011ce30ce0e5bcda27aa9639db1fb3aef8c67c32945237f2` |
| `package.json` | 3405 | `38bfcd18bec61df67f4e6571e3566811e3de1bd41e6a77295416a8c938ae68c3` |

烘焙时该文件由本地静态服务器挂在 `/vendor/postprocessing-6.39.1/build/index.js`，示例页 import map 的
jsDelivr URL 被改写为该本地路径（`examples/webgl_postprocessing_godrays.html` 里 `"postprocessing"` 一项）。
文件字节与 npm 发布物一致，没有重新打包或改写。