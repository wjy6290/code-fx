// Tiny zero-dependency assertion harness (same output style as runtime/test.mjs: "ok ..." / "FAIL ...").
export function createHarness() {
  const lines = [];
  const failures = [];
  const ok = (line) => lines.push(`ok ${line}`);
  const fail = (line) => {
    failures.push(line);
    lines.push(`FAIL ${line}`);
  };
  const check = (condition, line) => {
    if (condition) ok(line);
    else fail(line);
    return !!condition;
  };
  const approx = (a, b, eps = 1e-9) => Number.isFinite(a) && Number.isFinite(b) && Math.abs(a - b) <= eps;
  const section = (title) => lines.push(`\n# ${title}`);
  const note = (text) => lines.push(`   ${text}`);
  return { lines, failures, ok, fail, check, approx, section, note };
}

export const fmt = (n, digits = 3) => Number(n).toFixed(digits);
export const nowMs = () => Number(process.hrtime.bigint() / 1000n) / 1000;