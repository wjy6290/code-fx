// HDR post chain shared by both effects: bright pass -> two blur mips (half + quarter res) -> filmic composite
// -> copy to the canvas. The composite also owns the frame-wide controls (flash, exposure, vignette, grain,
// alpha envelope) so effects only describe their scene.
//
// The composite renders into an RGBA8 `present` target, which is then copied to the default framebuffer. That
// gives `readPixels()`-based verification a stable, deterministic image (no preserveDrawingBuffer needed).

import { FullscreenPass } from "./fullscreen.js";
import { createRenderTarget, deleteRenderTarget } from "./gl.js";
import { GLSL_HASH, GLSL_UTIL } from "./glsl.js";

const BRIGHT_FS = /* glsl */ `
uniform sampler2D uScene;
uniform vec2 uSrcSize;
uniform float uScale;     // uSrcSize / target size (2.0 for half-res, 4.0 for quarter-res)
uniform float uThreshold;
uniform float uKnee;
out vec4 fragColor;
void main() {
  vec2 uv = gl_FragCoord.xy * uScale / uSrcSize;
  vec3 c = texture(uScene, uv).rgb;
  float l = max(c.r, max(c.g, c.b));
  float soft = clamp(l - uThreshold + uKnee, 0.0, 2.0 * uKnee);
  soft = soft * soft / (4.0 * uKnee + 1e-5);
  float contribution = max(soft, l - uThreshold) / max(l, 1e-4);
  fragColor = vec4(c * contribution, 1.0);
}
`;

const BLUR_FS = /* glsl */ `
uniform sampler2D uSrc;
uniform vec2 uSrcSize;
uniform float uScale;   // passed for downsampling steps
uniform vec2 uStep;     // texel step in source-uv space, already direction-scaled
out vec4 fragColor;
void main() {
  vec2 uv = gl_FragCoord.xy * uScale / uSrcSize;
  vec3 sum = texture(uSrc, uv).rgb * 0.2270270270;
  sum += texture(uSrc, uv + uStep * 1.3846153846).rgb * 0.3162162162;
  sum += texture(uSrc, uv - uStep * 1.3846153846).rgb * 0.3162162162;
  sum += texture(uSrc, uv + uStep * 3.2307692308).rgb * 0.0702702703;
  sum += texture(uSrc, uv - uStep * 3.2307692308).rgb * 0.0702702703;
  fragColor = vec4(sum, 1.0);
}
`;

const COMPOSITE_FS = /* glsl */ `
in vec2 vUv;
uniform sampler2D uScene;
uniform sampler2D uBloomA;
uniform sampler2D uBloomB;
uniform float uBloom;      // bloom strength
uniform float uExposure;
uniform vec3 uFlash;       // linear additive flash colour
uniform float uFlashAmount;
uniform float uAlpha;      // frame alpha envelope (straight alpha output)
uniform float uTime;
uniform float uVignette;
uniform float uGrain;
uniform float uSaturation;
out vec4 fragColor;
${GLSL_HASH}
${GLSL_UTIL}
vec3 linearToSrgb(vec3 c) {
  c = max(c, vec3(0.0));
  return mix(c * 12.92, 1.055 * pow(c, vec3(1.0 / 2.4)) - 0.055, step(vec3(0.0031308), c));
}
void main() {
  vec3 scene = texture(uScene, vUv).rgb;
  vec3 bloom = texture(uBloomA, vUv).rgb * 0.5 + texture(uBloomB, vUv).rgb * 0.6;
  vec3 color = scene + bloom * uBloom + uFlash * uFlashAmount;
  color *= uExposure;
  color = fxAces(color);
  float luma = fxLuma(color);
  color = mix(vec3(luma), color, uSaturation);
  color = linearToSrgb(color);

  vec2 q = vUv - 0.5;
  float vig = smoothstep(1.15, 0.25, length(q * vec2(1.0, 1.15)) * 1.42);
  color *= mix(1.0, vig, uVignette);

  // Deterministic film grain / dither: same t => same noise (seek-stable), also hides 8-bit banding.
  float g = fxHash12(gl_FragCoord.xy + vec2(floor(uTime * 60.0) * 19.7, floor(uTime * 60.0) * 7.3));
  color += (g - 0.5) * uGrain;
  color = clamp(color, 0.0, 1.0);
  fragColor = vec4(color, clamp(uAlpha, 0.0, 1.0));
}
`;

const COPY_FS = /* glsl */ `
in vec2 vUv;
uniform sampler2D uSrc;
out vec4 fragColor;
void main() { fragColor = texture(uSrc, vUv); }
`;

export class PostChain {
  constructor(gl, fullscreen, caps) {
    this.gl = gl;
    this.fullscreen = fullscreen;
    this.hdr = caps.hdr;
    this.bright = null;
    this.blur = null;
    this.composite = null;
    this.copy = null;
    this.targets = null;
    this.width = 0;
    this.height = 0;
    this.hdrSupported = caps.hdr;
    try {
      this.bright = new FullscreenPass(gl, BRIGHT_FS, "post/bright");
      this.blur = new FullscreenPass(gl, BLUR_FS, "post/blur");
      this.composite = new FullscreenPass(gl, COMPOSITE_FS, "post/composite");
      this.copy = new FullscreenPass(gl, COPY_FS, "post/copy");
    } catch (err) {
      this.dispose();
      throw err;
    }
  }

  /** Create one full set of targets transactionally: a failure deletes everything allocated in this attempt. */
  _createTargetSet(width, height, hw, hh, qw, qh, hdr) {
    const out = {};
    try {
      out.brightA = createRenderTarget(this.gl, hw, hh, hdr);
      out.blurB = createRenderTarget(this.gl, hw, hh, hdr);
      out.smallA = createRenderTarget(this.gl, qw, qh, hdr);
      out.smallB = createRenderTarget(this.gl, qw, qh, hdr);
      out.present = createRenderTarget(this.gl, width, height, false);
      return out;
    } catch (err) {
      for (const target of Object.values(out)) deleteRenderTarget(this.gl, target);
      throw err;
    }
  }

  resize(width, height) {
    const w = Math.max(1, width | 0);
    const h = Math.max(1, height | 0);
    if (this.targets && this.width === w && this.height === h) return;
    this._deleteTargets();
    const hw = Math.max(1, w >> 1);
    const hh = Math.max(1, h >> 1);
    const qw = Math.max(1, w >> 2);
    const qh = Math.max(1, h >> 2);
    try {
      this.targets = this._createTargetSet(w, h, hw, hh, qw, qh, this.hdrSupported);
    } catch (err) {
      // Extremely defensive: a driver that advertises float render targets but cannot allocate them still
      // gets a playable LDR path. The failed HDR set has already been rolled back by _createTargetSet.
      if (this.hdrSupported) {
        this.hdrSupported = false;
        try {
          this.targets = this._createTargetSet(w, h, hw, hh, qw, qh, false);
          if (typeof console !== "undefined" && console.warn) console.warn("[webgl2] HDR render target unavailable, falling back to LDR", err);
        } catch (err2) {
          this.targets = null;
          this.width = 0;
          this.height = 0;
          throw err2;
        }
      } else {
        this.targets = null;
        this.width = 0;
        this.height = 0;
        throw err;
      }
    }
    this.width = w;
    this.height = h;
  }

  _deleteTargets() {
    if (!this.targets) return;
    const gl = this.gl;
    for (const t of Object.values(this.targets)) deleteRenderTarget(gl, t);
    this.targets = null;
  }

  _draw(pass, target, setup) {
    const gl = this.gl;
    gl.bindFramebuffer(gl.FRAMEBUFFER, target ? target.fbo : null);
    gl.viewport(0, 0, target ? target.width : this.width, target ? target.height : this.height);
    gl.disable(gl.BLEND);
    gl.disable(gl.DEPTH_TEST);
    pass.use();
    if (setup) setup(pass.program);
    this.fullscreen.draw();
  }

  /** Draws bloom + composite into the present target. `frame` is filled by the effect's scene. */
  process(sceneTex, frame, time) {
    const t = this.targets;
    if (!t) return null;
    const hdr = this.hdrSupported;
    const threshold = hdr ? 1.35 : 0.72;
    const knee = hdr ? 0.45 : 0.25;

    this._draw(this.bright, t.brightA, (p) => {
      p.setTexture("uScene", 0, sceneTex);
      p.set2f("uSrcSize", this.width, this.height);
      p.set1f("uScale", this.width / t.brightA.width);
      p.set1f("uThreshold", threshold);
      p.set1f("uKnee", knee);
    });
    this._draw(this.blur, t.blurB, (p) => {
      p.setTexture("uSrc", 0, t.brightA.tex);
      p.set2f("uSrcSize", t.brightA.width, t.brightA.height);
      p.set1f("uScale", 1);
      p.set2f("uStep", 1 / t.brightA.width, 0);
    });
    this._draw(this.blur, t.brightA, (p) => {
      p.setTexture("uSrc", 0, t.blurB.tex);
      p.set2f("uSrcSize", t.blurB.width, t.blurB.height);
      p.set1f("uScale", 1);
      p.set2f("uStep", 0, 1 / t.blurB.height);
    });
    this._draw(this.blur, t.smallA, (p) => {
      p.setTexture("uSrc", 0, t.brightA.tex);
      p.set2f("uSrcSize", t.brightA.width, t.brightA.height);
      p.set1f("uScale", t.brightA.width / t.smallA.width);
      p.set2f("uStep", 1.5 / t.brightA.width, 0);
    });
    this._draw(this.blur, t.smallB, (p) => {
      p.setTexture("uSrc", 0, t.smallA.tex);
      p.set2f("uSrcSize", t.smallA.width, t.smallA.height);
      p.set1f("uScale", 1);
      p.set2f("uStep", 0, 1.5 / t.smallA.height);
    });

    const flash = frame.flash || [0, 0, 0];
    const flashAmount = frame.flashAmount || 0;
    const alpha = frame.alpha === undefined ? 1 : frame.alpha;
    const exposure = frame.exposure === undefined ? 1 : frame.exposure;
    const bloom = (frame.bloom === undefined ? 1 : frame.bloom) * (hdr ? 1 : 0.55);
    this._draw(this.composite, t.present, (p) => {
      p.setTexture("uScene", 0, sceneTex);
      p.setTexture("uBloomA", 1, t.brightA.tex);
      p.setTexture("uBloomB", 2, t.smallB.tex);
      p.set1f("uBloom", bloom);
      p.set1f("uExposure", exposure);
      p.set3f("uFlash", flash[0], flash[1], flash[2]);
      p.set1f("uFlashAmount", flashAmount);
      p.set1f("uAlpha", alpha);
      p.set1f("uTime", time);
      p.set1f("uVignette", frame.vignette === undefined ? 0.55 : frame.vignette);
      p.set1f("uGrain", frame.grain === undefined ? 0.02 : frame.grain);
      p.set1f("uSaturation", frame.saturation === undefined ? 1.02 : frame.saturation);
    });
    this.gl.bindFramebuffer(this.gl.FRAMEBUFFER, null);
    return t.present;
  }

  presentToCanvas(present) {
    const gl = this.gl;
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, this.width, this.height);
    gl.disable(gl.BLEND);
    gl.disable(gl.DEPTH_TEST);
    this.copy.use();
    this.copy.program.setTexture("uSrc", 0, present.tex);
    this.fullscreen.draw();
  }

  dispose() {
    this._deleteTargets();
    this.bright?.dispose();
    this.blur?.dispose();
    this.composite?.dispose();
    this.copy?.dispose();
    this.bright = this.blur = this.composite = this.copy = null;
  }
}
