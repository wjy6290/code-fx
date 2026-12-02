// Thin WebGL2 resource layer: context creation + capability detection, program compilation with host-readable
// errors, textures / framebuffers / buffers. Everything is created per engine instance and disposed with it,
// so one host canvas can host instance after instance without leaking programs or render targets.

import { FxError, FX_ERROR } from "./errors.js";

/** Options used for every preview context; `preserveDrawingBuffer` stays false (see API.md §4: hashes read an FBO). */
export const CONTEXT_OPTIONS = Object.freeze({
  alpha: true,
  premultipliedAlpha: false,
  antialias: false,
  depth: false,
  stencil: false,
  preserveDrawingBuffer: false,
  powerPreference: "high-performance",
  desynchronized: false,
  failIfMajorPerformanceCaveat: false,
});

export function acquireContext(canvas) {
  if (!canvas || typeof canvas.getContext !== "function") {
    throw new FxError(FX_ERROR.INVALID_CANVAS, "create() 需要宿主传入一个 <canvas>", canvas === undefined ? "undefined" : typeof canvas);
  }
  let gl = null;
  try {
    gl = canvas.getContext("webgl2", CONTEXT_OPTIONS);
  } catch (err) {
    throw new FxError(FX_ERROR.WEBGL2_UNAVAILABLE, "浏览器拒绝创建 WebGL2 上下文", String(err && err.message ? err.message : err));
  }
  if (!gl) {
    throw new FxError(
      FX_ERROR.WEBGL2_UNAVAILABLE,
      "当前浏览器/设备无法创建 WebGL2 上下文（可能不支持、被禁用，或 GPU 被列入黑名单）",
      "canvas.getContext('webgl2') === null"
    );
  }
  return gl;
}

export function detectCapabilities(gl) {
  const has = (name) => {
    try {
      return !!gl.getExtension(name);
    } catch {
      return false;
    }
  };
  const colorBufferFloat = has("EXT_color_buffer_float");
  const colorBufferHalfFloat = has("EXT_color_buffer_half_float");
  const timerQuery = has("EXT_disjoint_timer_query_webgl2");
  const debugRenderer = has("WEBGL_debug_renderer_info");
  let renderer = "";
  let vendor = "";
  try {
    if (debugRenderer) {
      renderer = String(gl.getParameter(gl.getExtension("WEBGL_debug_renderer_info").UNMASKED_RENDERER_WEBGL) || "");
      vendor = String(gl.getParameter(gl.getExtension("WEBGL_debug_renderer_info").UNMASKED_VENDOR_WEBGL) || "");
    } else {
      renderer = String(gl.getParameter(gl.RENDERER) || "");
      vendor = String(gl.getParameter(gl.VENDOR) || "");
    }
  } catch {
    /* capability info must never break playback */
  }
  return Object.freeze({
    colorBufferFloat,
    colorBufferHalfFloat,
    // WebGL2 core spec allows RGBA16F render targets only with one of the two color-buffer extensions.
    hdr: colorBufferFloat || colorBufferHalfFloat,
    timerQuery,
    debugRenderer,
    renderer,
    vendor,
    glVersion: String(gl.getParameter(gl.VERSION) || ""),
    glslVersion: String(gl.getParameter(gl.SHADING_LANGUAGE_VERSION) || ""),
    maxTextureSize: gl.getParameter(gl.MAX_TEXTURE_SIZE) | 0,
    maxRenderbufferSize: gl.getParameter(gl.MAX_RENDERBUFFER_SIZE) | 0,
  });
}

/**
 * Resolve an optional extension but allow tests to force it missing. Keeping this in one place means the LDR /
 * no-timer degradation paths are exercised by exactly the code path real hardware would take.
 */
const FORCE_MISSING = new Set();
export function forceExtensionMissing(name, missing = true) {
  if (missing) FORCE_MISSING.add(name);
  else FORCE_MISSING.delete(name);
}
export function extensionMissing(name) {
  return FORCE_MISSING.has(name);
}

export function getOptionalExtension(gl, name) {
  if (extensionMissing(name)) return null;
  try {
    return gl.getExtension(name);
  } catch {
    return null;
  }
}

export class Program {
  constructor(gl, vsSource, fsSource, label = "program") {
    this.gl = gl;
    this.label = label;
    this.locations = new Map();
    this.program = null;
    let vs = null;
    let fs = null;
    let program = null;
    try {
      // Compile both stages first: if the fragment stage fails, the vertex shader compiled above must not leak.
      vs = compileShader(gl, gl.VERTEX_SHADER, vsSource, `${label} (vs)`);
      fs = compileShader(gl, gl.FRAGMENT_SHADER, fsSource, `${label} (fs)`);
      program = gl.createProgram();
      if (!program) throw new FxError(FX_ERROR.SHADER_COMPILE, `${label}: 无法创建 shader program`, "gl.createProgram() === null");
      gl.attachShader(program, vs);
      gl.attachShader(program, fs);
      gl.linkProgram(program);
      if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
        const log = gl.getProgramInfoLog(program) || "(no log)";
        throw new FxError(FX_ERROR.SHADER_COMPILE, `${label}: shader program 链接失败`, log.slice(0, 4000));
      }
      // Ownership transfer: everything below this line is cleaned by dispose(), not by the finally block.
      this.program = program;
      program = null;
    } finally {
      // Local handles are owned by this constructor until the transfer above. Delete in reverse acquisition order;
      // the original FxError (stage + label + driver log) is preserved because these calls cannot throw a new one.
      if (program) deleteQuietly(gl, "deleteProgram", program);
      if (fs) deleteQuietly(gl, "deleteShader", fs);
      if (vs) deleteQuietly(gl, "deleteShader", vs);
    }
  }
  use() {
    this.gl.useProgram(this.program);
    return this;
  }
  location(name) {
    if (!this.locations.has(name)) this.locations.set(name, this.gl.getUniformLocation(this.program, name));
    return this.locations.get(name);
  }
  set1f(name, x) {
    const l = this.location(name);
    if (l) this.gl.uniform1f(l, x);
    return this;
  }
  set2f(name, x, y) {
    const l = this.location(name);
    if (l) this.gl.uniform2f(l, x, y);
    return this;
  }
  set3f(name, x, y, z) {
    const l = this.location(name);
    if (l) this.gl.uniform3f(l, x, y, z);
    return this;
  }
  set4f(name, x, y, z, w) {
    const l = this.location(name);
    if (l) this.gl.uniform4f(l, x, y, z, w);
    return this;
  }
  set1i(name, x) {
    const l = this.location(name);
    if (l) this.gl.uniform1i(l, x);
    return this;
  }
  set3fv(name, arr) {
    const l = this.location(name);
    if (l) this.gl.uniform3fv(l, arr);
    return this;
  }
  setTexture(name, unit, texture) {
    const l = this.location(name);
    if (!l) return this;
    this.gl.activeTexture(this.gl.TEXTURE0 + unit);
    this.gl.bindTexture(this.gl.TEXTURE_2D, texture);
    this.gl.uniform1i(l, unit);
    return this;
  }
  dispose() {
    const gl = this.gl;
    const program = this.program;
    if (!program) {
      this.locations.clear();
      return;
    }
    // Deleting a program that is still bound does not actually free it (WebGL keeps bound objects alive until they
    // are unbound), so unbind first — but only if the current binding is THIS object. A host-bound program from
    // another owner must stay bound and remain usable.
    try {
      if (!gl.isContextLost() && gl.getParameter(gl.CURRENT_PROGRAM) === program) {
        gl.useProgram(null);
      }
    } catch {
      /* context lost / invalid state: fall through and let delete be a no-op as well */
    }
    this.program = null;
    deleteQuietly(gl, "deleteProgram", program);
    this.locations.clear();
  }
}

/** Delete a GL object without letting a driver/context error mask the original failure being reported. */
export function deleteQuietly(gl, method, object) {
  try {
    if (typeof gl[method] === "function") gl[method](object);
  } catch {
    /* context lost during teardown: the object is already invalid */
  }
}

function compileShader(gl, type, source, label) {
  let shader = null;
  try {
    shader = gl.createShader(type);
    if (!shader) throw new FxError(FX_ERROR.SHADER_COMPILE, `${label}: 无法创建 shader 对象`, "gl.createShader() === null");
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
      const log = gl.getShaderInfoLog(shader) || "(no log)";
      throw new FxError(FX_ERROR.SHADER_COMPILE, `${label}: shader 编译失败`, log.slice(0, 4000));
    }
    return shader;
  } catch (err) {
    if (shader) deleteQuietly(gl, "deleteShader", shader);
    throw err;
  }
}

export function createTexture2D(gl, { width, height, internalFormat, format = gl.RGBA, type = gl.UNSIGNED_BYTE, filter = gl.LINEAR, wrap = gl.CLAMP_TO_EDGE }) {
  let tex = null;
  try {
    tex = gl.createTexture();
    if (!tex) throw new FxError(FX_ERROR.RENDER_TARGET, "无法创建 texture", "gl.createTexture() === null");
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texImage2D(gl.TEXTURE_2D, 0, internalFormat, Math.max(1, width | 0), Math.max(1, height | 0), 0, format, type, null);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, filter);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, filter);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, wrap);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, wrap);
    return tex;
  } catch (err) {
    if (tex) deleteQuietly(gl, "deleteTexture", tex);
    throw err;
  } finally {
    try {
      gl.bindTexture(gl.TEXTURE_2D, null);
    } catch {
      /* context lost */
    }
  }
}

/** Framebuffer colour target (no depth — every effect is 2D camera-space). */
export function createRenderTarget(gl, width, height, hdr = false) {
  const w = Math.max(1, width | 0);
  const h = Math.max(1, height | 0);
  const internalFormat = hdr ? gl.RGBA16F : gl.RGBA8;
  const type = hdr ? gl.HALF_FLOAT : gl.UNSIGNED_BYTE;
  let tex = null;
  let fbo = null;
  try {
    tex = createTexture2D(gl, { width: w, height: h, internalFormat, type });
    fbo = gl.createFramebuffer();
    if (!fbo) throw new FxError(FX_ERROR.RENDER_TARGET, "无法创建 framebuffer", "gl.createFramebuffer() === null");
    gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
    const status = gl.checkFramebufferStatus(gl.FRAMEBUFFER);
    if (status !== gl.FRAMEBUFFER_COMPLETE) {
      throw new FxError(FX_ERROR.RENDER_TARGET, "render target 不完整", `status=0x${status.toString(16)} ${w}x${h} hdr=${hdr}`);
    }
    return { fbo, tex, width: w, height: h, hdr };
  } catch (err) {
    if (fbo) deleteQuietly(gl, "deleteFramebuffer", fbo);
    if (tex) deleteQuietly(gl, "deleteTexture", tex);
    throw err;
  } finally {
    try {
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    } catch {
      /* context lost */
    }
  }
}

export function resizeRenderTarget(gl, rt, width, height, hdr = rt.hdr) {
  const w = Math.max(1, width | 0);
  const h = Math.max(1, height | 0);
  if (rt && rt.width === w && rt.height === h) return rt;
  if (rt) {
    gl.deleteFramebuffer(rt.fbo);
    gl.deleteTexture(rt.tex);
  }
  return createRenderTarget(gl, w, h, hdr);
}

export function deleteRenderTarget(gl, rt) {
  if (!rt) return;
  if (rt.fbo) gl.deleteFramebuffer(rt.fbo);
  if (rt.tex) gl.deleteTexture(rt.tex);
}

export function createBuffer(gl, target, byteLength, usage = gl.DYNAMIC_DRAW, initialData = null) {
  let buf = null;
  try {
    buf = gl.createBuffer();
    if (!buf) throw new FxError(FX_ERROR.RENDER_TARGET, "无法创建 buffer", "gl.createBuffer() === null");
    gl.bindBuffer(target, buf);
    gl.bufferData(target, initialData || byteLength, usage);
    return buf;
  } catch (err) {
    if (buf) deleteQuietly(gl, "deleteBuffer", buf);
    throw err;
  }
}

export function createVAO(gl) {
  const vao = gl.createVertexArray();
  if (!vao) throw new FxError(FX_ERROR.RENDER_TARGET, "无法创建 vertex array", "gl.createVertexArray() === null");
  return vao;
}

/** True when the context has been lost; cheap to call before any GL work. */
export function isLost(gl) {
  try {
    return !gl || gl.isContextLost();
  } catch {
    return true;
  }
}