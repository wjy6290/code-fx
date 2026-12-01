// Interactive smoke test for gallery/index.html through CDP: search, tag filter, detail modal, and a real-pixel
// check on one canvas. Writes screenshots to work/. Not part of the site; a dev check.
import { writeFileSync } from "node:fs";
import { setTimeout as sleep } from "node:timers/promises";

const URL = "file:///G:/personal%20ai%20project/code-fx/gallery/index.html";
const OUT = "G:/personal ai project/code-fx/work";
const version = await (await fetch("http://127.0.0.1:9333/json/version")).json();
const ws = new WebSocket(version.webSocketDebuggerUrl);
const pending = new Map();
const events = [];
const logs = [];
let seq = 0;
ws.addEventListener("message", (ev) => {
  const m = JSON.parse(ev.data);
  if (m.id && pending.has(m.id)) {
    const { resolve, reject } = pending.get(m.id);
    pending.delete(m.id);
    m.error ? reject(new Error(JSON.stringify(m.error))) : resolve(m.result);
    return;
  }
  if (m.method === "Runtime.exceptionThrown") logs.push(JSON.stringify(m.params.exceptionDetails).slice(0, 300));
  events.push(m);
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
const waitEvent = async (method, s, timeout = 15000) => {
  const t0 = Date.now();
  while (Date.now() - t0 < timeout) {
    const i = events.findIndex((e) => e.method === method && e.sessionId === s);
    if (i >= 0) return events.splice(i, 1)[0];
    await sleep(50);
  }
  return null;
};

const { targetId } = await send("Target.createTarget", { url: "about:blank" });
const { sessionId: s } = await send("Target.attachToTarget", { targetId, flatten: true });
await send("Page.enable", {}, s);
await send("Runtime.enable", {}, s);
await send("Emulation.setDeviceMetricsOverride", { width: 1680, height: 1500, deviceScaleFactor: 1, mobile: false }, s);
await send("Page.navigate", { url: URL }, s);
await waitEvent("Page.loadEventFired", s);
await sleep(4000);

const evalJs = async (expression) => {
  const r = await send("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true }, s);
  if (r.exceptionDetails) throw new Error(JSON.stringify(r.exceptionDetails).slice(0, 400));
  return r.result?.value;
};
const shot = async (name) => {
  const r = await send("Page.captureScreenshot", { format: "png", fromSurface: true }, s);
  writeFileSync(OUT + "/" + name, Buffer.from(r.data, "base64"));
};
const results = {};

// 1) initial
results.total = await evalJs("document.querySelectorAll('.card').length");
results.count0 = await evalJs("document.querySelector('#count').textContent");
results.stat0 = await evalJs("document.querySelector('#stat').textContent");

// 2) real pixels on the first visible card (a canvas that never entered the viewport stays blank by design)
await sleep(1500);
results.pixel = await evalJs(`(() => {
  const el = [...document.querySelectorAll('.card')].find((c) => c.querySelector('.thumb.visible'));
  if (!el) return 'none visible';
  const c = el.querySelector('canvas'), d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
  let n = 0; for (let i = 3; i < d.length; i += 4) if (d[i]) n++;
  return { id: el.dataset.id, size: [c.width, c.height], opaque: n };
})()`);

// 3) tag filter: 自研
await evalJs(`[...document.querySelectorAll('.chip')].find((c) => c.textContent.startsWith('自研')).click()`);
results.countOurs = await evalJs("document.querySelector('#count').textContent");
results.visibleOurs = await evalJs("[...document.querySelectorAll('.card')].filter((c) => !c.hidden).length");
await shot("gallery-filter.png");

// 4) reset + search
await evalJs("document.querySelector('#reset').click()");
await evalJs(`(() => { const q = document.querySelector('#q'); q.value = 'frost'; q.dispatchEvent(new Event('input')); })()`);
results.countSearchFrost = await evalJs("document.querySelector('#count').textContent");
await shot("gallery-search.png");

// 5) reset, open detail of a known effect
await evalJs("document.querySelector('#reset').click()");
await evalJs(`document.querySelector('.card[data-id="ice/frost-nova"] .thumb').click()`);
await sleep(1200);
results.detailOpen = await evalJs("document.querySelector('#detail').classList.contains('on')");
results.detailTitle = await evalJs("document.querySelector('#detailTitle').textContent");
results.detailTags = await evalJs("document.querySelectorAll('#detailTags .chip').length");
await shot("gallery-detail.png");

// 6) close, switch palette, confirm no errors
await evalJs("document.querySelector('#detailClose').click()");
await evalJs(`(() => { const p = document.querySelector('#palette'); p.value = 'ice'; p.dispatchEvent(new Event('change')); })()`);
await sleep(1500);
await shot("gallery-ice.png");
results.errors = logs;

console.log(JSON.stringify(results, null, 1));
await send("Target.closeTarget", { targetId });
ws.close();
process.exit(0);