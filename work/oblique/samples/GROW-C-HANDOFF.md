# GROW-C 交接单：G4 + G5 全量斜俯视扩充（54 条）

> 制作线 C ｜ 工作树 `G:/personal ai project/code-fx-worktrees/fx-oblique-grow-c-g4-g5`
> 基线（已验收）：`f73b1f739149395bfbf0b430278652b9f37ad12e` ｜ 上游：pixelfx `5294518ce7c72e48b6100a744596e0acf57f2826`（244 条母集）
> 契约：[work/oblique/samples/BATCH1-CONTRACT.md](../../work/oblique/samples/BATCH1-CONTRACT.md) ｜ 适配矩阵 §3 dispatch G4/G5
> 状态：**54/54 样板交付完成**（32 条 G4 + 22 条 G5）；构建、共享文件（index/gallery/docs）与发布由集成会话统一处理。

## 1. 交付清单

- 样板模块：**54 个** `work/oblique/samples/fx/<sampleId>.mjs`（新增，均为未跟踪文件）；合计 38655 行 / 1550 KB。
- 独立测试套件：**17 个 part 套件 + 2 个组门禁** `work/oblique/samples/test/batch1-grow-*.test.mjs`（每个可独立 node 运行；part 套件持有逐条通用+专项断言，组门禁汇总并加跨样板门禁）。
- vendor 参考源码：**72 个**上游文件（54 条入口 + 传递 import；逐字节匹配 pin commit），位于 `work/oblique/samples/vendor/pixelfx/src/fx/**`。
- 供集成用的产物（gitignored，本目录）：`handoff-index-imports.txt` / `handoff-index-array.txt` / `handoff-gallery-entries.txt` / `handoff-samples-table.md` / `handoff-meta.json` / `PROVENANCE-GROW-C.md` / `g4g5-vendor-provenance.json` / `GROW-C-SPEC.md`。

- 循环条目（14）：fire-breath、fireball、flamethrower、ice-lance、arrow、bullet-tracer、energy-disc、laser-bolt、muzzle-smg、plasma-shot、rocket、soul-drain、blessing、halo
- 一次性条目（40）：arrow-shot、dash-strike、earth-stomp、ground-pound、holy-smite、ice-lance-throw、lightning-call、meteor-call、pistol-shots、rocket-launcher、meteor、cannonball、flare、magic-missile、muzzle-pistol、muzzle-shotgun、arcane-missiles、life-steal、boulder、vine-whip、claw-swipe、dagger-flurry、double-slash、hammer-smash、heavy-cleave、scythe-reap、spear-sweep、spin-slash、sword-slash、thrust、whip-crack、blunt-hit、bullet-impact、crit-hit、hit-spark、parry、ricochet、shield-block、feather-burst、heal

## 2. 验证结果（全部实跑）

| 验证 | 命令 | 结果 |
|---|---|---|
| G4 组门禁（32 条 + 10 个 part 套件） | `node work/oblique/samples/test/batch1-grow-g4.test.mjs` | **ok G4 gate, 1741 checks, 0 failures** |
| G5 组门禁（22 条 + 7 个 part 套件） | `node work/oblique/samples/test/batch1-grow-g5.test.mjs` | **ok G5 gate, 1409 checks, 0 failures** |
| 集成共享门禁 dry-run（复刻 batch1-generic 逐条检查 + 循环驱动） | `node work/tmp/generic-dryrun.mjs` | **54/54 samples pass** |
| smoke 探针（渲染/确定性/八方向/整数/接缝/性能） | `node work/tmp/smoke.mjs <id...>` | 全部 ok |
| 基线回归（未改共享文件） | `node work/oblique/samples/test.mjs` | ok 8 in-process suites + 8/8 batch-1 group suites, **1272 checks, 0 failures** |
| vendor 逐字节校验（vs pin commit） | 本目录校验脚本 | **72/72 blobs byte-identical** |

### part 套件实测（均可独立运行）

| part 套件 | sampleIds | checks | 结果 |
|---|---|---:|---|
| `batch1-grow-g4-rep.test.mjs` | arrow-shot | 52 | 0 failures |
| `batch1-grow-g4-a.test.mjs` | dash-strike、earth-stomp、ground-pound、holy-smite | 220 | 0 failures |
| `batch1-grow-g4-b.test.mjs` | ice-lance-throw、lightning-call、meteor-call | 198 | 0 failures |
| `batch1-grow-g4-c.test.mjs` | pistol-shots、rocket-launcher、meteor | 157 | 0 failures |
| `batch1-grow-g4-d.test.mjs` | fire-breath、fireball、flamethrower | 167 | 0 failures |
| `batch1-grow-g4-e.test.mjs` | arrow、bullet-tracer、energy-disc、laser-bolt | 213 | 0 failures |
| `batch1-grow-g4-f.test.mjs` | cannonball、flare、magic-missile、plasma-shot | 195 | 0 failures |
| `batch1-grow-g4-g.test.mjs` | muzzle-pistol、muzzle-shotgun、muzzle-smg、rocket | 194 | 0 failures |
| `batch1-grow-g4-h.test.mjs` | ice-lance、arcane-missiles、life-steal、soul-drain | 205 | 0 failures |
| `batch1-grow-g4-i.test.mjs` | boulder、vine-whip | 128 | 0 failures |
| `batch1-grow-g5-rep.test.mjs` | claw-swipe | 62 | 0 failures |
| `batch1-grow-g5-a.test.mjs` | dagger-flurry、double-slash、sword-slash | 167 | 0 failures |
| `batch1-grow-g5-b.test.mjs` | hammer-smash、heavy-cleave、scythe-reap | 220 | 0 failures |
| `batch1-grow-g5-c.test.mjs` | spear-sweep、spin-slash、thrust、whip-crack | 272 | 0 failures |
| `batch1-grow-g5-d.test.mjs` | blunt-hit、bullet-impact、crit-hit、hit-spark | 360 | 0 failures |
| `batch1-grow-g5-e.test.mjs` | parry、ricochet、shield-block、feather-burst | 191 | 0 failures |
| `batch1-grow-g5-f.test.mjs` | blessing、halo、heal | 124 | 0 failures |

单帧 `frameAt` + 真场景宿主渲染：全组平均 < 2ms（320×180 Node），最慢单帧 < 8.2ms，远低于 40ms 预算。

## 3. 集成步骤（集成会话执行，均未由本线改动）

### 3.1 `work/oblique/samples/index.mjs`

加入以下 import（追加到现有批量 import 之后）：
```js
import * as arrowShot from "./fx/arrow-shot.mjs";
import * as dashStrike from "./fx/dash-strike.mjs";
import * as earthStomp from "./fx/earth-stomp.mjs";
import * as groundPound from "./fx/ground-pound.mjs";
import * as holySmite from "./fx/holy-smite.mjs";
import * as iceLanceThrow from "./fx/ice-lance-throw.mjs";
import * as lightningCall from "./fx/lightning-call.mjs";
import * as meteorCall from "./fx/meteor-call.mjs";
import * as pistolShots from "./fx/pistol-shots.mjs";
import * as rocketLauncher from "./fx/rocket-launcher.mjs";
import * as fireBreath from "./fx/fire-breath.mjs";
import * as fireball from "./fx/fireball.mjs";
import * as flamethrower from "./fx/flamethrower.mjs";
import * as meteor from "./fx/meteor.mjs";
import * as iceLance from "./fx/ice-lance.mjs";
import * as arrow from "./fx/arrow.mjs";
import * as bulletTracer from "./fx/bullet-tracer.mjs";
import * as cannonball from "./fx/cannonball.mjs";
import * as energyDisc from "./fx/energy-disc.mjs";
import * as flare from "./fx/flare.mjs";
import * as laserBolt from "./fx/laser-bolt.mjs";
import * as magicMissile from "./fx/magic-missile.mjs";
import * as muzzlePistol from "./fx/muzzle-pistol.mjs";
import * as muzzleShotgun from "./fx/muzzle-shotgun.mjs";
import * as muzzleSmg from "./fx/muzzle-smg.mjs";
import * as plasmaShot from "./fx/plasma-shot.mjs";
import * as rocket from "./fx/rocket.mjs";
import * as arcaneMissiles from "./fx/arcane-missiles.mjs";
import * as lifeSteal from "./fx/life-steal.mjs";
import * as soulDrain from "./fx/soul-drain.mjs";
import * as boulder from "./fx/boulder.mjs";
import * as vineWhip from "./fx/vine-whip.mjs";
import * as clawSwipe from "./fx/claw-swipe.mjs";
import * as daggerFlurry from "./fx/dagger-flurry.mjs";
import * as doubleSlash from "./fx/double-slash.mjs";
import * as hammerSmash from "./fx/hammer-smash.mjs";
import * as heavyCleave from "./fx/heavy-cleave.mjs";
import * as scytheReap from "./fx/scythe-reap.mjs";
import * as spearSweep from "./fx/spear-sweep.mjs";
import * as spinSlash from "./fx/spin-slash.mjs";
import * as swordSlash from "./fx/sword-slash.mjs";
import * as thrust from "./fx/thrust.mjs";
import * as whipCrack from "./fx/whip-crack.mjs";
import * as bluntHit from "./fx/blunt-hit.mjs";
import * as bulletImpact from "./fx/bullet-impact.mjs";
import * as critHit from "./fx/crit-hit.mjs";
import * as hitSpark from "./fx/hit-spark.mjs";
import * as parry from "./fx/parry.mjs";
import * as ricochet from "./fx/ricochet.mjs";
import * as shieldBlock from "./fx/shield-block.mjs";
import * as blessing from "./fx/blessing.mjs";
import * as featherBurst from "./fx/feather-burst.mjs";
import * as halo from "./fx/halo.mjs";
import * as heal from "./fx/heal.mjs";
```
并把以下条目追加到 `samples` 数组末尾（顺序即交付顺序，可再排）：
```js
  arrowShot,
  dashStrike,
  earthStomp,
  groundPound,
  holySmite,
  iceLanceThrow,
  lightningCall,
  meteorCall,
  pistolShots,
  rocketLauncher,
  fireBreath,
  fireball,
  flamethrower,
  meteor,
  iceLance,
  arrow,
  bulletTracer,
  cannonball,
  energyDisc,
  flare,
  laserBolt,
  magicMissile,
  muzzlePistol,
  muzzleShotgun,
  muzzleSmg,
  plasmaShot,
  rocket,
  arcaneMissiles,
  lifeSteal,
  soulDrain,
  boulder,
  vineWhip,
  clawSwipe,
  daggerFlurry,
  doubleSlash,
  hammerSmash,
  heavyCleave,
  scytheReap,
  spearSweep,
  spinSlash,
  swordSlash,
  thrust,
  whipCrack,
  bluntHit,
  bulletImpact,
  critHit,
  hitSpark,
  parry,
  ricochet,
  shieldBlock,
  blessing,
  featherBurst,
  halo,
  heal,
```

### 3.2 `gallery/sources/oblique.mjs`

在 `entries` 数组的 `]);` 之前追加（snippet 已生成完整 `Object.freeze({...})`，含 category/tags/aliases；`perspective`/`style`/UID 由既有机制派生，`referenceEffectId` 从样板导出）：

```js
  // ---- grow line C：G4 投射/位移（32 条）与 G5 近战/命中/神圣（22 条）--------------------------
  Object.freeze({
    sampleId: "arrow-shot",
    category: "moves",
    tags: Object.freeze([...OBLIQUE, "move", "bow", "arrow", "projectile", "ranged"]),
    aliases: Object.freeze([...CN_OBLIQUE, "arrow-shot", "弓箭射击", "Arrow shot"]),
  }),
  Object.freeze({
    sampleId: "dash-strike",
    category: "moves",
    tags: Object.freeze([...OBLIQUE, "move", "melee", "sword", "dash", "crit"]),
    aliases: Object.freeze([...CN_OBLIQUE, "dash-strike", "冲刺斩", "Dash strike"]),
  }),
  Object.freeze({
    sampleId: "earth-stomp",
    category: "moves",
    tags: Object.freeze([...OBLIQUE, "move", "earth", "spell", "stomp"]),
    aliases: Object.freeze([...CN_OBLIQUE, "earth-stomp", "大地践踏", "Earth stomp"]),
  }),
  Object.freeze({
    sampleId: "ground-pound",
    category: "moves",
    tags: Object.freeze([...OBLIQUE, "move", "impact", "jump", "landing", "shockwave"]),
    aliases: Object.freeze([...CN_OBLIQUE, "ground-pound", "落地重击", "Ground pound"]),
  }),
  Object.freeze({
    sampleId: "holy-smite",
    category: "moves",
    tags: Object.freeze([...OBLIQUE, "move", "holy", "spell", "strike"]),
    aliases: Object.freeze([...CN_OBLIQUE, "holy-smite", "圣光制裁", "Holy smite"]),
  }),
  Object.freeze({
    sampleId: "ice-lance-throw",
    category: "moves",
    tags: Object.freeze([...OBLIQUE, "move", "ice", "spell", "projectile"]),
    aliases: Object.freeze([...CN_OBLIQUE, "ice-lance-throw", "冰枪投掷", "Ice lance throw"]),
  }),
  Object.freeze({
    sampleId: "lightning-call",
    category: "moves",
    tags: Object.freeze([...OBLIQUE, "move", "lightning", "spell", "strike"]),
    aliases: Object.freeze([...CN_OBLIQUE, "lightning-call", "召雷术", "Lightning call"]),
  }),
  Object.freeze({
    sampleId: "meteor-call",
    category: "moves",
    tags: Object.freeze([...OBLIQUE, "move", "fire", "spell", "meteor", "ultimate"]),
    aliases: Object.freeze([...CN_OBLIQUE, "meteor-call", "召陨术", "Meteor call"]),
  }),
  Object.freeze({
    sampleId: "pistol-shots",
    category: "moves",
    tags: Object.freeze([...OBLIQUE, "move", "gun", "pistol", "projectile", "ranged"]),
    aliases: Object.freeze([...CN_OBLIQUE, "pistol-shots", "三连枪击", "Pistol shots"]),
  }),
  Object.freeze({
    sampleId: "rocket-launcher",
    category: "moves",
    tags: Object.freeze([...OBLIQUE, "move", "gun", "rocket", "projectile", "explosion"]),
    aliases: Object.freeze([...CN_OBLIQUE, "rocket-launcher", "火箭筒", "Rocket launcher"]),
  }),
  Object.freeze({
    sampleId: "fire-breath",
    category: "fire",
    tags: Object.freeze([...OBLIQUE, "fire", "breath", "dragon", "stream", "cone"]),
    aliases: Object.freeze([...CN_OBLIQUE, "fire-breath", "火焰吐息", "Fire breath"]),
  }),
  Object.freeze({
    sampleId: "fireball",
    category: "fire",
    tags: Object.freeze([...OBLIQUE, "fire", "fireball", "projectile", "magic"]),
    aliases: Object.freeze([...CN_OBLIQUE, "fireball", "飞行火球", "Fireball"]),
  }),
  Object.freeze({
    sampleId: "flamethrower",
    category: "fire",
    tags: Object.freeze([...OBLIQUE, "fire", "flamethrower", "stream", "weapon"]),
    aliases: Object.freeze([...CN_OBLIQUE, "flamethrower", "喷火器", "Flamethrower"]),
  }),
  Object.freeze({
    sampleId: "meteor",
    category: "fire",
    tags: Object.freeze([...OBLIQUE, "fire", "meteor", "impact", "explosion", "spell", "debris"]),
    aliases: Object.freeze([...CN_OBLIQUE, "meteor", "火流星", "Meteor"]),
  }),
  Object.freeze({
    sampleId: "ice-lance",
    category: "ice",
    tags: Object.freeze([...OBLIQUE, "ice", "lance", "spear", "projectile", "magic"]),
    aliases: Object.freeze([...CN_OBLIQUE, "ice-lance", "冰矛", "Ice lance"]),
  }),
  Object.freeze({
    sampleId: "arrow",
    category: "projectiles",
    tags: Object.freeze([...OBLIQUE, "projectile", "arrow", "bow", "medieval"]),
    aliases: Object.freeze([...CN_OBLIQUE, "arrow", "箭矢飞行", "Arrow"]),
  }),
  Object.freeze({
    sampleId: "bullet-tracer",
    category: "projectiles",
    tags: Object.freeze([...OBLIQUE, "projectile", "bullet", "tracer", "gun"]),
    aliases: Object.freeze([...CN_OBLIQUE, "bullet-tracer", "曳光弹", "Bullet tracer"]),
  }),
  Object.freeze({
    sampleId: "cannonball",
    category: "projectiles",
    tags: Object.freeze([...OBLIQUE, "projectile", "cannon", "cannonball", "smoke", "flash"]),
    aliases: Object.freeze([...CN_OBLIQUE, "cannonball", "加农炮弹", "Cannon shot"]),
  }),
  Object.freeze({
    sampleId: "energy-disc",
    category: "projectiles",
    tags: Object.freeze([...OBLIQUE, "projectile", "disc", "saw", "energy", "sci-fi"]),
    aliases: Object.freeze([...CN_OBLIQUE, "energy-disc", "能量锯盘", "Energy disc"]),
  }),
  Object.freeze({
    sampleId: "flare",
    category: "projectiles",
    tags: Object.freeze([...OBLIQUE, "projectile", "flare", "signal", "fire", "smoke", "light"]),
    aliases: Object.freeze([...CN_OBLIQUE, "flare", "信号弹", "Signal flare"]),
  }),
  Object.freeze({
    sampleId: "laser-bolt",
    category: "projectiles",
    tags: Object.freeze([...OBLIQUE, "projectile", "laser", "energy", "sci-fi"]),
    aliases: Object.freeze([...CN_OBLIQUE, "laser-bolt", "激光弹", "Laser bolt"]),
  }),
  Object.freeze({
    sampleId: "magic-missile",
    category: "projectiles",
    tags: Object.freeze([...OBLIQUE, "projectile", "magic", "arcane", "missile", "spell"]),
    aliases: Object.freeze([...CN_OBLIQUE, "magic-missile", "魔法飞弹", "Magic missile"]),
  }),
  Object.freeze({
    sampleId: "muzzle-pistol",
    category: "projectiles",
    tags: Object.freeze([...OBLIQUE, "projectile", "muzzle", "gun", "pistol", "flash", "smoke", "casing"]),
    aliases: Object.freeze([...CN_OBLIQUE, "muzzle-pistol", "手枪枪口焰", "Pistol shot"]),
  }),
  Object.freeze({
    sampleId: "muzzle-shotgun",
    category: "projectiles",
    tags: Object.freeze([...OBLIQUE, "projectile", "muzzle", "gun", "shotgun", "flash", "smoke", "casing"]),
    aliases: Object.freeze([...CN_OBLIQUE, "muzzle-shotgun", "霰弹枪口焰", "Shotgun blast"]),
  }),
  Object.freeze({
    sampleId: "muzzle-smg",
    category: "projectiles",
    tags: Object.freeze([...OBLIQUE, "projectile", "muzzle", "gun", "automatic", "flash", "smoke", "casing"]),
    aliases: Object.freeze([...CN_OBLIQUE, "muzzle-smg", "冲锋枪连射枪口焰", "SMG burst"]),
  }),
  Object.freeze({
    sampleId: "plasma-shot",
    category: "projectiles",
    tags: Object.freeze([...OBLIQUE, "projectile", "plasma", "energy", "sci-fi"]),
    aliases: Object.freeze([...CN_OBLIQUE, "plasma-shot", "等离子球", "Plasma shot"]),
  }),
  Object.freeze({
    sampleId: "rocket",
    category: "projectiles",
    tags: Object.freeze([...OBLIQUE, "projectile", "rocket", "missile", "smoke", "fire"]),
    aliases: Object.freeze([...CN_OBLIQUE, "rocket", "飞行火箭", "Rocket"]),
  }),
  Object.freeze({
    sampleId: "arcane-missiles",
    category: "arcane",
    tags: Object.freeze([...OBLIQUE, "arcane", "missile", "projectile", "homing", "volley", "magic"]),
    aliases: Object.freeze([...CN_OBLIQUE, "arcane-missiles", "奥术飞弹", "Arcane missiles"]),
  }),
  Object.freeze({
    sampleId: "life-steal",
    category: "shadow",
    tags: Object.freeze([...OBLIQUE, "shadow", "life-steal", "drain", "blood", "heal", "magic"]),
    aliases: Object.freeze([...CN_OBLIQUE, "life-steal", "汲取生命", "Life steal"]),
  }),
  Object.freeze({
    sampleId: "soul-drain",
    category: "shadow",
    tags: Object.freeze([...OBLIQUE, "shadow", "soul", "drain", "necromancy", "funnel", "magic"]),
    aliases: Object.freeze([...CN_OBLIQUE, "soul-drain", "灵魂汲取", "Soul drain"]),
  }),
  Object.freeze({
    sampleId: "boulder",
    category: "nature",
    tags: Object.freeze([...OBLIQUE, "nature", "earth", "rock", "projectile", "impact"]),
    aliases: Object.freeze([...CN_OBLIQUE, "boulder", "掷巨石", "Boulder"]),
  }),
  Object.freeze({
    sampleId: "vine-whip",
    category: "nature",
    tags: Object.freeze([...OBLIQUE, "nature", "vine", "plant", "whip", "melee"]),
    aliases: Object.freeze([...CN_OBLIQUE, "vine-whip", "藤蔓鞭击", "Vine whip"]),
  }),
  Object.freeze({
    sampleId: "claw-swipe",
    category: "melee",
    tags: Object.freeze([...OBLIQUE, "melee", "claw", "swipe", "beast", "scratch", "combat"]),
    aliases: Object.freeze([...CN_OBLIQUE, "claw-swipe", "三连爪击", "Claw swipe"]),
  }),
  Object.freeze({
    sampleId: "dagger-flurry",
    category: "melee",
    tags: Object.freeze([...OBLIQUE, "melee", "slash", "dagger", "combo", "flurry", "fast", "combat"]),
    aliases: Object.freeze([...CN_OBLIQUE, "dagger-flurry", "匕首乱舞", "Dagger flurry"]),
  }),
  Object.freeze({
    sampleId: "double-slash",
    category: "melee",
    tags: Object.freeze([...OBLIQUE, "melee", "slash", "combo", "sword", "cross", "combat"]),
    aliases: Object.freeze([...CN_OBLIQUE, "double-slash", "十字双击", "Double slash"]),
  }),
  Object.freeze({
    sampleId: "hammer-smash",
    category: "melee",
    tags: Object.freeze([...OBLIQUE, "melee", "smash", "hammer", "heavy", "ground", "shockwave", "debris", "combat"]),
    aliases: Object.freeze([...CN_OBLIQUE, "hammer-smash", "战锤砸地", "Hammer smash"]),
  }),
  Object.freeze({
    sampleId: "heavy-cleave",
    category: "melee",
    tags: Object.freeze([...OBLIQUE, "melee", "slash", "cleave", "axe", "heavy", "ground", "fire", "combat"]),
    aliases: Object.freeze([...CN_OBLIQUE, "heavy-cleave", "重劈·柴刀落", "Heavy cleave"]),
  }),
  Object.freeze({
    sampleId: "scythe-reap",
    category: "melee",
    tags: Object.freeze([...OBLIQUE, "melee", "scythe", "reap", "dark", "ghost", "death", "slash", "combat"]),
    aliases: Object.freeze([...CN_OBLIQUE, "scythe-reap", "巨镰收割", "Scythe reap"]),
  }),
  Object.freeze({
    sampleId: "spear-sweep",
    category: "melee",
    tags: Object.freeze([...OBLIQUE, "melee", "sweep", "spear", "polearm", "low", "aoe", "ground", "dust", "combat"]),
    aliases: Object.freeze([...CN_OBLIQUE, "spear-sweep", "长枪低扫·掠地", "Spear sweep"]),
  }),
  Object.freeze({
    sampleId: "spin-slash",
    category: "melee",
    tags: Object.freeze([...OBLIQUE, "melee", "slash", "spin", "sword", "aoe", "combat"]),
    aliases: Object.freeze([...CN_OBLIQUE, "spin-slash", "旋斩·环身", "Spin slash"]),
  }),
  Object.freeze({
    sampleId: "sword-slash",
    category: "melee",
    tags: Object.freeze([...OBLIQUE, "melee", "slash", "sword", "combat"]),
    aliases: Object.freeze([...CN_OBLIQUE, "sword-slash", "拔刀斩·新月", "Sword slash"]),
  }),
  Object.freeze({
    sampleId: "thrust",
    category: "melee",
    tags: Object.freeze([...OBLIQUE, "melee", "thrust", "stab", "spear", "rapier", "pierce", "combat"]),
    aliases: Object.freeze([...CN_OBLIQUE, "thrust", "突刺·贯点", "Thrust"]),
  }),
  Object.freeze({
    sampleId: "whip-crack",
    category: "melee",
    tags: Object.freeze([...OBLIQUE, "melee", "whip", "crack", "lash", "combat"]),
    aliases: Object.freeze([...CN_OBLIQUE, "whip-crack", "鞭击·裂空", "Whip crack"]),
  }),
  Object.freeze({
    sampleId: "blunt-hit",
    category: "impacts",
    tags: Object.freeze([...OBLIQUE, "impact", "hit", "blunt", "punch", "club", "thump", "dust", "comic"]),
    aliases: Object.freeze([...CN_OBLIQUE, "blunt-hit", "钝击", "Blunt hit"]),
  }),
  Object.freeze({
    sampleId: "bullet-impact",
    category: "impacts",
    tags: Object.freeze([...OBLIQUE, "impact", "bullet", "gun", "wall", "sparks", "debris"]),
    aliases: Object.freeze([...CN_OBLIQUE, "bullet-impact", "子弹命中", "Bullet impact"]),
  }),
  Object.freeze({
    sampleId: "crit-hit",
    category: "impacts",
    tags: Object.freeze([...OBLIQUE, "impact", "hit", "crit", "critical", "combat"]),
    aliases: Object.freeze([...CN_OBLIQUE, "crit-hit", "暴击命中", "Critical hit"]),
  }),
  Object.freeze({
    sampleId: "hit-spark",
    category: "impacts",
    tags: Object.freeze([...OBLIQUE, "impact", "hit", "spark", "combat"]),
    aliases: Object.freeze([...CN_OBLIQUE, "hit-spark", "命中火花", "Hit spark"]),
  }),
  Object.freeze({
    sampleId: "parry",
    category: "impacts",
    tags: Object.freeze([...OBLIQUE, "impact", "parry", "block", "clash", "sword", "metal", "sparks"]),
    aliases: Object.freeze([...CN_OBLIQUE, "parry", "格挡火花", "Parry"]),
  }),
  Object.freeze({
    sampleId: "ricochet",
    category: "impacts",
    tags: Object.freeze([...OBLIQUE, "impact", "ricochet", "bullet", "tracer", "sparks", "ground"]),
    aliases: Object.freeze([...CN_OBLIQUE, "ricochet", "跳弹", "Ricochet"]),
  }),
  Object.freeze({
    sampleId: "shield-block",
    category: "impacts",
    tags: Object.freeze([...OBLIQUE, "impact", "block", "shield", "barrier", "energy", "ripple", "actor"]),
    aliases: Object.freeze([...CN_OBLIQUE, "shield-block", "能量护罩格挡", "Shield block"]),
  }),
  Object.freeze({
    sampleId: "blessing",
    category: "holy",
    tags: Object.freeze([...OBLIQUE, "holy", "blessing", "buff", "light", "sparkle", "character"]),
    aliases: Object.freeze([...CN_OBLIQUE, "blessing", "圣光祝福", "Blessing"]),
  }),
  Object.freeze({
    sampleId: "feather-burst",
    category: "holy",
    tags: Object.freeze([...OBLIQUE, "holy", "feather", "burst", "poof", "angel", "bird"]),
    aliases: Object.freeze([...CN_OBLIQUE, "feather-burst", "羽毛迸发", "Feather burst"]),
  }),
  Object.freeze({
    sampleId: "halo",
    category: "holy",
    tags: Object.freeze([...OBLIQUE, "holy", "halo", "saint", "buff", "glow", "character"]),
    aliases: Object.freeze([...CN_OBLIQUE, "halo", "圣光环", "Halo"]),
  }),
  Object.freeze({
    sampleId: "heal",
    category: "holy",
    tags: Object.freeze([...OBLIQUE, "holy", "heal", "restore", "buff", "petals", "hearts", "character"]),
    aliases: Object.freeze([...CN_OBLIQUE, "heal", "治疗术", "Heal"]),
  }),
```

注意：`meteor`（fire/meteor）与 `meteor-call`（moves/meteor-call）、`fireball` 与 `fireball-throw`、`ice-lance` 与 `ice-lance-throw`、`rocket` 与 `rocket-launcher`、`heal` 与 `heal-aoe` 是不同条目，UID 均为 `code-fx:oblique/<sampleId>`。

### 3.3 测试接线

- `work/oblique/samples/test.mjs` 的 `GROUP_SUITES` 追加 17 个 part 套件名（或只加 2 个组门禁 `batch1-grow-g4` / `batch1-grow-g5`，组门禁内部会 import 全部 part 套件）。
- 官方 `batch1-generic.test.mjs` 会对注册后的所有 loop 样板跑 data-driven 循环驱动；本线 54 条已按同口径 dry-run 全绿，无需改动该文件。

### 3.4 覆盖账本与画廊产物

- `gallery/coverage/animation-coverage.json`：`additions` 追加 54 条（UID `code-fx:oblique/<sampleId>`，baseline 1751 不可动）；当前斜俯视 23 + 54 = 77 条，总数以构建为准。
- 依次运行：`node gallery/build.mjs`（含 5b 交付覆盖门禁 + 离线媒体解码）、`node gallery/test/effect-coverage.test.mjs`（10 checks）、`node gallery/test/offline-media.test.mjs`、`node gallery/tools/audit-coverage.mjs --check`；把 `gallery/index.html` / `gallery/manifest.json` 与源码同提交。

### 3.5 vendor PROVENANCE

把 `work/tmp/PROVENANCE-GROW-C.md` 的「Grow line C additions」整节追加到 `work/oblique/samples/vendor/pixelfx/PROVENANCE.md`（72 个 blob 的字节数 + sha256，16 个 batch-1 既有文件已校验 byte-identical 未重写）；`work/tmp/g4g5-vendor-provenance.json` 为机器可读报告。

### 3.6 浏览器证据

集成后由 lead 在画廊（file:// + HTTP 子路径）做 54 条实时播放与横版原版对照抽查；本线只交付 Node 真宿主验证与 `createReferencePlayer` 冒烟。

## 4. 逐条登记信息（sampleId / 上游 UID / 分类 / loop+duration / 行数 / 关键时间点）

### G4 samples

| sampleId | upstream UID | category | loop/duration | source lines | keyframes | specialty assertions / notes |
|---|---|---|---|---:|---|---|
| `arrow-shot` | `pixelfx:moves/arrow-shot` | moves | once 1.9s | 693 | 0.1s 举弓；0.34s 拉满弓；0.56s 松弦（取手部挂点）；0.68s 飞行中段；0.8s 命中（受击点）；1.1s 火花/热屑收束；1.62s 尘土落定 | 见 `test/batch1-grow-g4-*.test.mjs` |
| `dash-strike` | `pixelfx:moves/dash-strike` | moves | once 2.3s | 667 | 0s 起手·压低蓄力；0.16s 突进斩（冲刺落点）；0.22s 暴击命中；0.7s 命中余波；1.4s 起跳回撤；1.74s 落回起点；2.1s 收势 | 见 `test/batch1-grow-g4-*.test.mjs` |
| `earth-stomp` | `pixelfx:moves/earth-stomp` | moves | once 2.4s | 783 | 0s 抬膝蓄力；0.06s 跺地（脚下尘环）；0.28s 裂纹波推进中；0.49s 石刺在目标脚下爆出；0.72s 碎石飞散 / 目标击退；1.2s 裂纹冷却；2s 尘土落定 | 见 `test/batch1-grow-g4-*.test.mjs` |
| `ground-pound` | `pixelfx:moves/ground-pound` | moves | once 2.6s | 701 | 0.03s 起跳；0.32s 腾空最高点；0.62s 落地（实际脚点）；0.76s 第一道波扫过目标；1.06s 第二道波扫过目标；1.5s 碎石落定；2.2s 尘土沉降 | 见 `test/batch1-grow-g4-*.test.mjs` |
| `holy-smite` | `pixelfx:moves/holy-smite` | moves | once 2.8s | 614 | 0.1s 预警光环出现；0.4s 光环收拢 / 光锤开始下落；0.47s 光锤命中（受击点）；0.6s 冲击环扩散 / 光柱余辉；1s 地裂冷却；1.8s 光尘飘落；2.5s 余波收尾 | 见 `test/batch1-grow-g4-*.test.mjs` |
| `ice-lance-throw` | `pixelfx:moves/ice-lance-throw` | moves | once 2.8s | 822 | 0.06s 冰霜开始汇聚；0.72s 冰枪成形（满蓄力）；0.8s 掷出（取手部挂点）；0.97s 飞行中段（高度弧顶点）；1.14s 命中（受击点 / 脚点霜冻）；1.35s 雪花爆展开、冰片落地；2.2s 霜面冷却 / 余霜收尾 | 见 `test/batch1-grow-g4-*.test.mjs` |
| `lightning-call` | `pixelfx:moves/lightning-call` | moves | once 3s | 889 | 0.12s 施法举臂 / 符文开始显形；0.48s 先导雷自上探下；0.76s 落雷命中（受击点 / 脚点焦痕）；1.04s 第一次余震；1.26s 第二次余震；1.7s 通道冷却 / 余电散去；2.5s 焦痕余烟收尾 | 见 `test/batch1-grow-g4-*.test.mjs` |
| `meteor-call` | `pixelfx:moves/meteor-call` | moves | once 3.6s | 987 | 0s 魔法阵开始绘制；0.42s 外环/内环画出；1s 符文依次点亮；1.43s 陨石出现在高空；1.52s 指向：法阵闪白、光柱升起；2.05s 陨石命中（受击点 / 陨坑）；2.8s 爆炸冷却、碎片落定 | 见 `test/batch1-grow-g4-*.test.mjs` |
| `pistol-shots` | `pixelfx:moves/pistol-shots` | moves | once 2.6s | 709 | 0.14s 第一发出手；0.26s 第一发命中；0.42s 第二发出手；0.54s 第二发命中；0.7s 第三发出手；0.82s 第三发命中；1.4s 余波 / 弹壳落定 | 见 `test/batch1-grow-g4-*.test.mjs` |
| `rocket-launcher` | `pixelfx:moves/rocket-launcher` | moves | once 3.2s | 1030 | 0.3s 蹲姿举筒（瞄准）；0.6s 发射（取手部挂点）；0.9s 火箭飞行中段；1.16s 命中（取受击点）；1.45s 火球 / 烟柱；2.2s 碎石落定 / 焦痕；3s 余烬冷却 | 见 `test/batch1-grow-g4-*.test.mjs` |
| `fire-breath` | `pixelfx:fire/fire-breath` | fire | loop 1.5s | 691 | 0.18s 喉部白热喷出；0.44s 火锥最盛 / 咆哮峰值；0.7s 边缘火星前抛；0.97s 锥体冷却成烟；1.24s 余烬上飘；1.44s 接缝前的最后一阵 | 见 `test/batch1-grow-g4-*.test.mjs` |
| `fireball` | `pixelfx:fire/fireball` | fire | loop 1.2s | 566 | 0.05s 实例在手中点燃（出生闪光）；0.28s 白热头 + 火焰冠；0.55s 长尾火流冷却成烟；0.81s 接近受击点；0.98s 命中爆炸（固定捕获受击点）；1.14s 下一个实例接替 / 循环接缝 | 见 `test/batch1-grow-g4-*.test.mjs` |
| `flamethrower` | `pixelfx:fire/flamethrower` | fire | loop 1.6s | 624 | 0.16s 蓝色引燃点 / 主流喷出；0.4s 涌动沿流而下；0.55s 呛咳：流量骤降；0.78s 反冲回涌；1.06s 末端上卷成烟 / 燃滴下坠；1.42s 接缝前的稳定喷射 | 见 `test/batch1-grow-g4-*.test.mjs` |
| `meteor` | `pixelfx:fire/meteor` | fire | once 3.4s | 1040 | 0.15s 流星进入画面（左上高点）；0.38s 加速坠落 / 拖火尾；0.62s 命中（取受击点）；0.8s 火球 / 石块抛出；1.4s 碎片落地弹跳；2.2s 陨坑冷却；3.1s 余烬 / 焦痕 | 见 `test/batch1-grow-g4-*.test.mjs` |
| `ice-lance` | `pixelfx:ice/ice-lance` | ice | loop 0.8s | 671 | 0.04s 实例在手中凝成（出生闪光）；0.2s 冰矛飞行 / 体内光脉；0.38s 冷气环从尖端剥落；0.55s 霜晶脱落 / 霜雾尾迹；0.63s 命中冷爆（固定捕获受击点）；0.78s 下一实例接替 / 循环接缝 | 见 `test/batch1-grow-g4-*.test.mjs` |
| `arrow` | `pixelfx:projectiles/arrow` | projectiles | loop 0.6s | 581 | 0.04s 出膛闪光（手部）；0.18s 第一支飞行中段；0.4s 空气流线拉开；0.52s 命中点小爆；0.58s 循环接缝前 | 见 `test/batch1-grow-g4-*.test.mjs` |
| `bullet-tracer` | `pixelfx:projectiles/bullet-tracer` | projectiles | loop 0.6s | 615 | 0.03s 枪口闪光（手部）；0.15s 曳光拉开；0.33s 弹头飞行中段；0.48s 末端冷却成红；0.57s 命中爆点 | 见 `test/batch1-grow-g4-*.test.mjs` |
| `cannonball` | `pixelfx:projectiles/cannonball` | projectiles | once 2.8s | 907 | 0.03s 炮口白闪 + 火舌；0.2s 炮弹离膛 / 爬升；0.45s 飞行中段 / 浓烟尾迹；0.85s 命中受击点；1.05s 冲击环 + 扬尘；1.8s 烟柱 / 余烬；2.75s 尾段冷却（结束清空） | 见 `test/batch1-grow-g4-*.test.mjs` |
| `energy-disc` | `pixelfx:projectiles/energy-disc` | projectiles | loop 0.5s | 608 | 0.03s 出膛能量闪（手部）；0.13s 锯盘加速旋转；0.27s 螺旋臂与切线火花；0.4s 轮缘速度线拉开；0.47s 命中能量爆点 | 见 `test/batch1-grow-g4-*.test.mjs` |
| `flare` | `pixelfx:projectiles/flare` | projectiles | once 3.2s | 709 | 0.12s 手部点火 / 离手；0.5s 上升拖烟；0.85s 爆开成红色脉冲星；1.5s 悬挂燃烧 / 滴落火星；2.6s 红光照烟 / 冷却；3.12s 闪烁熄灭（结束清空） | 见 `test/batch1-grow-g4-*.test.mjs` |
| `laser-bolt` | `pixelfx:projectiles/laser-bolt` | projectiles | loop 0.5s | 566 | 0.02s 枪口红闪（手部）；0.1s 白热芯圆头出膛；0.22s 行进脉冲；0.36s 尾端虚线冷却；0.47s 命中星芒 | 见 `test/batch1-grow-g4-*.test.mjs` |
| `magic-missile` | `pixelfx:projectiles/magic-missile` | projectiles | once 1.9s | 744 | 0.1s 手部聚能；0.2s 聚满 / 出手（固定捕获手部）；0.45s 编织飞行中段；0.66s 接近受击点；0.82s 命中星爆（固定捕获受击点）；1.2s 星点余波；1.85s 尾段冷却 / 结束清空 | 见 `test/batch1-grow-g4-*.test.mjs` |
| `muzzle-pistol` | `pixelfx:projectiles/muzzle-pistol` | projectiles | once 1.8s | 761 | 0s 枪口白芯尖闪（取当前手部）；0.06s 火星前抛；0.3s 上卷烟钩；0.82s 弹壳首次落地反弹；1.24s 弹壳滑停；1.76s 余烟收尾 | 见 `test/batch1-grow-g4-*.test.mjs` |
| `muzzle-shotgun` | `pixelfx:projectiles/muzzle-shotgun` | projectiles | once 2.4s | 857 | 0s 白热扇焰（取当前手部）；0.05s 宽扇展开；0.12s 弹丸流线离膛；0.42s 泵动弹壳；0.9s 浓烟翻滚；1.5s 弹壳落定；2.2s 余烟压尾 | 见 `test/batch1-grow-g4-*.test.mjs` |
| `muzzle-smg` | `pixelfx:projectiles/muzzle-smg` | projectiles | loop 1s | 718 | 0s 第 1 发白芯尖闪（取当前手部）；0.03333333333333333s 闪焰冷却帧；0.08333333333333333s 第 2 发（相位 1/12s）；0.42s 烟缕堆积；0.71s 弹壳落地弹跳；0.95s 弹壳滑停 / 循环接缝前 | 见 `test/batch1-grow-g4-*.test.mjs` |
| `plasma-shot` | `pixelfx:projectiles/plasma-shot` | projectiles | loop 0.8s | 614 | 0.06s 实例在手中点燃（出生闪光）；0.18s 核内热结翻涌；0.3s 表皮电弧 / 离子尾迹；0.48s 尾部缩颈液滴冷却；0.62s 命中闪光（固定捕获受击点）；0.76s 下一个实例接替 / 循环接缝 | 见 `test/batch1-grow-g4-*.test.mjs` |
| `rocket` | `pixelfx:projectiles/rocket` | projectiles | loop 1.2s | 690 | 0s 实例在手中点火（出生闪光）；0.13s 喷焰 + 激波菱形；0.36s 浓烟拖尾拉开；0.6s 第二实例接替（错相 1/2 周期）；0.9s 本体俯冲 / 接近受击点；1.13s 命中爆点（固定捕获受击点） | 见 `test/batch1-grow-g4-*.test.mjs` |
| `arcane-missiles` | `pixelfx:arcane/arcane-missiles` | arcane | once 1.75s | 694 | 0.05s 第一发离手（扇出）；0.25s 五发全部在手 / 锁定括号收拢；0.55s 扭转光带飞行；0.77s 第一发命中（受击点）；1.08s 第四发命中；1.2s 末发命中 / 锁定释放；1.62s 奥术余尘收尾 | 见 `test/batch1-grow-g4-*.test.mjs` |
| `life-steal` | `pixelfx:shadow/life-steal` | shadow | once 2.2s | 587 | 0.01s 目标被击中 / 七颗血球迸出；0.3s 血球减速悬停；0.6s 第一颗回吸；0.95s 彗尾回吸 / 施法者开始泛红；1.4s 泛红峰值；1.9s 血渍冷却 / 余烬 | 见 `test/batch1-grow-g4-*.test.mjs` |
| `soul-drain` | `pixelfx:shadow/soul-drain` | shadow | loop 3.2s | 562 | 0.16s 第一条灵魂被抽出；0.62s 灵魂沿漏斗下坠；1.05s 第一次落地 / 容器泛紫；1.8s 连续抽取与漏斗流光；2.6s 第三次落地脉冲；3.14s 第四条灵魂入瓶 / 循环接缝 | 见 `test/batch1-grow-g4-*.test.mjs` |
| `boulder` | `pixelfx:nature/boulder` | nature | once 2.3s | 1017 | 0.06s 出手（取手部挂点）；0.2s 飞行中段 / 高度弧；0.479s 命中（受击点）；0.62s 碎石展开 + 白闪消退；1.05s 尘浪扩散；1.68s 碎石落定；2.18s 尘降收尾 | 见 `test/batch1-grow-g4-*.test.mjs` |
| `vine-whip` | `pixelfx:nature/vine-whip` | nature | once 1.4s | 974 | 0.04s 破土爆出；0.2s 后仰蓄力；0.36s 起鞭（波沿藤身传播）；0.5556s 鞭梢抽中受击点；0.72s 冷却色痕 / 汁液飞散；1.02s 回收下垂；1.18s 缩回土中 | 见 `test/batch1-grow-g4-*.test.mjs` |

### G5 samples

| sampleId | upstream UID | category | loop/duration | source lines | keyframes | specialty assertions / notes |
|---|---|---|---|---:|---|---|
| `claw-swipe` | `pixelfx:melee/claw-swipe` | melee | once 0.9s | 537 | 0s 起爪；0.04s 第一道爪痕命中；0.08s 第二道爪痕命中；0.12s 第三道爪痕命中；0.16s 开始从两端闭合；0.46s 完全闭合 / 红疤；0.66s 热屑与尘土落定 | 见 `test/batch1-grow-g5-*.test.mjs` |
| `dagger-flurry` | `pixelfx:melee/dagger-flurry` | melee | once 0.95s | 790 | 0s 起手·首斩；0.05s 第一道小斩命中；0.215s 乱舞中段；0.38s 末道小斩命中；0.43s 大斩收尾；0.6s 冷却余痕；0.92s 收尾 | 见 `test/batch1-grow-g5-*.test.mjs` |
| `double-slash` | `pixelfx:melee/double-slash` | melee | once 0.8s | 830 | 0s 下劈起手；0.06s 下劈命中；0.16s 上撩命中·X 合拢；0.3s 冷却拖尾；0.52s 点状 X 余痕；0.76s 收尾 | 见 `test/batch1-grow-g5-*.test.mjs` |
| `hammer-smash` | `pixelfx:melee/hammer-smash` | melee | once 2s | 1160 | 0.02s 抡锤起势；0.15s 落锤砸地；0.2s 力场圆顶展开；0.45s 射线 / 碎石弹跳；0.9s 扬尘滚动；1.5s 裂纹冷却；1.9s 尘土落定 | 见 `test/batch1-grow-g5-*.test.mjs` |
| `heavy-cleave` | `pixelfx:melee/heavy-cleave` | melee | once 1.9s | 1057 | 0.08s 举刀蓄热；0.2s 头顶寒光；0.335s 劈地命中；0.4s 白砸星 / 裂纹炸开；0.6s 双向尘浪 / 石块弹跳；1.1s 裂纹冷却 / 余烬上升；1.8s 余烬收尾 | 见 `test/batch1-grow-g5-*.test.mjs` |
| `scythe-reap` | `pixelfx:melee/scythe-reap` | melee | once 2.1s | 738 | 0.08s 起挥；0.14s 命中；0.42s 悬停；0.56s 开始撕裂；0.9s 卷须 / 冷雾；1.11s 新月散尽；2s 余雾飘散 | 见 `test/batch1-grow-g5-*.test.mjs` |
| `spear-sweep` | `pixelfx:melee/spear-sweep` | melee | once 1.5s | 623 | 0s 起手·枪身收于身后；0.1s 低扫命中；0.22s 命中停顿结束；0.3s 弧光扫尽；0.6s 尘浪滚动；1.1s 砂砾落定；1.5s 收势 | 见 `test/batch1-grow-g5-*.test.mjs` |
| `spin-slash` | `pixelfx:melee/spin-slash` | melee | once 0.8s | 630 | 0s 起手·刀刃在身前；0.09s 绕到身后；0.17s 合环·白闪命中；0.29s 白闪消退；0.47s 环痕碎成点；0.63s 点状环痕散尽；0.8s 收势 | 见 `test/batch1-grow-g5-*.test.mjs` |
| `sword-slash` | `pixelfx:melee/sword-slash` | melee | once 0.75s | 677 | 0s 收刀蓄势；0.03s 新月甩出（第一帧）；0.06s 命中·白热停顿；0.2s 命中停顿结束；0.32s 冷却拖尾；0.55s 深蓝残痕；0.72s 收尾 | 见 `test/batch1-grow-g5-*.test.mjs` |
| `thrust` | `pixelfx:melee/thrust` | melee | once 0.75s | 624 | 0s 起手·收枪于腰；0.04s 枪尖蓄光；0.07s 突刺命中；0.13s 命中停顿结束；0.33s 收枪完成；0.55s 火花落定；0.75s 收势 | 见 `test/batch1-grow-g5-*.test.mjs` |
| `whip-crack` | `pixelfx:melee/whip-crack` | melee | once 0.85s | 634 | 0s 起手·甩鞭；0.1s 鞭圈沿长度加速；0.21s 鞭梢翻转发白爆；0.31s 命中停顿结束；0.44s 鞭身回缩；0.62s 烟尘扩散；0.85s 收势 | 见 `test/batch1-grow-g5-*.test.mjs` |
| `blunt-hit` | `pixelfx:impacts/blunt-hit` | impacts | once 0.9s | 693 | 0s 起手（命中前 0.03s 预警）；0.03s 钝击命中（受击点定帧）；0.06s 白热块状团 + 楔形墨刺外戳；0.12s 奶油色冷却 / 压扁尘环膨胀；0.32s 尘环外扩 / 土块下落；0.6s 土块落地弹跳；0.86s 暖光散尽 | 见 `test/batch1-grow-g5-*.test.mjs` |
| `bullet-impact` | `pixelfx:impacts/bullet-impact` | impacts | once 1.4s | 807 | 0s 起手（弹道曳光接近）；0.03s 命中墙面（受击点定帧）；0.06s 白热半星 / 火花锥；0.16s 半星展开 / 碎屑弹起；0.3s 砂尘漂散 / 弹孔冷却；0.62s 碎屑落地弹跳；1.3s 弹孔焦痕收尾 | 见 `test/batch1-grow-g5-*.test.mjs` |
| `crit-hit` | `pixelfx:impacts/crit-hit` | impacts | once 0.9s | 848 | 0s 起手（暴击白芒凝聚）；0.03s 暴击命中（受击点定帧）；0.06s 锯齿星爆白色砸入；0.15s 环破碎成飞弧；0.32s 拉丝火花 / 碎片飞散；0.55s 碎片落地；0.86s 光晕冷却 | 见 `test/batch1-grow-g5-*.test.mjs` |
| `hit-spark` | `pixelfx:impacts/hit-spark` | impacts | once 0.5s | 644 | 0s 起手（火星接近）；0.03s 命中：十字闪光 + 白菱形核心；0.058s 十字收窄 / 长射线点火；0.092s 只剩长射线燃烧；0.2s 火花锥 / 热屑下落；0.44s 热屑落地弹跳收尾 | 见 `test/batch1-grow-g5-*.test.mjs` |
| `parry` | `pixelfx:impacts/parry` | impacts | once 1s | 723 | 0s 双刃收势（手部蓄势光点）；0.05s 接触：X 刃光闪白（固定时刻捕获）；0.09s 白色四角星 / 星环出环；0.25s 星环碎裂成飞弧；0.45s 金色火花扇到顶；0.72s 火花雨落 / 贴地弹跳；0.95s 余烬落定 | 见 `test/batch1-grow-g5-*.test.mjs` |
| `ricochet` | `pixelfx:impacts/ricochet` | impacts | once 1.1s | 760 | 0s 曳光进入画面（高空斜射）；0.05s 命中地面：白热星 + 跳飞；0.09s 弹丸拉尾出画；0.2s 擦痕点亮到全长；0.45s 贴地火花连跳；0.8s 擦痕远端冷却；1.05s 余烬落定 | 见 `test/batch1-grow-g5-*.test.mjs` |
| `shield-block` | `pixelfx:impacts/shield-block` | impacts | once 1.1s | 757 | 0s 护罩成形（网格点亮）；0.05s 命中盾面：白闪 + 火花斜飞；0.16s 第二圈涟漪跑开；0.5s 护罩保持（网格流光）；0.65s 开始逐格熄灭；0.9s 光屑升腾 / 罩体将尽；1.05s 地面余光收尾 | 见 `test/batch1-grow-g5-*.test.mjs` |
| `blessing` | `pixelfx:holy/blessing` | holy | loop 3s | 255 | 0s 光锥就位；0.75s 光尘下落；1.5s 光锥呼吸 / 光池涨落；2.25s 光尘落肩熄灭；3s 循环回到起点 | 见 `test/batch1-grow-g5-*.test.mjs` |
| `feather-burst` | `pixelfx:holy/feather-burst` | holy | once 3s | 615 | 0s 蓄势：头顶聚起微光；0.06s 白色烟雾爆开（POP）；0.18s 烟球展开 / 空气环扩散；0.45s 羽毛急刹后开始摇摆；1.2s 摇摆下沉 / 绒毛飘落；2.1s 羽毛淡出；2.8s 最后的绒毛与余温 | 见 `test/batch1-grow-g5-*.test.mjs` |
| `halo` | `pixelfx:holy/halo` | holy | loop 2s | 223 | 0s 光环浮现；0.5s 流光起跑；1s 流光半圈 / 细尘飘落；1.5s 头部受光；2s 循环回到起点 | 见 `test/batch1-grow-g5-*.test.mjs` |
| `heal` | `pixelfx:holy/heal` | holy | once 1.9s | 339 | 0s 光瓣绽放；0.16s 光环起升；0.5s 上升至胸口 / 光点起旋；0.74s 光环到顶；1.1s 光点螺旋上升；1.5s 光点爆成心形；1.86s 光屑收尾 | 见 `test/batch1-grow-g5-*.test.mjs` |

## 5. 与上游的差异与设计决策（汇总）

1. **压缩收尾**（命中/发射拍不压缩，`description` 与 `keyframes` 已注明上游秒数）：

| sampleId | 上游 | 交付 | 理由 |
|---|---:|---:|---|
| `earth-stomp` | 3.46s | 2.4s | 长尾余波压缩，保留全部关键拍 |
| `ground-pound` | 3.82s | 2.6s | 长尾余波压缩，保留全部关键拍 |
| `ice-lance-throw` | 4.34s | 2.8s | 长尾余波压缩，保留全部关键拍 |
| `meteor-call` | 6.43s | 3.6s | 长尾余波压缩，保留全部关键拍 |
| `rocket-launcher` | 6.56s | 3.2s | 长尾余波压缩，保留全部关键拍 |
| `meteor` | 5s | 3.4s | 长尾余波压缩，保留全部关键拍 |
| `cannonball` | 3.8s | 2.8s | 长尾余波压缩，保留全部关键拍 |
| `flare` | 5s | 3.2s | 长尾余波压缩，保留全部关键拍 |
| `muzzle-shotgun` | 3.2s | 2.4s | 长尾余波压缩，保留全部关键拍 |

2. **近战/命中类目标编近**：G5 全部 melee/impacts、`dash-strike`、`earth-stomp`、`ground-pound` 用 `scene.target.moveAt(t,{facing})` 把受击者编到施法者面前 26–34 世界单位，并在命中后沿 facing 击退（上游侧视固定屏幕坐标）；`caster.moveAt` 用于突进/跳跃/后坐（`dash-strike`/`ground-pound`/`thrust`/`tweaker` 等按样板的 `debug`/文件头说明）。
3. **远程投射 loop 的填充方式**：`projectiles/*` 与火球/冰矛/等离子/火箭 loop 用 2–3 个错相实例填满上游周期，出生/命中闪光掩盖接缝（上游是单发横穿并被卷屏掩盖）。
4. **循环接缝口径**：全部 loop 采用毫秒量化 `loopTime`（campfire 先例），`hash(t)=hash(t+D)=hash(t+2D)` **effect-only trace** 逐位相等（整帧含呼吸角色精灵，本非周期）。
5. **角色皮肤染色/屏幕震动/人物姿势**：上游 `skin:"ice"|"shock"|"char"`、hit-stop shake、人物挥砍姿势属于宿主角色表演层，斜俯视样板以 `characterPixels` 重着色（`life-steal` 有 fallback）或程序化冷雾/余电/焦痕替代；不新增宿主能力。
6. **世界固定条目**：`feather-burst` 径向对称、八方向帧完全一致（组门禁 WORLD_FIXED 豁免）；`blessing`/`halo`/`heal` 锚定施法者 facing 相关挂点，八方向帧有差异。
7. **`spin-slash` 前后分层挂 `caster`**（环身绕施法者腰），`sword-combo` 类既有语义一致；`target` 只承载命中星爆。
8. **`double-slash` 正南/正北投影退化**：世界空间 X 精确，但 `facing×up` 竖直平面在南北朝向投影成竖线，两臂夹角收拢（6/8 方向 >20°）；与 batch-1 既有竖直平面弧行为一致，非缺陷。

## 6. 共用能力缺口

**无需新增共用能力**：54 条只使用现有 `lib/math|pixel|scene|refplayer`、宿主 `project/resolveAnchor/buildPlan/renderPlan`、`scene.caster|target.moveAt`、`actor+relativeOrder`、`replaceActor`（未用）、可选 `characterPixels`（`life-steal` 带 fallback）。

可选的未来增强（非本线阻塞）：宿主相机 shake/hit-stop 与角色 tint 通道可让重武器/属性伤害的表现更贴近上游；当前以程序化替代并通过验收。

## 7. 原始分包含义

| 原始 part | sampleIds | 上游类别 |
|---|---|---|
| `batch1-grow-g4-rep` | 见对应 test 文件 / §4 表 | — |
| `batch1-grow-g4-a` | 见对应 test 文件 / §4 表 | — |
| `batch1-grow-g4-b` | 见对应 test 文件 / §4 表 | — |
| `batch1-grow-g4-c` | 见对应 test 文件 / §4 表 | — |
| `batch1-grow-g4-d` | 见对应 test 文件 / §4 表 | — |
| `batch1-grow-g4-e` | 见对应 test 文件 / §4 表 | — |
| `batch1-grow-g4-f` | 见对应 test 文件 / §4 表 | — |
| `batch1-grow-g4-g` | 见对应 test 文件 / §4 表 | — |
| `batch1-grow-g4-h` | 见对应 test 文件 / §4 表 | — |
| `batch1-grow-g4-i` | 见对应 test 文件 / §4 表 | — |
| `batch1-grow-g5-rep` | 见对应 test 文件 / §4 表 | — |
| `batch1-grow-g5-a` | 见对应 test 文件 / §4 表 | — |
| `batch1-grow-g5-b` | 见对应 test 文件 / §4 表 | — |
| `batch1-grow-g5-c` | 见对应 test 文件 / §4 表 | — |
| `batch1-grow-g5-d` | 见对应 test 文件 / §4 表 | — |
| `batch1-grow-g5-e` | 见对应 test 文件 / §4 表 | — |
| `batch1-grow-g5-f` | 见对应 test 文件 / §4 表 | — |

## 8. 仓库状态与注意事项

- 工作树保持 detached HEAD `f73b1f7`，**未执行任何 git add/commit/push**；`git status` 中**没有任何已跟踪文件被修改**，全部改动都是新增未跟踪文件：54 个 fx、18 个测试套件、72 个 vendor 参考源码（含 16 个 batch-1 既有文件未重写）。
- 本工作树内的共享文件（index.mjs / test.mjs / lib / scene / gallery / docs / BATCH1-*.md）**零改动**，由集成会话按 §3 接线。
- 编码审计：77 个 fx 文件与 19 个新增 grow 测试文件均为合法 UTF-8（0 个 U+FFFD）。既有文件 `work/oblique/samples/test/batch1-loop.test.mjs` 在基线 `f73b1f7` 中已含 7 个 U+FFFD（历史遗留、非本线改动），集成时可顺手修复。
- 一次性条目在 `duration` 时刻返回 `[]`、`duration-ε` 仍有可见内容；循环条目毫秒量化、跨两个周期 effect-only hash 逐位相等——两组门禁与 dry-run 已逐条实测。
