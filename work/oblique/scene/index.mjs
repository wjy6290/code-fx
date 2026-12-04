// 固定镜头 2D 斜俯视原型 · 场景入口
//
// 只 import 本文件即可拿到：场景/播放器入口、投影与挂点、八方向、独立夹具 samples。
// 23 的 samples 分支合入后，预览页会 import ../samples/index.mjs 的 samples 数组，
// 传给 createObliqueScene({ samples }) / createScenePlayer({ samples })。
//
// 最小用法（浏览器）：
//   import { createObliqueScene, fixtureSamples } from "./index.mjs";
//   const scene = createObliqueScene({ samples: fixtureSamples });
//   const player = scene.createPlayer({ canvas: document.querySelector("canvas") });
//   const plan = player.render(1.2);        // 同一 t/seed/facing 稳定重现
//
// 最小用法（Node，样例见 test.mjs）：
//   const scene = createScene();
//   const plan = scene.buildPlan(fixtureSamples[0], 1.2, { seed: 7 });
//   scene.render(mockCtx, fixtureSamples[0], 1.2, { debug: true });

export {
  ACTOR_IDS,
  ACTORS,
  DEFAULT_FACING,
  DEFAULT_REGISTRY,
  DESIGN,
  DIRECTIONS,
  HOOKS,
  MATH_TAU,
  PILLAR,
  PROJECTION,
  PROP_HOOKS,
  WATER_DEFAULTS,
  WATER_VOLUME_FIELDS,
  WORLD_GROUND,
  actorFacing,
  actorFacingAt,
  clampToWater,
  createActorRegistry,
  directionById,
  normalizeWater,
  waterAt,
  facingAngle,
  facingFromDirectionId,
  normalizeFacing,
  project,
  projectGround,
  resolveAnchor,
  spriteFacing,
} from "./layout.mjs";

export {
  assertSampleContract,
  createObliqueScene,
  createScene,
  createScenePlayer,
  validateDrawItem,
} from "./scene.mjs";

export { createReferenceView } from "./reference-view.mjs";

export {
  FIXTURE_META,
  FIXTURE_TIMELINE,
  REFERENCE_DESIGN,
  createFixtureReferencePlayer,
  fanDirection,
  fixtureSamples,
} from "./fixture.mjs";

export {
  CHARACTER_PALETTES,
  DEBUG_LEGEND,
  SCENE_COLORS,
  bootBottomY,
  characterPose,
  drawCharacter,
  drawPillar,
  pillarScreen,
  recordCharacterPixels,
} from "./art.mjs";