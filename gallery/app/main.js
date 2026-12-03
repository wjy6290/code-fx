// code-fx multi-source gallery client. Runs inside the single-file bundle after `start(runtime)`:
// runtime = { data, pixelfx, style, jeff, offline }.
//
// One player contract for every source: { render(absoluteSeconds), dispose() }. Live sources are created
// lazily when a card enters the viewport and disposed when it leaves; offline previews reuse one decoded
// atlas; WebGL2 realism entries run through a shared context pool so scrolling never exhausts GPU contexts.

import { createPixelfxPlayer } from "./players/pixelfx.js";
import { createOfflinePlayer } from "./players/offline.js";
import { createCanvas2dPlayer, createWebglPool, detectWebgl2 } from "./players/style.js";
import { createObliquePlayer } from "./players/oblique.js";
import { getAtlasCacheStats } from "./players/offline.js";
import { validHttpUrl } from "../lib/model.mjs";

const PALETTES = {
  default: { label: "默认调色板", palette: null },
  ice: { label: "冰蓝", palette: ["#0a1024", "#122045", "#1c3a72", "#2c62a0", "#4a94c8", "#8ccbf0", "#cdeeff", "#ffffff"] },
  poison: { label: "毒绿", palette: ["#0a1408", "#16280e", "#254016", "#3a6020", "#5a8c2c", "#8cc244", "#c8f080", "#ffffff"] },
  gold: { label: "黄金", palette: ["#1a1004", "#33200a", "#5e3c10", "#94621a", "#c89224", "#efc24c", "#ffe98a", "#fffbe0"] },
  monochrome: { label: "灰白", palette: ["#0c0c10", "#1c1c22", "#34343c", "#56606a", "#82828e", "#b4b4c0", "#e2e2ea", "#ffffff"] },
  candy: { label: "糖果", palette: ["#2a0a2e", "#55124e", "#8c1f74", "#c73a8e", "#f06aa8", "#ffa2c4", "#ffd6e6", "#ffffff"] },
};
const WEBGL_POOL_MAX = 4;

export function start(runtime) {
  const { data } = runtime;
  const effects = data.effects.map((e) => ({ ...e }));
  const byUid = new Map(effects.map((e) => [e.uid, e]));
  const byAnyId = new Map();
  for (const e of effects) {
    byAnyId.set(e.uid, e);
    byAnyId.set(e.id, e);
    if (e.sourceId) byAnyId.set(e.sourceId, e);
  }
  for (const e of effects) {
    const group = data.variants.find((g) => g.effects.includes(e.uid));
    e.variantGroup = group ? group.key : null;
    e.variantCount = group ? group.effects.length : 0;
  }
  const groupByKey = new Map(data.variants.map((g) => [g.key, g]));

  const state = {
    q: "",
    chips: new Set(),
    palette: "default",
    zoom: Number(localStorage.getItem("codefx.zoom") || 2),
    playing: true,
    autoreplay: true,
    showActor: true,
    active: new Set(),
    fps: 0,
    webgl: detectWebgl2(),
    pool: null,
    pendingWebgl: new Set(),
    detail: null,
    compare: null,
  };
  const paletteArg = () => PALETTES[state.palette] && PALETTES[state.palette].palette;
  const el = (tag, cls, text) => {
    const n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text !== undefined) n.textContent = text;
    return n;
  };
  const $ = (sel) => document.querySelector(sel);
  const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);

  // ---------------------------------------------------------------- filters
  const countsByTag = new Map();
  for (const e of effects) for (const t of e.tags || []) countsByTag.set(t, (countsByTag.get(t) || 0) + 1);
  const tagCount = (t) => countsByTag.get(t) || 0;
  const GROUPS = [];
  const styleValues = data.styles.filter((s) => s.count > 0).map((s) => ["style:" + s.id, s.label]);
  if (styleValues.length) GROUPS.push({ id: "style", label: "风格", values: styleValues });
  // 视角与风格相互独立：斜俯视是「固定镜头视角」，不是第四种画风（风格仍是像素）。
  const perspectiveValues = (data.perspectives || []).filter((p) => p.count > 0).map((p) => ["perspective:" + p.id, p.label]);
  if (perspectiveValues.length) GROUPS.push({ id: "perspective", label: "视角", values: perspectiveValues, count: true });
  const srcValues = [["src:ours", "自研"], ["src:pixelfx", "Pixelfx"], ["src:external", "外部来源"]].filter(([v]) => tagCount(v));
  if (srcValues.length) GROUPS.push({ id: "src", label: "来源", values: srcValues });
  const projectValues = data.projects.filter((p) => p.counts.total > 0).map((p) => ["project:" + p.id, p.name]);
  if (projectValues.length) GROUPS.push({ id: "project", label: "来源项目", values: projectValues, scroll: true, count: true });
  const catOrder = Object.keys(data.categories);
  const catValues = catOrder.filter((c) => tagCount("cat:" + c)).map((c) => ["cat:" + c, data.categories[c]]);
  if (catValues.length) GROUPS.push({ id: "cat", label: "分类", values: catValues, count: true });
  const previewValues = data.previewModes.filter((m) => m.count > 0).map((m) => ["preview:" + m.id, m.label]);
  if (previewValues.length) GROUPS.push({ id: "preview", label: "预览方式", values: previewValues, count: true });
  const formValues = [["form:sim", "模拟型"], ["form:pure", "纯函数型"], ["form:style", "风格线"], ["form:framejob", "帧作业"], ["form:offline", "离线帧"], ["form:catalog", "目录索引"], ["form:duplicate", "重复条目"], ["form:reuse", "复用条目"]].filter(([v]) => tagCount(v));
  if (formValues.length) GROUPS.push({ id: "form", label: "形态", values: formValues });
  const loopValues = [["loop:loop", "循环"], ["loop:oneshot", "一次性"]].filter(([v]) => tagCount(v));
  if (loopValues.length) GROUPS.push({ id: "loop", label: "循环", values: loopValues });
  const featValues = [["feat:act", "带动作编排"], ["feat:actor", "含替身角色"]].filter(([v]) => tagCount(v));
  if (featValues.length) GROUPS.push({ id: "feat", label: "特性", values: featValues });
  // free-form content tags (meta tags), most common first
  const STOP = new Set(["loop", "one-shot", "impact", "effect"]);
  const freeCount = new Map();
  for (const e of effects) for (const t of e.tags || []) if (!/^(cat|style|preview|project|project-name|src|form|loop|feat|fixture):/.test(t) && !STOP.has(t)) freeCount.set(t, (freeCount.get(t) || 0) + 1);
  const freeTags = [...freeCount.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
  if (freeTags.length) GROUPS.push({ id: "tag", label: "内容标签", values: freeTags.map(([t]) => ["tag:" + t, t]), count: true, scroll: true });

  function matches(e) {
    if (state.q) {
      const q = state.q.toLowerCase();
      const hay = (e.searchText || "") + " " + (e.tags || []).join(" ").toLowerCase();
      if (!hay.includes(q)) return false;
    }
    const groups = {};
    for (const chip of state.chips) {
      const i = chip.indexOf(":");
      (groups[chip.slice(0, i)] ||= []).push(chip);
    }
    for (const g of Object.keys(groups)) {
      if (!groups[g].some((chip) => (e.tags || []).includes(chip))) return false;
    }
    return true;
  }

  // ------------------------------------------------------------------ cards
  const cards = new Map();
  const grid = $("#grid");

  function makeCard(e) {
    const card = {
      e, el: el("article", "card"), canvas: null, media: null, player: null, clock: 0,
      ended: false, hold: 0, active: false, webgl: false, pending: false, statusEl: null, error: null,
    };
    card.el.dataset.id = e.id;
    card.el.dataset.uid = e.uid;
    card.el.dataset.preview = e.preview;
    card.el.dataset.style = e.style;
    card.el.dataset.project = e.projectId;
    if (e.perspective) card.el.dataset.perspective = e.perspective;
    const thumb = el("div", "thumb");
    thumb.dataset.uid = e.uid;
    thumb.addEventListener("click", () => openDetail(e));
    card.thumb = thumb;
    if (e.preview === "live" || e.preview === "offline" || e.preview === "reuse") {
      const canvas = el("canvas");
      card.canvas = canvas;
      thumb.appendChild(canvas);
      const status = el("div", "media-status");
      card.statusEl = status;
      thumb.appendChild(status);
    } else {
      const media = el("div", "media" + (e.preview === "link" ? " link" : " index"));
      media.appendChild(el("div", "media-style", e.styleLabel || e.style));
      media.appendChild(el("div", "media-name", e.name));
      media.appendChild(el("div", "media-badge", e.preview === "link" ? "官方链接 ↗" : "仅索引"));
      thumb.appendChild(media);
      if (e.preview === "link" && e.previewUrl) media.addEventListener("click", (ev) => { ev.stopPropagation(); openExternal(e.previewUrl); });
    }
    card.prog = el("div", "prog");
    thumb.appendChild(card.prog);
    card.el.appendChild(thumb);

    const info = el("div", "info");
    const head = el("div", "head");
    head.appendChild(el("h3", "", e.name));
    const badges = el("div", "badges");
    badges.appendChild(el("span", "badge style-" + e.style, e.styleLabel || e.style));
    if (e.perspective) badges.appendChild(el("span", "badge perspective-" + e.perspective, e.perspectiveLabel || e.perspective));
    if (e.projectId === "code-fx") badges.appendChild(el("span", "badge ours", "自研"));
    if (e.preview !== "live") badges.appendChild(el("span", "badge preview-" + e.preview, e.previewLabel || e.preview));
    if (e.loop) badges.appendChild(el("span", "badge loop", "循环"));
    if (e.variantCount > 1) badges.appendChild(el("span", "badge variants", e.variantCount + " 风格"));
    if (e.duplicateOf) badges.appendChild(el("span", "badge dup", "重复来源"));
    head.appendChild(badges);
    info.appendChild(head);
    info.appendChild(el("code", "id", e.id));
    info.appendChild(el("p", "desc", e.desc || ""));
    const foot = el("div", "foot");
    foot.appendChild(el("span", "src", e.projectName || e.projectId));
    foot.appendChild(el("span", "", e.categoryLabel || e.cat));
    if (e.size) foot.appendChild(el("span", "", e.size[0] + "×" + e.size[1]));
    if (e.duration) foot.appendChild(el("span", "", +Number(e.duration).toFixed(2) + "s"));
    info.appendChild(foot);
    card.el.appendChild(info);
    return card;
  }

  for (const e of effects) {
    const card = makeCard(e);
    cards.set(e.uid, card);
    grid.appendChild(card.el);
  }

  // --------------------------------------------------------------- players
  function makeContractPlayer(entry, e, opts) {
    const inst = entry.create({ canvas: opts.canvas, seed: opts.seed ?? 1, palette: opts.palette ?? null });
    if (!inst || typeof inst.render !== "function") throw new Error((e.id || "effect") + ": create() 未返回 render()");
    return {
      render: (t) => inst.render(t),
      dispose: () => { try { inst.dispose && inst.dispose(); } catch { /* dispose must not break the page */ } },
      size: e.size,
    };
  }

  function makeWebglPlayer(lease, e, targetCanvas) {
    const ctx = targetCanvas.getContext("2d");
    const [w, h] = e.size;
    targetCanvas.width = w;
    targetCanvas.height = h;
    return {
      render(t) {
        const drew = lease.render(t);
        ctx.clearRect(0, 0, w, h);
        ctx.imageSmoothingEnabled = false;
        ctx.drawImage(lease.canvas, 0, 0, w, h);
        return drew;
      },
      dispose() { lease.dispose(); },
      size: [w, h],
    };
  }

  function webglPool() {
    if (state.pool) return state.pool;
    state.pool = createWebglPool({
      maxContexts: WEBGL_POOL_MAX,
      onChange: (stats) => {
        updateWebglStatus(stats);
        // retry queued thumbnails/panels when a context frees up
        for (const card of [...state.pendingWebgl]) {
          if (!card.active) { state.pendingWebgl.delete(card); continue; }
          tryAcquireWebgl(card);
        }
        if (state.detail && state.detail.pending) {
          tryDetailPlayer(0);
          renderDetail(0, true);
        }
        if (state.compare) {
          for (const panel of state.compare.panels) if (panel.pending) tryComparePlayer(panel);
          renderCompare(0, true);
        }
      },
    });
    return state.pool;
  }

  function webglEntryFor(e) {
    return runtime.style.webgl2[e.live.index];
  }

  function tryAcquireWebgl(card) {
    const e = card.e;
    if (!state.webgl.ok) {
      setCardStatus(card, "WebGL2 不可用：" + (state.webgl.reason || "当前浏览器/设备不支持"));
      return;
    }
    if (card.player) return;
    const lease = webglPool().acquire({
      entry: webglEntryFor(e), canvasSize: e.size, seed: card.seed ?? 1, palette: paletteArg(), priority: 5,
    });
    if (!lease) {
      card.pending = true;
      state.pendingWebgl.add(card);
      setCardStatus(card, "等待 WebGL2 渲染槽…");
      return;
    }
    card.pending = false;
    state.pendingWebgl.delete(card);
    try {
      card.player = makeWebglPlayer(lease, e, card.canvas);
      setCardStatus(card, "");
      card.player.render(0);
    } catch (err) {
      lease.dispose();
      card.error = String(err);
      setCardStatus(card, "写实条目初始化失败：" + err.message);
      console.error("[gallery] webgl entry failed", e.id, err);
    }
  }

  function setCardStatus(card, text) {
    if (!card.statusEl) return;
    card.statusEl.textContent = text || "";
    card.statusEl.classList.toggle("on", !!text);
  }

  function createPlayerFor(e, canvas, { seed = 1, priority = 5, onStatus } = {}) {
    // Duplicate catalogue records reuse the canonical entry's player/media; the card keeps its own identity.
    if (e.preview === "reuse") {
      const canonical = byUid.get(e.reuseOf);
      if (!canonical) throw new Error("复用目标不存在: " + e.reuseOf);
      return createPlayerFor(canonical, canvas, { seed, priority, onStatus });
    }
    const palette = (e.capabilities && e.capabilities.palette) ? paletteArg() : null;
    if (e.preview === "offline") {
      const asset = runtime.offline[e.uid];
      if (!asset) throw new Error("离线媒体未发布: " + e.uid);
      return createOfflinePlayer(asset, e, { canvas, onStatus });
    }
    if (e.preview !== "live") return null;
    const live = e.live || {};
    if (live.kind === "pixelfx") return createPixelfxPlayer(runtime.pixelfx.core, runtime.pixelfx.effects[live.index], e, { canvas, seed, palette, showActor: state.showActor });
    if (live.kind === "jeff") return makeContractPlayer(runtime.jeff[live.index], e, { canvas, seed, palette });
    if (live.kind === "style" && live.source === "canvas2d") return createCanvas2dPlayer(runtime.style.canvas2d[live.index], { canvas, seed, palette });
    if (live.kind === "oblique") return createObliquePlayer({ runtime: runtime.oblique, entry: e, canvas, seed });
    throw new Error("未知播放来源: " + JSON.stringify(live));
  }

  function activate(card) {
    if (card.active) return;
    card.active = true;
    state.active.add(card);
    card.thumb.classList.add("visible");
    const e = card.e;
    if (e.preview === "link" || e.preview === "index") return;
    if (e.preview === "live" && e.live && e.live.kind === "style" && e.live.source === "webgl2") {
      tryAcquireWebgl(card);
      return;
    }
    try {
      card.player = createPlayerFor(e, card.canvas, {
        seed: card.seed ?? 1,
        priority: 5,
        onStatus: (ev) => {
          card.mediaState = ev.state;
          if (ev.state === "loading") setCardStatus(card, "加载离线预览媒体…");
          else if (ev.state === "error") setCardStatus(card, "预览媒体缺失：" + ev.src + "（保留出处链接）");
          else if (ev.state === "ready" && card.mediaState !== "error") {
            if (/^加载离线预览/.test(card.statusEl.textContent || "")) setCardStatus(card, "");
          }
        },
      });
      card.clock = 0;
      card.ended = false;
      if (card.player && card.player.render) card.player.render(0);
    } catch (err) {
      card.error = String(err);
      setCardStatus(card, "播放初始化失败：" + (err.message || err));
      console.error("[gallery] player failed", e.id, err);
    }
  }

  function deactivate(card) {
    if (!card.active) return;
    card.active = false;
    state.active.delete(card);
    card.thumb.classList.remove("visible");
    state.pendingWebgl.delete(card);
    card.pending = false;
    if (card.player) {
      try { card.player.dispose(); } catch (err) { console.error("[gallery] dispose failed", card.e.id, err); }
      card.player = null;
    }
  }

  const io = new IntersectionObserver(
    (entries) => {
      for (const ent of entries) {
        const card = cards.get(ent.target.dataset.uid);
        if (!card) continue;
        const on = ent.isIntersecting && !card.el.hidden;
        if (on) activate(card);
        else deactivate(card);
      }
    },
    { rootMargin: "100px 0px" }
  );
  for (const card of cards.values()) io.observe(card.thumb);

  // Jump scrolls, filter changes and hidden→visible toggles can coalesce IntersectionObserver updates in ways
  // that leave a visibly on-screen card without its player (or keep an off-screen one alive). Reconcile the
  // actual viewport geometry after such changes, throttled to a few times per second.
  let visibilityDirty = true;
  let lastSync = 0;
  const markVisibilityDirty = () => { visibilityDirty = true; };
  window.addEventListener("scroll", markVisibilityDirty, { passive: true });
  window.addEventListener("resize", markVisibilityDirty);
  function syncVisibility() {
    const margin = 100;
    const h = window.innerHeight || 800;
    for (const card of cards.values()) {
      if (card.el.hidden) {
        if (card.active) deactivate(card);
        continue;
      }
      const r = card.thumb.getBoundingClientRect();
      const on = r.width > 0 && r.height > 0 && r.bottom > -margin && r.top < h + margin;
      if (on) activate(card);
      else if (card.active) deactivate(card);
    }
    visibilityDirty = false;
    lastSync = performance.now();
  }

  // ------------------------------------------------------------ animation
  let last = 0, frames = 0, acc = 0, stepAt = 0;
  const STEP = 1000 / 30;
  function frame(now) {
    requestAnimationFrame(frame);
    if (now - stepAt < STEP - 2) return;
    const dtRaw = last ? (now - last) / 1000 : 0;
    last = now;
    stepAt = now;
    const dt = Math.min(0.25, dtRaw);
    if (visibilityDirty && now - lastSync > 180) syncVisibility();
    acc += dtRaw;
    frames++;
    if (acc > 0.5) {
      state.fps = Math.round(frames / acc);
      acc = 0;
      frames = 0;
      updateStat();
    }
    for (const card of state.active) stepCard(card, dt);
    stepDetail(dt);
    if (state.compare) renderCompare(dt);
  }

  function stepCard(card, dt) {
    const e = card.e;
    if (!card.player) {
      if (e.preview === "offline" && card.player === null && card.active) {
        // atlas may still be loading; the player's onReady callback paints the poster
      }
      return;
    }
    const dur = Math.max(0.0001, Number(e.duration) || 1);
    // Offline media: never advance the clock/progress/ended state before the atlas has painted a frame.
    // Otherwise a short one-shot can "finish" while its media is still loading and then freeze at the poster.
    if (card.player.ready === false) {
      card.prog.style.width = "0%";
      if (card.mediaState === "loading" && !/预览媒体缺失/.test(card.statusEl.textContent || "")) setCardStatus(card, "加载离线预览媒体…");
      return;
    }
    let prog = 0;
    if (state.playing && !card.ended) {
      card.clock += dt;
    }
    if (e.loop) {
      const t = card.clock % dur;
      card.player.render(t);
      prog = t / dur;
    } else if (card.clock >= dur) {
      if (!card.ended) {
        card.player.render(dur - 1e-4);
        card.ended = true;
        card.hold = 0;
      }
      if (state.playing && state.autoreplay) {
        card.hold += dt;
        if (card.hold > 0.7) {
          card.clock = 0;
          card.ended = false;
          card.hold = 0;
          card.player.render(0);
        }
      }
      prog = 1;
    } else {
      card.player.render(card.clock);
      prog = card.clock / dur;
    }
    if (e.preview === "offline" && card.player && card.mediaState === "ready" && /^加载离线预览/.test(card.statusEl.textContent || "")) setCardStatus(card, "");
    card.prog.style.width = clamp(prog, 0, 1) * 100 + "%";
    card.el.classList.toggle("ended", card.ended);
  }

  function updateStat() {
    const pool = state.pool && state.pool.stats ? state.pool.stats() : null;
    let text = state.active.size + " 个在渲染 · " + state.fps + " fps";
    if (pool) text += " · WebGL2 " + pool.contexts + " 上下文/" + pool.active + " 活跃" + (pool.queued ? "/" + pool.queued + " 排队" : "");
    else if (!state.webgl.ok) text += " · WebGL2 不可用";
    $("#stat").textContent = text;
  }

  function updateWebglStatus(stats) {
    const el = $("#webglStatus");
    if (!el) return;
    if (!state.webgl.ok) {
      el.textContent = "WebGL2 不可用（" + (state.webgl.reason || "未知原因") + "）· 写实条目显示信息与出处，其他来源不受影响";
      el.className = "warn";
      return;
    }
    el.textContent = "WebGL2 共享池：" + stats.contexts + "/" + WEBGL_POOL_MAX + " 上下文 · " + stats.active + " 活跃" + (stats.queued ? " · " + stats.queued + " 排队" : "") + (stats.lost ? " · " + stats.lost + " 丢失" : "");
    el.className = "";
  }

  // ---------------------------------------------------------------- detail
  function effectBadges(e) {
    return (e.tags || []).filter((t) => /^(style|preview|loop):/.test(t)).map((t) => t.replace(/^[a-z]+:/, ""));
  }

  const isObliqueEntry = (e) => !!(e && e.preview === "live" && e.live && e.live.kind === "oblique");
  const perspectiveLabelOf = (e) => {
    if (!e || !e.perspective) return "";
    const item = (data.perspectives || []).find((p) => p.id === e.perspective);
    return item ? item.label : e.perspective;
  };

  function openDetail(e) {
    closeCompare();
    disposeDetail();
    state.detail = {
      e, player: null, lease: null, time: 0, ended: false, hold: 0, pending: false, seed: 1,
      oblique: isObliqueEntry(e) ? { sampleId: e.live.sampleId, directionId: "e", playing: true } : null,
    };
    $("#detail").classList.add("on");
    $("#detailTitle").textContent = e.name + "  ·  " + e.id;
    $("#detailDesc").textContent = e.desc || "";
    const info = [];
    info.push("来源 " + (e.projectName || e.projectId) + (e.catalog && e.catalog.fixture ? "（目录夹具）" : ""));
    info.push("风格 " + (e.styleLabel || e.style) + " · 预览方式 " + (e.previewLabel || e.preview));
    if (e.perspective) info.push("视角 " + (perspectiveLabelOf(e) || e.perspective) + (e.live && e.live.kind === "oblique" ? "（固定镜头斜俯视，与风格独立）" : ""));
    if (e.duration) info.push((e.loop ? "循环 " : "一次性 ") + Number(e.duration).toFixed(2) + "s" + (e.fps ? " @" + (e.offline && e.offline.fps ? e.offline.fps : e.fps) + "fps" : ""));
    if (e.size && e.origin) info.push("画布 " + e.size[0] + "×" + e.size[1] + " · 原点 " + e.origin[0] + "," + e.origin[1]);
    if (e.referenceEffectId) info.push("横版原版 " + e.referenceEffectId);
    if (e.reuseOf) info.push("复用规范条目的动画：" + e.reuseOf + "（保留本条目名称/来源/许可）");
    if (e.capabilities) info.push("控制能力: seed " + (e.capabilities.seed ? "支持" : "不支持") + " · 换色 " + (e.capabilities.palette ? "支持" : "不支持"));
    if (e.sourcePath) info.push("固定出处 " + e.sourcePath);
    if (e.license) info.push("许可 " + (e.license.id || e.license));
    if (e.duplicateOf) info.push("重复来源；规范条目 " + e.duplicateOf);
    if (e.adaptation) {
      const a = e.adaptation;
      const scopeText = a.previewScope && a.previewScope !== "none" ? " · 官方预览范围 " + (a.previewScope === "category" ? "分类级示例" : a.previewScope) : "";
      info.push("目录建议 " + (a.recommendedUse || "—") + scopeText + (a.originKind ? " · 来源形态 " + a.originKind : ""));
    }
    if (e.offline && e.offline.cameraMode) info.push("离线预览相机 " + e.offline.cameraMode + " · " + e.offline.frames + " 帧");
    $("#detailInfo").innerHTML = "";
    for (const line of info) $("#detailInfo").appendChild(el("li", "", line));
    // tags (视角标签用中文显示，其余沿用原前缀剥离规则)
    const tagWrap = $("#detailTags");
    tagWrap.innerHTML = "";
    for (const t of e.tags || []) {
      if (/^(project-name|fixture|tag):/.test(t)) continue;
      const isPerspectiveTag = t.startsWith("perspective:");
      const b = el("button", "chip small", isPerspectiveTag ? perspectiveLabelOf(e) || t.slice("perspective:".length) : t.replace(/^(cat|form|loop|feat|src|style|preview|project):/, ""));
      b.dataset.chip = t;
      if (state.chips.has(t)) b.classList.add("on");
      b.addEventListener("click", () => {
        if (state.chips.has(t)) state.chips.delete(t);
        else state.chips.add(t);
        closeDetail();
        applyFilter();
      });
      tagWrap.appendChild(b);
    }
    // source/license links
    const links = $("#detailLinks");
    links.innerHTML = "";
    const project = data.projects.find((p) => p.id === e.projectId);
    if (project && project.repo) links.appendChild(linkButton("项目仓库", project.repo));
    if (e.sourceUrl) links.appendChild(linkButton("固定版本源码", e.sourceUrl));
    if (e.referenceEffectId) {
      const original = byUid.get(e.referenceEffectId);
      if (original) {
        const b = el("button", "chip small", "打开横版原版 →");
        b.title = e.referenceEffectId;
        b.addEventListener("click", () => openDetail(original));
        links.appendChild(b);
      }
    }
    if (e.reuseOf) {
      const canonical = byUid.get(e.reuseOf);
      if (canonical) {
        const b = el("button", "chip small", "打开规范条目 →");
        b.title = e.reuseOf;
        b.addEventListener("click", () => openDetail(canonical));
        links.appendChild(b);
      }
    }
    if (validHttpUrl(e.previewUrl)) links.appendChild(linkButton("官方预览", e.previewUrl));
    if (project && project.licenseUrl) links.appendChild(linkButton("许可证", project.licenseUrl));
    else if (project && project.repo) links.appendChild(linkButton("许可证", project.repo));
    // seed / replay / compare
    const seedWrap = $("#detailSeedWrap");
    seedWrap.style.display = e.capabilities && e.capabilities.seed && e.preview !== "index" && e.preview !== "link" ? "" : "none";
    $("#detailSeed").value = "1";
    const group = e.variantGroup ? groupByKey.get(e.variantGroup) : null;
    const variantsEl = $("#detailVariants");
    variantsEl.innerHTML = "";
    if (group) {
      variantsEl.appendChild(el("span", "vlabel", "同技能风格："));
      for (const key of group.effects) {
        const v = byUid.get(key);
        if (!v) continue;
        const b = el("button", "chip small style-chip" + (v.uid === e.uid ? " on" : ""), (v.styleLabel || v.style) + " · " + v.name);
        b.title = v.id;
        b.addEventListener("click", () => openDetail(v));
        variantsEl.appendChild(b);
      }
      $("#detailCompare").style.display = "";
    } else {
      $("#detailCompare").style.display = "none";
    }
    // oblique controls (8 directions / pause / replay / timeline) only for perspective entries
    const obliqueWrap = $("#detailOblique");
    if (obliqueWrap) {
      obliqueWrap.style.display = isObliqueEntry(e) ? "" : "none";
      if (isObliqueEntry(e)) {
        const dirs = $("#detailDirections");
        if (dirs) dirs.innerHTML = "";
        const range = $("#detailObliqueRange");
        if (range) { range.value = "0"; range.max = String(Math.round((Number(e.duration) || 1) * 1000)); }
        const pause = $("#detailObliquePause");
        if (pause) pause.textContent = "暂停";
        const timeLabel = $("#detailObliqueTime");
        if (timeLabel) timeLabel.textContent = "东 · 0.00 / " + Number(e.duration || 0).toFixed(2) + "s";
      }
    }
    // player area
    const canvas = $("#detailCanvas");
    const placeholder = $("#detailPlaceholder");
    const playable = e.preview === "live" || e.preview === "offline" || e.preview === "reuse";
    canvas.style.display = playable ? "" : "none";
    canvas.style.imageRendering = e.style === "pixel" ? "pixelated" : "auto";
    if (!isObliqueEntry(e)) { canvas.style.width = ""; canvas.style.height = ""; }
    placeholder.style.display = playable ? "none" : "";
    $("#detailStatus").textContent = e.preview === "offline" ? "加载离线预览媒体…" : "";
    $("#detailReplay").style.display = playable ? "" : "none";
    if (!playable) {
      placeholder.innerHTML = "";
      const label = e.preview === "link" ? "官方预览链接" : e.preview === "offline" ? "离线预览" : "仅资料索引";
      placeholder.appendChild(el("div", "ph-title", label));
      placeholder.appendChild(el("div", "ph-text", e.preview === "link"
        ? "该条目没有接入实时/离线播放，按目录提供官方预览入口（由用户主动打开）。"
        : "该条目只有固定版本的源码/资料索引，没有可直接分发的预览。"));
      if (e.adaptation && e.adaptation.recommendedUse === "offline-preview") {
        placeholder.appendChild(el("div", "ph-text", e.preview === "link"
          ? "目录建议以离线预览帧分发；本轮尚未为该来源烘焙帧，暂提供官方预览链接。"
          : "目录建议以离线预览帧分发；本轮尚未为该来源烘焙帧，也没有可用的官方预览链接，因此仅提供固定版本源码索引。"));
      }
      if (e.preview === "link" && e.previewUrl) {
        const b = el("button", "primary", "打开官方预览 ↗");
        b.addEventListener("click", () => openExternal(e.previewUrl));
        placeholder.appendChild(b);
      }
      return;
    }
    tryDetailPlayer(0);
    renderDetail(0, true);
  }

  function tryDetailPlayer(priority) {
    const d = state.detail;
    if (!d) return;
    const e = d.e;
    const canvas = $("#detailCanvas");
    if (e.preview === "live" && e.live.kind === "style" && e.live.source === "webgl2") {
      if (!state.webgl.ok) {
        d.pending = false;
        $("#detailStatus").textContent = "WebGL2 不可用：" + (state.webgl.reason || "当前环境不支持") + " · 可查看来源/许可并使用官方入口";
        $("#detailCanvas").style.display = "none";
        return;
      }
      const lease = (state.pool || webglPool()).acquire({ entry: webglEntryFor(e), canvasSize: e.size, seed: d.seed, palette: paletteArg(), priority });
      if (!lease) {
        d.pending = true;
        $("#detailStatus").textContent = "等待 WebGL2 渲染槽…";
        return;
      }
      d.pending = false;
      d.lease = lease;
      d.player = makeWebglPlayer(lease, e, canvas);
    } else {
      d.player = createPlayerFor(e, canvas, {
        seed: d.seed,
        priority,
        onStatus: (ev) => {
          if (state.detail !== d) return;
          d.mediaState = ev.state;
          if (ev.state === "loading") {
            $("#detailStatus").textContent = "加载离线预览媒体…";
          } else if (ev.state === "error") {
            d.mediaFailed = true;
            $("#detailStatus").textContent = "预览媒体缺失：" + ev.src + "（保留出处/外链入口，其他条目继续播放）";
          } else if (ev.state === "ready" && !d.mediaFailed) {
            if (/^加载离线预览/.test($("#detailStatus").textContent || "")) {
              $("#detailStatus").textContent = e.loop ? "循环播放" : "一次性 " + Number(e.duration).toFixed(2) + "s";
            }
          }
        },
      });
    }
    d.time = 0;
    d.ended = false;
    $("#detailCanvas").style.display = "";
    if (isObliqueEntry(e) && d.player) {
      configureObliqueDetail(d, d.player);
      fitObliqueDetailCanvas(d);
    }
    if (d.mediaFailed) {
      // keep the persistent error message
    } else if (d.player && d.player.ready === false) {
      $("#detailStatus").textContent = "加载离线预览媒体…";
    } else {
      $("#detailStatus").textContent = e.loop ? "循环播放" : "一次性 " + Number(e.duration).toFixed(2) + "s";
    }
  }

  /** 给斜俯视详情绑定 8 方向按钮与时间轴范围（新建 player 后调用）。 */
  function configureObliqueDetail(d, player) {
    const wrap = $("#detailOblique");
    if (!wrap || !d.oblique) return;
    wrap.style.display = "";
    const dirs = $("#detailDirections");
    if (dirs) {
      dirs.innerHTML = "";
      d.oblique.directionId = player.directionId || "e";
      for (const dir of player.directions || []) {
        const b = el("button", "chip small dir-chip" + (dir.id === d.oblique.directionId ? " on" : ""), dir.label);
        b.dataset.direction = dir.id;
        b.title = "地面朝向 " + dir.label + "（" + dir.symbol + "）";
        b.addEventListener("click", () => {
          if (!state.detail || state.detail !== d || !d.player) return;
          d.oblique.directionId = dir.id;
          d.player.setFacing(dir.id);
          for (const other of dirs.querySelectorAll(".dir-chip")) other.classList.toggle("on", other.dataset.direction === dir.id);
          renderDetail(0, true);
        });
        dirs.appendChild(b);
      }
    }
    const range = $("#detailObliqueRange");
    if (range) {
      range.max = String(Math.round((Number(player.duration) || 1) * 1000));
      range.value = String(Math.round((d.time || 0) * 1000));
    }
    const pause = $("#detailObliquePause");
    if (pause) pause.textContent = d.oblique.playing ? "暂停" : "继续";
    updateObliqueUi(d);
  }

  function fitObliqueDetailCanvas(d) {
    if (!d || !d.player || typeof d.player.fit !== "function") return;
    const panel = $("#detail .panel");
    const styles = panel ? getComputedStyle(panel) : null;
    const padX = styles ? (parseFloat(styles.paddingLeft) || 0) + (parseFloat(styles.paddingRight) || 0) : 40;
    // 实际可用内容宽度（不含弹层 padding）；窄屏时画布按可用宽度显示，仍保持最近邻整数像素渲染。
    const availW = Math.max(120, Math.floor((panel ? panel.clientWidth : 960) - padX - 2));
    const availH = Math.max(120, Math.floor((window.innerHeight || 800) * 0.52));
    d.player.fit(availW, availH);
    const canvas = $("#detailCanvas");
    const cssWidth = Math.max(1, Math.min(d.player.canvas.width, availW));
    const cssHeight = Math.max(1, Math.round((cssWidth * (d.player.canvas.height || 180)) / (d.player.canvas.width || 320)));
    canvas.style.width = cssWidth + "px";
    canvas.style.height = cssHeight + "px";
    canvas.style.maxWidth = "100%";
  }

  function updateObliqueUi(d) {
    if (!d || !d.oblique) return;
    const dur = Math.max(0.0001, Number(d.e.duration) || 1);
    const time = Math.min(d.e.loop ? d.time % dur : d.time, dur);
    const range = $("#detailObliqueRange");
    if (range && document.activeElement !== range) range.value = String(Math.round(time * 1000));
    const dir = d.player && d.player.directions ? d.player.directions.find((item) => item.id === d.oblique.directionId) : null;
    const label = dir ? dir.label : d.oblique.directionId;
    const timeLabel = $("#detailObliqueTime");
    if (timeLabel) timeLabel.textContent = (state.playing && d.oblique.playing ? "" : "暂停 · ") + label + " · " + time.toFixed(2) + " / " + dur.toFixed(2) + "s";
  }

  function obliqueStatus(d) {
    const dur = Math.max(0.0001, Number(d.e.duration) || 1);
    const dir = d.player && d.player.directions ? d.player.directions.find((item) => item.id === d.oblique.directionId) : null;
    const label = dir ? dir.label : d.oblique.directionId;
    if (d.ended) return "斜俯视 · " + label + " · 已结束 · 可重播或拖轴";
    const paused = !state.playing || !d.oblique.playing;
    const time = d.e.loop ? d.time % dur : Math.min(d.time, dur);
    const tail = d.e.loop ? " · 循环周期 " + dur.toFixed(2) + "s" : "";
    return "斜俯视 · " + label + " · " + (paused ? "暂停" : "播放") + " " + time.toFixed(2) + " / " + dur.toFixed(2) + "s" + tail;
  }

  function disposeDetail() {
    const d = state.detail;
    if (!d) return;
    if (d.player) { try { d.player.dispose(); } catch (err) { console.error("[gallery] detail dispose failed", err); } }
    d.player = null;
    d.lease = null;
  }

  function renderDetail(dt, force) {
    const d = state.detail;
    if (!d || !d.player) return;
    const e = d.e;
    const oblique = isObliqueEntry(e);
    const dur = Math.max(0.0001, Number(e.duration) || 1);
    if (d.mediaFailed) return; // persistent missing-media message, never overwritten by frame ticks
    if (d.player.ready === false) {
      $("#detailStatus").textContent = "加载离线预览媒体…";
      return; // do not advance d.time or mark ended before the first frame is ready
    }
    const canAdvance = state.playing && !d.ended && (!oblique || d.oblique.playing);
    if (canAdvance) d.time += dt;
    if (!force && !state.playing) return;
    if (!force && oblique && !d.oblique.playing) return;
    if (d.time >= dur && !e.loop) {
      if (!d.ended) {
        d.player.render(dur - 1e-4);
        d.ended = true;
        if (oblique) {
          updateObliqueUi(d);
          $("#detailStatus").textContent = obliqueStatus(d);
        }
      }
      if (state.autoreplay) {
        d.hold = (d.hold || 0) + dt;
        if (d.hold > 0.9) {
          d.time = 0;
          d.ended = false;
          d.hold = 0;
          d.player.render(0);
        }
      }
      if (oblique) {
        updateObliqueUi(d);
        $("#detailStatus").textContent = obliqueStatus(d);
      } else if (d.ended) {
        $("#detailStatus").textContent = "已结束 · 单次特效按契约收尾（重播或自动重播）";
      }
    } else {
      const t = e.loop ? d.time % dur : d.time;
      d.player.render(t);
      if (oblique) {
        updateObliqueUi(d);
        $("#detailStatus").textContent = obliqueStatus(d);
      } else if (!d.ended) {
        $("#detailStatus").textContent = (e.loop ? "循环 " : "播放 ") + (e.loop ? t : Math.min(t, dur)).toFixed(2) + " / " + dur.toFixed(2) + "s";
      }
    }
  }

  function stepDetail(dt) {
    if (!state.detail || !state.detail.player) return;
    renderDetail(dt, false);
  }

  function closeDetail() {
    if (!state.detail) return;
    disposeDetail();
    state.detail = null;
    $("#detail").classList.remove("on");
  }

  // ------------------------------------------------------------- comparison
  function openCompare(key) {
    const group = groupByKey.get(key);
    if (!group) return;
    closeDetail();
    const variants = group.effects.map((k) => byUid.get(k)).filter(Boolean);
    if (!variants.length) return;
    const players = [];
    const panelsEl = $("#comparePanels");
    panelsEl.innerHTML = "";
    for (const v of variants) {
      const panel = { e: v, player: null, lease: null, pending: false, status: el("div", "cmp-status") };
      const box = el("div", "cmp-panel");
      box.dataset.uid = v.uid;
      const head = el("div", "cmp-head");
      head.appendChild(el("h4", "", v.name));
      const badges = el("div", "badges");
      badges.appendChild(el("span", "badge style-" + v.style, v.styleLabel || v.style));
      badges.appendChild(el("span", "badge", v.projectName || v.projectId));
      badges.appendChild(el("span", "badge", v.loop ? "循环" : "单次 " + Number(v.duration).toFixed(2) + "s"));
      head.appendChild(badges);
      box.appendChild(head);
      const canvas = el("canvas");
      canvas.width = v.size ? v.size[0] : 240;
      canvas.height = v.size ? v.size[1] : 150;
      canvas.style.maxWidth = "100%";
      canvas.style.height = "auto";
      canvas.style.imageRendering = v.style === "pixel" ? "pixelated" : "auto";
      panel.canvas = canvas;
      box.appendChild(canvas);
      box.appendChild(panel.status);
      panelsEl.appendChild(box);
      players.push(panel);
    }
    const maxDuration = Math.max(...variants.map((v) => Number(v.duration) || 1));
    state.compare = {
      key, group, panels: players, T: 0, playing: true, maxDuration,
      seed: 1,
    };
    $("#compare").classList.add("on");
    $("#compareTitle").textContent = group.name + " · 同技能多风格对照（共同绝对时间轴）";
    const range = $("#compareRange");
    range.max = String(Math.ceil(maxDuration * 1000));
    range.value = "0";
    // anchors
    const anchors = $("#compareAnchors");
    anchors.innerHTML = "";
    anchors.appendChild(el("span", "vlabel", "共同节点："));
    for (const a of group.anchors || []) {
      const b = el("button", "chip small", a.t.toFixed(2) + "s " + a.label);
      b.addEventListener("click", () => seekCompare(a.t));
      anchors.appendChild(b);
    }
    if (!(group.anchors || []).length) anchors.appendChild(el("span", "dim", "目录未提供共同节点"));
    for (const panel of players) tryComparePlayer(panel);
    renderCompare(0, true);
  }

  function tryComparePlayer(panel) {
    const v = panel.e;
    if (v.preview === "live" && v.live.kind === "style" && v.live.source === "webgl2") {
      if (!state.webgl.ok) {
        panel.status.textContent = "WebGL2 不可用";
        return;
      }
      const lease = (state.pool || webglPool()).acquire({ entry: webglEntryFor(v), canvasSize: v.size, seed: state.compare.seed, palette: paletteArg(), priority: 0 });
      if (!lease) {
        panel.pending = true;
        panel.status.textContent = "等待 WebGL2 渲染槽…";
        return;
      }
      panel.pending = false;
      panel.player = makeWebglPlayer(lease, v, panel.canvas);
    } else {
      try {
        panel.player = createPlayerFor(v, panel.canvas, { seed: state.compare.seed, priority: 0 });
      } catch (err) {
        panel.status.textContent = "无法播放: " + (err.message || err);
        return;
      }
    }
    panel.status.textContent = "";
  }

  function clearPanel(panel) {
    const ctx = panel.canvas.getContext("2d");
    ctx.clearRect(0, 0, panel.canvas.width, panel.canvas.height);
  }

  function renderCompare(dt, force) {
    const c = state.compare;
    if (!c) return;
    if (state.playing && c.playing) c.T += dt;
    if (c.T > c.maxDuration + 0.7 && state.autoreplay) c.T = 0;
    for (const panel of c.panels) {
      const v = panel.e;
      if (!panel.player) continue;
      const dur = Math.max(0.0001, Number(v.duration) || 1);
      if (v.loop) {
        const t = c.T % dur;
        panel.player.render(t);
        panel.status.textContent = "循环 · " + t.toFixed(2) + "/" + dur.toFixed(2) + "s";
      } else if (c.T < dur) {
        panel.player.render(c.T);
        panel.status.textContent = "播放 " + c.T.toFixed(2) + "/" + dur.toFixed(2) + "s";
      } else {
        clearPanel(panel);
        const extra = c.T - dur;
        panel.status.textContent = "已结束（" + dur.toFixed(2) + "s，已过 " + extra.toFixed(2) + "s）";
      }
    }
    const range = $("#compareRange");
    range.max = String(Math.ceil(c.maxDuration * 1000));
    if (force || document.activeElement !== range) range.value = String(Math.round(c.T * 1000));
    $("#compareTime").textContent = c.T.toFixed(2) + "s / 绝对时间 " + c.maxDuration.toFixed(2) + "s";
  }

  function seekCompare(t) {
    const c = state.compare;
    if (!c) return;
    c.T = clamp(t, 0, c.maxDuration);
    renderCompare(0, true);
  }

  function disposeCompare() {
    const c = state.compare;
    if (!c) return;
    for (const panel of c.panels) {
      if (panel.player) { try { panel.player.dispose(); } catch (err) { console.error("[gallery] compare dispose failed", err); } }
      panel.player = null;
      panel.lease = null;
    }
    state.compare = null;
  }

  function closeCompare() {
    if (!state.compare) return;
    disposeCompare();
    $("#compare").classList.remove("on");
  }

  // ------------------------------------------------------------- sources/licenses
  function renderSources() {
    const box = $("#sources");
    box.innerHTML = "";
    const summary = el("summary", "", "来源项目索引（" + data.projects.length + " 个项目 · 固定版本与许可）");
    box.appendChild(summary);
    const list = el("div", "srclist");
    for (const p of data.projects) {
      const row = el("div", "srcrow");
      const head = el("div", "srchead");
      head.appendChild(el("b", "", p.name || p.id));
      head.appendChild(el("code", "id", p.id));
      head.appendChild(el("span", "badge " + (p.status === "available" ? "ok" : "warn"), p.status));
      head.appendChild(el("span", "dim", (p.license || "许可未知") + (p.commit ? " @ " + String(p.commit).slice(0, 8) : "")));
      head.appendChild(el("span", "dim", p.counts.total + " 条目 · 实时 " + p.counts.live + " / 离线 " + p.counts.offline + (p.counts.reuse ? " / 复用 " + p.counts.reuse : "") + " / 链接 " + p.counts.link + " / 索引 " + p.counts.index));
      if (p.counts.total > 0) {
        const b = el("button", "chip small", "筛选此来源");
        b.addEventListener("click", () => {
          state.chips.clear();
          for (const c of document.querySelectorAll(".chip.on")) c.classList.remove("on");
          state.chips.add("project:" + p.id);
          for (const c of document.querySelectorAll('.chip[data-chip="project:' + p.id + '"]')) c.classList.add("on");
          applyFilter();
          window.scrollTo({ top: 0, behavior: "smooth" });
        });
        head.appendChild(b);
      }
      row.appendChild(head);
      if (p.repo) {
        const links = el("div", "srclinks");
        links.appendChild(linkButton("仓库", p.repo));
        if (p.commit) links.appendChild(linkButton("固定提交", p.repo.replace(/\.git$/, "") + "/tree/" + p.commit));
        if (p.previewUrl) links.appendChild(linkButton("项目预览", p.previewUrl));
        if (p.licenseUrl) links.appendChild(linkButton("许可证", p.licenseUrl));
        row.appendChild(links);
      }
      if (p.reason) row.appendChild(el("div", "dim", "状态说明：" + p.reason));
      list.appendChild(row);
    }
    box.appendChild(list);
  }

  function renderLicenses() {
    const box = $("#licenses");
    box.innerHTML = "";
    for (const n of data.notices || []) {
      const d = el("details", "notice");
      d.appendChild(el("summary", "", n.title));
      const pre = el("pre", "", n.text);
      d.appendChild(pre);
      box.appendChild(d);
    }
    const projectLicenses = el("div", "project-licenses");
    projectLicenses.appendChild(el("h4", "", "各来源许可"));
    for (const p of data.projects) {
      const row = el("div", "license-row");
      row.appendChild(el("span", "", p.name || p.id));
      row.appendChild(el("span", "dim", p.license || "未标注"));
      if (p.repo) row.appendChild(linkButton("仓库", p.repo));
      projectLicenses.appendChild(row);
    }
    box.appendChild(projectLicenses);
  }

  function linkButton(label, href) {
    const a = el("a", "linkbtn", label + " ↗");
    a.href = href;
    a.target = "_blank";
    a.rel = "noopener noreferrer";
    return a;
  }
  function openExternal(url) {
    // External links are only ever opened by an explicit user action, and only for real HTTP(S) addresses.
    if (typeof url !== "string" || !url.trim()) return;
    let parsed;
    try { parsed = new URL(url); } catch { return; }
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return;
    window.open(parsed.href, "_blank", "noopener,noreferrer");
  }

  // --------------------------------------------------------------- filter UI
  const tagBox = $("#tags");
  for (const g of GROUPS) {
    const wrap = el("div", "group" + (g.scroll ? " scroll" : ""));
    wrap.appendChild(el("span", "glabel", g.label));
    const body = el("div", "chips");
    for (const [v, label] of g.values) {
      const n = g.count ? tagCount(v) : null;
      const chip = el("button", "chip", label + (n ? " " + n : ""));
      chip.dataset.chip = v;
      chip.addEventListener("click", () => {
        if (state.chips.has(v)) state.chips.delete(v);
        else state.chips.add(v);
        chip.classList.toggle("on");
        applyFilter();
      });
      body.appendChild(chip);
    }
    wrap.appendChild(body);
    tagBox.appendChild(wrap);
  }

  function applyFilter() {
    markVisibilityDirty();
    let n = 0;
    for (const card of cards.values()) {
      const ok = matches(card.e);
      card.el.hidden = !ok;
      if (!ok) deactivate(card);
      if (ok) n++;
    }
    $("#count").textContent = n + " / " + effects.length + " 个特效 · 实时 " + data.previewModes.find((m) => m.id === "live").count + " / 离线 " + data.previewModes.find((m) => m.id === "offline").count + (data.previewModes.find((m) => m.id === "reuse") ? " / 复用 " + data.previewModes.find((m) => m.id === "reuse").count : "") + " / 链接 " + data.previewModes.find((m) => m.id === "link").count + " / 索引 " + data.previewModes.find((m) => m.id === "index").count;
    updateStat();
  }

  function applyZoom() {
    document.documentElement.style.setProperty("--zoom", state.zoom);
  }

  // --------------------------------------------------------------- controls
  $("#q").addEventListener("input", (ev) => { state.q = ev.target.value.trim(); applyFilter(); });
  $("#reset").addEventListener("click", () => {
    state.q = "";
    $("#q").value = "";
    state.chips.clear();
    for (const c of document.querySelectorAll(".chip.on")) c.classList.remove("on");
    applyFilter();
  });
  $("#play").addEventListener("click", () => {
    state.playing = !state.playing;
    $("#play").textContent = state.playing ? "暂停" : "继续";
    $("#play").classList.toggle("on", !state.playing);
  });
  $("#autoreplay").addEventListener("change", (ev) => (state.autoreplay = ev.target.checked));
  $("#showActor").addEventListener("change", (ev) => {
    state.showActor = ev.target.checked;
    for (const card of cards.values()) {
      if (card.e.live && card.e.live.kind === "pixelfx") deactivate(card);
    }
    if (state.detail && state.detail.e.live && state.detail.e.live.kind === "pixelfx") {
      disposeDetail();
      tryDetailPlayer(0);
    }
  });
  $("#zoom").value = String(state.zoom);
  $("#zoom").addEventListener("change", (ev) => {
    state.zoom = Number(ev.target.value);
    localStorage.setItem("codefx.zoom", state.zoom);
    applyZoom();
  });
  const palSel = $("#palette");
  for (const [k, v] of Object.entries(PALETTES)) {
    const o = el("option", "", v.label);
    o.value = k;
    palSel.appendChild(o);
  }
  palSel.addEventListener("change", (ev) => {
    state.palette = ev.target.value;
    restartAllPlayers();
  });

  function restartAllPlayers() {
    for (const card of cards.values()) {
      const wasActive = card.active;
      if (wasActive) {
        deactivate(card);
        activate(card);
      }
    }
    if (state.detail) {
      const e = state.detail.e;
      const seed = state.detail.seed;
      disposeDetail();
      state.detail.seed = seed;
      tryDetailPlayer(0);
      renderDetail(0, true);
    }
    if (state.compare) {
      for (const panel of state.compare.panels) {
        if (panel.player) { try { panel.player.dispose(); } catch { /* ignore */ } panel.player = null; }
        tryComparePlayer(panel);
      }
      renderCompare(0, true);
    }
  }

  document.addEventListener("keydown", (ev) => {
    if (ev.key === "/" && document.activeElement !== $("#q")) {
      ev.preventDefault();
      $("#q").focus();
    } else if (ev.key === "Escape") {
      if (state.compare) closeCompare();
      else closeDetail();
      $("#q").blur();
    }
  });

  // detail controls
  $("#detailClose").addEventListener("click", closeDetail);
  $("#detail").addEventListener("click", (ev) => { if (ev.target.id === "detail") closeDetail(); });
  $("#detailReplay").addEventListener("click", () => {
    const d = state.detail;
    if (!d || !d.player) return;
    d.time = 0;
    d.ended = false;
    d.hold = 0;
    if (d.oblique) {
      d.oblique.playing = true;
      const pause = $("#detailObliquePause");
      if (pause) pause.textContent = "暂停";
    }
    d.player.render(0);
    renderDetail(0, true);
  });
  // 斜俯视详情控件：八方向 / 暂停 / 重播 / 拖轴（仅 perspective 条目可见）
  if ($("#detailObliquePause")) {
    $("#detailObliquePause").addEventListener("click", () => {
      const d = state.detail;
      if (!d || !d.oblique || !d.player) return;
      d.oblique.playing = !d.oblique.playing;
      $("#detailObliquePause").textContent = d.oblique.playing ? "暂停" : "继续";
      renderDetail(0, true);
    });
  }
  if ($("#detailObliqueReplay")) {
    $("#detailObliqueReplay").addEventListener("click", () => {
      $("#detailReplay").click();
    });
  }
  if ($("#detailObliqueRange")) {
    $("#detailObliqueRange").addEventListener("input", (ev) => {
      const d = state.detail;
      if (!d || !d.oblique || !d.player) return;
      d.oblique.playing = false;
      const pause = $("#detailObliquePause");
      if (pause) pause.textContent = "继续";
      d.ended = false;
      d.hold = 0;
      d.time = Math.max(0, Number(ev.target.value) / 1000 || 0);
      renderDetail(0, true);
    });
  }
  window.addEventListener("resize", () => {
    const d = state.detail;
    if (d && isObliqueEntry(d.e) && d.player) {
      fitObliqueDetailCanvas(d);
      renderDetail(0, true);
    }
  });
  $("#detailSeed").addEventListener("change", (ev) => {
    const d = state.detail;
    if (!d) return;
    d.seed = Number(ev.target.value) || 1;
    disposeDetail();
    tryDetailPlayer(0);
    renderDetail(0, true);
  });
  $("#detailCompare").addEventListener("click", () => {
    const d = state.detail;
    if (!d || !d.e.variantGroup) return;
    const key = d.e.variantGroup;
    closeDetail();
    openCompare(key);
  });

  // comparison controls
  $("#compareClose").addEventListener("click", closeCompare);
  $("#compare").addEventListener("click", (ev) => { if (ev.target.id === "compare") closeCompare(); });
  $("#comparePlay").addEventListener("click", () => {
    if (!state.compare) return;
    state.compare.playing = !state.compare.playing;
    $("#comparePlay").textContent = state.compare.playing ? "暂停" : "继续";
  });
  $("#compareReplay").addEventListener("click", () => seekCompare(0));
  $("#compareRange").addEventListener("input", (ev) => seekCompare(Number(ev.target.value) / 1000));

  // ------------------------------------------------------------------ boot
  renderSources();
  renderLicenses();
  $("#count").textContent = effects.length + " / " + effects.length + " 个特效";
  updateWebglStatus({ contexts: 0, active: 0, queued: 0, lost: 0 });
  applyZoom();
  applyFilter();
  requestAnimationFrame(frame);

  // Debug/test hooks: deterministic selectors + a tiny API for the CDP acceptance test.
  window.__GALLERY__ = {
    data,
    runtime,
    effects,
    state,
    byUid,
    api: {
      openDetail: (key) => { const e = byAnyId.get(key); if (e) openDetail(e); },
      closeDetail,
      openCompare,
      closeCompare,
      resetFilters: () => $("#reset").click(),
      setSearch: (q) => { state.q = q; $("#q").value = q; applyFilter(); },
      filter: (chip) => {
        state.chips.add(chip);
        const b = document.querySelector('.chip[data-chip="' + chip + '"]');
        if (b) b.classList.add("on");
        applyFilter();
      },
      cardFor: (key) => { const e = byAnyId.get(key); return e ? cards.get(e.uid) : null; },
      replayCard: (key) => {
        const e = byAnyId.get(key);
        const card = e ? cards.get(e.uid) : null;
        if (!card) return false;
        card.clock = 0;
        card.ended = false;
        card.hold = 0;
        if (card.player) card.player.render(0);
        return true;
      },
      visibleCards: () => [...document.querySelectorAll(".card")].filter((c) => !c.hidden),
      pixelStats: (card) => {
        const canvas = card && card.canvas;
        if (!canvas) return null;
        const ctx = canvas.getContext("2d");
        const d = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
        let opaque = 0, hash = 0;
        for (let i = 0; i < d.length; i += 4) {
          if (d[i + 3]) opaque++;
          hash = (hash * 31 + d[i] + d[i + 1] * 3 + d[i + 2] * 7) >>> 0;
        }
        return { w: canvas.width, h: canvas.height, opaque, hash };
      },
      webglStats: () => (state.pool ? state.pool.stats() : null),
      atlasStats: () => getAtlasCacheStats(),
      cardState: (key) => {
        const e = byAnyId.get(key);
        const card = e ? cards.get(e.uid) : null;
        if (!card) return null;
        const p = card.player;
        return {
          active: !!card.active,
          preview: e.preview,
          perspective: e.perspective || null,
          hasPlayer: !!p,
          clock: card.clock || 0,
          ended: !!card.ended,
          mediaState: card.mediaState || null,
          status: card.statusEl ? card.statusEl.textContent : "",
          ready: p && typeof p.ready === "boolean" ? p.ready : null,
          failed: p && typeof p.failed === "boolean" ? p.failed : null,
          frameIndex: p && typeof p.frameIndex === "number" ? p.frameIndex : null,
          frameCount: p && typeof p.frameCount === "number" ? p.frameCount : null,
          embedded: p && typeof p.embedded === "boolean" ? p.embedded : null,
          src: p && p.src ? p.src : null,
        };
      },
      // 斜俯视详情：确定性拖轴/切方向（与真实控件走同一渲染路径，真实控件另由 DOM 事件测试覆盖）。
      setDetailTime: (seconds) => {
        const d = state.detail;
        if (!d || !d.oblique || !d.player) return null;
        d.oblique.playing = false;
        d.ended = false;
        d.hold = 0;
        d.time = Math.max(0, Number(seconds) || 0);
        renderDetail(0, true);
        return d.time;
      },
      setDetailFacing: (directionId) => {
        const d = state.detail;
        if (!d || !d.oblique || !d.player) return null;
        d.oblique.directionId = d.player.setFacing(directionId);
        const dirs = $("#detailDirections");
        if (dirs) for (const btn of dirs.querySelectorAll(".dir-chip")) btn.classList.toggle("on", btn.dataset.direction === d.oblique.directionId);
        renderDetail(0, true);
        return d.oblique.directionId;
      },
      setDetailPaused: (paused) => {
        const d = state.detail;
        if (!d || !d.oblique) return null;
        d.oblique.playing = paused !== true;
        const pause = $("#detailObliquePause");
        if (pause) pause.textContent = d.oblique.playing ? "暂停" : "继续";
        renderDetail(0, true);
        return d.oblique.playing;
      },
      compareState: () => state.compare && {
        T: state.compare.T,
        panels: state.compare.panels.map((p) => ({ uid: p.e.uid, status: p.status.textContent, w: p.canvas.width, h: p.canvas.height })),
      },
      detailState: () => state.detail && {
        uid: state.detail.e.uid, time: state.detail.time, ended: state.detail.ended,
        perspective: state.detail.e.perspective || null,
        status: $("#detailStatus").textContent,
        mediaState: state.detail.mediaState || null,
        mediaFailed: !!state.detail.mediaFailed,
        ready: state.detail.player && typeof state.detail.player.ready === "boolean" ? state.detail.player.ready : null,
        frameIndex: state.detail.player && typeof state.detail.player.frameIndex === "number" ? state.detail.player.frameIndex : null,
        frameCount: state.detail.player && typeof state.detail.player.frameCount === "number" ? state.detail.player.frameCount : null,
        embedded: state.detail.player && typeof state.detail.player.embedded === "boolean" ? state.detail.player.embedded : null,
        directionId: state.detail.oblique ? state.detail.oblique.directionId : null,
        obliquePlaying: state.detail.oblique ? state.detail.oblique.playing : null,
        canvas: (() => { const c = $("#detailCanvas"); return c ? { w: c.width, h: c.height } : null; })(),
        // 当前帧排序与残影刀尖分层证据（每帧恰好一层 tip）；仅斜俯视播放器提供。
        inspect: state.detail.player && typeof state.detail.player.inspect === "function" ? state.detail.player.inspect() : null,
        controls: (() => {
          const wrap = $("#detailOblique");
          if (!wrap || wrap.style.display === "none") return null;
          return {
            visible: true,
            directions: [...document.querySelectorAll("#detailDirections .dir-chip")].map((b) => ({ id: b.dataset.direction, label: b.textContent, on: b.classList.contains("on") })),
            pauseLabel: $("#detailObliquePause") ? $("#detailObliquePause").textContent : null,
            range: $("#detailObliqueRange") ? { value: $("#detailObliqueRange").value, max: $("#detailObliqueRange").max } : null,
            timeLabel: $("#detailObliqueTime") ? $("#detailObliqueTime").textContent : null,
            statusLabel: $("#detailStatus") ? $("#detailStatus").textContent : null,
            info: [...document.querySelectorAll("#detailInfo li")].map((li) => li.textContent),
            detailTags: [...document.querySelectorAll("#detailTags .chip")].map((b) => b.textContent),
          };
        })(),
      },
    },
  };
  // Surface uncaught client errors to the acceptance test without hiding them.
  window.addEventListener("error", (ev) => { (window.__GALLERY_ERRORS__ ||= []).push(String(ev.message || ev.error)); });
  window.addEventListener("unhandledrejection", (ev) => { (window.__GALLERY_ERRORS__ ||= []).push("unhandledrejection: " + String(ev.reason)); });
}