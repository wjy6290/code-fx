#!/usr/bin/env node
// Zero-dependency static server for the Canvas2D style-line demo.
// Serves the REPO ROOT (not this folder) so demo.html can import:
//   ../../fx/moves/thousand-swords.js   (the pixel-line effect, unchanged)
//   ./pixel-core/index.js               (vendored pixelfx core, MIT)
// Usage: node style/canvas2d/serve.mjs [port=8124]
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { extname, join, normalize, sep } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = fileURLToPath(new URL("../../", import.meta.url));
const PORT = Number(process.argv[2] || 8124);
const TYPES = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".png": "image/png",
  ".md": "text/plain; charset=utf-8",
};

createServer(async (req, res) => {
  let path = decodeURIComponent(new URL(req.url, "http://x").pathname);
  if (path.endsWith("/")) path += "index.html";
  const file = normalize(join(ROOT, path));
  if (!file.startsWith(ROOT.endsWith(sep) ? ROOT : ROOT + sep)) return res.writeHead(403).end("forbidden");
  try {
    const body = await readFile(file);
    res.writeHead(200, { "content-type": TYPES[extname(file).toLowerCase()] || "application/octet-stream", "cache-control": "no-store" });
    res.end(body);
  } catch {
    res.writeHead(404, { "content-type": "text/plain; charset=utf-8" }).end("not found: " + path);
  }
}).listen(PORT, "127.0.0.1", () => console.log(`[canvas2d] demo: http://127.0.0.1:${PORT}/style/canvas2d/demo.html`));