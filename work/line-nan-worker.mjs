// Worker for the Painter.line(NaN) bug: import one core build, call line() with NaN, report whether it returned,
// threw, or never came back (the bug). `core` is passed in by the runner.
import { parentPort, workerData } from "node:worker_threads";
import { pathToFileURL } from "node:url";

const core = await import(pathToFileURL(workerData.core).href);
try {
  core.painterFor(core.createFrame(64, 64)).line(NaN, 0, 10, 10, 0xffffffff);
  parentPort.postMessage("returned");
} catch (e) {
  parentPort.postMessage("threw: " + e.message);
}