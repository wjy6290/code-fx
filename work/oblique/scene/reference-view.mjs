// 横版原版播放器（reference player）的生命周期管理。
//
// 共同接口保持不变：sample.createReferencePlayer({ canvas, seed }) -> { render(t), dispose() }，
// 23 的播放器还会返回 `ready` Promise（异步加载 runtime/player.js）。
//
// 本模块负责预览页里容易出错的部分：
//   - 每次 load 只创建一次播放器；先同步释放旧播放器（每个实例只释放一次）、清空旧帧、进入 loading；
//   - 异步 ready 回来时校验 generation：过期回调只做幂等释放，绝不画旧样板、也不改当前画布/状态/错误；
//   - 当前样板的 ready 或 render 失败进入 error，并把原因交给 onStatus / error 供覆盖层、快照、错误面板使用；
//   - 就绪后用「最近一次请求的共享时间轴秒数」补渲染，保证两栏同一秒；
//   - 提供 status/error/creates/disposes/generation/lastTime 供 UI 与测试断言。
// 不依赖 DOM 全局之外的东西（canvas 可以是测试用 mock 或真实 HTMLCanvasElement）。

function errorMessageOf(error) {
  if (!error) return "未知错误";
  if (typeof error === "string") return error;
  return error.message ? String(error.message) : String(error);
}

export function createReferenceView(options = {}) {
  const canvas = options.canvas;
  if (!canvas || typeof canvas.getContext !== "function") {
    throw new TypeError("createReferenceView: 需要 { canvas }（HTMLCanvasElement 或 mock canvas）");
  }
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("createReferenceView: 无法获取 Canvas 2D 上下文");
  const onStatus = typeof options.onStatus === "function" ? options.onStatus : null;

  let generation = 0;
  let player = null;
  let ready = false;
  let disposed = false;
  let status = "idle";
  let error = null;
  let lastTime = 0;
  let creates = 0;
  let disposes = 0;
  // 同一个播放器实例只允许 dispose 一次：切换样板时已释放的实例，迟到 ready 不再重复释放，
  // 避免播放器自己的 dispose() 清掉当前样板的画布。
  const released = new WeakSet();

  function setStatus(next, detail = {}) {
    status = next;
    error = next === "error" ? detail.error ?? new Error("未知错误") : null;
    if (onStatus) {
      try {
        onStatus(next, { error });
      } catch (callbackError) {
        // UI 回调异常不应打断播放器生命周期
        if (typeof console !== "undefined") console.error("reference-view: onStatus 抛错", callbackError);
      }
    }
  }

  function clearCanvas() {
    try {
      ctx.setTransform?.(1, 0, 0, 1, 0, 0);
      if (typeof ctx.clearRect === "function") {
        ctx.clearRect(0, 0, Number(canvas.width) || 0, Number(canvas.height) || 0);
      }
    } catch {
      /* mock/特殊 canvas 忽略 */
    }
  }

  /** 幂等释放：每个播放器实例只调用一次 dispose()。 */
  function releaseOnce(instance) {
    if (!instance || typeof instance.dispose !== "function") return false;
    if (released.has(instance)) return false;
    released.add(instance);
    try {
      instance.dispose();
    } catch (disposeError) {
      if (typeof console !== "undefined") console.error("reference-view: dispose 抛错", disposeError);
    }
    disposes += 1;
    return true;
  }

  function disposeCurrent() {
    const current = player;
    player = null;
    ready = false;
    releaseOnce(current);
  }

  /**
   * 载入一个样板（同一样板重复调用只会保留最新 generation）。
   * @param {object} sample 符合共同接口的样板
   * @param {{seed?:number, time?:number}} [loadOptions]
   * @returns {Promise<{ok:boolean, stale?:boolean, error?:Error, time?:number}>}
   */
  function load(sample, loadOptions = {}) {
    if (disposed) return Promise.resolve({ ok: false, error: new Error("referenceView 已 dispose") });
    generation += 1;
    const token = generation;
    disposeCurrent();
    clearCanvas();
    if (Number.isFinite(loadOptions.time)) lastTime = loadOptions.time;
    setStatus("loading");

    let created = null;
    try {
      created = sample.createReferencePlayer({ canvas, seed: loadOptions.seed ?? 1 });
      if (!created || typeof created.render !== "function") {
        throw new TypeError("createReferencePlayer 必须返回 { render(t), dispose() }");
      }
      if (typeof created.dispose !== "function") {
        throw new TypeError("createReferencePlayer 返回值缺少 dispose()");
      }
      creates += 1;
      player = created;
    } catch (createError) {
      player = null;
      ready = false;
      setStatus("error", { error: createError });
      return Promise.resolve({ ok: false, error: createError });
    }

    const finish = () => {
      if (disposed || token !== generation) {
        // 过期 ready：只做幂等释放（切换样板时已经释放过，这里通常是 no-op）。
        // 不画旧样板，也不触碰当前画布、状态或错误信息。
        releaseOnce(created);
        return { ok: false, stale: true };
      }
      if (player !== created) return { ok: false, stale: true };
      ready = true;
      try {
        created.render(lastTime);
      } catch (renderError) {
        ready = false;
        player = null;
        releaseOnce(created);
        setStatus("error", { error: renderError });
        return { ok: false, error: renderError };
      }
      setStatus("ready");
      return { ok: true, time: lastTime };
    };

    const waiting = created.ready && typeof created.ready.then === "function" ? Promise.resolve(created.ready) : null;
    if (!waiting) return Promise.resolve(finish());
    return waiting.then(finish, (readyError) => {
      if (disposed || token !== generation) {
        // 过期 ready 拒绝：同样只幂等释放，不改当前样板的画布/状态/错误。
        releaseOnce(created);
        return { ok: false, stale: true, error: readyError };
      }
      ready = false;
      if (player === created) player = null;
      releaseOnce(created);
      setStatus("error", { error: readyError });
      return { ok: false, error: readyError };
    });
  }

  /** 用共享时间轴渲染当前原版帧；未就绪/加载中/失败时不绘制，返回 false。 */
  function render(t = 0) {
    if (Number.isFinite(t)) lastTime = t;
    if (disposed || !ready || !player) return false;
    const current = player;
    try {
      current.render(lastTime);
      return true;
    } catch (renderError) {
      ready = false;
      player = null;
      releaseOnce(current);
      setStatus("error", { error: renderError });
      if (typeof console !== "undefined") console.error("reference-view: render 抛错", renderError);
      return false;
    }
  }

  function dispose() {
    if (disposed) return;
    disposed = true;
    generation += 1;
    disposeCurrent();
    clearCanvas();
    setStatus("disposed");
  }

  return {
    load,
    render,
    dispose,
    get status() {
      return status;
    },
    get error() {
      return error;
    },
    get errorMessage() {
      return error ? errorMessageOf(error) : null;
    },
    get ready() {
      return ready;
    },
    get lastTime() {
      return lastTime;
    },
    get generation() {
      return generation;
    },
    get creates() {
      return creates;
    },
    get disposes() {
      return disposes;
    },
    get player() {
      return player;
    },
    get canvas() {
      return canvas;
    },
  };
}