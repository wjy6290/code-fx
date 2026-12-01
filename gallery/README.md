# gallery —— 单文件像素特效画廊

构建产物是 `index.html`：**一个自包含 HTML（约 1.2 MB）**，内联了 pixelfx core 与全部特效的源码，双击即可打开，
不需要服务器、不需要联网。滚动到哪张卡片才创建帧缓冲并播放，离开视口释放；整体 30fps 上限。

## 重新构建

```bash
cd gallery
npm install            # 只装 esbuild（devDependency）
node build.mjs         # -> index.html + manifest.json
node build.mjs --no-minify   # 调试用：不压缩，报错栈可读
```

构建流程：

1. 扫描 `work/pixelfx-sandbox/src/fx/**`（= 上游 244 个 + `fx/` 覆盖进来的自研特效）；
2. 逐个 `import()` 读 `meta`，派生通用标签（分类 / 模拟型·纯函数 / 循环 / act / 角色 / 来源）；
3. 生成一个入口文件，把 core 和每个特效模块 `import` 进来并挂到 `window.__PIXELFX__`；
4. esbuild 打成 IIFE（minify）→ 与 `app.js`、`template.html` 一起内联成单文件；
5. 同时写 `manifest.json`（全部特效的元数据，给脚本/差异对比用，页面本身不依赖它）。

## 新增一个特效

```bash
# 1) 写特效：fx/<分类>/<名字>.js（遵守 pixelfx 的 meta 契约，见 references/pixelfx/docs/AUTHORING.md）
# 2) 覆盖进沙箱（也可手动复制）
node tools/setup.mjs
# 3) 重建画廊
cd gallery && node build.mjs
```

它会自动出现在列表里；**标签不用手工维护**：

- 通用标签由构建脚本从 `meta` 派生（分类、`create`/`draw`、`loop`、`act`、`actor`、来源）；
- 内容标签直接取 `meta.tags` —— 所以给新特效写好 `meta.tags`，搜索/筛选立刻可用。

## 交互

| 操作 | 效果 |
|---|---|
| 搜索框（按 `/` 聚焦） | 匹配 id / 名称 / 描述 / 标签 |
| 标签 chip | 同组 OR、跨组 AND，实时缩小范围 |
| 点击卡片 | 打开详情：大图播放、完整 meta、全部标签、重播、改 seed |
| `Esc` | 关闭详情 / 失焦搜索框 |
| 顶部下拉 | 全局换色（6 套 palette）、显示倍率 1x–4x |
| 复选框 | 替身角色（`meta.actor` 的特效）、自动重播 |
| 暂停 | 停掉所有卡片的推进（已渲染的最后一帧保留） |

## 已知限制

- 一次性特效播完会**保留最后一帧** 0.7s 再自动重播；关闭「自动重播」后停在最后一帧（点击卡片可重播）。
- 循环特效按 `meta.fps` 的时间尺度播放；画廊统一 30fps 渲染，极快的效果（60fps）会略微降低帧率但时长正确。
- 全局换色只覆盖 `palette` 选项；个别特效内部还有自己的 ramp（如天气的 grass、烟的 SMOKE_RAMP），不会跟着换。
- 浏览器需支持 ES2020（现代 Chrome/Edge/Firefox/Safari 均可）。
