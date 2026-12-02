// Offline preview player: pre-rendered frames packed as one horizontal PNG strip (licence-covered frames
// baked by gallery/tools/bake-*-previews.mjs at build preparation time). Each atlas is decoded once and
// shared by every card/detail instance. Frames are picked by absolute time, so pausing, seeking and the
// shared comparison timeline work exactly like the live players.

const atlasCache = new Map(); // url -> { image, ready, failed, listeners }

export function preloadAtlas(url) {
  let entry = atlasCache.get(url);
  if (entry) return entry;
  entry = { image: new Image(), ready: false, failed: false, listeners: new Set() };
  entry.image.decoding = "async";
  entry.image.onload = () => {
    entry.ready = true;
    for (const fn of entry.listeners) { try { fn(); } catch { /* listener errors are the host's problem */ } }
  };
  entry.image.onerror = () => {
    entry.failed = true;
    for (const fn of entry.listeners) { try { fn(); } catch { /* ignore */ } }
  };
  entry.image.src = url;
  atlasCache.set(url, entry);
  return entry;
}

export function createOfflinePlayer(asset, effect, { canvas } = {}) {
  const [w, h] = effect.size || [asset.width, asset.height];
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("2D canvas context unavailable");
  const atlas = preloadAtlas(asset.url);
  const duration = Math.max(0.0001, Number(asset.duration || effect.duration) || 1);
  const frames = Math.max(1, Number(asset.frames) || 1);
  const isLoop = !!(asset.loop || effect.loop);
  const frameW = asset.width;
  const frameH = asset.height;
  let lastIndex = -1;
  let disposed = false;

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

  const onReady = () => { if (!disposed && atlas.ready) poster(); };
  atlas.listeners.add(onReady);
  if (atlas.ready) poster();

  function render(time) {
    if (disposed || !atlas.ready || atlas.failed) return false;
    let t = Number.isFinite(time) && time >= 0 ? time : 0;
    if (!isLoop && t >= duration) return false;
    if (isLoop) t %= duration;
    // sample at frame centres, like the live/one-shot players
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
      atlas.listeners.delete(onReady);
      try { ctx.clearRect(0, 0, w, h); } catch { /* ignore */ }
    },
    get ready() { return atlas.ready && !atlas.failed; },
    get failed() { return atlas.failed; },
    get size() { return [w, h]; },
  };
}