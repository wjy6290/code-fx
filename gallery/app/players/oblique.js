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
//   * inspect() 暴露当前帧的排序与残影刀尖分层，供画廊验收断言（不参与渲染）；
//   * measure(t) 帧取证遥测：同一 t 分别渲染「只画特效本体」「只画背景+角色+石柱」「整帧」三层，
//     输出 effectHash / actorHash / fullHash，供验收区分「特效换帧」与「背景角色呼吸」。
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

  /**
   * 循环样板的时间折叠：先按周期取模，再量化到 1e-6 秒。
   * 直接 `t % duration` 时，浮点取模会让 t 与 t + k*duration 落在非常接近但不相等的时间点上，
   * 当某个 8-bit 颜色/透明度舍入边界恰好落在两者之间，跨周期的帧就不再逐位一致（循环接缝取证会误报）。
   * 量化到微秒后，render(t) 与 render(t + k*duration) 得到同一 plan.t，循环接缝严格一致。
   */
  function wrapLoopTime(raw) {
    if (!loop || !(duration > 0)) return raw;
    let phase = raw % duration;
    if (phase < 0) phase += duration;
    const quantized = Math.round(phase * 1e6) / 1e6;
    return quantized >= duration ? 0 : quantized;
  }

  function blit() {
    ctx.setTransform?.(1, 0, 0, 1, 0, 0);
    ctx.imageSmoothingEnabled = false;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(off, 0, 0, design.width, design.height, 0, 0, canvas.width, canvas.height);
  }

  function render(t) {
    if (disposed) return null;
    const raw = Number.isFinite(t) ? Math.max(0, t) : 0;
    // 循环样板：时间轴按周期折叠（跨过任意多个周期边界都得到接缝一致的一帧）。
    const time = loop && duration > 0 ? wrapLoopTime(raw) : raw;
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

  // ---- 帧取证遥测（验收/调试用；不改变 render/inspect 的既有行为与返回结构）----------------------
  //
  // measure(t) 在同一个 t（循环样板按周期取模，与 render 完全一致）上渲染三帧并各给一枚独立指纹：
  //   effectHash — 只画样板自己的绘制项（plan.items.all：ground / world / screen，含 replaceActor 项），
  //                不画地面背景、角色精灵、石柱 => 它变化只可能来自特效本体；
  //   actorHash  — 只画地面背景 + 角色精灵 + 石柱（正式 renderPlan 剔除全部样板项）=> 证明背景角色
  //                （呼吸/位移）在动，而不是被特效哈希误当成换帧；
  //   fullHash   — 与可见画面一致的整帧（离屏设计帧）指纹，等价于把卡片/详情画布读回来做像素哈希。
  // 三层指纹都是 320×180 设计像素的确定性函数；不参与正常播放路径，只在显式调用 measure() 时计算。
  // 取读回 canvas 一律带 willReadFrequently：否则加速 2D 画布在「首次绘制 / 清空重绘」之间的
  // 半透明混色与回读舍入会差 ±1-3，导致同一 plan 的 effectHash 在复用画布上漂移（跨周期接缝假失败）。
  const scratch = { effect: null, scene: null, full: null };
  function scratchCtx(name) {
    let scratchCanvas = scratch[name];
    if (!scratchCanvas) {
      scratchCanvas = document.createElement("canvas");
      scratchCanvas.width = design.width;
      scratchCanvas.height = design.height;
      scratch[name] = scratchCanvas;
    }
    return scratchCanvas.getContext("2d", { willReadFrequently: true });
  }
  function resetScratch(ctx2d) {
    ctx2d.setTransform?.(1, 0, 0, 1, 0, 0);
    ctx2d.globalAlpha = 1;
    ctx2d.globalCompositeOperation = "source-over";
    ctx2d.imageSmoothingEnabled = false;
    ctx2d.clearRect(0, 0, design.width, design.height);
  }
  /** 与场景宿主 withIsolatedState 相同语义：逐项 save/reset/restore + 清理当前路径。 */
  function withIsolatedDraw(ctx2d, draw) {
    ctx2d.save();
    try {
      ctx2d.globalAlpha = 1;
      ctx2d.globalCompositeOperation = "source-over";
      ctx2d.imageSmoothingEnabled = false;
      if ("lineWidth" in ctx2d) ctx2d.lineWidth = 1;
      if ("lineCap" in ctx2d) ctx2d.lineCap = "butt";
      if ("lineJoin" in ctx2d) ctx2d.lineJoin = "miter";
      if ("filter" in ctx2d) ctx2d.filter = "none";
      if ("shadowBlur" in ctx2d) {
        ctx2d.shadowBlur = 0;
        ctx2d.shadowColor = "rgba(0,0,0,0)";
        ctx2d.shadowOffsetX = 0;
        ctx2d.shadowOffsetY = 0;
      }
      if (typeof ctx2d.setLineDash === "function") ctx2d.setLineDash([]);
      if (typeof ctx2d.beginPath === "function") ctx2d.beginPath();
      draw();
    } finally {
      if (typeof ctx2d.beginPath === "function") ctx2d.beginPath();
      ctx2d.restore();
    }
  }
  /** FNV-1a 风格像素指纹（含 alpha）：位置/颜色/透明度任一变化都会改变结果。 */
  function hashPixels(ctx2d) {
    const data = ctx2d.getImageData(0, 0, design.width, design.height).data;
    let hash = 2166136261 >>> 0;
    let opaque = 0;
    for (let i = 0; i < data.length; i += 4) {
      if (data[i + 3]) opaque += 1;
      hash ^= data[i] + data[i + 1] * 3 + data[i + 2] * 7 + data[i + 3] * 11;
      hash = Math.imul(hash, 16777619) >>> 0;
    }
    return { hash: hash >>> 0, opaque };
  }
  /** 只画样板自身的绘制项（不含背景/角色/石柱），画布默认透明。 */
  function renderEffectItemsOnly(plan) {
    const ctx2d = scratchCtx("effect");
    resetScratch(ctx2d);
    const items = plan.items && Array.isArray(plan.items.all) ? plan.items.all : [];
    const project = api.project;
    for (const item of items) withIsolatedDraw(ctx2d, () => item.draw(ctx2d, project));
    return { ...hashPixels(ctx2d), items: items.length };
  }
  /**
   * 只画背景 + 角色精灵 + 石柱：复用正式 renderPlan（保证绘制路径与真实画面一致），剔除全部样板项。
   * 注：样板用 replaceActor 顶替角色精灵时，host 在角色深度槽里画的就是那块「顶替项」——它是该帧角色
   * 精灵的实际内容，因此仍随本层一起绘制（与真实画面一致），不会被当成 world 特效项剔除。
   */
  function renderSceneOnly(plan) {
    const ctx2d = scratchCtx("scene");
    resetScratch(ctx2d);
    const sceneOnlyPlan = {
      ...plan,
      ground: [],
      entries: plan.entries.filter((entry) => entry.kind !== "world"),
      screen: [],
      debug: false,
    };
    api.renderPlan(ctx2d, sceneOnlyPlan);
    return hashPixels(ctx2d);
  }
  /** 整帧：把正式 renderPlan 画到取证用离屏画布再哈希（与可见设计帧同源，但读回路径稳定）。 */
  function renderFullFrame(plan) {
    const ctx2d = scratchCtx("full");
    resetScratch(ctx2d);
    api.renderPlan(ctx2d, plan);
    return hashPixels(ctx2d);
  }
  /**
   * 帧取证：渲染 t 并返回 effectHash / actorHash / fullHash 与各层计数。
   * 兼容性：仅在显式调用时工作，render/inspect 的签名与返回值保持不变。
   */
  function measure(t) {
    const plan = render(t);
    if (!plan) return null;
    const effect = renderEffectItemsOnly(plan);
    const scene = renderSceneOnly(plan);
    const full = renderFullFrame(plan);
    return {
      sampleId,
      t: plan.t,
      loop,
      duration,
      directionId,
      facing: { ...plan.facing },
      effectHash: effect.hash,
      actorHash: scene.hash,
      fullHash: full.hash,
      effectOpaque: effect.opaque,
      actorOpaque: scene.opaque,
      fullOpaque: full.opaque,
      counts: {
        effectItems: effect.items,
        effectGround: plan.items.ground.length,
        effectWorld: plan.items.world.length,
        effectScreen: plan.items.screen.length,
        actors: plan.actorIds.length,
        props: plan.propIds.length,
        scene: plan.counts.scene,
      },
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
    /** 帧取证遥测：返回 { effectHash, actorHash, fullHash, counts, ... }（见文件顶部说明）。 */
    measure,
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
