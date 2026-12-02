// Host-readable error model for the WebGL2 style line.
//
// A card in the gallery must be able to fail locally (WebGL2 disabled, context lost at creation, ...) without
// taking the page down, so every failure mode that the host is expected to handle is a `FxError` with a stable
// `code`. `message` is user facing, `detail` is for logs (GL info, shader log, ...).

export const FX_ERROR = Object.freeze({
  WEBGL2_UNAVAILABLE: "webgl2-unavailable",
  WEBGL2_LOST: "webgl2-lost",
  INVALID_CANVAS: "invalid-canvas",
  SHADER_COMPILE: "shader-compile",
  RENDER_TARGET: "render-target-incomplete",
});

export class FxError extends Error {
  constructor(code, message, detail = null) {
    super(message);
    this.name = "FxError";
    this.code = code;
    this.detail = detail;
  }
}

export function fxError(code, message, detail = null) {
  return new FxError(code, message, detail);
}

/** Plain-object form for structured logging / tests. */
export function describeError(err) {
  if (!err) return null;
  if (err instanceof FxError) return { name: err.name, code: err.code, message: err.message, detail: err.detail };
  return { name: err.name || "Error", code: null, message: String(err.message || err), detail: null };
}