// Real-CDP async regression for the Three WebGPU probe. The previous evaluateAwaitJson serialized the Promise
// itself (JSON.stringify(Promise) => "{}"); this test navigates a secure loopback page, awaits the in-page async
// navigator.gpu.requestAdapter() expression, and asserts the resolved adapter info (NVIDIA Lovelace on the bake
// host) is actually returned by CDP.
//
//   node gallery/test/three-webgpu-probe.test.mjs

import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { CdpClient, launchChrome, startStaticServer } from "../tools/bake-three-media.mjs";

const sleep = (ms) => new Promise((done) => setTimeout(done, ms));
const tmpRoot = mkdtempSync(join(tmpdir(), "three-webgpu-probe-"));
writeFileSync(join(tmpRoot, "index.html"), "<!doctype html><meta charset=\"utf-8\"><title>webgpu probe</title><body>probe</body>", "utf8");
let browser;
let server;
try {
  server = await startStaticServer(tmpRoot, { log: () => {} });
  browser = await launchChrome({ log: () => {} });
  const url = `http://127.0.0.1:${server.port}/index.html`;
  await browser.cdp.send("Page.navigate", { url }, 30000);
  for (let i = 0; i < 100; i++) {
    const ready = await browser.cdp.evaluateJson("document.readyState");
    if (ready === "complete") break;
    await sleep(50);
  }
  const probe = await browser.cdp.evaluateAwaitJson(`(async () => {
    if (!navigator.gpu) return { available: false, adapter: null, error: "navigator.gpu missing" };
    try {
      const adapter = await navigator.gpu.requestAdapter();
      if (!adapter) return { available: true, adapter: null };
      const info = adapter.info || {};
      return {
        available: true,
        adapter: {
          vendor: info.vendor || "",
          architecture: info.architecture || "",
          device: info.device || "",
          description: info.description || "",
        },
      };
    } catch (error) {
      return { available: true, adapter: null, error: String(error && error.message || error) };
    }
  })()`, 30000);
  console.log("[three-webgpu-probe.test] " + JSON.stringify(probe));
  if (!probe || !probe.available || !probe.adapter || !/nvidia/i.test(probe.adapter.vendor || "")) {
    throw new Error(`Three WebGPU async probe did not resolve a real NVIDIA adapter: ${JSON.stringify(probe)}`);
  }
  console.log(`[three-webgpu-probe.test] PASS · ${probe.adapter.vendor}/${probe.adapter.architecture || "unknown"} · 真实 async CDP 表达式已先 await 再序列化`);
} finally {
  if (browser) await browser.close();
  if (server) await server.close();
  rmSync(tmpRoot, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
}