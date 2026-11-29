"""Yuz zonasi: MediaPipe Face Landmarker bilan 15 fps da o'lchash.

Taqiqlangan zona = yuz bbox + yuqoriga 0,22·yuz (soch) + iyakdan pastga 0,55·yuz (bo'yin).
Koordinatalar plate bo'yicha 0..1 oralig'ida (kamera push `mt check`/`mt zone` da hisobga olinadi).
"""
from __future__ import annotations

import urllib.request
from pathlib import Path

from .common import MODELS, SAFE_BOTTOM, SAFE_TOP, cam_origin, cam_scale, die, jdump, jload, tc

MODEL_URL = "https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task"
HAIR = 0.22
NECK = 0.55
SIDE = 0.12


def _model() -> str:
    path = MODELS / "face_landmarker.task"
    if not path.exists():
        path.parent.mkdir(parents=True, exist_ok=True)
        print("Yuz modeli yuklanmoqda…")
        urllib.request.urlretrieve(MODEL_URL, path)
    return str(path)


def cmd_face(args) -> None:
    import cv2
    import mediapipe as mp
    from mediapipe.tasks.python import BaseOptions, vision

    src = args.file or "media/plate.mp4"
    if not Path(src).exists():
        die(f"{src} topilmadi — avval `mt prep`")
    cap = cv2.VideoCapture(src)
    fps = cap.get(cv2.CAP_PROP_FPS) or 30
    total = int(cap.get(cv2.CAP_PROP_FRAME_COUNT))
    step = max(1, round(fps / args.fps))
    opts = vision.FaceLandmarkerOptions(
        base_options=BaseOptions(model_asset_path=_model()),
        running_mode=vision.RunningMode.VIDEO,
        num_faces=1,
        min_face_detection_confidence=0.4,
        min_face_presence_confidence=0.4,
    )
    frames = []
    with vision.FaceLandmarker.create_from_options(opts) as lm:
        n = 0
        while True:
            ok = cap.grab()
            if not ok:
                break
            if n % step == 0:
                ok, bgr = cap.retrieve()
                if not ok:
                    break
                h, w = bgr.shape[:2]
                small = cv2.resize(bgr, (540, int(540 * h / w))) if w > 540 else bgr
                rgb = cv2.cvtColor(small, cv2.COLOR_BGR2RGB)
                res = lm.detect_for_video(mp.Image(image_format=mp.ImageFormat.SRGB, data=rgb), int(n / fps * 1000))
                t = round(n / fps, 3)
                if res.face_landmarks:
                    pts = res.face_landmarks[0]
                    xs = [p.x for p in pts]
                    ys = [p.y for p in pts]
                    x0, x1, y0, y1 = min(xs), max(xs), min(ys), max(ys)
                    fw, fh = x1 - x0, y1 - y0
                    zone = [max(0.0, x0 - SIDE * fw), max(0.0, y0 - HAIR * fh), min(1.0, x1 + SIDE * fw), min(1.0, y1 + NECK * fh)]
                    frames.append({"t": t, "face": [round(v, 4) for v in (x0, y0, x1, y1)], "zone": [round(v, 4) for v in zone]})
                else:
                    frames.append({"t": t, "face": None, "zone": None})
            n += 1
    cap.release()
    found = [f for f in frames if f["zone"]]
    if not found:
        jdump({"fps": args.fps, "frames": frames, "found": 0}, "zones.json")
        print("DIQQAT: videoda yuz topilmadi (zones.json bo'sh). Kartalarni kadrlarga qarab qo'lda joylashtiring.")
        return
    # Yuz topilmagan qisqa bo'shliqlarni eng yaqin o'lchov bilan to'ldiramiz (ehtiyot chorasi).
    last = None
    for f in frames:
        if f["zone"]:
            last = f["zone"]
        elif last:
            f["zone"] = last
            f["filled"] = True
    nxt = None
    for f in reversed(frames):
        if f["zone"]:
            nxt = f["zone"]
        elif nxt:
            f["zone"] = nxt
            f["filled"] = True
    jdump({"fps": args.fps, "frames": frames, "found": len(found), "total": len(frames)}, "zones.json")
    bottoms = [f["zone"][3] for f in found]
    tops = [f["zone"][1] for f in found]
    pct = round(100 * len(found) / len(frames))
    print(f"Yuz zonasi: zones.json ({len(frames)} o'lchov @ {args.fps} fps, yuz topildi {pct}%, video {tc(total / fps)})")
    print(f"  zona tepasi: {round(min(tops) * 1920)}–{round(max(tops) * 1920)} px · zona pasti (bo'yin oxiri): {round(min(bottoms) * 1920)}–{round(max(bottoms) * 1920)} px (1920 shkalada, kamera push'siz)")
    print("  Karta uchun eng yuqori xavfsiz `top`: `mt zone START END` (push hisobga olinadi).")
    if pct < 85:
        print("  DIQQAT: yuz ko'p kadrda topilmadi (spiker burilgan/kadrdan chiqqan bo'lishi mumkin) — kartalar joyini kadrlarda albatta ko'zdan kechiring.")


def zone_rect(plan: dict, zones: dict, start: float, end: float) -> tuple[float, float, float, float] | None:
    """[start,end] oralig'ida yuz+bo'yin zonasining birlashmasi (px, 1080×1920, kamera push bilan)."""
    ox, oy = cam_origin(plan)
    rect = None
    for f in zones.get("frames", []):
        if f["t"] < start - 0.1 or f["t"] > end + 0.1 or not f.get("zone"):
            continue
        s = cam_scale(plan, f["t"])
        x0, y0, x1, y1 = f["zone"]
        px = [(ox + (x0 - ox) * s) * 1080, (oy + (y0 - oy) * s) * 1920, (ox + (x1 - ox) * s) * 1080, (oy + (y1 - oy) * s) * 1920]
        rect = px if rect is None else [min(rect[0], px[0]), min(rect[1], px[1]), max(rect[2], px[2]), max(rect[3], px[3])]
    return tuple(rect) if rect else None


def cmd_zone(args) -> None:
    if not Path("zones.json").exists():
        die("zones.json yo'q — avval `mt face`")
    zones = jload("zones.json")
    plan = jload(args.plan) if Path(args.plan).exists() else {"duration": jload("media/meta.json")["duration"]}
    r = zone_rect(plan, zones, args.start, args.end)
    if not r:
        print("Bu oraliqda yuz o'lchovi yo'q.")
        return
    margin = 24
    min_top = int(r[3] + margin + 0.5)
    room = SAFE_BOTTOM - min_top
    print(f"{tc(args.start)}–{tc(args.end)}: yuz+bo'yin zonasi x {round(r[0])}–{round(r[2])}, y {round(r[1])}–{round(r[3])} px")
    print(f"  Karta `top` ≥ {min_top} (zona pasti + {margin}px). Karta uchun joy: {room}px ({min_top}…{SAFE_BOTTOM}).")
    above = int(r[1] - margin) - SAFE_TOP
    print(f"  Yuz tepasida joy: {max(0, above)}px ({SAFE_TOP}…{int(r[1] - margin)}).")
    if room < 300:
        print("  DIQQAT: spiker ostida joy kam — bu yerda xira fon (blur) yoki b-roll ustida karta ishlating, yoki kartani ixchamlang.")
