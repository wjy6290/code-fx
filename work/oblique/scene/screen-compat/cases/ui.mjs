// G10 / S2 — HUD ui/* + impacts/impact-frame screen-compat cases (keep upstream UID, no new oblique card).
//
// HUD effects are authored on a small native canvas (e.g. 220x72 for the achievement toast) with their own
// origin; they are screen widgets. On the fixed 320x180 oblique screen they keep their native size and are
// centered (no scaling), so the widget's own canvas frame is preserved and only the painted widget area
// hides the scene.
import * as achievement from "../../../samples/vendor/pixelfx/src/fx/ui/achievement.js";
import * as coinCollect from "../../../samples/vendor/pixelfx/src/fx/ui/coin-collect.js";
import * as comboCounter from "../../../samples/vendor/pixelfx/src/fx/ui/combo-counter.js";
import * as confetti from "../../../samples/vendor/pixelfx/src/fx/ui/confetti.js";
import * as countdown from "../../../samples/vendor/pixelfx/src/fx/ui/countdown.js";
import * as healthBarHit from "../../../samples/vendor/pixelfx/src/fx/ui/health-bar-hit.js";
import * as heartLost from "../../../samples/vendor/pixelfx/src/fx/ui/heart-lost.js";
import * as impactFrame from "../../../samples/vendor/pixelfx/src/fx/impacts/impact-frame.js";
import * as questComplete from "../../../samples/vendor/pixelfx/src/fx/ui/quest-complete.js";
import { defineCase, phaseTable } from "../define.mjs";

const A = achievement.meta.duration; // 2.4 s
// achievement.js:23: IN=0.2 (slide in), MEDAL=0.26 (medal pop), SHINE=0.95 (shine sweep), OUT=1.92 (slide out).
const A_IN = 0.2;
const A_MEDAL = 0.26;
const A_SHINE = 0.95;
const A_OUT = 1.92;
const A_SLIDE_OUT_END = A_OUT + 0.24; // xAt eases off over OUT+0.06 .. OUT+0.24
const A_SHINE_END = A_SHINE + 0.36;
// The 220x72 native canvas is centered at design (50,54); the toast panel (PW=130, PH=34 around the origin
// [110,36]) therefore sits at design x 95..225, y 73..107.
const A_PANEL_DESIGN = Object.freeze({ x0: 50 + 110 - 65, y0: 54 + 36 - 17, x1: 50 + 110 + 65, y1: 54 + 36 + 17 });

const I = impactFrame.meta.duration; // 0.3 s
// impact-frame.js:16: FRAME = 1/30, 8 whole-frame beats: 2 white, 2 inverted, 4 pulling out.
const I_FRAME = 1 / 30;
const I_WHITE_END = 2 * I_FRAME;
const I_INVERT_END = 4 * I_FRAME;
const I_PULLOUT_END = 8 * I_FRAME;

// ---- coin-collect (coin-collect.js:19-22) ----------------------------------------------------------------
// POP=0.3: the big coin bursts; FLY0=0.58: coins start zipping into the HUD one by one every GAP=0.075;
// FLY=0.28: each coin's flight; FOLD=2.0: the HUD counter folds away over 0.2 s.
const CC_D = coinCollect.meta.duration; // 2.45 s
const CC_POP = 0.3;
const CC_FLY0 = 0.58;
const CC_GAP = 0.075;
const CC_FLY = 0.28;
const CC_FOLD = 2.0;
const CC_FOLD_END = CC_FOLD + 0.2;
const CC_COUNT = coinCollect.meta.options.count; // 10 coins
const CC_LAST_LAUNCH = CC_FLY0 + (CC_COUNT - 1) * CC_GAP; // 1.255 s
const CC_LAST_LAND = CC_LAST_LAUNCH + CC_FLY; // 1.535 s
const CC_CY = -16;
// 176x116 native canvas centred at design (72,32); local (0,0) (the burst coin) = design (132,134); the HUD
// plate is local x 50..110 / y -88..-66 = design x 182..242 / y 46..68 and its coin icon is at design (194,57).

// ---- combo-counter (combo-counter.js:17,34-35) -----------------------------------------------------------
const CB_D = comboCounter.meta.duration; // 1.45 s
const CB_HIT = 0.1; // the x5 COMBO slams in
const CB_BEAT = 0.5; // the pulse beat on the count
const CB_OUT = 1.1; // it whooshes out
const CB_HIT_FLASH_END = CB_HIT + 0.07; // white star / flash window
const CB_OUT_END = CB_OUT + 0.2; // words fully faded, speed lines gone
const CB_BS = 4; // count glyph scale
const CB_LS = 2; // COMBO label glyph scale
// 208x100 native canvas centred at design (56,40); local (0,0) is the design screen centre (160,90). The word
// block spans local x -53..53 (design 107..213); the combo timer bar is local y 16..19 = design y 106..109.

// ---- confetti (confetti.js:19-22,44,129-132) -------------------------------------------------------------
const CF_D = confetti.meta.duration; // 3.4 s
const CF_POP0 = 0.1; // left popper fires (POPPERS[0].t)
const CF_POP1 = 0.26; // right popper fires (POPPERS[1].t)
const CF_END = CF_D - 0.05; // 3.35 s
const CF_FADE0 = CF_END - 0.45; // paper fade begins (2.9 s)
const CF_FADE1 = CF_END - 0.05; // paper fully faded (3.3 s)
const CF_POPPER_FADE0 = 2.5; // popper cones start fading
const CF_POPPER_FADE1 = 2.9;
const CF_FLUTTER = 0.9; // both bursts have stalled and the paper flutters
// 200x140 native canvas centred at design (60,20); the poppers are native (26,125)/(174,125) = design (86,145)/(234,145).

// ---- countdown (countdown.js:23,55,57) -------------------------------------------------------------------
const CD_D = countdown.meta.duration; // 3.1 s
const CD_STEP = 0.62; // one digit per beat
const CD_R = 30; // timer ring radius
const CD_N = 3; // options.from clamped to 3 digits
const CD_GO = CD_N * CD_STEP; // GO! at 1.86 s
const CD_OUT = CD_GO + 0.78; // GO! pops out at 2.64 s
const CD_END = CD_D - 0.05; // 3.05 s
// 152x136 native canvas centred at design (84,22); the ring centre is local (0,0) = design (160,90).

// ---- health-bar-hit (health-bar-hit.js:17-18) ------------------------------------------------------------
const HB_D = healthBarHit.meta.duration; // 2.0 s
const HB_HIT = 0.2;
const HB_HIT_FLASH_END = HB_HIT + 0.07;
const HB_DRAIN = 0.62; // the white lost chunk starts draining away
const HB_DRAINED = 1.05; // drained down to the new value
const HB_FOLD = 1.62; // panel folds away over 0.18 s
const HB_FOLD_END = HB_FOLD + 0.18;
const HB_BX = -48; // bar local x -48..56
const HB_BW = 104;
const HB_BY = -4;
const HB_BH = 8;
const HB_CELLS = 10;
const HB_FROM = healthBarHit.meta.options.from; // 0.8
const HB_TO = healthBarHit.meta.options.to; // 0.45
// 160x64 native canvas centred at design (80,58); bar local x -48..56 / y -4..4 = design x 112..216 / y 84..92;
// the 13x12 HUD heart is drawn with its top-left at local (-65,-6) = design (95,82).

// ---- heart-lost (heart-lost.js:17,37,79) ------------------------------------------------------------------
const HL_D = heartLost.meta.duration; // 1.5 s
const HL_HIT = 0.14;
const HL_CRACK = 0.24; // the crack runs from here to SPLIT-0.06
const HL_SPLIT = 0.5; // the heart splits into two tumbling halves
const HL_GONE = 0.95; // halves are gone (only the socket is left)
const HL_HALF_FADE0 = 0.9;
const HL_HALF_FADE1 = 1.0;
const HL_SOCKET_FADE0 = 1.15;
const HL_SOCKET_FADE1 = 1.4;
const HL_MW = 19;
const HL_MH = 16;
const HL_OX = -9.5;
const HL_OY = -8;
const HL_END = HL_D - 0.05; // 1.45 s
// 96x88 native canvas centred at design (112,46); the 19x16 heart is centred on local (0,0) = design (160,80).

// ---- quest-complete (quest-complete.js:22) ---------------------------------------------------------------
const QC_D = questComplete.meta.duration; // 2.6 s
const QC_L = 66; // ribbon half length
const QC_BH = 8; // band half height
const QC_OPEN = 0.32; // ribbon fully unrolled
const QC_TYPE = 0.2; // typing starts
const QC_STEP = 0.036; // one letter per step
const QC_STAMP = 0.95; // gold seal stamps down
const QC_SX = 64;
const QC_SY = 4;
const QC_POPSEAL = 2.0; // seal pops
const QC_ROLL = 2.08; // ribbon rolls back up
const QC_ROLL_END = QC_ROLL + 0.26;
const QC_TEXT = questComplete.meta.options.text; // "QUEST COMPLETE"
const QC_GLYPHS = [...QC_TEXT].filter((ch) => ch !== " ").length; // 13
const QC_LAST_TYPE = QC_TYPE + (QC_GLYPHS - 1) * QC_STEP; // 0.632 s
// 204x92 native canvas centred at design (58,44); the band is local x -66..66 / y -8..8 = design x 93..227 /
// y 82..98; the gold seal centre is local (64,4) = design (224,94).

/** Mean luminance split of the overlay's opaque pixels: { white, black, opaque } counters. */
function opaqueColourSplit(overlay) {
  let white = 0;
  let black = 0;
  let opaque = 0;
  const data = overlay.data;
  for (let i = 0; i < data.length; i += 4) {
    if (data[i + 3] < 250) continue;
    opaque += 1;
    const lum = 0.2126 * data[i] + 0.7152 * data[i + 1] + 0.0722 * data[i + 2];
    if (lum > 200) white += 1;
    else if (lum < 50) black += 1;
  }
  return { white, black, opaque, whiteRatio: white / Math.max(1, opaque), blackRatio: black / Math.max(1, opaque) };
}

/** True when every opaque pixel of the overlay is the paper white the effect draws (`options.palette[1]`). */
function allOpaquePixelsWhite(overlay) {
  const data = overlay.data;
  for (let i = 0; i < data.length; i += 4) {
    if (data[i + 3] < 250) continue;
    if (data[i] !== 255 || data[i + 1] !== 255 || data[i + 2] !== 255) return false;
  }
  return true;
}

// ---- shared S2 HUD helpers --------------------------------------------------------------------------------

/** Count the placed design-screen pixels of a frame inside [x0,x1)x[y0,y1) whose colour matches pred. */
function countPlacedPixels(env, t, [x0, y0, x1, y1], pred) {
  const placed = env.render(t).bundle.placed;
  const data = placed.data;
  const W = placed.width;
  let count = 0;
  for (let y = y0; y < y1; y += 1)
    for (let x = x0; x < x1; x += 1) {
      const i = (y * W + x) * 4;
      if (pred({ r: data[i], g: data[i + 1], b: data[i + 2], a: data[i + 3] })) count += 1;
    }
  return count;
}

/** Opaque (alpha >= 250) native-overlay pixels: count, pure-white count and centroid (native coords). */
function opaqueOverlayStats(overlay) {
  let count = 0;
  let white = 0;
  let sx = 0;
  let sy = 0;
  const data = overlay.data;
  for (let y = 0; y < overlay.height; y += 1)
    for (let x = 0; x < overlay.width; x += 1) {
      const i = (y * overlay.width + x) * 4;
      if (data[i + 3] < 250) continue;
      count += 1;
      sx += x;
      sy += y;
      if (data[i] >= 240 && data[i + 1] >= 240 && data[i + 2] >= 240) white += 1;
    }
  return { count, white, x: count ? sx / count : 0, y: count ? sy / count : 0 };
}

/** RGBA bytes of a design-screen crop (the placed image is design sized), for env.hashBuffer. */
function designCropBytes(placed, [x0, y0, x1, y1]) {
  const w = x1 - x0;
  const h = y1 - y0;
  const bytes = new Uint8Array(w * h * 4);
  for (let y = 0; y < h; y += 1)
    for (let x = 0; x < w; x += 1) {
      const di = (y * w + x) * 4;
      const si = ((y0 + y) * placed.width + (x0 + x)) * 4;
      bytes[di] = placed.data[si];
      bytes[di + 1] = placed.data[si + 1];
      bytes[di + 2] = placed.data[si + 2];
      bytes[di + 3] = placed.data[si + 3];
    }
  return bytes;
}

const isWhite = (p) => p.a >= 250 && p.r >= 240 && p.g >= 240 && p.b >= 240;
const isRed = (p) => p.a >= 250 && p.r >= 200 && p.g <= 130 && p.b <= 120;
const brightness = (p) => p.r + p.g + p.b;

export const cases = [
  defineCase({
    uid: "pixelfx:ui/achievement",
    group: "hud",
    module: achievement,
    vendorPath: "work/oblique/samples/vendor/pixelfx/src/fx/ui/achievement.js",
    referencePath: "references/pixelfx/src/fx/ui/achievement.js",
    seed: 9,
    keyTimes: [
      { t: 0, label: "start: toast sliding in from the right" },
      { t: A_IN, label: "settled: toast at its screen anchor" },
      { t: A_MEDAL, label: "medal pops onto the toast" },
      { t: A_SHINE, label: "shine sweeps the toast" },
      { t: A_OUT, label: "toast starts sliding away" },
      { t: A_SLIDE_OUT_END, label: "toast gone (overlay cleared)" },
    ],
    timings: Object.freeze({ duration: A, in: A_IN, medal: A_MEDAL, shine: A_SHINE, out: A_OUT, slideOutEnd: A_SLIDE_OUT_END, shineEnd: A_SHINE_END, panel: [130, 34] }),
    sourceConstants: [
      { key: "IN", value: A_IN },
      { key: "MEDAL", value: A_MEDAL },
      { key: "SHINE", value: A_SHINE },
      { key: "OUT", value: A_OUT },
      { key: "PW", value: 130 },
      { key: "PH", value: 34 },
    ],
    phases: phaseTable(A, [
      ["slide-in", A_IN],
      ["medal-pop", A_MEDAL],
      ["toast-hold", A_SHINE],
      ["shine-sweep", A_SHINE_END],
      ["hold", A_OUT],
      ["slide-out", A_SLIDE_OUT_END],
    ]),
    record: {
      category: "ui",
      tags: ["ui", "achievement", "toast", "medal", "reward", "text", "one-shot"],
      nativeCanvas: [220, 72],
      anchorNote: "220x72 native canvas centered at design (50,54); the toast panel sits at design x 95..225, y 73..107",
      derivation: "slide-in ends at IN=0.2s; medal pop at MEDAL=0.26s; shine sweep SHINE=0.95s..SHINE+0.36=1.31s; slide-out at OUT=1.92s; toast gone at OUT+0.24=2.16s (already clear before duration 2.4s)",
    },
    expectations: [
      {
        t: 0,
        label: "slide-in start: toast enters from the right, left anchor still empty",
        coverage: { opaqueRatio: [0.13, 0.15] },
        probes: [
          { x: 250, y: 90, alpha: [250, 255] },
          { x: 110, y: 90, alpha: [0, 0] },
        ],
        composite: { hiddenRatio: [0.035, 0.042] },
      },
      {
        t: A_IN,
        label: "settled: toast fully at the screen anchor",
        coverage: { opaqueRatio: [0.275, 0.281] },
        probes: [
          { x: 160, y: 90, alpha: [250, 255] },
          { x: 60, y: 90, alpha: [0, 0] },
          { x: 250, y: 90, alpha: [0, 0] },
        ],
        composite: { hiddenRatio: [0.075, 0.078], sceneVisibleRatio: [0.92, 0.925] },
      },
      {
        t: 0.4,
        label: "medal popped: sparkle/glow light around the toast (translucent pixels appear)",
        coverage: { opaqueRatio: [0.275, 0.281], translucentRatio: [0.02, 0.035] },
        composite: { partialRatio: [0.005, 0.009] },
      },
      {
        t: A_SHINE,
        label: "shine sweep: the toast stays fully painted while the shine passes",
        coverage: { opaqueRatio: [0.275, 0.281] },
        probes: [{ x: 160, y: 90, alpha: [250, 255] }],
        composite: { hiddenRatio: [0.075, 0.078] },
      },
      {
        t: 2.0,
        label: "sliding away: the toast has moved right, its old left edge is empty",
        coverage: { opaqueRatio: [0.27, 0.30] },
        probes: [
          { x: 72, y: 90, alpha: [0, 0] },
          { x: 160, y: 90, alpha: [250, 255] },
        ],
      },
      {
        t: A_SLIDE_OUT_END,
        label: "toast gone: only the last medal remnant is left",
        coverage: { opaqueRatio: [0.02, 0.04] },
        composite: { hiddenRatio: [0.005, 0.009] },
      },
      {
        t: 2.2,
        label: "end: overlay cleared before the declared duration",
        coverage: { opaqueRatio: [0, 0], translucentRatio: [0, 0] },
        composite: { exactSceneRatio: [0.999, 1] },
      },
    ],
    assertExtra(h, env) {
      // Slide-in direction: the toast is at the right at t=0 and at the anchor from t=0.2 on (not a global fade).
      const rightAt0 = env.render(0).bundle;
      const rightAtSettled = env.render(0.2).bundle;
      const probe = (bundle, x, y) => env.compat.probe(bundle.placed, x, y);
      h.check(probe(rightAt0, 250, 90).a >= 250 && probe(rightAtSettled, 250, 90).a <= 8, "achievement: the toast is still on the right at t=0s and has moved to the anchor by t=0.2s (slide-in, not fade)");
      h.check(probe(rightAt0, 110, 90).a <= 8 && probe(rightAtSettled, 110, 90).a >= 250, "achievement: the anchor's left part is empty at t=0s and painted at t=0.2s");

      // Native size / screen anchor: the painted plate is inside the 220x72 native canvas at (50,54); the
      // rest of that native canvas stays transparent (no scaling, no stretching to 320x180).
      const settled = rightAtSettled;
      h.check(env.caseDef.anchor === "native-center" && env.compat.overlayAnchorFor(env.caseDef.meta, env.caseDef.anchor).x === 50 && env.compat.overlayAnchorFor(env.caseDef.meta, env.caseDef.anchor).y === 54, "achievement: native 220x72 canvas centered at design (50,54)");
      h.check(probe(settled, A_PANEL_DESIGN.x0 + 4, A_PANEL_DESIGN.y0 + 4).a >= 250, `achievement: toast plate pixel at design (${A_PANEL_DESIGN.x0 + 4},${A_PANEL_DESIGN.y0 + 4}) is opaque (inside the panel)`);
      h.check(probe(settled, A_PANEL_DESIGN.x1 + 5, A_PANEL_DESIGN.y1 + 5).a <= 8, `achievement: design (${A_PANEL_DESIGN.x1 + 5},${A_PANEL_DESIGN.y1 + 5}) outside the panel is transparent (native canvas not stretched)`);
      const outsideCanvas = env.compat.probe(settled.composited, 20, 20);
      const scenePixel = env.compat.probe(env.scene.image, 20, 20);
      h.check(outsideCanvas.r === scenePixel.r && outsideCanvas.g === scenePixel.g && outsideCanvas.b === scenePixel.b, "achievement: the real scene is byte-identical outside the 220x72 native canvas (design (20,20))");

      // Medal pop beat: no sparkle light before MEDAL, light appears after it.
      const beforeMedal = env.render(0.2).bundle.alpha;
      const afterMedal = env.render(0.4).bundle.alpha;
      h.check(beforeMedal.translucent === 0, "achievement: no translucent sparkle/glow pixels before the medal pop (t=0.2s)");
      h.check(afterMedal.translucent > 200, `achievement: medal pop spawns sparkle/glow light (${afterMedal.translucent} translucent px at t=0.4s)`);

      // One-shot lifecycle ends before the declared duration (toast gone at 2.2s, duration 2.4s).
      const gone = env.render(2.2).bundle.alpha;
      h.check(gone.opaque + gone.translucent === 0, "achievement: overlay is already cleared at t=2.2s (before duration 2.4s)");
    },
  }),
  defineCase({
    uid: "pixelfx:impacts/impact-frame",
    group: "impact",
    module: impactFrame,
    vendorPath: "work/oblique/samples/vendor/pixelfx/src/fx/impacts/impact-frame.js",
    referencePath: "references/pixelfx/src/fx/impacts/impact-frame.js",
    seed: 19,
    keyTimes: [
      { t: 0, label: "frame 0: white burst (paper)" },
      { t: I_WHITE_END, label: "frame 2: inverted ink" },
      { t: I_INVERT_END, label: "frame 4: speed lines pull out" },
      { t: 0.2, label: "frame 6: lines thin out" },
      { t: I_PULLOUT_END, label: "frame 8: overlay cleared" },
    ],
    timings: Object.freeze({ duration: I, frame: I_FRAME, whiteEnd: I_WHITE_END, invertEnd: I_INVERT_END, pulloutEnd: I_PULLOUT_END, frames: 8 }),
    sourceConstants: [{ key: "FRAME", expr: "1 / 30" }],
    phases: phaseTable(I, [
      ["white", I_WHITE_END],
      ["inverted", I_INVERT_END],
      ["pull-out", I_PULLOUT_END],
    ]),
    record: {
      category: "impacts",
      tags: ["impact", "hit", "anime", "manga", "flash", "speed-lines", "screen", "one-shot"],
      evidence: "8-frame ladder: 2 white frames, 2 inverted frames, 4 line-only pull-out frames",
      derivation: "8 whole-frame beats of FRAME=1/30s: frames 0-1 white, 2-3 inverted, 4-7 pull-out (lines thin f4>f5>f6>f7); overlay cleared exactly at 8/30=0.2667s",
    },
    expectations: [
      {
        t: 0,
        label: "frame 0: full-screen paper burst",
        coverage: { opaqueRatio: [1, 1], translucentRatio: [0, 0] },
        probes: [
          { x: 160, y: 90, alpha: [250, 255] },
          { x: 8, y: 8, alpha: [250, 255] },
        ],
        composite: { hiddenRatio: [1, 1], sceneVisibleRatio: [0, 0] },
      },
      {
        t: 0.034,
        label: "frame 1: second white frame (burst shifts)",
        coverage: { opaqueRatio: [1, 1] },
        probes: [{ x: 160, y: 90, alpha: [250, 255] }],
        composite: { hiddenRatio: [1, 1] },
      },
      {
        t: I_WHITE_END,
        label: "frame 2: inverted ink (centre flips from paper to ink)",
        coverage: { opaqueRatio: [1, 1] },
        probes: [{ x: 160, y: 90, alpha: [250, 255] }],
        composite: { hiddenRatio: [1, 1] },
      },
      {
        t: 0.1,
        label: "frame 3: second inverted frame",
        coverage: { opaqueRatio: [1, 1] },
        composite: { hiddenRatio: [1, 1] },
      },
      {
        t: I_INVERT_END,
        label: "frame 4: burst lines only, the scene is visible between them",
        coverage: { opaqueRatio: [0.33, 0.34], translucentRatio: [0, 0] },
        probes: [
          { x: 160, y: 90, alpha: [0, 0] },
          { x: 288, y: 90, alpha: [250, 255] },
        ],
        composite: { hiddenRatio: [0.33, 0.34], sceneVisibleRatio: [0.66, 0.67] },
      },
      {
        t: 0.18,
        label: "frame 5: lines thin out",
        coverage: { opaqueRatio: [0.15, 0.16] },
        composite: { hiddenRatio: [0.15, 0.16] },
      },
      {
        t: 0.2,
        label: "frame 6: only a few lines left",
        coverage: { opaqueRatio: [0.047, 0.05] },
        composite: { hiddenRatio: [0.047, 0.05], sceneVisibleRatio: [0.95, 0.953] },
      },
      {
        t: 0.24,
        label: "frame 7: last lines pull past the edges",
        coverage: { opaqueRatio: [0.005, 0.007] },
        composite: { hiddenRatio: [0.005, 0.007] },
      },
      {
        t: 0.267,
        label: "frame 8: overlay cleared, scene untouched",
        coverage: { opaqueRatio: [0, 0], translucentRatio: [0, 0] },
        composite: { exactSceneRatio: [0.999, 1] },
      },
    ],
    assertExtra(h, env) {
      // The 8-frame ladder: frame index = floor(t * fps).
      const frameAt = (t) => env.render(t);
      const splits = [0, 1, 2, 3].map((frame) => {
        const bundle = frameAt((frame + 0.5) * I_FRAME);
        return { frame, hash: bundle.hash, split: opaqueColourSplit(bundle.overlay), overlay: bundle.overlay };
      });
      h.check(splits.every((entry) => entry.frame >= 0), "impact-frame: frames 0..3 sampled at frame centres");
      h.check(splits[0].split.opaque === 57600 && splits[2].split.opaque === 57600, "impact-frame: frames 0 and 2 fully cover the screen (57600/57600 opaque px)");
      const centre = (overlay) => env.compat.probe(overlay, 160, 90);
      h.check(centre(splits[0].overlay).r === 255 && centre(splits[0].overlay).g === 255 && centre(splits[0].overlay).b === 255, "impact-frame: frame 0 centre is paper white");
      h.check(centre(splits[2].overlay).r === 0 && centre(splits[2].overlay).g === 0 && centre(splits[2].overlay).b === 0, "impact-frame: frame 2 centre is inverted ink black");
      h.check(splits[0].split.whiteRatio > 0.5 && splits[1].split.whiteRatio > 0.5, `impact-frame: frames 0/1 are the two white frames (${(splits[0].split.whiteRatio * 100).toFixed(0)}%/${(splits[1].split.whiteRatio * 100).toFixed(0)}% white of opaque)`);
      h.check(splits[2].split.blackRatio > 0.5 && splits[3].split.blackRatio > 0.5, `impact-frame: frames 2/3 are the two inverted frames (${(splits[2].split.blackRatio * 100).toFixed(0)}%/${(splits[3].split.blackRatio * 100).toFixed(0)}% black of opaque)`);
      h.check(splits[0].hash !== splits[1].hash && splits[2].hash !== splits[3].hash, "impact-frame: the burst lines shift between the two frames of each pair (distinct frame hashes)");
      // Frames 4..7 are pure white speed lines over transparency, thinning monotonically.
      const pullOut = [4, 5, 6, 7].map((frame) => {
        const bundle = frameAt((frame + 0.5) * I_FRAME);
        return { frame, ratio: bundle.bundle.alpha.opaqueRatio, white: allOpaquePixelsWhite(bundle.overlay) };
      });
      h.check(pullOut.every((entry) => entry.white), `impact-frame: frames 4..7 are pure white speed lines only (${pullOut.map((entry) => `f${entry.frame}:${(entry.ratio * 100).toFixed(1)}%`).join(" ")})`);
      h.check(pullOut.every((entry, index) => index === 0 || entry.ratio < pullOut[index - 1].ratio), "impact-frame: pull-out frames thin monotonically (f4 > f5 > f6 > f7)");
      h.check(pullOut[3].ratio < 0.01 && pullOut[0].ratio > 0.3, "impact-frame: the pull-out keeps the scene visible (f4 33% lines -> f7 below 1%)");
      // Whole-frame beats are 1/30 s apart: 2 white + 2 inverted + 4 pull-out = 8 frames, cleared at 8/30 s.
      h.check(Math.abs(I_PULLOUT_END - 8 * I_FRAME) < 1e-12, "impact-frame: 8 whole-frame beats of 1/30 s (0.2667 s) before the overlay clears");
      const beforeEnd = frameAt(I_PULLOUT_END - 0.002).bundle.alpha;
      const atEnd = frameAt(I_PULLOUT_END).bundle.alpha;
      h.check(beforeEnd.opaque > 0 && atEnd.opaque === 0, "impact-frame: still drawing just before 8/30 s and empty exactly at 8/30 s");
    },
  }),
  // ---- S2 HUD: coin-collect (176x116 native canvas, HUD plate + coin fountain) -----------------------------
  defineCase({
    uid: "pixelfx:ui/coin-collect",
    group: "hud",
    module: coinCollect,
    vendorPath: "work/oblique/samples/vendor/pixelfx/src/fx/ui/coin-collect.js",
    referencePath: "references/pixelfx/src/fx/ui/coin-collect.js",
    seed: 4, // meta.options.seed; the coin fountain / sparkle phases are Rng-driven
    keyTimes: [
      { t: 0, label: "start: big coin bobs over its floor shadow, HUD not unfolded yet" },
      { t: CC_POP, label: "burst: the coin pops into a white disc, a floor ring and stars" },
      { t: CC_FLY0, label: "first coin starts its arc into the HUD counter" },
      { t: CC_LAST_LAUNCH, label: "last coin (10/10) launches (FLY0 + 9*GAP)" },
      { t: CC_LAST_LAND, label: "last coin ticks the counter from x12 to x22" },
      { t: CC_FOLD, label: "counter starts folding away (FOLD)" },
      { t: CC_FOLD_END, label: "counter gone (FOLD + 0.2s, before duration 2.45s)" },
    ],
    timings: Object.freeze({ duration: CC_D, pop: CC_POP, fly0: CC_FLY0, gap: CC_GAP, fly: CC_FLY, fold: CC_FOLD, foldEnd: CC_FOLD_END, lastLaunch: CC_LAST_LAUNCH, lastLand: CC_LAST_LAND, count: CC_COUNT, cy: CC_CY }),
    sourceConstants: [
      { key: "POP", value: CC_POP },
      { key: "FLY0", value: CC_FLY0 },
      { key: "GAP", value: CC_GAP },
      { key: "FLY", value: CC_FLY },
      { key: "FOLD", expr: "2.0" },
      { key: "CY", value: CC_CY },
      { key: "HX", value: 50 },
      { key: "HY", value: -88 },
      { key: "HW", value: 60 },
      { key: "HH", value: 22 },
    ],
    phases: phaseTable(CC_D, [
      ["intro", CC_POP],
      ["burst", CC_FLY0],
      ["coins-fly", CC_FOLD],
      ["fold", CC_FOLD_END],
      ["after-fold", CC_D],
    ]),
    record: {
      category: "ui",
      tags: ["ui", "hud", "coin", "counter", "pickup", "reward", "one-shot"],
      nativeCanvas: [176, 116],
      anchorNote: "176x116 native canvas centered at design (72,32); the HUD plate sits at native x 110..170 / y 14..36 = design x 182..242 / y 46..68",
      derivation: "lastLaunch = FLY0 + (count-1)*GAP = 0.58 + 9*0.075 = 1.255s; lastLand = lastLaunch + FLY = 1.535s; foldEnd = FOLD + 0.2 = 2.2s; HUD unfolds over 0.06..0.26s",
    },
    expectations: [
      {
        t: 0,
        label: "start: big coin over its floor shadow, the HUD native canvas is still empty",
        coverage: { opaqueRatio: [0.0082, 0.009], translucentRatio: [0.0232, 0.0252] },
        probes: [
          { x: 132, y: 118, alpha: [250, 255] }, // big coin face at local (0,CY)
          { x: 132, y: 134, alpha: [250, 255] }, // its floor shadow at local (0,0.5)
          { x: 194, y: 57, alpha: [0, 0] }, // HUD coin icon: not painted yet
          { x: 160, y: 20, alpha: [0, 0] }, // above the 176x116 native canvas
          { x: 20, y: 90, alpha: [0, 0] }, // left of the native canvas
        ],
        composite: { hiddenRatio: [0.0028, 0.0033], partialRatio: [0.0083, 0.0089], sceneVisibleRatio: [0.9875, 0.9892], exactSceneRatio: [0.981, 0.983] },
      },
      {
        t: 0.15,
        label: "HUD unfolded: 60x22 plate + coin icon + x12 counter, coin still bobbing below",
        coverage: { opaqueRatio: [0.0725, 0.0772], translucentRatio: [0.0266, 0.029] },
        probes: [
          { x: 194, y: 57, alpha: [250, 255] }, // coin icon
          { x: 190, y: 50, alpha: [250, 255] }, // plate top rim
          { x: 183, y: 50, alpha: [250, 255] }, // plate left column
          { x: 241, y: 60, alpha: [250, 255] }, // plate right edge (native canvas x 170)
          { x: 242, y: 60, alpha: [0, 0] }, // just outside the plate
          { x: 181, y: 50, alpha: [0, 0] }, // just left of the plate
        ],
        composite: { hiddenRatio: [0.026, 0.0271], partialRatio: [0.0096, 0.0101], exactSceneRatio: [0.956, 0.958] },
      },
      {
        t: CC_POP,
        label: "burst: the big coin flashes white, the floor ring and the flare light up",
        coverage: { opaqueRatio: [0.0935, 0.099], translucentRatio: [0.174, 0.1825] },
        probes: [
          { x: 132, y: 118, alpha: [250, 255] }, // white burst disc
          { x: 132, y: 100, alpha: [118, 134] }, // flare light above the burst
          { x: 194, y: 57, alpha: [250, 255] }, // HUD stays unfolded
        ],
        composite: { hiddenRatio: [0.0336, 0.0347], partialRatio: [0.0624, 0.064], sceneVisibleRatio: [0.901, 0.904], exactSceneRatio: [0.881, 0.885] },
      },
      {
        t: 1.26,
        label: "coins zipping in: counter icon flashes white on a coin landing, burst area empty",
        coverage: { opaqueRatio: [0.071, 0.0752], translucentRatio: [0.0385, 0.0415] },
        probes: [
          { x: 194, y: 57, alpha: [250, 255] }, // icon pop (landing flash)
          { x: 132, y: 118, alpha: [0, 0] }, // the burst coin is long gone
          { x: 160, y: 20, alpha: [0, 0] },
        ],
        composite: { hiddenRatio: [0.0255, 0.0264], partialRatio: [0.0139, 0.0145] },
      },
      {
        t: 1.54, // CC_LAST_LAND plus the flash frame (the exact 1.535s seek still sits on the pre-landing step)
        label: "last coin lands: counter reads x22, 10/10 coins are in the HUD",
        coverage: { opaqueRatio: [0.0643, 0.0682], translucentRatio: [0.0282, 0.0304] },
        probes: [
          { x: 194, y: 57, alpha: [250, 255] },
          { x: 190, y: 50, alpha: [250, 255] },
        ],
      },
      {
        t: 1.76,
        label: "hold after the shine: plate fully painted, no translucent pixels",
        coverage: { opaqueRatio: [0.0621, 0.066], translucentRatio: [0, 0] },
        probes: [
          { x: 194, y: 57, alpha: [250, 255] },
          { x: 190, y: 50, alpha: [250, 255] },
        ],
        composite: { hiddenRatio: [0.0223, 0.0231], sceneVisibleRatio: [0.9766, 0.978] },
      },
      {
        t: 1.9,
        label: "counter hold reads x22 (wider glyphs than x12), plate stays at its native size",
        coverage: { opaqueRatio: [0.0621, 0.066] },
        probes: [
          { x: 235, y: 55, alpha: [250, 255] }, // count glyph pixel (only painted by x22)
          { x: 242, y: 60, alpha: [0, 0] }, // plate ends before this: native canvas not stretched
        ],
        composite: { hiddenRatio: [0.0223, 0.0231] },
      },
      {
        t: 2.1,
        label: "fold: the plate stretches on the inBack overshoot before collapsing",
        coverage: { opaqueRatio: [0.068, 0.072], translucentRatio: [0, 0] },
        probes: [{ x: 194, y: 57, alpha: [250, 255] }],
        composite: { hiddenRatio: [0.0244, 0.0252] },
      },
      {
        t: CC_FOLD_END,
        label: "counter gone (folded away before the declared duration)",
        coverage: { opaqueRatio: [0, 0], translucentRatio: [0, 0] },
        composite: { exactSceneRatio: [0.9999, 1] },
      },
    ],
    assertExtra(h, env) {
      const placement = env.compat.overlayAnchorFor(env.caseDef.meta, env.caseDef.anchor);
      h.check(placement.x === 72 && placement.y === 32 && placement.width === 176 && placement.height === 116, "coin-collect: native 176x116 canvas centered at design (72,32)");
      const pixel = (t, x, y) => env.compat.probe(env.render(t).bundle.placed, x, y);

      // The HUD unfolds after the intro rather than being painted from frame 0.
      h.check(pixel(0, 194, 57).a === 0 && pixel(0.15, 194, 57).a >= 250, "coin-collect: HUD coin icon absent at t=0 and painted at t=0.15 (the plate unfolds over 0.06..0.26s)");

      // The big coin is gold before the burst and flashes pure white on it.
      const coinBefore = pixel(0, 132, 118);
      const coinBurst = pixel(0.3, 132, 118);
      h.check(coinBefore.a >= 250 && coinBefore.r >= 245 && coinBefore.g >= 200 && coinBefore.b <= 120, `coin-collect: the big coin is gold at t=0s (rgb ${coinBefore.r},${coinBefore.g},${coinBefore.b})`);
      h.check(coinBurst.r === 255 && coinBurst.g === 255 && coinBurst.b === 255, "coin-collect: the big coin flashes pure white on the burst (t=0.3s)");

      // Coins hang in the air above the burst and then all fly into the HUD counter.
      const airAt07 = countPlacedPixels(env, 0.7, [72, 40, 180, 110], (p) => p.a >= 250);
      const airAt10 = countPlacedPixels(env, 1.0, [72, 40, 180, 110], (p) => p.a >= 250);
      const airAfter = countPlacedPixels(env, 1.76, [72, 40, 180, 110], (p) => p.a >= 250);
      h.check(airAt07 > 300 && airAt10 > 250 && airAfter === 0, `coin-collect: coins hang above the burst (${airAt07} px at 0.7s, ${airAt10} at 1.0s) and every coin has flown into the HUD by 1.76s (${airAfter} px)`);

      // The counter ticks up from x12 to x22: same text crop, different glyphs, painted at both beats.
      const textRect = [203, 48, 240, 66];
      const textAt = (t) => {
        const frame = env.render(t);
        return { hash: env.hashBuffer(designCropBytes(frame.bundle.placed, textRect)), painted: countPlacedPixels(env, t, textRect, (p) => p.a >= 250) };
      };
      const text12 = textAt(0.2);
      const text22 = textAt(1.9);
      h.check(text12.painted > 500 && text22.painted > 500 && text12.hash !== text22.hash, `coin-collect: counter text is painted at x12 (0.2s) and x22 (1.9s) with different glyphs (${text12.painted}/${text22.painted} opaque text px, distinct crops)`);

      // Each coin landing pops the counter icon: white flash right after the last landing, gold again at hold.
      const iconFlash = countPlacedPixels(env, 1.54, [188, 52, 200, 62], isWhite);
      const iconHold = countPlacedPixels(env, 1.76, [188, 52, 200, 62], isWhite);
      h.check(iconFlash > 100 && iconHold < 20, `coin-collect: the HUD coin icon flashes white when a coin lands (${iconFlash}/120 white px at 1.535s) and is gold again at hold (${iconHold})`);

      // The widget is a native-size screen composite: the scene is byte-identical outside the 176x116 rect.
      const composited = env.render(0.3).bundle.composited;
      for (const [x, y] of [[160, 20], [20, 90], [300, 90], [160, 160]]) {
        const actual = env.compat.probe(composited, x, y);
        const scene = env.compat.probe(env.scene.image, x, y);
        h.check(actual.r === scene.r && actual.g === scene.g && actual.b === scene.b, `coin-collect: the oblique scene is byte-identical at design (${x},${y}) outside the native canvas`);
      }
    },
  }),
  // ---- S2 HUD: combo-counter (208x100 native canvas, words + draining combo timer) -------------------------
  defineCase({
    uid: "pixelfx:ui/combo-counter",
    group: "hud",
    module: comboCounter,
    vendorPath: "work/oblique/samples/vendor/pixelfx/src/fx/ui/combo-counter.js",
    referencePath: "references/pixelfx/src/fx/ui/combo-counter.js",
    seed: 6, // meta.options.seed
    keyTimes: [
      { t: 0, label: "start: x5 COMBO rockets in from the left with speed lines and smears" },
      { t: CB_HIT, label: "slam: white star + ring flash behind the count, white words" },
      { t: CB_HIT_FLASH_END, label: "slam flash over, the ring rolls out" },
      { t: CB_BEAT, label: "pulse beat: the count throbs and the combo timer bar is full" },
      { t: CB_OUT, label: "whoosh out: the timer is spent, the words start leaving" },
      { t: CB_OUT_END, label: "words gone, only speed lines" },
    ],
    timings: Object.freeze({ duration: CB_D, hit: CB_HIT, beat: CB_BEAT, out: CB_OUT, hitFlashEnd: CB_HIT_FLASH_END, outEnd: CB_OUT_END, bigScale: CB_BS, labelScale: CB_LS }),
    sourceConstants: [
      { key: "HIT", value: CB_HIT },
      { key: "BEAT", value: CB_BEAT },
      { key: "OUT", value: CB_OUT },
      { key: "BS", value: CB_BS },
      { key: "LS", value: CB_LS },
    ],
    phases: phaseTable(CB_D, [
      ["rocket-in", CB_HIT],
      ["slam-flash", CB_HIT_FLASH_END],
      ["hold-pulse", CB_OUT],
      ["whoosh-out", CB_OUT_END],
      ["after", CB_D],
    ]),
    record: {
      category: "ui",
      tags: ["ui", "hud", "combo", "counter", "text", "one-shot"],
      nativeCanvas: [208, 100],
      anchorNote: "208x100 native canvas centered at design (56,40); the effect origin is the screen centre (design 160,90); the word block is design x 107..213, the timer bar design y 106..109",
      derivation: "slam = HIT = 0.1s; white star/flash window HIT..HIT+0.07; pulse = BEAT = 0.5s; timer bar appears HIT+0.1 and drains HIT+0.2..OUT; whoosh-out from OUT = 1.1s; words gone at OUT+0.08..OUT+0.2",
    },
    expectations: [
      {
        t: 0,
        label: "start: words are still left of centre, rocketing in over the screen centre",
        coverage: { opaqueRatio: [0.084, 0.093], translucentRatio: [0.058, 0.066] },
        probes: [
          { x: 110, y: 90, alpha: [0, 12] }, // left of the count: only the glow is here yet
          { x: 160, y: 90, alpha: [250, 255] }, // the COMBO label fills the centre
        ],
        composite: { exactSceneRatio: [0.85, 0.875] },
      },
      {
        t: 0.11,
        label: "slam: the words (and the spiky star) flash white on the hit",
        coverage: { opaqueRatio: [0.132, 0.158] },
        probes: [
          { x: 160, y: 74, alpha: [140, 255] }, // count glyph / white star on the slam
          { x: 200, y: 90, alpha: [250, 255] }, // label glyph white on the slam
        ],
      },
      {
        t: 0.17,
        label: "ring rolls out: spark/ring light floods the translucent pixels",
        coverage: { opaqueRatio: [0.138, 0.147], translucentRatio: [0.271, 0.288] },
        probes: [{ x: 120, y: 90, alpha: [250, 255] }],
        composite: { partialRatio: [0.098, 0.104] },
      },
      {
        t: CB_BEAT,
        label: "pulse beat: the count throbs and the combo timer drains from its left end",
        coverage: { opaqueRatio: [0.126, 0.134], translucentRatio: [0.178, 0.189] },
        probes: [
          { x: 120, y: 107, alpha: [250, 255] }, // timer fill (light) at the left
          { x: 200, y: 107, alpha: [250, 255] }, // drained track (dark)
        ],
        composite: { hiddenRatio: [0.0455, 0.0485] },
      },
      {
        t: 0.8,
        label: "hold: the timer keeps draining (fill has retreated), words sit at rest",
        coverage: { opaqueRatio: [0.122, 0.131], translucentRatio: [0.094, 0.103] },
        probes: [
          { x: 120, y: 107, alpha: [250, 255] },
          { x: 160, y: 107, alpha: [250, 255] },
        ],
      },
      {
        t: CB_OUT,
        label: "whoosh out: the timer is spent (track only), the words begin to leave",
        coverage: { opaqueRatio: [0.122, 0.131] },
        probes: [
          { x: 120, y: 107, alpha: [250, 255] }, // track, no fill
          { x: 200, y: 107, alpha: [250, 255] },
        ],
      },
      {
        t: 1.35, // just past CB_OUT_END: only the last speed lines are left
        label: "speed lines only: the words have whooshed out past the right edge",
        coverage: { opaqueRatio: [0.015, 0.021], translucentRatio: [0, 0] },
        composite: { sceneVisibleRatio: [0.99, 0.996] },
      },
      {
        t: CB_D,
        label: "end: overlay cleared",
        coverage: { opaqueRatio: [0, 0], translucentRatio: [0, 0] },
        composite: { exactSceneRatio: [0.9999, 1] },
      },
    ],
    assertExtra(h, env) {
      const placement = env.compat.overlayAnchorFor(env.caseDef.meta, env.caseDef.anchor);
      h.check(placement.x === 56 && placement.y === 40 && placement.width === 208 && placement.height === 100, "combo-counter: native 208x100 canvas centered at design (56,40)");

      // Rocket-in direction: the opaque word block travels left -> centre during HIT.
      const centroidX = (t) => opaqueOverlayStats(env.render(t).overlay).x;
      const c0 = centroidX(0);
      const c05 = centroidX(0.05);
      const c10 = centroidX(0.1);
      h.check(c0 < c05 - 6 && c05 < c10 - 6, `combo-counter: the words rocket in from the left (opaque centroid x ${c0.toFixed(1)} -> ${c05.toFixed(1)} -> ${c10.toFixed(1)} native px)`);

      // The slam is a two-frame white flash of the words, not the resting palette.
      const white11 = opaqueOverlayStats(env.render(0.11).overlay).white;
      const white30 = opaqueOverlayStats(env.render(0.3).overlay).white;
      h.check(white11 > 900 && white30 < 450, `combo-counter: the slam flash turns the words white (${white11} white px at 0.11s vs ${white30} at 0.3s)`);

      // The pulse beat on the count.
      const white50 = opaqueOverlayStats(env.render(0.5).overlay).white;
      const white80 = opaqueOverlayStats(env.render(0.8).overlay).white;
      h.check(white50 > white80 * 2, `combo-counter: the count pulses on BEAT=0.5s (${white50} flash px vs ${white80} at rest)`);

      // The combo timer drains from its left end towards the right.
      const isBarFill = (p) => p.a >= 250 && p.r >= 240 && p.b >= 200 && p.g >= 180;
      const fillAt05 = countPlacedPixels(env, 0.5, [107, 106, 213, 110], isBarFill);
      const fillAt08 = countPlacedPixels(env, 0.8, [107, 106, 213, 110], isBarFill);
      const fillAt11 = countPlacedPixels(env, 1.1, [107, 106, 213, 110], isBarFill);
      h.check(fillAt05 > 70 && fillAt08 > 20 && fillAt08 < 70 && fillAt11 === 0, `combo-counter: the combo timer bar drains from the left (${fillAt05} light px at 0.5s -> ${fillAt08} at 0.8s -> ${fillAt11} at 1.1s, leaving only the dark track)`);

      // Native-size screen composite: untouched scene outside the 208x100 rect.
      const composited = env.render(0.17).bundle.composited;
      for (const [x, y] of [[160, 30], [30, 90], [290, 90], [160, 150]]) {
        const actual = env.compat.probe(composited, x, y);
        const scene = env.compat.probe(env.scene.image, x, y);
        h.check(actual.r === scene.r && actual.g === scene.g && actual.b === scene.b, `combo-counter: the oblique scene is byte-identical at design (${x},${y}) outside the native canvas`);
      }
    },
  }),
  // ---- S2 HUD: confetti (200x140 native canvas, two party poppers + falling paper) -------------------------
  defineCase({
    uid: "pixelfx:ui/confetti",
    group: "hud",
    module: confetti,
    vendorPath: "work/oblique/samples/vendor/pixelfx/src/fx/ui/confetti.js",
    referencePath: "references/pixelfx/src/fx/ui/confetti.js",
    seed: 11, // meta.options.seed
    keyTimes: [
      { t: 0, label: "start: both party poppers stand idle in the lower corners" },
      { t: CF_POP0, label: "left popper bangs (POPPERS[0].t)" },
      { t: CF_POP1, label: "right popper bangs (POPPERS[1].t)" },
      { t: CF_FLUTTER, label: "both bursts have stalled, the paper flutters" },
      { t: CF_POPPER_FADE0, label: "the popper cones start fading out" },
      { t: CF_FADE1, label: "paper fully faded (overlay cleared)" },
    ],
    timings: Object.freeze({ duration: CF_D, pop0: CF_POP0, pop1: CF_POP1, flutter: CF_FLUTTER, popperFade0: CF_POPPER_FADE0, popperFade1: CF_POPPER_FADE1, fade0: CF_FADE0, fade1: CF_FADE1 }),
    sourceConstants: [
      { key: "fade", expr: "1 - seg(t, end - 0.45, end - 0.05)" },
      { key: "end", expr: "meta.duration - 0.05" },
    ],
    phases: phaseTable(CF_D, [
      ["pop-left", CF_POP0],
      ["pop-right", CF_POP1],
      ["flutter", CF_POPPER_FADE0],
      ["fade", CF_FADE1],
      ["after", CF_D],
    ]),
    record: {
      category: "ui",
      tags: ["ui", "hud", "confetti", "celebration", "party", "one-shot"],
      nativeCanvas: [200, 140],
      anchorNote: "200x140 native canvas centered at design (60,20); the two poppers sit at native (26,125)/(174,125) = design (86,145)/(234,145); the paper bursts upward from their mouths",
      derivation: "poppers fire at t=0.1 / t=0.26 (POPPERS[].t); popper cones fade over 2.5..2.9; paper fades over end-0.45..end-0.05 = 2.9..3.3s (end = duration - 0.05)",
    },
    expectations: [
      {
        t: 0,
        label: "start: two idle poppers, both burst areas empty",
        coverage: { opaqueRatio: [0.0047, 0.0055], translucentRatio: [0, 0] },
        probes: [
          { x: 92, y: 136, alpha: [250, 255] }, // left popper ink outline
          { x: 228, y: 136, alpha: [250, 255] }, // right popper gold stripe
          { x: 160, y: 90, alpha: [0, 0] }, // sky between them is empty
          { x: 160, y: 145, alpha: [0, 0] }, // floor empty
        ],
        composite: { hiddenRatio: [0.0023, 0.0027], exactSceneRatio: [0.997, 1] },
      },
      {
        t: 0.15,
        label: "left popper bangs: sparkle at its mouth, smoke spreading; the right popper is still idle",
        coverage: { opaqueRatio: [0.0095, 0.0112], translucentRatio: [0.09, 0.099] },
        probes: [
          { x: 92, y: 136, alpha: [250, 255] }, // white fire sparkle at the left mouth
          { x: 228, y: 136, alpha: [250, 255] }, // right popper untouched
          { x: 120, y: 120, alpha: [5, 9] }, // left burst smoke/paper light
          { x: 160, y: 90, alpha: [0, 0] }, // the paper has not reached mid-frame yet
        ],
        composite: { partialRatio: [0.044, 0.048], exactSceneRatio: [0.923, 0.925] },
      },
      {
        t: 0.3,
        label: "both poppers banged: paper and smoke burst upward from both lower corners",
        coverage: { opaqueRatio: [0.0225, 0.026], translucentRatio: [0.123, 0.135] },
        probes: [
          { x: 228, y: 136, alpha: [250, 255] }, // white fire sparkle at the right mouth now
          { x: 120, y: 120, alpha: [24, 32] }, // smoke
          { x: 200, y: 120, alpha: [5, 13] }, // smoke on the right
        ],
        composite: { partialRatio: [0.06, 0.066], exactSceneRatio: [0.865, 0.869] },
      },
      {
        t: 0.5,
        label: "paper is thrown up into the upper half (still nothing at the very centre)",
        coverage: { opaqueRatio: [0.034, 0.039], translucentRatio: [0.019, 0.024] },
        probes: [
          { x: 200, y: 120, alpha: [250, 255] }, // paper bit
          { x: 160, y: 90, alpha: [0, 0] }, // mid-frame still clear
        ],
        composite: { hiddenRatio: [0.017, 0.0186] },
      },
      {
        t: 1.0,
        label: "confetti covers the upper middle while it stalls and flutters down",
        coverage: { opaqueRatio: [0.036, 0.0417], translucentRatio: [0.016, 0.02] },
        probes: [
          { x: 160, y: 90, alpha: [250, 255] }, // a paper bit has crossed mid-frame
          { x: 120, y: 120, alpha: [18, 26] },
        ],
        composite: { hiddenRatio: [0.018, 0.0197], exactSceneRatio: [0.966, 0.97] },
      },
      {
        t: 2.7,
        label: "settled: paper dots rest on the floor band, the poppers have faded",
        coverage: { opaqueRatio: [0.017, 0.0194], translucentRatio: [0.0008, 0.0019] },
        probes: [
          { x: 160, y: 145, alpha: [250, 255] }, // a settled paper dot on the floor
          { x: 160, y: 90, alpha: [0, 0] }, // the sky is empty again
        ],
        composite: { hiddenRatio: [0.0084, 0.0093], exactSceneRatio: [0.989, 0.991] },
      },
      {
        t: 3.0,
        label: "fading: the popper cones are gone, only a few paper dots remain",
        coverage: { opaqueRatio: [0.0068, 0.0085], translucentRatio: [0, 0] },
        composite: { hiddenRatio: [0.0033, 0.004], sceneVisibleRatio: [0.995, 0.997] },
      },
      {
        t: CF_FADE1,
        label: "paper fully faded (overlay cleared before the declared duration)",
        coverage: { opaqueRatio: [0, 0], translucentRatio: [0, 0] },
        composite: { exactSceneRatio: [0.9999, 1] },
      },
    ],
    assertExtra(h, env) {
      const placement = env.compat.overlayAnchorFor(env.caseDef.meta, env.caseDef.anchor);
      h.check(placement.x === 60 && placement.y === 20 && placement.width === 200 && placement.height === 140, "confetti: native 200x140 canvas centered at design (60,20)");

      // The two poppers bang one after the other (white sparkle at each mouth), not simultaneously.
      const left = [80, 130, 105, 148];
      const right = [216, 130, 240, 148];
      const leftEarly = countPlacedPixels(env, 0.12, left, isWhite);
      const rightEarly = countPlacedPixels(env, 0.12, right, isWhite);
      const leftLate = countPlacedPixels(env, 0.28, left, isWhite);
      const rightLate = countPlacedPixels(env, 0.28, right, isWhite);
      h.check(leftEarly > 60 && rightEarly < 20 && rightLate > 60 && leftLate < 20, `confetti: the poppers bang in sequence (white sparkle left ${leftEarly} at 0.12s / right ${rightLate} at 0.28s)`);

      // The paper bursts upward from the poppers (y design 145) into the upper half of the frame.
      const upper = [80, 40, 240, 100];
      const upperAt0 = countPlacedPixels(env, 0, upper, (p) => p.a >= 250);
      const upperAt05 = countPlacedPixels(env, 0.5, upper, (p) => p.a >= 250);
      const upperAt20 = countPlacedPixels(env, 2.0, upper, (p) => p.a >= 250);
      h.check(upperAt0 === 0 && upperAt05 > 250 && upperAt20 === 0, `confetti: the paper is thrown up into the upper half (${upperAt0} px at 0s -> ${upperAt05} at 0.5s) and has fallen out by 2.0s (${upperAt20})`);

      // It settles on the floor: the floor band gains resting paper dots while the sky empties.
      const floor = [85, 138, 235, 150];
      const floorAt10 = countPlacedPixels(env, 1.0, floor, (p) => p.a >= 250);
      const floorAt27 = countPlacedPixels(env, 2.7, floor, (p) => p.a >= 250);
      const skyAt27 = countPlacedPixels(env, 2.7, [110, 60, 210, 130], (p) => p.a >= 250);
      h.check(floorAt27 > floorAt10 + 80 && skyAt27 < 120, `confetti: the paper settles on the floor band (${floorAt10} opaque px at 1.0s -> ${floorAt27} at 2.7s) and the sky empties (${skyAt27} px)`);

      // Native-size screen composite: untouched scene outside the 200x140 rect.
      const composited = env.render(0.3).bundle.composited;
      for (const [x, y] of [[160, 10], [50, 90], [270, 90], [160, 170]]) {
        const actual = env.compat.probe(composited, x, y);
        const scene = env.compat.probe(env.scene.image, x, y);
        h.check(actual.r === scene.r && actual.g === scene.g && actual.b === scene.b, `confetti: the oblique scene is byte-identical at design (${x},${y}) outside the native canvas`);
      }
    },
  }),
  // ---- S2 HUD: countdown (152x136 native canvas, 3-2-1 timer ring then GO!) --------------------------------
  defineCase({
    uid: "pixelfx:ui/countdown",
    group: "hud",
    module: countdown,
    vendorPath: "work/oblique/samples/vendor/pixelfx/src/fx/ui/countdown.js",
    referencePath: "references/pixelfx/src/fx/ui/countdown.js",
    seed: 5, // meta.options.seed
    keyTimes: [
      { t: 0, label: "3 slams in on a white-hot first frame" },
      { t: CD_STEP, label: "2 slams in, the fuse ring refills white" },
      { t: 2 * CD_STEP, label: "1 slams in (the last digit is narrower than 3/2)" },
      { t: CD_GO, label: "GO!: the green word bursts out of the blown-out ring" },
      { t: CD_OUT, label: "GO! pops out and grows white" },
      { t: CD_END, label: "overlay cleared" },
    ],
    timings: Object.freeze({ duration: CD_D, step: CD_STEP, go: CD_GO, out: CD_OUT, end: CD_END, digitCount: CD_N, ringRadius: CD_R }),
    sourceConstants: [
      { key: "STEP", value: CD_STEP },
      { key: "R", value: CD_R },
      { key: "TOP", expr: "-Math.PI / 2" },
      { key: "GO", expr: "n * STEP" },
      { key: "OUT", expr: "GO + 0.78" },
      { key: "end", expr: "meta.duration - 0.05" },
    ],
    phases: phaseTable(CD_D, [
      ["digit-3", CD_STEP],
      ["digit-2", 2 * CD_STEP],
      ["digit-1", CD_GO],
      ["go", CD_OUT],
      ["exit", CD_D],
    ]),
    record: {
      category: "ui",
      tags: ["ui", "hud", "countdown", "timer", "text", "one-shot"],
      nativeCanvas: [152, 136],
      anchorNote: "152x136 native canvas centered at design (84,22); the effect origin / ring centre is the screen centre (design 160,90); the ring spans design radius 30..38",
      derivation: "GO = n*STEP = 3*0.62 = 1.86s; OUT = GO + 0.78 = 2.64s; effect end = duration - 0.05 = 3.05s; each digit's fuse ring drains over seg(k,0.06,0.97) of its 0.62s beat",
    },
    expectations: [
      {
        t: 0,
        label: "3 slams in: the white-hot first frame fills the ring and the digit",
        coverage: { opaqueRatio: [0.195, 0.201], translucentRatio: [0.0014, 0.003] },
        probes: [
          { x: 160, y: 90, alpha: [250, 255] }, // white digit
          { x: 160, y: 60, alpha: [250, 255] }, // white ring tick
          { x: 190, y: 90, alpha: [250, 255] }, // dark socket track
          { x: 160, y: 10, alpha: [0, 0] }, // above the native canvas
        ],
        composite: { hiddenRatio: [0.07, 0.072], sceneVisibleRatio: [0.927, 0.929] },
      },
      {
        t: 0.1,
        label: "3 settles after the flash: the ring is lit, the digit is blue",
        coverage: { opaqueRatio: [0.141, 0.1452], translucentRatio: [0.0755, 0.0788] },
        probes: [
          { x: 160, y: 90, alpha: [250, 255] },
          { x: 160, y: 60, alpha: [250, 255] },
          { x: 160, y: 50, alpha: [0, 3] },
        ],
        composite: { hiddenRatio: [0.0505, 0.052] },
      },
      {
        t: 0.3,
        label: "3 holds with its fuse burning on the left of the ring",
        coverage: { opaqueRatio: [0.116, 0.1197], translucentRatio: [0.0532, 0.0552] },
        probes: [
          { x: 160, y: 90, alpha: [90, 100] }, // digit glow between the strokes
          { x: 130, y: 90, alpha: [250, 255] }, // lit fuse arc on the left
          { x: 160, y: 60, alpha: [250, 255] }, // dark socket track on top
        ],
        composite: { hiddenRatio: [0.0416, 0.043] },
      },
      {
        t: 0.4,
        label: "the fuse head has moved on, the bottom of the ring is dark again",
        coverage: { opaqueRatio: [0.112, 0.116] },
        probes: [
          { x: 130, y: 90, alpha: [250, 255] },
          { x: 160, y: 120, alpha: [250, 255] }, // dark now (was lit at 0.3s)
        ],
      },
      {
        t: CD_STEP,
        label: "2 slams in: the ring refills white (new beat)",
        coverage: { opaqueRatio: [0.1955, 0.2013], translucentRatio: [0.048, 0.0502] },
        probes: [{ x: 160, y: 90, alpha: [250, 255] }],
        composite: { hiddenRatio: [0.0712, 0.0725] },
      },
      {
        t: 0.9,
        label: "2 holds: fuse arc on the left/bottom, top track dark",
        coverage: { opaqueRatio: [0.113, 0.1168], translucentRatio: [0.0578, 0.0599] },
        probes: [
          { x: 160, y: 60, alpha: [250, 255] }, // dark track
          { x: 130, y: 90, alpha: [250, 255] }, // lit arc
          { x: 160, y: 120, alpha: [250, 255] }, // lit arc at the bottom
        ],
      },
      {
        t: 1.1,
        label: "fuse nearly drained: the left arc has dimmed and the ring is mostly socket",
        coverage: { opaqueRatio: [0.116, 0.1197], translucentRatio: [0.0435, 0.047] },
        probes: [
          { x: 130, y: 90, alpha: [250, 255] },
          { x: 190, y: 90, alpha: [250, 255] }, // dark
        ],
      },
      {
        t: 1.26,
        label: "1 slams in: the last digit is narrower, the ring flashes white again",
        coverage: { opaqueRatio: [0.205, 0.2108], translucentRatio: [0.0388, 0.0405] },
        probes: [
          { x: 160, y: 90, alpha: [250, 255] },
          { x: 160, y: 60, alpha: [250, 255] },
        ],
        composite: { hiddenRatio: [0.0746, 0.076] },
      },
      {
        t: 1.5,
        label: "1 holds: the digit '1' covers far fewer pixels than 3/2",
        coverage: { opaqueRatio: [0.101, 0.1045], translucentRatio: [0.073, 0.076] },
        probes: [
          { x: 160, y: 90, alpha: [250, 255] },
          { x: 130, y: 90, alpha: [250, 255] },
        ],
        composite: { hiddenRatio: [0.0365, 0.0375] },
      },
      {
        t: 1.87,
        label: "GO!: the ring blows out into a shockwave, green sparks and stars everywhere",
        coverage: { opaqueRatio: [0.25, 0.26], translucentRatio: [0.208, 0.218] },
        probes: [
          { x: 160, y: 90, alpha: [250, 255] }, // GO! word flash
          { x: 160, y: 50, alpha: [65, 80] }, // green shockwave glow above
        ],
        composite: { hiddenRatio: [0.09, 0.093], partialRatio: [0.072, 0.078], sceneVisibleRatio: [0.828, 0.836] },
      },
      {
        t: 1.9,
        label: "shockwave ring races out over the scene",
        coverage: { opaqueRatio: [0.192, 0.2], translucentRatio: [0.202, 0.21] },
        probes: [
          { x: 160, y: 60, alpha: [92, 108] }, // translucent shockwave
          { x: 160, y: 120, alpha: [95, 112] },
        ],
        composite: { partialRatio: [0.072, 0.077] },
      },
      {
        t: 2.2,
        label: "rays expand and the GO! word throbs while it holds",
        coverage: { opaqueRatio: [0.123, 0.129], translucentRatio: [0.195, 0.202] },
        probes: [
          { x: 160, y: 120, alpha: [250, 255] }, // ray
          { x: 130, y: 90, alpha: [250, 255] },
        ],
        composite: { hiddenRatio: [0.0445, 0.046], partialRatio: [0.0705, 0.0725] },
      },
      {
        t: CD_OUT,
        label: "GO! pops out and grows white",
        coverage: { opaqueRatio: [0.103, 0.1075], translucentRatio: [0.049, 0.0515] },
        probes: [
          { x: 160, y: 90, alpha: [250, 255] }, // dark green GO! fill
          { x: 190, y: 90, alpha: [250, 255] },
        ],
        composite: { hiddenRatio: [0.037, 0.0386], exactSceneRatio: [0.906, 0.912] },
      },
      {
        t: 2.7,
        label: "the closing blow-out frame: the GO! pops white and oversized",
        coverage: { opaqueRatio: [0.148, 0.1545], translucentRatio: [0.06, 0.0645] },
        probes: [
          { x: 160, y: 90, alpha: [250, 255] },
          { x: 190, y: 90, alpha: [250, 255] },
        ],
        composite: { hiddenRatio: [0.0535, 0.055], sceneVisibleRatio: [0.921, 0.925] },
      },
      {
        t: 2.9,
        label: "only a few stray sparks are left",
        coverage: { opaqueRatio: [0.002, 0.0032], translucentRatio: [0.005, 0.0063] },
        composite: { hiddenRatio: [0.0007, 0.0012] },
      },
      {
        t: CD_END,
        label: "end: overlay cleared, the scene is untouched again",
        coverage: { opaqueRatio: [0, 0], translucentRatio: [0, 0] },
        composite: { exactSceneRatio: [0.9999, 1] },
      },
    ],
    assertExtra(h, env) {
      const placement = env.compat.overlayAnchorFor(env.caseDef.meta, env.caseDef.anchor);
      h.check(placement.x === 84 && placement.y === 22 && placement.width === 152 && placement.height === 136, "countdown: native 152x136 canvas centered at design (84,22) at the screen centre");

      // The three digits are different glyphs: the narrow "1" covers far fewer opaque pixels than "3"/"2".
      const digitRect = [145, 75, 175, 105];
      const digitOpaque = (t) => countPlacedPixels(env, t, digitRect, (p) => p.a >= 250);
      const three = digitOpaque(0.1);
      const two = digitOpaque(0.9);
      const one = digitOpaque(1.5);
      h.check(three > 500 && two > 500 && one < 430, `countdown: digit 3/2/1 have distinct silhouettes (${three}/${two}/${one} opaque px in the centre crop)`);
      const hashOf = (t) => env.hashBuffer(designCropBytes(env.render(t).bundle.placed, digitRect));
      h.check(hashOf(0.1) !== hashOf(0.9) && hashOf(0.9) !== hashOf(1.5), "countdown: the three digits render different centre crops (3 -> 2 -> 1)");

      // Each new digit refills the ring white (flash frame), then the fuse drains during the beat.
      const whiteAt = (t) => opaqueOverlayStats(env.render(t).overlay).white;
      const flashWhite = whiteAt(0.62);
      const holdWhite = whiteAt(0.9);
      h.check(flashWhite > 2000 && holdWhite < 700, `countdown: the ring refills white on every slam (${flashWhite} white px at 0.62s vs ${holdWhite} mid-beat)`);
      const leftAt03 = env.compat.probe(env.render(0.3).bundle.placed, 130, 90);
      const leftAt11 = env.compat.probe(env.render(1.1).bundle.placed, 130, 90);
      h.check(brightness(leftAt03) > brightness(leftAt11) + 150, `countdown: the fuse arc drains clockwise within a beat (left ring pixel brightness ${brightness(leftAt03)} at 0.3s -> ${brightness(leftAt11)} at 1.1s)`);

      // GO! switches to the green palette (the digits are blue).
      const isGreen = (p) => p.a >= 250 && p.g >= 150 && p.g > p.r + 40 && p.g > p.b + 40;
      const greenGo = countPlacedPixels(env, 2.64, [120, 60, 200, 120], isGreen);
      const greenDigits = countPlacedPixels(env, 0.9, [120, 60, 200, 120], isGreen);
      h.check(greenGo > 200 && greenDigits === 0, `countdown: GO! uses the green palette while the countdown digits are blue (${greenGo} green px at 2.64s vs ${greenDigits} at 0.9s)`);

      // Native-size screen composite: untouched scene outside the 152x136 rect.
      const composited = env.render(0.3).bundle.composited;
      for (const [x, y] of [[160, 10], [50, 90], [270, 90], [160, 170]]) {
        const actual = env.compat.probe(composited, x, y);
        const scene = env.compat.probe(env.scene.image, x, y);
        h.check(actual.r === scene.r && actual.g === scene.g && actual.b === scene.b, `countdown: the oblique scene is byte-identical at design (${x},${y}) outside the native canvas`);
      }
    },
  }),
  // ---- S2 HUD: health-bar-hit (160x64 native canvas, segmented bar + heart) --------------------------------
  defineCase({
    uid: "pixelfx:ui/health-bar-hit",
    group: "hud",
    module: healthBarHit,
    vendorPath: "work/oblique/samples/vendor/pixelfx/src/fx/ui/health-bar-hit.js",
    referencePath: "references/pixelfx/src/fx/ui/health-bar-hit.js",
    seed: 3, // meta.options.seed
    keyTimes: [
      { t: 0, label: "start: the HUD panel has not unfolded yet" },
      { t: HB_HIT, label: "hit: the frame flashes red, the lost chunk flashes white, the heart jumps" },
      { t: HB_HIT_FLASH_END, label: "hit flash over: the lost chunk is pale and holds" },
      { t: HB_DRAIN, label: "the pale chunk starts draining behind the sparking edge" },
      { t: HB_DRAINED, label: "drained down to the new value" },
      { t: HB_FOLD, label: "panel folds away" },
      { t: HB_FOLD_END, label: "panel gone (before duration 2.0s)" },
    ],
    timings: Object.freeze({ duration: HB_D, hit: HB_HIT, hitFlashEnd: HB_HIT_FLASH_END, drain: HB_DRAIN, drained: HB_DRAINED, fold: HB_FOLD, foldEnd: HB_FOLD_END, bar: [HB_BW, HB_BH], cells: HB_CELLS, from: HB_FROM, to: HB_TO }),
    sourceConstants: [
      { key: "HIT", value: HB_HIT },
      { key: "DRAIN", value: HB_DRAIN },
      { key: "DRAINED", value: HB_DRAINED },
      { key: "FOLD", value: HB_FOLD },
      { key: "BX", value: HB_BX },
      { key: "BW", value: HB_BW },
      { key: "BY", value: HB_BY },
      { key: "BH", value: HB_BH },
      { key: "CELLS", value: HB_CELLS },
    ],
    phases: phaseTable(HB_D, [
      ["unfold", HB_HIT],
      ["hit-flash", HB_HIT_FLASH_END],
      ["chunk-hold", HB_DRAIN],
      ["drain", HB_DRAINED],
      ["hold", HB_FOLD],
      ["fold", HB_FOLD_END],
      ["after", HB_D],
    ]),
    record: {
      category: "ui",
      tags: ["ui", "hud", "health", "bar", "damage", "one-shot"],
      nativeCanvas: [160, 64],
      anchorNote: "160x64 native canvas centered at design (80,58); bar local x -48..56 / y -4..4 = design x 112..216 / y 84..92; panel design x 90..219 / y 79..97; heart sprite top-left design (95,82)",
      derivation: "red health fill holds from=0.8 until HIT, then immediately reads to=0.45 while the white lost chunk holds 0.45..0.8, draining DRAIN..DRAINED; panel folds FOLD..FOLD+0.18 (inBack overshoot makes it taller mid-fold)",
    },
    expectations: [
      {
        t: 0,
        label: "start: nothing painted yet (the panel unfolds over 0..0.14s)",
        coverage: { opaqueRatio: [0, 0], translucentRatio: [0, 0] },
        probes: [{ x: 140, y: 88, alpha: [0, 0] }],
        composite: { exactSceneRatio: [0.9999, 1] },
      },
      {
        t: 0.05,
        label: "unfolding: the panel and the 0.8 health bar are already in place",
        coverage: { opaqueRatio: [0.215, 0.238], translucentRatio: [0.028, 0.034] },
        probes: [
          { x: 140, y: 88, alpha: [250, 255] }, // red health fill
          { x: 180, y: 88, alpha: [250, 255] }, // red fill extends to 0.8 of the bar
          { x: 195, y: 88, alpha: [250, 255] }, // cell divider ink
          { x: 205, y: 88, alpha: [250, 255] }, // empty track
          { x: 220, y: 88, alpha: [0, 0] }, // just right of the panel
          { x: 210, y: 94, alpha: [250, 255] }, // cell/panel below the bar
        ],
        composite: { hiddenRatio: [0.039, 0.042], partialRatio: [0.005, 0.007] },
      },
      {
        t: 0.1,
        label: "panel fully open: the segmented 0.8 bar, the heart and the empty cells",
        coverage: { opaqueRatio: [0.247, 0.256], translucentRatio: [0.024, 0.028] },
        probes: [
          { x: 130, y: 82, alpha: [250, 255] }, // lit top rim
          { x: 112, y: 84, alpha: [250, 255] }, // bar start cell
          { x: 205, y: 88, alpha: [250, 255] },
          { x: 100, y: 87, alpha: [250, 255] }, // HUD heart body
        ],
        composite: { hiddenRatio: [0.044, 0.046] },
      },
      {
        t: 0.21,
        label: "hit: the lost chunk flashes white and sheds chips, the hit frame flashes red",
        coverage: { opaqueRatio: [0.22, 0.233], translucentRatio: [0.295, 0.315] },
        probes: [
          { x: 180, y: 88, alpha: [250, 255] }, // white lost chunk
          { x: 195, y: 88, alpha: [250, 255] }, // white lost chunk (near the old end)
          { x: 205, y: 88, alpha: [250, 255] }, // empty track stays dark
          { x: 140, y: 88, alpha: [250, 255] },
        ],
        composite: { hiddenRatio: [0.039, 0.042], partialRatio: [0.052, 0.057] },
      },
      {
        t: 0.4,
        label: "flash over: the lost chunk holds pale, the new edge glints white",
        coverage: { opaqueRatio: [0.221, 0.234], translucentRatio: [0.035, 0.04] },
        probes: [
          { x: 180, y: 88, alpha: [250, 255] }, // pale chunk (lost health held)
          { x: 195, y: 88, alpha: [250, 255] }, // empty track beyond the old value
          { x: 140, y: 88, alpha: [250, 255] }, // current health fill stays red
          { x: 158, y: 88, alpha: [250, 255] }, // new-edge glint at 0.45
        ],
        composite: { partialRatio: [0.006, 0.008], exactSceneRatio: [0.9, 0.904] },
      },
      {
        t: HB_DRAIN,
        label: "drain starts: the white sparking edge starts eating the pale chunk from its left",
        coverage: { opaqueRatio: [0.22, 0.233], translucentRatio: [0.028, 0.034] },
        probes: [
          { x: 180, y: 88, alpha: [250, 255] }, // still pale
          { x: 195, y: 88, alpha: [250, 255] }, // white draining edge
          { x: 158, y: 88, alpha: [250, 255] },
        ],
      },
      {
        t: 0.8,
        label: "draining: the pale chunk shrinks towards the new value",
        coverage: { opaqueRatio: [0.22, 0.233] },
        probes: [
          { x: 180, y: 88, alpha: [250, 255] }, // near-white as the edge sweeps past
          { x: 195, y: 88, alpha: [250, 255] }, // already dark track
        ],
      },
      {
        t: HB_DRAINED,
        label: "drained: the bar is at the new 0.45 value, the lost chunk is gone",
        coverage: { opaqueRatio: [0.22, 0.233], translucentRatio: [0.028, 0.034] },
        probes: [
          { x: 180, y: 88, alpha: [250, 255] }, // dark empty track now
          { x: 158, y: 88, alpha: [250, 255] }, // white edge glint at the new value
          { x: 140, y: 88, alpha: [250, 255] }, // red health fill
        ],
        composite: { hiddenRatio: [0.039, 0.042] },
      },
      {
        t: 1.3,
        label: "hold: the drained bar keeps its new value",
        coverage: { opaqueRatio: [0.22, 0.233] },
        probes: [
          { x: 180, y: 88, alpha: [250, 255] },
          { x: 158, y: 88, alpha: [250, 255] },
        ],
      },
      {
        t: 1.7,
        label: "fold: the panel stretches on the inBack overshoot before collapsing",
        coverage: { opaqueRatio: [0.248, 0.258], translucentRatio: [0.023, 0.03] },
        composite: { hiddenRatio: [0.044, 0.046] },
      },
      {
        t: HB_FOLD_END,
        label: "panel folded away (before the declared duration)",
        coverage: { opaqueRatio: [0, 0], translucentRatio: [0, 0] },
        composite: { exactSceneRatio: [0.9999, 1] },
      },
    ],
    assertExtra(h, env) {
      const placement = env.compat.overlayAnchorFor(env.caseDef.meta, env.caseDef.anchor);
      h.check(placement.x === 80 && placement.y === 58 && placement.width === 160 && placement.height === 64, "health-bar-hit: native 160x64 canvas centered at design (80,58)");

      // Three states of the lost chunk at the same bar pixel: red health -> pale held -> empty track.
      const pixel = (t, x, y) => env.compat.probe(env.render(t).bundle.placed, x, y);
      const before = pixel(0.1, 180, 88);
      const held = pixel(0.4, 180, 88);
      const drained = pixel(1.3, 180, 88);
      h.check(isRed(before), `health-bar-hit: bar pixel (180,88) is red health before the hit (rgb ${before.r},${before.g},${before.b})`);
      h.check(held.a >= 250 && held.r >= 240 && held.g >= 200 && held.b >= 150, `health-bar-hit: the lost chunk holds pale after the hit (rgb ${held.r},${held.g},${held.b})`);
      h.check(drained.r < 80 && drained.g < 80 && drained.b < 80, `health-bar-hit: the same pixel is dark empty track once drained (rgb ${drained.r},${drained.g},${drained.b})`);
      const healthStill = pixel(1.3, 140, 88);
      h.check(isRed(healthStill), "health-bar-hit: the current-health pixels stay red after the drain (only the lost chunk drains)");

      // The white draining edge travels left while the chunk drains.
      h.check(pixel(0.62, 195, 88).r >= 250 && pixel(0.62, 195, 88).g >= 250, "health-bar-hit: a white sparking edge rides the draining chunk at DRAIN=0.62s");
      h.check(pixel(1.3, 195, 88).r < 80, "health-bar-hit: the edge has passed (195,88) by the time the bar is drained");

      // The HUD heart flashes white on the hit.
      const heartHit = pixel(0.25, 100, 87);
      const heartRest = pixel(0.4, 100, 87);
      h.check(heartHit.r >= 250 && heartHit.g >= 250 && heartHit.b >= 250, "health-bar-hit: the HUD heart flashes white on the hit");
      h.check(isRed(heartRest), `health-bar-hit: the HUD heart is red again after the flash (rgb ${heartRest.r},${heartRest.g},${heartRest.b})`);

      // The hit frame flashes red (outline recoloured) for the flash window only.
      const isFrameRed = (p) => p.a >= 250 && p.r >= 200 && p.g <= 130 && p.b <= 110;
      const frameFlash = countPlacedPixels(env, 0.21, [85, 74, 225, 82], isFrameRed);
      const frameRest = countPlacedPixels(env, 0.1, [85, 74, 225, 82], isFrameRed);
      h.check(frameFlash > 30 && frameRest === 0, `health-bar-hit: the panel frame flashes red on the hit (${frameFlash} red px at 0.21s vs ${frameRest} before)`);

      // The fold overshoot paints more than the open panel.
      const openCount = opaqueOverlayStats(env.render(1.3).overlay).count;
      const foldCount = opaqueOverlayStats(env.render(1.7).overlay).count;
      h.check(foldCount > openCount + 100, `health-bar-hit: the fold overshoot stretches the panel (${openCount} opaque px open -> ${foldCount} mid-fold)`);

      // Native-size screen composite: untouched scene outside the 160x64 rect.
      const composited = env.render(0.21).bundle.composited;
      for (const [x, y] of [[160, 40], [30, 90], [290, 90], [160, 140]]) {
        const actual = env.compat.probe(composited, x, y);
        const scene = env.compat.probe(env.scene.image, x, y);
        h.check(actual.r === scene.r && actual.g === scene.g && actual.b === scene.b, `health-bar-hit: the oblique scene is byte-identical at design (${x},${y}) outside the native canvas`);
      }
    },
  }),
  // ---- S2 HUD: heart-lost (96x88 native canvas, one heart cracking, splitting and fading) ------------------
  defineCase({
    uid: "pixelfx:ui/heart-lost",
    group: "hud",
    module: heartLost,
    vendorPath: "work/oblique/samples/vendor/pixelfx/src/fx/ui/heart-lost.js",
    referencePath: "references/pixelfx/src/fx/ui/heart-lost.js",
    seed: 5, // meta.options.seed
    keyTimes: [
      { t: 0, label: "whole heart beats, glint on its left lobe" },
      { t: HL_HIT, label: "hit: the whole heart flashes white and jolts" },
      { t: HL_CRACK, label: "the crack starts running down the middle" },
      { t: HL_SPLIT, label: "split: the heart breaks into two white-flashing halves" },
      { t: HL_GONE, label: "the halves are gone, only the dark socket is left" },
      { t: HL_SOCKET_FADE1, label: "socket faded (overlay cleared before duration 1.5s)" },
    ],
    timings: Object.freeze({ duration: HL_D, hit: HL_HIT, crack: HL_CRACK, split: HL_SPLIT, gone: HL_GONE, halfFade: [HL_HALF_FADE0, HL_HALF_FADE1], socketFade: [HL_SOCKET_FADE0, HL_SOCKET_FADE1], end: HL_END }),
    sourceConstants: [
      { key: "HIT", value: HL_HIT },
      { key: "CRACK", value: HL_CRACK },
      { key: "SPLIT", value: HL_SPLIT },
      { key: "MW", value: HL_MW },
      { key: "MH", value: HL_MH },
      { key: "OX", value: HL_OX },
      { key: "OY", value: HL_OY },
    ],
    phases: phaseTable(HL_D, [
      ["whole-beat", HL_HIT],
      ["white-flash", HL_CRACK],
      ["crack", HL_SPLIT],
      ["tumble", HL_GONE],
      ["socket-fade", HL_SOCKET_FADE1],
      ["after", HL_D],
    ]),
    record: {
      category: "ui",
      tags: ["ui", "hud", "heart", "health", "damage", "one-shot"],
      nativeCanvas: [96, 88],
      anchorNote: "96x88 native canvas centered at design (112,46); the 19x16 heart mask is centred on the effect origin = design (160,80), its lobes span design x 150..170 / y 72..88",
      derivation: "whole heart until SPLIT=0.5; halves fade out over 0.9..1.0; the empty socket (drawn from SPLIT-0.05) fades over 1.15..1.4; effect end = duration - 0.05 = 1.45s",
    },
    expectations: [
      {
        t: 0,
        label: "whole heart over its own glow, no translucent halo yet",
        coverage: { opaqueRatio: [0.0218, 0.0242], translucentRatio: [0.027, 0.031] },
        probes: [
          { x: 160, y: 80, alpha: [250, 255] }, // heart body
          { x: 155, y: 76, alpha: [250, 255] }, // white glint on the left lobe
          { x: 152, y: 80, alpha: [250, 255] }, // shaded left edge
          { x: 168, y: 80, alpha: [18, 25] }, // soft glow just outside the right lobe
          { x: 160, y: 46, alpha: [0, 0] }, // above the native canvas
        ],
        composite: { hiddenRatio: [0.003, 0.0038], partialRatio: [0.0038, 0.0047], exactSceneRatio: [0.985, 0.987] },
      },
      {
        t: HL_HIT,
        label: "hit: the whole heart flashes white inside a big red halo",
        coverage: { opaqueRatio: [0.0235, 0.0265], translucentRatio: [0.3, 0.312] },
        probes: [
          { x: 160, y: 80, alpha: [250, 255] }, // white heart
          { x: 152, y: 80, alpha: [168, 180] }, // halo translucent at the old edge
          { x: 150, y: 78, alpha: [120, 132] },
        ],
        composite: { partialRatio: [0.044, 0.047], exactSceneRatio: [0.927, 0.931] },
      },
      {
        t: 0.24,
        label: "crack starts: sparks fly and the heart turns red again",
        coverage: { opaqueRatio: [0.0255, 0.029], translucentRatio: [0.135, 0.146] },
        probes: [
          { x: 160, y: 80, alpha: [250, 255] },
          { x: 152, y: 80, alpha: [250, 255] },
        ],
        composite: { partialRatio: [0.02, 0.022] },
      },
      {
        t: 0.45,
        label: "crack runs: a dark zigzag splits the heart down the middle",
        coverage: { opaqueRatio: [0.0218, 0.0242] },
        probes: [
          { x: 160, y: 80, alpha: [250, 255] }, // dark crack pixel
          { x: 160, y: 74, alpha: [250, 255] }, // crack runs up to the notch
        ],
      },
      {
        t: HL_SPLIT,
        label: "split: both halves flash white and a big pink dust cloud blooms",
        coverage: { opaqueRatio: [0.028, 0.0322], translucentRatio: [0.47, 0.49] },
        probes: [
          { x: 160, y: 80, alpha: [250, 255] }, // white break flash
          { x: 150, y: 78, alpha: [250, 255] },
        ],
        composite: { partialRatio: [0.068, 0.072], exactSceneRatio: [0.895, 0.899] },
      },
      {
        t: 0.7,
        label: "the halves tumble away left/right, the socket appears in the middle",
        coverage: { opaqueRatio: [0.054, 0.06], translucentRatio: [0.07, 0.082] },
        probes: [
          { x: 145, y: 78, alpha: [250, 255] }, // left half
          { x: 175, y: 78, alpha: [250, 255] }, // right half
          { x: 160, y: 80, alpha: [250, 255] }, // socket between them
          { x: 168, y: 80, alpha: [14, 20] }, // translucent gap
        ],
        composite: { hiddenRatio: [0.008, 0.009], partialRatio: [0.0105, 0.012] },
      },
      {
        t: 1.0,
        label: "socket only: the empty heart socket is left where the heart was",
        coverage: { opaqueRatio: [0.0235, 0.0272], translucentRatio: [0.017, 0.024] },
        probes: [
          { x: 160, y: 80, alpha: [250, 255] }, // dark socket
          { x: 152, y: 80, alpha: [250, 255] }, // socket edge
          { x: 168, y: 80, alpha: [0, 0] }, // halves are gone
        ],
        composite: { hiddenRatio: [0.0035, 0.0045], exactSceneRatio: [0.988, 0.991] },
      },
      {
        t: 1.3,
        label: "the socket fades out",
        coverage: { opaqueRatio: [0.007, 0.0098] },
        probes: [
          { x: 160, y: 80, alpha: [250, 255] },
          { x: 155, y: 76, alpha: [0, 0] },
        ],
        composite: { hiddenRatio: [0.0008, 0.0016] },
      },
      {
        t: HL_SOCKET_FADE1,
        label: "end: overlay cleared, the scene is untouched again",
        coverage: { opaqueRatio: [0, 0], translucentRatio: [0, 0] },
        composite: { exactSceneRatio: [0.9999, 1] },
      },
    ],
    assertExtra(h, env) {
      const placement = env.compat.overlayAnchorFor(env.caseDef.meta, env.caseDef.anchor);
      h.check(placement.x === 112 && placement.y === 46 && placement.width === 96 && placement.height === 88, "heart-lost: native 96x88 canvas centered at design (112,46)");

      // The centre pixel walks through red -> white (hit) -> dark (crack) -> white (split).
      const centre = (t) => env.compat.probe(env.render(t).bundle.placed, 160, 80);
      const before = centre(0);
      const hit = centre(0.14);
      const crack = centre(0.45);
      const split = centre(0.5);
      h.check(isRed(before), `heart-lost: the heart centre is red before the hit (rgb ${before.r},${before.g},${before.b})`);
      h.check(hit.r >= 250 && hit.g >= 250 && hit.b >= 250, "heart-lost: the whole heart flashes white on the hit (t=0.14s)");
      h.check(crack.r < 140 && crack.g < 80 && crack.b < 80, `heart-lost: a dark crack opens through the centre before the split (rgb ${crack.r},${crack.g},${crack.b})`);
      h.check(split.r >= 250 && split.g >= 250 && split.b >= 250, "heart-lost: the two halves flash white as they break (t=0.5s)");

      // The halves move outward and are gone; only the dark socket stays behind and then fades.
      const pixel = (t, x, y) => env.compat.probe(env.render(t).bundle.placed, x, y);
      h.check(pixel(0, 145, 78).a <= 8 && isRed(pixel(0.7, 145, 78)), "heart-lost: the left half tumbles out to design (145,78) (empty at t=0, red at 0.7s)");
      h.check(pixel(0, 175, 78).a <= 8 && isRed(pixel(0.7, 175, 78)), "heart-lost: the right half tumbles out to design (175,78) (empty at t=0, red at 0.7s)");
      h.check(pixel(0.7, 168, 80).a <= 8 ? false : true, "heart-lost: the gap between the halves is translucent at 0.7s");
      const socketRect = [148, 70, 172, 90];
      const socketAt10 = countPlacedPixels(env, 1.0, socketRect, (p) => p.a >= 250);
      const socketAt13 = countPlacedPixels(env, 1.3, socketRect, (p) => p.a >= 250);
      const socketAt14 = countPlacedPixels(env, 1.4, socketRect, (p) => p.a >= 250);
      h.check(socketAt10 > 150 && socketAt13 < 100 && socketAt14 === 0, `heart-lost: the empty socket stays after the halves are gone (${socketAt10} px at 1.0s) and then fades (${socketAt13} at 1.3s, ${socketAt14} at 1.4s)`);
      h.check(pixel(1.0, 145, 78).a === 0 && pixel(1.0, 175, 78).a === 0, "heart-lost: both halves are gone by t=1.0s (only the socket is left)");

      // The hit halo is a large soft translucent glow, not a second solid heart.
      const haloAtHit = countPlacedPixels(env, 0.14, [0, 0, 320, 180], (p) => p.a > 8 && p.a < 250);
      const haloAtCrack = countPlacedPixels(env, 0.35, [0, 0, 320, 180], (p) => p.a > 8 && p.a < 250);
      h.check(haloAtHit > 2000 && haloAtCrack < 600, `heart-lost: the hit spawns a big soft halo (${haloAtHit} translucent px at 0.14s) that is gone once the crack runs (${haloAtCrack} at 0.35s)`);

      // Native-size screen composite: untouched scene outside the 96x88 rect.
      const composited = env.render(0.14).bundle.composited;
      for (const [x, y] of [[160, 30], [60, 90], [260, 90], [160, 150]]) {
        const actual = env.compat.probe(composited, x, y);
        const scene = env.compat.probe(env.scene.image, x, y);
        h.check(actual.r === scene.r && actual.g === scene.g && actual.b === scene.b, `heart-lost: the oblique scene is byte-identical at design (${x},${y}) outside the native canvas`);
      }
    },
  }),
  // ---- S2 HUD: quest-complete (204x92 native canvas, ribbon + typed text + gold seal) ----------------------
  defineCase({
    uid: "pixelfx:ui/quest-complete",
    group: "hud",
    module: questComplete,
    vendorPath: "work/oblique/samples/vendor/pixelfx/src/fx/ui/quest-complete.js",
    referencePath: "references/pixelfx/src/fx/ui/quest-complete.js",
    seed: 8, // meta.options.seed
    keyTimes: [
      { t: 0, label: "start: nothing painted yet (ribbon length 0)" },
      { t: QC_OPEN, label: "ribbon fully unrolled from the middle, tails out" },
      { t: QC_LAST_TYPE, label: "last letter of QUEST COMPLETE has typed on" },
      { t: QC_STAMP, label: "the gold seal stamps down" },
      { t: QC_POPSEAL, label: "the seal pops off the ribbon" },
      { t: QC_ROLL, label: "the ribbon starts rolling back up" },
      { t: QC_ROLL_END, label: "ribbon gone (before duration 2.6s)" },
    ],
    timings: Object.freeze({ duration: QC_D, ribbonHalfLength: QC_L, bandHalfHeight: QC_BH, open: QC_OPEN, type: QC_TYPE, step: QC_STEP, stamp: QC_STAMP, popSeal: QC_POPSEAL, roll: QC_ROLL, rollEnd: QC_ROLL_END, seal: [QC_SX, QC_SY], glyphs: QC_GLYPHS }),
    sourceConstants: [
      { key: "L", value: QC_L },
      { key: "BH", value: QC_BH },
      { key: "OPEN", value: QC_OPEN },
      { key: "TYPE", value: QC_TYPE },
      { key: "STEP", value: QC_STEP },
      { key: "STAMP", value: QC_STAMP },
      { key: "SX", value: QC_SX },
      { key: "SY", value: QC_SY },
      { key: "POPSEAL", expr: "2.0" },
      { key: "ROLL", value: QC_ROLL },
    ],
    phases: phaseTable(QC_D, [
      ["unroll", QC_OPEN],
      ["type-on", QC_STAMP],
      ["hold-seal", QC_POPSEAL],
      ["roll", QC_ROLL_END],
      ["after", QC_D],
    ]),
    record: {
      category: "ui",
      tags: ["ui", "hud", "quest", "banner", "ribbon", "reward", "one-shot"],
      nativeCanvas: [204, 92],
      anchorNote: "204x92 native canvas centered at design (58,44); the ribbon band is local x -66..66 / y -8..8 = design x 93..227 / y 82..98; the gold seal centre is local (64,4) = design (224,94)",
      derivation: "unroll 0..OPEN; last glyph typed at TYPE + 12*STEP = 0.632s; seal stamps at STAMP=0.95s and the check ticks over STAMP+0.08..STAMP+0.24; seal pops at POPSEAL=2.0s; ribbon rolls up from ROLL=2.08 to ROLL+0.26=2.34s",
    },
    expectations: [
      {
        t: 0,
        label: "start: the ribbon has not unrolled, nothing is painted",
        coverage: { opaqueRatio: [0, 0], translucentRatio: [0, 0] },
        probes: [{ x: 160, y: 90, alpha: [0, 0] }],
        composite: { exactSceneRatio: [0.9999, 1] },
      },
      {
        t: 0.1,
        label: "unrolling: the band grows out from the middle, both ends still empty",
        coverage: { opaqueRatio: [0.079, 0.085], translucentRatio: [0, 0] },
        probes: [
          { x: 160, y: 90, alpha: [250, 255] }, // band centre
          { x: 160, y: 82, alpha: [250, 255] }, // dark band top edge
          { x: 100, y: 90, alpha: [0, 0] }, // left end not reached yet
        ],
        composite: { hiddenRatio: [0.026, 0.0275] },
      },
      {
        t: 0.2,
        label: "band nearly unrolled: the ends and their rolled caps reach out",
        coverage: { opaqueRatio: [0.109, 0.116], translucentRatio: [0, 0] },
        probes: [
          { x: 100, y: 90, alpha: [250, 255] }, // band now covers the left part
          { x: 95, y: 90, alpha: [250, 255] }, // rolled end cap
          { x: 220, y: 90, alpha: [250, 255] }, // right band
          { x: 224, y: 94, alpha: [250, 255] }, // right rolled cap
          { x: 226, y: 90, alpha: [0, 0] }, // just past the band
        ],
        composite: { hiddenRatio: [0.036, 0.038] },
      },
      {
        t: QC_OPEN,
        label: "unrolled + tails: gold letters start typing on at the left",
        coverage: { opaqueRatio: [0.123, 0.13], translucentRatio: [0.056, 0.0625] },
        probes: [
          { x: 110, y: 90, alpha: [250, 255] }, // first typed letters
          { x: 160, y: 82, alpha: [250, 255] },
          { x: 160, y: 98, alpha: [11, 20] }, // glow below the band
        ],
        composite: { hiddenRatio: [0.0405, 0.042], partialRatio: [0.0185, 0.0205], exactSceneRatio: [0.823, 0.827] },
      },
      {
        t: 0.5,
        label: "typing on: the middle of the word flashes white letter by letter",
        coverage: { opaqueRatio: [0.1345, 0.143], translucentRatio: [0.235, 0.25] },
        probes: [
          { x: 160, y: 90, alpha: [250, 255] }, // freshly typed white letter
          { x: 160, y: 98, alpha: [33, 43] }, // band glow
        ],
        composite: { partialRatio: [0.077, 0.081], exactSceneRatio: [0.801, 0.805] },
      },
      {
        t: 0.65,
        label: "typed: all 13 letters are on the ribbon, the shine starts",
        coverage: { opaqueRatio: [0.1345, 0.143], translucentRatio: [0.235, 0.25] },
        probes: [{ x: 160, y: 90, alpha: [250, 255] }],
      },
      {
        t: 0.9,
        label: "the gold seal drops in from above the band's right end",
        coverage: { opaqueRatio: [0.159, 0.169], translucentRatio: [0.243, 0.254] },
        probes: [
          { x: 220, y: 90, alpha: [250, 255] }, // seal face over the band's right end
          { x: 224, y: 94, alpha: [250, 255] }, // seal centre
          { x: 216, y: 78, alpha: [250, 255] }, // falling seal/star above
        ],
        composite: { hiddenRatio: [0.052, 0.054], partialRatio: [0.079, 0.083] },
      },
      {
        t: QC_STAMP,
        label: "stamp: the seal flashes white as it hits",
        coverage: { opaqueRatio: [0.1385, 0.1475], translucentRatio: [0.245, 0.256] },
        probes: [
          { x: 224, y: 94, alpha: [250, 255] }, // white stamp flash
          { x: 220, y: 90, alpha: [250, 255] }, // white seal face
          { x: 210, y: 90, alpha: [250, 255] }, // band red beside the seal
        ],
        composite: { hiddenRatio: [0.046, 0.048] },
      },
      {
        t: 1.0,
        label: "stamp settles: white flash + expanding ring over the seal",
        coverage: { opaqueRatio: [0.1435, 0.153], translucentRatio: [0.32, 0.335] },
        probes: [
          { x: 224, y: 94, alpha: [250, 255] },
          { x: 216, y: 78, alpha: [250, 255] }, // shock ring
          { x: 210, y: 90, alpha: [250, 255] },
        ],
        composite: { hiddenRatio: [0.047, 0.049], partialRatio: [0.105, 0.109], exactSceneRatio: [0.771, 0.775] },
      },
      {
        t: 1.12,
        label: "the check mark ticks on inside the seal",
        coverage: { opaqueRatio: [0.148, 0.153], translucentRatio: [0.278, 0.283] },
        probes: [
          { x: 219, y: 94, alpha: [250, 255] }, // white check stroke
          { x: 222, y: 97, alpha: [250, 255] }, // white check elbow
        ],
      },
      {
        t: 1.9,
        label: "hold: banner + typed text + stamped, ticked seal sit on the screen",
        coverage: { opaqueRatio: [0.14, 0.149], translucentRatio: [0.27, 0.282] },
        probes: [
          { x: 160, y: 90, alpha: [250, 255] }, // text
          { x: 224, y: 94, alpha: [250, 255] }, // seal face
          { x: 219, y: 94, alpha: [250, 255] }, // check
        ],
        composite: { hiddenRatio: [0.046, 0.048], partialRatio: [0.088, 0.092] },
      },
      {
        t: QC_POPSEAL,
        label: "the seal pops off the ribbon",
        coverage: { opaqueRatio: [0.14, 0.149] },
        probes: [{ x: 160, y: 90, alpha: [250, 255] }],
      },
      {
        t: 2.1,
        label: "rolling away: the band shrinks back towards the middle",
        coverage: { opaqueRatio: [0.116, 0.124], translucentRatio: [0.269, 0.28] },
        probes: [
          { x: 95, y: 90, alpha: [250, 255] }, // left rolled end riding inwards
          { x: 224, y: 94, alpha: [250, 255] }, // popped-seal sparks
        ],
        composite: { hiddenRatio: [0.038, 0.04], partialRatio: [0.087, 0.091] },
      },
      {
        t: 2.2,
        label: "nearly rolled up: only the middle of the ribbon is left",
        coverage: { opaqueRatio: [0.104, 0.112], translucentRatio: [0.061, 0.069] },
        probes: [
          { x: 100, y: 90, alpha: [250, 255] }, // band edge
          { x: 95, y: 90, alpha: [0, 0] }, // the old left end is gone
          { x: 224, y: 94, alpha: [5, 12] }, // seal sparks fading
        ],
        composite: { hiddenRatio: [0.0345, 0.036], partialRatio: [0.0205, 0.022] },
      },
      {
        t: QC_ROLL_END,
        label: "ribbon gone; only the last spark of the seal is left",
        coverage: { opaqueRatio: [0, 0], translucentRatio: [0, 0.0004] },
        composite: { exactSceneRatio: [0.998, 1] },
      },
      {
        t: QC_D,
        label: "end: overlay cleared, the scene is untouched again",
        coverage: { opaqueRatio: [0, 0], translucentRatio: [0, 0] },
        composite: { exactSceneRatio: [0.9999, 1] },
      },
    ],
    assertExtra(h, env) {
      const placement = env.compat.overlayAnchorFor(env.caseDef.meta, env.caseDef.anchor);
      h.check(placement.x === 58 && placement.y === 44 && placement.width === 204 && placement.height === 92, "quest-complete: native 204x92 canvas centered at design (58,44)");

      // The ribbon unrolls from the middle outwards.
      const pixel = (t, x, y) => env.compat.probe(env.render(t).bundle.placed, x, y);
      h.check(pixel(0.1, 160, 90).a >= 250 && pixel(0.1, 100, 90).a === 0 && pixel(0.2, 100, 90).a >= 250, "quest-complete: the ribbon unrolls from the middle outwards (centre painted at 0.1s, left end only from 0.2s)");

      // The letters type on: the text crop changes from a few glyphs to the full word.
      const textRect = [140, 84, 180, 98];
      const textHash = (t) => env.hashBuffer(designCropBytes(env.render(t).bundle.placed, textRect));
      h.check(textHash(0.32) !== textHash(0.5) && textHash(0.5) !== textHash(0.65), "quest-complete: QUEST COMPLETE types on letter by letter (three distinct text crops at 0.32/0.5/0.65s)");
      const bandRect = [93, 82, 227, 98];
      const bandWhite = (t) => countPlacedPixels(env, t, bandRect, isWhite);
      h.check(bandWhite(0.65) > bandWhite(0.32) + 80, `quest-complete: typing pops white letters on the band (${bandWhite(0.32)} white px at 0.32s -> ${bandWhite(0.65)} at 0.65s)`);

      // The gold seal drops in at STAMP and the check mark ticks on afterwards.
      const sealBefore = pixel(0.65, 220, 90);
      const sealDropped = pixel(0.9, 220, 90);
      h.check(sealBefore.r < 200 && sealBefore.g < 80 && sealBefore.b < 80 && sealDropped.r >= 240 && sealDropped.g >= 240 && sealDropped.b >= 90, `quest-complete: the gold seal drops onto the band's right end at STAMP (band red ${sealBefore.r},${sealBefore.g},${sealBefore.b} at 0.65s, seal face ${sealDropped.r},${sealDropped.g},${sealDropped.b} at 0.9s)`);
      const checkBefore = pixel(0.9, 219, 94);
      const checkAfter = pixel(1.3, 219, 94);
      h.check(!isWhite(checkBefore) && isWhite(checkAfter), `quest-complete: the check mark ticks on inside the seal (no white at (219,94) at 0.9s, white check stroke at 1.3s)`);

      // The ribbon rolls back up and disappears.
      const bandAt19 = opaqueOverlayStats(env.render(1.9).overlay).count;
      const bandAt22 = opaqueOverlayStats(env.render(2.2).overlay).count;
      h.check(bandAt22 < bandAt19 - 400 && pixel(2.2, 95, 90).a === 0, `quest-complete: the ribbon rolls back up (${bandAt19} opaque px at 1.9s -> ${bandAt22} at 2.2s, the old left end is empty)`);
      const gone = env.render(2.6).bundle.alpha;
      h.check(gone.opaque + gone.translucent === 0, "quest-complete: overlay is fully cleared at the effect duration 2.6s");

      // Native-size screen composite: untouched scene outside the 204x92 rect.
      const composited = env.render(0.5).bundle.composited;
      for (const [x, y] of [[160, 30], [30, 90], [290, 90], [160, 150]]) {
        const actual = env.compat.probe(composited, x, y);
        const scene = env.compat.probe(env.scene.image, x, y);
        h.check(actual.r === scene.r && actual.g === scene.g && actual.b === scene.b, `quest-complete: the oblique scene is byte-identical at design (${x},${y}) outside the native canvas`);
      }
    },
  }),
];