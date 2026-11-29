"""Umumiy yordamchilar: ffmpeg/ffprobe chaqiruvi, yo'llar, JSON."""
from __future__ import annotations

import json
import os
import subprocess
import sys
from fractions import Fraction
from pathlib import Path

TOOLKIT = Path(__file__).resolve().parents[1]
APP = TOOLKIT.parent
REMOTION = APP / "remotion"
MODELS = Path(os.environ.get("MONTAJOR_MODELS", TOOLKIT / "models"))

# Instagram xavfsiz zonasi (1080×1920 dizayn maydoni)
SAFE_TOP = 210
SAFE_BOTTOM = 1536
SAFE_RIGHT = 930
SAFE_LEFT = 40
DISSOLVE = 0.3
BLUR_FADE = 0.35


def label_font(size: int):
    """Varaqlardagi vaqt yozuvi uchun shrift (har tizimda bor: o'zimizning Inter)."""
    from PIL import ImageFont

    for cand in (REMOTION / "public" / "fonts" / "Inter.ttf", Path("/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf")):
        try:
            f = ImageFont.truetype(str(cand), size)
            try:
                f.set_variation_by_axes([700])
            except Exception:
                pass
            return f
        except OSError:
            continue
    return ImageFont.load_default()


_FILTERS: set[str] | None = None


def has_filter(name: str) -> bool:
    """ffmpeg yig'masida filtr bormi (statik yig'malarda zscale bo'lmasligi mumkin)."""
    global _FILTERS
    if _FILTERS is None:
        out = subprocess.run(["ffmpeg", "-hide_banner", "-filters"], capture_output=True, text=True).stdout
        _FILTERS = {ln.split()[1] for ln in out.splitlines() if len(ln.split()) > 2}
    return name in _FILTERS


def die(msg: str, code: int = 1) -> "None":
    print(f"XATO: {msg}", file=sys.stderr)
    raise SystemExit(code)


def run(cmd: list[str], check: bool = True, quiet: bool = True) -> subprocess.CompletedProcess:
    p = subprocess.run([str(c) for c in cmd], capture_output=quiet, text=True)
    if check and p.returncode != 0:
        tail = (p.stderr or p.stdout or "")[-1800:]
        die(f"buyruq muvaffaqiyatsiz ({p.returncode}): {' '.join(str(c) for c in cmd[:6])} …\n{tail}")
    return p


def ffmpeg(args: list[str], check: bool = True) -> subprocess.CompletedProcess:
    return run(["ffmpeg", "-hide_banner", "-nostdin", "-y", "-loglevel", "error", *args], check=check)


def ffprobe(path: str | Path) -> dict:
    p = run(["ffprobe", "-v", "error", "-print_format", "json", "-show_format", "-show_streams", str(path)])
    return json.loads(p.stdout)


def _fps(s: str | None) -> float:
    try:
        return float(Fraction(s)) if s and s != "0/0" else 0.0
    except (ValueError, ZeroDivisionError):
        return 0.0


def info(path: str | Path) -> dict:
    """Videoning qisqa tavsifi (aylantirish hisobga olingan o'lcham bilan)."""
    d = ffprobe(path)
    v = next((s for s in d.get("streams", []) if s.get("codec_type") == "video"), None)
    a = next((s for s in d.get("streams", []) if s.get("codec_type") == "audio"), None)
    fmt = d.get("format", {})
    out: dict = {
        "file": str(path),
        "duration": round(float(fmt.get("duration") or 0), 3),
        "size_mb": round(int(fmt.get("size") or 0) / 1e6, 1),
        "bitrate_mbps": round(int(fmt.get("bit_rate") or 0) / 1e6, 2),
        "has_video": bool(v),
        "has_audio": bool(a),
    }
    if v:
        rot = 0
        for sd in v.get("side_data_list", []) or []:
            if "rotation" in sd:
                rot = int(sd["rotation"])
        if not rot and (v.get("tags") or {}).get("rotate"):
            rot = int(v["tags"]["rotate"])
        w, h = int(v["width"]), int(v["height"])
        if abs(rot) in (90, 270):
            w, h = h, w
        out.update(
            width=w,
            height=h,
            rotation=rot,
            fps=round(_fps(v.get("avg_frame_rate")) or _fps(v.get("r_frame_rate")), 3),
            r_fps=round(_fps(v.get("r_frame_rate")), 3),
            vcodec=v.get("codec_name"),
            profile=v.get("profile"),
            level=v.get("level"),
            pix_fmt=v.get("pix_fmt"),
            color_transfer=v.get("color_transfer"),
            color_primaries=v.get("color_primaries"),
            color_space=v.get("color_space"),
            v_bitrate_mbps=round(int(v.get("bit_rate") or 0) / 1e6, 2),
            frames=int(v.get("nb_frames") or 0),
        )
    if a:
        out.update(
            acodec=a.get("codec_name"),
            a_rate=int(a.get("sample_rate") or 0),
            a_channels=int(a.get("channels") or 0),
            a_bitrate_kbps=round(int(a.get("bit_rate") or 0) / 1e3),
        )
    return out


def jload(path: str | Path) -> dict:
    return json.loads(Path(path).read_text(encoding="utf-8"))


def jdump(obj, path: str | Path) -> None:
    Path(path).parent.mkdir(parents=True, exist_ok=True)
    Path(path).write_text(json.dumps(obj, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")


def tc(t: float) -> str:
    """Soniya → MM:SS.ss"""
    m, s = divmod(max(0.0, float(t)), 60)
    return f"{int(m):02d}:{s:05.2f}"


def load_plan(path: str = "plan.json") -> dict:
    if not Path(path).exists():
        die(f"{path} topilmadi (avval `mt plan-init`)")
    return jload(path)


def cam_scale(plan: dict, t: float) -> float:
    cam = plan.get("camera") or {"from": 1.01, "to": 1.055}
    dur = max(0.001, float(plan["duration"]))
    return cam["from"] + (cam["to"] - cam["from"]) * min(1.0, max(0.0, t / dur))


def cam_origin(plan: dict) -> tuple[float, float]:
    o = (plan.get("camera") or {}).get("origin") or [0.5, 0.45]
    return float(o[0]), float(o[1])
