import { readFileSync } from "node:fs";
for (const f of ["01-pixelfx-core-architecture.md","02-platform-integration.md","03-authoring-log.md","04-comparison.md","../README.md"]) {
  const s = readFileSync("../docs/" + f, "utf8");
  console.log(f, { chars: s.length, lines: s.split("\n").length, crlf: (s.match(/\r\n/g)||[]).length, last: JSON.stringify(s.slice(-60)) });
}
