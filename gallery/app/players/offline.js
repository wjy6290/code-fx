// Offline animation player: pre-rendered frames packed as one horizontal PNG strip, published next to the
// gallery as a relative media file (loaded lazily, never embedded in the single HTML). Each atlas is decoded
// once and shared by every card/detail instance. Frames are picked by absolute time, so pausing, seeking and
// the shared comparison timeline work exactly like the live players.
//
// Source files are resolved relative to the document (works from file:// and from the GitHub Pages project
// sub-path). Missing/unreadable media reports through onError so the host can show a clear state while the
// rest of the gallery keeps playing.

const atlasCache = new Map(); // src -> { image, ready, failed, listeners }

export function preloadAtlas(src) {
  let entry = atlasCache.get(src);
  if (entry) return entry;
  entry = { src, image: new Image(), ready: false, failed: false, listeners: new Set() };
  entry.image.decoding = "async";
  entry.image.onload = () => {
    entry.ready = true;
    for (const fn of entry.listeners) { try { fn({ state: "ready", src }); } catch { /* host callback errors are ignored */ } }
  };
  entry.image.onerror = () => {
    entry.failed = true;
    for (const fn of entry.listeners) { try { fn({ state: "error", src }); } catch { /* ignore */ } }
  };
  entry.image.src = src;
  atlasCache.set(src, entry);
  return entry;
}

export function createOfflinePlayer(asset, effect, { canvas, onError } = {}) {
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

  const onLoad = (event) => {
    if (disposed) return;
    if (event.state === "error") {
      if (onError) {
        try { onError({ src: asset.src, error: "媒体文件无法加载" }); } catch { /* ignore */ }
      }
      return;
    }
    if (atlas.ready) poster();
  };
  atlas.listeners.add(onLoad);
  if (atlas.ready) poster();
  else if (atlas.failed) onLoad({ state: "error", src: asset.src });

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
      atlas.listeners.delete(onLoad);
      try { ctx.clearRect(0, 0, w, h); } catch { /* ignore */ }
    },
    get ready() { return atlas.ready && !atlas.failed; },
    get failed() { return atlas.failed; },
    get src() { return asset.src; },
    get size() { return [w, h]; },
  };
}