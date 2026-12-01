import { Worker } from "node:worker_threads";
const worker = new Worker(new URL("./line-nan-worker.mjs", import.meta.url));
let settled = false;
const timer = setTimeout(() => {
  if (settled) return;
  console.log(JSON.stringify({ hang_confirmed: true, note: "Painter.line(NaN,...) 3s 未返回：确认死循环" }));
  worker.terminate().then(() => process.exit(0));
}, 3000);
worker.on("message", (m) => { settled = true; clearTimeout(timer); console.log(JSON.stringify({ hang_confirmed: false, message: m })); worker.terminate(); });
worker.on("error", (e) => { settled = true; clearTimeout(timer); console.log(JSON.stringify({ error: String(e) })); });
