// Minimal Chrome DevTools Protocol client built on Node's global WebSocket/fetch (Node >= 20).
// One browser-level WebSocket + flattened page sessions, as used by tools/cdp-shot.mjs.

import { setTimeout as sleep } from "node:timers/promises";

async function fetchJson(url, timeoutMs = 5000) {
  const res = await fetch(url, { signal: AbortSignal.timeout(timeoutMs) });
  if (!res.ok) throw new Error(`HTTP ${res.status} for ${url}`);
  return await res.json();
}

export class CDPClient {
  /** @param {WebSocket} ws @param {any} versionInfo @param {number} port */
  constructor(ws, versionInfo, port) {
    this.ws = ws;
    this.version = versionInfo;
    this.port = port;
    this.seq = 0;
    /** @type {Map<number, {resolve: Function, reject: Function, method: string, timer: any}>} */
    this.pending = new Map();
    /** @type {{sessionId: string|undefined, method: string, params: any, ts: number}[]} */
    this.events = [];
    /** Unexpected console errors / uncaught exceptions / log errors, newest last. */
    this.errors = [];
    /** @type {Map<string, Set<Function>>} */
    this.listeners = new Map();
    this.closed = false;
    this.closedReason = null;
    this._attach();
  }

  static async connect(port, { timeoutMs = 20000, label = "chrome" } = {}) {
    const deadline = Date.now() + timeoutMs;
    let versionInfo = null;
    let lastError = null;
    while (Date.now() < deadline) {
      try {
        versionInfo = await fetchJson(`http://127.0.0.1:${port}/json/version`, 2000);
        if (versionInfo?.webSocketDebuggerUrl) break;
      } catch (e) {
        lastError = e?.message ?? String(e);
      }
      await sleep(120);
    }
    if (!versionInfo?.webSocketDebuggerUrl) {
      throw new Error(`无法连接 Chrome DevTools (${label}, port ${port}): ${lastError ?? "no webSocketDebuggerUrl"}`);
    }
    const ws = new WebSocket(versionInfo.webSocketDebuggerUrl);
    await new Promise((resolve, reject) => {
      const onOpen = () => {
        ws.removeEventListener("error", onError);
        resolve(undefined);
      };
      const onError = (e) => {
        ws.removeEventListener("open", onOpen);
        reject(new Error(`DevTools WebSocket 连接失败: ${e?.message ?? e?.error?.message ?? String(e)}`));
      };
      ws.addEventListener("open", onOpen, { once: true });
      ws.addEventListener("error", onError, { once: true });
    });
    return new CDPClient(ws, versionInfo, port);
  }

  /** @param {string} method @param {any} params @param {string|undefined} sessionId @param {number} timeoutMs */
  send(method, params = {}, sessionId, timeoutMs = 60000) {
    if (this.closed) return Promise.reject(new Error(`CDP closed (${this.closedReason ?? "unknown"}) while sending ${method}`));
    const id = ++this.seq;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new Error(`CDP timeout after ${timeoutMs}ms: ${method}${sessionId ? ` (session ${sessionId.slice(0, 8)})` : ""}`));
      }, timeoutMs);
      this.pending.set(id, { resolve, reject, method, timer });
      try {
        this.ws.send(JSON.stringify({ id, method, params, ...(sessionId ? { sessionId } : {}) }));
      } catch (e) {
        clearTimeout(timer);
        this.pending.delete(id);
        reject(e);
      }
    });
  }

  on(method, fn) {
    let set = this.listeners.get(method);
    if (!set) this.listeners.set(method, (set = new Set()));
    set.add(fn);
    return () => set.delete(fn);
  }

  /** @param {string} method @param {number} timeoutMs */
  async waitEvent(method, timeoutMs = 15000, predicate = () => true) {
    const hit = this.events.findIndex((e) => e.method === method && predicate(e));
    if (hit >= 0) return this.events.splice(hit, 1)[0];
    return await new Promise((resolve) => {
      const off = this.on(method, (event) => {
        if (!predicate(event)) return;
        off();
        clearTimeout(timer);
        resolve(event);
      });
      const timer = setTimeout(() => {
        off();
        resolve(null);
      }, timeoutMs);
    });
  }

  _attach() {
    this.ws.addEventListener("message", (ev) => {
      let msg;
      try {
        msg = JSON.parse(ev.data);
      } catch {
        return;
      }
      if (typeof msg.id === "number" && this.pending.has(msg.id)) {
        const { resolve, reject, timer, method } = this.pending.get(msg.id);
        this.pending.delete(msg.id);
        clearTimeout(timer);
        if (msg.error) {
          reject(new Error(`${method}: ${msg.error.message ?? JSON.stringify(msg.error)}`));
        } else {
          resolve(msg.result ?? {});
        }
        return;
      }
      if (!msg.method) return;
      const event = { sessionId: msg.sessionId, method: msg.method, params: msg.params ?? {}, ts: Date.now() };
      this._recordError(event);
      const set = this.listeners.get(msg.method);
      if (set) for (const fn of [...set]) fn(event);
      const generic = this.listeners.get("*");
      if (generic) for (const fn of [...generic]) fn(event);
      // Keep a small bounded buffer for waitEvent(); console traffic is dropped to save memory.
      if (!msg.method.startsWith("Runtime.consoleAPICalled")) {
        this.events.push(event);
        if (this.events.length > 2000) this.events.splice(0, this.events.length - 2000);
      }
    });
    this.ws.addEventListener("close", () => {
      this.closed = true;
      this.closedReason = "websocket closed";
      for (const [, p] of this.pending) {
        clearTimeout(p.timer);
        p.reject(new Error(`CDP closed while waiting for ${p.method}`));
      }
      this.pending.clear();
    });
    this.ws.addEventListener("error", () => {
      /* surfaced through close/pending rejections */
    });
  }

  _recordError(event) {
    const { method, params, sessionId } = event;
    if (method === "Runtime.consoleAPICalled") {
      if (params.type !== "error") return;
      const text = (params.args ?? [])
        .map((a) => {
          if (a == null) return "";
          if (a.value !== undefined) return typeof a.value === "string" ? a.value : safeJson(a.value);
          if (a.description) return String(a.description).split("\n").slice(0, 3).join(" ");
          return a.type ?? "";
        })
        .join(" ");
      this.errors.push({ kind: "console.error", sessionId, ts: event.ts, text: text.slice(0, 2000), url: params.stackTrace?.callFrames?.[0]?.url ?? null });
      return;
    }
    if (method === "Runtime.exceptionThrown") {
      const d = params.exceptionDetails ?? {};
      const desc = d.exception?.description ? String(d.exception.description).split("\n").slice(0, 8).join("\n") : null;
      this.errors.push({
        kind: "exception",
        sessionId,
        ts: event.ts,
        text: (d.exception?.value ?? d.text ?? "uncaught exception") + (desc ? `\n${desc}` : ""),
        url: d.url ?? null,
        line: d.lineNumber,
        column: d.columnNumber,
      });
      return;
    }
    if (method === "Log.entryAdded") {
      if (params.entry?.level !== "error") return;
      this.errors.push({
        kind: "log.error",
        sessionId,
        ts: event.ts,
        text: String(params.entry.text ?? "").slice(0, 2000),
        url: params.entry.url ?? null,
        line: params.entry.lineNumber,
        source: params.entry.source,
      });
    }
  }

  /** Create + attach a page target and configure Runtime/Log/Page domains. */
  async newPage({ label = "page", viewport = { width: 1200, height: 800, deviceScaleFactor: 1 } } = {}) {
    const { targetId } = await this.send("Target.createTarget", { url: "about:blank" });
    const { sessionId } = await this.send("Target.attachToTarget", { targetId, flatten: true });
    const page = new PageSession(this, sessionId, targetId, label);
    await page.init({ viewport });
    return page;
  }

  async close() {
    if (this.closed) return;
    try {
      await this.send("Browser.close", {}, undefined, 4000);
    } catch {
      /* best effort */
    }
    try {
      this.ws.close();
    } catch {
      /* ignore */
    }
  }
}

export class PageSession {
  /**
   * @param {CDPClient} client
   * @param {string} sessionId
   * @param {string} targetId
   * @param {string} label
   */
  constructor(client, sessionId, targetId, label) {
    this.client = client;
    this.sessionId = sessionId;
    this.targetId = targetId;
    this.label = label;
    this.consoleErrors = [];
    this.exceptions = [];
    this.logErrors = [];
    this._off = null;
  }

  async init({ viewport }) {
    this._off = this.client.on("*", (event) => {
      if (event.sessionId !== this.sessionId) return;
      if (event.method === "Runtime.consoleAPICalled" && event.params.type === "error") this.consoleErrors.push(event);
      if (event.method === "Runtime.exceptionThrown") this.exceptions.push(event);
      if (event.method === "Log.entryAdded" && event.params.entry?.level === "error") this.logErrors.push(event);
    });
    await this.send("Page.enable", {});
    await this.send("Runtime.enable", {});
    await this.send("Log.enable", {});
    if (viewport) {
      await this.send("Emulation.setDeviceMetricsOverride", {
        width: viewport.width,
        height: viewport.height,
        deviceScaleFactor: viewport.deviceScaleFactor ?? 1,
        mobile: false,
      });
    }
  }

  send(method, params = {}, timeoutMs = 60000) {
    return this.client.send(method, params, this.sessionId, timeoutMs);
  }

  /** Navigate and wait for the document to reach readyState=complete. */
  async navigate(url, { timeoutMs = 20000 } = {}) {
    const started = Date.now();
    await this.send("Page.navigate", { url }, timeoutMs);
    // Wait for load (poll readyState; works across execution-context swaps).
    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
      try {
        const state = await this.ev("({ ready: document.readyState, url: location.href })", { timeoutMs: 5000 });
        if (state?.ready === "complete" && String(state.url).startsWith("http")) {
          return { url: state.url, ms: Date.now() - started };
        }
      } catch {
        /* execution context may still be swapping */
      }
      await sleep(80);
    }
    throw new Error(`页面加载超时 (${timeoutMs}ms): ${url}`);
  }

  /**
   * Evaluate an expression in the page.
   * @param {string} expression
   * @param {{awaitPromise?: boolean, returnByValue?: boolean, timeoutMs?: number, silentExceptions?: boolean}} [opts]
   */
  async ev(expression, opts = {}) {
    const { awaitPromise = true, returnByValue = true, timeoutMs = 60000, silentExceptions = false } = opts;
    const res = await this.send(
      "Runtime.evaluate",
      { expression, awaitPromise, returnByValue, userGesture: false, includeCommandLineAPI: false },
      timeoutMs
    );
    if (res.exceptionDetails) {
      const d = res.exceptionDetails;
      const desc = d.exception?.description ? String(d.exception.description).split("\n").slice(0, 5).join("\n") : "";
      const error = new Error(`页面异常: ${d.text}${desc ? `\n${desc}` : ""}`);
      error.exceptionDetails = d;
      if (silentExceptions) return { __exception: true, text: d.text, description: desc };
      throw error;
    }
    if (returnByValue) return res.result?.value;
    return res.result;
  }

  /** Poll a JS expression until truthy (or timeout). Returns the last value. */
  async waitFor(expression, { timeoutMs = 15000, intervalMs = 100, label = expression } = {}) {
    const deadline = Date.now() + timeoutMs;
    let last;
    while (Date.now() < deadline) {
      try {
        last = await this.ev(expression, { timeoutMs: 5000 });
        if (last) return last;
      } catch {
        /* page may be navigating; retry */
      }
      await sleep(intervalMs);
    }
    throw new Error(`等待条件超时 (${timeoutMs}ms): ${label}（最后值: ${safeJson(last)?.slice(0, 300)}）`);
  }

  /**
   * @param {{format?: "png"|"jpeg", clip?: {x:number,y:number,width:number,height:number,scale?:number}, captureBeyondViewport?: boolean, timeoutMs?: number}} [opts]
   * @returns {Promise<Buffer>}
   */
  async screenshot(opts = {}) {
    const { format = "png", clip, captureBeyondViewport = false, timeoutMs = 30000 } = opts;
    const params = { format, fromSurface: true, captureBeyondViewport };
    if (clip) params.clip = { scale: 1, ...clip };
    const res = await this.send("Page.captureScreenshot", params, timeoutMs);
    return Buffer.from(res.data, "base64");
  }

  async close() {
    this._off?.();
    try {
      await this.client.send("Target.closeTarget", { targetId: this.targetId }, undefined, 8000);
    } catch {
      /* ignore */
    }
  }
}

function safeJson(v) {
  if (v === undefined) return "undefined";
  try {
    return typeof v === "string" ? v : JSON.stringify(v);
  } catch {
    return String(v);
  }
}