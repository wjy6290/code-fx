// Reproduce (upstream) and verify the fix (sandbox) for Painter.line(NaN) spinning forever.
//
//   node work/line-nan-runner.mjs
//
// upstream core: no guard      -> the worker never comes back (hang), killed after 3s
// sandbox core:  patched guard -> throws "Painter.line: non-finite coordinate ..."
import { Worker } from "node:worker_threads";
import { fileURLToPath } from "node:url";

const here = new URL(".", import.meta.url);

function probe(corePath, label) {
  return new Promise((resolve) => {
    const worker = new Worker(new URL("./line-nan-worker.mjs", here), { workerData: { core: corePath } });
    let done = false;
    const timer = setTimeout(() => {
      if (done) return;
      done = true;
      worker.terminate().then(() => resolve({ target: label, hang_confirmed: true, note: "3s 未返回：死循环" }));
    }, 3000);
    worker.on("message", (m) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      worker.terminate();
      resolve({ target: label, hang_confirmed: false, result: m });
    });
    worker.on("error", (e) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      resolve({ target: label, hang_confirmed: false, error: String(e) });
    });
  });
}

const upstream = fileURLToPath(new URL("../references/pixelfx/src/core/index.js", here));
const sandbox = fileURLToPath(new URL("./pixelfx-sandbox/src/core/index.js", here));

const results = [
  await probe(upstream, "upstream core (unpatched)"),
  await probe(sandbox, "sandbox core (patched)"),
];
console.log(JSON.stringify(results, null, 1));
process.exit(results[1].hang_confirmed ? 1 : 0);