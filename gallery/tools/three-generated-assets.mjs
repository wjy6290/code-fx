// three.js 画廊离线烘焙用的**生成替换素材**与**固定第三方模块**元数据（CC0 / 只读 vendor）。
//
// 背景：固定版本 three.js 检出里有几个示例引用了第三方素材，但检出内没有作者/来源/许可声明，
// 无法确认可以再分发；本仓库只发布预渲染帧条，不复制上游原素材。为了让这些示例仍能出帧，本模块
// 用确定性算法在内存里生成替代纹理/模型（本仓库原创，CC0-1.0），烘焙时由
// gallery/tools/bake-three-media.mjs 的本地 node:http 服务器按 URL 精确覆写响应体；示例的
// ClearPass/TexturePass/CubeTexturePass、动态点云、GodraysPass 等逻辑保持不变。原始素材未发布。
//
// 另外，three.js examples 的 webgl_postprocessing_godrays 通过 import map 从 jsDelivr CDN 引入
// postprocessing / three-good-godrays 两个 npm 包；这里记录固定到 gallery/vendor 的本地副本
// （版本、许可全文、SHA256）与 import map 的 CDN→本地路径改写规则，烘焙全程不联网。
//
// 生成物全部由本文件内的纯函数产出（固定 seed、无 Math.random、无时区/时间依赖），因此同一份
// 代码重复生成字节一致；--check 会重新生成并比对 SHA256。

import { createHash } from "node:crypto";

import { encodeStripPng } from "./native-media-strip.mjs";

const sha256 = (buf) => createHash("sha256").update(buf).digest("hex");
const utf8 = (text) => Buffer.from(text, "utf8");

// ---- 固定第三方模块（gallery/vendor） -------------------------------------

/** 本地 vendor 根目录（相对仓库根）。 */
export const VENDOR_ROOT_REL = "gallery/vendor";

/**
 * 固定到本地的第三方 ESM 模块。`files` 里的 SHA256 是完整性基准：bake/--check/test 都会重算比对。
 * 这些文件字节与 npm 发布物一致（未重新打包），LICENSE 全文随包保留（Zlib 允许再分发，需保留声明）。
 */
export const VENDOR_PACKAGES = Object.freeze([
  {
    id: "postprocessing",
    name: "postprocessing",
    version: "6.39.1",
    repo: "https://github.com/pmndrs/postprocessing",
    license: "Zlib",
    licenseFile: "gallery/vendor/postprocessing-6.39.1/LICENSE.md",
    packageFile: "gallery/vendor/postprocessing-6.39.1/package.json",
    readmeFile: "gallery/vendor/postprocessing-6.39.1/README.md",
    licenseTextIncludes: ["Permission is granted to anyone to use this software", "The origin of this software must not be misrepresented"],
    moduleSpecifier: "postprocessing",
    cdnUrl: "https://cdn.jsdelivr.net/npm/postprocessing@6.39.1/build/index.js",
    localUrl: "/vendor/postprocessing-6.39.1/build/index.js",
    entryFile: "gallery/vendor/postprocessing-6.39.1/build/index.js",
    files: [
      { path: "gallery/vendor/postprocessing-6.39.1/build/index.js", bytes: 633319, sha256: "e60a269a663f9cf4dcf8848a6571782dd9494ca7e84d6331c987cb4a984b3f9d" },
      { path: "gallery/vendor/postprocessing-6.39.1/LICENSE.md", bytes: 858, sha256: "b7650918449bd5fb011ce30ce0e5bcda27aa9639db1fb3aef8c67c32945237f2" },
      { path: "gallery/vendor/postprocessing-6.39.1/package.json", bytes: 3405, sha256: "38bfcd18bec61df67f4e6571e3566811e3de1bd41e6a77295416a8c938ae68c3" },
    ],
  },
  {
    id: "three-good-godrays",
    name: "three-good-godrays",
    version: "0.12.0",
    repo: "https://github.com/ameobea/three-good-godrays",
    license: "Zlib",
    licenseFile: "gallery/vendor/three-good-godrays-0.12.0/LICENSE",
    packageFile: "gallery/vendor/three-good-godrays-0.12.0/package.json",
    readmeFile: "gallery/vendor/three-good-godrays-0.12.0/README.md",
    licenseTextIncludes: ["Permission is granted to anyone to use this software", "Adapted from original code"],
    moduleSpecifier: "goodrays",
    cdnUrl: "https://cdn.jsdelivr.net/npm/three-good-godrays@0.12.0/build/three-good-godrays.esm.js",
    localUrl: "/vendor/three-good-godrays-0.12.0/build/three-good-godrays.esm.js",
    entryFile: "gallery/vendor/three-good-godrays-0.12.0/build/three-good-godrays.esm.js",
    files: [
      { path: "gallery/vendor/three-good-godrays-0.12.0/build/three-good-godrays.esm.js", bytes: 39081, sha256: "610536cdfbf7ecf60953f8d2c76559104c0e45fe052ee5f4e635dc78d4bc1ab7" },
      { path: "gallery/vendor/three-good-godrays-0.12.0/LICENSE", bytes: 955, sha256: "0bd2424efc74db216c49ac37cde475856a36a9e0911762cc41b6bf238340de40" },
      { path: "gallery/vendor/three-good-godrays-0.12.0/package.json", bytes: 2271, sha256: "1aae17c3951072ddf7f432a7afbb39d14fa501aa442240ae96aea3426197e5ad" },
    ],
  },
]);

/**
 * 示例 import map 里 jsDelivr URL → 本地 /vendor 路径的改写规则（按示例 sourceId 分组）。
 * 改写发生在烘焙服务器的 HTML 响应里；页面实际 import map 会在加载后从页面读回并记录为证据。
 */
export const IMPORT_MAP_REWRITES = Object.freeze({
  webgl_postprocessing_godrays: Object.freeze([
    Object.freeze({
      module: "postprocessing",
      from: "https://cdn.jsdelivr.net/npm/postprocessing@6.39.1/build/index.js",
      to: "/vendor/postprocessing-6.39.1/build/index.js",
      vendorId: "postprocessing",
    }),
    Object.freeze({
      module: "goodrays",
      from: "https://cdn.jsdelivr.net/npm/three-good-godrays@0.12.0/build/three-good-godrays.esm.js",
      to: "/vendor/three-good-godrays-0.12.0/build/three-good-godrays.esm.js",
      vendorId: "three-good-godrays",
    }),
  ]),
});

// ---- 确定性伪随机 / 噪声 -------------------------------------------------

function hash2(x, y) {
  let h = Math.imul(x | 0, 374761393) ^ Math.imul(y | 0, 668265263);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

const smooth = (t) => t * t * (3 - 2 * t);

/** 值噪声（双线性平滑），坐标/返回值都确定性。 */
function valueNoise(x, y) {
  const xi = Math.floor(x);
  const yi = Math.floor(y);
  const xf = x - xi;
  const yf = y - yi;
  const a = hash2(xi, yi);
  const b = hash2(xi + 1, yi);
  const c = hash2(xi, yi + 1);
  const d = hash2(xi + 1, yi + 1);
  const u = smooth(xf);
  const v = smooth(yf);
  return a * (1 - u) * (1 - v) + b * u * (1 - v) + c * (1 - u) * v + d * u * v;
}

function clamp01(value) {
  return value < 0 ? 0 : value > 1 ? 1 : value;
}

function smoothstep(edge0, edge1, value) {
  const t = clamp01((value - edge0) / (edge1 - edge0));
  return t * t * (3 - 2 * t);
}

function encodeRgb(texture) {
  return encodeStripPng([texture.rgb], texture.width, texture.height).bytes;
}

// ---- 1. 木地板纹理（替换 examples/textures/hardwood2_diffuse.jpg） --------

/** 512×512 木地板：确定性的横向木纹 + 板缝 + 木节，暖棕色。 */
function hardwoodTexture() {
  const width = 512;
  const height = 512;
  const rgb = Buffer.alloc(width * height * 3);
  const planks = 8;
  const plankHeight = height / planks;
  for (let y = 0; y < height; y++) {
    const plank = Math.floor(y / plankHeight);
    const localY = y - plank * plankHeight;
    const plankOffset = (plank * 137) % width;
    const seam = localY < 1.5 || localY > plankHeight - 2.5 ? 0.55 : 1;
    const plankTint = 0.92 + 0.16 * hash2(plank, 7);
    for (let x = 0; x < width; x++) {
      const u = (x + plankOffset) % width;
      const grain = Math.sin(u * 0.075 + Math.sin((localY / plankHeight) * 5.2 + plank) * 1.6) * 0.5 + 0.5;
      const rings = Math.sin(u * 0.018 + plank * 2.3) * 0.5 + 0.5;
      const noise = valueNoise(u * 0.06, localY * 0.18 + plank * 9.1) * 0.5 + valueNoise(u * 0.25, localY * 0.6) * 0.5;
      // 木节：每块板固定位置放 1 个，确定性伪随机
      const knotX = (hash2(plank, 31) * width + plankOffset) % width;
      const knotY = plankHeight * (0.25 + 0.5 * hash2(plank, 41));
      const knotD = Math.hypot(u - knotX, (localY - knotY) * 1.8);
      const knot = knotD < 14 ? (14 - knotD) / 14 : 0;
      const value = clamp01(0.5 + grain * 0.18 + rings * 0.1 + (noise - 0.5) * 0.25 - knot * 0.35);
      const shade = value * seam * plankTint;
      const i = (y * width + x) * 3;
      rgb[i] = Math.round(clamp01(0.42 + shade * 0.42) * 255);
      rgb[i + 1] = Math.round(clamp01(0.2 + shade * 0.32) * 255);
      rgb[i + 2] = Math.round(clamp01(0.08 + shade * 0.2) * 255);
    }
  }
  return { width, height, rgb };
}

// ---- 2. Pisa 式庭院 cube map（替换 examples/textures/cube/pisa/*.png） ----

/** 256×256 的 6 面立方体环境：上方天空、下方石地、侧面是带拱廊/柱子的暖色庭院。 */
function pisaCubeFaces() {
  const size = 256;
  const faces = ["px", "nx", "py", "ny", "pz", "nz"];
  const out = {};
  for (let faceIndex = 0; faceIndex < faces.length; faceIndex++) {
    const face = faces[faceIndex];
    const rgb = Buffer.alloc(size * size * 3);
    for (let y = 0; y < size; y++) {
      const v = y / (size - 1); // 0 = 上边缘
      for (let x = 0; x < size; x++) {
        const u = x / (size - 1);
        let r;
        let g;
        let b;
        if (face === "py") {
          // 天顶：偏蓝晴空 + 柔和太阳光晕 + 极低频云层（平滑梯度，PNG 压缩友好）
          const sun = Math.hypot(u - 0.68, v - 0.32);
          const glow = 1 - smoothstep(0.1, 0.42, sun);
          const cloud = valueNoise(u * 3.5 + faceIndex * 7.3, v * 3.5) * 6;
          r = 118 + v * 58 + glow * 96 + cloud;
          g = 152 + v * 52 + glow * 82 + cloud;
          b = 206 + v * 24 + glow * 52 + cloud * 0.6;
        } else if (face === "ny") {
          // 地面：浅灰石板（低频明暗 + 柔和网格）
          const tiles = Math.sin(u * Math.PI * 12 + 0.5) * Math.sin(v * Math.PI * 12 + 0.5);
          const shade = 1 + tiles * 0.035;
          r = (148 + valueNoise(u * 4, v * 4) * 10 + tiles * 5) * shade;
          g = (144 + valueNoise(u * 4, v * 4 + 3.1) * 9 + tiles * 4) * shade;
          b = (136 + valueNoise(u * 4, v * 4 + 6.2) * 8 + tiles * 3) * shade;
        } else {
          // 侧面：上方平滑天空 → 中段柔和的暖色拱廊 → 下段石板地面（全部低频，避免高频噪点）
          const horizon = 0.56;
          const arch = Math.sin(((v - horizon + 0.18) / 0.36) * Math.PI);
          if (v < horizon - 0.12) {
            const t = smoothstep(0, 1, (v + 0.12) / (horizon - 0.12));
            r = 132 + t * 62;
            g = 168 + t * 42;
            b = 212 + t * 18;
          } else if (v < horizon + 0.24) {
            const column = Math.sin((u * 18 + faceIndex * 0.37) * Math.PI * 2) * 0.5 + 0.5;
            const shade = 0.72 + 0.18 * column + 0.1 * arch;
            r = clamp01(0.64 + 0.26 * shade) * 255;
            g = clamp01(0.5 + 0.22 * shade) * 255;
            b = clamp01(0.36 + 0.16 * shade) * 255;
          } else {
            const t = smoothstep(0, 1, (v - horizon - 0.24) / (1 - horizon - 0.24));
            const tiles = Math.sin((u * 12 + t * 4) * Math.PI) * 0.5 + 0.5;
            r = 138 + t * 18 + tiles * 5;
            g = 132 + t * 16 + tiles * 5;
            b = 122 + t * 14 + tiles * 4;
          }
        }
        const i = (y * size + x) * 3;
        rgb[i] = Math.max(0, Math.min(255, Math.round(r)));
        rgb[i + 1] = Math.max(0, Math.min(255, Math.round(g)));
        rgb[i + 2] = Math.max(0, Math.min(255, Math.round(b)));
      }
    }
    out[face] = encodeRgb({ width: size, height: size, rgb });
  }
  return out;
}

// ---- 3. Godrays 演示模型（替换 examples/models/gltf/godrays_demo.glb） ----

/** 把若干轴对齐盒子合并进 positions/normals/indices（每个面独立法线）。 */
function pushBox(boxes, center, size) {
  const [cx, cy, cz] = center;
  const [sx, sy, sz] = size;
  const hx = sx / 2;
  const hy = sy / 2;
  const hz = sz / 2;
  const faces = [
    { normal: [0, 0, 1], corners: [[-hx, -hy, hz], [hx, -hy, hz], [hx, hy, hz], [-hx, hy, hz]] },
    { normal: [0, 0, -1], corners: [[hx, -hy, -hz], [-hx, -hy, -hz], [-hx, hy, -hz], [hx, hy, -hz]] },
    { normal: [1, 0, 0], corners: [[hx, -hy, hz], [hx, -hy, -hz], [hx, hy, -hz], [hx, hy, hz]] },
    { normal: [-1, 0, 0], corners: [[-hx, -hy, -hz], [-hx, -hy, hz], [-hx, hy, hz], [-hx, hy, -hz]] },
    { normal: [0, 1, 0], corners: [[-hx, hy, hz], [hx, hy, hz], [hx, hy, -hz], [-hx, hy, -hz]] },
    { normal: [0, -1, 0], corners: [[-hx, -hy, -hz], [hx, -hy, -hz], [hx, -hy, hz], [-hx, -hy, hz]] },
  ];
  for (const face of faces) {
    const base = boxes.positions.length / 3;
    for (const corner of face.corners) {
      boxes.positions.push(cx + corner[0], cy + corner[1], cz + corner[2]);
      boxes.normals.push(...face.normal);
    }
    boxes.indices.push(base, base + 1, base + 2, base, base + 2, base + 3);
  }
}

/** 生成 GLB（glTF 2.0 二进制）：场景里两个节点，名字分别叫 concrete（带 2×2 开孔的大墙）和 base（地面）。 */
function godraysGlb() {
  const concreteBuilder = { positions: [], normals: [], indices: [] };
  // 相机在 (-175,50,0) 看向原点，点光源在 (0,50,0)。把 occluder 放在相机与光源之间（x = -80），
  // 墙面上留 2×2 的方形开孔：光线从孔洞穿过，GodraysPass 的 raymarch 就能得到类似官方示例的光斑。
  const wallX = -80;
  const band = (y0, y1, z0, z1) => pushBox(concreteBuilder, [wallX, (y0 + y1) / 2, (z0 + z1) / 2], [4, y1 - y0, z1 - z0]);
  band(-20, 5, -170, 170); // 下横带
  band(35, 40, -170, 170); // 两排孔之间
  band(70, 160, -170, 170); // 上横带
  for (const [row0, row1] of [[5, 35], [40, 70]]) {
    band(row0, row1, -170, -80); // 左边
    band(row0, row1, -30, 30); // 中柱
    band(row0, row1, 80, 170); // 右边
  }
  const baseBuilder = { positions: [], normals: [], indices: [] };
  // 地面：400×400、顶面在 y = 1（对应原示例 base 的 200×1×200 缩放网格，尺寸相近但几何由本仓库生成）。
  pushBox(baseBuilder, [0, -7.5, 0], [400, 17, 400]);
  // 中央低台，给地面一点层次
  pushBox(baseBuilder, [0, 3, 0], [120, 4, 120]);

  const meshes = [
    { name: "concrete", geometry: concreteBuilder },
    { name: "base", geometry: baseBuilder },
  ];

  const binParts = [];
  let binLength = 0;
  const bufferViews = [];
  const accessors = [];
  const pushView = (buf) => {
    const pad = (4 - (binLength % 4)) % 4;
    if (pad) {
      binParts.push(Buffer.alloc(pad));
      binLength += pad;
    }
    const offset = binLength;
    binParts.push(buf);
    binLength += buf.length;
    bufferViews.push({ buffer: 0, byteOffset: offset, byteLength: buf.length });
    return bufferViews.length - 1;
  };

  const meshJson = [];
  for (const mesh of meshes) {
    const position = Float32Array.from(mesh.geometry.positions);
    const normal = Float32Array.from(mesh.geometry.normals);
    const index = Uint16Array.from(mesh.geometry.indices);
    const min = [Infinity, Infinity, Infinity];
    const max = [-Infinity, -Infinity, -Infinity];
    for (let i = 0; i < position.length; i += 3) {
      for (let c = 0; c < 3; c++) {
        if (position[i + c] < min[c]) min[c] = position[i + c];
        if (position[i + c] > max[c]) max[c] = position[i + c];
      }
    }
    const positionView = pushView(Buffer.from(position.buffer, position.byteOffset, position.byteLength));
    const normalView = pushView(Buffer.from(normal.buffer, normal.byteOffset, normal.byteLength));
    const indexView = pushView(Buffer.from(index.buffer, index.byteOffset, index.byteLength));
    const positionAccessor = accessors.length;
    accessors.push({ bufferView: positionView, componentType: 5126, count: position.length / 3, type: "VEC3", min, max });
    const normalAccessor = accessors.length;
    accessors.push({ bufferView: normalView, componentType: 5126, count: normal.length / 3, type: "VEC3" });
    const indexAccessor = accessors.length;
    accessors.push({ bufferView: indexView, componentType: 5123, count: index.length, type: "SCALAR" });
    meshJson.push({
      name: mesh.name,
      primitives: [{ attributes: { POSITION: positionAccessor, NORMAL: normalAccessor }, indices: indexAccessor, material: 0 }],
    });
  }

  const bin = Buffer.concat(binParts);
  const json = {
    asset: { version: "2.0", generator: "code-fx gallery/tools/three-generated-assets.mjs (CC0-1.0)" },
    scene: 0,
    scenes: [{ name: "godrays_demo_generated", nodes: [0, 1] }],
    nodes: [
      { name: "concrete", mesh: 0 },
      { name: "base", mesh: 1 },
    ],
    meshes: meshJson,
    materials: [
      {
        name: "generated_stone",
        pbrMetallicRoughness: { baseColorFactor: [0.32, 0.31, 0.3, 1], metallicFactor: 0, roughnessFactor: 0.92 },
      },
    ],
    accessors,
    bufferViews,
    buffers: [{ byteLength: bin.length }],
  };

  let jsonBuffer = Buffer.from(JSON.stringify(json), "utf8");
  const jsonPad = (4 - (jsonBuffer.length % 4)) % 4;
  if (jsonPad) jsonBuffer = Buffer.concat([jsonBuffer, Buffer.alloc(jsonPad, 0x20)]);
  const binPad = (4 - (bin.length % 4)) % 4;
  const binPadded = binPad ? Buffer.concat([bin, Buffer.alloc(binPad, 0)]) : bin;

  const header = Buffer.alloc(12);
  header.writeUInt32LE(0x46546c67, 0); // "glTF"
  header.writeUInt32LE(2, 4);
  header.writeUInt32LE(12 + 8 + jsonBuffer.length + 8 + binPadded.length, 8);
  const jsonHeader = Buffer.alloc(8);
  jsonHeader.writeUInt32LE(jsonBuffer.length, 0);
  jsonHeader.writeUInt32LE(0x4e4f534a, 4); // "JSON"
  const binHeader = Buffer.alloc(8);
  binHeader.writeUInt32LE(binPadded.length, 0);
  binHeader.writeUInt32LE(0x004e4942, 4); // "BIN\\0"
  return Buffer.concat([header, jsonHeader, jsonBuffer, binHeader, binPadded]);
}

// ---- 4. 动态点云用的人形 OBJ（替换 male02.obj / female02.obj） -----------

/** 椭球体参数化网格：返回 {vertices:[[x,y,z]], faces:[[i,j,k]]}（顶点索引 0 基）。 */
function ellipsoidMesh(center, radii, { segments = 20, rings = 12 } = {}) {
  const [cx, cy, cz] = center;
  const [rx, ry, rz] = radii;
  const vertices = [];
  const ringStart = [];
  for (let j = 0; j <= rings; j++) {
    ringStart.push(vertices.length);
    const theta = (j / rings) * Math.PI;
    const sinTheta = Math.sin(theta);
    const cosTheta = Math.cos(theta);
    for (let i = 0; i < segments; i++) {
      const phi = (i / segments) * Math.PI * 2;
      vertices.push([cx + rx * sinTheta * Math.cos(phi), cy + ry * cosTheta, cz + rz * sinTheta * Math.sin(phi)]);
    }
  }
  const faces = [];
  const at = (j, i) => ringStart[j] + (i % segments);
  for (let j = 0; j < rings; j++) {
    for (let i = 0; i < segments; i++) {
      const a = at(j, i);
      const b = at(j + 1, i);
      const c = at(j + 1, i + 1);
      const d = at(j, i + 1);
      if (j === 0) faces.push([a, b, c]); // 顶极点行：单个三角形
      else if (j === rings - 1) faces.push([a, b, d]); // 底极点行：单个三角形
      else faces.push([a, b, c], [a, c, d]);
    }
  }
  return { vertices, faces };
}

/**
 * 生成一个由椭球拼成的简化人形 OBJ（不含贴图/材质引用；示例只用 position 做点云）。
 * variant "male" / "female" 的比例不同，保证两个替换模型是可区分的不同几何。
 */
function humanoidObj(variant) {
  const male = variant === "male";
  const parts = [];
  // 原示例模型是厘米级人形（male02 高 ~183、female02 高 ~168 单位），相机/克隆位置都按这个尺度布置；
  // 这里的比例参数以“米”为直觉单位书写，输出时放大 100 倍以保持原示例的画面构图。
  const SCALE = 100;
  const scaled = (value) => value * SCALE;
  const body = male
    ? { shoulder: 0.21, pelvis: 0.17, torso: [0.2, 0.27, 0.13], head: [0.105, 0.13, 0.115] }
    : { shoulder: 0.185, pelvis: 0.19, torso: [0.175, 0.255, 0.12], head: [0.1, 0.125, 0.11] };
  const add = (name, center, radii) => parts.push({ name, mesh: ellipsoidMesh(center.map(scaled), radii.map(scaled)) });

  add("head", [0, 1.64, 0], body.head);
  add("neck", [0, 1.5, 0], [0.055, 0.055, 0.055]);
  add("torso", [0, 1.26, 0], body.torso);
  add("pelvis", [0, 0.97, 0], [body.pelvis, 0.12, 0.115]);
  for (const side of [-1, 1]) {
    const tag = side > 0 ? "L" : "R";
    add(`upperArm${tag}`, [side * 0.29, 1.29, 0], [0.056, 0.17, 0.056]);
    add(`foreArm${tag}`, [side * 0.31, 0.97, 0.01], [0.046, 0.16, 0.046]);
    add(`thigh${tag}`, [side * 0.1, 0.63, 0], [0.085, 0.22, 0.085]);
    add(`calf${tag}`, [side * 0.1, 0.28, 0.01], [0.06, 0.2, 0.06]);
    add(`foot${tag}`, [side * 0.1, 0.045, 0.07], [0.055, 0.045, 0.13]);
  }
  if (!male) {
    // 女性：加一个长发/后脑体积，轮廓与 male 明显不同
    add("hair", [0, 1.62, -0.075], [0.12, 0.16, 0.15]);
  } else {
    // 男性：加肩部斜方肌体积
    add("shoulders", [0, 1.42, 0], [body.shoulder, 0.09, 0.11]);
  }

  const lines = [`# code-fx generated ${variant} humanoid replacement for three.js webgl_points_dynamic (CC0-1.0)`];
  let vertexOffset = 1; // OBJ 索引从 1 开始
  for (const part of parts) {
    lines.push(`o ${part.name}`);
    for (const [x, y, z] of part.mesh.vertices) lines.push(`v ${x.toFixed(5)} ${y.toFixed(5)} ${z.toFixed(5)}`);
    for (const [a, b, c] of part.mesh.faces) lines.push(`f ${a + vertexOffset} ${b + vertexOffset} ${c + vertexOffset}`);
    vertexOffset += part.mesh.vertices.length;
    lines.push("");
  }
  return utf8(lines.join("\n"));
}

// ---- 生成物清单 ----------------------------------------------------------

const HARDWOOD_PNG = encodeRgb(hardwoodTexture());
const PISA_FACES = pisaCubeFaces();
const GODRAYS_GLB = godraysGlb();
const MALE_OBJ = humanoidObj("male");
const FEMALE_OBJ = humanoidObj("female");

/** 记录一个内存覆写条目（bytes/sha256 在模块加载时算好）。 */
function replacementEntry(path, type, body, details) {
  return { path, type, body, bytes: body.length, sha256: sha256(body), ...details };
}

/**
 * 烘焙服务器的内存覆写表（URL 路径 → 响应体）。`usedIn` 是预期会请求该路径的示例；
 * bake 会核对“预期覆写是否真的被页面请求”，避免把未替换的原素材烘进帧条。
 */
export const REPLACEMENT_ASSETS = Object.freeze([
  replacementEntry("/examples/textures/hardwood2_diffuse.jpg", "image/png", HARDWOOD_PNG, {
    replacement: "generated hardwood plank texture 512×512 (CC0-1.0)",
    replacedOriginal: "examples/textures/hardwood2_diffuse.jpg",
    usedIn: ["webgl_postprocessing_backgrounds"],
    creditTitle: "Generated hardwood plank texture",
  }),
  ...["px", "nx", "py", "ny", "pz", "nz"].map((face) =>
    replacementEntry(`/examples/textures/cube/pisa/${face}.png`, "image/png", PISA_FACES[face], {
      replacement: `generated courtyard cube-map face "${face}" 256×256 (CC0-1.0)`,
      replacedOriginal: `examples/textures/cube/pisa/${face}.png`,
      usedIn: ["webgl_postprocessing_backgrounds"],
      creditTitle: `Generated courtyard cube map face ${face}`,
    })
  ),
  replacementEntry("/examples/models/gltf/godrays_demo.glb", "model/gltf-binary", GODRAYS_GLB, {
    replacement: 'generated glTF 2.0 GLB: occluder wall with a 2×2 opening grid named "concrete" + 400×400 ground slab named "base" (CC0-1.0)',
    replacedOriginal: "examples/models/gltf/godrays_demo.glb",
    usedIn: ["webgl_postprocessing_godrays"],
    creditTitle: "Generated godrays demo scene (glTF 2.0)",
  }),
  replacementEntry("/examples/models/obj/male02/male02.obj", "text/plain; charset=utf-8", MALE_OBJ, {
    replacement: "generated male humanoid OBJ (ellipsoid parts, CC0-1.0)",
    replacedOriginal: "examples/models/obj/male02/male02.obj",
    usedIn: ["webgl_points_dynamic"],
    creditTitle: "Generated male humanoid mesh",
  }),
  replacementEntry("/examples/models/obj/female02/female02.obj", "text/plain; charset=utf-8", FEMALE_OBJ, {
    replacement: "generated female humanoid OBJ (ellipsoid parts incl. hair volume, CC0-1.0)",
    replacedOriginal: "examples/models/obj/female02/female02.obj",
    usedIn: ["webgl_points_dynamic"],
    creditTitle: "Generated female humanoid mesh",
  }),
]);

/** sourceId → 该示例在烘焙时必须被请求的替换素材路径列表。 */
export const EXPECTED_OVERRIDES_BY_EXAMPLE = Object.freeze(
  REPLACEMENT_ASSETS.reduce((acc, asset) => {
    for (const sourceId of asset.usedIn) (acc[sourceId] = acc[sourceId] || []).push(asset.path);
    return acc;
  }, {})
);

/** 内存覆写 Map：path → { type, body, replacement, replacedOriginal, creditTitle, sha256, bytes }。 */
export function buildOverrideMap() {
  const map = new Map();
  for (const asset of REPLACEMENT_ASSETS) map.set(asset.path, { ...asset });
  return map;
}

/**
 * 替换素材的署名/许可条目（CC0-1.0）。写入 media index 的 project.assetCredits（build 会在
 * HTML 许可区渲染 basis 与 replacedOriginal）以及对应 asset.assetLicenses。
 */
export const REPLACEMENT_CREDITS = Object.freeze([
  {
    title: "Generated hardwood texture + Pisa-style cube map (replace three.js example textures)",
    creator: "code-fx generated replacement",
    sourceUrl: "gallery/tools/three-generated-assets.mjs",
    license: "CC0-1.0",
    licenseUrl: "https://creativecommons.org/publicdomain/zero/1.0/",
    usedIn: ["webgl_postprocessing_backgrounds"],
    replacedOriginal:
      "examples/textures/hardwood2_diffuse.jpg; examples/textures/cube/pisa/{px,nx,py,ny,pz,nz}.png（固定版本 three.js 检出内无作者/来源/许可声明或 README）",
    basis:
      "固定版本 three.js 检出里 examples/textures/hardwood2_diffuse.jpg 与 examples/textures/cube/pisa/*.png 旁没有 README/许可文件，" +
      "仓库 LICENSE 也未逐项声明这些示例素材可再分发，无法确认许可；改用本仓库生成的 CC0 木纹与庭院 cube map 在烘焙服务器内存替换，" +
      "ClearPass/TexturePass/CubeTexturePass 与 OrbitControls 逻辑不变，原素材未发布。",
  },
  {
    title: "Generated godrays demo scene GLB (replace examples/models/gltf/godrays_demo.glb)",
    creator: "code-fx generated replacement",
    sourceUrl: "gallery/tools/three-generated-assets.mjs",
    license: "CC0-1.0",
    licenseUrl: "https://creativecommons.org/publicdomain/zero/1.0/",
    usedIn: ["webgl_postprocessing_godrays"],
    replacedOriginal: "examples/models/gltf/godrays_demo.glb（固定版本 three.js 检出内无 README/许可声明）",
    basis:
      "godrays_demo.glb 在 examples/models/gltf 下没有随附 README/许可文件，无法确认再分发依据；用本仓库生成的 glTF 2.0 模型" +
      "（名为 concrete 的 2×2 开孔遮光墙 + 名为 base 的 400×400 地面，示例按 getObjectByName 取用）在烘焙服务器内存替换，" +
      "GodraysPass 的 raymarch/阴影逻辑不变，原模型未发布。",
  },
  {
    title: "Generated male/female humanoid OBJ (replace Reallusion iClone male02/female02)",
    creator: "code-fx generated replacement",
    sourceUrl: "gallery/tools/three-generated-assets.mjs",
    license: "CC0-1.0",
    licenseUrl: "https://creativecommons.org/publicdomain/zero/1.0/",
    usedIn: ["webgl_points_dynamic"],
    replacedOriginal:
      "examples/models/obj/male02/male02.obj + examples/models/obj/female02/female02.obj（原 readme.txt 只写 “Model by Reallusion iClone from Google 3d Warehouse” 并给出 3D Warehouse 链接，没有可核实/可再分发的许可条款）",
    basis:
      "male02/female02 的 readme.txt 只标注原作者与 Google 3D Warehouse 链接，没有明确许可或再分发授权；改用本仓库生成的简化人形 OBJ" +
      "（椭球拼装，male/female 两种比例）在烘焙服务器内存替换，webgl_points_dynamic 的顶点采样、下落/回升动态与 Bloom/Film/Focus 后处理链不变，原模型未发布。",
  },
]);

/**
 * 非替换素材的署名（页面 #info 注释要求保留的原作者/原实验署名）。写入 asset.assetLicenses
 * （build 在 HTML 许可区渲染 title/creator/license/sourceUrl）与 asset.credits（text + links）。
 */
export const EXAMPLE_ATTRIBUTIONS = Object.freeze({
  webgpu_tsl_vfx_linkedparticles: [
    {
      title: "webgpu-tsl-linkedparticles — original WebGPU/TSL linked-particle experiment",
      creator: "Christophe Choffel",
      sourceUrl: "https://github.com/ULuIQ12/webgpu-tsl-linkedparticles",
      license: "MIT",
      licenseUrl: "https://opensource.org/license/mit",
      usedIn: ["webgpu_tsl_vfx_linkedparticles"],
      basis:
        "three.js 示例页 examples/webgpu_tsl_vfx_linkedparticles.html 的 #info 注释明确写 “Based on <a>this experiment</a> by Christophe Choffel.”，" +
        "并链接 https://github.com/ULuIQ12/webgpu-tsl-linkedparticles；该示例随 three.js 以 MIT 分发，本画廊发布的帧条烘焙自该示例，" +
        "因此在这里补齐原作者署名、原实验来源链接与 MIT 许可依据（页面注释即上游署名依据）。",
    },
  ],
});

/** 追加到 asset.credits 的显式署名行（build 渲染 text + links 到 HTML 许可区）。 */
export const EXAMPLE_CREDITS = Object.freeze({
  webgpu_tsl_vfx_linkedparticles: [
    {
      text:
        "原作者 Christophe Choffel — 原实验 “webgpu-tsl-linkedparticles”（MIT）；依据：three.js 示例页 #info 注释 “Based on this experiment by Christophe Choffel.”",
      links: [
        { text: "Christophe Choffel — webgpu-tsl-linkedparticles", url: "https://github.com/ULuIQ12/webgpu-tsl-linkedparticles" },
      ],
    },
  ],
});

/**
 * 校验 vendor 文件：返回 {ok, problems, packages}。bake/--check/test 共用（读文件、比对字节数与
 * SHA256、检查许可全文关键词与 package.json 版本）。`readFile` 是 (相对路径)=>Buffer，便于测试注入。
 */
export function verifyVendorPackages({ readFile } = {}) {
  const problems = [];
  const packages = [];
  for (const pkg of VENDOR_PACKAGES) {
    const record = { id: pkg.id, name: pkg.name, version: pkg.version, license: pkg.license, files: [] };
    for (const file of pkg.files) {
      let buf = null;
      try {
        buf = readFile(file.path);
      } catch {
        problems.push(`缺少 vendor 文件 ${file.path}（版本 ${pkg.name}@${pkg.version}）`);
        record.files.push({ path: file.path, exists: false });
        continue;
      }
      const actualSha = sha256(buf);
      record.files.push({ path: file.path, bytes: buf.length, sha256: actualSha, exists: true });
      if (buf.length !== file.bytes) problems.push(`vendor 文件 ${file.path} 字节数 ${buf.length} != 记录 ${file.bytes}`);
      if (actualSha !== file.sha256) problems.push(`vendor 文件 ${file.path} sha256 ${actualSha} != 记录 ${file.sha256}`);
    }
    let licenseText = null;
    try {
      licenseText = readFile(pkg.licenseFile).toString("utf8");
    } catch {
      problems.push(`缺少 ${pkg.name} 许可全文 ${pkg.licenseFile}`);
    }
    if (licenseText) {
      for (const keyword of pkg.licenseTextIncludes) {
        if (!licenseText.includes(keyword)) problems.push(`${pkg.licenseFile} 缺少许可关键词 “${keyword}”`);
      }
    }
    let packageJson = null;
    try {
      packageJson = JSON.parse(readFile(pkg.packageFile).toString("utf8"));
    } catch {
      problems.push(`缺少/无法解析 ${pkg.packageFile}`);
    }
    if (packageJson) {
      if (packageJson.name !== pkg.name) problems.push(`${pkg.packageFile}: name ${packageJson.name} != ${pkg.name}`);
      if (packageJson.version !== pkg.version) problems.push(`${pkg.packageFile}: version ${packageJson.version} != ${pkg.version}`);
    }
    packages.push(record);
  }
  return { ok: problems.length === 0, problems, packages };
}

/** 供 --check/测试复核替换素材：返回重新生成后的 [{path,bytes,sha256,replacedOriginal,...}]。 */
export function replacementAssetDigests() {
  return REPLACEMENT_ASSETS.map((asset) => ({
    path: asset.path,
    bytes: asset.bytes,
    sha256: asset.sha256,
    replacedOriginal: asset.replacedOriginal,
    replacement: asset.replacement,
    usedIn: asset.usedIn,
    creditTitle: asset.creditTitle,
  }));
}