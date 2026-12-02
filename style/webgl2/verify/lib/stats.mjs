// Small statistics helpers shared by the WebGL2 verification runner (zero dependencies).
// Percentiles use linear interpolation between closest ranks (same convention as NumPy's
// default "linear" method), which is the convention documented in the generated report.

/** @param {number[]} values */
export function sortedCopy(values) {
  const out = values.filter((v) => typeof v === "number" && Number.isFinite(v));
  out.sort((a, b) => a - b);
  return out;
}

/**
 * Percentile of a **sorted** array (linear interpolation).
 * @param {number[]} sorted
 * @param {number} p 0..1
 */
export function quantileSorted(sorted, p) {
  if (!sorted.length) return null;
  if (sorted.length === 1) return sorted[0];
  const pos = (sorted.length - 1) * Math.min(1, Math.max(0, p));
  const lo = Math.floor(pos);
  const hi = Math.ceil(pos);
  if (lo === hi) return sorted[lo];
  return sorted[lo] + (sorted[hi] - sorted[lo]) * (pos - lo);
}

/**
 * Summarize a numeric sample set.
 * @param {number[]} values
 * @param {{p?: number, p999?: boolean}} [opts]
 */
export function summarize(values, opts = {}) {
  const sorted = sortedCopy(values);
  const n = values.length;
  if (!sorted.length) return { count: n, valid: 0, min: null, max: null, mean: null, median: null, p95: null, all: values };
  const sum = sorted.reduce((a, b) => a + b, 0);
  return {
    count: n,
    valid: sorted.length,
    min: sorted[0],
    max: sorted[sorted.length - 1],
    mean: sum / sorted.length,
    median: quantileSorted(sorted, 0.5),
    p95: quantileSorted(sorted, opts.p ?? 0.95),
    p99: quantileSorted(sorted, 0.99),
    sortedSample: sorted.length <= 400 ? sorted : undefined,
  };
}

/** Median of a plain array (convenience). */
export function median(values) {
  return summarize(values).median;
}

/** Round for report readability; keeps nulls intact. */
export function round(v, digits = 3) {
  if (typeof v !== "number" || !Number.isFinite(v)) return v;
  const f = 10 ** digits;
  return Math.round(v * f) / f;
}