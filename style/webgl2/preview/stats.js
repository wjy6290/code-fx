// Rolling-window statistics for the WebGL2 preview HUD.
// Zero dependencies; numbers only, no DOM access.
//
// Sample windows are small (<= 240 entries) and rendered at ~4 Hz, so the
// straightforward sort-based quantile implementation is plenty fast.

/** Fixed-capacity FIFO of finite numbers with median / p95 summaries. */
export class StatWindow {
  constructor(capacity = 240) {
    this.capacity = Math.max(2, Math.floor(capacity) || 2);
    /** @type {number[]} */
    this._values = [];
  }

  push(value) {
    if (!Number.isFinite(value)) return;
    this._values.push(value);
    if (this._values.length > this.capacity) {
      this._values.splice(0, this._values.length - this.capacity);
    }
  }

  clear() {
    this._values.length = 0;
  }

  get size() {
    return this._values.length;
  }

  get last() {
    return this._values.length ? this._values[this._values.length - 1] : null;
  }

  /** Sorted copy (ascending). */
  sorted() {
    return this._values.slice().sort((a, b) => a - b);
  }

  /** Linear-interpolated quantile in [0, 1]; `null` when empty. */
  quantile(q) {
    const n = this._values.length;
    if (!n) return null;
    const sorted = this.sorted();
    const pos = Math.min(1, Math.max(0, q)) * (n - 1);
    const lo = Math.floor(pos);
    const hi = Math.ceil(pos);
    if (lo === hi) return sorted[lo];
    return sorted[lo] + (sorted[hi] - sorted[lo]) * (pos - lo);
  }

  median() {
    return this.quantile(0.5);
  }

  p95() {
    return this.quantile(0.95);
  }

  /** Human/JSON friendly summary; all timings in milliseconds. */
  summary() {
    const n = this._values.length;
    if (!n) {
      return { samples: 0, medianMs: null, p95Ms: null, minMs: null, maxMs: null, lastMs: null };
    }
    const sorted = this.sorted();
    return {
      samples: n,
      medianMs: this.quantile(0.5),
      p95Ms: this.quantile(0.95),
      minMs: sorted[0],
      maxMs: sorted[n - 1],
      lastMs: this._values[n - 1],
    };
  }
}

/** Fixed decimal string, or em dash for non-finite input. */
export function fmtNum(value, digits = 2) {
  return Number.isFinite(value) ? value.toFixed(digits) : "—";
}

/** "1.23 ms" / "—". */
export function fmtMs(value, digits = 2) {
  return Number.isFinite(value) ? `${value.toFixed(digits)} ms` : "—";
}