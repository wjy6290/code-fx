// Deterministically generated replacement assets for two upstream examples whose original third-party art has no
// verifiable redistribution licence in the fixed checkout. The replacement bytes are produced by this repository
// (CC0-1.0); only the generated preview frames are published, never the upstream original art.
//
// Used by bake-ogl-media.mjs (Google Poly goat model, BerserKitty water texture) and bake-proton-media.mjs
// (Firefox/Safari/Chrome icons). The effect/example logic is unchanged; the served asset overrides are recorded in
// each media index's generation/assetCredits and in NOTICE.md.

import { encodeStripPng } from "./bake-browser-media.mjs";

const utf8 = (value) => Buffer.from(value, "utf8");

/** Blue/cyan procedural water texture (256×256), deterministic and copyright-free. */
function waterTexturePng() {
  const width = 256;
  const height = 256;
  const rgba = Buffer.alloc(width * height * 4);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const u = (x / width) * Math.PI * 2;
      const v = (y / height) * Math.PI * 2;
      const wave = Math.sin(u * 3 + Math.sin(v * 2) * 1.4) * 0.5 + Math.sin(v * 5 + u * 1.1) * 0.5;
      const ripple = Math.sin((u + v) * 6.0) * 0.15;
      const value = Math.max(0, Math.min(1, 0.55 + wave * 0.22 + ripple));
      const i = (y * width + x) * 4;
      rgba[i] = Math.round(20 + value * 40);
      rgba[i + 1] = Math.round(95 + value * 120);
      rgba[i + 2] = Math.round(150 + value * 95);
      rgba[i + 3] = 255;
    }
  }
  return encodeStripPng(width, height, [rgba]).buffer;
}

/** Neutral 100×100 icon discs with a distinct inner glyph; replaces browser-logo bitmaps in Proton's demo. */
function iconPng(index) {
  const size = 100;
  const rgba = Buffer.alloc(size * size * 4);
  const palettes = [
    [235, 92, 52], // generated shape 0
    [62, 145, 219], // generated shape 1
    [235, 196, 72], // generated shape 2
  ];
  const [r, g, b] = palettes[index % palettes.length];
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const dx = x - 50;
      const dy = y - 50;
      const dist = Math.sqrt(dx * dx + dy * dy);
      const i = (y * size + x) * 4;
      let on = dist <= 42;
      if (index === 0) on = on && !(Math.abs(dy) < 6 && dist < 40); // ring
      else if (index === 1) on = on && !(Math.abs(dx) < 7 || Math.abs(dy) < 7); // cross gap
      else if (index === 2) on = on && (Math.abs(dx) < 8 || Math.abs(dy) < 8 || dist < 16); // plus
      if (on) {
        rgba[i] = r;
        rgba[i + 1] = g;
        rgba[i + 2] = b;
        rgba[i + 3] = 255;
      } else {
        rgba[i + 3] = 0;
      }
    }
  }
  return encodeStripPng(size, size, [rgba]).buffer;
}

/** UV sphere as OGL JSON geometry: position/normal/uv triangle soup, replacing the Google Poly goat mesh. */
function sphereJson() {
  const segments = 32;
  const rings = 16;
  const position = [];
  const normal = [];
  const uv = [];
  const vertex = (i, j) => {
    const theta = (j / rings) * Math.PI;
    const phi = (i / segments) * Math.PI * 2;
    const x = Math.sin(theta) * Math.cos(phi);
    const y = Math.cos(theta);
    const z = Math.sin(theta) * Math.sin(phi);
    position.push(x, y, z);
    normal.push(x, y, z);
    uv.push(i / segments, j / rings);
  };
  for (let j = 0; j < rings; j++) {
    for (let i = 0; i < segments; i++) {
      vertex(i, j);
      vertex(i + 1, j);
      vertex(i, j + 1);
      vertex(i + 1, j);
      vertex(i + 1, j + 1);
      vertex(i, j + 1);
    }
  }
  return utf8(JSON.stringify({ position, normal, uv }));
}

/** Procedural forest-night background (400×224) replacing the untraceable fireflies forest photo. */
function forestBackgroundPng() {
  const width = 400;
  const height = 224;
  const rgba = Buffer.alloc(width * height * 4);
  for (let y = 0; y < height; y++) {
    const depth = y / height;
    for (let x = 0; x < width; x++) {
      const i = (y * width + x) * 4;
      const tree = Math.sin(x * 0.11 + Math.sin(y * 0.07) * 2.2) * 0.5 + Math.sin(x * 0.37) * 0.5;
      const trunk = Math.max(0, tree) * Math.max(0, 1 - depth * 1.1);
      const r = Math.round(8 + trunk * 38 + depth * 12);
      const g = Math.round(18 + trunk * 78 + depth * 16);
      const b = Math.round(16 + trunk * 30 + depth * 24);
      rgba[i] = r;
      rgba[i + 1] = g;
      rgba[i + 2] = b;
      rgba[i + 3] = 255;
    }
  }
  return encodeStripPng(width, height, [rgba]).buffer;
}

const WATER = waterTexturePng();
const SPHERE = sphereJson();
const ICON0 = iconPng(0);
const ICON1 = iconPng(1);
const ICON2 = iconPng(2);
const FOREST = forestBackgroundPng();

export const OGL_ASSET_OVERRIDES = Object.freeze({
  "examples/assets/goat.json": { type: "application/json; charset=utf-8", body: SPHERE },
  "examples/assets/water.jpg": { type: "image/png", body: WATER },
});

export const OGL_REPLACEMENT_CREDITS = Object.freeze([
  {
    title: "Generated UV-sphere mesh (replaces Google Poly goat model)",
    creator: "code-fx generated replacement",
    sourceUrl: "gallery/tools/generated-assets.mjs",
    license: "CC0-1.0",
    usedIn: "wireframe-shader",
    basis: "固定版本 wireframe-shader 的原模型仅标注 “Model by Google Poly”，没有作者/具体许可文件，无法确认再分发依据；用本仓库生成的 UV 球体网格替换，特效逻辑/相机/线框着色不变。原模型未发布。",
    replacedOriginal: "examples/assets/goat.json (Google Poly, author/licence not stated)",
  },
  {
    title: "Generated water texture (replaces BerserKitty water.jpg)",
    creator: "code-fx generated replacement",
    sourceUrl: "gallery/tools/generated-assets.mjs",
    license: "CC0-1.0",
    usedIn: "mouse-flowmap",
    basis: "固定版本 mouse-flowmap 仅链接 DeviantArt 作者页，没有可再分发的明确许可；用本仓库生成的蓝青色水纹 PNG 替换，Flowmap/流场特效逻辑不变。原图未发布。",
    replacedOriginal: "examples/assets/water.jpg (BerserKitty / DeviantArt, no licence stated)",
  },
]);

export const PROTON_ASSET_OVERRIDES = Object.freeze({
  "example/emitter/destroy/image/fox.png": { type: "image/png", body: ICON0 },
  "example/emitter/destroy/image/safari.png": { type: "image/png", body: ICON1 },
  "example/emitter/destroy/image/chrome.png": { type: "image/png", body: ICON2 },
  "example/behaviour/repulsion/image/bg.jpg": { type: "image/png", body: FOREST },
});

export const PROTON_REPLACEMENT_CREDITS = Object.freeze([
  {
    title: "Generated browser-icon discs (replace Firefox/Safari/Chrome logos)",
    creator: "code-fx generated replacement",
    sourceUrl: "gallery/tools/generated-assets.mjs",
    license: "CC0-1.0",
    usedIn: "testDestroy",
    basis: "固定版本 testDestroy 使用 Firefox/Safari/Chrome 浏览器图标图片，仓库没有图标许可或商标授权；用本仓库生成的三个中性圆盘图标替换，Proton ImageEmitter 的粒子/销毁逻辑不变。原图标未发布。",
    replacedOriginal: "example/emitter/destroy/image/{fox,safari,chrome}.png (browser logos, no licence)",
  },
  {
    title: "Generated forest-night background (replaces fireflies bg.jpg)",
    creator: "code-fx generated replacement",
    sourceUrl: "gallery/tools/generated-assets.mjs",
    license: "CC0-1.0",
    usedIn: "fireflies",
    basis: "固定版本 fireflies 示例加载 image/bg.jpg 林地照片，仓库没有作者/来源/许可记录，无法确认再分发依据；用本仓库生成的林地夜景 PNG 替换，fireflies 粒子/鼠标交互逻辑不变。原照片未发布。",
    replacedOriginal: "example/behaviour/repulsion/image/bg.jpg (untraceable forest photo)",
  },
]);