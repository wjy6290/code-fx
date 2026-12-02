// Zero-dependency static file server used by the WebGL2 verification runner.
// It serves the *repository root* (or --root) because the harness page imports
// `../catalog.js`, and ES modules cannot be loaded over file:// in Chrome.

import http from "node:http";
import fs from "node:fs";
import path from "node:path";

const MIME = new Map(
  Object.entries({
    ".html": "text/html; charset=utf-8",
    ".htm": "text/html; charset=utf-8",
    ".js": "text/javascript; charset=utf-8",
    ".mjs": "text/javascript; charset=utf-8",
    ".cjs": "text/javascript; charset=utf-8",
    ".json": "application/json; charset=utf-8",
    ".map": "application/json; charset=utf-8",
    ".css": "text/css; charset=utf-8",
    ".md": "text/markdown; charset=utf-8",
    ".txt": "text/plain; charset=utf-8",
    ".svg": "image/svg+xml",
    ".png": "image/png",
    ".jpg": "image/jpeg",
    ".jpeg": "image/jpeg",
    ".webp": "image/webp",
    ".gif": "image/gif",
    ".ico": "image/x-icon",
    ".wasm": "application/wasm",
    ".glsl": "text/plain; charset=utf-8",
    ".wgsl": "text/plain; charset=utf-8",
    ".bin": "application/octet-stream",
  })
);

const NO_CACHE = {
  "Cache-Control": "no-store, no-cache, must-revalidate, max-age=0",
  Pragma: "no-cache",
  Expires: "0",
  // Keep responses same-origin friendly for modules; no COOP/COEP needed.
};

/** Throw unless `target` resolves inside `root` (guards against path traversal / bad deletes). */
export function assertInside(root, target) {
  const rootAbs = path.resolve(root);
  const t = path.resolve(target);
  if (t !== rootAbs && !t.startsWith(rootAbs + path.sep)) {
    throw new Error(`path escapes root: ${t} (root ${rootAbs})`);
  }
  return t;
}

/**
 * Start a static server.
 * @param {{root: string, host?: string, port?: number, quiet?: boolean}} opts
 */
export async function startStaticServer(opts) {
  const root = path.resolve(opts.root);
  const host = opts.host ?? "127.0.0.1";
  const quiet = opts.quiet ?? true;
  /** @type {{url: string, status: number, bytes: number}[]} */
  const requests = [];

  const server = http.createServer(async (req, res) => {
    const started = Date.now();
    let rel = "/";
    try {
      const rawUrl = req.url ?? "/";
      const url = new URL(rawUrl, `http://${host}`);
      let pathname;
      try {
        pathname = decodeURIComponent(url.pathname);
      } catch {
        pathname = url.pathname;
      }
      if (pathname === "/favicon.ico") {
        res.writeHead(204, NO_CACHE);
        res.end();
        return;
      }
      rel = pathname;
      const filePath = path.resolve(root, "." + pathname);
      // Containment check (string-level; symlinked roots are fine because readFile follows).
      if (filePath !== root && !filePath.startsWith(root + path.sep)) {
        res.writeHead(403, { ...NO_CACHE, "Content-Type": "text/plain; charset=utf-8" });
        res.end("403 forbidden");
        return;
      }
      let stat = await fs.promises.stat(filePath).catch(() => null);
      let finalPath = filePath;
      if (stat && stat.isDirectory()) {
        finalPath = path.join(filePath, "index.html");
        stat = await fs.promises.stat(finalPath).catch(() => null);
      }
      if (!stat || !stat.isFile()) {
        res.writeHead(404, { ...NO_CACHE, "Content-Type": "text/plain; charset=utf-8" });
        res.end("404 not found: " + pathname);
        return;
      }
      const ext = path.extname(finalPath).toLowerCase();
      const headers = {
        ...NO_CACHE,
        "Content-Type": MIME.get(ext) ?? "application/octet-stream",
        "Content-Length": String(stat.size),
      };
      if ((req.method ?? "GET") === "HEAD") {
        res.writeHead(200, headers);
        res.end();
      } else {
        res.writeHead(200, headers);
        await new Promise((resolve) => {
          const stream = fs.createReadStream(finalPath);
          stream.on("error", () => {
            res.destroy();
            resolve(undefined);
          });
          stream.on("end", () => resolve(undefined));
          stream.pipe(res);
        });
      }
      requests.push({ url: pathname, status: 200, bytes: stat.size, ms: Date.now() - started });
    } catch (e) {
      res.writeHead(500, { ...NO_CACHE, "Content-Type": "text/plain; charset=utf-8" });
      res.end("500 " + (e?.message ?? String(e)));
      requests.push({ url: rel, status: 500, bytes: 0, ms: Date.now() - started, error: String(e?.message ?? e) });
    }
  });

  await new Promise((resolve, reject) => {
    const onError = (e) => {
      server.removeListener("listening", onListening);
      reject(e);
    };
    const onListening = () => {
      server.removeListener("error", onError);
      resolve(undefined);
    };
    server.once("error", onError);
    server.once("listening", onListening);
    server.listen(opts.port ?? 0, host);
  });

  const addr = server.address();
  const port = typeof addr === "object" && addr ? addr.port : opts.port;
  if (!quiet) console.log(`[server] serving ${root} at http://${host}:${port}`);

  return {
    root,
    host,
    port,
    url: `http://${host}:${port}`,
    requests,
    /** @returns {Promise<void>} */
    close: () =>
      new Promise((resolve) => {
        server.close(() => resolve(undefined));
        // Do not wait forever for keep-alive sockets.
        setTimeout(resolve, 2000).unref?.();
      }),
  };
}