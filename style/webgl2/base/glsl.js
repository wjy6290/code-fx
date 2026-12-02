// Shared GLSL snippets. Every shader in this style line is procedural: no image assets, no font textures —
// value noise + fbm for clouds/smoke/fire erosion, analytic SDFs for sigils/scorch, hash for grain.

export const GLSL_HASH = /* glsl */ `
float fxHash11(float p) {
  p = fract(p * 0.1031);
  p *= p + 33.33;
  p *= p + p;
  return fract(p);
}
float fxHash12(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}
vec2 fxHash22(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * vec3(0.1031, 0.1030, 0.0973));
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.xx + p3.yz) * p3.zy);
}
`;

export const GLSL_NOISE = /* glsl */ `
float fxNoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  float a = fxHash12(i);
  float b = fxHash12(i + vec2(1.0, 0.0));
  float c = fxHash12(i + vec2(0.0, 1.0));
  float d = fxHash12(i + vec2(1.0, 1.0));
  return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
}
float fxFbm(vec2 p, int octaves) {
  float sum = 0.0;
  float amp = 0.5;
  float norm = 0.0;
  for (int i = 0; i < 6; i++) {
    if (i >= octaves) break;
    sum += amp * fxNoise(p);
    norm += amp;
    p = p * 2.03 + vec2(11.7, 7.3);
    amp *= 0.5;
  }
  return sum / max(norm, 1e-4);
}
// Domain-warped fbm, the cheap trick that makes fire/smoke read as turbulent instead of blobby.
float fxWarpFbm(vec2 p, int octaves, float warp) {
  vec2 q = vec2(fxFbm(p + vec2(1.3, 8.2), octaves), fxFbm(p + vec2(7.1, 2.9), octaves));
  return fxFbm(p + warp * (q * 2.0 - 1.0), octaves);
}
`;

export const GLSL_UTIL = /* glsl */ `
const float FX_TAU = 6.28318530718;
mat2 fxRot(float a) {
  float s = sin(a), c = cos(a);
  return mat2(c, -s, s, c);
}
float fxLuma(vec3 c) { return dot(c, vec3(0.2126, 0.7152, 0.0722)); }
float fxSaturate(float x) { return clamp(x, 0.0, 1.0); }
vec3 fxSaturate3(vec3 c) { return clamp(c, 0.0, 1.0); }
// ACES fitted (Narkowicz) — cheap filmic shoulder used in the final composite.
vec3 fxAces(vec3 x) {
  const float a = 2.51;
  const float b = 0.03;
  const float c = 2.43;
  const float d = 0.59;
  const float e = 0.14;
  return clamp((x * (a * x + b)) / (x * (c * x + d) + e), 0.0, 1.0);
}
float fxHashGrain(vec2 p) { return fxHash12(p) - 0.5; }
`;

/** Common header for effect-authored fragment shaders (engine.createPass prepends this). */
export const FRAG_HEADER = /* glsl */ `#version 300 es
precision highp float;
precision highp int;
`;

/** Full-screen pass vertex shader: emits vUv in [0,1] and a big triangle covering the viewport. */
export const FULLSCREEN_VS = /* glsl */ `#version 300 es
precision highp float;
layout(location = 0) in vec2 aPos;
out vec2 vUv;
void main() {
  vUv = aPos * 0.5 + 0.5;
  gl_Position = vec4(aPos, 0.0, 1.0);
}
`;

/**
 * Vertex shader for instanced design-space geometry (lines / billboards). `uView` maps design pixels to canvas
 * pixels with y pointing down: screen = design * view.x + view.yz. `uResolution` is the canvas pixel size.
 */
export const DESIGN_VS_HELPERS = /* glsl */ `
uniform vec3 uView;
uniform vec2 uResolution;
mat2 fxRot(float a) {
  float s = sin(a), c = cos(a);
  return mat2(c, -s, s, c);
}
vec2 fxScreenPos(vec2 designPos) {
  return designPos * uView.x + uView.yz;
}
vec2 fxClipPos(vec2 screenPos) {
  return vec2(screenPos.x / uResolution.x * 2.0 - 1.0, 1.0 - screenPos.y / uResolution.y * 2.0);
}
`;

/** Design-space pixel coordinate from gl_FragCoord, for full-screen effect passes. */
export const DESIGN_FRAG_HELPERS = /* glsl */ `
uniform vec3 uView;
uniform vec2 uResolution;
vec2 fxDesignCoord() {
  vec2 screen = vec2(gl_FragCoord.x, uResolution.y - gl_FragCoord.y);
  return (screen - uView.yz) / uView.x;
}
`;