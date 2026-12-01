#!/usr/bin/env node
// runtime/serve.mjs — zero-dependency static server for the runtime demo.
// Serves the REPOSITORY ROOT (the parent of runtime/), not runtime/ itself, so demo.html can import both
// ./core/... (the vendored core) and ../fx/... (the effects) with plain relative ESM imports.
//
//   node runtime/serve.mjs [port=8123]  ->  http://127.0.0.1:8123/runtime/demo.html

import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { dirname, extname, join, normalize, sep } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = normalize(join(dirname(fileURLToPath(import.meta.url)), ".."));
const PORT = +(process.argv[2] ?? 8123);
const TYPES = {
  ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".mjs": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8", ".json": "application/json", ".png": "image/png", ".gif": "image/gif",
  ".svg": "image/svg+xml", ".woff2": "font/woff2", ".md": "text/plain; charset=utf-8",
};

createServer(async (req, res) => {
  let path;
  try { path = decodeURIComponent(new URL(req.url ?? "/", "http://x").pathname); } catch { return res.writeHead(400).end("bad request"); }
  if (path === "/") return res.writeHead(302, { location: "/runtime/demo.html" }).end();
  if (path.endsWith("/")) path += "index.html";
  const file = normalize(join(ROOT, path));
  if (file !== ROOT && !file.startsWith(ROOT + sep)) return res.writeHead(403).end("forbidden");
  try {
    const body = await readFile(file);
    res.writeHead(200, { "content-type": TYPES[extname(file).toLowerCase()] ?? "application/octet-stream", "cache-control": "no-store" }).end(body);
  } catch { res.writeHead(404, { "content-type": "text/plain; charset=utf-8" }).end("not found: " + path); }
}).on("error", (err) => {
  console.error(err?.code === "EADDRINUSE" ? `serve.mjs: port ${PORT} is already in use (try another port)` : err);
  process.exit(1);
}).listen(PORT, "127.0.0.1", () => {
  console.log(`runtime demo: http://127.0.0.1:${PORT}/runtime/demo.html`);
  console.log(`serving repo root: ${ROOT}`);
});