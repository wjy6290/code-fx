// gallery/app/players/oblique.js —— 「斜俯视」视角条目的实时播放器。
//
// 复用任务 22 的正式场景播放器（work/oblique/scene：固定斜俯视投影、时间可寻址挂点、ground/world 排序、
// 贴身项 relativeOrder ±1 前后层、Canvas 状态/路径隔离、整数设计像素）和任务 23 的正式样板
// （work/oblique/samples：heal-aoe / fireball-throw / afterimage-recall 的 frameAt）。
//
// 画廊接口与其他来源一致：createObliquePlayer(...) -> { render(t), dispose(), ... }。
//   * 内部先画到 320×180 设计画布，再以整数倍最近邻复制到宿主 canvas（imageSmoothingEnabled = false）；
//   * 卡片用 1× 设计分辨率 + CSS pixelated；详情按可用空间取 1–3 倍整数放大；
//   * render(t) 是纯时间函数：暂停 / 重播 / 拖轴 / 离屏释放都不依赖播放历史；
//   * inspect() 暴露当前帧的排序与残影刀尖分层，供画廊验收断言（不参与渲染）。
//
// 场景/样板代码在构建期由 gallery/build.mjs 直接打包进单文件 HTML（见 entry.js 的 runtime.oblique）。

const DEFAULT_DIRECTION_ID = "e";

/**
 * @param {object} options
 * @param {{ samples: object[], samplesById: Map<string, object>, createObliqueScene: Function }} options.runtime
 *        构建期内联的斜俯视运行时（样板数组 + 正式场景入口）。
 * @param {object} options.entry 画廊条目（live.kind === "oblique"，live.sampleId）。
 * @param {HTMLCanvasElement} options.canvas 宿主 canvas（卡片缩略图或详情大图）。
 * @param {number} [options.seed=1]
 */
export function createObliquePlayer({ runtime, entry, canvas, seed = 1 } = {}) {
  if (!runtime || !Array.isArray(runtime.samples) || typeof runtime.createObliqueScene !== "function") {
    throw new Error("斜俯视播放器缺少构建期内联的 runtime.oblique（samples / createObliqueScene）");
  }
  if (!canvas || typeof canvas.getContext !== "function") throw new Error("斜俯视播放器需要 canvas");
  const sampleId = entry && entry.live ? entry.live.sampleId : null;
  if (!sampleId) throw new Error("斜俯视条目缺少 live.sampleId");

  const api = runtime.createObliqueScene({ samples: runtime.samples });
  const sample = api.getSample(sampleId);
  const design = api.design;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("斜俯视播放器无法获取 2D context");

  // 设计分辨率离屏画布：所有样板绘制都落在这里，再整数倍放大到宿主 canvas。
  const off = document.createElement("canvas");
  off.width = design.width;
  off.height = design.height;
  const offCtx = off.getContext("2d");
  if (!offCtx) throw new Error("斜俯视播放器无法创建设计分辨率离屏画布");

  let disposed = false;
  let scale = 1;
  let lastPlan = null;
  let directionId = DEFAULT_DIRECTION_ID;
  const loop = sample.loop === true;
  const duration = sample.duration;
  const findDirection = (id) => api.directions.find((direction) => direction.id === id) || null;
  const initial = findDirection(directionId);
  if (initial) api.setFacing(initial.facing);

  function applyScale(next) {
    scale = Math.max(1, Math.min(8, Math.floor(Number(next) || 1)));
    canvas.width = design.width * scale;
    canvas.height = design.height * scale;
    if (canvas.style) canvas.style.imageRendering = "pixelated";
    return scale;
  }
  applyScale(1);

  function blit() {
    ctx.setTransform?.(1, 0, 0, 1, 0, 0);
    ctx.imageSmoothingEnabled = false;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(off, 0, 0, design.width, design.height, 0, 0, canvas.width, canvas.height);
  }

  function render(t) {
    if (disposed) return null;
    const raw = Number.isFinite(t) ? Math.max(0, t) : 0;
    // 循环样板：时间轴按周期取模，卡片/详情跨过任意多个周期边界都得到接缝一致的一帧。
    const time = loop && duration > 0 ? raw % duration : raw;
    lastPlan = api.buildPlan(sample, time, { seed });
    api.renderPlan(offCtx, lastPlan);
    blit();
    return lastPlan;
  }

  /** 供画廊验收/调试读取当前帧：排序、残影扫掠刀尖分层（每帧恰好一层持有 tip）。 */
  function inspect() {
    if (!lastPlan) return null;
    const plan = lastPlan;
    const sweepItems = plan.items.world.filter((item) => typeof item.id === "string" && item.id.startsWith("recall-sweep"));
    const sweepEntries = plan.entries
      .filter((entry) => typeof entry.id === "string" && entry.id.startsWith("recall-sweep"))
      .map((entry) => ({ id: entry.id, label: entry.label, tier: entry.tier, actor: entry.actor ?? null, relativeOrder: entry.relativeOrder ?? null }));
    return {
      sampleId,
      t: plan.t,
      directionId,
      facing: { ...plan.facing },
      order: plan.order.slice(),
      counts: plan.counts,
      sweeps: sweepItems.map((item) => ({ id: item.id, tip: item.tip === true })),
      sweepEntries,
    };
  }

  return {
    canvas,
    ready: true,
    sampleId,
    sample,
    duration: sample.duration,
    size: [design.width, design.height],
    design: { ...design },
    directions: api.directions.map((direction) => ({ id: direction.id, label: direction.label, symbol: direction.symbol })),
    get scale() {
      return scale;
    },
    /** 详情页按可用宽度/高度取整数倍（1–3x），返回实际倍数。 */
    fit(maxWidth, maxHeight) {
      const w = Number.isFinite(maxWidth) && maxWidth > 0 ? maxWidth : design.width;
      const h = Number.isFinite(maxHeight) && maxHeight > 0 ? maxHeight : design.height;
      const fitScale = Math.floor(Math.min(w / design.width, h / design.height));
      return applyScale(fitScale);
    },
    setFacing(idOrVector) {
      let facing = idOrVector;
      if (typeof idOrVector === "string") {
        const direction = findDirection(idOrVector);
        if (!direction) throw new Error(`未知斜俯视方向：${idOrVector}`);
        directionId = direction.id;
        facing = direction.facing;
      }
      api.setFacing(facing);
      return directionId;
    },
    get directionId() {
      return directionId;
    },
    render,
    inspect,
    /** 重新计算尺寸后按当前帧重绘（窗口缩放/详情打开时用）。 */
    refit(maxWidth, maxHeight) {
      const nextScale = this.fit(maxWidth, maxHeight);
      if (lastPlan) render(lastPlan.t);
      return nextScale;
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      try {
        ctx.setTransform?.(1, 0, 0, 1, 0, 0);
        ctx.clearRect(0, 0, canvas.width, canvas.height);
      } catch {
        /* dispose 不得让页面报错 */
      }
      off.width = 1;
      off.height = 1;
      lastPlan = null;
    },
  };
}
