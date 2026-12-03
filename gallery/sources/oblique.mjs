// 固定镜头 2D 斜俯视像素样板的画廊注册表（perspective = "oblique"）。
//
// 源文件：work/oblique/samples/fx/*.mjs（任务 23 的正式样板，每个样板导出 id/name/duration/frameAt/...）。
// 场景播放器：work/oblique/scene/index.mjs（任务 22 的正式场景：project / resolveAnchor / 排序 / 前后层 /
// 整数像素绘制；画廊逐帧调用 buildPlan + renderPlan，不另写一套场景）。
//
// 本文件只登记「源文件 → 稳定 UID + 分类 + 标签」；名称、时长、横版原版关联等派生于样板导出，
// 由 gallery/build.mjs 校验与实际样板一致（不一致时构建失败）。新增斜俯视样板时：
//   1. 在 work/oblique/samples/fx/ 增加样板（实现共同接口）；
//   2. 在 work/oblique/samples/index.mjs 的 samples 数组注册；
//   3. 在本文件 entries 增加一条（UID 固定为 `code-fx:oblique/<sampleId>`）。
// 漏掉第 3 步时 gallery/build.mjs 与 gallery/test/effect-coverage.test.mjs 都会失败。

export const REGISTRY_PATH = "gallery/sources/oblique.mjs";
export const SAMPLES_MODULE = "work/oblique/samples/index.mjs";
export const SCENE_MODULE = "work/oblique/scene/index.mjs";
export const SOURCE_DIR = "work/oblique/samples/fx";
export const SAMPLE_EXTENSION = ".mjs";
export const UID_PREFIX = "code-fx:oblique/";
export const PERSPECTIVE = "oblique";

/** 稳定 UID：`code-fx:oblique/<sampleId>`（sampleId 来自样板模块的 `export const id`）。 */
export const obliqueUid = (sampleId) => UID_PREFIX + sampleId;

/**
 * 画廊条目注册。字段：
 *   sampleId  样板模块 id（= work/oblique/samples/fx/<sampleId>.mjs）
 *   category  画廊分类（沿用 pixelfx 分类名，便于与横版原版同分类组合筛选）
 *   tags      内容标签（机器可读；视角标签由 perspective 单独生成，不在这里重复）
 *   aliases   搜索别名（中文「斜俯视」必须能搜到，便于用户发现视角样例）
 */
export const entries = Object.freeze([
  Object.freeze({
    sampleId: "heal-aoe",
    category: "holy",
    tags: Object.freeze(["oblique", "fixed-camera", "pixel", "heal", "aoe", "ground"]),
    aliases: Object.freeze(["斜俯视", "固定镜头斜俯视", "oblique", "heal aoe"]),
  }),
  Object.freeze({
    sampleId: "fireball-throw",
    category: "moves",
    tags: Object.freeze(["oblique", "fixed-camera", "pixel", "fire", "projectile", "throw"]),
    aliases: Object.freeze(["斜俯视", "固定镜头斜俯视", "oblique", "fireball throw"]),
  }),
  Object.freeze({
    sampleId: "afterimage-recall",
    category: "melee",
    tags: Object.freeze(["oblique", "fixed-camera", "pixel", "melee", "slash", "afterimage"]),
    aliases: Object.freeze(["斜俯视", "固定镜头斜俯视", "oblique", "afterimage recall"]),
  }),
]);

export const sampleIds = Object.freeze(entries.map((entry) => entry.sampleId));
export const bySampleId = new Map(entries.map((entry) => [entry.sampleId, entry]));
export const uids = Object.freeze(entries.map((entry) => obliqueUid(entry.sampleId)));

export default entries;
