import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
const root = "../references/pixelfx/src/fx";
const eff = [];
for (const cat of readdirSync(root).sort()) {
  const d = join(root, cat);
  if (!statSync(d).isDirectory() || cat.startsWith("_")) continue;
  for (const f of readdirSync(d)) if (f.endsWith(".js") && !f.startsWith("_")) eff.push(join(d, f));
}
const c = { n: eff.length, simulated: 0, pure: 0, both: 0, neither: 0, loop: 0, act: 0, onBody: 0, actor: 0, drawBack: 0 };
const neither = [];
for (const f of eff) {
  const s = readFileSync(f, "utf8");
  const sim = /export\s+(function|const)\s+create\b/.test(s);
  const pure = /export\s+(function|const)\s+draw\b/.test(s) || /export\s+function\s+drawBack\b/.test(s);
  if (sim) c.simulated++;
  if (pure) c.pure++;
  if (sim && pure) c.both++;
  if (!sim && !pure) { c.neither++; neither.push(f.split("fx")[1]); }
  if (/loop:\s*true/.test(s)) c.loop++;
  if (/export\s+const\s+act\b/.test(s)) c.act++;
  if (/onBody/.test(s)) c.onBody++;
  if (/actor:\s*[12]/.test(s)) c.actor++;
  if (/export\s+function\s+drawBack\b/.test(s)) c.drawBack++;
}
console.log(JSON.stringify(c, null, 1));
console.log("neither:", neither.join(", "));
