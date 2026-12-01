#!/usr/bin/env node
// Screenshot a page through an already-running headless Chrome (CDP), and report its console errors.
//
//   node tools/cdp-shot.mjs <url> <out.png> [width] [height] [settleMs] [port]
//
// Why not `chrome --screenshot`? In this sandbox, launching a fresh headless Chrome exits with code 13 and
// writes nothing. An instance started earlier with --remote-debugging-port is reachable, so we drive it over
// the DevTools protocol instead (Node's global WebSocket). This is also handy when we want console errors.

import { writeFileSync } from "node:fs";
import { setTimeout as sleep } from "node:timers/promises";

const [url, out, W = "1680", H = "1500", settle = "4000", port = "9333"] = process.argv.slice(2);
if (!url || !out) {
  console.error("usage: node tools/cdp-shot.mjs <url> <out.png> [w] [h] [settleMs] [port]");
  process.exit(1);
}
const WIDTH = +W, HEIGHT = +H, SETTLE = +settle;

const version = await (await fetch(`http://127.0.0.1:${port}/json/version`)).json();
const ws = new WebSocket(version.webSocketDebuggerUrl);
const pending = new Map();
const logs = [];
const events = [];
let seq = 0;

ws.addEventListener("message", (ev) => {
  const msg = JSON.parse(ev.data);
  if (msg.id && pending.has(msg.id)) {
    const { resolve, reject } = pending.get(msg.id);
    pending.delete(msg.id);
    msg.error ? reject(new Error(msg.method + ": " + JSON.stringify(msg.error))) : resolve(msg.result);
    return;
  }
  if (msg.method === "Runtime.exceptionThrown") logs.push("EXCEPTION " + JSON.stringify(msg.params.exceptionDetails).slice(0, 500));
  if (msg.method === "Runtime.consoleAPICalled" && msg.params.type === "error") logs.push("console.error " + JSON.stringify(msg.params.args).slice(0, 300));
  if (msg.method === "Log.entryAdded" && msg.params.entry.level === "error") logs.push("log " + msg.params.entry.text.slice(0, 300));
  events.push(msg);
});
await new Promise((res, rej) => {
  ws.addEventListener("open", res);
  ws.addEventListener("error", rej);
});

const send = (method, params = {}, sessionId) =>
  new Promise((resolve, reject) => {
    const id = ++seq;
    pending.set(id, { resolve, reject });
    ws.send(JSON.stringify({ id, method, params, ...(sessionId ? { sessionId } : {}) }));
  });
const waitEvent = async (method, sessionId, timeout = 15000) => {
  const t0 = Date.now();
  while (Date.now() - t0 < timeout) {
    const hit = events.findIndex((e) => e.method === method && (!sessionId || e.sessionId === sessionId));
    if (hit >= 0) return events.splice(hit, 1)[0];
    await sleep(50);
  }
  return null;
};

const { targetId } = await send("Target.createTarget", { url: "about:blank" });
const { sessionId } = await send("Target.attachToTarget", { targetId, flatten: true });
const s = sessionId;
await send("Page.enable", {}, s);
await send("Runtime.enable", {}, s);
await send("Log.enable", {}, s);
await send("Emulation.setDeviceMetricsOverride", { width: WIDTH, height: HEIGHT, deviceScaleFactor: 1, mobile: false }, s);
await send("Page.navigate", { url }, s);
await waitEvent("Page.loadEventFired", s);
await sleep(SETTLE);

let probe = null;
try {
  const r = await send(
    "Runtime.evaluate",
    { expression: "({cards: document.querySelectorAll('.card').length, visible: document.querySelectorAll('.thumb.visible').length, count: document.querySelector('#count')?.textContent, stat: document.querySelector('#stat')?.textContent, fx: (window.__PIXELFX__||{}).effects?.length})", returnByValue: true },
    s
  );
  probe = r.result?.value ?? null;
} catch (e) {
  probe = { error: String(e) };
}

const shot = await send("Page.captureScreenshot", { format: "png", fromSurface: true }, s);
writeFileSync(out, Buffer.from(shot.data, "base64"));
console.log(JSON.stringify({ out, probe, logs: logs.slice(0, 12) }, null, 1));

await send("Target.closeTarget", { targetId });
ws.close();
process.exit(logs.some((l) => l.startsWith("EXCEPTION")) ? 1 : 0);