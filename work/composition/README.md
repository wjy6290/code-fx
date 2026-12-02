# work/composition —— 特效构成研究与重组验证（可复现资产）

本目录是 [`docs/10-effect-composition.md`](../../docs/10-effect-composition.md) 的全部原始数据、扫描脚本、数据校验与重组样例。
所有结论都能从这里回到源码：`data/assets.json` 的每条资产带项目/特效 ID、上游 commit、仓库内路径、行号证据与证据深度；
`data/projects.json` 是 46 个去重参考项目的处置记录；`data/summary.json` 是按项目/分类/证据深度的机器可读汇总。

## 0. 环境与基线

- Node ≥ 18（本仓库实测 Node v25.8.1），零第三方依赖；Windows PowerShell / bash 均可，命令里用正斜杠兼容。
- Pixelfx 上游固定 commit：`5294518ce7c72e48b6100a744596e0acf57f2826`（`references/pixelfx`，MIT）。
- Jeff-FX-forge 固定 commit：`692db658bed853ffb4258f47852253ffcd51c8a9`。
- 其余参考项目的完整 commit 见 `data/projects.json`；浅克隆都放在被忽略的 `work/reference/<project-id>/`。
- 网络只在重新拉取参考项目时需要；数据校验、样例与联系表全部离线可跑。

## 1. 一次性准备（干净 checkout）

```bash
node tools/setup.mjs                 # references/pixelfx + work/pixelfx-sandbox（含 patches/）
node tools/apply-patches.mjs --check # 补丁完好校验
```

`references/pixelfx` 若由 `tools/setup.mjs` 在**更晚**的上游 main 上重新克隆，特效数量可能大于本文的 244；
本研究的扫描数据与行号都以 `5294518c` 为准，复现时应先固定到该 commit：

```bash
git -C references/pixelfx fetch --depth 1 origin 5294518ce7c72e48b6100a744596e0acf57f2826
git -C references/pixelfx checkout --detach FETCH_HEAD
```

参考项目按需拉取（可选，仅当要重跑逐项目清点时）：

```bash
node tools/fetch-references.mjs --list
node tools/fetch-references.mjs --only jeff-fx-forge pixel-vfx-codex --depth 1
# 其余项目按 data/projects.json 里的 repo/commit 用 git clone/fetch --depth 1 固定到同一 SHA；
# 目录放进 work/reference/<project-id>/（已 gitignore）。
```

## 2. 生成并校验数据

```bash
node work/composition/scan/build-data.mjs          # 合并 4 份调查片段 -> data/{assets,projects,summary}.json
node work/composition/scan/build-data.mjs --check  # 只校验：唯一 ID、必填字段、枚举、commit、证据行号、汇总一致性、46 项目齐全
```

`--check` 还会核对：Pixelfx 244 / Jeff 31 / Pixel VFX Codex 138 的基线、子件 ID 可解析、`pixelfx` 本地 checkout 里
`sourcePath` 与 evidence 行号真实存在。退出码 0 = 通过。比较对 CRLF/LF 不敏感（Windows 上 `core.autocrlf=true`
的 checkout 不会误报）。

数据契约与参考清单交接的对接点在 `data/catalog-handoff.json`：它是盘点会话 `catalog/references.json`（最终检查点
`codex/fx-reference-intake@69f551c`）的派生小快照（47 项目 / 1743 条 effect 的 id、sourcePath、status、commit、
推荐用途，约 281KB）。这样 `--check` 不依赖另一个会话的工作树即可复现。项目级 `enumeration.total` 以交接最终
检查点为准；本研究独立枚举出的不同数字保留在 `byProject[].studyEnumerated` 与项目 `enumeration.notes`，逐项资产
清单（636 条）不受影响。盘点会话发布新检查点后，重新生成并复核：

```bash
node work/composition/scan/extract-catalog-handoff.mjs --commit <新检查点 SHA>
node work/composition/scan/build-data.mjs --check
```

输出表格（报告用）由数据直接生成，避免两处漂移：

```bash
node work/composition/scan/report-tables.mjs            # 全部表
node work/composition/scan/report-tables.mjs projects   # 单组：projects|categories|depth|moves|jeff|unverified
```

## 3. 重组样例（pixelfx:moves/fireball-throw）

```bash
node work/composition/demo/verify.mjs              # 26 条断言 + 联系表（写到 work/tmp/composition/）
node work/composition/demo/verify.mjs --no-sheets  # 只跑断言（CI 友好）
```

样例文件：

| 文件 | 作用 |
|---|---|
| `demo/arrangements.mjs` | 上游 `moves/fireball-throw` 原样导入（`original`）、上游 chain 字面量的观察副本（`originalMirror`）、改版编排（`adapted`）、只换 act 的反例（`adaptedNaive`）、最小可复用编排数据（`ARRANGEMENT_DATA`） |
| `demo/verify.mjs` | 固定步长回放 + 子件仪表化 + 断言 + 联系表渲染；等价于播放器的 `update/draw/composite/seek` 语义（`runtime/player.js`） |
| `work/tmp/composition/*.png` | 原作/改版/反例的联系表、同刻对照图、子件单播图（**不入库**，由 verify 生成） |
| `work/tmp/composition/telemetry.json` | 本次实际观测到的子件创建帧、锚点、种子、尾部帧、断言明细（**不入库**） |

三类改动的入口都在 `arrangements.mjs` 的 `adaptedCues` / `adaptedAct`；断言在 `verify.mjs` 里逐条对应。
详细结论与实测数字见 `docs/10-effect-composition.md` §7。

## 4. 目录

```
work/composition/
├─ schema/CONTRACT.md     # 数据契约（字段/枚举/分工/证据标准）
├─ scan/
│  ├─ scan-pixelfx.mjs    # Pixelfx 244 条静态扫描 + 数据生成/校验
│  ├─ scan-jeff.mjs       # Jeff-FX-forge 31 条枚举 + 数据校验
│  ├─ scan-refs-pixel.mjs # 像素类参考项目枚举/校验
│  ├─ scan-refs-other.mjs # 其余 36 个参考项目记录校验
│  ├─ extract-catalog-handoff.mjs # 从盘点 catalog 生成 data/catalog-handoff.json 派生快照
│  ├─ build-data.mjs      # 合并 + 全量校验 + summary.json
│  ├─ report-tables.mjs   # 从合并数据生成报告表格
│  └─ notes-*.md          # 各次调查的命令、实测输出摘要、未核实项
├─ data/
│  ├─ *-assets.json       # 调查片段（每条资产含 commit/路径/行号/分类/深度）
│  ├─ *-project(s).json   # 调查片段（项目处置记录）
│  ├─ catalog-handoff.json# 交接检查点派生快照（对齐 ID/commit/sourcePath 用）
│  ├─ assets.json         # 合并后的逐条资产清单（唯一 ID）
│  ├─ projects.json       # 合并后的 46 个项目处置记录
│  └─ summary.json        # 按项目/分类/深度/风格的统计 + 未核实清单 + 校验警告
└─ demo/                  # 重组样例（见上）
```

## 5. 证据深度

- `source`：逐条读源码并给出行号，易误判项人工复核；
- `batch`：全量脚本枚举 + 抽样人工复核（`evidence.note` 标明哪些是批量、哪些人工）；
- `sample`：只见清单/官方预览/目录，未能逐项读源码或运行。

`data/summary.json` 的 `byDepth` / `byCategory` / `byProject` 就是报告里的统计口径；`unverifiedAssets` / `unverifiedProjects`
是仍待核实的条目/项目。