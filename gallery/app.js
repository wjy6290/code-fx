// code-fx gallery — client app. Runs as a classic script after the pixelfx bundle has set window.__PIXELFX__.
// One canvas per effect, created lazily when a card scrolls into view and released when it leaves; a single
// requestAnimationFrame loop drives whatever is on screen. All fx modules come from the bundle, so this file
// never imports anything.

(function () {
  "use strict";

  const { core, effects } = window.__PIXELFX__;
  const CAT_CN = {
    moves: "招式", fire: "火", explosions: "爆炸", water: "水", ice: "冰", lightning: "闪电",
    scifi: "科幻", melee: "近战", impacts: "打击", projectiles: "弹道", spawn: "生成/死亡",
    arcane: "奥术", holy: "神圣", shadow: "暗影", status: "状态", nature: "自然", weather: "天气",
    ui: "界面", pickups: "拾取", transitions: "转场", critters: "生物",
  };
  const PALETTES = {
    default: { label: "默认调色板", palette: null },
    ice: { label: "冰蓝", palette: ["#0a1024", "#122045", "#1c3a72", "#2c62a0", "#4a94c8", "#8ccbf0", "#cdeeff", "#ffffff"] },
    poison: { label: "毒绿", palette: ["#0a1408", "#16280e", "#254016", "#3a6020", "#5a8c2c", "#8cc244", "#c8f080", "#ffffff"] },
    gold: { label: "黄金", palette: ["#1a1004", "#33200a", "#5e3c10", "#94621a", "#c89224", "#efc24c", "#ffe98a", "#fffbe0"] },
    monochrome: { label: "灰白", palette: ["#0c0c10", "#1c1c22", "#34343c", "#565660", "#82828e", "#b4b4c0", "#e2e2ea", "#ffffff"] },
    candy: { label: "糖果", palette: ["#2a0a2e", "#55124e", "#8c1f74", "#c73a8e", "#f06aa8", "#ffa2c4", "#ffd6e6", "#ffffff"] },
  };

  const state = {
    q: "",
    chips: new Set(), // "group:value"
    palette: "default",
    zoom: Number(localStorage.getItem("codefx.zoom") || 2),
    playing: true,
    autoreplay: true,
    showActor: true,
    active: new Set(),
    fps: 0,
  };

  // ---- metadata ----------------------------------------------------------
  for (const e of effects) {
    const m = e.meta;
    const tags = new Set(m.tags || []);
    tags.add("cat:" + e.id.split("/")[0]);
    tags.add(e.sim ? "form:sim" : "form:pure");
    tags.add(m.loop ? "loop:loop" : "loop:oneshot");
    if (e.act) tags.add("feat:act");
    if (m.actor) tags.add("feat:actor");
    tags.add(e.source === "ours" ? "src:ours" : "src:upstream");
    e.tags = [...tags];
  }

  // ---- tag groups for the filter bar ------------------------------------
  const GROUPS = [
    { id: "cat", label: "分类", values: Object.keys(CAT_CN).map((c) => ["cat:" + c, CAT_CN[c]]), sort: false },
    { id: "form", label: "形态", values: [["form:sim", "模拟型"], ["form:pure", "纯函数型"]], sort: false },
    { id: "loop", label: "循环", values: [["loop:loop", "无缝循环"], ["loop:oneshot", "一次性"]], sort: false },
    { id: "feat", label: "特性", values: [["feat:act", "带动作编排"], ["feat:actor", "含替身角色"]], sort: false },
    { id: "src", label: "来源", values: [["src:ours", "自研"], ["src:upstream", "上游"]], sort: false },
  ];
  // free-form content tags, most common first, minus words the groups already cover
  const STOP = new Set(["loop", "one-shot", "impact", "effect"]);
  const freeCount = new Map();
  for (const e of effects) for (const t of e.meta.tags || []) if (!STOP.has(t)) freeCount.set(t, (freeCount.get(t) || 0) + 1);
  const freeTags = [...freeCount.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
  GROUPS.push({ id: "tag", label: "内容标签", values: freeTags.map(([t, n]) => ["tag:" + t, t]), count: true, sort: false, scroll: true });

  const el = (tag, cls, text) => {
    const n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text !== undefined) n.textContent = text;
    return n;
  };
  const $ = (sel) => document.querySelector(sel);

  // ---- matches ----------------------------------------------------------
  const byId = new Map(effects.map((e) => [e.id, e]));
  function matches(e) {
    if (state.q) {
      const q = state.q.toLowerCase();
      const hay = (e.id + " " + (e.meta.name || "") + " " + (e.meta.desc || "") + " " + e.tags.join(" ")).toLowerCase();
      if (!hay.includes(q)) return false;
    }
    const groups = {};
    for (const chip of state.chips) {
      const [g, v] = chip.split(":");
      (groups[g] ||= []).push(v);
    }
    for (const g of Object.keys(groups)) {
      if (!groups[g].some((v) => e.tags.includes(g + ":" + v))) return false;
    }
    return true;
  }

  // ---- cards ------------------------------------------------------------
  const cards = new Map();
  const grid = $("#grid");

  function makeCard(e) {
    const m = e.meta;
    const [w, h] = m.size;
    const card = {
      e, el: el("article", "card"), canvas: el("canvas"), frame: null, img: null, bg: null,
      actor: null, fx: null, t: 0, hold: 0, ended: false, error: null,
    };
    card.el.dataset.id = e.id;
    card.canvas.width = w;
    card.canvas.height = h;
    const thumb = el("div", "thumb");
    thumb.dataset.id = e.id;
    thumb.appendChild(card.canvas);
    const prog = el("div", "prog");
    card.prog = prog;
    thumb.appendChild(prog);
    const playHint = el("div", "hint", "点击重播");
    card.hint = playHint;
    thumb.appendChild(playHint);
    thumb.addEventListener("click", () => {
      restart(card);
      openDetail(card);
    });
    card.thumb = thumb;
    card.el.appendChild(thumb);

    const info = el("div", "info");
    const head = el("div", "head");
    head.appendChild(el("h3", "", m.name || e.id));
    const badges = el("div", "badges");
    if (e.source === "ours") badges.appendChild(el("span", "badge ours", "自研"));
    badges.appendChild(el("span", "badge " + (e.sim ? "sim" : "pure"), e.sim ? "模拟" : "纯函数"));
    if (m.loop) badges.appendChild(el("span", "badge loop", "循环"));
    if (e.act) badges.appendChild(el("span", "badge act", "act"));
    if (!m.loop) badges.appendChild(el("span", "badge once", "单次"));
    head.appendChild(badges);
    info.appendChild(head);
    info.appendChild(el("code", "id", e.id));
    info.appendChild(el("p", "desc", m.desc || ""));
    const foot = el("div", "foot");
    foot.appendChild(el("span", "", m.size[0] + "×" + m.size[1]));
    foot.appendChild(el("span", "", (m.duration || 0) + "s"));
    foot.appendChild(el("span", "", (m.fps || 30) + "fps"));
    if (e.lines) foot.appendChild(el("span", "", e.lines + " 行"));
    info.appendChild(foot);
    card.el.appendChild(info);
    return card;
  }

  function optionsFor(card) {
    const preset = PALETTES[state.palette];
    const o = { x: card.e.meta.origin[0], y: card.e.meta.origin[1] };
    if (preset.palette) o.palette = preset.palette;
    if (card.seed !== undefined) o.seed = card.seed;
    return o;
  }

  function restart(card) {
    const m = card.e.meta;
    if (!card.frame) return;
    card.fx = core.createFx(card.e.mod, optionsFor(card));
    card.t = 0;
    card.hold = 0;
    card.ended = false;
    card.el.classList.remove("ended");
  }

  function activate(card) {
    if (card.frame) return;
    const m = card.e.meta;
    const [w, h] = m.size;
    card.frame = core.createFrame(w, h);
    card.img = new ImageData(w, h);
    card.bg = m.bg === "none" ? null : core.backdrop(m.bg, w, h, m.origin[1]);
    card.actor = m.actor && state.showActor ? core.stockActor(m.actor === 2 ? 2 : 1) : null;
    restart(card);
    render(card, 0);
  }

  function deactivate(card) {
    if (!card.frame) return;
    card.frame = null;
    card.img = null;
    card.fx = null;
    card.actor = null;
    card.prog.style.width = "0%";
  }

  function render(card, dt) {
    if (!card.frame || !card.fx) return;
    const m = card.e.meta;
    if (state.playing && dt > 0 && !card.ended) {
      card.fx.update(dt);
      card.t += dt;
      if (card.fx.done()) card.ended = true;
    }
    if (card.ended) {
      // keep the last frame that still had pixels on screen: an ended one-shot draws nothing by contract
      if (state.autoreplay) {
        card.hold += dt;
        if (card.hold > 0.7) restart(card);
      }
      card.prog.style.width = "100%";
      return;
    }
    const frame = card.frame, fx = card.fx;
    core.clearFrame(frame);
    fx.draw(frame, "back");
    if (card.actor) {
      const t = m.loop ? fx.t % (m.duration || 1) : Math.min(fx.t, m.duration || 1);
      const alpha = core.actorAlphaOf(card.e.mod, t, fx.options);
      core.drawActor(core.painterFor(frame).place(m.origin[0], m.origin[1]), card.actor, alpha);
    }
    fx.draw(frame, "front");
    core.composite(frame, card.img.data, card.bg);
    card.canvas.getContext("2d").putImageData(card.img, 0, 0);
    const dur = m.duration || 1;
    const t = m.loop ? (fx.t % dur) / dur : Math.min(1, fx.t / dur);
    card.prog.style.width = (t * 100).toFixed(1) + "%";
  }

  // ---- build grid -------------------------------------------------------
  for (const e of effects) {
    const card = makeCard(e);
    cards.set(e.id, card);
    grid.appendChild(card.el);
  }

  const io = new IntersectionObserver(
    (entries) => {
      for (const ent of entries) {
        const card = cards.get(ent.target.dataset.id);
        if (!card) continue;
        const on = ent.isIntersecting && !card.el.hidden;
        card.thumb.classList.toggle("visible", on);
        if (on) {
          activate(card);
          state.active.add(card);
        } else {
          state.active.delete(card);
          deactivate(card);
        }
      }
    },
    { rootMargin: "120px 0px" }
  );
  for (const card of cards.values()) io.observe(card.thumb);

  // ---- animation loop ---------------------------------------------------
  let last = 0, acc = 0, frames = 0, stepAt = 0;
  const STEP = 1000 / 30; // the gallery renders at 30 fps: plenty for pixel effects, half the CPU of 60
  function frame(now) {
    requestAnimationFrame(frame);
    if (now - stepAt < STEP - 2) return;
    const dtRaw = last ? (now - last) / 1000 : 0;
    last = now;
    stepAt = now;
    const dt = Math.min(0.09, dtRaw);
    acc += dtRaw;
    frames++;
    if (acc > 0.5) {
      state.fps = Math.round(frames / acc);
      acc = 0;
      frames = 0;
      $("#stat").textContent = state.active.size + " 个在渲染 · " + state.fps + " fps";
    }
    for (const card of state.active) render(card, dt);
    renderDetail(dt);
  }
  requestAnimationFrame(frame);

  // ---- filter bar -------------------------------------------------------
  const tagBox = $("#tags");
  for (const g of GROUPS) {
    const wrap = el("div", "group" + (g.scroll ? " scroll" : ""));
    wrap.appendChild(el("span", "glabel", g.label));
    const body = el("div", "chips");
    for (const [v, label] of g.values) {
      const n = g.count ? freeCount.get(v.slice(4)) : null;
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
    let n = 0;
    for (const [id, card] of cards) {
      const ok = matches(card.e);
      card.el.hidden = !ok;
      if (!ok) {
        state.active.delete(card);
        deactivate(card);
        card.thumb.classList.remove("visible");
      }
      if (ok) n++;
    }
    $("#count").textContent = n + " / " + effects.length + " 个特效";
    applyZoom();
  }

  function applyZoom() {
    document.documentElement.style.setProperty("--zoom", state.zoom);
  }

  $("#q").addEventListener("input", (ev) => {
    state.q = ev.target.value.trim();
    applyFilter();
  });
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
  });
  $("#autoreplay").addEventListener("change", (ev) => (state.autoreplay = ev.target.checked));
  $("#showActor").addEventListener("change", (ev) => {
    state.showActor = ev.target.checked;
    for (const card of cards.values()) {
      const m = card.e.meta;
      card.actor = m.actor && state.showActor ? core.stockActor(m.actor === 2 ? 2 : 1) : null;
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
    for (const card of cards.values()) restart(card);
    if (detail.open) restartDetail();
  });
  document.addEventListener("keydown", (ev) => {
    if (ev.key === "/" && document.activeElement !== $("#q")) {
      ev.preventDefault();
      $("#q").focus();
    } else if (ev.key === "Escape") {
      $("#q").blur();
      closeDetail();
    }
  });

  // ---- detail ------------------------------------------------------------
  const detail = { open: null, card: null, fx: null, frame: null, img: null, bg: null, actor: null, t: 0, canvas: null };
  function openDetail(card) {
    const m = card.e.meta;
    detail.open = card;
    detail.card = card;
    $("#detail").classList.add("on");
    $("#detailTitle").textContent = m.name + "  ·  " + card.e.id;
    $("#detailDesc").textContent = m.desc;
    const info = [];
    info.push(card.e.sim ? "模拟型 create(o)" : "纯函数型 draw(p,t,o)");
    info.push((m.loop ? "无缝循环 " : "一次性 ") + (m.duration || 1) + "s @" + (m.fps || 30) + "fps");
    info.push("画布 " + m.size[0] + "×" + m.size[1] + " · 原点 " + m.origin[0] + "," + m.origin[1]);
    info.push("调色板 " + (m.options && m.options.palette ? m.options.palette.length + " 阶" : "—") + " · seed " + ((m.options && m.options.seed) ?? 1));
    if (card.e.act) info.push("含 act 动作编排（" + (card.e.mod.act.hits ? card.e.mod.act.hits.length : 0) + " 个命中点）");
    $("#detailInfo").innerHTML = info.map((s) => "<li>" + s + "</li>").join("");
    const tagWrap = $("#detailTags");
    tagWrap.innerHTML = "";
    for (const t of card.e.tags) {
      const b = el("button", "chip small", t.replace("cat:", "").replace("form:", "").replace("loop:", "").replace("feat:", "").replace("src:", "来源:"));
      b.addEventListener("click", () => {
        if (state.chips.has(t)) state.chips.delete(t);
        else state.chips.add(t);
        $("#detail").classList.remove("on");
        detail.open = null;
        applyFilter();
      });
      tagWrap.appendChild(b);
    }
    detail.canvas = $("#detailCanvas");
    detail.canvas.width = m.size[0];
    detail.canvas.height = m.size[1];
    detail.frame = core.createFrame(m.size[0], m.size[1]);
    detail.img = new ImageData(m.size[0], m.size[1]);
    detail.bg = m.bg === "none" ? null : core.backdrop(m.bg, m.size[0], m.size[1], m.origin[1]);
    detail.actor = m.actor && state.showActor ? core.stockActor(m.actor === 2 ? 2 : 1) : null;
    restartDetail();
  }
  function restartDetail() {
    if (!detail.open) return;
    const m = detail.card.e.meta;
    detail.fx = core.createFx(detail.card.e.mod, optionsFor(detail.card));
    detail.t = 0;
    renderDetail(0, true);
  }
  function closeDetail() {
    detail.open = null;
    $("#detail").classList.remove("on");
  }
  function renderDetail(dt, force) {
    if (!detail.open || !detail.fx) return;
    const card = detail.card, m = card.e.meta;
    if (state.playing && dt > 0) {
      detail.fx.update(dt);
      detail.t += dt;
      if (detail.fx.done() && state.autoreplay) {
        detail.hold = (detail.hold || 0) + dt;
        if (detail.hold > 0.7) restartDetail();
      }
    }
    if (!force && !state.playing) return;
    const frame = detail.frame, fx = detail.fx;
    core.clearFrame(frame);
    fx.draw(frame, "back");
    if (detail.actor) {
      const t = m.loop ? fx.t % (m.duration || 1) : Math.min(fx.t, m.duration || 1);
      core.drawActor(core.painterFor(frame).place(m.origin[0], m.origin[1]), detail.actor, core.actorAlphaOf(card.e.mod, t, fx.options));
    }
    fx.draw(frame, "front");
    core.composite(frame, detail.img.data, detail.bg);
    detail.canvas.getContext("2d").putImageData(detail.img, 0, 0);
  }
  $("#detailClose").addEventListener("click", closeDetail);
  $("#detail").addEventListener("click", (ev) => {
    if (ev.target.id === "detail") closeDetail();
  });
  $("#detailReplay").addEventListener("click", restartDetail);
  $("#detailSeed").addEventListener("change", (ev) => {
    const v = Number(ev.target.value) || 1;
    detail.card.seed = v;
    restartDetail();
  });

  // ---- boot --------------------------------------------------------------
  $("#count").textContent = effects.length + " / " + effects.length + " 个特效";
  $("#stat").textContent = "0 个在渲染";
  applyZoom();
})();