// Side-view original reference player for the oblique samples.
//
// Each sample exposes `createReferencePlayer({ canvas, seed })` which returns { render(t), dispose() }. This
// helper wires the repository's zero-dependency runtime player (`runtime/player.js`) to a vendored pixelfx
// effect module (the original horizontal side-view effect at the pinned upstream commit) so the preview can play
// the original next to the oblique adaptation. `render(t)` is a deterministic seek + draw: runtime/player.js
// rebuilds the effect and replays it with the same fixed 30 Hz steps used by playback, so the reference frame at
// any t matches a linear playthrough exactly (docs/08-html-runtime.md §3.6).
//
// Browser-only (the runtime player needs a DOM canvas); the Node suite drives it with the small canvas/ImageData
// stub in test/dom-stub.mjs.

import { clamp } from "./math.mjs";

// 延迟到真正需要横版原版播放器时再解析 URL / 动态 import：
// 画廊只播放斜俯视样板（不调用 createReferencePlayer），单文件 bundle 因此不会在加载期解析一个
// 不存在的 runtime 路径；Node 测试与独立预览页仍按原逻辑工作。
let playerModulePromise = null;
const loadRuntimePlayer = () => {
  if (!playerModulePromise) {
    const runtimePlayerUrl = new URL("../../../../runtime/player.js", import.meta.url);
    playerModulePromise = import(runtimePlayerUrl.href);
  }
  return playerModulePromise;
};

/**
 * @param {object} spec
 * @param {HTMLCanvasElement} spec.canvas target canvas (the player resizes its backing store to size*scale)
 * @param {object} spec.module pixelfx effect module (meta + draw/create)
 * @param {string} spec.id registered effect id (also used as the runtime player key)
 * @param {number} [spec.seed=1]
 * @param {number} [spec.scale=1] integer nearest-neighbour upscale
 * @param {string} [spec.background="none"] core backdrop kind: none|dark|ground|sky|light|black
 * @param {object} [spec.options] effect-specific options (e.g. {reach}) merged into play()
 * @returns {{id:string, meta:object, player:object|null, render(t:number):void, dispose():void}}
 */
export function createSideViewPlayer({ canvas, module: effectModule, id, seed = 1, scale = 1, background = "none", options } = {}) {
  if (!canvas || typeof canvas.getContext !== "function") throw new Error("createReferencePlayer: canvas must be a <canvas>");
  if (!effectModule || !effectModule.meta) throw new Error("createReferencePlayer: module must be a pixelfx effect (missing meta)");
  if (!id) throw new Error("createReferencePlayer: id is required");

  const duration = Number.isFinite(effectModule.meta.duration) ? effectModule.meta.duration : 1;
  const step = 1 / (effectModule.meta.fps || 30);
  let disposed = false;
  let player = null;
  let pendingT = 0;

  const apply = (t) => {
    if (!player) return;
    player.seek(clamp(Number.isFinite(t) ? t : 0, 0, duration));
    player.render();
  };

  const ready = (async () => {
    const { createPlayer } = await loadRuntimePlayer();
    if (disposed) return;
    player = createPlayer({
      canvas,
      scale: Math.max(1, Math.floor(scale)),
      fps: effectModule.meta.fps || 30,
      background,
    });
    player.register(id, effectModule);
    player.play(id, { seed, options });
    apply(pendingT); // a render(t) call issued while the module was loading lands here
  })();

  return {
    id,
    meta: effectModule.meta,
    get player() {
      return player;
    },
    get ready() {
      return ready;
    },
    /** Deterministic seek to `t` seconds and draw that frame (clamped to [0, duration]). */
    render(t = 0) {
      pendingT = Number.isFinite(t) ? t : 0;
      if (disposed) return;
      apply(pendingT);
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      if (player) player.stop();
      const ctx = canvas.getContext && canvas.getContext("2d");
      if (ctx) {
        ctx.setTransform?.(1, 0, 0, 1, 0, 0);
        ctx.clearRect?.(0, 0, canvas.width || 0, canvas.height || 0);
      }
      player = null;
    },
    // Exposed for tests/telemetry: the fixed step the original effect is replayed at.
    step,
    duration,
  };
}