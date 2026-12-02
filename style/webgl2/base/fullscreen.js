// Full-screen pass plumbing: one big triangle covers the viewport (no vertex buffer churn), every effect pass is
// a fragment shader. Effect shaders get `vUv`, plus (through engine.drawPass) `uTime`, `uView`, `uResolution`;
// design-space helpers live in glsl.js.

import { Program } from "./gl.js";
import { FULLSCREEN_VS, FRAG_HEADER } from "./glsl.js";

export function fragSource(body) {
  return FRAG_HEADER + body;
}

export class FullscreenState {
  constructor(gl) {
    this.gl = gl;
    this.vao = gl.createVertexArray();
    this.vbo = gl.createBuffer();
    gl.bindVertexArray(this.vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.vbo);
    // One oversized triangle: (-1,-1) (3,-1) (-1,3). Covers clip space exactly with no diagonal seam.
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    gl.bindVertexArray(null);
  }
  draw() {
    const gl = this.gl;
    gl.bindVertexArray(this.vao);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.bindVertexArray(null);
  }
  dispose() {
    const gl = this.gl;
    if (this.vao) gl.deleteVertexArray(this.vao);
    if (this.vbo) gl.deleteBuffer(this.vbo);
    this.vao = this.vbo = null;
  }
}

export class FullscreenPass {
  constructor(gl, fragBody, label = "fullscreen") {
    this.label = label;
    this.program = new Program(gl, FULLSCREEN_VS, fragSource(fragBody), label);
  }
  use() {
    return this.program.use();
  }
  dispose() {
    if (this.program) this.program.dispose();
    this.program = null;
  }
}