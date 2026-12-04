// 固定镜头 2D 斜俯视像素样板的画廊注册表（perspective = "oblique"）。
//
// 源文件：work/oblique/samples/fx/*.mjs（任务 23 的正式样板 + 首批 20 个斜俯视改编，每个样板导出
// id/name/duration/frameAt/...）。场景播放器：work/oblique/scene/index.mjs（任务 22 的正式场景：
// project / resolveAnchor / 排序 / 前后层 / screen 层 / 整数像素绘制；画廊逐帧调用 buildPlan + renderPlan，
// 不另写一套场景）。
//
// 本文件只登记「源文件 → 稳定 UID + 分类 + 标签」；名称、时长、loop、横版原版关联等派生于样板导出，
// 由 gallery/build.mjs 校验与实际样板一致（不一致时构建失败）。新增斜俯视样板时：
//   1. 在 work/oblique/samples/fx/ 增加样板（实现共同接口，见 BATCH1-CONTRACT.md）；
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

const OBLIQUE = Object.freeze(["oblique", "fixed-camera", "pixel"]);
const CN_OBLIQUE = Object.freeze(["斜俯视", "固定镜头斜俯视", "oblique"]);

/**
 * 画廊条目注册。字段：
 *   sampleId  样板模块 id（= work/oblique/samples/fx/<sampleId>.mjs）
 *   category  画廊分类（沿用 pixelfx 分类名，便于与横版原版同分类组合筛选）
 *   tags      内容标签（机器可读；视角标签由 perspective 单独生成，不在这里重复）
 *   aliases   搜索别名（中文「斜俯视」必须能搜到，便于用户发现视角样例）
 *
 * 首批（batch-1）20 个空间改编各自对应一条 pixelfx 横版原版（referenceEffectId 派生于样板导出）；
 * transitions/iris 不登记新卡片：它保留原 UID 作为屏幕兼容项，由 work/oblique/scene/iris-compat.* 复验。
 */
export const entries = Object.freeze([
  // ---- 任务 23 既有样板（回归基线，关键词/UID 保持不变）--------------------------------------------
  Object.freeze({
    sampleId: "heal-aoe",
    category: "holy",
    tags: Object.freeze([...OBLIQUE, "heal", "aoe", "ground"]),
    aliases: Object.freeze([...CN_OBLIQUE, "heal aoe"]),
  }),
  Object.freeze({
    sampleId: "fireball-throw",
    category: "moves",
    tags: Object.freeze([...OBLIQUE, "fire", "projectile", "throw"]),
    aliases: Object.freeze([...CN_OBLIQUE, "fireball throw"]),
  }),
  Object.freeze({
    sampleId: "afterimage-recall",
    category: "melee",
    tags: Object.freeze([...OBLIQUE, "melee", "slash", "afterimage"]),
    aliases: Object.freeze([...CN_OBLIQUE, "afterimage recall"]),
  }),

  // ---- batch-1：20 个空间改编（pixelfx 原版 UID 见各样板 referenceEffectId）--------------------------
  Object.freeze({
    sampleId: "arcane-beam",
    category: "arcane",
    tags: Object.freeze([...OBLIQUE, "arcane", "beam", "hand-follow", "loop"]),
    aliases: Object.freeze([...CN_OBLIQUE, "arcane beam", "奥术光束"]),
  }),
  Object.freeze({
    sampleId: "bat",
    category: "critters",
    tags: Object.freeze([...OBLIQUE, "critters", "bat", "flight", "loop"]),
    aliases: Object.freeze([...CN_OBLIQUE, "bat", "蝙蝠"]),
  }),
  Object.freeze({
    sampleId: "big-explosion",
    category: "explosions",
    tags: Object.freeze([...OBLIQUE, "explosion", "debris", "smoke", "ground"]),
    aliases: Object.freeze([...CN_OBLIQUE, "big explosion", "大爆炸"]),
  }),
  Object.freeze({
    sampleId: "campfire",
    category: "fire",
    tags: Object.freeze([...OBLIQUE, "fire", "campfire", "embers", "loop"]),
    aliases: Object.freeze([...CN_OBLIQUE, "campfire", "营火", "篝火"]),
  }),
  Object.freeze({
    sampleId: "divine-shield",
    category: "holy",
    tags: Object.freeze([...OBLIQUE, "holy", "shield", "actor-relative", "loop"]),
    aliases: Object.freeze([...CN_OBLIQUE, "divine shield", "神圣护盾"]),
  }),
  Object.freeze({
    sampleId: "ice-spikes",
    category: "ice",
    tags: Object.freeze([...OBLIQUE, "ice", "spikes", "ground", "shatter"]),
    aliases: Object.freeze([...CN_OBLIQUE, "ice spikes", "冰刺"]),
  }),
  Object.freeze({
    sampleId: "heavy-landing",
    category: "impacts",
    tags: Object.freeze([...OBLIQUE, "impact", "landing", "dust", "jump"]),
    aliases: Object.freeze([...CN_OBLIQUE, "heavy landing", "重落"]),
  }),
  Object.freeze({
    sampleId: "chain-lightning",
    category: "lightning",
    tags: Object.freeze([...OBLIQUE, "lightning", "chain", "multi-target"]),
    aliases: Object.freeze([...CN_OBLIQUE, "chain lightning", "连锁闪电"]),
  }),
  Object.freeze({
    sampleId: "uppercut",
    category: "melee",
    tags: Object.freeze([...OBLIQUE, "melee", "uppercut", "slash", "arc"]),
    aliases: Object.freeze([...CN_OBLIQUE, "uppercut", "上勾拳"]),
  }),
  Object.freeze({
    sampleId: "sword-combo",
    category: "moves",
    tags: Object.freeze([...OBLIQUE, "melee", "combo", "movement", "multi-hit"]),
    aliases: Object.freeze([...CN_OBLIQUE, "sword combo", "三段连击"]),
  }),
  Object.freeze({
    sampleId: "root-snare",
    category: "nature",
    tags: Object.freeze([...OBLIQUE, "nature", "roots", "snare", "actor-relative"]),
    aliases: Object.freeze([...CN_OBLIQUE, "root snare", "根须缠绕"]),
  }),
  Object.freeze({
    sampleId: "loot-beam",
    category: "pickups",
    tags: Object.freeze([...OBLIQUE, "pickup", "beam", "loot", "ground", "loop"]),
    aliases: Object.freeze([...CN_OBLIQUE, "loot beam", "拾取光柱"]),
  }),
  Object.freeze({
    sampleId: "homing-missile",
    category: "projectiles",
    tags: Object.freeze([...OBLIQUE, "projectile", "homing", "missile", "smoke"]),
    aliases: Object.freeze([...CN_OBLIQUE, "homing missile", "追踪导弹"]),
  }),
  Object.freeze({
    sampleId: "laser-grid",
    category: "scifi",
    tags: Object.freeze([...OBLIQUE, "scifi", "laser", "grid", "pillar-anchor", "loop"]),
    aliases: Object.freeze([...CN_OBLIQUE, "laser grid", "激光栅栏"]),
  }),
  Object.freeze({
    sampleId: "black-hole",
    category: "shadow",
    tags: Object.freeze([...OBLIQUE, "shadow", "black-hole", "vortex", "depth", "loop"]),
    aliases: Object.freeze([...CN_OBLIQUE, "black hole", "黑洞"]),
  }),
  Object.freeze({
    sampleId: "disintegrate",
    category: "spawn",
    tags: Object.freeze([...OBLIQUE, "spawn", "disintegrate", "dissolve", "character-pixels"]),
    aliases: Object.freeze([...CN_OBLIQUE, "disintegrate", "角色瓦解"]),
  }),
  Object.freeze({
    sampleId: "stunned",
    category: "status",
    tags: Object.freeze([...OBLIQUE, "status", "stunned", "stars", "actor-relative", "loop"]),
    aliases: Object.freeze([...CN_OBLIQUE, "stunned", "眩晕"]),
  }),
  Object.freeze({
    sampleId: "damage-number",
    category: "ui",
    tags: Object.freeze([...OBLIQUE, "ui", "damage-number", "text", "screen-space"]),
    aliases: Object.freeze([...CN_OBLIQUE, "damage number", "伤害数字"]),
  }),
  Object.freeze({
    sampleId: "waterfall",
    category: "water",
    tags: Object.freeze([...OBLIQUE, "water", "waterfall", "height", "loop"]),
    aliases: Object.freeze([...CN_OBLIQUE, "waterfall", "瀑布"]),
  }),
  Object.freeze({
    sampleId: "rain",
    category: "weather",
    tags: Object.freeze([...OBLIQUE, "weather", "rain", "layers", "loop"]),
    aliases: Object.freeze([...CN_OBLIQUE, "rain", "下雨", "雨"]),
  }),

  // ---- growth GP2：NEW-1 水下体积（underwater volume）驱动的两条 critters ----------------------------
  Object.freeze({
    sampleId: "fish-school",
    category: "critters",
    tags: Object.freeze([...OBLIQUE, "critters", "fish", "school", "underwater", "water-volume", "loop"]),
    aliases: Object.freeze([...CN_OBLIQUE, "fish school", "鱼群"]),
  }),
  Object.freeze({
    sampleId: "jellyfish",
    category: "critters",
    tags: Object.freeze([...OBLIQUE, "critters", "jellyfish", "underwater", "water-volume", "glow", "loop"]),
    aliases: Object.freeze([...CN_OBLIQUE, "jellyfish", "水母"]),
  }),
  Object.freeze({
    sampleId: "arcane-orb",
    category: "arcane",
    tags: Object.freeze(["oblique", "fixed-camera", "pixel", "arcane", "orb", "loop"]),
    aliases: Object.freeze(["斜俯视", "固定镜头斜俯视", "oblique", "奥术球", "Arcane Orb"]),
  }),
  Object.freeze({
    sampleId: "ball-lightning",
    category: "lightning",
    tags: Object.freeze(["oblique", "fixed-camera", "pixel", "lightning", "ball", "loop"]),
    aliases: Object.freeze(["斜俯视", "固定镜头斜俯视", "oblique", "球状闪电", "Ball Lightning"]),
  }),
  Object.freeze({
    sampleId: "brazier",
    category: "fire",
    tags: Object.freeze(["oblique", "fixed-camera", "pixel", "fire", "brazier", "loop"]),
    aliases: Object.freeze(["斜俯视", "固定镜头斜俯视", "oblique", "火盆", "Brazier"]),
  }),
  Object.freeze({
    sampleId: "bubbles",
    category: "water",
    tags: Object.freeze(["oblique", "fixed-camera", "pixel", "water", "bubbles", "loop"]),
    aliases: Object.freeze(["斜俯视", "固定镜头斜俯视", "oblique", "气泡泉", "Bubbles"]),
  }),
  Object.freeze({
    sampleId: "candle",
    category: "fire",
    tags: Object.freeze(["oblique", "fixed-camera", "pixel", "fire", "candle", "loop"]),
    aliases: Object.freeze(["斜俯视", "固定镜头斜俯视", "oblique", "蜡烛", "Candle"]),
  }),
  Object.freeze({
    sampleId: "drip",
    category: "water",
    tags: Object.freeze(["oblique", "fixed-camera", "pixel", "water", "drip", "loop"]),
    aliases: Object.freeze(["斜俯视", "固定镜头斜俯视", "oblique", "滴水", "Drip"]),
  }),
  Object.freeze({
    sampleId: "egg-hatch",
    category: "spawn",
    tags: Object.freeze(["oblique", "fixed-camera", "pixel", "spawn", "egg", "hatch"]),
    aliases: Object.freeze(["斜俯视", "固定镜头斜俯视", "oblique", "破壳", "Egg Hatch"]),
  }),
  Object.freeze({
    sampleId: "energy-core",
    category: "scifi",
    tags: Object.freeze(["oblique", "fixed-camera", "pixel", "scifi", "energy", "core", "loop"]),
    aliases: Object.freeze(["斜俯视", "固定镜头斜俯视", "oblique", "能量核心", "Energy Core"]),
  }),
  Object.freeze({
    sampleId: "fire-tornado",
    category: "fire",
    tags: Object.freeze(["oblique", "fixed-camera", "pixel", "fire", "tornado", "loop"]),
    aliases: Object.freeze(["斜俯视", "固定镜头斜俯视", "oblique", "火焰龙卷", "Fire Tornado"]),
  }),
  Object.freeze({
    sampleId: "flame-pillar",
    category: "fire",
    tags: Object.freeze(["oblique", "fixed-camera", "pixel", "fire", "flame", "pillar"]),
    aliases: Object.freeze(["斜俯视", "固定镜头斜俯视", "oblique", "火焰喷柱", "Flame Pillar"]),
  }),
  Object.freeze({
    sampleId: "fountain",
    category: "water",
    tags: Object.freeze(["oblique", "fixed-camera", "pixel", "water", "fountain", "loop"]),
    aliases: Object.freeze(["斜俯视", "固定镜头斜俯视", "oblique", "喷泉", "Fountain"]),
  }),
  Object.freeze({
    sampleId: "frost-breath",
    category: "ice",
    tags: Object.freeze(["oblique", "fixed-camera", "pixel", "ice", "frost", "breath", "loop"]),
    aliases: Object.freeze(["斜俯视", "固定镜头斜俯视", "oblique", "霜息", "Frost Breath"]),
  }),
  Object.freeze({
    sampleId: "geyser",
    category: "water",
    tags: Object.freeze(["oblique", "fixed-camera", "pixel", "water", "geyser"]),
    aliases: Object.freeze(["斜俯视", "固定镜头斜俯视", "oblique", "间歇泉", "Geyser"]),
  }),
  Object.freeze({
    sampleId: "healing-bloom",
    category: "nature",
    tags: Object.freeze(["oblique", "fixed-camera", "pixel", "nature", "healing", "bloom"]),
    aliases: Object.freeze(["斜俯视", "固定镜头斜俯视", "oblique", "治愈之花", "Healing Bloom"]),
  }),
  Object.freeze({
    sampleId: "hologram",
    category: "scifi",
    tags: Object.freeze(["oblique", "fixed-camera", "pixel", "scifi", "hologram", "loop"]),
    aliases: Object.freeze(["斜俯视", "固定镜头斜俯视", "oblique", "全息投影", "Hologram"]),
  }),
  Object.freeze({
    sampleId: "holy-pillar",
    category: "holy",
    tags: Object.freeze(["oblique", "fixed-camera", "pixel", "holy", "pillar"]),
    aliases: Object.freeze(["斜俯视", "固定镜头斜俯视", "oblique", "圣光柱", "Holy Pillar"]),
  }),
  Object.freeze({
    sampleId: "ice-crystal",
    category: "ice",
    tags: Object.freeze(["oblique", "fixed-camera", "pixel", "ice", "crystal", "loop"]),
    aliases: Object.freeze(["斜俯视", "固定镜头斜俯视", "oblique", "冰晶", "Ice Crystal"]),
  }),
  Object.freeze({
    sampleId: "icicle-fall",
    category: "ice",
    tags: Object.freeze(["oblique", "fixed-camera", "pixel", "ice", "icicle", "fall"]),
    aliases: Object.freeze(["斜俯视", "固定镜头斜俯视", "oblique", "冰锥坠落", "Icicle Fall"]),
  }),
  Object.freeze({
    sampleId: "jetpack",
    category: "scifi",
    tags: Object.freeze(["oblique", "fixed-camera", "pixel", "scifi", "jetpack", "loop"]),
    aliases: Object.freeze(["斜俯视", "固定镜头斜俯视", "oblique", "喷气背包", "Jetpack"]),
  }),
  Object.freeze({
    sampleId: "necro-skulls",
    category: "shadow",
    tags: Object.freeze(["oblique", "fixed-camera", "pixel", "shadow", "necro", "skulls", "loop"]),
    aliases: Object.freeze(["斜俯视", "固定镜头斜俯视", "oblique", "死灵骷髅", "Necro Skulls"]),
  }),
  Object.freeze({
    sampleId: "plasma-ball",
    category: "lightning",
    tags: Object.freeze(["oblique", "fixed-camera", "pixel", "lightning", "plasma", "ball", "loop"]),
    aliases: Object.freeze(["斜俯视", "固定镜头斜俯视", "oblique", "等离子球", "Plasma Ball"]),
  }),
  Object.freeze({
    sampleId: "portal",
    category: "arcane",
    tags: Object.freeze(["oblique", "fixed-camera", "pixel", "arcane", "portal", "loop"]),
    aliases: Object.freeze(["斜俯视", "固定镜头斜俯视", "oblique", "传送门", "Portal"]),
  }),
  Object.freeze({
    sampleId: "rune-circle",
    category: "arcane",
    tags: Object.freeze(["oblique", "fixed-camera", "pixel", "arcane", "rune", "circle", "loop"]),
    aliases: Object.freeze(["斜俯视", "固定镜头斜俯视", "oblique", "符文法阵", "Rune Circle"]),
  }),
  Object.freeze({
    sampleId: "scanner",
    category: "scifi",
    tags: Object.freeze(["oblique", "fixed-camera", "pixel", "scifi", "scanner", "loop"]),
    aliases: Object.freeze(["斜俯视", "固定镜头斜俯视", "oblique", "扫描仪", "Scanner"]),
  }),
  Object.freeze({
    sampleId: "spark-arc",
    category: "lightning",
    tags: Object.freeze(["oblique", "fixed-camera", "pixel", "lightning", "spark", "arc", "loop"]),
    aliases: Object.freeze(["斜俯视", "固定镜头斜俯视", "oblique", "火花弧", "Spark Arc"]),
  }),
  Object.freeze({
    sampleId: "spell-charge",
    category: "arcane",
    tags: Object.freeze(["oblique", "fixed-camera", "pixel", "arcane", "spell", "charge", "loop"]),
    aliases: Object.freeze(["斜俯视", "固定镜头斜俯视", "oblique", "法术蓄能", "Spell Charge"]),
  }),
  Object.freeze({
    sampleId: "spirit-flame",
    category: "fire",
    tags: Object.freeze(["oblique", "fixed-camera", "pixel", "fire", "spirit", "flame", "loop"]),
    aliases: Object.freeze(["斜俯视", "固定镜头斜俯视", "oblique", "幽魂火", "Spirit Flame"]),
  }),
  Object.freeze({
    sampleId: "sunburst",
    category: "holy",
    tags: Object.freeze(["oblique", "fixed-camera", "pixel", "holy", "sunburst", "loop"]),
    aliases: Object.freeze(["斜俯视", "固定镜头斜俯视", "oblique", "光耀日轮", "Sunburst"]),
  }),
  Object.freeze({
    sampleId: "teleporter-pad",
    category: "scifi",
    tags: Object.freeze(["oblique", "fixed-camera", "pixel", "scifi", "teleporter", "pad", "loop"]),
    aliases: Object.freeze(["斜俯视", "固定镜头斜俯视", "oblique", "传送台", "Teleporter Pad"]),
  }),
  Object.freeze({
    sampleId: "tesla-coil",
    category: "lightning",
    tags: Object.freeze(["oblique", "fixed-camera", "pixel", "lightning", "tesla", "coil", "loop"]),
    aliases: Object.freeze(["斜俯视", "固定镜头斜俯视", "oblique", "特斯拉线圈", "Tesla Coil"]),
  }),
  Object.freeze({
    sampleId: "time-stop",
    category: "arcane",
    tags: Object.freeze(["oblique", "fixed-camera", "pixel", "arcane", "time", "stop"]),
    aliases: Object.freeze(["斜俯视", "固定镜头斜俯视", "oblique", "时间静止", "Time Stop"]),
  }),
  Object.freeze({
    sampleId: "torch",
    category: "fire",
    tags: Object.freeze(["oblique", "fixed-camera", "pixel", "fire", "torch", "loop"]),
    aliases: Object.freeze(["斜俯视", "固定镜头斜俯视", "oblique", "火把", "Torch"]),
  }),
  Object.freeze({
    sampleId: "tornado",
    category: "nature",
    tags: Object.freeze(["oblique", "fixed-camera", "pixel", "nature", "tornado", "loop"]),
    aliases: Object.freeze(["斜俯视", "固定镜头斜俯视", "oblique", "龙卷风", "Tornado"]),
  }),
  Object.freeze({
    sampleId: "tractor-beam",
    category: "scifi",
    tags: Object.freeze(["oblique", "fixed-camera", "pixel", "scifi", "tractor", "beam", "loop"]),
    aliases: Object.freeze(["斜俯视", "固定镜头斜俯视", "oblique", "牵引光束", "Tractor Beam"]),
  }),
  Object.freeze({
    sampleId: "void-orb",
    category: "shadow",
    tags: Object.freeze(["oblique", "fixed-camera", "pixel", "shadow", "void", "orb", "loop"]),
    aliases: Object.freeze(["斜俯视", "固定镜头斜俯视", "oblique", "虚空之球", "Void Orb"]),
  }),
  Object.freeze({
    sampleId: "water-jet",
    category: "water",
    tags: Object.freeze(["oblique", "fixed-camera", "pixel", "water", "jet", "loop"]),
    aliases: Object.freeze(["斜俯视", "固定镜头斜俯视", "oblique", "水枪喷射", "Water Jet"]),
  }),
  Object.freeze({
    sampleId: "water-orb",
    category: "water",
    tags: Object.freeze(["oblique", "fixed-camera", "pixel", "water", "orb", "loop"]),
    aliases: Object.freeze(["斜俯视", "固定镜头斜俯视", "oblique", "水球", "Water Orb"]),
  }),
  Object.freeze({
    sampleId: "arcane-missiles",
    category: "arcane",
    tags: Object.freeze(["oblique", "fixed-camera", "pixel", "arcane", "missiles"]),
    aliases: Object.freeze(["斜俯视", "固定镜头斜俯视", "oblique", "奥术飞弹", "Arcane Missiles"]),
  }),
  Object.freeze({
    sampleId: "arrow-shot",
    category: "moves",
    tags: Object.freeze(["oblique", "fixed-camera", "pixel", "moves", "arrow", "shot"]),
    aliases: Object.freeze(["斜俯视", "固定镜头斜俯视", "oblique", "弓箭射击", "Arrow Shot"]),
  }),
  Object.freeze({
    sampleId: "arrow",
    category: "projectiles",
    tags: Object.freeze(["oblique", "fixed-camera", "pixel", "projectiles", "arrow", "loop"]),
    aliases: Object.freeze(["斜俯视", "固定镜头斜俯视", "oblique", "箭矢飞行", "Arrow"]),
  }),
  Object.freeze({
    sampleId: "blessing",
    category: "holy",
    tags: Object.freeze(["oblique", "fixed-camera", "pixel", "holy", "blessing", "loop"]),
    aliases: Object.freeze(["斜俯视", "固定镜头斜俯视", "oblique", "圣光祝福", "Blessing"]),
  }),
  Object.freeze({
    sampleId: "blunt-hit",
    category: "impacts",
    tags: Object.freeze(["oblique", "fixed-camera", "pixel", "impacts", "blunt", "hit"]),
    aliases: Object.freeze(["斜俯视", "固定镜头斜俯视", "oblique", "钝击", "Blunt Hit"]),
  }),
  Object.freeze({
    sampleId: "boulder",
    category: "nature",
    tags: Object.freeze(["oblique", "fixed-camera", "pixel", "nature", "boulder"]),
    aliases: Object.freeze(["斜俯视", "固定镜头斜俯视", "oblique", "掷巨石", "Boulder"]),
  }),
  Object.freeze({
    sampleId: "bullet-impact",
    category: "impacts",
    tags: Object.freeze(["oblique", "fixed-camera", "pixel", "impacts", "bullet", "impact"]),
    aliases: Object.freeze(["斜俯视", "固定镜头斜俯视", "oblique", "子弹命中", "Bullet Impact"]),
  }),
  Object.freeze({
    sampleId: "bullet-tracer",
    category: "projectiles",
    tags: Object.freeze(["oblique", "fixed-camera", "pixel", "projectiles", "bullet", "tracer", "loop"]),
    aliases: Object.freeze(["斜俯视", "固定镜头斜俯视", "oblique", "曳光弹", "Bullet Tracer"]),
  }),
  Object.freeze({
    sampleId: "cannonball",
    category: "projectiles",
    tags: Object.freeze(["oblique", "fixed-camera", "pixel", "projectiles", "cannonball"]),
    aliases: Object.freeze(["斜俯视", "固定镜头斜俯视", "oblique", "加农炮弹", "Cannonball"]),
  }),
  Object.freeze({
    sampleId: "claw-swipe",
    category: "melee",
    tags: Object.freeze(["oblique", "fixed-camera", "pixel", "melee", "claw", "swipe"]),
    aliases: Object.freeze(["斜俯视", "固定镜头斜俯视", "oblique", "三连爪击", "Claw Swipe"]),
  }),
  Object.freeze({
    sampleId: "crit-hit",
    category: "impacts",
    tags: Object.freeze(["oblique", "fixed-camera", "pixel", "impacts", "crit", "hit"]),
    aliases: Object.freeze(["斜俯视", "固定镜头斜俯视", "oblique", "暴击命中", "Crit Hit"]),
  }),
  Object.freeze({
    sampleId: "dagger-flurry",
    category: "melee",
    tags: Object.freeze(["oblique", "fixed-camera", "pixel", "melee", "dagger", "flurry"]),
    aliases: Object.freeze(["斜俯视", "固定镜头斜俯视", "oblique", "匕首乱舞", "Dagger Flurry"]),
  }),
  Object.freeze({
    sampleId: "dash-strike",
    category: "moves",
    tags: Object.freeze(["oblique", "fixed-camera", "pixel", "moves", "dash", "strike"]),
    aliases: Object.freeze(["斜俯视", "固定镜头斜俯视", "oblique", "冲刺斩", "Dash Strike"]),
  }),
  Object.freeze({
    sampleId: "double-slash",
    category: "melee",
    tags: Object.freeze(["oblique", "fixed-camera", "pixel", "melee", "double", "slash"]),
    aliases: Object.freeze(["斜俯视", "固定镜头斜俯视", "oblique", "十字双击", "Double Slash"]),
  }),
  Object.freeze({
    sampleId: "earth-stomp",
    category: "moves",
    tags: Object.freeze(["oblique", "fixed-camera", "pixel", "moves", "earth", "stomp"]),
    aliases: Object.freeze(["斜俯视", "固定镜头斜俯视", "oblique", "大地践踏", "Earth Stomp"]),
  }),
  Object.freeze({
    sampleId: "energy-disc",
    category: "projectiles",
    tags: Object.freeze(["oblique", "fixed-camera", "pixel", "projectiles", "energy", "disc", "loop"]),
    aliases: Object.freeze(["斜俯视", "固定镜头斜俯视", "oblique", "能量锯盘", "Energy Disc"]),
  }),
  Object.freeze({
    sampleId: "feather-burst",
    category: "holy",
    tags: Object.freeze(["oblique", "fixed-camera", "pixel", "holy", "feather", "burst"]),
    aliases: Object.freeze(["斜俯视", "固定镜头斜俯视", "oblique", "羽毛迸发", "Feather Burst"]),
  }),
  Object.freeze({
    sampleId: "fire-breath",
    category: "fire",
    tags: Object.freeze(["oblique", "fixed-camera", "pixel", "fire", "breath", "loop"]),
    aliases: Object.freeze(["斜俯视", "固定镜头斜俯视", "oblique", "火焰吐息", "Fire Breath"]),
  }),
  Object.freeze({
    sampleId: "fireball",
    category: "fire",
    tags: Object.freeze(["oblique", "fixed-camera", "pixel", "fire", "fireball", "loop"]),
    aliases: Object.freeze(["斜俯视", "固定镜头斜俯视", "oblique", "飞行火球", "Fireball"]),
  }),
  Object.freeze({
    sampleId: "flamethrower",
    category: "fire",
    tags: Object.freeze(["oblique", "fixed-camera", "pixel", "fire", "flamethrower", "loop"]),
    aliases: Object.freeze(["斜俯视", "固定镜头斜俯视", "oblique", "喷火器", "Flamethrower"]),
  }),
  Object.freeze({
    sampleId: "flare",
    category: "projectiles",
    tags: Object.freeze(["oblique", "fixed-camera", "pixel", "projectiles", "flare"]),
    aliases: Object.freeze(["斜俯视", "固定镜头斜俯视", "oblique", "信号弹", "Flare"]),
  }),
  Object.freeze({
    sampleId: "ground-pound",
    category: "moves",
    tags: Object.freeze(["oblique", "fixed-camera", "pixel", "moves", "ground", "pound"]),
    aliases: Object.freeze(["斜俯视", "固定镜头斜俯视", "oblique", "落地重击", "Ground Pound"]),
  }),
  Object.freeze({
    sampleId: "halo",
    category: "holy",
    tags: Object.freeze(["oblique", "fixed-camera", "pixel", "holy", "halo", "loop"]),
    aliases: Object.freeze(["斜俯视", "固定镜头斜俯视", "oblique", "圣光环", "Halo"]),
  }),
  Object.freeze({
    sampleId: "hammer-smash",
    category: "melee",
    tags: Object.freeze(["oblique", "fixed-camera", "pixel", "melee", "hammer", "smash"]),
    aliases: Object.freeze(["斜俯视", "固定镜头斜俯视", "oblique", "战锤砸地", "Hammer Smash"]),
  }),
  Object.freeze({
    sampleId: "heal",
    category: "holy",
    tags: Object.freeze(["oblique", "fixed-camera", "pixel", "holy", "heal"]),
    aliases: Object.freeze(["斜俯视", "固定镜头斜俯视", "oblique", "治疗术", "Heal"]),
  }),
  Object.freeze({
    sampleId: "heavy-cleave",
    category: "melee",
    tags: Object.freeze(["oblique", "fixed-camera", "pixel", "melee", "heavy", "cleave"]),
    aliases: Object.freeze(["斜俯视", "固定镜头斜俯视", "oblique", "重劈·柴刀落", "Heavy Cleave"]),
  }),
  Object.freeze({
    sampleId: "hit-spark",
    category: "impacts",
    tags: Object.freeze(["oblique", "fixed-camera", "pixel", "impacts", "hit", "spark"]),
    aliases: Object.freeze(["斜俯视", "固定镜头斜俯视", "oblique", "命中火花", "Hit Spark"]),
  }),
  Object.freeze({
    sampleId: "holy-smite",
    category: "moves",
    tags: Object.freeze(["oblique", "fixed-camera", "pixel", "moves", "holy", "smite"]),
    aliases: Object.freeze(["斜俯视", "固定镜头斜俯视", "oblique", "圣光制裁", "Holy Smite"]),
  }),
  Object.freeze({
    sampleId: "ice-lance-throw",
    category: "moves",
    tags: Object.freeze(["oblique", "fixed-camera", "pixel", "moves", "ice", "lance", "throw"]),
    aliases: Object.freeze(["斜俯视", "固定镜头斜俯视", "oblique", "冰枪投掷", "Ice Lance Throw"]),
  }),
  Object.freeze({
    sampleId: "ice-lance",
    category: "ice",
    tags: Object.freeze(["oblique", "fixed-camera", "pixel", "ice", "lance", "loop"]),
    aliases: Object.freeze(["斜俯视", "固定镜头斜俯视", "oblique", "冰矛", "Ice Lance"]),
  }),
  Object.freeze({
    sampleId: "laser-bolt",
    category: "projectiles",
    tags: Object.freeze(["oblique", "fixed-camera", "pixel", "projectiles", "laser", "bolt", "loop"]),
    aliases: Object.freeze(["斜俯视", "固定镜头斜俯视", "oblique", "激光弹", "Laser Bolt"]),
  }),
  Object.freeze({
    sampleId: "life-steal",
    category: "shadow",
    tags: Object.freeze(["oblique", "fixed-camera", "pixel", "shadow", "life", "steal"]),
    aliases: Object.freeze(["斜俯视", "固定镜头斜俯视", "oblique", "汲取生命", "Life Steal"]),
  }),
  Object.freeze({
    sampleId: "lightning-call",
    category: "moves",
    tags: Object.freeze(["oblique", "fixed-camera", "pixel", "moves", "lightning", "call"]),
    aliases: Object.freeze(["斜俯视", "固定镜头斜俯视", "oblique", "召雷术", "Lightning Call"]),
  }),
  Object.freeze({
    sampleId: "magic-missile",
    category: "projectiles",
    tags: Object.freeze(["oblique", "fixed-camera", "pixel", "projectiles", "magic", "missile"]),
    aliases: Object.freeze(["斜俯视", "固定镜头斜俯视", "oblique", "魔法飞弹", "Magic Missile"]),
  }),
  Object.freeze({
    sampleId: "meteor-call",
    category: "moves",
    tags: Object.freeze(["oblique", "fixed-camera", "pixel", "moves", "meteor", "call"]),
    aliases: Object.freeze(["斜俯视", "固定镜头斜俯视", "oblique", "召陨术", "Meteor Call"]),
  }),
  Object.freeze({
    sampleId: "meteor",
    category: "fire",
    tags: Object.freeze(["oblique", "fixed-camera", "pixel", "fire", "meteor"]),
    aliases: Object.freeze(["斜俯视", "固定镜头斜俯视", "oblique", "火流星", "Meteor"]),
  }),
  Object.freeze({
    sampleId: "muzzle-pistol",
    category: "projectiles",
    tags: Object.freeze(["oblique", "fixed-camera", "pixel", "projectiles", "muzzle", "pistol"]),
    aliases: Object.freeze(["斜俯视", "固定镜头斜俯视", "oblique", "手枪枪口焰", "Muzzle Pistol"]),
  }),
  Object.freeze({
    sampleId: "muzzle-shotgun",
    category: "projectiles",
    tags: Object.freeze(["oblique", "fixed-camera", "pixel", "projectiles", "muzzle", "shotgun"]),
    aliases: Object.freeze(["斜俯视", "固定镜头斜俯视", "oblique", "霰弹枪口焰", "Muzzle Shotgun"]),
  }),
  Object.freeze({
    sampleId: "muzzle-smg",
    category: "projectiles",
    tags: Object.freeze(["oblique", "fixed-camera", "pixel", "projectiles", "muzzle", "smg", "loop"]),
    aliases: Object.freeze(["斜俯视", "固定镜头斜俯视", "oblique", "冲锋枪连射枪口焰", "Muzzle Smg"]),
  }),
  Object.freeze({
    sampleId: "parry",
    category: "impacts",
    tags: Object.freeze(["oblique", "fixed-camera", "pixel", "impacts", "parry"]),
    aliases: Object.freeze(["斜俯视", "固定镜头斜俯视", "oblique", "格挡火花", "Parry"]),
  }),
  Object.freeze({
    sampleId: "pistol-shots",
    category: "moves",
    tags: Object.freeze(["oblique", "fixed-camera", "pixel", "moves", "pistol", "shots"]),
    aliases: Object.freeze(["斜俯视", "固定镜头斜俯视", "oblique", "三连枪击", "Pistol Shots"]),
  }),
  Object.freeze({
    sampleId: "plasma-shot",
    category: "projectiles",
    tags: Object.freeze(["oblique", "fixed-camera", "pixel", "projectiles", "plasma", "shot", "loop"]),
    aliases: Object.freeze(["斜俯视", "固定镜头斜俯视", "oblique", "等离子球", "Plasma Shot"]),
  }),
  Object.freeze({
    sampleId: "ricochet",
    category: "impacts",
    tags: Object.freeze(["oblique", "fixed-camera", "pixel", "impacts", "ricochet"]),
    aliases: Object.freeze(["斜俯视", "固定镜头斜俯视", "oblique", "跳弹", "Ricochet"]),
  }),
  Object.freeze({
    sampleId: "rocket-launcher",
    category: "moves",
    tags: Object.freeze(["oblique", "fixed-camera", "pixel", "moves", "rocket", "launcher"]),
    aliases: Object.freeze(["斜俯视", "固定镜头斜俯视", "oblique", "火箭筒", "Rocket Launcher"]),
  }),
  Object.freeze({
    sampleId: "rocket",
    category: "projectiles",
    tags: Object.freeze(["oblique", "fixed-camera", "pixel", "projectiles", "rocket", "loop"]),
    aliases: Object.freeze(["斜俯视", "固定镜头斜俯视", "oblique", "飞行火箭", "Rocket"]),
  }),
  Object.freeze({
    sampleId: "scythe-reap",
    category: "melee",
    tags: Object.freeze(["oblique", "fixed-camera", "pixel", "melee", "scythe", "reap"]),
    aliases: Object.freeze(["斜俯视", "固定镜头斜俯视", "oblique", "巨镰收割", "Scythe Reap"]),
  }),
  Object.freeze({
    sampleId: "shield-block",
    category: "impacts",
    tags: Object.freeze(["oblique", "fixed-camera", "pixel", "impacts", "shield", "block"]),
    aliases: Object.freeze(["斜俯视", "固定镜头斜俯视", "oblique", "能量护罩格挡", "Shield Block"]),
  }),
  Object.freeze({
    sampleId: "soul-drain",
    category: "shadow",
    tags: Object.freeze(["oblique", "fixed-camera", "pixel", "shadow", "soul", "drain", "loop"]),
    aliases: Object.freeze(["斜俯视", "固定镜头斜俯视", "oblique", "灵魂汲取", "Soul Drain"]),
  }),
  Object.freeze({
    sampleId: "spear-sweep",
    category: "melee",
    tags: Object.freeze(["oblique", "fixed-camera", "pixel", "melee", "spear", "sweep"]),
    aliases: Object.freeze(["斜俯视", "固定镜头斜俯视", "oblique", "长枪低扫·掠地", "Spear Sweep"]),
  }),
  Object.freeze({
    sampleId: "spin-slash",
    category: "melee",
    tags: Object.freeze(["oblique", "fixed-camera", "pixel", "melee", "spin", "slash"]),
    aliases: Object.freeze(["斜俯视", "固定镜头斜俯视", "oblique", "旋斩·环身", "Spin Slash"]),
  }),
  Object.freeze({
    sampleId: "sword-slash",
    category: "melee",
    tags: Object.freeze(["oblique", "fixed-camera", "pixel", "melee", "sword", "slash"]),
    aliases: Object.freeze(["斜俯视", "固定镜头斜俯视", "oblique", "拔刀斩·新月", "Sword Slash"]),
  }),
  Object.freeze({
    sampleId: "thrust",
    category: "melee",
    tags: Object.freeze(["oblique", "fixed-camera", "pixel", "melee", "thrust"]),
    aliases: Object.freeze(["斜俯视", "固定镜头斜俯视", "oblique", "突刺·贯点", "Thrust"]),
  }),
  Object.freeze({
    sampleId: "vine-whip",
    category: "nature",
    tags: Object.freeze(["oblique", "fixed-camera", "pixel", "nature", "vine", "whip"]),
    aliases: Object.freeze(["斜俯视", "固定镜头斜俯视", "oblique", "藤蔓鞭击", "Vine Whip"]),
  }),
  Object.freeze({
    sampleId: "whip-crack",
    category: "melee",
    tags: Object.freeze(["oblique", "fixed-camera", "pixel", "melee", "whip", "crack"]),
    aliases: Object.freeze(["斜俯视", "固定镜头斜俯视", "oblique", "鞭击·裂空", "Whip Crack"]),
  }),

  Object.freeze({
    sampleId: "bleeding",
    category: "status",
    tags: Object.freeze(["oblique", "fixed-camera", "pixel", "status", "bleeding", "loop"]),
    aliases: Object.freeze(["斜俯视", "固定镜头斜俯视", "oblique", "流血", "Bleeding"]),
  }),
  Object.freeze({
    sampleId: "blink-in",
    category: "arcane",
    tags: Object.freeze(["oblique", "fixed-camera", "pixel", "arcane", "blink", "in"]),
    aliases: Object.freeze(["斜俯视", "固定镜头斜俯视", "oblique", "闪现入场", "Blink In"]),
  }),
  Object.freeze({
    sampleId: "blink-out",
    category: "arcane",
    tags: Object.freeze(["oblique", "fixed-camera", "pixel", "arcane", "blink", "out"]),
    aliases: Object.freeze(["斜俯视", "固定镜头斜俯视", "oblique", "闪现离场", "Blink Out"]),
  }),
  Object.freeze({
    sampleId: "burning",
    category: "status",
    tags: Object.freeze(["oblique", "fixed-camera", "pixel", "status", "burning", "loop"]),
    aliases: Object.freeze(["斜俯视", "固定镜头斜俯视", "oblique", "燃烧", "Burning"]),
  }),
  Object.freeze({
    sampleId: "charge-up",
    category: "lightning",
    tags: Object.freeze(["oblique", "fixed-camera", "pixel", "lightning", "charge", "up"]),
    aliases: Object.freeze(["斜俯视", "固定镜头斜俯视", "oblique", "蓄力电光", "Charge Up"]),
  }),
  Object.freeze({
    sampleId: "charmed",
    category: "status",
    tags: Object.freeze(["oblique", "fixed-camera", "pixel", "status", "charmed", "loop"]),
    aliases: Object.freeze(["斜俯视", "固定镜头斜俯视", "oblique", "魅惑", "Charmed"]),
  }),
  Object.freeze({
    sampleId: "coin-drop",
    category: "spawn",
    tags: Object.freeze(["oblique", "fixed-camera", "pixel", "spawn", "coin", "drop"]),
    aliases: Object.freeze(["斜俯视", "固定镜头斜俯视", "oblique", "金币喷落", "Coin Drop"]),
  }),
  Object.freeze({
    sampleId: "confused",
    category: "status",
    tags: Object.freeze(["oblique", "fixed-camera", "pixel", "status", "confused", "loop"]),
    aliases: Object.freeze(["斜俯视", "固定镜头斜俯视", "oblique", "混乱", "Confused"]),
  }),
  Object.freeze({
    sampleId: "crit-number",
    category: "ui",
    tags: Object.freeze(["oblique", "fixed-camera", "pixel", "ui", "crit", "number"]),
    aliases: Object.freeze(["斜俯视", "固定镜头斜俯视", "oblique", "暴击数字", "Crit Number"]),
  }),
  Object.freeze({
    sampleId: "curse",
    category: "shadow",
    tags: Object.freeze(["oblique", "fixed-camera", "pixel", "shadow", "curse"]),
    aliases: Object.freeze(["斜俯视", "固定镜头斜俯视", "oblique", "暗影诅咒", "Curse"]),
  }),
  Object.freeze({
    sampleId: "cursed",
    category: "status",
    tags: Object.freeze(["oblique", "fixed-camera", "pixel", "status", "cursed", "loop"]),
    aliases: Object.freeze(["斜俯视", "固定镜头斜俯视", "oblique", "诅咒状态", "Cursed"]),
  }),
  Object.freeze({
    sampleId: "dissolve-burn",
    category: "spawn",
    tags: Object.freeze(["oblique", "fixed-camera", "pixel", "spawn", "dissolve", "burn"]),
    aliases: Object.freeze(["斜俯视", "固定镜头斜俯视", "oblique", "焚烧消散", "Dissolve Burn"]),
  }),
  Object.freeze({
    sampleId: "electrified",
    category: "lightning",
    tags: Object.freeze(["oblique", "fixed-camera", "pixel", "lightning", "electrified", "loop"]),
    aliases: Object.freeze(["斜俯视", "固定镜头斜俯视", "oblique", "感电", "Electrified"]),
  }),
  Object.freeze({
    sampleId: "exclamation",
    category: "ui",
    tags: Object.freeze(["oblique", "fixed-camera", "pixel", "ui", "exclamation"]),
    aliases: Object.freeze(["斜俯视", "固定镜头斜俯视", "oblique", "头顶感叹号", "Exclamation"]),
  }),
  Object.freeze({
    sampleId: "freeze",
    category: "ice",
    tags: Object.freeze(["oblique", "fixed-camera", "pixel", "ice", "freeze"]),
    aliases: Object.freeze(["斜俯视", "固定镜头斜俯视", "oblique", "冰封", "Freeze"]),
  }),
  Object.freeze({
    sampleId: "frozen",
    category: "status",
    tags: Object.freeze(["oblique", "fixed-camera", "pixel", "status", "frozen", "loop"]),
    aliases: Object.freeze(["斜俯视", "固定镜头斜俯视", "oblique", "冰冻", "Frozen"]),
  }),
  Object.freeze({
    sampleId: "glitch",
    category: "scifi",
    tags: Object.freeze(["oblique", "fixed-camera", "pixel", "scifi", "glitch", "loop"]),
    aliases: Object.freeze(["斜俯视", "固定镜头斜俯视", "oblique", "故障撕裂", "Glitch"]),
  }),
  Object.freeze({
    sampleId: "haste",
    category: "status",
    tags: Object.freeze(["oblique", "fixed-camera", "pixel", "status", "haste", "loop"]),
    aliases: Object.freeze(["斜俯视", "固定镜头斜俯视", "oblique", "疾速", "Haste"]),
  }),
  Object.freeze({
    sampleId: "hit-flash",
    category: "impacts",
    tags: Object.freeze(["oblique", "fixed-camera", "pixel", "impacts", "hit", "flash"]),
    aliases: Object.freeze(["斜俯视", "固定镜头斜俯视", "oblique", "受击闪白", "Hit Flash"]),
  }),
  Object.freeze({
    sampleId: "leaf-storm",
    category: "nature",
    tags: Object.freeze(["oblique", "fixed-camera", "pixel", "nature", "leaf", "storm", "loop"]),
    aliases: Object.freeze(["斜俯视", "固定镜头斜俯视", "oblique", "落叶风暴", "Leaf Storm"]),
  }),
  Object.freeze({
    sampleId: "level-up",
    category: "ui",
    tags: Object.freeze(["oblique", "fixed-camera", "pixel", "ui", "level", "up"]),
    aliases: Object.freeze(["斜俯视", "固定镜头斜俯视", "oblique", "升级光柱", "Level Up"]),
  }),
  Object.freeze({
    sampleId: "petrified",
    category: "status",
    tags: Object.freeze(["oblique", "fixed-camera", "pixel", "status", "petrified"]),
    aliases: Object.freeze(["斜俯视", "固定镜头斜俯视", "oblique", "石化", "Petrified"]),
  }),
  Object.freeze({
    sampleId: "poisoned",
    category: "status",
    tags: Object.freeze(["oblique", "fixed-camera", "pixel", "status", "poisoned", "loop"]),
    aliases: Object.freeze(["斜俯视", "固定镜头斜俯视", "oblique", "中毒", "Poisoned"]),
  }),
  Object.freeze({
    sampleId: "poof",
    category: "spawn",
    tags: Object.freeze(["oblique", "fixed-camera", "pixel", "spawn", "poof"]),
    aliases: Object.freeze(["斜俯视", "固定镜头斜俯视", "oblique", "卡通烟团消散", "Poof"]),
  }),
  Object.freeze({
    sampleId: "rage",
    category: "status",
    tags: Object.freeze(["oblique", "fixed-camera", "pixel", "status", "rage", "loop"]),
    aliases: Object.freeze(["斜俯视", "固定镜头斜俯视", "oblique", "暴怒", "Rage"]),
  }),
  Object.freeze({
    sampleId: "respawn-beam",
    category: "spawn",
    tags: Object.freeze(["oblique", "fixed-camera", "pixel", "spawn", "respawn", "beam"]),
    aliases: Object.freeze(["斜俯视", "固定镜头斜俯视", "oblique", "重生光柱", "Respawn Beam"]),
  }),
  Object.freeze({
    sampleId: "resurrection",
    category: "holy",
    tags: Object.freeze(["oblique", "fixed-camera", "pixel", "holy", "resurrection"]),
    aliases: Object.freeze(["斜俯视", "固定镜头斜俯视", "oblique", "圣光复活", "Resurrection"]),
  }),
  Object.freeze({
    sampleId: "shatter-death",
    category: "spawn",
    tags: Object.freeze(["oblique", "fixed-camera", "pixel", "spawn", "shatter", "death"]),
    aliases: Object.freeze(["斜俯视", "固定镜头斜俯视", "oblique", "碎冰之死", "Shatter Death"]),
  }),
  Object.freeze({
    sampleId: "sleep",
    category: "status",
    tags: Object.freeze(["oblique", "fixed-camera", "pixel", "status", "sleep", "loop"]),
    aliases: Object.freeze(["斜俯视", "固定镜头斜俯视", "oblique", "睡眠", "Sleep"]),
  }),
  Object.freeze({
    sampleId: "slowed",
    category: "status",
    tags: Object.freeze(["oblique", "fixed-camera", "pixel", "status", "slowed", "loop"]),
    aliases: Object.freeze(["斜俯视", "固定镜头斜俯视", "oblique", "减速", "Slowed"]),
  }),
  Object.freeze({
    sampleId: "soul-rise",
    category: "spawn",
    tags: Object.freeze(["oblique", "fixed-camera", "pixel", "spawn", "soul", "rise"]),
    aliases: Object.freeze(["斜俯视", "固定镜头斜俯视", "oblique", "灵魂升天", "Soul Rise"]),
  }),
  Object.freeze({
    sampleId: "warp-in",
    category: "scifi",
    tags: Object.freeze(["oblique", "fixed-camera", "pixel", "scifi", "warp", "in"]),
    aliases: Object.freeze(["斜俯视", "固定镜头斜俯视", "oblique", "跃迁抵达", "Warp In"]),
  }),
  Object.freeze({
    sampleId: "warp-out",
    category: "scifi",
    tags: Object.freeze(["oblique", "fixed-camera", "pixel", "scifi", "warp", "out"]),
    aliases: Object.freeze(["斜俯视", "固定镜头斜俯视", "oblique", "跃迁离开", "Warp Out"]),
  }),
]);

export const sampleIds = Object.freeze(entries.map((entry) => entry.sampleId));
export const bySampleId = new Map(entries.map((entry) => [entry.sampleId, entry]));
export const uids = Object.freeze(entries.map((entry) => obliqueUid(entry.sampleId)));

export default entries;