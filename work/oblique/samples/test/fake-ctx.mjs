// Recording 2D context stub for the Node test suite.
//
// The samples only call a small Canvas2D surface (save/restore, fillStyle/globalAlpha/globalCompositeOperation,
// fillRect, clearRect). drawFrame is DOM-free, so the tests can verify the exact draw trace: painting order,
// integer pixel alignment (crisp pixels), and Canvas state isolation — without a browser.

export function createFakeCtx({ width = 480, height = 270, record = true } = {}) {
  const calls = [];
  const stack = [];
  let state = { fillStyle: "#000000", globalAlpha: 1, globalCompositeOperation: "source-over" };
  // The Canvas path is not part of the save()/restore() stack (same as a real context): model a rectangle-only
  // path so tests can prove the host resets it between items.
  let pathRects = [];
  const recordFill = (x, y, w, h) => {
    if (record) calls.push({ op: "fillRect", x, y, w, h, color: state.fillStyle, alpha: state.globalAlpha, composite: state.globalCompositeOperation });
  };
  const ctx = {
    canvas: { width, height },
    calls,
    save() {
      stack.push({ ...state });
      if (record) calls.push({ op: "save" });
    },
    restore() {
      if (!stack.length) throw new Error("restore() without matching save()");
      state = stack.pop();
      if (record) calls.push({ op: "restore" });
    },
    beginPath() {
      pathRects = [];
      if (record) calls.push({ op: "beginPath" });
    },
    closePath() {
      if (record) calls.push({ op: "closePath" });
    },
    rect(x, y, w, h) {
      pathRects.push({ x, y, w, h });
    },
    fill() {
      // Like a real Canvas: fill() paints the current path but does NOT clear it (only beginPath() does).
      for (const r of pathRects) recordFill(r.x, r.y, r.w, r.h);
      if (record) calls.push({ op: "fill" });
    },
    clearRect(x, y, w, h) {
      if (record) calls.push({ op: "clearRect", x, y, w, h });
    },
    fillRect(x, y, w, h) {
      recordFill(x, y, w, h);
    },
    setTransform() {
      if (record) calls.push({ op: "setTransform" });
    },
    // Kept for reference-player smoke tests that may hand a fake 2D ctx to the runtime player.
    putImageData() {},
    drawImage() {},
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
    get state() {
      return { ...state };
    },
    get stackDepth() {
      return stack.length;
    },
  };
  return ctx;
}

/** FNV-1a hash of the recorded fill colour/position stream — the deterministic frame fingerprint. */
export function hashCalls(calls) {
  let h = 2166136261 >>> 0;
  for (const call of calls) {
    const s =
      call.op === "fillRect"
        ? `F|${call.x}|${call.y}|${call.w}|${call.h}|${call.color}|${Math.round(call.alpha * 1000)}`
        : `${call.op}|${call.w ?? ""}|${call.h ?? ""}`;
    for (let i = 0; i < s.length; i++) {
      h ^= s.charCodeAt(i);
      h = Math.imul(h, 16777619) >>> 0;
    }
  }
  return h >>> 0;
}

/** All recorded fillRect rectangles (used to assert integer pixel alignment and non-empty frames). */
export const fills = (calls) => calls.filter((c) => c.op === "fillRect");

/** Number of painted pixels (sum of 1x1 fill calls + rectangle areas). */
export function paintedPixels(calls) {
  let n = 0;
  for (const c of calls) if (c.op === "fillRect") n += Math.max(1, Math.abs(c.w)) * Math.max(1, Math.abs(c.h));
  return n;
}