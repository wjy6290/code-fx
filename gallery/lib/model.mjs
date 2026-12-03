// Shared data model for the multi-source gallery. Imported by gallery/build.mjs (Node) and validated by
// work/gallery-test.mjs. Keep this file dependency-free so it runs on a fresh checkout.

export const STYLES = ["pixel", "cartoon", "realistic", "other", "unknown"];
export const STYLE_CN = { pixel: "像素", cartoon: "卡通", realistic: "写实", other: "其他", unknown: "未知" };
// 视角（与风格相互独立）：首轮只登记固定镜头斜俯视，机器值固定为 "oblique"。没有该字段的条目是普通
// 横版/顶视角，沿用原有风格筛选；以后新增视角时在这里加枚举，并在对应注册表/构建校验里接线。
export const PERSPECTIVES = ["oblique"];
export const PERSPECTIVE_CN = { oblique: "斜俯视" };
export const PERSPECTIVE_TAG_PREFIX = "perspective:";
export const PREVIEW_MODES = ["live", "offline", "reuse", "link", "index"];
export const PREVIEW_CN = { live: "实时播放", offline: "离线预览", reuse: "复用规范动画", link: "官方链接", index: "仅索引" };
export const PROJECT_STATUS = ["available", "reference-only", "blocked"];

// A `link` preview must point at a real, user-openable HTTP(S) address. Empty strings, category pages
// without a value, local paths, ftp:/javascript: and malformed strings are not links; they fall back to index.
export function validHttpUrl(value) {
  if (typeof value !== "string") return false;
  const trimmed = value.trim();
  if (!trimmed) return false;
  try {
    const url = new URL(trimmed);
    return url.protocol === "http:" || url.protocol === "https:";
  } catch {
    return false;
  }
}

// Single source of truth for the final preview mode. Precedence:
//   1. an already wired player stays live;
//   2. baked offline frames stay offline (even when an official URL exists);
//   3. catalogue-only "index-only"/duplicate records stay index (source index / canonical duplicate);
//   4. everything else is a link only with a valid HTTP(S) previewUrl, otherwise index.
// `recommendedUse` is kept in adaptation data as the catalogue's future-integration suggestion; it does not
// overwrite the final mode when the usable resource is missing.
export function decidePreviewMode({ hasLivePlayer = false, hasOfflineFrames = false, recommendedUse = "adapt", previewUrl = null, duplicate = false } = {}) {
  if (hasLivePlayer) return "live";
  if (hasOfflineFrames) return "offline";
  if (duplicate || recommendedUse === "duplicate" || recommendedUse === "index-only") return "index";
  return validHttpUrl(previewUrl) ? "link" : "index";
}

// Gallery categories: the 21 pixelfx categories keep their names; external sources map into these or add
// one of the extra buckets below through an explicit category in the catalog/adapter.
export const CATEGORY_CN = {
  moves: "招式", fire: "火", explosions: "爆炸", water: "水", ice: "冰", lightning: "闪电",
  scifi: "科幻", melee: "近战", impacts: "打击", projectiles: "弹道", spawn: "生成/死亡",
  arcane: "奥术", holy: "神圣", shadow: "暗影", status: "状态", nature: "自然", weather: "天气",
  ui: "界面", pickups: "拾取", transitions: "转场", critters: "生物",
  fireworks: "烟花", summons: "召唤", beams: "光束", areas: "范围", vortexes: "漩涡", domains: "领域", other: "其他",
};
export const BASE_CATEGORIES = Object.keys(CATEGORY_CN);

export const PROJECT_LABELS = {
  pixelfx: "Pixelfx",
  "code-fx": "自研（code-fx）",
  "jeff-fx-forge": "Jeff FX",
  "pixel-vfx-codex": "Pixel VFX Codex",
};

export const uid = (projectId, sourceId) => projectId + ":" + sourceId;
export const splitUid = (key) => {
  const i = String(key).indexOf(":");
  if (i < 0) return [null, key];
  return [key.slice(0, i), key.slice(i + 1)];
};

const asArray = (v) => (Array.isArray(v) ? v : v === undefined || v === null ? [] : [v]);
const str = (v) => (typeof v === "string" ? v : v === undefined || v === null ? "" : String(v));

// Normalise one effect record. `origin`/`size` stay numeric pairs as required by the style contract; effects
// that are not playable do not need them.
export function normalizeEffect(raw, defaults = {}) {
  const e = { ...defaults, ...raw };
  const projectId = str(e.projectId);
  const sourceId = str(e.sourceId || (e.id ? String(e.id).replace(new RegExp("^" + projectId + ":"), "") : ""));
  const key = str(e.uid || uid(projectId, sourceId));
  const style = STYLES.includes(e.style) ? e.style : "unknown";
  const perspective = PERSPECTIVES.includes(e.perspective) ? e.perspective : null;
  const preview = PREVIEW_MODES.includes(e.preview) ? e.preview : "index";
  const size = Array.isArray(e.size) && e.size.length === 2 ? [Number(e.size[0]), Number(e.size[1])] : null;
  const origin = Array.isArray(e.origin) && e.origin.length === 2 ? [Number(e.origin[0]), Number(e.origin[1])] : null;
  const tags = [...new Set(asArray(e.tags).map(str).filter(Boolean))];
  const capabilities = {
    seed: !!(e.capabilities && e.capabilities.seed),
    palette: !!(e.capabilities && e.capabilities.palette),
  };
  return {
    uid: key,
    id: str(e.id || key),
    projectId,
    sourceId,
    name: str(e.name || e.id || key),
    nameEn: str(e.nameEn),
    desc: str(e.desc),
    style,
    perspective,
    category: str(e.category || "other"),
    tags,
    // Upstream/source content tags, in the original order. `tags` above is the internal filter vocabulary
    // (generated cat:/style:/form:/loop:/… entries included); the machine-readable manifest exports these
    // content tags so existing consumers see the same `tags` array they always did.
    contentTags: asArray(e.contentTags || e.tags).map(str).filter(Boolean),
    aliases: [...new Set(asArray(e.aliases).map(str).filter(Boolean))],
    preview,
    previewUrl: e.previewUrl ? str(e.previewUrl) : null,
    sourcePath: e.sourcePath ? str(e.sourcePath) : null,
    license: e.license && typeof e.license === "object" ? e.license : e.license ? { id: str(e.license) } : null,
    loop: !!e.loop,
    duration: Number.isFinite(Number(e.duration)) ? Number(e.duration) : null,
    fps: Number.isFinite(Number(e.fps)) ? Number(e.fps) : null,
    size,
    origin,
    capabilities,
    form: str(e.form || ""),
    referenceEffectId: e.referenceEffectId ? str(e.referenceEffectId) : null,
    duplicateOf: e.duplicateOf ? str(e.duplicateOf) : null,
    live: e.live || null,
    offline: e.offline || null,
    // Duplicate catalogue records can reuse an existing playable canonical entry instead of carrying media.
    reuseOf: e.reuseOf ? str(e.reuseOf) : null,
    adaptation: e.adaptation || null,
    fixture: !!e.fixture,
    source: str(e.source || ""),
    lines: Number.isFinite(Number(e.lines)) ? Number(e.lines) : null,
  };
}

// Build the tag vocabulary the UI filters use. Content tags (meta tags) stay free-form and are kept in
// `contentTags`; generated filter tags are only ever added to `tags` (internal), never to the manifest output.
export function decorateEffect(e, projectLabel) {
  const tags = new Set([...(e.contentTags || []), ...(e.tags || [])]);
  tags.add("cat:" + e.category);
  tags.add("style:" + e.style);
  if (e.perspective) tags.add(PERSPECTIVE_TAG_PREFIX + e.perspective);
  tags.add("preview:" + e.preview);
  tags.add("project:" + e.projectId);
  tags.add(e.projectId === "code-fx" ? "src:ours" : e.projectId === "pixelfx" ? "src:pixelfx" : "src:external");
  tags.add(e.loop ? "loop:loop" : "loop:oneshot");
  if (e.form) tags.add("form:" + e.form);
  if (e.fixture) tags.add("fixture:yes");
  if (e.projectId) tags.add("project-name:" + slug(projectLabel || e.projectId));
  e.tags = [...tags];
  return e;
}

export function slug(s) {
  return String(s || "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
}

// Variant groups: the pixelfx connection key ties the pixel original to its cartoon/realistic remakes.
// `anchors` are the shared absolute-time beats used by the side-by-side view.
// Perspective variants (e.g. 斜俯视) deliberately do NOT join the style comparison: the perspective axis is
// orthogonal to style, and the existing pixel/cartoon/realistic groups must keep exactly their three panels.
// Their horizontal original is still recorded as `referenceEffectId` and linked from the detail page.
export function buildVariantGroups(effects, anchorHints = {}) {
  const byUid = new Map(effects.map((e) => [e.uid, e]));
  const groups = new Map();
  for (const e of effects) {
    if (!e.referenceEffectId || e.perspective) continue;
    const target = byUid.get(e.referenceEffectId);
    if (!target) continue;
    const key = e.referenceEffectId;
    if (!groups.has(key)) {
      groups.set(key, {
        key,
        name: target.name,
        canonicalUid: key,
        effects: [key],
        anchors: anchorHints[key] || [],
      });
    }
    const g = groups.get(key);
    if (!g.effects.includes(e.uid)) g.effects.push(e.uid);
  }
  // Only groups with at least two members are interesting to the UI.
  return [...groups.values()].filter((g) => g.effects.length > 1);
}

// All invariants the build must enforce. Returns an array of {code, message, where} — empty means valid.
export function validateGallery(effects, projects, variants) {
  const errors = [];
  const seenUid = new Map();
  const seenId = new Map();
  for (const e of effects) {
    if (!e.uid) errors.push({ code: "missing-uid", message: "效果缺少连接键 <projectId>:<sourceEffectId>", where: describe(e) });
    if (seenUid.has(e.uid)) {
      errors.push({
        code: "duplicate-uid",
        message: `连接键冲突: ${e.uid}（${seenUid.get(e.uid)} 与 ${describe(e)}）`,
        where: describe(e),
      });
    } else seenUid.set(e.uid, describe(e));
    if (seenId.has(e.id)) {
      errors.push({
        code: "duplicate-id",
        message: `ID 冲突: ${e.id}（${seenId.get(e.id)} 与 ${describe(e)}）`,
        where: describe(e),
      });
    } else seenId.set(e.id, describe(e));
    if (!STYLES.includes(e.style)) errors.push({ code: "bad-style", message: `未知风格 ${e.style}: ${e.id}`, where: describe(e) });
    if (e.perspective && !PERSPECTIVES.includes(e.perspective)) {
      errors.push({ code: "bad-perspective", message: `未知视角 ${e.perspective}: ${e.id}`, where: describe(e) });
    }
    if (!PREVIEW_MODES.includes(e.preview)) errors.push({ code: "bad-preview", message: `未知预览方式 ${e.preview}: ${e.id}`, where: describe(e) });
    if (e.preview === "live" && e.live && e.live.kind === "oblique") {
      if (!e.perspective) errors.push({ code: "oblique-perspective", message: `斜俯视实时条目缺少 perspective="oblique": ${e.id}`, where: describe(e) });
      if (!e.live.sampleId) errors.push({ code: "oblique-sample", message: `斜俯视实时条目缺少 live.sampleId: ${e.id}`, where: describe(e) });
      if (!e.referenceEffectId) errors.push({ code: "oblique-original", message: `斜俯视条目缺少横版原版关联 referenceEffectId: ${e.id}`, where: describe(e) });
    }
    if (e.preview === "live") {
      if (!e.duration || e.duration <= 0) errors.push({ code: "live-duration", message: `实时条目缺少 duration: ${e.id}`, where: describe(e) });
      if (!e.size || e.size.some((n) => !Number.isFinite(n) || n <= 0)) errors.push({ code: "live-size", message: `实时条目缺少 size: ${e.id}`, where: describe(e) });
      if (!e.origin || e.origin.some((n) => !Number.isFinite(n))) errors.push({ code: "live-origin", message: `实时条目缺少 origin: ${e.id}`, where: describe(e) });
      if (!e.live || !e.live.kind) errors.push({ code: "live-ref", message: `实时条目缺少运行时引用: ${e.id}`, where: describe(e) });
    }
    if (e.preview === "offline") {
      if (!e.offline || !e.offline.src) errors.push({ code: "offline-ref", message: `离线条目缺少预渲染帧 src: ${e.id}`, where: describe(e) });
      if (!e.duration || e.duration <= 0) errors.push({ code: "offline-duration", message: `离线条目缺少 duration: ${e.id}`, where: describe(e) });
    }
    if (e.preview === "reuse") {
      if (!e.reuseOf) errors.push({ code: "reuse-ref", message: `复用条目缺少 reuseOf: ${e.id}`, where: describe(e) });
    }
  }
  for (const e of effects) {
    if (e.referenceEffectId && !seenUid.has(e.referenceEffectId)) {
      errors.push({
        code: "bad-reference",
        message: `referenceEffectId 指向不存在的连接键: ${e.referenceEffectId}（来自 ${e.id}）`,
        where: describe(e),
      });
    }
    if (e.preview === "reuse") {
      const canonical = e.reuseOf ? seenUid.get(e.reuseOf) : null;
      const canonicalEffect = e.reuseOf ? effects.find((x) => x.uid === e.reuseOf) : null;
      if (!canonicalEffect) {
        errors.push({ code: "bad-reuse", message: `reuseOf 指向不存在条目: ${e.reuseOf}（来自 ${e.id}）`, where: describe(e) });
      } else if (canonicalEffect.preview !== "live" && canonicalEffect.preview !== "offline" && canonicalEffect.preview !== "reuse") {
        errors.push({ code: "bad-reuse-mode", message: `reuseOf 目标不可播放: ${e.reuseOf}（${canonicalEffect.preview}）`, where: describe(e) });
      }
      void canonical;
    }
  }
  const projectIds = new Set();
  for (const p of projects) {
    if (projectIds.has(p.id)) errors.push({ code: "duplicate-project", message: `项目 ID 冲突: ${p.id}` });
    projectIds.add(p.id);
  }
  for (const e of effects) {
    if (!projectIds.has(e.projectId)) errors.push({ code: "unknown-project", message: `效果 ${e.id} 的项目 ${e.projectId} 不在 projects 中` });
  }
  for (const v of variants) {
    for (const key of v.effects) if (!seenUid.has(key)) errors.push({ code: "variant-missing", message: `变体组 ${v.key} 引用不存在条目 ${key}` });
  }
  return errors;
}

function describe(e) {
  return `${e.projectId || "?"}:${e.id || e.sourceId || "?"}`;
}

// Counts used by gallery/manifest.json (and by the UI bar). Legacy keys keep their old meaning for the
// pixelfx source; the new keys break the full multi-source set down by preview mode and style.
export function computeCounts(effects, projects, variants) {
  const bySource = {};
  for (const e of effects) {
    const s = (bySource[e.projectId] ||= { total: 0, live: 0, offline: 0, reuse: 0, link: 0, index: 0, styles: {} });
    s.total++;
    s[e.preview] = (s[e.preview] || 0) + 1;
    s.styles[e.style] = (s.styles[e.style] || 0) + 1;
  }
  const styles = {};
  for (const s of STYLES) styles[s] = effects.filter((e) => e.style === s).length;
  const perspectives = {};
  for (const p of PERSPECTIVES) perspectives[p] = effects.filter((e) => e.perspective === p).length;
  const cats = new Set(effects.map((e) => e.category));
  return {
    total: effects.length,
    ours: effects.filter((e) => e.projectId === "code-fx").length,
    simulated: effects.filter((e) => e.form === "sim").length,
    pure: effects.filter((e) => e.form === "pure").length,
    loop: effects.filter((e) => e.loop).length,
    act: effects.filter((e) => e.tags.includes("feat:act")).length,
    categories: cats.size,
    live: effects.filter((e) => e.preview === "live").length,
    offline: effects.filter((e) => e.preview === "offline").length,
    reuse: effects.filter((e) => e.preview === "reuse").length,
    link: effects.filter((e) => e.preview === "link").length,
    index: effects.filter((e) => e.preview === "index").length,
    projects: projects.length,
    variantGroups: variants.length,
    styles,
    perspectives,
    bySource,
  };
}

// Machine-readable manifest: keep every old effect field, add the multi-source fields.
export function manifestEffect(e) {
  // Legacy pixelfx entries keep the pre-multi-source enum values: "simulated"/"pure". Newer sources keep
  // their own descriptive form (style/framejob/offline/index/duplicate…).
  const form = e.form === "sim" ? "simulated" : e.form === "pure" ? "pure" : e.form || (e.preview === "offline" ? "offline" : e.preview === "live" ? "live" : "index");
  return {
    id: e.id,
    uid: e.uid,
    name: e.name,
    nameEn: e.nameEn || undefined,
    desc: e.desc || undefined,
    projectId: e.projectId,
    sourceId: e.sourceId,
    cat: e.category,
    // The machine-readable `tags` field is the source/upstream content tag list, order preserved. Internal
    // filter tags (cat:/style:/preview:/project:/loop:/form:/feat:/fixture:) are not exported here.
    tags: [...(e.contentTags || [])],
    form,
    loop: !!e.loop,
    style: e.style,
    perspective: e.perspective || undefined,
    preview: e.preview,
    previewUrl: e.previewUrl || undefined,
    sourcePath: e.sourcePath || undefined,
    license: e.license || undefined,
    referenceEffectId: e.referenceEffectId || undefined,
    duplicateOf: e.duplicateOf || undefined,
    reuseOf: e.reuseOf || undefined,
    media: e.offline
      ? { embedded: !!e.offline.embedded, src: e.offline.embedded ? undefined : e.offline.src, width: e.offline.width, height: e.offline.height, frames: e.offline.frames, fps: e.offline.fps, duration: e.offline.duration, loop: !!e.offline.loop }
      : undefined,
    act: e.tags.includes("feat:act"),
    actor: e.tags.includes("feat:actor"),
    size: e.size || undefined,
    origin: e.origin || undefined,
    duration: e.duration ?? undefined,
    fps: e.fps ?? undefined,
    capabilities: e.capabilities,
    playback: e.live ? e.live.kind + (e.live.source ? ":" + e.live.source : "") : undefined,
    // 播放器引用（结构化的 kind/index/sampleId），供交付覆盖校验与后续消费者核对。
    live: e.live || undefined,
    adaptation: e.adaptation || undefined,
    lines: e.lines ?? undefined,
    fixture: e.fixture || undefined,
    // old field semantics: where the effect source code comes from
    source: e.projectId === "code-fx" ? "ours" : e.projectId === "pixelfx" ? "upstream" : "external",
  };
}