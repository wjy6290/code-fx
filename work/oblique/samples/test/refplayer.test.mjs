// Horizontal side-view original reference players: vendored pixelfx effects (heal-aoe / fireball-throw) and this
// repo's fx/melee/afterimage-recall, played through runtime/player.js under a recorded canvas/ImageData stub.
import { samplesById } from "../index.mjs";
import { createFakeCanvas, hashBuffer, installDomStub, lastCompositedImage } from "./dom-stub.mjs";

export const title = "side-view original reference players (runtime/player.js under a DOM stub)";

const effectPixels = (image) => {
  if (!image) return 0;
  const counts = new Map();
  for (let i = 0; i < image.data.length; i += 4) {
    const key = (image.data[i] << 16) | (image.data[i + 1] << 8) | image.data[i + 2];
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  let mode = 0;
  for (const n of counts.values()) mode = Math.max(mode, n);
  return image.width * image.height - mode;
};

export async function run(h) {
  const dom = installDomStub();
  try {
    h.check(samplesById.size === 3, "all three samples expose createReferencePlayer");

    const cases = [
      { id: "heal-aoe", t: 0.66, seed: 6 },
      { id: "fireball-throw", t: 1.62, seed: 1 },
      { id: "afterimage-recall", t: 0.33, seed: 3 },
    ];

    for (const { id, t, seed } of cases) {
      const sample = samplesById.get(id);
      const canvas = createFakeCanvas();
      let ref;
      try {
        ref = sample.createReferencePlayer({ canvas, seed, scale: 2 });
      } catch (error) {
        h.fail(`[${id}] createReferencePlayer threw: ${error.message}`);
        continue;
      }
      await ref.ready;
      h.check(!!ref.player, `[${id}] reference player created a runtime player`);
      h.check(ref.meta && ref.meta.size && ref.meta.duration > 0, `[${id}] side-view original loaded (${ref.meta.name}, ${ref.meta.size.join("x")}, ${ref.meta.duration}s)`);
      h.check(canvas.width === ref.meta.size[0] * 2 && canvas.height === ref.meta.size[1] * 2, `[${id}] canvas backing store = original size x integer scale 2 (${canvas.width}x${canvas.height})`);

      ref.render(t);
      const image = lastCompositedImage(canvas);
      h.check(!!image && image.width === ref.meta.size[0] && image.height === ref.meta.size[1], `[${id}] render(${t}s) composited a full original-size frame`);
      const pixels = effectPixels(image);
      h.check(pixels > 50, `[${id}] original frame at ${t}s has visible effect pixels (${pixels} px differ from the backdrop)`);

      const first = hashBuffer(image.data);
      ref.render(t);
      const second = hashBuffer(lastCompositedImage(canvas).data);
      h.check(first === second, `[${id}] render(${t}s) is deterministic across seeks (hash ${first.toString(16)})`);

      const keyframeHashes = new Set([first]);
      for (const key of sample.keyframes) {
        if (!(key.t < ref.meta.duration)) continue;
        ref.render(key.t);
        keyframeHashes.add(hashBuffer(lastCompositedImage(canvas).data));
      }
      h.check(keyframeHashes.size > 2, `[${id}] original animation changes across its key times (${keyframeHashes.size} distinct frames)`);

      // the original can run longer than the oblique sample (fireball-throw is 6.81s vs the sample's 2.9s):
      // make sure the reference player keeps rendering the original tail deterministically
      if (ref.meta.duration > sample.duration + 0.5) {
        const tailT = sample.duration + 0.6;
        ref.render(tailT);
        const tailImage = lastCompositedImage(canvas);
        h.check(!!tailImage && effectPixels(tailImage) > 50, `[${id}] original keeps rendering past the sample duration (t=${tailT.toFixed(2)}s of ${ref.meta.duration}s)`);
        const tailHash = hashBuffer(tailImage.data);
        ref.render(tailT);
        h.check(tailHash === hashBuffer(lastCompositedImage(canvas).data), `[${id}] original tail seek is deterministic`);
      }

      // a different seed must change the side-view original too (all three effects use seeded randomness)
      const seededCanvas = createFakeCanvas();
      const seeded = sample.createReferencePlayer({ canvas: seededCanvas, seed: seed + 7, scale: 1 });
      await seeded.ready;
      seeded.render(t);
      const otherHash = hashBuffer(lastCompositedImage(seededCanvas).data);
      h.check(otherHash !== first, `[${id}] a different seed changes the side-view original`);

      // integer nearest-neighbour upscale: one drawImage of the design frame onto scale x backing store
      const blit = canvas._drawImages.at(-1);
      h.check(!!blit && blit.sw === ref.meta.size[0] && blit.sh === ref.meta.size[1] && blit.dw === canvas.width && blit.dh === canvas.height, `[${id}] final blit maps the design frame 1:1 onto the integer-scaled canvas`);
      const clip = canvas._ctx;
      h.check(clip && clip.imageSmoothingEnabled === false, `[${id}] nearest-neighbour upscale (imageSmoothingEnabled = false)`);

      // seeks clamp instead of throwing, and dispose stops cleanly
      ref.render(999);
      ref.dispose();
      h.check(ref.player === null, `[${id}] dispose() releases the runtime player`);
      const clearsBefore = canvas._clears.length;
      ref.render(0.5);
      h.check(canvas._clears.length === clearsBefore, `[${id}] render() after dispose() is a no-op`);
      seeded.dispose();
    }

    // invalid canvas is rejected with a clear message
    let threw = false;
    try {
      samplesById.get("heal-aoe").createReferencePlayer({ canvas: null, seed: 1 });
    } catch {
      threw = true;
    }
    h.check(threw, "createReferencePlayer rejects a missing canvas");
  } finally {
    dom.restore();
  }
}