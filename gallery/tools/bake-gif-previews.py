#!/usr/bin/env python
"""烘焙 Pixelbolt / SpriteFX / BeanFX 的离线动画预览帧条（横向 PNG）+ 机器可读 media index。

为什么是帧条：画廊是离线单文件页面，这些来源没有可运行的浏览器播放器，只能发布预先烘焙的帧。
每个 PNG 内横向依次排 N 帧，每帧 W x H 像素；`gallery/sources/media-<project>.json` 描述
帧数/fps/时长/循环/逐帧哈希/出处，供 `gallery/build.mjs` 与前端读取。

用法（在仓库根目录；--checkout 指向同时包含 pixelbolt/、spritefx/、beanfx/ 的共享固定版本检出）：

    python gallery/tools/bake-gif-previews.py --checkout "<path>/work/reference"
    python gallery/tools/bake-gif-previews.py --project pixelbolt --checkout "<path>/work/reference"
    python gallery/tools/bake-gif-previews.py --check --checkout "<path>/work/reference"
    python gallery/tools/bake-gif-previews.py --check --project spritefx --checkout "<path>/work/reference"

参数：--project pixelbolt|spritefx|beanfx|all（默认 all）、--checkout <dir>（默认 <repo>/work/reference，
也可用环境变量 MEDIA_CHECKOUT）、--out <dir>（默认本仓库根）、--check（只读重烘焙到临时目录并与
<out> 下已提交产物比对，不一致退出 1，不写盘）、--python <exe>`（SpriteFX JSON 渲染用解释器，默认当前解释器）。

产物：
  gallery/media/<project>/<sourceId>.png     每帧 W x H、宽 = frames * W、高 = H
  gallery/sources/media-<project>.json       project/许可/生成参数/coverage/assets

固定烘焙参数（契约）：fps=12；max_frames Pixelbolt/SpriteFX=40、BeanFX=48；max_width
Pixelbolt/SpriteFX=160、BeanFX=240；最近邻缩放；整图 <=256 色用索引 PNG（color type 3），
否则真彩色（color type 2）；不写时间戳；帧哈希 = 每帧 RGBA 原始字节 sha256 前 16 位。

采样：按 12 fps 对源 GIF 时间轴取 k*fps 时刻的帧；若源时长超过 maxFrames/fps，则在**整段时长**
上等间隔重采样到 maxFrames 帧（每资产记录 sourceDurationMs，预览按 12 fps 播放为压缩预览），
避免只展示长特效（如 Pixelbolt powder 的 13.6 s 模拟）的前 3.3 秒。

来源：Pixelbolt/SpriteFX/BeanFX 均为 MIT，只从固定版本检出读取仓库自带的演示 GIF（或由仓库自带
SpriteFX Python pipeline 从其 JSON 渲染），**不复制源 GIF/JSON**，只发布烘焙出的帧条；许可全文与
署名写入每个 media index。共享检出只读：脚本不写 checkout，调用 SpriteFX pipeline 时设置
PYTHONDONTWRITEBYTECODE=1 避免生成 __pycache__。

依赖：Python 3.11+、Pillow（12.x 验证）。SpriteFX 无 gallery GIF 的 6 条改用固定检出自带的
`python -m fx render` 渲染，因此那一步额外需要 numpy + jsonschema（与 SpriteFX pyproject 的
pinned 依赖一致；版本略有出入也能跑，doctor 仅提示版本号）。其余条目只用 Pillow。

Pixelbolt 27 条 fx recipe / BeanFX 2 条交互式 canvas demo 的原生烘焙不在这里做（分别由
gallery/tools/bake-pixelbolt-native.mjs 调检出 Node CLI、gallery/tools/bake-beanfx-native.mjs 调
headless Chrome 生成）。本脚本对这两个项目从 `--out` 下已提交的 media index 读取并校验原生资产条目，
只重烘焙 GIF 部分并合并输出；`--check` 同时校验原生帧条的存在与字节数（逐字节/逐帧哈希比对由两个
Node 工具的 `--check` 负责）。
"""

from __future__ import annotations

import argparse
import bisect
import hashlib
import io
import json
import os
import re
import shutil
import subprocess
import sys
import tempfile
from collections import defaultdict
from pathlib import Path

from PIL import Image

REPO_ROOT = Path(__file__).resolve().parents[2]
CATALOG_PATH = REPO_ROOT / "catalog" / "references.json"
GENERATOR = "gallery/tools/bake-gif-previews.py"
PROJECT_IDS = ("pixelbolt", "spritefx", "beanfx")
FPS = 12
MAX_FRAMES = {"pixelbolt": 40, "spritefx": 40, "beanfx": 48}
MAX_WIDTH = {"pixelbolt": 160, "spritefx": 160, "beanfx": 240}
MAX_ZOOM = 4
BACKGROUND = (0x1A, 0x12, 0x20)  # 与 SpriteFX review/preview 的深色底一致 (#1a1220)
BACKGROUND_HEX = "#1a1220"
GIF_FALLBACK_MS = 100
LICENSE_NEWLINES = ("\r\n", "\n")

# 原生烘焙（Node CLI / headless Chrome）由对应 Node 工具负责；本脚本只校验并合并它们的资产条目。
NATIVE_GENERATORS = {
    "pixelbolt": "gallery/tools/bake-pixelbolt-native.mjs",
    "beanfx": "gallery/tools/bake-beanfx-native.mjs",
}
NATIVE_SOURCE_KINDS = {
    "pixelbolt": "fx-render",
    "beanfx": "canvas2d-render",
}
EXCLUDED_FALLBACK_REASON = (
    "index-only prompt brief：只有官方 eval 提示词/规格，无随固定版本发布的播放输入（sheet/runtime demo），"
    "由目录索引处置，不烘焙帧。"
)


class BakeError(RuntimeError):
    pass


# ---------------------------------------------------------------------------
# catalog / checkout helpers
# ---------------------------------------------------------------------------


def load_catalog() -> dict:
    return json.loads(CATALOG_PATH.read_text(encoding="utf-8"))


def project_meta(catalog: dict, project_id: str) -> dict:
    for project in catalog["projects"]:
        if project["id"] == project_id:
            return project
    raise BakeError(f"catalog/references.json 中缺少项目 {project_id}")


def verify_checkout_commit(checkout: Path, expect: str, project_id: str) -> None:
    """固定版本检出的 HEAD 必须等于 catalog 记录的 SHA；不写任何文件（rev-parse 只读）。"""
    cmd = ["git", "-c", f"safe.directory={checkout}", "-C", str(checkout), "rev-parse", "HEAD"]
    try:
        proc = subprocess.run(cmd, capture_output=True, text=True, timeout=60, check=False)
    except (OSError, subprocess.SubprocessError) as exc:  # git 不可用时只能提示
        print(f"[bake] WARN {project_id}: 无法运行 git 核对检出 HEAD（{exc}）；按 catalog SHA 继续", file=sys.stderr)
        return
    if proc.returncode != 0:
        print(f"[bake] WARN {project_id}: git rev-parse 失败，跳过 HEAD 核对：{proc.stderr.strip()[:200]}", file=sys.stderr)
        return
    actual = proc.stdout.strip()
    if actual != expect:
        raise BakeError(
            f"{project_id}: 固定版本检出 HEAD={actual} 与 catalog 记录 {expect} 不一致；"
            f"请用 node tools/fetch-references.mjs --pinned 准备正确版本，或换 --checkout"
        )


def sha256_file(path: Path) -> str:
    digest = hashlib.sha256()
    with path.open("rb") as handle:
        for chunk in iter(lambda: handle.read(1 << 20), b""):
            digest.update(chunk)
    return digest.hexdigest()


def read_license(checkout: Path, project: dict) -> str:
    rel = (project.get("license") or {}).get("path") or "LICENSE"
    path = checkout / rel
    if not path.is_file():
        raise BakeError(f"{project['id']}: 缺少许可文件 {rel}")
    text = path.read_text(encoding="utf-8")
    for newline in LICENSE_NEWLINES:
        text = text.replace(newline, "\n")
    return text


def git_short(commit: str) -> str:
    return commit[:12]


def native_ids_for(project_id: str, project: dict) -> list[str]:
    """catalog 中由原生工具（Pixelbolt CLI / BeanFX headless Chrome）烘焙的条目。

    口径与 gallery/tools/bake-pixelbolt-native.mjs / bake-beanfx-native.mjs 的 nativeEffectIds 一致。
    """
    effects = project["effects"]
    if project_id == "pixelbolt":
        return [
            effect["id"]
            for effect in effects
            if effect.get("kind") == "fx" and str(effect.get("sourcePath") or "").endswith(".fx.json")
        ]
    if project_id == "beanfx":
        return [
            effect["id"]
            for effect in effects
            if str(effect.get("sourcePath") or "").startswith("docs/demo/")
            and str(effect.get("sourcePath") or "").endswith(".json")
        ]
    return []


def load_existing_index(out_root: Path, project_id: str) -> dict | None:
    path = out_root / "gallery" / "sources" / f"media-{project_id}.json"
    if not path.is_file():
        return None
    return json.loads(path.read_text(encoding="utf-8"))


def merge_native_index(
    project_id: str,
    project: dict,
    existing: dict | None,
    baked_assets: list[dict],
    native_ids: list[str],
    license_text: str,
) -> dict:
    """把本脚本重烘焙的 GIF 资产与已提交 media index 里的原生资产合并成完整 index。

    原生 27 / 2 条（Pixelbolt fx recipe、BeanFX canvas demo）由 Node/Chrome 工具烘焙；这里不重烘焙，
    只校验并保留它们的 asset 条目，同时重算 coverage 计数与顺序（catalog 顺序）。
    """
    generator = NATIVE_GENERATORS[project_id]
    if existing is None:
        raise BakeError(
            f"{project_id}: 需要已提交的 gallery/sources/media-{project_id}.json 才能合并 {len(native_ids)} 条原生资产；"
            f"先运行 node {generator} --out <worktree>"
        )
    if existing.get("projectId") != project_id:
        raise BakeError(f"{project_id}: 已提交 media index 的 projectId 不匹配")
    if existing.get("generator") != GENERATOR:
        raise BakeError(f"{project_id}: 已提交 media index 的 generator 应为 {GENERATOR}")
    if existing.get("nativeGenerator") != generator:
        raise BakeError(f"{project_id}: 已提交 media index 的 nativeGenerator 应为 {generator}")
    generation = existing.get("generation") or {}
    native_generation = generation.get("native")
    if not isinstance(native_generation, dict) or native_generation.get("generator") != generator:
        raise BakeError(f"{project_id}: media index 缺少 generation.native.generator={generator}")
    project_block = existing.get("project") or {}
    if project_block.get("commit") != project["commit"] or project_block.get("repo") != project["repo"]:
        raise BakeError(f"{project_id}: media index 的 project.repo/commit 与 catalog 不一致")
    if project_block.get("licenseText") != license_text:
        raise BakeError(f"{project_id}: media index 的 licenseText 与固定检出 LICENSE 全文不一致")
    attribution = project_block.get("attribution") or ""
    if generator not in attribution:
        raise BakeError(f"{project_id}: media index 的 attribution 应说明 {generator}")
    coverage_block = existing.get("coverage") or {}
    notes = coverage_block.get("notes")
    if not isinstance(notes, list):
        raise BakeError(f"{project_id}: media index 缺少 coverage.notes")
    coverage_excluded = {
        item["id"]: item.get("reason")
        for item in coverage_block.get("excluded") or []
        if isinstance(item, dict) and item.get("id")
    }

    native_assets: dict[str, dict] = {}
    for asset in existing.get("assets") or []:
        source_id = asset.get("sourceId")
        if source_id in native_ids:
            if asset.get("sourceKind") != NATIVE_SOURCE_KINDS[project_id]:
                raise BakeError(
                    f"{project_id}:{source_id}: 原生资产 sourceKind 应为 {NATIVE_SOURCE_KINDS[project_id]}，"
                    f"实际 {asset.get('sourceKind')}"
                )
            native_assets[source_id] = asset
    missing = [source_id for source_id in native_ids if source_id not in native_assets]
    if missing:
        raise BakeError(
            f"{project_id}: media index 缺少 {len(missing)} 条原生资产（{', '.join(missing[:8])}…）；"
            f"先运行 node {generator} --out <worktree>"
        )

    baked_by_id = {asset["sourceId"]: asset for asset in baked_assets}
    assets, native_rendered, covered = [], [], set()
    for effect in project["effects"]:
        source_id = effect["id"]
        if source_id in baked_by_id:
            assets.append(baked_by_id[source_id])
            covered.add(source_id)
        elif source_id in native_assets:
            assets.append(native_assets[source_id])
            native_rendered.append(source_id)
            covered.add(source_id)
    excluded_effects = [effect for effect in project["effects"] if effect["id"] not in covered]
    if project_id != "beanfx" and excluded_effects:
        raise BakeError(
            f"{project_id}: 仍有 {len(excluded_effects)} 条 catalog 条目没有媒体来源："
            f"{', '.join(effect['id'] for effect in excluded_effects[:8])}"
        )
    coverage = {
        "catalogEffects": len(project["effects"]),
        "assets": len(assets),
        "unmatched": [],
        "excluded": [
            {"id": effect["id"], "reason": coverage_excluded.get(effect["id"]) or EXCLUDED_FALLBACK_REASON}
            for effect in excluded_effects
        ],
        "renderedFromJson": list(coverage_block.get("renderedFromJson") or []),
        "nativeRendered": native_rendered,
        "notes": list(notes),
    }
    index = dict(existing)  # 保持已提交 JSON 的字段顺序（projectId/project/generator/nativeGenerator/generation/coverage/assets）
    index["project"] = {**project_block, "licenseText": license_text}
    index["coverage"] = coverage
    index["assets"] = assets
    return index


# ---------------------------------------------------------------------------
# matching：catalog 条目 -> 固定检出里的 GIF（或 SpriteFX JSON 渲染）
# ---------------------------------------------------------------------------


def norm_name(text: str) -> str:
    return re.sub(r"[^a-z0-9]", "", text.lower())


def scan_gifs(checkout: Path) -> list[str]:
    gifs = []
    for dirpath, _dirnames, filenames in os.walk(checkout):
        for name in filenames:
            if name.lower().endswith(".gif"):
                gifs.append((Path(dirpath) / name).relative_to(checkout).as_posix())
    return sorted(gifs)


# Pixelbolt 的 showcase 构建脚本按 kind 输出到固定目录；用它作为匹配的额外证据。
PIXELBOLT_SHOWCASE_DIRS = {
    "fluid": "showcase/fluid/",
    "powder": "showcase/powder/",
    "wave": "showcase/waves/",
}


def plan_pixelbolt(project: dict, checkout: Path):
    """effect id 归一化后与 showcase/**/*.gif 的文件名一一匹配（showcase 构建脚本的证据见 mapping.md）。"""
    gifs = [gif for gif in scan_gifs(checkout) if gif.startswith("showcase/")]
    by_name: dict[str, list[str]] = defaultdict(list)
    for gif in gifs:
        by_name[norm_name(Path(gif).stem)].append(gif)

    sources, unmatched = [], []
    for effect in project["effects"]:
        candidates = sorted(by_name.get(norm_name(effect["id"]), []))
        if not candidates:
            unmatched.append(effect)
            continue
        if len(candidates) > 1:
            raise BakeError(f"pixelbolt: {effect['id']} 匹配到多个 GIF：{candidates}（拒绝猜测）")
        gif = candidates[0]
        expected_dir = PIXELBOLT_SHOWCASE_DIRS.get(effect.get("kind"))
        if expected_dir and not gif.startswith(expected_dir):
            raise BakeError(
                f"pixelbolt: {effect['id']}（kind={effect.get('kind')}）匹配到 {gif}，"
                f"不在预期的 {expected_dir}；匹配证据不足，拒绝烘焙"
            )
        sources.append({"effect": effect, "kind": "gif", "sourcePath": gif})
    return sources, unmatched


def plan_spritefx(project: dict, checkout: Path):
    """catalog 有 docs/gallery/<id>.gif 的直接用；缺失的 6 条改为固定检出自带 Python pipeline 渲染。"""
    sources, missing = [], []
    for effect in project["effects"]:
        gif_rel = f"docs/gallery/{effect['id']}.gif"
        if (checkout / gif_rel).is_file():
            sources.append({"effect": effect, "kind": "gif", "sourcePath": gif_rel})
            continue
        spec_rel = effect.get("sourcePath") or ""
        if spec_rel.endswith(".json") and (checkout / spec_rel).is_file():
            sources.append({"effect": effect, "kind": "json-render", "sourcePath": spec_rel})
        else:
            missing.append(effect)
    if missing:
        raise BakeError(
            "spritefx: 以下条目既没有 docs/gallery/<id>.gif，也无法从 catalog sourcePath 找到 JSON："
            + ", ".join(effect["id"] for effect in missing)
        )
    return sources, []


def plan_beanfx(project: dict, checkout: Path):
    """只处理 catalog sourcePath 直指 docs/media/*.gif 的 3 条 README 演示 GIF。"""
    sources, excluded = [], []
    for effect in project["effects"]:
        rel = effect.get("sourcePath") or ""
        if rel.startswith("docs/media/") and rel.lower().endswith(".gif") and (checkout / rel).is_file():
            sources.append({"effect": effect, "kind": "gif", "sourcePath": rel})
        else:
            excluded.append(effect)
    return sources, excluded


PLANNERS = {
    "pixelbolt": plan_pixelbolt,
    "spritefx": plan_spritefx,
    "beanfx": plan_beanfx,
}


# ---------------------------------------------------------------------------
# 采样 / 缩放 / PNG 编码
# ---------------------------------------------------------------------------


def sample_plan(total_ms: int, project_id: str) -> tuple[int, list[int]]:
    """返回 (输出帧数, 每帧在源时间轴上的毫秒时刻)。

    12 fps；源时长超过 maxFrames/fps 时在整段时长上等间隔重采样到 maxFrames 帧，
    否则按 12 fps 取帧（k*1000/fps 与等间隔在帧数取整后等价，这里统一用等间隔口径，
    保证 k=0 从 0 ms 开始、且最后一帧落在 (frames-1)/frames 处，循环首尾不重复）。
    """
    if total_ms <= 0:
        raise BakeError("源动画总时长为 0，无法采样")
    frames = max(2, int(round(total_ms * FPS / 1000.0)))
    frames = min(frames, MAX_FRAMES[project_id])
    times = [(index * total_ms) // frames for index in range(frames)]
    return frames, times


def frame_index_at(starts: list[int], time_ms: int) -> int:
    index = bisect.bisect_right(starts, time_ms) - 1
    return max(0, min(index, len(starts) - 1))


def plan_frame_size(source_w: int, source_h: int, max_width: int) -> tuple[int, int]:
    """最近邻缩放：宽超 max_width 时等比缩到 max_width；否则按不超过 4x 的最大整数倍放大，
    让像素画保持清晰、预览尺寸接近统一。"""
    if source_w > max_width:
        return max_width, max(1, int(round(source_h * max_width / source_w)))
    zoom = max(1, min(MAX_ZOOM, max_width // max(1, source_w)))
    return source_w * zoom, source_h * zoom


def flatten_rgba(image: Image.Image) -> Image.Image:
    """RGBA 帧合成到固定深色底（GIF 的透明像素 -> BACKGROUND），输出 RGB。"""
    rgba = image.convert("RGBA")
    canvas = Image.new("RGBA", rgba.size, BACKGROUND + (255,))
    canvas.alpha_composite(rgba)
    return canvas.convert("RGB")


def hash_frames(frames: list[Image.Image]) -> list[str]:
    """每帧 RGBA 原始字节的 sha256 前 16 位（帧已是不透明 RGB，RGBA 的 alpha=255）。"""
    hashes = []
    for frame in frames:
        rgba = frame.convert("RGBA")
        hashes.append(hashlib.sha256(rgba.tobytes()).hexdigest()[:16])
    return hashes


def encode_strip_png(strip: Image.Image) -> tuple[bytes, int]:
    """整图 <=256 色 -> 索引 PNG（color type 3），否则 RGB PNG（color type 2）。

    索引 PNG 的调色板按颜色排序生成，保证同输入同字节；不写 tIME/tEXt，deflate level 9。
    """
    width, height = strip.size
    colors = strip.getcolors(maxcolors=65536)
    if colors is None or len(colors) > 256:
        buffer = io.BytesIO()
        strip.save(buffer, format="PNG", optimize=False, compress_level=9)
        color_type = 2
    else:
        palette = sorted(color for _count, color in colors)
        index_of = {color: index for index, color in enumerate(palette)}
        raw = strip.tobytes()
        indices = bytearray(len(raw) // 3)
        for offset in range(0, len(raw), 3):
            indices[offset // 3] = index_of[(raw[offset], raw[offset + 1], raw[offset + 2])]
        indexed = Image.frombytes("P", (width, height), bytes(indices))
        flat = [component for color in palette for component in color]
        indexed.putpalette(flat + [0] * (768 - len(flat)))
        buffer = io.BytesIO()
        indexed.save(buffer, format="PNG", optimize=False, compress_level=9)
        color_type = 3
    data = buffer.getvalue()
    if b"tIME" in data or b"tEXt" in data or b"zTXt" in data or b"iTXt" in data:
        raise BakeError("PNG 里出现了时间戳/文本块（确定性契约被破坏）")
    if data[24] != 8 or data[25] != color_type:
        raise BakeError(f"PNG 编码结果不是 8-bit color type {color_type}（bit depth={data[24]}, type={data[25]}）")
    return data, color_type


# ---------------------------------------------------------------------------
# 源帧读取
# ---------------------------------------------------------------------------


def gif_durations(image: Image.Image) -> list[int]:
    """逐帧时长 ms（GIF 每帧一个 duration；缺失/0 时按常见 100 ms 兜底并提示）。"""
    count = getattr(image, "n_frames", 1)
    durations = []
    for index in range(count):
        image.seek(index)
        duration = int(image.info.get("duration") or 0)
        if duration <= 0:
            duration = GIF_FALLBACK_MS
        durations.append(duration)
    return durations


def read_gif_frame(image: Image.Image, index: int) -> Image.Image:
    """按 GIF disposal/compositing 语义取出第 index 帧并合成到深色底。"""
    image.seek(index)
    return flatten_rgba(image)


def run_spritefx_render(checkout: Path, source_rel: str, python: str, out_dir: Path) -> tuple[dict, Path]:
    """调用固定检出自带的 SpriteFX Python pipeline：`python -m fx render <spec> --out <tmp>`。"""
    out_dir.mkdir(parents=True, exist_ok=True)
    command = [python, "-m", "fx", "render", source_rel, "--out", str(out_dir)]
    env = dict(os.environ)
    env["PYTHONDONTWRITEBYTECODE"] = "1"  # 共享检出只读：不生成 __pycache__
    try:
        proc = subprocess.run(command, cwd=str(checkout), capture_output=True, text=True, env=env, timeout=600)
    except (OSError, subprocess.SubprocessError) as exc:
        raise BakeError(
            f"spritefx: 无法运行仓库自带 Python pipeline（{python}）：{exc}；"
            "请确认解释器可用且装有 numpy/jsonschema/Pillow（pyproject.toml 固定依赖）"
        ) from exc
    if proc.returncode != 0:
        tail = (proc.stderr or proc.stdout or "").strip().splitlines()[-6:]
        raise BakeError(
            f"spritefx: `python -m fx render {source_rel}` 失败（exit {proc.returncode}）：{' | '.join(tail)}"
        )
    summaries = sorted(out_dir.glob("*/render.json"))
    if len(summaries) != 1:
        raise BakeError(f"spritefx: {source_rel} 渲染后找到 {len(summaries)} 个 render.json（期望 1）")
    summary = json.loads(summaries[0].read_text(encoding="utf-8"))
    return summary, summaries[0].parent


def read_rendered_frames(summary: dict, render_root: Path) -> tuple[list[int], list[Image.Image]]:
    """读取 render.json 描述的 NPZ 帧（RGBA），合成到深色底。"""
    import numpy as np  # 仅 SpriteFX JSON 渲染路径需要

    durations = [int(frame["duration_ms"]) for frame in summary["frames"]]
    frames = []
    for frame in summary["frames"]:
        npz = render_root / "buffers" / f"{int(frame['index']):02d}.npz"
        if not npz.is_file():
            raise BakeError(f"spritefx: 缺少渲染缓冲 {npz}")
        with np.load(npz) as data:
            image = data["image"]
        frames.append(flatten_rgba(Image.fromarray(image, "RGBA")))
    return durations, frames


# ---------------------------------------------------------------------------
# 单资产烘焙
# ---------------------------------------------------------------------------


def bake_asset(
    project_id: str,
    plan: dict,
    checkout: Path,
    python: str,
    workdir: Path,
) -> tuple[dict, bytes]:
    effect = plan["effect"]
    source_path = checkout / plan["sourcePath"]
    if not source_path.is_file():
        raise BakeError(f"{project_id}: 缺少源文件 {plan['sourcePath']}")
    source_sha = sha256_file(source_path)
    render_info = None

    if plan["kind"] == "gif":
        image = Image.open(source_path)
        durations = gif_durations(image)
        source_w, source_h = image.size
        source_frame_count = getattr(image, "n_frames", 1)
        total_ms = sum(durations)
        frame_count, times = sample_plan(total_ms, project_id)
        starts, cursor = [], 0
        for duration in durations:
            starts.append(cursor)
            cursor += duration
        needed = sorted({frame_index_at(starts, time_ms) for time_ms in times})
        palette_cache = {index: read_gif_frame(image, index) for index in needed}
        source_frames_list = None
    else:  # json-render（SpriteFX Python pipeline）
        render_out = workdir / "spritefx-render" / plan["effect"]["id"].replace("/", "-")
        summary, render_root = run_spritefx_render(checkout, plan["sourcePath"], python, render_out)
        durations, source_frames_list = read_rendered_frames(summary, render_root)
        source_w, source_h = int(summary["canvas"][0]), int(summary["canvas"][1])
        source_frame_count = len(source_frames_list)
        render_info = {
            "pipeline": "SpriteFX fx.pipeline（固定检出自带 Python）",
            "command": f"python -m fx render {plan['sourcePath']} --out <tmp>",
            "sourceFrames": source_frame_count,
            "sourceFps": summary.get("fps"),
            "canvas": [source_w, source_h],
            "backgroundColor": BACKGROUND_HEX,
        }
        if bool(summary.get("loop")) != bool(effect.get("loop")):
            render_info["loopMismatch"] = {"catalog": effect.get("loop"), "render": summary.get("loop")}
        total_ms = sum(durations)
        frame_count, times = sample_plan(total_ms, project_id)
        starts, cursor = [], 0
        for duration in durations:
            starts.append(cursor)
            cursor += duration

    width, height = plan_frame_size(source_w, source_h, MAX_WIDTH[project_id])
    sampled: list[Image.Image] = []
    for time_ms in times:
        if plan["kind"] == "gif":
            frame = palette_cache[frame_index_at(starts, time_ms)]
        else:
            frame = source_frames_list[frame_index_at(starts, time_ms)]
        if frame.size != (width, height):
            frame = frame.resize((width, height), Image.NEAREST)
        sampled.append(frame)

    strip = Image.new("RGB", (width * frame_count, height))
    for index, frame in enumerate(sampled):
        if frame.size != (width, height):
            raise BakeError(f"{project_id}: {effect['id']} 第 {index} 帧尺寸 {frame.size} != {(width, height)}")
        strip.paste(frame, (index * width, 0))

    png_bytes, color_type = encode_strip_png(strip)
    frame_hashes = hash_frames(sampled)

    source_id = effect["id"].replace("/", "-") if "/" in effect["id"] else effect["id"]
    loop = effect["loop"] if isinstance(effect.get("loop"), bool) else True
    asset = {
        "uid": f"{project_id}:{source_id}",
        "sourceId": source_id,
        "name": effect["name"],
        "sourcePath": plan["sourcePath"],
        "sourceSha256": source_sha,
        "sourceKind": plan["kind"],
        "sourceWidth": source_w,
        "sourceHeight": source_h,
        "sourceFrames": source_frame_count,
        "sourceDurationMs": total_ms,
        "file": f"gallery/media/{project_id}/{source_id}.png",
        "width": width,
        "height": height,
        "frames": frame_count,
        "fps": FPS,
        "duration": frame_count / FPS,
        "loop": loop,
        "bytes": len(png_bytes),
        "colorType": color_type,
        "frameHashes": frame_hashes,
    }
    if render_info:
        asset["render"] = render_info
    return asset, png_bytes


# ---------------------------------------------------------------------------
# 项目级烘焙
# ---------------------------------------------------------------------------


def attribution_text(project_id: str, project: dict) -> str:
    commit = git_short(project["commit"])
    repo = project["repo"]
    if project_id == "pixelbolt":
        media = "仓库自带的 showcase/**/*.gif README 演示 GIF（上游官方 demo 资产）"
    elif project_id == "spritefx":
        media = (
            "仓库自带的 docs/gallery/*.gif README 演示 GIF；另有 6 条没有 gallery GIF 的条目由仓库自带的 "
            "Python pipeline（`python -m fx render`，src 固定版本）从其 examples/*.json 在本机渲染"
        )
    elif project_id == "beanfx":
        media = "仓库自带的 docs/media/*.gif README 演示 GIF（成品录制演示）"
    else:
        media = "仓库自带演示 GIF"
    return (
        f"预览帧由本仓库的 {GENERATOR} 从固定版本检出 {repo} @ {commit} 的{media}离线采样、"
        f"最近邻缩放后横向拼成 PNG 帧条（{FPS} fps，输出到 gallery/media/{project_id}/）；"
        "未复制任何源 GIF/JSON 到本仓库，只发布烘焙产物。源素材与预览帧版权归上游作者所有，"
        "按 MIT 许可再分发（完整许可见 licenseText）。"
    )


def coverage_for(
    project_id: str,
    project: dict,
    sources: list[dict],
    unmatched: list[dict],
    excluded: list[dict],
    rendered_ids: list[str],
) -> dict:
    notes = []
    coverage = {
        "catalogEffects": len(project["effects"]),
        "assets": len(sources),
        "unmatched": [effect["id"] for effect in unmatched],
        "excluded": [{"id": effect["id"], "reason": "recipe/prompt 类条目由主会话另行处置，本任务不覆盖"} for effect in excluded],
        "renderedFromJson": rendered_ids,
        "notes": notes,
    }
    if project_id == "pixelbolt":
        coverage["unmatchedReason"] = (
            "固定版本仓库的 showcase 构建脚本只覆盖 fluid/powder/bodies/crystals/waves，没有 fx 类 GIF；"
            "这 27 条 catalog 条目全部指向 examples/*.fx.json（FX recipe），checkout 里不存在对应的 "
            "showcase/**/*.gif，因此按文件名匹配无法映射（不是猜测失败，而是源资产缺失）。"
        )
        notes.append(
            "匹配口径：effect id 去除非字母数字并小写后与 showcase/**/*.gif 文件名一一相等；"
            "kind 与 showcase 目录（fluid/powder/waves）交叉校验；42 fluid + 5 powder + 2 wave = 49。"
        )
        notes.append("初步估计的约 56 条无法复现；按上述口径准确映射为 49 条，其余 27 条均为 *.fx.json。")
    elif project_id == "spritefx":
        notes.append(
            "28 条来自 docs/gallery/<id>.gif；6 条（fountain、dark_smoke、demon_circle、demon_skull、"
            "pink_pop、staff_charge）没有 gallery GIF，由固定检出自带的 Python pipeline 从 examples/*.json 渲染。"
        )
    elif project_id == "beanfx":
        notes.append("只处理 README 展示的 3 条 docs/media/*.gif；其余 5 条 recipe/prompt 条目不在本任务范围。")
    return coverage


def bake_project(project_id: str, catalog: dict, checkout_parent: Path, python: str, workdir: Path, out_root: Path):
    project = project_meta(catalog, project_id)
    checkout = checkout_parent / project_id
    if not checkout.is_dir():
        raise BakeError(f"缺少固定版本检出 {checkout}（用 --checkout 指定包含 {project_id}/ 的父目录）")
    verify_checkout_commit(checkout, project["commit"], project_id)

    sources, others = PLANNERS[project_id](project, checkout)
    unmatched = others if project_id == "pixelbolt" else []
    excluded = others if project_id == "beanfx" else []

    assets, files, rendered_ids = [], {}, []
    for plan in sources:
        asset, png_bytes = bake_asset(project_id, plan, checkout, python, workdir)
        assets.append(asset)
        files[asset["file"]] = png_bytes
        if plan["kind"] == "json-render":
            rendered_ids.append(asset["sourceId"])

    license_text = read_license(checkout, project)
    native_ids = native_ids_for(project_id, project)
    if native_ids:
        # Pixelbolt / BeanFX：GIF 部分在本脚本重烘焙，原生部分由 Node/Chrome 工具烘焙后合并进来。
        index = merge_native_index(
            project_id,
            project,
            load_existing_index(out_root, project_id),
            assets,
            native_ids,
            license_text,
        )
        return index, files

    coverage = coverage_for(project_id, project, sources, unmatched, excluded, rendered_ids)
    index = {
        "projectId": project_id,
        "project": {
            "repo": project["repo"],
            "commit": project["commit"],
            "license": (project.get("license") or {}).get("spdx") or "MIT",
            "licenseText": license_text,
            "attribution": attribution_text(project_id, project),
        },
        "generator": GENERATOR,
        "generation": {
            "fps": FPS,
            "maxFrames": MAX_FRAMES[project_id],
            "maxWidth": MAX_WIDTH[project_id],
            "tool": "Pillow",
            "method": "sample source GIF frames -> horizontal PNG strip",
            "sampling": (
                "12 fps 时间轴采样；源时长超过 maxFrames/fps 时按整段时长等间隔重采样到 maxFrames 帧"
                "（每资产 sourceDurationMs 记录源时长，播放为压缩预览，不截断长特效）"
            ),
            "scaling": (
                "最近邻缩放：宽大于 maxWidth 时等比缩到 maxWidth；否则按不超过 4x 的最大整数倍放大，"
                "保持宽高比与像素边缘清晰"
            ),
            "background": BACKGROUND_HEX,
            "png": (
                "整图 <=256 色时索引 PNG（color type 3），否则真彩色（color type 2）；deflate level 9；"
                "不写 tIME/tEXt 时间戳或文本块"
            ),
            "frameHash": "sha256(每帧 RGBA 原始字节) 前 16 位",
        },
        "coverage": coverage,
        "assets": assets,
    }
    return index, files


# ---------------------------------------------------------------------------
# JSON / 磁盘
# ---------------------------------------------------------------------------


def normalize_js_numbers(value):
    """整数值的 float -> int，让 Python 输出与 Node/JSON.stringify 的写法一致（3.0 -> 3）。

    Pixelbolt/BeanFX 的 media index 由 Python 与 Node 工具共同维护；Node 的 JSON 没有 int/float 区分，
    整数值会写成 3，Python 默认写 3.0。合并项目统一按 JS 口径序列化，SpriteFX 等老路径保持原样。
    """
    if isinstance(value, float) and value.is_integer() and abs(value) < 1e21:
        return int(value)
    if isinstance(value, list):
        return [normalize_js_numbers(item) for item in value]
    if isinstance(value, dict):
        return {key: normalize_js_numbers(item) for key, item in value.items()}
    return value


def dump_index(index: dict, js_numbers: bool = False) -> str:
    if js_numbers:
        index = normalize_js_numbers(index)
    return json.dumps(index, ensure_ascii=False, indent=1) + "\n"


def index_json_bytes(index: dict, js_numbers: bool = False) -> bytes:
    return dump_index(index, js_numbers).encode("utf-8")


def write_products(index: dict, files: dict, out_root: Path) -> None:
    project_id = index["projectId"]
    js_numbers = project_id in NATIVE_GENERATORS
    json_path = out_root / "gallery" / "sources" / f"media-{project_id}.json"
    media_dir = out_root / "gallery" / "media" / project_id
    media_dir.mkdir(parents=True, exist_ok=True)
    json_path.parent.mkdir(parents=True, exist_ok=True)
    expected = set()
    for asset in index["assets"]:
        target = out_root / asset["file"]
        expected.add(target.resolve())
        if asset["file"] not in files:
            # 原生资产（Pixelbolt fx / BeanFX canvas）由 Node/Chrome 工具写出，本脚本不覆盖；
            # 但缺失时直接报错，避免写出一份指向空文件的 index。
            if not target.is_file():
                raise BakeError(
                    f"{project_id}:{asset['sourceId']}: 原生帧条缺失 {asset['file']}；"
                    f"先运行 node {NATIVE_GENERATORS[project_id]} --out {out_root}"
                )
            continue
        target.parent.mkdir(parents=True, exist_ok=True)
        target.write_bytes(files[asset["file"]])
    # 清掉本次映射不再产出的旧 PNG，避免提交过期资产
    for stale in media_dir.glob("*.png"):
        if stale.resolve() not in expected:
            stale.unlink()
    with json_path.open("w", encoding="utf-8", newline="\n") as handle:
        handle.write(dump_index(index, js_numbers))


def normalize_lf(data: bytes) -> bytes:
    return data.replace(b"\r\n", b"\n")


def check_native_frames(path: Path, asset: dict) -> list[str]:
    """原生帧条（Node/Chrome 烘焙）不重烘焙，但用 Pillow 解码后重算逐帧哈希与帧条尺寸，防止内容漂移。"""
    frames = int(asset.get("frames") or 0)
    width = int(asset.get("width") or 0)
    height = int(asset.get("height") or 0)
    if frames <= 0 or width <= 0 or height <= 0:
        return [f"DIFF {path}（原生资产缺少合法的 frames/width/height）"]
    try:
        with Image.open(path) as image:
            image.load()
            if image.size != (frames * width, height):
                return [f"DIFF {path}（帧条尺寸 {image.size[0]}×{image.size[1]} != {frames * width}×{height}）"]
            rgba = image.convert("RGBA")
            hashes = []
            for index in range(frames):
                frame = rgba.crop((index * width, 0, (index + 1) * width, height))
                hashes.append(hashlib.sha256(frame.tobytes()).hexdigest()[:16])
    except (OSError, ValueError) as exc:
        return [f"DIFF {path}（原生帧条无法解码：{exc}）"]
    if hashes != list(asset.get("frameHashes") or []):
        return [f"DIFF {path}（原生帧条逐帧哈希与 media index 的 frameHashes 不一致）"]
    return []


def check_products(indexes: list[dict], files_by_project: dict, out_root: Path) -> list[str]:
    problems = []
    for index in indexes:
        project_id = index["projectId"]
        json_path = out_root / "gallery" / "sources" / f"media-{project_id}.json"
        expected_json = index_json_bytes(index, project_id in NATIVE_GENERATORS)
        if not json_path.is_file():
            problems.append(f"MISSING {json_path}")
        elif normalize_lf(json_path.read_bytes()) != expected_json:
            problems.append(f"DIFF {json_path}（重烘焙 JSON 内容不一致）")
        media_dir = out_root / "gallery" / "media" / project_id
        expected_names = set()
        for asset in index["assets"]:
            target = out_root / asset["file"]
            expected_names.add(target.name)
            baked = files_by_project[project_id].get(asset["file"])
            if not target.is_file():
                problems.append(f"MISSING {target}")
            elif baked is not None:
                if target.read_bytes() != baked:
                    problems.append(f"DIFF {target}（重烘焙 PNG 字节不一致）")
            elif target.stat().st_size != int(asset.get("bytes") or -1):
                problems.append(
                    f"DIFF {target}（原生帧条字节数 {target.stat().st_size} != media index 记录的 {asset.get('bytes')}）"
                )
            else:
                problems.extend(check_native_frames(target, asset))
        if media_dir.is_dir():
            for extra in sorted(media_dir.iterdir()):
                if extra.suffix == ".png" and extra.name not in expected_names:
                    problems.append(f"STALE {extra}（JSON 里没有对应资产）")
    return problems


# ---------------------------------------------------------------------------
# CLI
# ---------------------------------------------------------------------------


def parse_args(argv: list[str]) -> argparse.Namespace:
    parser = argparse.ArgumentParser(
        description="烘焙 Pixelbolt/SpriteFX/BeanFX 的离线动画预览帧条 + media index（Pillow）",
        formatter_class=argparse.RawDescriptionHelpFormatter,
        epilog=(
            "示例：\n"
            "  python gallery/tools/bake-gif-previews.py --checkout <refs-parent>\n"
            "  python gallery/tools/bake-gif-previews.py --check --checkout <refs-parent>\n"
            "  python gallery/tools/bake-gif-previews.py --project spritefx --check --checkout <refs-parent>\n"
        ),
    )
    parser.add_argument("--project", choices=(*PROJECT_IDS, "all"), default="all")
    parser.add_argument(
        "--checkout",
        default=os.environ.get("MEDIA_CHECKOUT") or str(REPO_ROOT / "work" / "reference"),
        help="同时包含 pixelbolt/ spritefx/ beanfx/ 固定版本检出的父目录（默认 <repo>/work/reference 或 $MEDIA_CHECKOUT）",
    )
    parser.add_argument("--out", default=str(REPO_ROOT), help="产物根目录（默认本仓库根；--check 时作为比对基线）")
    parser.add_argument("--check", action="store_true", help="只读重烘焙到临时目录并与 --out 下已提交产物比对（不写盘，失败 exit 1）")
    parser.add_argument("--python", default=sys.executable, help="SpriteFX JSON 渲染用的 Python 解释器（默认当前解释器）")
    parser.add_argument("--quiet", action="store_true", help="只打印汇总（不打印每条资产）")
    return parser.parse_args(argv)


def format_bytes(count: int) -> str:
    if count >= 1024 * 1024:
        return f"{count / (1024 * 1024):.2f} MB"
    return f"{count / 1024:.1f} KB"


def main(argv: list[str] | None = None) -> int:
    args = parse_args(argv if argv is not None else sys.argv[1:])
    out_root = Path(args.out).resolve()
    checkout_parent = Path(args.checkout).resolve()
    project_ids = PROJECT_IDS if args.project == "all" else (args.project,)
    if not CATALOG_PATH.is_file():
        print(f"[bake] 找不到 {CATALOG_PATH}", file=sys.stderr)
        return 2

    catalog = load_catalog()
    workdir = Path(tempfile.mkdtemp(prefix="media-coverage-"))
    indexes, files_by_project = [], {}
    try:
        total_bytes = 0
        for project_id in project_ids:
            index, files = bake_project(project_id, catalog, checkout_parent, args.python, workdir, out_root)
            indexes.append(index)
            files_by_project[project_id] = files
            project_bytes = sum(asset["bytes"] for asset in index["assets"])
            total_bytes += project_bytes
            if not args.quiet:
                for asset in index["assets"]:
                    print(
                        f"  {asset['uid']:<46} {asset['frames']:>2}f {asset['width']:>3}x{asset['height']:<3} "
                        f"{format_bytes(asset['bytes']):>8} colorType={asset['colorType']} "
                        f"{asset['sourceDurationMs']:>5}ms -> {asset['sourcePath']}"
                    )
            rendered = index["coverage"]["renderedFromJson"]
            print(
                f"[bake] {project_id}: {len(index['assets'])} assets / {index['coverage']['catalogEffects']} catalog, "
                f"{sum(a['frames'] for a in index['assets'])} frames, {format_bytes(project_bytes)}, "
                f"unmatched={len(index['coverage']['unmatched'])}, renderedFromJson={len(rendered)}"
            )
            if index["coverage"]["unmatched"]:
                print(f"[bake] {project_id} unmatched: {', '.join(index['coverage']['unmatched'])}")
        print(f"[bake] 合计 {sum(len(i['assets']) for i in indexes)} assets, {format_bytes(total_bytes)}, "
              f"{sum(sum(a['frames'] for a in i['assets']) for i in indexes)} frames")

        if args.check:
            problems = check_products(indexes, files_by_project, out_root)
            if problems:
                for problem in problems:
                    print(f"[bake] CHECK FAIL {problem}", file=sys.stderr)
                print(f"[bake] --check 失败：{len(problems)} 处与已提交产物不一致（重跑烘焙后提交）", file=sys.stderr)
                return 1
            print(f"[bake] --check ok：{len(indexes)} 个 media index + 全部 PNG 与 {out_root} 逐字节一致")
            return 0

        for index in indexes:
            write_products(index, files_by_project[index["projectId"]], out_root)
            print(
                f"[bake] wrote {out_root / 'gallery' / 'sources' / ('media-' + index['projectId'] + '.json')} "
                f"and {len(index['assets'])} PNG under {out_root / 'gallery' / 'media' / index['projectId']}"
            )
        return 0
    except BakeError as exc:
        print(f"[bake] ERROR {exc}", file=sys.stderr)
        return 1
    finally:
        shutil.rmtree(workdir, ignore_errors=True)


if __name__ == "__main__":
    sys.exit(main())