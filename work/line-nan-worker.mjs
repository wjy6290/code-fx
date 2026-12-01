import { parentPort } from "node:worker_threads";
import { createFrame, painterFor } from "../references/pixelfx/src/core/index.js";
const p = painterFor(createFrame(64, 64));
p.line(NaN, 0, 10, 10, 0xffffffff);
parentPort.postMessage("returned");
