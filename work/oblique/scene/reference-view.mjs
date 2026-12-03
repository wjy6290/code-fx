// 横版原版播放器（reference player）的生命周期管理。
//
// 共同接口保持不变：sample.createReferencePlayer({ canvas, seed }) -> { render(t), dispose() }，
// 23 的播放器还会返回 `ready` Promise（异步加载 runtime/player.js）。
//
// 本模块负责预览页里容易出错的部分：
//   - 每次 load 只创建一次播放器；先同步释放旧播放器、清空旧帧、进入 loading 状态；
//   - 异步 ready 回来时校验 generation：过期回调直接释放，不画旧样板；
//   - 就绪后用「最近一次请求的共享时间轴秒数」补渲染，保证两栏同一秒；
//   - 提供 status/creates/disposes/generation/lastTime 供 UI 与测试断言。
// 不依赖 DOM 全局之外的东西（canvas 可以是测试用 mock）。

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
  let lastTime = 0;
  let creates = 0;
  let disposes = 0;

  function setStatus(next) {
    status = next;
    if (onStatus) {
      try {
        onStatus(next);
      } catch (error) {
        // UI 回调异常不应打断播放器生命周期
        if (typeof console !== "undefined") console.error("reference-view: onStatus 抛错", error);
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

  function disposeCurrent() {
    const current = player;
    player = null;
    ready = false;
    if (!current) return;
    try {
      current.dispose?.();
    } catch (error) {
      if (typeof console !== "undefined") console.error("reference-view: dispose 抛错", error);
    }
    disposes += 1;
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
    if (Number.isFinite(loadOptions.seed)) {
      // seed 只影响创建参数，不在这里保存；preview 自己维护 state.seed
    }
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
    } catch (error) {
      player = null;
      ready = false;
      setStatus("error");
      return Promise.resolve({ ok: false, error });
    }

    const finish = () => {
      if (disposed || token !== generation) {
        // 过期 ready：不画旧样板，但要把它的播放器释放掉
        try {
          created.dispose?.();
        } catch {
          /* ignore */
        }
        disposes += 1;
        return { ok: false, stale: true };
      }
      if (player !== created) return { ok: false, stale: true };
      ready = true;
      try {
        created.render(lastTime);
      } catch (error) {
        ready = false;
        setStatus("error");
        return { ok: false, error };
      }
      setStatus("ready");
      return { ok: true, time: lastTime };
    };

    const waiting = created.ready && typeof created.ready.then === "function" ? Promise.resolve(created.ready) : null;
    if (!waiting) return Promise.resolve(finish());
    return waiting.then(finish, (error) => {
      if (disposed || token !== generation) return { ok: false, stale: true, error };
      ready = false;
      setStatus("error");
      return { ok: false, error };
    });
  }

  /** 用共享时间轴渲染当前原版帧；未就绪/加载中不绘制，返回 false。 */
  function render(t = 0) {
    if (Number.isFinite(t)) lastTime = t;
    if (disposed || !ready || !player) return false;
    try {
      player.render(lastTime);
      return true;
    } catch (error) {
      ready = false;
      setStatus("error");
      if (typeof console !== "undefined") console.error("reference-view: render 抛错", error);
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