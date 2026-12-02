// Instanced soft-particle renderer: fire puffs, smoke, sparks, embers and glints.
//
// Two passes per frame: alpha-blended smoke first (the effects submit it back-to-front), then additive HDR
// fire/sparks/embers. The fragment shader is fully procedural (domain-warped fbm erosion), so smoke and fire get
// soft, non-elliptical edges without any sprite assets. Per-instance data carries everything the shader needs;
// motion is closed form on the CPU side (see effects/fireball-throw.js), so seeking to any t is exact.

import { Program, deleteQuietly } from "./gl.js";
import { DESIGN_VS_HELPERS, GLSL_HASH, GLSL_NOISE, GLSL_UTIL } from "./glsl.js";

const FLOATS_PER_PARTICLE = 12;
const BYTES_PER_PARTICLE = FLOATS_PER_PARTICLE * 4;

const PARTICLE_VS = /* glsl */ `#version 300 es
precision highp float;
layout(location = 0) in vec2 aCorner;
layout(location = 1) in vec2 aPos;
layout(location = 2) in vec2 aShape;   // size (design px), stretch (x multiplier)
layout(location = 3) in float aRot;
layout(location = 4) in vec3 aColor;
layout(location = 5) in vec4 aParams;  // alpha, kind, seed, unused
${DESIGN_VS_HELPERS}
out vec2 vUv;
out vec3 vColor;
out vec4 vParams;
void main() {
  vec2 local = aCorner * aShape.x;
  local.x *= aShape.y;
  local = fxRot(aRot) * local;
  vec2 p = fxScreenPos(aPos) + local;
  gl_Position = vec4(fxClipPos(p), 0.0, 1.0);
  vUv = aCorner;
  vColor = aColor;
  vParams = aParams;
}
`;

const PARTICLE_FS = /* glsl */ `#version 300 es
precision highp float;
in vec2 vUv;
in vec3 vColor;
in vec4 vParams;
uniform float uTime;
uniform int uMode;   // 0 = additive (fire/spark/ember/glint), 1 = alpha (smoke)
out vec4 fragColor;
${GLSL_HASH}
${GLSL_NOISE}
${GLSL_UTIL}
void main() {
  float kind = vParams.y;
  float seed = vParams.z;
  float alpha = vParams.x;

  if (uMode == 1) {
    // ---- smoke: warped fbm erosion, soft irregular edge, lit only by the fire behind it
    float turb = fxWarpFbm(vUv * 1.55 + vec2(seed * 11.3, seed * 7.7), 4, 1.15);
    float r = length(vUv);
    float edge = 1.0 - smoothstep(0.18, 1.0, r + (turb - 0.5) * 0.62);
    float a = edge * alpha;
    if (a < 0.003) discard;
    vec3 c = vColor * (0.55 + 0.9 * turb);
    fragColor = vec4(c, a);
    return;
  }

  if (kind < 0.5) {
    // ---- fire puff: hot core / cooling rim, turbulent boundary
    float turb = fxWarpFbm(vUv * 1.9 + vec2(seed * 13.7, seed * 3.1), 3, 1.0);
    float r = length(vUv);
    float edge = 1.0 - smoothstep(0.42, 1.0, r + (turb - 0.5) * 0.55);
    float hot = pow(max(0.0, 1.0 - r), 1.7) * (0.5 + 0.5 * turb);
    vec3 c = vColor * (0.30 + 1.7 * hot) + vec3(1.0, 0.86, 0.62) * (hot * hot * 0.85);
    fragColor = vec4(c * edge * alpha, 0.0);
    return;
  }
  if (kind < 1.5) {
    // ---- spark streak: elongated along the quad x axis, white-hot head
    vec2 q = vec2(vUv.x * 0.42, vUv.y * 1.35);
    float r = length(q);
    float body = pow(max(0.0, 1.0 - r), 2.2);
    float core = pow(max(0.0, 1.0 - r * 2.2), 2.0);
    vec3 c = vColor * (body * 1.6 + core * 2.6) + vec3(1.0, 0.92, 0.78) * core * 1.4;
    fragColor = vec4(c * alpha, 0.0);
    return;
  }
  if (kind < 2.5) {
    // ---- ember: small flickering dot
    float fl = 0.62 + 0.38 * sin(seed * 91.7 + uTime * 24.0 + vUv.x * 4.0);
    float r = length(vUv);
    float a = pow(max(0.0, 1.0 - r), 3.0) * alpha * fl;
    fragColor = vec4(vColor * a, 0.0);
    return;
  }
  if (kind < 3.5) {
    // ---- glint / mote: tiny star, used for charge motes and impact sparkles
    vec2 p = abs(vUv);
    float star = max(0.0, 1.0 - p.x * 10.0 - p.y * 1.4) + max(0.0, 1.0 - p.y * 10.0 - p.x * 1.4);
    float r = length(vUv);
    float a = (star * 0.9 + pow(max(0.0, 1.0 - r), 4.0) * 0.5) * alpha;
    fragColor = vec4(vColor * a * 1.6, 0.0);
    return;
  }
  // ---- soft hot core (fireball head / explosion flash billboard)
  float r = length(vUv);
  float g = pow(max(0.0, 1.0 - r), 2.2);
  fragColor = vec4(vColor * g * g * alpha, 0.0);
}
`;

class ParticleBuffer {
  constructor(gl, sharedQuad, capacity) {
    this.gl = gl;
    this.capacity = capacity;
    this.count = 0;
    this.data = new Float32Array(capacity * FLOATS_PER_PARTICLE);
    this.vao = null;
    this.instVbo = null;
    try {
      this.vao = gl.createVertexArray();
      if (!this.vao) throw new Error("gl.createVertexArray() returned null");
      gl.bindVertexArray(this.vao);
      // shared quad: positions live in a buffer owned by ParticleRenderer
      gl.bindBuffer(gl.ARRAY_BUFFER, sharedQuad.buffer);
      gl.enableVertexAttribArray(0);
      gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
      gl.bindVertexArray(null);

      this.instVbo = gl.createBuffer();
      if (!this.instVbo) throw new Error("gl.createBuffer() returned null");
      gl.bindBuffer(gl.ARRAY_BUFFER, this.instVbo);
      gl.bufferData(gl.ARRAY_BUFFER, this.data.byteLength, gl.DYNAMIC_DRAW);
      this._bindAttribs();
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
  _bindAttribs() {
    const gl = this.gl;
    gl.bindVertexArray(this.vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.instVbo);
    const S = BYTES_PER_PARTICLE;
    const attr = (loc, n, offset) => {
      gl.enableVertexAttribArray(loc);
      gl.vertexAttribPointer(loc, n, gl.FLOAT, false, S, offset);
      gl.vertexAttribDivisor(loc, 1);
    };
    attr(1, 2, 0);
    attr(2, 2, 8);
    attr(3, 1, 16);
    attr(4, 3, 20);
    attr(5, 4, 32);
    gl.bindVertexArray(null);
  }
  push(x, y, size, stretch, rot, color, alpha, kind, seed) {
    if (this.count >= this.capacity) this._grow();
    const o = this.count * FLOATS_PER_PARTICLE;
    const d = this.data;
    d[o] = x;
    d[o + 1] = y;
    d[o + 2] = size;
    d[o + 3] = stretch;
    d[o + 4] = rot;
    d[o + 5] = color[0];
    d[o + 6] = color[1];
    d[o + 7] = color[2];
    d[o + 8] = alpha;
    d[o + 9] = kind;
    d[o + 10] = seed;
    d[o + 11] = 0;
    this.count++;
  }
  _grow() {
    const gl = this.gl;
    this.capacity *= 2;
    const next = new Float32Array(this.capacity * FLOATS_PER_PARTICLE);
    next.set(this.data);
    this.data = next;
    gl.bindBuffer(gl.ARRAY_BUFFER, this.instVbo);
    gl.bufferData(gl.ARRAY_BUFFER, this.data.byteLength, gl.DYNAMIC_DRAW);
    gl.bindBuffer(gl.ARRAY_BUFFER, null);
  }
  upload() {
    if (this.count === 0) return;
    const gl = this.gl;
    gl.bindBuffer(gl.ARRAY_BUFFER, this.instVbo);
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, this.data.subarray(0, this.count * FLOATS_PER_PARTICLE));
    gl.bindBuffer(gl.ARRAY_BUFFER, null);
  }
  dispose() {
    const gl = this.gl;
    if (this.vao) deleteQuietly(gl, "deleteVertexArray", this.vao);
    if (this.instVbo) deleteQuietly(gl, "deleteBuffer", this.instVbo);
    this.vao = this.instVbo = null;
    this.count = 0;
  }
}

export class ParticleRenderer {
  constructor(gl, capacity = 1536) {
    this.gl = gl;
    this.program = null;
    this.quadBuffer = null;
    this.additive = null;
    this.smoke = null;
    try {
      this.program = new Program(gl, PARTICLE_VS, PARTICLE_FS, "particles");
      this.quadBuffer = gl.createBuffer();
      if (!this.quadBuffer) throw new Error("gl.createBuffer() returned null");
      gl.bindBuffer(gl.ARRAY_BUFFER, this.quadBuffer);
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, 1, 1, -1, -1, 1, 1, -1, 1]), gl.STATIC_DRAW);
      gl.bindBuffer(gl.ARRAY_BUFFER, null);
      this.additive = new ParticleBuffer(gl, { buffer: this.quadBuffer }, capacity);
      this.smoke = new ParticleBuffer(gl, { buffer: this.quadBuffer }, Math.max(256, capacity >> 2));
    } catch (err) {
      this.dispose();
      throw err;
    } finally {
      try {
        gl.bindBuffer(gl.ARRAY_BUFFER, null);
      } catch {
        /* context lost */
      }
    }
  }

  begin() {
    this.additive.count = 0;
    this.smoke.count = 0;
    return this;
  }

  /** Fire puff (additive HDR). size = radius in design px. */
  fire(x, y, size, color, alpha, seed, rot = 0, stretch = 1) {
    this.additive.push(x, y, size, stretch, rot, color, alpha, 0, seed);
  }
  /** Hot soft core (additive), for fireball head / flash. */
  core(x, y, size, color, alpha, seed, rot = 0, stretch = 1) {
    this.additive.push(x, y, size, stretch, rot, color, alpha, 4, seed);
  }
  /** Spark streak (additive); stretch > 1 elongates along `rot`. */
  spark(x, y, size, color, alpha, seed, rot = 0, stretch = 4) {
    this.additive.push(x, y, size, stretch, rot, color, alpha, 1, seed);
  }
  /** Ember (additive); size = radius. */
  ember(x, y, size, color, alpha, seed) {
    this.additive.push(x, y, size, 1, 0, color, alpha, 2, seed);
  }
  /** Glint/mote star (additive); size = radius. */
  glint(x, y, size, color, alpha, seed) {
    this.additive.push(x, y, size, 1, 0, color, alpha, 3, seed);
  }
  /** Smoke puff (alpha blended). Submit back-to-front. size = radius. */
  smokePuff(x, y, size, color, alpha, seed, rot = 0, stretch = 1) {
    this.smoke.push(x, y, size, stretch, rot, color, alpha, 5, seed);
  }

  end() {
    this.additive.upload();
    this.smoke.upload();
  }

  draw(view, time) {
    const gl = this.gl;
    const p = this.program.use();
    p.set3f("uView", view.scale, view.x, view.y);
    p.set2f("uResolution", view.width, view.height);
    p.set1f("uTime", time);
    gl.enable(gl.BLEND);
    gl.blendEquation(gl.FUNC_ADD);

    if (this.smoke.count > 0) {
      gl.blendFuncSeparate(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA, gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
      p.set1i("uMode", 1);
      gl.bindVertexArray(this.smoke.vao);
      gl.drawArraysInstanced(gl.TRIANGLES, 0, 6, this.smoke.count);
    }
    if (this.additive.count > 0) {
      gl.blendFunc(gl.ONE, gl.ONE);
      p.set1i("uMode", 0);
      gl.bindVertexArray(this.additive.vao);
      gl.drawArraysInstanced(gl.TRIANGLES, 0, 6, this.additive.count);
    }
    gl.bindVertexArray(null);
    gl.disable(gl.BLEND);
  }

  dispose() {
    const gl = this.gl;
    if (this.program) this.program.dispose();
    if (this.additive) this.additive.dispose();
    if (this.smoke) this.smoke.dispose();
    if (this.quadBuffer) deleteQuietly(gl, "deleteBuffer", this.quadBuffer);
    this.program = null;
    this.additive = null;
    this.smoke = null;
    this.quadBuffer = null;
  }
}