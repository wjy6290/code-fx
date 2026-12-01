import { readdirSync, readFileSync } from "node:fs";
const dir = "../references/pixelfx/src/core";
let total = 0, blank = 0, comment = 0, code = 0;
for (const f of readdirSync(dir)) {
  if (!f.endsWith(".js")) continue;
  for (const line of readFileSync(dir + "/" + f, "utf8").split(/\r?\n/)) {
    total++;
    const t = line.trim();
    if (!t) blank++;
    else if (t.startsWith("//")) comment++;
    else code++;
  }
}
console.log(JSON.stringify({ total, blank, comment, code, nonblank: total - blank }, null, 1));
