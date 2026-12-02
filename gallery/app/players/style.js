// gallery/app/players/style.js —— 多来源画廊的浏览器侧「风格播放层」。
//
// 对应契约：gallery/sources/CONTRACT.md §1（统一播放器契约）与 §3（WebGL2 共享渲染池）。
// 这里只做三件事：
//   1. createCanvas2dPlayer(entry, { canvas, seed, palette }) —— Canvas2D 条目的最小播放器包装：
//      幂等 dispose、能力字段透传、异常原样上抛（宿主可 try/catch，不会被吞）。
//   2. detectWebgl2() —— 一次性 WebGL2 能力探测（缓存结果），失败给可读 reason，永不抛异常。
//   3. createWebglPool({ maxContexts, onChange, onStats }) —— 共享 WebGL2 渲染池：
//      长期存活的 offscreen WebGL2 canvas ≤ maxContexts；租约排队 + 按优先级抢占；
//      release 释放条目实例；webglcontextlost 标记并腾出容量；失败返回可读错误状态。
//
// 设计约束：
//   * import 期不访问 DOM、不创建 canvas/context（Node/SSR 里 import 也安全），无第三方依赖。
//   * 所有宿主回调（onChange/onStats/onGranted/...）抛错都不会把池搞崩。
//   * 条目实例的 render 异常不吞：打上条目 id 后重抛，宿主必须自己捕获。
//
// 宿主用法（画廊主会话）：
//   const pool = createWebglPool({ maxContexts: 4, onChange: (s) => ui.setStats(s) });
//   const lease = pool.acquire({ entry, canvasSize: entry.size, seed: 1, palette, priority: PRIORITY.thumbnail });
//   // 卡片可见且拿到 lease 后，每帧：lease.render(t); ctx2d.drawImage(lease.canvas, ...);
//   // 离开视口：pool.release(lease)（或 lease.dispose()，二者等价且幂等）。
//   详细说明见同目录 README.md。

/** 优先级约定：数字越小越优先。0 = 详情/对照，5 = 缩略图。 */
export const PRIORITY = Object.freeze({ detail: 0, compare: 0, thumbnail: 5, default: 5 });

// ---------------------------------------------------------------------------
// 小工具
// ---------------------------------------------------------------------------

const RENDERER_TAG = "[style]";

function describeError(err) {
  if (err == null) return "未知错误";
  if (typeof err === "string") return err;
  if (err instanceof Error) return err.message || String(err);
  try {
    return String(err);
  } catch {
    return "无法读取的错误对象";
  }
}

/** 把条目 id / 阶段拼进错误信息，保留原始错误为 cause，方便宿主定位是哪个条目坏了。 */
function annotateError(err, entry, phase) {
  const id = entry && typeof entry === "object" && entry.id != null ? String(entry.id) : "未知条目";
  const message = `${RENDERER_TAG} ${id} ${phase}失败：${describeError(err)}`;
  const out = new Error(message);
  out.cause = err;
  out.entryId = entry && entry.id != null ? String(entry.id) : undefined;
  out.phase = phase;
  if (err && typeof err === "object" && typeof err.stack === "string") {
    const head = `${message}\n    at ${id} ${phase}`;
    const tail = err.stack.split("\n").slice(1).join("\n");
    out.stack = tail ? `${head}${tail ? "\n" + tail : ""}` : head;
  }
  return out;
}

/** canvasSize 归一化为 [正整数, 正整数]；非法返回 null。 */
function normalizeSize(size) {
  if (!size || typeof size !== "object" || typeof size.length !== "number" || size.length < 2) return null;
  const w = Number(size[0]);
  const h = Number(size[1]);
  if (!Number.isFinite(w) || !Number.isFinite(h) || w < 1 || h < 1) return null;
  return [Math.max(1, Math.floor(w)), Math.max(1, Math.floor(h))];
}

/** 条目声明的能力；未声明视为 seed/palette 都支持（CONTRACT §1）。 */
function entryCapabilities(entry) {
  const c = entry && typeof entry === "object" ? entry.capabilities : null;
  return {
    seed: !c || c.seed !== false,
    palette: !c || c.palette !== false,
  };
}

/** 按能力/是否有值组装 create 参数：palette 只在条目声明支持且确实传入时给。 */
function buildCreateOptions(entry, base) {
  const caps = entryCapabilities(entry);
  const out = {};
  if (base.canvas) out.canvas = base.canvas;
  if (caps.seed && base.seed !== undefined) out.seed = base.seed;
  if (caps.palette && Array.isArray(base.palette) && base.palette.length) out.palette = base.palette;
  return { options: out, capabilities: caps };
}

// ---------------------------------------------------------------------------
// 1. WebGL2 能力探测
// ---------------------------------------------------------------------------

/** 模块级缓存：同一页面只探测一次（探测会创建一个临时 context，随即主动丢弃）。 */
let webgl2Probe = null;

/**
 * 探测当前环境能否使用 WebGL2。只探测一次并缓存。
 * @returns {{ ok: boolean, reason?: string }}
 */
export function detectWebgl2() {
  if (webgl2Probe) return webgl2Probe;

  try {
    if (typeof document === "undefined" || !document || typeof document.createElement !== "function") {
      webgl2Probe = { ok: false, reason: "无 DOM 环境：无法创建 canvas 探测 WebGL2" };
      return webgl2Probe;
    }
    if (typeof window === "undefined" || !window) {
      webgl2Probe = { ok: false, reason: "无 window 环境：无法探测 WebGL2" };
      return webgl2Probe;
    }
    if (typeof window.WebGL2RenderingContext === "undefined") {
      webgl2Probe = { ok: false, reason: "浏览器未实现 WebGL2（缺少 WebGL2RenderingContext）" };
      return webgl2Probe;
    }

    let canvas = null;
    let gl = null;
    try {
      canvas = document.createElement("canvas");
      canvas.width = 1;
      canvas.height = 1;
      gl = canvas.getContext("webgl2");
    } catch (err) {
      webgl2Probe = { ok: false, reason: `WebGL2 被浏览器设置/策略禁用：${describeError(err)}` };
      return webgl2Probe;
    }

    if (!gl) {
      webgl2Probe = {
        ok: false,
        reason: "浏览器未提供 WebGL2 上下文（可能被禁用、GPU 在驱动黑名单里，或运行环境不支持）",
      };
      return webgl2Probe;
    }

    let lost = false;
    try {
      lost = typeof gl.isContextLost === "function" && gl.isContextLost();
    } catch {
      lost = false;
    }
    if (lost) {
      webgl2Probe = { ok: false, reason: "WebGL2 上下文创建后立即丢失（GPU 进程/驱动异常）" };
      return webgl2Probe;
    }

    // 探针只用一次：主动丢弃这个 context，避免占用浏览器的 WebGL 上下文配额。
    try {
      const loseExt = gl.getExtension("WEBGL_lose_context");
      if (loseExt && typeof loseExt.loseContext === "function") loseExt.loseContext();
    } catch {
      /* 丢弃探针失败不影响结论 */
    }
    try {
      canvas.width = 0;
      canvas.height = 0;
    } catch {
      /* 忽略 */
    }
    webgl2Probe = { ok: true };
    return webgl2Probe;
  } catch (err) {
    // 「不得抛异常」：任何意外都折算成可读的不可用状态。
    webgl2Probe = { ok: false, reason: `WebGL2 探测异常：${describeError(err)}` };
    return webgl2Probe;
  }
}

// ---------------------------------------------------------------------------
// 2. Canvas2D 播放器包装
// ---------------------------------------------------------------------------

/**
 * 包装一个 Canvas2D 契约条目。
 *
 * @param {object} entry  CONTRACT §1 条目（必须有 create）
 * @param {{ canvas: HTMLCanvasElement, seed?: number, palette?: string[] }} options
 * @returns {{
 *   id: string, size: number[]|null, origin: number[]|null, duration: number, loop: boolean,
 *   capabilities: { seed: boolean, palette: boolean }, canvas: HTMLCanvasElement,
 *   disposed: boolean, error: Error|null,
 *   render(t: number): unknown, dispose(): void
 * }}
 */
export function createCanvas2dPlayer(entry, options = {}) {
  if (!entry || typeof entry !== "object") {
    throw new TypeError(`${RENDERER_TAG} createCanvas2dPlayer: 第一个参数必须是契约条目对象`);
  }
  if (typeof entry.create !== "function") {
    throw new TypeError(`${RENDERER_TAG} createCanvas2dPlayer: 条目 ${entry.id ?? "?"} 缺少 create({ canvas, seed, palette })`);
  }
  const { canvas } = options || {};
  if (!canvas || typeof canvas.getContext !== "function") {
    throw new TypeError(`${RENDERER_TAG} createCanvas2dPlayer: 条目 ${entry.id ?? "?"} 需要传入 { canvas }`);
  }
  const capabilities = entryCapabilities(entry);
  // 宿主（画廊主 app）不会替 Canvas2D 条目设置 canvas 尺寸：由播放器在 create 前按条目原生尺寸初始化，
  // 避免卡片 canvas 停在默认 300×150 被拉伸。若宿主已设成别的尺寸，这里以契约 size 为准。
  if (Array.isArray(entry.size) && entry.size.length === 2) {
    const w = Math.max(1, Math.floor(Number(entry.size[0]) || 0));
    const h = Math.max(1, Math.floor(Number(entry.size[1]) || 0));
    try {
      if (canvas.width !== w) canvas.width = w;
      if (canvas.height !== h) canvas.height = h;
    } catch {
      /* 某些 mock canvas 不允许改尺寸；条目仍可自己处理 */
    }
  }
  const createArgs = buildCreateOptions(entry, {
    canvas,
    seed: options.seed,
    palette: options.palette,
  }).options;

  let instance = null;
  try {
    instance = entry.create(createArgs);
  } catch (err) {
    throw annotateError(err, entry, "create");
  }
  if (!instance || typeof instance.render !== "function") {
    throw new TypeError(`${RENDERER_TAG} 条目 ${entry.id ?? "?"} 的 create() 必须返回 { render(t), dispose() }`);
  }

  let disposed = false;
  const player = {
    id: entry.id,
    name: entry.name,
    category: entry.category,
    duration: entry.duration,
    loop: !!entry.loop,
    size: Array.isArray(entry.size) ? [entry.size[0], entry.size[1]] : null,
    origin: Array.isArray(entry.origin) ? [entry.origin[0], entry.origin[1]] : null,
    capabilities,
    canvas,
    disposed: false,
    error: null,
    /** 画一帧；t>=duration/负值等由条目自己按契约处理。dispose 之后调用为安全 no-op。 */
    render(t) {
      if (disposed) return false;
      try {
        instance.render(t);
        return true;
      } catch (err) {
        const wrapped = annotateError(err, entry, "render");
        player.error = wrapped;
        throw wrapped;
      }
    },
    /** 幂等：第一次释放条目资源，之后调用不再有任何副作用。 */
    dispose() {
      if (disposed) return;
      disposed = true;
      player.disposed = true;
      const inst = instance;
      instance = null;
      if (inst && typeof inst.dispose === "function") {
        try {
          inst.dispose();
        } catch (err) {
          const wrapped = annotateError(err, entry, "dispose");
          player.error = wrapped;
          throw wrapped;
        }
      }
    },
  };
  return player;
}

// ---------------------------------------------------------------------------
// 3. WebGL2 共享渲染池
// ---------------------------------------------------------------------------

const GL_CONTEXT_ATTRIBUTES = Object.freeze({
  alpha: true,
  antialias: false,
  depth: false,
  stencil: false,
  premultipliedAlpha: true,
  preserveDrawingBuffer: false,
  powerPreference: "default",
});

function safeCall(fn, ...args) {
  if (typeof fn !== "function") return;
  try {
    fn(...args);
  } catch {
    // 宿主回调抛错不应打断池状态机（错误仍会通过 stats/error 事件可见）。
  }
}

/**
 * 共享 WebGL2 渲染池。
 *
 * @param {{ maxContexts?: number, onChange?: (stats, event?) => void, onStats?: (stats) => void }} [options]
 * @returns {{
 *   maxContexts: number, disposed: boolean, available: boolean, unavailableReason: string|null,
 *   lastError: string|null,
 *   acquire(req: object): object|null,
 *   release(lease: object): void,
 *   stats(): { contexts: number, active: number, queued: number, lost: number, available: number },
 *   dispose(): void,
 *   debugContexts(): WebGL2RenderingContext[],
 *   debugSlots(): object[]
 * }}
 */
export function createWebglPool(options = {}) {
  const opts = options && typeof options === "object" ? options : {};
  let maxContexts = Number(opts.maxContexts);
  if (!Number.isFinite(maxContexts) || maxContexts < 1) maxContexts = 4;
  maxContexts = Math.max(1, Math.floor(maxContexts));

  const onChange = typeof opts.onChange === "function" ? opts.onChange : null;
  const onStats = typeof opts.onStats === "function" ? opts.onStats : null;

  const probe = detectWebgl2();
  let disposed = false;
  let lostTotal = 0;
  let lastError = null;
  let seq = 0;

  /** @type {Set<object>} 持有一个存活 WebGL2 context 的槽位 */
  const slots = new Set();
  /** @type {Set<object>} 当前生效租约 */
  const leases = new Set();
  /** @type {object[]} 排队中的 acquire 请求 */
  const queue = [];
  /** @type {WeakMap<object, {slot: object, instance: object|null}>} */
  const leaseMeta = new WeakMap();

  function snapshot() {
    let contexts = 0;
    for (const slot of slots) if (!slot.lost && slot.gl) contexts++;
    const unavailable = !probe.ok || disposed;
    return {
      contexts,
      active: leases.size,
      queued: queue.length,
      lost: lostTotal,
      available: unavailable ? 0 : Math.max(0, maxContexts - contexts),
    };
  }

  // 通知异步批量派发：宿主（画廊）经常在 onChange 里同步重试 acquire，如果池在 acquire/release
  // 内部同步回调，会造成重入（同一次 acquire 被递归重试、甚至一次卡片拿到多个租约）。
  // 因此所有 onChange/onStats 都排到微任务里统一 flush；事件按发生顺序保留，stats 取 flush 时刻快照。
  let notifyScheduled = false;
  const pendingEvents = [];
  function emit(type, extra) {
    pendingEvents.push({ type, extra: extra || null });
    if (notifyScheduled) return;
    notifyScheduled = true;
    const schedule = typeof queueMicrotask === "function" ? queueMicrotask : (fn) => Promise.resolve().then(fn);
    schedule(() => {
      notifyScheduled = false;
      const events = pendingEvents.splice(0);
      const stats = snapshot();
      if (onStats) safeCall(onStats, stats);
      if (onChange) {
        for (const item of events) safeCall(onChange, stats, { type: item.type, stats, ...(item.extra || {}) });
      }
    });
  }

  function setError(message) {
    lastError = message;
  }

  /**
   * 抢占/丢失时把宿主手里的 lease.canvas 换成该租约自己的冻结副本（或空白副本），
   * 避免槽位立即复用时，宿主卡片画到「别人的」画面上。
   */
  function detachLeaseCanvas(lease, slot, keepLastFrame = true) {
    if (!lease || !slot) return;
    try {
      const frozen = document.createElement("canvas");
      frozen.width = slot.size[0];
      frozen.height = slot.size[1];
      if (keepLastFrame) {
        try {
          frozen.getContext("2d").drawImage(slot.canvas, 0, 0);
        } catch {
          /* 上下文已丢失时可能拷贝失败，留空白 */
        }
      }
      lease.canvas = frozen;
    } catch {
      /* 极端环境创建 canvas 失败则保持原引用 */
    }
  }

  function disposeInstance(instance, entry, phase) {
    if (!instance) return;
    if (typeof instance.dispose !== "function") return;
    try {
      instance.dispose();
    } catch (err) {
      setError(describeError(err));
      emit("error", { phase, entryId: entry && entry.id, error: annotateError(err, entry, phase) });
    }
  }

  function detachSlot(slot) {
    if (slot.canvas && slot.onContextLost) {
      try {
        slot.canvas.removeEventListener("webglcontextlost", slot.onContextLost, false);
      } catch {
        /* ignore */
      }
    }
    slot.onContextLost = null;
  }

  function releaseGl(slot) {
    try {
      if (slot.gl) {
        const ext = slot.gl.getExtension("WEBGL_lose_context");
        if (ext && typeof ext.loseContext === "function") ext.loseContext();
      }
    } catch {
      /* 上下文已丢失/已释放时丢扩展可能失败，忽略 */
    }
    slot.gl = null;
    try {
      if (slot.canvas) {
        slot.canvas.width = 0;
        slot.canvas.height = 0;
      }
    } catch {
      /* ignore */
    }
  }

  function teardownSlot(slot) {
    detachSlot(slot);
    disposeInstance(slot.instance, slot.entry, "slot-dispose");
    slot.instance = null;
    releaseGl(slot);
    slots.delete(slot);
    slot.lease = null;
  }

  function handleContextLost(slot, ev) {
    if (ev && typeof ev.preventDefault === "function") {
      try {
        ev.preventDefault();
      } catch {
        /* ignore */
      }
    }
    if (slot.lost) return;
    slot.lost = true;
    lostTotal++;
    const lease = slot.lease;
    const meta = lease ? leaseMeta.get(lease) : null;
    detachSlot(slot);
    slots.delete(slot);
    slot.lease = null;
    if (lease) {
      lease.lost = true;
      lease.released = true;
      lease.state = "lost";
      detachLeaseCanvas(lease, slot, true); // 宿主继续 drawImage 时看到的是最后画面/空白，而不是被回收的 canvas
      if (typeof lease.onLost === "function") safeCall(lease.onLost, lease);
    }
    if (meta) {
      leaseMeta.delete(lease);
      disposeInstance(meta.instance, meta.entry, "contextlost-dispose");
      meta.instance = null;
      meta.slot = null;
      leases.delete(lease);
    }
    setError("WebGL2 上下文丢失，租约已失效，需要重新 acquire");
    releaseGl(slot);
    emit("contextlost", { lease: lease || null });
    pump();
  }

  function createSlot(size) {
    const canvas = document.createElement("canvas");
    canvas.width = size[0];
    canvas.height = size[1];
    let gl = null;
    try {
      gl = canvas.getContext("webgl2", GL_CONTEXT_ATTRIBUTES);
    } catch (err) {
      setError(`创建 WebGL2 上下文失败：${describeError(err)}`);
      emit("error", { phase: "context-create", error: err });
      return null;
    }
    if (!gl) {
      setError("创建 WebGL2 上下文失败：getContext('webgl2') 返回 null");
      return null;
    }
    const slot = { id: ++seq, canvas, gl, size: [size[0], size[1]], entry: null, instance: null, lease: null, lost: false, onContextLost: null };
    slot.onContextLost = (ev) => handleContextLost(slot, ev);
    try {
      canvas.addEventListener("webglcontextlost", slot.onContextLost, false);
    } catch {
      /* 某些离屏环境可能不支持事件，池仍可工作 */
    }
    slots.add(slot);
    return slot;
  }

  function resizeSlot(slot, size) {
    if (slot.size[0] === size[0] && slot.size[1] === size[1]) return;
    slot.canvas.width = size[0];
    slot.canvas.height = size[1];
    slot.size = [size[0], size[1]];
  }

  function findIdleSlot(size) {
    let fallback = null;
    for (const slot of slots) {
      if (slot.lost || slot.lease || slot.instance) continue;
      if (slot.size[0] === size[0] && slot.size[1] === size[1]) return slot;
      if (!fallback) fallback = slot;
    }
    return fallback;
  }

  function pickVictim(priority) {
    let victim = null;
    for (const lease of leases) {
      const meta = leaseMeta.get(lease);
      if (!meta || !meta.slot) continue;
      if (!(lease.priority > priority)) continue; // 更小数字=更高优先级；只有严格更低优先级的才可抢占
      if (!victim || lease.priority > victim.priority || (lease.priority === victim.priority && lease.order > victim.order)) {
        victim = lease;
      }
    }
    return victim;
  }

  function evict(lease, cause) {
    const meta = leaseMeta.get(lease);
    if (!meta) return false;
    leaseMeta.delete(lease);
    leases.delete(lease);
    lease.evicted = true;
    lease.released = true;
    lease.state = "evicted";
    const { slot, instance } = meta;
    if (slot) detachLeaseCanvas(lease, slot, true); // 先把宿主的 canvas 换成冻结帧，再复用槽位
    disposeInstance(instance, meta.entry, "evict-dispose");
    meta.instance = null;
    if (slot) {
      slot.instance = null;
      slot.lease = null;
    }
    if (typeof lease.onEvicted === "function") safeCall(lease.onEvicted, lease);
    emit("preempted", { victim: lease, cause: cause || "priority" });
    return true;
  }

  function instantiate(entry, slot, request) {
    const caps = entryCapabilities(entry);
    const createOptions = { canvas: slot.canvas };
    if (caps.seed && request.seed !== undefined) createOptions.seed = request.seed;
    if (caps.palette && request.palette) createOptions.palette = request.palette;
    const instance = entry.create(createOptions);
    if (!instance || typeof instance.render !== "function") {
      throw new TypeError(`条目 ${entry.id ?? "?"} 的 create() 必须返回 { render(t), dispose() }`);
    }
    return { instance, caps };
  }

  function grantOnSlot(slot, request) {
    slot.entry = request.entry;
    let built = null;
    try {
      built = instantiate(request.entry, slot, request);
    } catch (err) {
      slot.entry = null;
      const message = describeError(err);
      setError(`条目 ${request.entry.id ?? "?"} 创建失败：${message}`);
      emit("error", { phase: "entry-create", entryId: request.entry.id, error: annotateError(err, request.entry, "create") });
      if (typeof request.onError === "function") safeCall(request.onError, annotateError(err, request.entry, "create"));
      return null;
    }
    const lease = {
      canvas: slot.canvas,
      priority: request.priority,
      entryId: request.entry.id,
      size: [slot.size[0], slot.size[1]],
      seed: request.seed,
      palette: request.palette,
      lost: false,
      evicted: false,
      released: false,
      error: null,
      state: "active",
      order: request.order,
      onEvicted: request.onEvicted,
      onLost: request.onLost,
      /** 画一帧。t>=duration 由条目自己清空；本租约释放/被抢占/上下文丢失后为安全 no-op。 */
      render(t) {
        if (lease.released || !built || !built.instance) return false;
        try {
          built.instance.render(t);
          return true;
        } catch (err) {
          const wrapped = annotateError(err, request.entry, "render");
          lease.error = wrapped;
          setError(describeError(err));
          emit("rendererror", { lease, entryId: request.entry.id, error: wrapped });
          throw wrapped;
        }
      },
      /** 等价于 pool.release(lease)，幂等。 */
      dispose() {
        release(lease);
      },
    };
    slot.instance = built.instance;
    slot.lease = lease;
    leaseMeta.set(lease, { slot, instance: built.instance, entry: request.entry, capabilities: built.caps });
    leases.add(lease);
    emit("grant", { lease, entryId: request.entry.id, priority: request.priority });
    return lease;
  }

  /**
   * 尝试立刻满足一个请求。
   * @returns {{lease: object} | {retry: true} | {failed: true}} retry=暂时没容量可排队；failed=条目/上下文创建失败
   */
  function tryGrant(request) {
    if (disposed || !probe.ok) return { retry: true };

    let slot = findIdleSlot(request.size);
    if (slot) {
      resizeSlot(slot, request.size);
      const lease = grantOnSlot(slot, request);
      return lease ? { lease } : { failed: true };
    }
    if (slots.size < maxContexts) {
      slot = createSlot(request.size);
      if (!slot) return { failed: true };
      const lease = grantOnSlot(slot, request);
      return lease ? { lease } : { failed: true };
    }
    const victim = pickVictim(request.priority);
    if (victim) {
      const victimMeta = leaseMeta.get(victim);
      const victimSlot = victimMeta && victimMeta.slot;
      if (victimSlot) {
        evict(victim, "priority");
        resizeSlot(victimSlot, request.size);
        const lease = grantOnSlot(victimSlot, request);
        return lease ? { lease } : { failed: true };
      }
    }
    return { retry: true };
  }

  /** 按优先级顺序把排队请求发出去（release / 上下文丢失后调用）。 */
  let pumping = false;
  function pump() {
    if (disposed || !probe.ok || pumping) return;
    pumping = true;
    try {
      while (queue.length) {
        queue.sort((a, b) => a.priority - b.priority || a.order - b.order);
        const request = queue[0];
        const result = tryGrant(request);
        if (result.lease) {
          queue.shift();
          if (typeof request.onGranted === "function") safeCall(request.onGranted, result.lease);
        } else if (result.failed) {
          queue.shift(); // 创建失败不排队重试，避免死循环；宿主已通过 error 事件/onError 得到可读原因
        } else {
          return;
        }
      }
    } finally {
      pumping = false;
    }
  }

  /**
   * 申请一个租约。能立刻拿到时返回 lease；被排队或不可用时返回 null（并用 onChange 事件通知）。
   * 说明：只有提供 onGranted 的请求会真正进池内队列（空闲槽出现时同步回调交付 lease）；
   * 不提供 onGranted 的宿主应把 null 当作「稍后重试」，在 onChange 触发后重新 acquire 即可
   * （池不会积累无人认领的排队租约）。通知（onChange/onStats）统一异步批量派发。
   * @param {{ entry: object, canvasSize: number[], seed?: number, palette?: string[], priority?: number,
   *          onGranted?: (lease: object) => void, onError?: (err: Error) => void,
   *          onEvicted?: (lease: object) => void, onLost?: (lease: object) => void }} request
   */
  function acquire(request = {}) {
    if (disposed) {
      setError("WebGL2 池已 dispose，不能再 acquire");
      return null;
    }
    if (!probe.ok) {
      setError(probe.reason || "WebGL2 不可用");
      return null;
    }
    const entry = request.entry;
    if (!entry || typeof entry !== "object" || typeof entry.create !== "function") {
      setError("acquire: entry 必须是带 create() 的契约条目");
      return null;
    }
    const size = normalizeSize(request.canvasSize);
    if (!size) {
      setError("acquire: canvasSize 必须是 [宽, 高] 正整数");
      return null;
    }
    let priority = Number(request.priority);
    if (!Number.isFinite(priority)) priority = PRIORITY.default;

    const queued = {
      entry,
      size,
      seed: request.seed,
      palette: request.palette,
      priority,
      order: ++seq,
      onGranted: request.onGranted,
      onError: request.onError,
      onEvicted: request.onEvicted,
      onLost: request.onLost,
    };

    const result = tryGrant(queued);
    if (result.lease) return result.lease;
    if (result.failed) return null; // 已 emit error / lastError，不排队

    // 只有带 onGranted 回调的请求才真正进队列：槽位空出来时池会把 lease 直接交给它。
    // 没带回调的宿主（如画廊主 app）用「onChange 后重试 acquire」模式，这里不排队，
    // 否则会积累永远无人认领的租约。失败本身不 emit，避免宿主在 onChange 里同步重试造成事件风暴。
    if (typeof request.onGranted === "function") {
      queue.push(queued);
      emit("queued", { entryId: entry.id, priority, canvasSize: size });
    } else {
      setError("WebGL2 池已满且没有空闲 context；请在 onChange 之后重试 acquire");
    }
    return null;
  }

  function release(lease) {
    if (!lease || typeof lease !== "object") return;
    if (disposed) return;
    const meta = leaseMeta.get(lease);
    if (!meta) return; // 已释放 / 已被抢占 / 上下文丢失后自动失效 —— 幂等
    leaseMeta.delete(lease);
    leases.delete(lease);
    lease.released = true;
    lease.state = "released";
    const { slot, instance } = meta;
    disposeInstance(instance, meta.entry, "release-dispose");
    meta.instance = null;
    if (slot) {
      slot.instance = null;
      slot.lease = null;
      slot.entry = null;
    }
    emit("release", { lease, entryId: meta.entry && meta.entry.id });
    pump();
  }

  function dispose() {
    if (disposed) return;
    disposed = true;
    const pending = queue.splice(0);
    for (const request of pending) {
      if (typeof request.onError === "function") safeCall(request.onError, new Error(`${RENDERER_TAG} WebGL2 池已 dispose`));
    }
    for (const lease of [...leases]) {
      const meta = leaseMeta.get(lease);
      leaseMeta.delete(lease);
      leases.delete(lease);
      if (meta) {
        if (meta.slot) {
          meta.slot.instance = null;
          meta.slot.lease = null;
          meta.slot.entry = null;
        }
        disposeInstance(meta.instance, meta.entry, "dispose-release");
      }
      lease.released = true;
      lease.state = "disposed";
    }
    for (const slot of [...slots]) {
      slot.lease = null;
      slot.entry = null;
      teardownSlot(slot);
    }
    slots.clear();
    queue.length = 0;
    emit("dispose");
  }

  function stats() {
    return snapshot();
  }

  // 仅测试/诊断用的受控调试钩子：不参与宿主常规路径。
  function debugContexts() {
    const out = [];
    for (const slot of slots) if (slot.gl && !slot.lost) out.push(slot.gl);
    return out;
  }
  function debugSlots() {
    const out = [];
    for (const slot of slots) {
      out.push({
        id: slot.id,
        size: [slot.size[0], slot.size[1]],
        leased: !!slot.lease,
        lost: slot.lost,
        entryId: slot.entry ? slot.entry.id : null,
        priority: slot.lease ? slot.lease.priority : null,
      });
    }
    return out;
  }

  return {
    maxContexts,
    get disposed() {
      return disposed;
    },
    get available() {
      return probe.ok && !disposed;
    },
    get unavailableReason() {
      return probe.ok ? null : probe.reason || "WebGL2 不可用";
    },
    get lastError() {
      return lastError;
    },
    acquire,
    release,
    stats,
    dispose,
    debugContexts,
    debugSlots,
  };
}