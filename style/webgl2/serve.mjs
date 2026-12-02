#!/usr/bin/env node
// Zero-dependency static server for the WebGL2 style-line preview.
//
// Serves the REPO ROOT (not this folder) so preview.html can import
//   ../catalog.js, ../base/**, ../effects/**   and the shared repo assets.
//
// Usage: node style/webgl2/serve.mjs [port=8125]
//   -> http://127.0.0.1:8125/style/webgl2/preview.html
//
// Behaviour mirrors style/canvas2d/serve.mjs: path-escape protection, no-store,
// explicit MIME map. Extra MIME entries cover shader/text/binary assets a WebGL
// style line may load.
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { extname, join, normalize, sep } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = fileURLToPath(new URL("../../", import.meta.url));
const ROOT_PREFIX = ROOT.endsWith(sep) ? ROOT : ROOT + sep;
const PORT = Number(process.argv[2] || 8125);
const HOST = process.env.HOST || "127.0.0.1";

const TYPES = {
  ".html": "text/html; charset=utf-8",
  ".htm": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".map": "application/json; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".md": "text/plain; charset=utf-8",
  ".txt": "text/plain; charset=utf-8",
  ".glsl": "text/plain; charset=utf-8",
  ".vert": "text/plain; charset=utf-8",
  ".frag": "text/plain; charset=utf-8",
  ".wgsl": "text/plain; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".gif": "image/gif",
  ".ico": "image/x-icon",
  ".wasm": "application/wasm",
  ".woff2": "font/woff2",
  ".ttf": "font/ttf",
  ".glb": "model/gltf-binary",
  ".bin": "application/octet-stream",
};

const server = createServer(async (req, res) => {
  let pathName;
  try {
    if (req.method !== "GET" && req.method !== "HEAD") {
      res.writeHead(405, { "content-type": "text/plain; charset=utf-8", allow: "GET, HEAD" }).end("method not allowed");
      return;
    }
    pathName = decodeURIComponent(new URL(req.url || "/", "http://localhost").pathname);
  } catch {
    res.writeHead(400, { "content-type": "text/plain; charset=utf-8" }).end("bad request");
    return;
  }

  if (pathName.endsWith("/")) pathName += "index.html";
  const file = normalize(join(ROOT, pathName));
  if (file !== ROOT && !file.startsWith(ROOT_PREFIX)) {
    res.writeHead(403, { "content-type": "text/plain; charset=utf-8" }).end("forbidden");
    return;
  }

  let body;
  try {
    body = await readFile(file);
  } catch (err) {
    const status = err && (err.code === "ENOENT" || err.code === "EISDIR" || err.code === "ENOTDIR") ? 404 : 500;
    res
      .writeHead(status, { "content-type": "text/plain; charset=utf-8", "cache-control": "no-store" })
      .end(status === 404 ? "not found: " + pathName : "server error: " + (err && err.message ? err.message : err));
    return;
  }

  const headers = {
    "content-type": TYPES[extname(file).toLowerCase()] || "application/octet-stream",
    "cache-control": "no-store",
    "content-length": body.length,
    "x-content-type-options": "nosniff",
  };
  if (req.method === "HEAD") {
    res.writeHead(200, headers).end();
    return;
  }
  res.writeHead(200, headers).end(body);
});

server.on("error", (err) => {
  console.error("[webgl2] server error:", err && err.message ? err.message : err);
  process.exitCode = 1;
});

server.listen(PORT, HOST, () => {
  console.log(`[webgl2] preview: http://${HOST}:${PORT}/style/webgl2/preview.html`);
  console.log(`[webgl2] serving repo root: ${ROOT}`);
});