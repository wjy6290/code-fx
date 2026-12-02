# work/composition —— 特效构成研究与重组验证（可复现资产）

本目录是 [`docs/10-effect-composition.md`](../../docs/10-effect-composition.md) 的全部原始数据、扫描脚本、目录对齐映射/证据、数据校验与重组样例。
所有结论都能从这里回到源码：`data/assets.json` 的每条资产带项目/特效 ID、上游 commit、仓库内路径、行号证据与证据深度；
`data/catalog-mapping.json` 的每条目录映射带固定 SHA 的源码证据（入口/preset/注册键/JSON 键/文件内片段）；
`data/projects.json` 是 46 个去重参考项目的处置记录；`data/summary.json` 是按项目/分类/证据深度/目录唯一键的机器可读汇总。

## 0. 环境与基线

- Node ≥ 18（本仓库实测 Node v25.8.1），零第三方依赖；Windows PowerShell / bash 均可。
- Pixelfx 上游固定 commit：`5294518ce7c72e48b6100a744596e0acf57f2826`（`references/pixelfx`，MIT）。
- Jeff-FX-forge 固定 commit：`692db658bed853ffb4258f47852253ffcd51c8a9`。
- 参考目录交接：`codex/fx-reference-intake` @ **`2e403492cad79701eda908e253c237e26f9fbb94`**（03 会话最终已发布/确认的 SHA）；`catalog/references.json` 47 项目 / 1743 条，SHA-256 `3dc12ab8e1ee368d7d1097b7b7d097d0f6e02bec30ef09e7a86a7d8bab9e6ef7`。
- 其余参考项目的完整 commit 见 `data/projects.json`；浅克隆放在被忽略的 `work/reference/<project-id>/`。
- 网络只在重新拉取参考项目时需要；目录快照、数据校验、样例与联系表全部离线可跑。

## 1. 一次性准备（干净 checkout）

```bash
node tools/setup.mjs                 # references/pixelfx + work/pixelfx-sandbox（含 patches/）
node tools/apply-patches.mjs --check # 补丁完好校验
```

`references/pixelfx` 若由 `tools/setup.mjs` 在**更晚**的上游 main 上重新克隆，特效数量/行号可能漂移；本研究的扫描数据与行号以
`5294518c` 为准，复现时应先固定到该 commit：

```bash
git -C references/pixelfx fetch --depth 1 origin 5294518ce7c72e48b6100a744596e0acf57f2826
git -C references/pixelfx checkout --detach FETCH_HEAD
```

参考项目按需拉取（可选，仅当要重跑逐项目清点/映射证据校验）：

```bash
node tools/fetch-references.mjs --list
node tools/fetch-references.mjs --only jeff-fx-forge pixel-vfx-codex --depth 1
# 其余项目按 data/projects.json 里的 repo/commit 用 git clone/fetch --depth 1 固定到同一 SHA；
# 目录放进 work/reference/<project-id>/（已 gitignore）。
```

## 2. 目录交接快照（03 最终 SHA，显式输入）

```bash
node work/composition/scan/export-catalog-snapshot.mjs \
  --commit 2e403492cad79701eda908e253c237e26f9fbb94 \
  --out work/tmp/composition/catalog-verified.json
node work/composition/scan/extract-catalog-handoff.mjs \
  --catalog work/tmp/composition/catalog-verified.json \
  --commit 2e403492cad79701eda908e253c237e26f9fbb94
```

`export-catalog-snapshot.mjs` 从主仓库的 Git 对象读取 `catalog/references.json`，打印字节数/JSON 计数/SHA-256；
`extract-catalog-handoff.mjs` 生成跟踪快照 `data/catalog-handoff.json`（47 项目 / 1743 条的 id/status/commit/effects/sourcePath）。
所有校验脚本只读这份**已跟踪**快照，不搜索忽略目录或活动工作树文件。

## 3. 目录映射与证据（幂等）

```bash
node work/composition/scan/build-catalog-mapping.mjs --catalog work/tmp/composition/catalog-verified.json
node work/composition/scan/enrich-catalog-mapping.mjs     # 为每条映射补固定 SHA 的源码证据；--check 可校验
node work/composition/scan/apply-catalog-mapping.mjs      # 采用目录 ID / 记录 catalogEffectIds 到片段
node work/composition/scan/align-project-records.mjs      # 项目 status/enumeration 对齐交接目录
```

- `data/catalog-mapping.json`：119 条映射（57 条一对一采用目录 ID、40 条多对一保留研究粒度、5 条共享/跨文件人工确证、17 条目录外研究条目）；
  102 条非 research-extra 映射全部 `verified`，共 193 条 `evidence[]`（`path/commit/lines`，单行 JSON/节点图附 `jsonPath`，另有 `identifier`）。
- `unitemized` 按目录唯一键计算：`有效键 = 已证实匹配唯一键 + 目录未逐项`（1496 = 590 + 906）；PixelForge 的 244 条 duplicate 单独扣减；
  17 条目录外研究条目不计 matched、也不扣减目录缺口。

## 4. 生成并校验数据

```bash
node work/composition/scan/build-data.mjs          # 合并 4 份调查片段 -> data/{assets,projects,summary}.json
node work/composition/scan/build-data.mjs --check  # 只校验：唯一 ID/字段/证据/映射/唯一键对账/汇总一致性
```

`--check` 还会核对：Pixelfx 244 / Jeff 31 / Pixel VFX Codex 138 的基线、子件 ID 可解析、每条映射的固定 SHA 证据齐全、
`matchedUnique + catalogNotItemized === catalogValid`、研究额外项/重复再分发单列。退出码 0 = 通过。

输出表格（报告用）由数据直接生成：

```bash
node work/composition/scan/report-tables.mjs            # 全部表
node work/composition/scan/report-tables.mjs projects   # 单组：projects|sections|categories|moves|jeff|alignment|unverified
```

## 5. 重组样例（pixelfx:moves/fireball-throw）

```bash
node work/composition/demo/verify.mjs              # 28/28 断言 + 联系表（写到 work/tmp/composition/）
node work/composition/demo/verify.mjs --no-sheets  # 28/28 断言，不写 PNG（两种模式断言清单/数量/hash 一致）
```

样例文件：

| 文件 | 作用 |
|---|---|
| `demo/arrangements.mjs` | 上游 `moves/fireball-throw` 原样导入（`original`）、上游 chain 字面量观察副本（`originalMirror`）、改版编排（`adapted`）、只换 act 的反例（`adaptedNaive`）、最小编排数据（`ARRANGEMENT_DATA`） |
| `demo/verify.mjs` | 固定步长回放 + 子件仪表化 + 28 条断言 + 同一 30fps 帧网格的 compare-keyframes |
| `work/tmp/composition/*.png` | 原作/改版/反例联系表、同刻对照图、子件单播图（**不入库**） |
| `work/tmp/composition/telemetry.json` | 实际观测（子件创建帧/锚点/seed/尾部帧、compare 网格真实帧/时间、28 条断言清单与 hash、产物路径） |

三类改动的入口都在 `arrangements.mjs` 的 `adaptedCues` / `adaptedAct`；断言在 `verify.mjs` 里逐条对应。
详细结论与实测数字见 `docs/10-effect-composition.md` §6。

## 6. 目录

```
work/composition/
├─ schema/CONTRACT.md     # 数据契约（分类/字段/目录对齐/证据标准/分工）
├─ scan/
│  ├─ scan-pixelfx.mjs    # Pixelfx 244 条静态+阶段扫描 + 数据生成/校验
│  ├─ scan-jeff.mjs       # Jeff-FX-forge 31 条枚举 + 运行验证
│  ├─ scan-refs-pixel.mjs # 像素类参考项目枚举/校验
│  ├─ scan-refs-other.mjs # 其余 36 个参考项目记录校验（--strict）
│  ├─ export-catalog-snapshot.mjs # 从固定 Git 对象导出 03 目录快照
│  ├─ extract-catalog-handoff.mjs # 生成跟踪的 data/catalog-handoff.json
│  ├─ build-catalog-mapping.mjs   # 生成/重建 catalog-mapping.json
│  ├─ enrich-catalog-mapping.mjs  # 为映射补固定 SHA 源码证据（--check）
│  ├─ apply-catalog-mapping.mjs   # 把映射应用到资产片段（--check，幂等）
│  ├─ align-project-records.mjs   # 项目记录对齐交接目录（--check）
│  ├─ build-data.mjs      # 合并 + 全量校验 + summary.json
│  ├─ report-tables.mjs   # 从合并数据生成报告表格
│  └─ notes-*.md          # 各次调查/返工的命令、实测输出、复核表、未核实项
├─ data/
│  ├─ *-assets.json       # 调查片段（每条资产含 commit/路径/行号/分类/深度/catalogMapping）
│  ├─ *-project(s).json   # 调查片段（项目处置记录）
│  ├─ catalog-handoff.json# 03 最终目录派生快照（固定 SHA）
│  ├─ catalog-mapping.json# 119 条目录映射 + 固定 SHA 源码证据
│  ├─ assets.json         # 合并后的逐条资产清单（唯一 ID）
│  ├─ projects.json       # 合并后的 46 个项目处置记录
│  └─ summary.json        # 分类/深度/目录唯一键对账/待核实/研究额外/未逐项
└─ demo/                  # 重组样例
```

## 7. 证据深度

- `source`：逐条读源码并给出行号，易误判项人工复核；
- `batch`：全量脚本枚举 + 抽样人工复核（`evidence.note` 标明批量/人工）；
- `sample`：只见清单/官方预览/目录，未能逐项读源码或运行。

`data/summary.json` 的 `byCategory` / `byDepth` / `byProject` / `alignment` / `catalogGaps` 是报告统计口径；
`unverifiedAssets`、`alignment.researchExtrasList`、`alignment.unverifiedMappings` 分别是待核实资产、目录外研究条目、映射待核实项。
