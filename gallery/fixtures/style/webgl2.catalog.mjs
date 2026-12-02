// gallery/fixtures/style/webgl2.catalog.mjs
// ---------------------------------------------------------------------------
// 契约夹具 · WebGL2 写实风格（CONTRACT.md §1/§3）。
// 真实 WebGL2 风格会话交付 `style/webgl2/catalog.js` 后，gallery/build.mjs 会优先使用真实
// catalog.js；本文件只在真实 catalog 缺失时作为构建/预览输入，字段与真实条目一致。
//
// 本实现自包含（无 import、无第三方库），顶点/片元着色器全部内联：
//   * `create({ canvas, seed, palette })` 只使用宿主传入的 canvas —— 不自行 document.createElement
//     获取 WebGL2 上下文；上下文由 gallery/app/players/style.js 的共享池提供。
//   * 全屏三角形 + 程序化噪声：雷击=噪声扰动通道/分岔/地面法印/冲击环/焦痕；火球=蓄力旋涡/
//     弹道尾迹/程序化火焰球/命中爆发。相同 seed + t 输出稳定；palette 直接进 shader uniform 换色。
//   * t >= duration 时运行时清屏（透明空帧）；dispose() 幂等删除 program/buffer/VAO。
// 关键时点与上游对齐：雷击首闪 0.76s、复闪 1.04/1.26s；火球蓄力 0.08s、发射 0.95s、命中 1.41s。
// ---------------------------------------------------------------------------

/** 构建期标注：这些条目是契约夹具，不是最终风格资产。 */
export const fixture = true;

const TAU = Math.PI * 2;

// ---------------------------------------------------------------------------
// WebGL 公共底座：编译/链接/全屏三角形/uniform/render/dispose
// ---------------------------------------------------------------------------
const VERTEX_SHADER = `#version 300 es
layout(location = 0) in vec2 aPosition;
void main() { gl_Position = vec4(aPosition, 0.0, 1.0); }`;

const SHARED_FRAGMENT_HEADER = `#version 300 es
precision highp float;
uniform vec2 uResolution;
uniform float uTime;
uniform int uSeed;
uniform vec3 uPalette[8];
out vec4 outColor;
const float TAU = 6.28318530718;
float hash11(float p) { p = fract(p * 0.1031); p *= p + 33.33; p *= p + p; return fract(p); }
float hash21(vec2 p) { vec3 p3 = fract(vec3(p.xyx) * 0.1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
float vnoise(vec2 p) {
  vec2 i = floor(p); vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  float a = hash21(i);
  float b = hash21(i + vec2(1.0, 0.0));
  float c = hash21(i + vec2(0.0, 1.0));
  float d = hash21(i + vec2(1.0, 1.0));
  return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
}
float fbm(vec2 p) {
  float v = 0.0; float amp = 0.5;
  mat2 rot = mat2(0.8, 0.6, -0.6, 0.8);
  for (int i = 0; i < 4; i++) { v += amp * vnoise(p); p = rot * p * 2.03; amp *= 0.5; }
  return v;
}
vec3 ramp(float x) {
  float s = clamp(x, 0.0, 1.0) * 7.0;
  int i = int(floor(s));
  int j = min(i + 1, 7);
  return mix(uPalette[i], uPalette[j], fract(s));
}
`;

const LIGHTNING_FRAGMENT = `${SHARED_FRAGMENT_HEADER}
uniform vec2 uOrigin;
const float DURATION = 3.0;
const float STRIKE0 = 0.76;
const float STRIKE1 = 1.04;
const float STRIKE2 = 1.26;

float flick(float a) {
  if (a < 0.0) return 0.0;
  float frame = floor(a * 30.0);
  return 0.55 + 0.5 * hash11(frame * 1.77 + float(uSeed) * 13.1);
}
float strikeEnv(float t, float at, float gain) {
  float a = t - at;
  if (a < 0.0 || a > 0.5) return 0.0;
  return gain * flick(a) * (1.0 - smoothstep(0.2, 0.5, a));
}
float strikeStrength(float t) {
  float s = strikeEnv(t, STRIKE0, 1.0);
  s = max(s, strikeEnv(t, STRIKE1, 0.82));
  s = max(s, strikeEnv(t, STRIKE2, 0.58));
  return s;
}
float boltOffset(float yn) {
  float sf = float(uSeed) * 0.371;
  float n = 0.0;
  n += (vnoise(vec2(yn * 5.0 + sf, sf * 1.7)) - 0.5) * 0.15;
  n += (vnoise(vec2(yn * 13.0 + sf * 2.3, sf * 3.1)) - 0.5) * 0.06;
  n += (vnoise(vec2(yn * 31.0 + sf * 5.7, sf * 7.3)) - 0.5) * 0.024;
  return n;
}
float segDist(vec2 p, vec2 a, vec2 b) {
  vec2 pa = p - a; vec2 ba = b - a;
  float h = clamp(dot(pa, ba) / max(1e-4, dot(ba, ba)), 0.0, 1.0);
  return length(pa - ba * h);
}
float channelX(float yn) {
  float conv = 1.0 - smoothstep(0.84, 1.0, yn);
  return uOrigin.x + boltOffset(yn) * 82.0 * conv;
}
float boltDistance(vec2 p) {
  float topY = -30.0;
  float bottomY = uOrigin.y;
  float dMain = 1e5;
  if (p.y >= topY - 50.0 && p.y <= bottomY + 12.0) {
    float yn = clamp((p.y - topY) / (bottomY - topY), 0.0, 1.0);
    dMain = abs(p.x - channelX(yn));
  }
  float dBranch = 1e5;
  for (int b = 0; b < 3; b++) {
    float fb = float(b);
    float startYn = 0.15 + 0.16 * fb + 0.07 * hash11(fb * 3.1 + float(uSeed));
    float startY = mix(topY, bottomY, startYn);
    float startX = channelX(startYn);
    float dir = (b == 1) ? -1.0 : 1.0;
    float len = 120.0 + 90.0 * hash11(fb * 7.7 + float(uSeed));
    vec2 a = vec2(startX, startY);
    vec2 e = vec2(startX + dir * len * (0.6 + 0.4 * hash11(fb + 2.0)), startY + len * (0.5 + 0.5 * hash11(fb + 5.0)));
    vec2 mid = mix(a, e, 0.5) + vec2(dir * 14.0, -10.0);
    dBranch = min(dBranch, min(segDist(p, a, mid), segDist(p, mid, e)));
  }
  return min(dMain, dBranch + 5.0);
}
void main() {
  vec2 p = gl_FragCoord.xy;
  p.y = uResolution.y - p.y;   // 统一到左上原点像素坐标
  vec2 o = uOrigin;
  float t = uTime;
  float charge = clamp(t / STRIKE0, 0.0, 1.0);
  float env = strikeStrength(t);
  float fadeOut = 1.0 - smoothstep(2.55, DURATION, t);
  float post = smoothstep(STRIKE0 - 0.02, STRIKE0 + 0.1, t);

  vec3 col = vec3(0.0);
  float alpha = 0.0;

  // 1) 夜空云层：蓄能时被法印照亮，落雷时整片闪光
  float skyDist = length(vec2(p.x - o.x, (p.y - 96.0) * 0.72));
  float cloud = fbm(vec2(p.x * 0.006, p.y * 0.011) + vec2(float(uSeed) * 0.13, t * 0.04));
  float cloudGlow = exp(-skyDist / 280.0) * (0.28 * charge * charge + 0.95 * env + 0.1 * post);
  vec3 cloudCol = ramp(0.16 + 0.4 * cloud);
  float cloudA = clamp(cloudGlow * (0.32 + 0.68 * cloud) * fadeOut, 0.0, 0.95);
  col += cloudCol * cloudA;
  alpha = max(alpha, cloudA);

  // 2) 地面法印：虚线双环 + 旋转刻度
  vec2 g = vec2(p.x - o.x, (p.y - o.y) * 2.6);
  float gr = length(g);
  float ga = atan(g.y, g.x);
  float runeR = 66.0 + 44.0 * charge;
  float rune = exp(-pow((gr - runeR) / 2.8, 2.0));
  float dash = step(0.34, fract(ga / TAU * 18.0 + t * 0.55));
  float innerRing = exp(-pow((gr - runeR * 0.58) / 2.0, 2.0));
  float runeGlow = exp(-pow((gr - runeR) / 24.0, 2.0)) * 0.22;
  float runeAlpha = clamp((rune * dash + innerRing * 0.7 + runeGlow) * (charge * 0.55 + env * 0.85) * fadeOut, 0.0, 1.0);
  col += ramp(0.42 + 0.32 * dash + 0.26 * env) * runeAlpha;
  alpha = max(alpha, runeAlpha);

  // 3) 闪电主通道 + 支路：外晕/内芯/白热核
  if (env > 0.002) {
    float d = boltDistance(p);
    float core = exp(-(d * d) / 8.0);
    float inner = exp(-(d * d) / 98.0);
    float halo = exp(-(d * d) / (2.0 * 34.0 * 34.0));
    float heat = core * 1.5 + inner * 0.75 + halo * 0.35;
    vec3 boltCol = ramp(0.5 + 0.45 * core) * (core * 1.3 + inner * 0.9) + uPalette[7] * core * 1.6;
    float ba = clamp(heat * env * 0.9, 0.0, 1.0);
    col += boltCol * ba;
    alpha = max(alpha, ba);
  }

  // 4) 落点：白闪 + 地面冲击环 + 电弧火花 + 焦痕
  if (post > 0.0) {
    for (int i = 0; i < 3; i++) {
      float at = (i == 0) ? STRIKE0 : ((i == 1) ? STRIKE1 : STRIKE2);
      float a = t - at;
      if (a < 0.0 || a > 0.62) continue;
      float u = a / 0.62;
      float fade = (1.0 - u) * ((i == 0) ? 1.0 : 0.72);
      float ringR = (30.0 + u * 470.0) * (1.0 + float(i) * 0.08);
      float ring = exp(-pow(abs(gr - ringR) / 3.6, 2.0)) * fade;
      float flash = exp(-gr / (100.0 + 80.0 * fade)) * fade;
      col += ramp(0.78) * (ring * 0.9 + flash * 0.85);
      alpha = max(alpha, clamp(ring * 0.9 + flash * 0.9, 0.0, 1.0));
    }
    float scorch = smoothstep(STRIKE0, STRIKE0 + 0.22, t) * (1.0 - smoothstep(2.4, DURATION, t));
    float scorchMask = exp(-pow(gr / 88.0, 2.0)) * scorch * 0.4;
    col += uPalette[0] * scorchMask;
    alpha = max(alpha, clamp(scorchMask * 2.0, 0.0, 1.0));
    // 地面电弧火花：程序化闪烁亮点
    vec2 rel = p - o;
    float rad = length(rel);
    float cell = hash21(floor(p / 10.0) + floor(t * 20.0 + float(uSeed) * 7.0));
    float spark = step(0.982, cell) * smoothstep(480.0, 110.0, rad) * post * fadeOut;
    spark *= 0.5 + 0.5 * sin(rad * 0.4 - t * 40.0);
    col += ramp(0.86) * spark;
    alpha = max(alpha, spark);
    // 全屏环境闪光（照亮地面/空气）
    float amb = env * 0.12 * (0.45 + 0.55 * fbm(p * 0.008 + float(uSeed))) * (1.0 - smoothstep(o.y + 40.0, o.y + 120.0, p.y));
    col += ramp(0.4) * amb;
    alpha = max(alpha, amb);
  }

  col = clamp(col, 0.0, 1.0) * fadeOut;
  alpha = clamp(alpha * fadeOut, 0.0, 1.0);
  outColor = vec4(col, alpha);   // canvas premultipliedAlpha: true → 直接输出预乘颜色
}
`;

const FIREBALL_FRAGMENT = `${SHARED_FRAGMENT_HEADER}
uniform vec2 uHand;
uniform vec2 uTarget;
const float DURATION = 2.5;
const float CHARGE = 0.08;
const float THROW_AT = 0.95;
const float HIT_AT = 1.41;

vec2 trajectory(float s) {
  vec2 ctrl = mix(uHand, uTarget, 0.5) + vec2(20.0, -140.0);
  vec2 a = mix(uHand, ctrl, s);
  vec2 b = mix(ctrl, uTarget, s);
  return mix(a, b, s);
}
float easeOut(float x) { x = clamp(x, 0.0, 1.0); return 1.0 - (1.0 - x) * (1.0 - x); }

void main() {
  vec2 p = gl_FragCoord.xy;
  p.y = uResolution.y - p.y;
  float t = uTime;
  vec3 col = vec3(0.0);
  float alpha = 0.0;

  // 背景暖色环境光（蓄力/飞行/爆发越亮）
  float warm = smoothstep(CHARGE, THROW_AT, t) * (1.0 - smoothstep(HIT_AT + 0.4, DURATION, t));
  float ambGlow = exp(-length(p - uHand) / 320.0) * warm * 0.10;
  ambGlow += exp(-length(p - uTarget) / 300.0) * smoothstep(HIT_AT - 0.1, HIT_AT, t) * 0.18;
  col += ramp(0.35) * ambGlow;
  alpha = max(alpha, ambGlow);

  // 1) 蓄力：手部火球 + 旋转火舌 + 吸入火星
  if (t >= CHARGE && t < THROW_AT + 0.02) {
    float c = clamp((t - CHARGE) / (THROW_AT - CHARGE), 0.0, 1.0);
    vec2 q = p - uHand;
    float r = length(q);
    float ang = atan(q.y, q.x);
    float orbR = 7.0 + 26.0 * easeOut(c);
    float core = exp(-pow(r / orbR, 2.0) * 1.8);
    float glow = exp(-r / (orbR * 1.7));
    float swirl = exp(-pow((r - (orbR * 1.55 + 7.0 * sin(ang * 4.0 + t * 9.0))) / 4.5, 2.0));
    swirl *= 0.35 + 0.65 * pow(0.5 + 0.5 * sin(ang * 3.0 - t * 8.0), 2.0);
    float fire = clamp(core * 1.4 + glow * 0.7 + swirl * 0.7, 0.0, 1.0) * (0.5 + 0.5 * c);
    vec3 fireCol = ramp(0.35 + 0.55 * core + 0.2 * swirl) + uPalette[7] * core * 0.9;
    col += fireCol * fire;
    alpha = max(alpha, clamp(fire, 0.0, 1.0));
    // 吸入火星：以手为中心的概率亮点，随时间向手收拢
    vec2 rel = p - uHand;
    float rr = length(rel);
    float cell = hash21(floor(rel / 7.0) + floor(t * 26.0 + float(uSeed) * 3.0));
    float converge = smoothstep(190.0, 24.0, rr);
    float motes = step(0.975, cell) * converge * c;
    col += ramp(0.7) * motes;
    alpha = max(alpha, motes * 0.9);
  }

  // 2) 飞行：弹道火球 + 尾迹 + 拖尾火星
  if (t >= THROW_AT && t <= HIT_AT + 0.12) {
    float s = clamp((t - THROW_AT) / (HIT_AT - THROW_AT), 0.0, 1.0);
    vec2 ball = trajectory(s);
    float ballR = 17.0 + 6.0 * easeOut(s);
    float life = 1.0 - smoothstep(0.92, 1.12, s); // 命中后球体消失
    // 尾迹：沿弹道回看 6 个采样点
    float trail = 0.0;
    float trailHeat = 0.0;
    for (int k = 1; k <= 6; k++) {
      float fk = float(k);
      float sk = s - fk * 0.04;
      if (sk < 0.0) continue;
      vec2 tp = trajectory(sk);
      float d = length(p - tp);
      float w = (1.0 - fk / 7.0);
      trail += exp(-(d * d) / (2.0 * (ballR * (1.3 - fk * 0.14)) * (ballR * (1.3 - fk * 0.14)))) * w;
      trailHeat += exp(-(d * d) / (2.0 * 3.5 * 3.5)) * w * w;
    }
    // 球体：噪声扰动边缘 + 白热芯
    vec2 bq = p - ball;
    float br = length(bq);
    vec2 bdir = bq / max(1.0, br);
    float turb = fbm(bdir * 3.0 + vec2(t * 2.2, float(uSeed) * 0.7));
    float edge = ballR * (1.0 + 0.22 * (turb - 0.5));
    float body = smoothstep(edge + 3.0, edge - 7.0, br);
    float core = exp(-pow(br / (ballR * 0.52), 2.0) * 1.6);
    float heat = clamp(1.0 - br / (ballR * 1.45), 0.0, 1.0);
    vec3 fireCol = ramp(0.3 + 0.62 * heat) + uPalette[7] * core * 1.1;
    float fireA = clamp((body * 0.95 + core * 0.9 + trail * 0.55) * life, 0.0, 1.0);
    col += fireCol * (body * 0.95 + core * 0.8 + trail * 0.5 + trailHeat * 0.4) * life;
    alpha = max(alpha, fireA);
    // 拖尾火星
    vec2 rel = p - ball;
    float cell = hash21(floor(p / 8.0) + floor(t * 30.0 + float(uSeed) * 5.0));
    float sparks = step(0.983, cell) * smoothstep(150.0, 10.0, length(rel)) * life;
    col += ramp(0.72) * sparks;
    alpha = max(alpha, sparks);
    // 火球局部照明
    float lightR = 1.0 / (1.0 + pow(length(rel) / 120.0, 2.0));
    col += ramp(0.4) * lightR * 0.12 * life;
    alpha = max(alpha, lightR * 0.1 * life);
  }

  // 3) 命中爆发：白闪 + 冲击环 + 放射光条 + 火星 + 升腾烟雾
  if (t >= HIT_AT) {
    float a = t - HIT_AT;
    float fade = 1.0 - smoothstep(0.0, 0.9, a);
    vec2 rel = p - uTarget;
    float rr = length(rel);
    vec2 aniso = vec2(rel.x, rel.y * 1.35);
    float ar = length(aniso);
    float ang = atan(rel.y, rel.x);
    float flash = exp(-ar / (90.0 + 120.0 * fade)) * fade;
    float ringR = 30.0 + a * 430.0;
    float ring = exp(-pow(abs(ar - ringR) / 5.0, 2.0)) * (1.0 - smoothstep(0.25, 0.85, a));
    float rays = pow(max(0.0, cos(ang * 9.0 + float(uSeed) * 2.7)), 18.0);
    rays *= exp(-ar / (160.0 + 140.0 * fade)) * (1.0 - smoothstep(0.1, 0.65, a));
    float heat = flash * 1.1 + ring * 0.7 + rays * 0.9;
    col += (ramp(0.82) + uPalette[7] * flash) * heat;
    alpha = max(alpha, clamp(heat, 0.0, 1.0));
    // 爆发火星
    float cell = hash21(floor(p / 9.0) + floor(t * 24.0 + float(uSeed) * 9.0));
    float sparks = step(0.986, cell) * exp(-ar / 300.0) * fade;
    col += ramp(0.78) * sparks * 1.4;
    alpha = max(alpha, sparks);
    // 升腾烟雾（深色 + 软边，读真实期烟）
    float smokeT = smoothstep(0.1, 0.5, a);
    vec2 sq = rel * vec2(1.0, 1.3) - vec2(0.0, -a * 90.0);
    float smoke = fbm(sq * 0.009 + vec2(float(uSeed) * 0.21, -a * 0.7));
    float smokeMask = exp(-length(sq) / (150.0 + a * 120.0)) * smokeT * (1.0 - smoothstep(0.7, 1.08, a));
    float smokeA = clamp((smoke - 0.42) * 1.6, 0.0, 1.0) * smokeMask * 0.55;
    col += ramp(0.08 + 0.18 * smoke) * smokeA;
    alpha = max(alpha, smokeA);
    // 地面焦痕
    vec2 gq = vec2(rel.x, (rel.y + 74.0) * 2.6);
    float scorch = exp(-pow(length(gq) / 110.0, 2.0)) * smoothstep(HIT_AT, HIT_AT + 0.2, t) * fade;
    col += uPalette[0] * scorch * 0.5;
    alpha = max(alpha, scorch * 0.5);
  }

  float fadeOut = 1.0 - smoothstep(2.35, DURATION, t);
  col = clamp(col, 0.0, 1.0) * fadeOut;
  alpha = clamp(alpha * fadeOut, 0.0, 1.0);
  outColor = vec4(col, alpha);
}
`;

const DEFAULT_LIGHTNING_PALETTE = ["#0b1430", "#16306a", "#1f5aa8", "#2f8fd8", "#5ac0f0", "#9fe2ff", "#dff6ff", "#ffffff"];
const DEFAULT_FIRE_PALETTE = ["#2a0d08", "#5a180c", "#a52a0e", "#e8541a", "#ff8a24", "#ffc44a", "#fff0b0", "#ffffff"];

function hexToUnitRgb(input) {
  const s = String(input).trim().toLowerCase().replace("#", "");
  if (/^[0-9a-f]{3}$/.test(s)) {
    return [parseInt(s[0] + s[0], 16) / 255, parseInt(s[1] + s[1], 16) / 255, parseInt(s[2] + s[2], 16) / 255];
  }
  if (/^[0-9a-f]{6}$/.test(s)) {
    return [parseInt(s.slice(0, 2), 16) / 255, parseInt(s.slice(2, 4), 16) / 255, parseInt(s.slice(4, 6), 16) / 255];
  }
  return null;
}
function normalizePalette(palette, fallback) {
  const src = Array.isArray(palette) ? palette.filter((c) => typeof c === "string" && hexToUnitRgb(c)) : [];
  const colors = src.length >= 2 ? src.slice(0, 8) : fallback.slice();
  while (colors.length < 8) colors.push(colors[colors.length - 1] || "#ffffff");
  const data = new Float32Array(24);
  for (let i = 0; i < 8; i++) {
    const c = hexToUnitRgb(colors[i]) || [1, 1, 1];
    data[i * 3] = c[0];
    data[i * 3 + 1] = c[1];
    data[i * 3 + 2] = c[2];
  }
  return data;
}

function compileShader(gl, type, source, label) {
  const shader = gl.createShader(type);
  if (!shader) throw new Error(`webgl2 fixture ${label}: 无法创建 shader`);
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    const log = (gl.getShaderInfoLog(shader) || "无编译日志").trim();
    gl.deleteShader(shader);
    throw new Error(`webgl2 fixture ${label} shader 编译失败：${log}`);
  }
  return shader;
}

function linkProgram(gl, fragmentSource, label) {
  const vs = compileShader(gl, gl.VERTEX_SHADER, VERTEX_SHADER, `${label}:vertex`);
  const fs = compileShader(gl, gl.FRAGMENT_SHADER, fragmentSource, `${label}:fragment`);
  const program = gl.createProgram();
  if (!program) {
    gl.deleteShader(vs);
    gl.deleteShader(fs);
    throw new Error(`webgl2 fixture ${label}: 无法创建 program`);
  }
  gl.attachShader(program, vs);
  gl.attachShader(program, fs);
  gl.linkProgram(program);
  gl.deleteShader(vs);
  gl.deleteShader(fs);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    const log = (gl.getProgramInfoLog(program) || "无链接日志").trim();
    gl.deleteProgram(program);
    throw new Error(`webgl2 fixture ${label} program 链接失败：${log}`);
  }
  return program;
}

/**
 * 组一个写实条目实例：只使用传入 canvas 上已有的 WebGL2 上下文；
 * 每个实例自持 program / VAO / buffer，dispose() 全部删除且幂等。
 */
function createGlInstance(canvas, spec) {
  if (!canvas || typeof canvas.getContext !== "function") {
    throw new Error(`webgl2 fixture ${spec.label}: create() 需要宿主传入 { canvas }`);
  }
  const gl = canvas.getContext("webgl2", {
    alpha: true,
    antialias: false,
    depth: false,
    stencil: false,
    premultipliedAlpha: true,
    preserveDrawingBuffer: false,
  });
  if (!gl) {
    throw new Error(`webgl2 fixture ${spec.label}: 传入的 canvas 没有 WebGL2 上下文（画廊应由共享池提供）`);
  }
  if (gl.isContextLost()) {
    throw new Error(`webgl2 fixture ${spec.label}: WebGL2 上下文已丢失`);
  }
  const program = linkProgram(gl, spec.fragment, spec.label);
  const vao = gl.createVertexArray();
  const vbo = gl.createBuffer();
  if (!vao || !vbo) {
    gl.deleteProgram(program);
    if (vao) gl.deleteVertexArray(vao);
    if (vbo) gl.deleteBuffer(vbo);
    throw new Error(`webgl2 fixture ${spec.label}: 无法创建 VAO/Buffer`);
  }
  gl.bindVertexArray(vao);
  gl.bindBuffer(gl.ARRAY_BUFFER, vbo);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  gl.enableVertexAttribArray(0);
  gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
  gl.bindVertexArray(null);
  gl.bindBuffer(gl.ARRAY_BUFFER, null);

  const locations = {};
  for (const name of spec.uniforms) locations[name] = gl.getUniformLocation(program, name);
  const palette = normalizePalette(spec.palette, spec.defaultPalette);
  const seed = Number.isFinite(spec.seed) ? Math.floor(spec.seed) : spec.defaultSeed;

  let disposed = false;
  function render(t) {
    if (disposed) return false;
    if (gl.isContextLost()) return false;
    const w = gl.drawingBufferWidth || canvas.width;
    const h = gl.drawingBufferHeight || canvas.height;
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, w, h);
    gl.disable(gl.BLEND);
    gl.disable(gl.DEPTH_TEST);
    gl.disable(gl.CULL_FACE);
    gl.disable(gl.SCISSOR_TEST);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    // 一次性条目：t 超出 [0, duration) 时只清屏、不绘制
    if (!(t >= 0) || t >= spec.duration) return true;
    gl.useProgram(program);
    gl.bindVertexArray(vao);
    if (locations.uTime) gl.uniform1f(locations.uTime, t);
    if (locations.uSeed) gl.uniform1i(locations.uSeed, seed);
    if (locations.uResolution) gl.uniform2f(locations.uResolution, w, h);
    if (locations["uPalette[0]"]) gl.uniform3fv(locations["uPalette[0]"], palette);
    if (spec.uniforms.includes("uOrigin") && locations.uOrigin) {
      gl.uniform2f(locations.uOrigin, spec.origin[0], spec.origin[1]);
    }
    if (spec.uniforms.includes("uHand") && locations.uHand) {
      gl.uniform2f(locations.uHand, spec.hand[0], spec.hand[1]);
    }
    if (spec.uniforms.includes("uTarget") && locations.uTarget) {
      gl.uniform2f(locations.uTarget, spec.target[0], spec.target[1]);
    }
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.bindVertexArray(null);
    return true;
  }
  function dispose() {
    if (disposed) return;
    disposed = true;
    try {
      gl.deleteProgram(program);
      gl.deleteBuffer(vbo);
      gl.deleteVertexArray(vao);
    } catch {
      /* 上下文丢失后删除调用是 no-op，忽略 */
    }
  }
  return { gl, render, dispose };
}

// ---------------------------------------------------------------------------
// 条目 1：webgl2:lightning-strike（写实雷击，3.0s）
// ---------------------------------------------------------------------------
const LIGHTNING_SIZE = [960, 540];
const LIGHTNING_ORIGIN = [480, 458];
function createLightningStrike({ canvas, seed = 5, palette } = {}) {
  return createGlInstance(canvas, {
    label: "webgl2:lightning-strike",
    fragment: LIGHTNING_FRAGMENT,
    uniforms: ["uTime", "uSeed", "uResolution", "uPalette[0]", "uOrigin"],
    palette,
    defaultPalette: DEFAULT_LIGHTNING_PALETTE,
    defaultSeed: 5,
    seed,
    duration: 3,
    origin: LIGHTNING_ORIGIN,
  });
}

// ---------------------------------------------------------------------------
// 条目 2：webgl2:fireball-throw（写实火球，2.5s）
// ---------------------------------------------------------------------------
const FIREBALL_SIZE = [960, 540];
const FIREBALL_HAND = [248, 336];
const FIREBALL_TARGET = [742, 392];
function createFireballThrow({ canvas, seed = 1, palette } = {}) {
  return createGlInstance(canvas, {
    label: "webgl2:fireball-throw",
    fragment: FIREBALL_FRAGMENT,
    uniforms: ["uTime", "uSeed", "uResolution", "uPalette[0]", "uHand", "uTarget"],
    palette,
    defaultPalette: DEFAULT_FIRE_PALETTE,
    defaultSeed: 1,
    seed,
    duration: 2.5,
    hand: FIREBALL_HAND,
    target: FIREBALL_TARGET,
  });
}

// ---------------------------------------------------------------------------
// 条目表
// ---------------------------------------------------------------------------
export const entries = [
  {
    id: "webgl2:lightning-strike",
    name: "写实·雷击",
    nameEn: "Lightning strike (realistic)",
    desc: "契约夹具：地面法印蓄能 → 噪声扰动的阶梯先导闪电落下 → 主闪与两次复闪 → 冲击环/电弧/焦痕/余烬衰减。真实 WebGL2 风格会话交付后由画廊构建优先使用真实 catalog。",
    category: "lightning",
    style: "realistic",
    duration: 3,
    loop: false,
    fps: 60,
    size: LIGHTNING_SIZE,
    origin: LIGHTNING_ORIGIN,
    marks: { firstStrike: 0.76, reflicks: [1.04, 1.26], impact: 0.76, ground: LIGHTNING_ORIGIN },
    tags: ["realistic", "webgl2", "lightning", "strike", "ground", "impact", "one-shot", "fixture"],
    referenceEffectId: "pixelfx:lightning/lightning-strike",
    capabilities: { seed: true, palette: true },
    create: createLightningStrike,
  },
  {
    id: "webgl2:fireball-throw",
    name: "写实·火球术",
    nameEn: "Fireball throw (realistic)",
    desc: "契约夹具：施法手位聚火 → 程序化火焰球沿弹道飞行并拖尾 → 目标命中爆发 → 冲击环/火星/升腾烟雾衰减。真实 WebGL2 风格会话交付后由画廊构建优先使用真实 catalog。",
    category: "moves",
    style: "realistic",
    duration: 2.5,
    loop: false,
    fps: 60,
    size: FIREBALL_SIZE,
    origin: FIREBALL_HAND,
    marks: { hand: FIREBALL_HAND, target: FIREBALL_TARGET, charge: 0.08, launch: 0.95, impact: 1.41 },
    tags: ["realistic", "webgl2", "fire", "projectile", "throw", "explosion", "one-shot", "fixture"],
    referenceEffectId: "pixelfx:moves/fireball-throw",
    capabilities: { seed: true, palette: true },
    create: createFireballThrow,
  },
];