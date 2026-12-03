// Minimal DOM stub so the Node suite can drive runtime/player.js (which is browser-safe but expects a canvas and
// ImageData). It records every putImageData/drawImage call, which is enough to assert that the horizontal
// reference player renders, is deterministic frame-to-frame, and upscales by an integer factor.

class FakeImageData {
  constructor(dataOrWidth, widthOrHeight, height) {
    if (typeof dataOrWidth === "number") {
      this.width = dataOrWidth;
      this.height = widthOrHeight;
      this.data = new Uint8ClampedArray(this.width * this.height * 4);
    } else {
      this.data = dataOrWidth;
      this.width = widthOrHeight;
      this.height = height;
    }
  }
}

function createFake2D(canvas) {
  const state = { fillStyle: "#000000", globalAlpha: 1, globalCompositeOperation: "source-over" };
  return {
    canvas,
    imageSmoothingEnabled: true,
    get fillStyle() {
      return state.fillStyle;
    },
    set fillStyle(v) {
      state.fillStyle = v;
    },
    get globalAlpha() {
      return state.globalAlpha;
    },
    set globalAlpha(v) {
      state.globalAlpha = v;
    },
    get globalCompositeOperation() {
      return state.globalCompositeOperation;
    },
    set globalCompositeOperation(v) {
      state.globalCompositeOperation = v;
    },
    save() {},
    restore() {},
    setTransform() {},
    clearRect(x, y, w, h) {
      canvas._clears.push({ x, y, w, h });
    },
    putImageData(image) {
      canvas._putImages.push(image);
    },
    drawImage(source, sx, sy, sw, sh, dx, dy, dw, dh) {
      canvas._drawImages.push({ source, sx, sy, sw, sh, dx, dy, dw, dh });
    },
  };
}

export function createFakeCanvas() {
  const canvas = {
    width: 0,
    height: 0,
    _clears: [],
    _putImages: [],
    _drawImages: [],
    getContext(kind) {
      if (kind !== "2d") throw new Error(`fake canvas: unsupported context ${kind}`);
      return (canvas._ctx ??= createFake2D(canvas));
    },
  };
  return canvas;
}

/** Install DOM globals needed by runtime/player.js; returns a restore() that removes them again. */
export function installDomStub() {
  const previous = { document: globalThis.document, ImageData: globalThis.ImageData, performance: globalThis.performance };
  const canvases = [];
  globalThis.ImageData = FakeImageData;
  globalThis.document = {
    createElement(tag) {
      if (tag !== "canvas") throw new Error(`fake document: only <canvas> is supported (asked for ${tag})`);
      const canvas = createFakeCanvas();
      canvases.push(canvas);
      return canvas;
    },
  };
  return {
    canvases,
    restore() {
      if (previous.document === undefined) delete globalThis.document;
      else globalThis.document = previous.document;
      if (previous.ImageData === undefined) delete globalThis.ImageData;
      else globalThis.ImageData = previous.ImageData;
      if (previous.performance === undefined) delete globalThis.performance;
      else globalThis.performance = previous.performance;
    },
  };
}

/** The last full-frame ImageData the runtime player composited into an offscreen canvas. */
export function lastCompositedImage(canvas) {
  const off = canvas?._drawImages?.at(-1)?.source;
  return off?._putImages?.at(-1) ?? null;
}

/** FNV-1a hash of a byte buffer / typed array. */
export function hashBuffer(data) {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < data.length; i++) {
    h ^= data[i];
    h = Math.imul(h, 16777619) >>> 0;
  }
  return h >>> 0;
}

/** Count non-background pixels in an ImageData-like { data, width, height }. */
export function litPixels(image) {
  if (!image) return 0;
  let n = 0;
  for (let i = 0; i < image.data.length; i += 4) if (image.data[i + 3] > 0) n++;
  return n;
}