// Instanced additive line renderer.
//
// Used for everything that is a *stroke*: the lightning channel and its forks, floor cracks, electric arcs,
// spark streaks, shock rings and the wet-ground reflection of the bolt. Geometry is design-space pixels with
// per-segment width/colour/alpha, uploaded every frame (the effects drive appearance from time; ~1k segments
// is a few dozen KB per frame, far below the GPU cost of these pixels).
//
// One draw call, additive blending: order does not matter, so no sorting and no state thrash.

import { Program, deleteQuietly } from "./gl.js";
import { DESIGN_VS_HELPERS } from "./glsl.js";

const FLOATS_PER_SEGMENT = 12;
const BYTES_PER_SEGMENT = FLOATS_PER_SEGMENT * 4;

const LINE_VS = /* glsl */ `#version 300 es
precision highp float;
layout(location = 0) in vec2 aCorner;
layout(location = 1) in vec2 aP0;
layout(location = 2) in vec2 aP1;
layout(location = 3) in vec4 aStyle;   // width(design px), alpha, core gain, halo gain
layout(location = 4) in vec3 aColor;   // linear HDR
${DESIGN_VS_HELPERS}
out float vAcross;
out vec4 vStyle;
out vec3 vColor;
void main() {
  vec2 p0 = fxScreenPos(aP0);
  vec2 p1 = fxScreenPos(aP1);
  vec2 d = p1 - p0;
  float len = length(d);
  vec2 dir = len > 1e-4 ? d / len : vec2(1.0, 0.0);
  vec2 nrm = vec2(-dir.y, dir.x);
  float halfW = aStyle.x * uView.x * 0.5;
  float pad = max(halfW * 1.25, 1.5 * uView.x);
  vec2 pos = mix(p0, p1, aCorner.x * 0.5 + 0.5) + nrm * (aCorner.y * (halfW + pad)) + dir * (aCorner.x * (halfW * 0.6 + pad * 0.6));
  gl_Position = vec4(fxClipPos(pos), 0.0, 1.0);
  vAcross = aCorner.y;
  vStyle = aStyle;
  vColor = aColor;
}
`;

const LINE_FS = /* glsl */ `#version 300 es
precision highp float;
in float vAcross;
in vec4 vStyle;
in vec3 vColor;
uniform int uMode;   // 0 = additive glow (premultiplied), 1 = alpha soot (straight)
out vec4 fragColor;
void main() {
  float a = abs(vAcross);
  float core = 1.0 - smoothstep(0.55, 1.0, a);
  core *= core;
  float halo = pow(max(0.0, 1.0 - a), 2.6);
  float e = vStyle.w * halo + vStyle.z * core;
  float alpha = e * vStyle.y;
  if (uMode == 1) {
    fragColor = vec4(vColor, alpha);
    return;
  }
  fragColor = vec4(vColor * alpha, 0.0);
}
`;

/** Writer + GPU buffer for one engine instance. `mode` is "add" for light strokes, "alpha" for soot. */
export class LineRenderer {
  constructor(gl, capacity = 6144, mode = "add") {
    this.gl = gl;
    this.mode = mode;
    this.capacity = capacity;
    this.count = 0;
    this.data = new Float32Array(capacity * FLOATS_PER_SEGMENT);
    this.program = null;
    this.vao = null;
    this.quadVbo = null;
    this.instVbo = null;
    try {
      this.program = new Program(gl, LINE_VS, LINE_FS, mode === "alpha" ? "lines-alpha" : "lines");

      this.vao = gl.createVertexArray();
      this.quadVbo = gl.createBuffer();
      if (!this.vao) throw new Error("gl.createVertexArray() returned null");
      if (!this.quadVbo) throw new Error("gl.createBuffer() returned null");
      gl.bindVertexArray(this.vao);
      gl.bindBuffer(gl.ARRAY_BUFFER, this.quadVbo);
      // two triangles, x = along the segment, y = across
      gl.bufferData(
        gl.ARRAY_BUFFER,
        new Float32Array([-1, -1, 1, -1, 1, 1, -1, -1, 1, 1, -1, 1]),
        gl.STATIC_DRAW
      );
      gl.enableVertexAttribArray(0);
      gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
      gl.bindVertexArray(null);

      this.instVbo = gl.createBuffer();
      if (!this.instVbo) throw new Error("gl.createBuffer() returned null");
      gl.bindBuffer(gl.ARRAY_BUFFER, this.instVbo);
      gl.bufferData(gl.ARRAY_BUFFER, this.data.byteLength, gl.DYNAMIC_DRAW);
      this._bindInstanceAttribs();
    } catch (err) {
      this.dispose();
      throw err;
    } finally {
      try {
        gl.bindVertexArray(null);
        gl.bindBuffer(gl.ARRAY_BUFFER, null);
      } catch {
        /* context lost */
      }
    }
  }

  _bindInstanceAttribs() {
    const gl = this.gl;
    gl.bindVertexArray(this.vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.instVbo);
    const S = BYTES_PER_SEGMENT;
    gl.enableVertexAttribArray(1);
    gl.vertexAttribPointer(1, 2, gl.FLOAT, false, S, 0);
    gl.vertexAttribDivisor(1, 1);
    gl.enableVertexAttribArray(2);
    gl.vertexAttribPointer(2, 2, gl.FLOAT, false, S, 8);
    gl.vertexAttribDivisor(2, 1);
    gl.enableVertexAttribArray(3);
    gl.vertexAttribPointer(3, 4, gl.FLOAT, false, S, 16);
    gl.vertexAttribDivisor(3, 1);
    gl.enableVertexAttribArray(4);
    gl.vertexAttribPointer(4, 3, gl.FLOAT, false, S, 32);
    gl.vertexAttribDivisor(4, 1);
    gl.bindVertexArray(null);
  }

  begin() {
    this.count = 0;
    return this;
  }

  /** width in design px; color = [r,g,b] linear (may exceed 1 for bloom); core/halo are additive gains. */
  add(x0, y0, x1, y1, width, color, alpha = 1, core = 1, halo = 1) {
    if (this.count >= this.capacity) this._grow();
    const o = this.count * FLOATS_PER_SEGMENT;
    const d = this.data;
    d[o] = x0;
    d[o + 1] = y0;
    d[o + 2] = x1;
    d[o + 3] = y1;
    d[o + 4] = width;
    d[o + 5] = alpha;
    d[o + 6] = core;
    d[o + 7] = halo;
    d[o + 8] = color[0];
    d[o + 9] = color[1];
    d[o + 10] = color[2];
    d[o + 11] = 0;
    this.count++;
  }

  _grow() {
    const gl = this.gl;
    this.capacity *= 2;
    const next = new Float32Array(this.capacity * FLOATS_PER_SEGMENT);
    next.set(this.data);
    this.data = next;
    gl.bindBuffer(gl.ARRAY_BUFFER, this.instVbo);
    gl.bufferData(gl.ARRAY_BUFFER, this.data.byteLength, gl.DYNAMIC_DRAW);
    gl.bindBuffer(gl.ARRAY_BUFFER, null);
  }

  end() {
    const gl = this.gl;
    gl.bindBuffer(gl.ARRAY_BUFFER, this.instVbo);
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, this.data.subarray(0, this.count * FLOATS_PER_SEGMENT));
    gl.bindBuffer(gl.ARRAY_BUFFER, null);
  }

  draw(view) {
    if (this.count === 0) return;
    const gl = this.gl;
    const p = this.program.use();
    p.set3f("uView", view.scale, view.x, view.y);
    p.set2f("uResolution", view.width, view.height);
    p.set1i("uMode", this.mode === "alpha" ? 1 : 0);
    gl.enable(gl.BLEND);
    gl.blendEquation(gl.FUNC_ADD);
    if (this.mode === "alpha") gl.blendFuncSeparate(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA, gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    else gl.blendFunc(gl.ONE, gl.ONE);
    gl.disable(gl.DEPTH_TEST);
    gl.bindVertexArray(this.vao);
    gl.drawArraysInstanced(gl.TRIANGLES, 0, 6, this.count);
    gl.bindVertexArray(null);
    gl.disable(gl.BLEND);
  }

  dispose() {
    const gl = this.gl;
    if (this.program) this.program.dispose();
    if (this.vao) deleteQuietly(gl, "deleteVertexArray", this.vao);
    if (this.quadVbo) deleteQuietly(gl, "deleteBuffer", this.quadVbo);
    if (this.instVbo) deleteQuietly(gl, "deleteBuffer", this.instVbo);
    this.program = this.vao = this.quadVbo = this.instVbo = null;
    this.count = 0;
  }
}