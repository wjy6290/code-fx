## inventory
- matrix groups: G7 / G9 / GP2; expected 29, delivered 27, missing 2
- missing: pixelfx:critters/fish-school (GP2), pixelfx:critters/jellyfish (GP2)

| sampleId | upstream UID | category | duration | loop | kf | lines | suites | 中文名 |
|---|---|---|---:|---|---:|---:|---|---|
| bird | pixelfx:critters/bird | critters | 2.4 | loop | 6 | 486 | grow-critters-fly-a | 蓝歌雀 |
| butterfly | pixelfx:critters/butterfly | critters | 3.2 | loop | 6 | 439 | grow-critters-fly-a | 虹彩蝶 |
| eyeball | pixelfx:critters/eyeball | critters | 3.2 | loop | 7 | 462 | grow-critters-fly-a | 浮游眼球 |
| flying-skull | pixelfx:critters/flying-skull | critters | 2.4 | loop | 6 | 796 | grow-critters-fly-b | 飞行骷髅 |
| frog | pixelfx:critters/frog | critters | 2.6 | loop | 7 | 543 | grow-critters-ground | 鼓喉青蛙 |
| ghost | pixelfx:critters/ghost | critters | 2.4 | loop | 6 | 401 | grow-critters-fly-b | 床单鬼 |
| slime | pixelfx:critters/slime | critters | 1.8 | loop | 7 | 638 | grow-critters-ground | 弹跳史莱姆 |
| snake | pixelfx:critters/snake | critters | 2.4 | loop | 6 | 405 | grow-critters-ground | 抬头游蛇 |
| wisp | pixelfx:critters/wisp | critters | 3.2 | loop | 6 | 437 | grow-critters-fly-b | 鬼火 |
| storm-cloud | pixelfx:lightning/storm-cloud | lightning | 3 | loop | 6 | 1190 | grow-storm | 斜俯视雷暴云 |
| chest-open | pixelfx:pickups/chest-open | pickups | 4.6 | once | 8 | 982 | grow-pickups-rep | 开宝箱 |
| coin-spin | pixelfx:pickups/coin-spin | pickups | 1.6 | loop | 5 | 310 | grow-pickups-rep | 旋转金币 |
| collect-burst | pixelfx:pickups/collect-burst | pickups | 1.35 | once | 6 | 438 | grow-pickups-a | 采集爆发 |
| crystal-shard | pixelfx:pickups/crystal-shard | pickups | 3.2 | loop | 6 | 531 | grow-pickups-a | 破碎晶片 |
| gem-spin | pixelfx:pickups/gem-spin | pickups | 2.4 | loop | 6 | 417 | grow-pickups-a | 旋转宝石 |
| heart-pickup | pixelfx:pickups/heart-pickup | pickups | 1.2 | loop | 6 | 409 | grow-pickups-a | 爱心拾取 |
| key-glint | pixelfx:pickups/key-glint | pickups | 2 | loop | 6 | 464 | grow-pickups-b | 银钥匙微光 |
| potion | pixelfx:pickups/potion | pickups | 2.4 | loop | 6 | 528 | grow-pickups-b | 发光药水瓶 |
| power-star | pixelfx:pickups/power-star | pickups | 1.6 | loop | 6 | 514 | grow-pickups-b | 力量星 |
| xp-orb | pixelfx:pickups/xp-orb | pickups | 1.8 | loop | 6 | 365 | grow-pickups-b | 经验光球 |
| blizzard | pixelfx:weather/blizzard | weather | 8 | loop | 7 | 772 | grow-weather-a | 暴风雪 |
| cherry-blossoms | pixelfx:weather/cherry-blossoms | weather | 10 | loop | 7 | 589 | grow-weather-a | 樱花飘落 |
| falling-leaves | pixelfx:weather/falling-leaves | weather | 10 | loop | 7 | 567 | grow-weather-a | 落叶纷飞 |
| fireflies | pixelfx:weather/fireflies | weather | 12 | loop | 6 | 518 | grow-weather-b | 斜俯视萤火虫 |
| fog | pixelfx:weather/fog | weather | 12 | loop | 6 | 471 | grow-weather-b | 斜俯视雾堤 |
| snow | pixelfx:weather/snow | weather | 12 | loop | 6 | 594 | grow-weather-b | 斜俯视落雪 |
| storm | pixelfx:weather/storm | weather | 10 | loop | 7 | 1335 | grow-storm | 斜俯视风暴 |

### grow test suites (9)
- work/oblique/samples/test/grow-critters-fly-a.test.mjs
- work/oblique/samples/test/grow-critters-fly-b.test.mjs
- work/oblique/samples/test/grow-critters-ground.test.mjs
- work/oblique/samples/test/grow-pickups-a.test.mjs
- work/oblique/samples/test/grow-pickups-b.test.mjs
- work/oblique/samples/test/grow-pickups-rep.test.mjs
- work/oblique/samples/test/grow-storm.test.mjs
- work/oblique/samples/test/grow-weather-a.test.mjs
- work/oblique/samples/test/grow-weather-b.test.mjs

### index.mjs imports
import * as bird from "./fx/bird.mjs";
import * as butterfly from "./fx/butterfly.mjs";
import * as eyeball from "./fx/eyeball.mjs";
import * as flyingSkull from "./fx/flying-skull.mjs";
import * as frog from "./fx/frog.mjs";
import * as ghost from "./fx/ghost.mjs";
import * as slime from "./fx/slime.mjs";
import * as snake from "./fx/snake.mjs";
import * as wisp from "./fx/wisp.mjs";
import * as stormCloud from "./fx/storm-cloud.mjs";
import * as chestOpen from "./fx/chest-open.mjs";
import * as coinSpin from "./fx/coin-spin.mjs";
import * as collectBurst from "./fx/collect-burst.mjs";
import * as crystalShard from "./fx/crystal-shard.mjs";
import * as gemSpin from "./fx/gem-spin.mjs";
import * as heartPickup from "./fx/heart-pickup.mjs";
import * as keyGlint from "./fx/key-glint.mjs";
import * as potion from "./fx/potion.mjs";
import * as powerStar from "./fx/power-star.mjs";
import * as xpOrb from "./fx/xp-orb.mjs";
import * as blizzard from "./fx/blizzard.mjs";
import * as cherryBlossoms from "./fx/cherry-blossoms.mjs";
import * as fallingLeaves from "./fx/falling-leaves.mjs";
import * as fireflies from "./fx/fireflies.mjs";
import * as fog from "./fx/fog.mjs";
import * as snow from "./fx/snow.mjs";
import * as storm from "./fx/storm.mjs";

### vendor additions (27)
| file | bytes | sha256(16) |
|---|---:|---|
| work/oblique/samples/vendor/pixelfx/src/fx/critters/bird.js | 6027 | 80b0fcc07b881436 |
| work/oblique/samples/vendor/pixelfx/src/fx/critters/butterfly.js | 6105 | 59e11ccde43a1988 |
| work/oblique/samples/vendor/pixelfx/src/fx/critters/eyeball.js | 7106 | 3d35f13dd48e5439 |
| work/oblique/samples/vendor/pixelfx/src/fx/critters/flying-skull.js | 12326 | 35dd62c3f6c91c3b |
| work/oblique/samples/vendor/pixelfx/src/fx/critters/frog.js | 8063 | 1dd79637b2314dce |
| work/oblique/samples/vendor/pixelfx/src/fx/critters/ghost.js | 5803 | 271fc52c55170c6a |
| work/oblique/samples/vendor/pixelfx/src/fx/critters/slime.js | 14410 | 08f4a86680b42648 |
| work/oblique/samples/vendor/pixelfx/src/fx/critters/snake.js | 4974 | 1c742868334e7073 |
| work/oblique/samples/vendor/pixelfx/src/fx/critters/wisp.js | 4389 | 5aaef9cf29ba0bd5 |
| work/oblique/samples/vendor/pixelfx/src/fx/lightning/storm-cloud.js | 9222 | c3be41247f7154f1 |
| work/oblique/samples/vendor/pixelfx/src/fx/pickups/chest-open.js | 20199 | 0c0754acbbcd3913 |
| work/oblique/samples/vendor/pixelfx/src/fx/pickups/coin-spin.js | 2189 | cbb21c8d75cad5e3 |
| work/oblique/samples/vendor/pixelfx/src/fx/pickups/collect-burst.js | 4344 | 3d0f58fa6bb91bae |
| work/oblique/samples/vendor/pixelfx/src/fx/pickups/crystal-shard.js | 7164 | e1412c5fe1a0a0a7 |
| work/oblique/samples/vendor/pixelfx/src/fx/pickups/gem-spin.js | 2880 | 0c5b62247ec18474 |
| work/oblique/samples/vendor/pixelfx/src/fx/pickups/heart-pickup.js | 3266 | a8be3c6de1607639 |
| work/oblique/samples/vendor/pixelfx/src/fx/pickups/key-glint.js | 5040 | 852047be36ceed73 |
| work/oblique/samples/vendor/pixelfx/src/fx/pickups/potion.js | 6454 | 64280ec08997d644 |
| work/oblique/samples/vendor/pixelfx/src/fx/pickups/power-star.js | 6024 | 928a0df6e9964c7c |
| work/oblique/samples/vendor/pixelfx/src/fx/pickups/xp-orb.js | 3355 | 3fc433582cdaea52 |
| work/oblique/samples/vendor/pixelfx/src/fx/weather/blizzard.js | 5587 | 480f0e6df0568f7e |
| work/oblique/samples/vendor/pixelfx/src/fx/weather/cherry-blossoms.js | 5779 | 3fa57a124d6fb9a5 |
| work/oblique/samples/vendor/pixelfx/src/fx/weather/falling-leaves.js | 6896 | 7891cf1d70caacd5 |
| work/oblique/samples/vendor/pixelfx/src/fx/weather/fireflies.js | 5876 | cc11f42995917586 |
| work/oblique/samples/vendor/pixelfx/src/fx/weather/fog.js | 4820 | b1f6065dc55b9be9 |
| work/oblique/samples/vendor/pixelfx/src/fx/weather/snow.js | 6270 | 36715d5353f2a902 |
| work/oblique/samples/vendor/pixelfx/src/fx/weather/storm.js | 18533 | 43d8194be87f6f13 |

### registry entries (line-collect.mjs register recipe)
```json
[
  {
    "sampleId": "bird",
    "referenceEffectId": "pixelfx:critters/bird",
    "category": "critters",
    "tags": [
      "oblique",
      "fixed-camera",
      "pixel",
      "critters",
      "bird",
      "loop",
      "critter",
      "flying",
      "animal"
    ],
    "aliases": [
      "斜俯视",
      "固定镜头斜俯视",
      "oblique",
      "蓝歌雀",
      "Bird"
    ]
  },
  {
    "sampleId": "butterfly",
    "referenceEffectId": "pixelfx:critters/butterfly",
    "category": "critters",
    "tags": [
      "oblique",
      "fixed-camera",
      "pixel",
      "critters",
      "butterfly",
      "loop",
      "critter",
      "insect",
      "flying",
      "magic",
      "glow"
    ],
    "aliases": [
      "斜俯视",
      "固定镜头斜俯视",
      "oblique",
      "虹彩蝶",
      "Butterfly"
    ]
  },
  {
    "sampleId": "eyeball",
    "referenceEffectId": "pixelfx:critters/eyeball",
    "category": "critters",
    "tags": [
      "oblique",
      "fixed-camera",
      "pixel",
      "critters",
      "eyeball",
      "loop",
      "critter",
      "eye",
      "monster",
      "spooky",
      "float"
    ],
    "aliases": [
      "斜俯视",
      "固定镜头斜俯视",
      "oblique",
      "浮游眼球",
      "Eyeball"
    ]
  },
  {
    "sampleId": "flying-skull",
    "referenceEffectId": "pixelfx:critters/flying-skull",
    "category": "critters",
    "tags": [
      "oblique",
      "fixed-camera",
      "pixel",
      "critters",
      "flying",
      "skull",
      "loop",
      "critter",
      "undead",
      "fire",
      "monster"
    ],
    "aliases": [
      "斜俯视",
      "固定镜头斜俯视",
      "oblique",
      "飞行骷髅",
      "Flying Skull"
    ]
  },
  {
    "sampleId": "frog",
    "referenceEffectId": "pixelfx:critters/frog",
    "category": "critters",
    "tags": [
      "oblique",
      "fixed-camera",
      "pixel",
      "critters",
      "frog",
      "loop",
      "critter",
      "animal",
      "hop",
      "ground"
    ],
    "aliases": [
      "斜俯视",
      "固定镜头斜俯视",
      "oblique",
      "鼓喉青蛙",
      "Frog"
    ]
  },
  {
    "sampleId": "ghost",
    "referenceEffectId": "pixelfx:critters/ghost",
    "category": "critters",
    "tags": [
      "oblique",
      "fixed-camera",
      "pixel",
      "critters",
      "ghost",
      "loop",
      "critter",
      "spirit",
      "undead",
      "spooky",
      "float"
    ],
    "aliases": [
      "斜俯视",
      "固定镜头斜俯视",
      "oblique",
      "床单鬼",
      "Ghost"
    ]
  },
  {
    "sampleId": "slime",
    "referenceEffectId": "pixelfx:critters/slime",
    "category": "critters",
    "tags": [
      "oblique",
      "fixed-camera",
      "pixel",
      "critters",
      "slime",
      "loop",
      "critter",
      "monster",
      "hop",
      "goo"
    ],
    "aliases": [
      "斜俯视",
      "固定镜头斜俯视",
      "oblique",
      "弹跳史莱姆",
      "Slime"
    ]
  },
  {
    "sampleId": "snake",
    "referenceEffectId": "pixelfx:critters/snake",
    "category": "critters",
    "tags": [
      "oblique",
      "fixed-camera",
      "pixel",
      "critters",
      "snake",
      "loop",
      "critter",
      "reptile",
      "ground"
    ],
    "aliases": [
      "斜俯视",
      "固定镜头斜俯视",
      "oblique",
      "抬头游蛇",
      "Snake"
    ]
  },
  {
    "sampleId": "wisp",
    "referenceEffectId": "pixelfx:critters/wisp",
    "category": "critters",
    "tags": [
      "oblique",
      "fixed-camera",
      "pixel",
      "critters",
      "wisp",
      "loop",
      "critter",
      "spirit",
      "flame",
      "magic",
      "flying"
    ],
    "aliases": [
      "斜俯视",
      "固定镜头斜俯视",
      "oblique",
      "鬼火",
      "Wisp"
    ]
  },
  {
    "sampleId": "storm-cloud",
    "referenceEffectId": "pixelfx:lightning/storm-cloud",
    "category": "lightning",
    "tags": [
      "oblique",
      "fixed-camera",
      "pixel",
      "lightning",
      "storm",
      "cloud",
      "loop",
      "weather",
      "rain",
      "ambient"
    ],
    "aliases": [
      "斜俯视",
      "固定镜头斜俯视",
      "oblique",
      "斜俯视雷暴云",
      "Storm Cloud"
    ]
  },
  {
    "sampleId": "chest-open",
    "referenceEffectId": "pixelfx:pickups/chest-open",
    "category": "pickups",
    "tags": [
      "oblique",
      "fixed-camera",
      "pixel",
      "pickups",
      "chest",
      "open",
      "pickup",
      "treasure",
      "loot",
      "reward",
      "gold",
      "one-shot"
    ],
    "aliases": [
      "斜俯视",
      "固定镜头斜俯视",
      "oblique",
      "开宝箱",
      "Chest Open"
    ]
  },
  {
    "sampleId": "coin-spin",
    "referenceEffectId": "pixelfx:pickups/coin-spin",
    "category": "pickups",
    "tags": [
      "oblique",
      "fixed-camera",
      "pixel",
      "pickups",
      "coin",
      "spin",
      "loop",
      "pickup",
      "gold",
      "money"
    ],
    "aliases": [
      "斜俯视",
      "固定镜头斜俯视",
      "oblique",
      "旋转金币",
      "Coin Spin"
    ]
  },
  {
    "sampleId": "collect-burst",
    "referenceEffectId": "pixelfx:pickups/collect-burst",
    "category": "pickups",
    "tags": [
      "oblique",
      "fixed-camera",
      "pixel",
      "pickups",
      "collect",
      "burst",
      "pickup",
      "sparkle",
      "reward",
      "one-shot"
    ],
    "aliases": [
      "斜俯视",
      "固定镜头斜俯视",
      "oblique",
      "采集爆发",
      "Collect Burst"
    ]
  },
  {
    "sampleId": "crystal-shard",
    "referenceEffectId": "pixelfx:pickups/crystal-shard",
    "category": "pickups",
    "tags": [
      "oblique",
      "fixed-camera",
      "pixel",
      "pickups",
      "crystal",
      "shard",
      "loop",
      "pickup",
      "relic",
      "broken"
    ],
    "aliases": [
      "斜俯视",
      "固定镜头斜俯视",
      "oblique",
      "破碎晶片",
      "Crystal Shard"
    ]
  },
  {
    "sampleId": "gem-spin",
    "referenceEffectId": "pixelfx:pickups/gem-spin",
    "category": "pickups",
    "tags": [
      "oblique",
      "fixed-camera",
      "pixel",
      "pickups",
      "gem",
      "spin",
      "loop",
      "pickup",
      "jewel",
      "treasure",
      "ruby"
    ],
    "aliases": [
      "斜俯视",
      "固定镜头斜俯视",
      "oblique",
      "旋转宝石",
      "Gem Spin"
    ]
  },
  {
    "sampleId": "heart-pickup",
    "referenceEffectId": "pixelfx:pickups/heart-pickup",
    "category": "pickups",
    "tags": [
      "oblique",
      "fixed-camera",
      "pixel",
      "pickups",
      "heart",
      "pickup",
      "loop",
      "health",
      "life"
    ],
    "aliases": [
      "斜俯视",
      "固定镜头斜俯视",
      "oblique",
      "爱心拾取",
      "Heart Pickup"
    ]
  },
  {
    "sampleId": "key-glint",
    "referenceEffectId": "pixelfx:pickups/key-glint",
    "category": "pickups",
    "tags": [
      "oblique",
      "fixed-camera",
      "pixel",
      "pickups",
      "key",
      "glint",
      "loop",
      "pickup",
      "unlock",
      "item"
    ],
    "aliases": [
      "斜俯视",
      "固定镜头斜俯视",
      "oblique",
      "银钥匙微光",
      "Key Glint"
    ]
  },
  {
    "sampleId": "potion",
    "referenceEffectId": "pixelfx:pickups/potion",
    "category": "pickups",
    "tags": [
      "oblique",
      "fixed-camera",
      "pixel",
      "pickups",
      "potion",
      "loop",
      "pickup",
      "flask",
      "brew",
      "magic"
    ],
    "aliases": [
      "斜俯视",
      "固定镜头斜俯视",
      "oblique",
      "发光药水瓶",
      "Potion"
    ]
  },
  {
    "sampleId": "power-star",
    "referenceEffectId": "pixelfx:pickups/power-star",
    "category": "pickups",
    "tags": [
      "oblique",
      "fixed-camera",
      "pixel",
      "pickups",
      "power",
      "star",
      "loop",
      "pickup",
      "power-up",
      "invincible",
      "bonus"
    ],
    "aliases": [
      "斜俯视",
      "固定镜头斜俯视",
      "oblique",
      "力量星",
      "Power Star"
    ]
  },
  {
    "sampleId": "xp-orb",
    "referenceEffectId": "pixelfx:pickups/xp-orb",
    "category": "pickups",
    "tags": [
      "oblique",
      "fixed-camera",
      "pixel",
      "pickups",
      "xp",
      "orb",
      "loop",
      "pickup",
      "experience",
      "energy"
    ],
    "aliases": [
      "斜俯视",
      "固定镜头斜俯视",
      "oblique",
      "经验光球",
      "Xp Orb"
    ]
  },
  {
    "sampleId": "blizzard",
    "referenceEffectId": "pixelfx:weather/blizzard",
    "category": "weather",
    "tags": [
      "oblique",
      "fixed-camera",
      "pixel",
      "weather",
      "blizzard",
      "loop",
      "snow",
      "wind",
      "storm",
      "winter",
      "ambient"
    ],
    "aliases": [
      "斜俯视",
      "固定镜头斜俯视",
      "oblique",
      "暴风雪",
      "Blizzard"
    ]
  },
  {
    "sampleId": "cherry-blossoms",
    "referenceEffectId": "pixelfx:weather/cherry-blossoms",
    "category": "weather",
    "tags": [
      "oblique",
      "fixed-camera",
      "pixel",
      "weather",
      "cherry",
      "blossoms",
      "loop",
      "cherry blossom",
      "sakura",
      "petals",
      "spring",
      "wind",
      "ambient"
    ],
    "aliases": [
      "斜俯视",
      "固定镜头斜俯视",
      "oblique",
      "樱花飘落",
      "Cherry Blossoms"
    ]
  },
  {
    "sampleId": "falling-leaves",
    "referenceEffectId": "pixelfx:weather/falling-leaves",
    "category": "weather",
    "tags": [
      "oblique",
      "fixed-camera",
      "pixel",
      "weather",
      "falling",
      "leaves",
      "loop",
      "autumn",
      "fall",
      "wind",
      "nature",
      "ambient"
    ],
    "aliases": [
      "斜俯视",
      "固定镜头斜俯视",
      "oblique",
      "落叶纷飞",
      "Falling Leaves"
    ]
  },
  {
    "sampleId": "fireflies",
    "referenceEffectId": "pixelfx:weather/fireflies",
    "category": "weather",
    "tags": [
      "oblique",
      "fixed-camera",
      "pixel",
      "weather",
      "fireflies",
      "loop",
      "night",
      "glow",
      "meadow",
      "nature",
      "ambient"
    ],
    "aliases": [
      "斜俯视",
      "固定镜头斜俯视",
      "oblique",
      "斜俯视萤火虫",
      "Fireflies"
    ]
  },
  {
    "sampleId": "fog",
    "referenceEffectId": "pixelfx:weather/fog",
    "category": "weather",
    "tags": [
      "oblique",
      "fixed-camera",
      "pixel",
      "weather",
      "fog",
      "loop",
      "mist",
      "haze",
      "night",
      "ambient"
    ],
    "aliases": [
      "斜俯视",
      "固定镜头斜俯视",
      "oblique",
      "斜俯视雾堤",
      "Fog"
    ]
  },
  {
    "sampleId": "snow",
    "referenceEffectId": "pixelfx:weather/snow",
    "category": "weather",
    "tags": [
      "oblique",
      "fixed-camera",
      "pixel",
      "weather",
      "snow",
      "loop",
      "winter",
      "cold",
      "ambient"
    ],
    "aliases": [
      "斜俯视",
      "固定镜头斜俯视",
      "oblique",
      "斜俯视落雪",
      "Snow"
    ]
  },
  {
    "sampleId": "storm",
    "referenceEffectId": "pixelfx:weather/storm",
    "category": "weather",
    "tags": [
      "oblique",
      "fixed-camera",
      "pixel",
      "weather",
      "storm",
      "loop",
      "rain",
      "lightning",
      "thunder",
      "ambient"
    ],
    "aliases": [
      "斜俯视",
      "固定镜头斜俯视",
      "oblique",
      "斜俯视风暴",
      "Storm"
    ]
  }
]
```
