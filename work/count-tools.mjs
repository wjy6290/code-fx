import { readdirSync, readFileSync, statSync } from "node:fs";
const root = "../references/pixelfx/tools";
const files = [];
for (const f of readdirSync(root)) {
  const p = root + "/" + f;
  if (statSync(p).isFile() && f.endsWith(".mjs")) files.push(p);
}
const lib = readdirSync(root + "/lib").filter((f) => f.endsWith(".mjs")).map((f) => root + "/lib/" + f);
const lines = (fs) => fs.reduce((n, f) => n + readFileSync(f, "utf8").replace(/\n$/, "").split(/\r?\n/).length, 0);
console.log(JSON.stringify({ topLevelFiles: files.length, topLevelLines: lines(files), libFiles: lib.length, libLines: lines(lib), totalLines: lines([...files, ...lib]) }, null, 1));
