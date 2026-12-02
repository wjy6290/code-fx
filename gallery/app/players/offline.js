// Offline animation player: pre-rendered frames packed as one horizontal PNG strip. Sources can be either
// embedded data URLs (the original 8 Codex previews that must survive copying index.html alone) or relative
// media files published next to the gallery (the batch sources). Each atlas is decoded once and shared by all
// card/detail instances; when the last consumer is disposed the cache entry is evicted so a long gallery
// session cannot grow an unbounded global cache.
//
// Frames are picked by absolute time, so pausing, seeking and the shared comparison timeline work exactly like
// the live players. Missing/unreadable media reports through onStatus so the host can show a persistent state
// while the rest of the gallery keeps playing.

const atlasCache = new Map(); // src -> { src, image, ready, failed, released, listeners: Map<id, fn> }
let nextSubscriberId = 0;

function evictAtlas(src, entry) {
  if (!entry || entry.released || entry.listeners.size > 0) return;
  entry.released = true;
  atlasCache.delete(src);
  // Abort a still-loading decode and drop the decoded bitmap reference.
  try {
    entry.image.onload = null;
    entry.image.onerror = null;
    entry.image.src = "";
  } catch { /* ignore */ }
}

export function preloadAtlas(src) {
  let entry = atlasCache.get(src);
  if (entry) return entry;
  entry = { src, image: new Image(), ready: false, failed: false, released: false, listeners: new Map() };
  entry.image.decoding = "async";
  entry.image.onload = () => {
    if (entry.released) return;
    entry.ready = true;
    for (const fn of [...entry.listeners.values()]) { try { fn({ state: "ready", src }); } catch { /* host callback errors are ignored */ } }
  };
  entry.image.onerror = () => {
    if (entry.released) return;
    entry.failed = true;
    for (const fn of [...entry.listeners.values()]) { try { fn({ state: "error", src }); } catch { /* ignore */ } }
  };
  entry.image.src = src;
  atlasCache.set(src, entry);
  return entry;
}

// Debug/acceptance hook: cache size + per-atlas subscriber counts (no image pixels exposed).
export function getAtlasCacheStats() {
  return {
    size: atlasCache.size,
    entries: [...atlasCache.values()].map((e) => ({ src: e.src, listeners: e.listeners.size, ready: e.ready, failed: e.failed })),
  };
}

export function createOfflinePlayer(asset, effect, { canvas, onStatus, onError } = {}) {
  if (!asset || !asset.src) throw new Error("offline media descriptor missing src");
  const [w, h] = effect.size || [asset.width, asset.height];
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("2D canvas context unavailable");
  const atlas = preloadAtlas(asset.src);
  const duration = Math.max(0.0001, Number(asset.duration || effect.duration) || 1);
  const frames = Math.max(1, Number(asset.frames) || 1);
  const isLoop = !!(asset.loop || effect.loop);
  const frameW = asset.width;
  const frameH = asset.height;
  let lastIndex = -1;
  let disposed = false;
  const state = { status: atlas.failed ? "error" : atlas.ready ? "ready" : "loading" };

  function notify(event) {
    state.status = event.state;
    for (const fn of [onStatus, event.state === "error" ? onError : null]) {
      if (!fn) continue;
      const payload = event.state === "error" ? { src: asset.src, error: "媒体文件无法加载", state: "error" } : event;
      try { fn(payload); } catch { /* host callback errors are ignored */ }
    }
  }

  function paint(index) {
    lastIndex = index;
    ctx.clearRect(0, 0, w, h);
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(atlas.image, index * frameW, 0, frameW, frameH, 0, 0, w, h);
  }

  function poster() {
    const index = isLoop ? 0 : Math.min(frames - 1, Math.floor(frames * 0.35));
    paint(index);
  }

  const subscriberId = ++nextSubscriberId;
  const onLoad = (event) => {
    if (disposed) return;
    if (event.state === "error") { notify(event); return; }
    if (atlas.ready) { poster(); notify({ state: "ready", src: asset.src }); }
  };
  atlas.listeners.set(subscriberId, onLoad);
  if (atlas.ready) {
    poster();
    notify({ state: "ready", src: asset.src });
  } else if (atlas.failed) {
    notify({ state: "error", src: asset.src });
  } else {
    notify({ state: "loading", src: asset.src });
  }

  function render(time) {
    if (disposed || !atlas.ready || atlas.failed) return false;
    let t = Number.isFinite(time) && time >= 0 ? time : 0;
    if (!isLoop && t >= duration) return false;
    if (isLoop) t %= duration;
    let index = Math.floor((t / duration) * frames);
    if (index >= frames) index = frames - 1;
    if (index < 0) index = 0;
    if (index !== lastIndex) paint(index);
    return true;
  }

  return {
    render,
    dispose() {
      if (disposed) return;
      disposed = true;
      atlas.listeners.delete(subscriberId);
      evictAtlas(asset.src, atlas);
      try { ctx.clearRect(0, 0, w, h); } catch { /* ignore */ }
    },
    get ready() { return atlas.ready && !atlas.failed; },
    get failed() { return atlas.failed; },
    get status() { return state.status; },
    get src() { return asset.src; },
    get size() { return [w, h]; },
    get frameIndex() { return lastIndex; },
    get frameCount() { return frames; },
    get embedded() { return asset.embedded === true || String(asset.src || "").startsWith("data:"); },
  };
}