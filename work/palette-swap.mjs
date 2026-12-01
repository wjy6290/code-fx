// Root 的换色/换种子验证：直接调 fxlib，避开 Windows 命令行传 JSON 的引号问题
import { loadEffect, renderFrames, contactSheet, save } from "./pixelfx-sandbox/tools/lib/fxlib.mjs";

const fx = await loadEffect("weather/cinder-drift");
const cold = ["#0a0d16", "#121a2a", "#1c2c46", "#2a4668", "#3f6e92", "#5fa0bd", "#8fd0e0", "#dff6ff"];
const a = renderFrames(fx, { options: { palette: cold } });
save("./pixelfx-sandbox/records/_palette-swap/cinder-cold/contact.png", contactSheet(fx, a, { max: 8, zoom: 3 }));
const b = renderFrames(fx, { seed: 11 });
save("./pixelfx-sandbox/records/_palette-swap/cinder-seed11/contact.png", contactSheet(fx, b, { max: 8, zoom: 3 }));
console.log("ok: cold palette + seed 11 written");
