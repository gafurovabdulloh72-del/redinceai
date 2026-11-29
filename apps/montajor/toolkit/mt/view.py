"""Kadrlar: rejadan istalgan lahzani chiqarish va varaqqa yig'ish (agent o'zi ko'rib tekshiradi)."""
from __future__ import annotations

import json
import math
import subprocess
from pathlib import Path

from .common import DISSOLVE, REMOTION, die, load_plan, tc


def auto_times(plan: dict, limit: int = 48) -> list[float]:
    """Har sahna va har o'tishdan lahzalar: karta kirishi/turishi/chiqishi, b-roll va xira fon chetlari."""
    ts: list[float] = []
    dur = plan["duration"]
    for c in plan.get("cards") or []:
        settle = c["start"] + 0.7
        for key in ("rows", "words", "parts"):
            for r in c.get(key) or []:
                if isinstance(r.get("at"), (int, float)):
                    settle = max(settle, r["at"] + 0.45)
        if c.get("result"):
            settle = max(settle, c["result"]["at"] + 0.45)
        ts += [c["start"] + 0.12, min(settle, c["end"] - 0.35), c["end"] - 0.1]
    for b in (plan.get("broll") or []) + (plan.get("blur") or []):
        d = 0 if b.get("cut") else DISSOLVE
        ts += [b["start"] + d / 2 + 0.02, b["start"] + d + 0.35, (b["start"] + b["end"]) / 2, b["end"] - d / 2 - 0.02]
    for p in (plan.get("captions") or {}).get("phrases", [])[::3]:
        ts.append((p["start"] + p["end"]) / 2)
    ts += [0.05, dur - 0.1]
    ts = sorted({round(min(max(t, 0), dur - 0.04), 2) for t in ts})
    if len(ts) > limit:
        step = len(ts) / limit
        ts = [ts[int(i * step)] for i in range(limit)]
    return ts


def make_sheets(files: list[tuple[float, str]], out_dir: Path, name: str, cols: int = 4, tw: int = 360) -> list[str]:
    from PIL import Image, ImageDraw, ImageFont

    try:
        font = ImageFont.truetype("/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf", 22)
    except OSError:
        font = ImageFont.load_default()
    per = cols * 2
    sheets = []
    for s in range(0, len(files), per):
        chunk = files[s : s + per]
        ims = [Image.open(f).convert("RGB") for _, f in chunk]
        th = int(tw * ims[0].height / ims[0].width)
        rows = math.ceil(len(chunk) / cols)
        sheet = Image.new("RGB", (cols * tw, rows * (th + 30)), (18, 18, 20))
        d = ImageDraw.Draw(sheet)
        for k, ((t, _), im) in enumerate(zip(chunk, ims)):
            x, y = (k % cols) * tw, (k // cols) * (th + 30)
            sheet.paste(im.resize((tw, th)), (x, y))
            d.text((x + 8, y + th + 3), tc(t), fill=(255, 255, 255), font=font)
        p = out_dir / f"{name}_{s // per + 1:02d}.jpg"
        sheet.save(p, quality=86)
        sheets.append(str(p))
    return sheets


def render_stills(plan_path: str, times: list[float], out_dir: str, scale: float = 0.5, extra: list[str] | None = None, prefix: str = "kadr") -> list[tuple[float, str]]:
    cmd = ["node", str(REMOTION / "render.mjs"), "stills", "--plan", plan_path, "--media", "media", "--out", out_dir,
           "--times", ",".join(f"{t:.3f}" for t in times), "--scale", str(scale), "--prefix", prefix, *(extra or [])]
    p = subprocess.run(cmd, capture_output=True, text=True)
    if p.returncode != 0:
        die("kadr chiqarib bo'lmadi:\n" + (p.stderr or p.stdout)[-2000:])
    data = json.loads(p.stdout.strip().splitlines()[-1])
    return [(s["t"], s["file"]) for s in data["stills"]]


def cmd_stills(args) -> None:
    plan = load_plan(args.plan)
    times = auto_times(plan) if args.auto or not args.times else [float(t) for t in args.times]
    out = args.out or "kadrlar"
    files = render_stills(args.plan, times, out, scale=args.scale)
    sheets = make_sheets(files, Path(out), "varaq")
    print(f"{len(files)} kadr → {out}/ (har biri alohida fayl, {int(1080 * args.scale)}px kenglikda)")
    print("Umumiy ko'rinish (view_images bilan oching):")
    for s in sheets:
        print("  " + s)
    print("Alohida kadrlar:")
    print("  " + " ".join(f for _, f in files[:60]))
    print("Tekshiring: matn kesilmagan · bo'sh joy yo'q · yuz/bo'yinga tegmaydi · zona ichida · imlo · o'tishlarda xato yo'q.")
