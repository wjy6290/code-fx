// pixelfx player: wraps the legacy pixel engine so a card / detail / comparison panel can ask for an
// arbitrary absolute time (seconds). Playback advances incrementally; seeks restart the simulation and
// step forward deterministically, which keeps the old 30 fps rendering behaviour while supporting the
// shared side-by-side timeline. Contract: { render(t), dispose() }.

export function createPixelfxPlayer(core, record, effect, { canvas, seed, palette, showActor } = {}) {
  const [w, h] = effect.size;
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("2D canvas context unavailable");
  const frame = core.createFrame(w, h);
  const img = new ImageData(w, h);
  const meta = record.meta || {};
  const bg = meta.bg === "none" ? null : (() => {
    try { return core.backdrop(meta.bg || "dark", w, h, effect.origin[1]); } catch { return null; }
  })();
  let actor = null;
  const actorId = record.meta && record.meta.actor;
  const optsBase = { x: effect.origin[0], y: effect.origin[1] };
  if (palette) optsBase.palette = palette;
  if (seed !== undefined && seed !== null) optsBase.seed = seed;
  let fx = null;
  let t = 0;              // simulation time already applied
  let ended = false;
  let disposed = false;

  const duration = Math.max(0.0001, Number(effect.duration) || 1);
  const isLoop = !!effect.loop;

  function makeActor() {
    if (!actorId || !showActor) return null;
    try { return core.stockActor(actorId === 2 ? 2 : 1); } catch { return null; }
  }

  function reset() {
    fx = core.createFx(record.mod, { ...optsBase });
    t = 0;
    ended = false;
    actor = makeActor();
  }

  function draw() {
    core.clearFrame(frame);
    fx.draw(frame, "back");
    if (actor) {
      const local = isLoop ? fx.t % duration : Math.min(fx.t, duration);
      try {
        const alpha = core.actorAlphaOf(record.mod, local, fx.options);
        core.drawActor(core.painterFor(frame).place(effect.origin[0], effect.origin[1]), actor, alpha);
      } catch { /* actor rendering is best effort; the effect still plays */ }
    }
    fx.draw(frame, "front");
    core.composite(frame, img.data, bg);
    ctx.putImageData(img, 0, 0);
  }

  function render(time) {
    if (disposed) return false;
    if (!Number.isFinite(time) || time < 0) return false;
    if (!fx) reset();
    const target = isLoop ? time % duration : time;
    if (!isLoop && target >= duration) return false;
    // restart on rewind / large forward jump / after a previous one-shot ended
    if (ended || target < t - 1e-6 || target - t > 0.5) reset();
    let guard = 0;
    while (t < target - 1e-6 && guard++ < 4096) {
      const step = Math.min(1 / 60, target - t);
      fx.update(step);
      t += step;
      if (!isLoop && fx.done()) { ended = true; break; }
    }
    if (!isLoop && (ended || fx.done())) { ended = true; return false; }
    draw();
    return true;
  }

  reset();
  return {
    render,
    dispose() {
      if (disposed) return;
      disposed = true;
      fx = null;
      actor = null;
      try { ctx.clearRect(0, 0, w, h); } catch { /* ignore */ }
    },
    get size() { return [w, h]; },
  };
}