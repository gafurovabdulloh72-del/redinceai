"""Qabul va tayyorlov: probe, kontakt-varaq, plate, xira plate, ovoz, b-roll."""
from __future__ import annotations

import math
import shutil
from pathlib import Path

from .common import die, ffmpeg, info, jdump, jload, tc

IMAGE_EXT = {".png", ".jpg", ".jpeg", ".webp", ".svg", ".gif"}
HDR_TRC = {"arib-std-b67", "smpte2084"}


def cmd_probe(args) -> None:
    for f in args.files:
        i = info(f)
        if not i["has_video"]:
            print(f"{f}: video oqimi yo'q — ovoz {i.get('acodec')} {i['duration']}s")
            continue
        orient = "tik (9:16)" if i["height"] > i["width"] else "yotiq"
        hdr = " · HDR (tonemap qilinadi)" if i.get("color_transfer") in HDR_TRC else ""
        print(
            f"{f}: {i['width']}×{i['height']} {orient} · {i['fps']} fps · {i['duration']}s ({tc(i['duration'])}) · "
            f"{i['vcodec']} {i['bitrate_mbps']} Mbit/s · {i['size_mb']} MB · ovoz: "
            f"{(i.get('acodec') or 'YOQ')} {i.get('a_rate', '')}{hdr}"
        )


def cmd_sheet(args) -> None:
    """1 fps (yoki berilgan qadam) kontakt-varaq: har kadr ostida vaqt."""
    from PIL import Image, ImageDraw, ImageFont

    src = args.file
    i = info(src)
    if not i["has_video"]:
        die("videoda tasvir yo'q")
    dur = i["duration"]
    step = args.step or (1.0 if dur <= 60 else math.ceil(dur / 60))
    out = Path(args.out or "kadrlar/kontakt")
    out.mkdir(parents=True, exist_ok=True)
    tmp = out / "_tmp"
    shutil.rmtree(tmp, ignore_errors=True)
    tmp.mkdir()
    vertical = i["height"] > i["width"]
    tw = 216 if vertical else 384
    ffmpeg(["-i", src, "-vf", f"fps=1/{step},scale={tw}:-2", "-q:v", "4", str(tmp / "f_%04d.jpg")])
    frames = sorted(tmp.glob("f_*.jpg"))
    if not frames:
        die("kadr chiqmadi")
    cols = 8 if vertical else 5
    per = cols * (3 if vertical else 5)
    try:
        font = ImageFont.truetype("/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf", 18)
    except OSError:
        font = ImageFont.load_default()
    sheets = []
    for s in range(0, len(frames), per):
        chunk = frames[s : s + per]
        first = Image.open(chunk[0])
        w, h = first.size
        rows = math.ceil(len(chunk) / cols)
        sheet = Image.new("RGB", (cols * w, rows * (h + 26)), (18, 18, 20))
        d = ImageDraw.Draw(sheet)
        for k, f in enumerate(chunk):
            im = Image.open(f)
            x, y = (k % cols) * w, (k // cols) * (h + 26)
            sheet.paste(im, (x, y))
            d.text((x + 6, y + h + 3), tc((s + k) * step), fill=(255, 255, 255), font=font)
        p = out / f"varaq_{s // per + 1:02d}.jpg"
        sheet.save(p, quality=85)
        sheets.append(str(p))
    shutil.rmtree(tmp, ignore_errors=True)
    print(f"Kontakt-varaq ({len(frames)} kadr, qadam {step}s):")
    for p in sheets:
        print("  " + p)


def _pick_fps(src_fps: float, want: str | None) -> int:
    if want and want != "auto":
        return int(want)
    for cand in (24, 25, 30, 50, 60):
        if abs(src_fps - cand) < 0.6:
            return cand
    return 60 if src_fps > 45 else 30


def _parse_ranges(spec: str, dur: float) -> list[tuple[float, float] | float]:
    """"0-12.4,gap:6,15-40" → [(0,12.4), 6.0, (15,40)]; gap = nutqsiz montaj uchun bo'sh joy (qora + jimlik)."""
    out: list = []
    for part in spec.split(","):
        part = part.strip()
        if not part:
            continue
        if part.startswith("gap:"):
            out.append(float(part[4:]))
            continue
        a, _, b = part.partition("-")
        s, e = float(a), min(float(b), dur)
        if e - s < 0.2:
            die(f"juda qisqa bo'lak: {part}")
        out.append((s, e))
    if not out:
        die("--keep bo'sh")
    return out


def cmd_prep(args) -> None:
    """Asosiy videodan plate (tik, CFR), xira plate va ovoz fayllarini tayyorlaydi."""
    src = args.file
    i = info(src)
    if not i["has_video"]:
        die("videoda tasvir oqimi yo'q")
    if not i["has_audio"]:
        die("videoda ovoz yo'q — spiker videosi ovozli bo'lishi kerak")
    big = min(i["width"], i["height"]) >= 2160 and args.uhd
    W, H = (2160, 3840) if big else (1080, 1920)
    fps = _pick_fps(i["fps"], args.fps)
    Path("media").mkdir(exist_ok=True)
    Path("audio").mkdir(exist_ok=True)

    vf = []
    if i.get("color_transfer") in HDR_TRC:
        vf.append("zscale=t=linear:npl=100,format=gbrpf32le,zscale=p=bt709,tonemap=tonemap=hable:desat=0,zscale=t=bt709:m=bt709:r=tv")
    cx, cy = args.crop_x, args.crop_y
    vf += [
        f"scale={W}:{H}:force_original_aspect_ratio=increase:flags=lanczos",
        f"crop={W}:{H}:(iw-{W})*{cx}:(ih-{H})*{cy}",
        f"fps={fps}",
        "setsar=1",
        "format=yuv420p",
    ]
    vchain = ",".join(vf)
    keep = _parse_ranges(args.keep, i["duration"]) if args.keep else None
    venc = ["-c:v", "libx264", "-crf", "14", "-preset", "fast", "-g", "30", "-pix_fmt", "yuv420p",
            "-colorspace", "bt709", "-color_primaries", "bt709", "-color_trc", "bt709", "-movflags", "+faststart"]

    if keep:
        vparts, aparts = [], []
        gaps, pos = [], 0.0
        for k, seg in enumerate(keep):
            if isinstance(seg, float):  # bo'sh joy: qora kadr + jimlik (b-roll bilan to'liq yopilishi shart)
                vparts.append(f"color=c=black:s={W}x{H}:r={fps}:d={seg},format=yuv420p[v{k}]")
                aparts.append(f"anullsrc=r=48000:cl=stereo,atrim=end={seg}[a{k}]")
                gaps.append([round(pos, 3), round(pos + seg, 3)])
                pos += seg
                continue
            s, e = seg
            d = e - s
            pos += d
            vparts.append(f"[0:v]trim=start={s}:end={e},setpts=PTS-STARTPTS,{vchain}[v{k}]")
            # Ulanish joyida "chiq" etmasligi uchun 12 ms lik mikro-fade
            aparts.append(
                f"[0:a]atrim=start={s}:end={e},asetpts=PTS-STARTPTS,aresample=48000,aformat=channel_layouts=stereo,afade=t=in:d=0.012,afade=t=out:st={max(0, d - 0.012):.3f}:d=0.012[a{k}]"
            )
        n = len(keep)
        vparts.append("".join(f"[v{k}]" for k in range(n)) + f"concat=n={n}:v=1:a=0,fps={fps},format=yuv420p[vo]")
        aparts.append("".join(f"[a{k}]" for k in range(n)) + f"concat=n={n}:v=0:a=1[ao]")
        ffmpeg(["-i", src, "-filter_complex", ";".join(vparts), "-map", "[vo]", "-an", *venc, "media/plate.mp4"])
        ffmpeg(["-i", src, "-filter_complex", ";".join(aparts), "-map", "[ao]", "-vn", "-ar", "48000", "-c:a", "pcm_s24le", "audio/voice.wav"])
    else:
        ffmpeg(["-i", src, "-vf", vchain, "-an", *venc, "media/plate.mp4"])
        ffmpeg(["-i", src, "-vn", "-ar", "48000", "-c:a", "pcm_s24le", "audio/voice.wav"])

    ffmpeg(["-i", "audio/voice.wav", "-ac", "1", "-ar", "16000", "-c:a", "pcm_s16le", "audio/voice16k.wav"])
    ffmpeg(["-i", "media/plate.mp4", "-vf", f"scale=540:960,gblur=sigma=22,scale={W}:{H}:flags=bilinear,format=yuv420p",
            "-an", "-c:v", "libx264", "-crf", "20", "-preset", "veryfast", "-g", "30", "media/plate_blur.mp4"])

    p = info("media/plate.mp4")
    meta = {
        "source": str(src),
        "source_info": {k: i.get(k) for k in ("width", "height", "fps", "duration", "vcodec", "bitrate_mbps", "color_transfer")},
        "width": W,
        "height": H,
        "fps": fps,
        "duration": p["duration"],
        "keep": keep,
        "gaps": gaps if keep else [],
        "hdr_tonemapped": i.get("color_transfer") in HDR_TRC,
    }
    jdump(meta, "media/meta.json")
    note = f" (kesilgan: {len(keep)} bo'lak, asl {i['duration']}s)" if keep else ""
    if keep and gaps:
        note += " · bo'sh joylar (b-roll bilan to'liq yoping): " + ", ".join(f"{a}–{b}s" for a, b in gaps)
    print(f"Tayyor: media/plate.mp4 {W}×{H} {fps} fps {p['duration']}s{note}")
    print("        media/plate_blur.mp4 · audio/voice.wav (48k) · audio/voice16k.wav · media/meta.json")
    if keep:
        print("DIQQAT: vaqtlar o'zgardi — transkript va yuz zonasini qayta chiqaring (mt transcribe, mt face).")
    if i["width"] > i["height"]:
        print("ESLATMA: manba yotiq — markazdan 9:16 kesildi. Spiker markazda bo'lmasa `--crop-x 0..1` bering va kadrni tekshiring.")


def cmd_blank(args) -> None:
    """Spikersiz loyiha: qora plate. --voice bilan diktor ovozi (audio fayl), busiz — faqat musiqa/montaj."""
    Path("media").mkdir(exist_ok=True)
    Path("audio").mkdir(exist_ok=True)
    fps = int(args.fps)
    if args.voice:
        ffmpeg(["-i", args.voice, "-vn", "-ar", "48000", "-c:a", "pcm_s24le", "audio/voice.wav"])
        dur = info("audio/voice.wav")["duration"] + float(args.tail)
        ffmpeg(["-i", "audio/voice.wav", "-af", f"apad=whole_dur={dur}", "-c:a", "pcm_s24le", "audio/_v.wav"])
        Path("audio/_v.wav").replace("audio/voice.wav")
    else:
        if not args.seconds:
            die("--seconds yoki --voice kerak")
        dur = float(args.seconds)
        ffmpeg(["-f", "lavfi", "-i", "anullsrc=r=48000:cl=stereo", "-t", f"{dur}", "-c:a", "pcm_s24le", "audio/voice.wav"])
    ffmpeg(["-i", "audio/voice.wav", "-ac", "1", "-ar", "16000", "-c:a", "pcm_s16le", "audio/voice16k.wav"])
    for name in ("plate.mp4", "plate_blur.mp4"):
        ffmpeg(["-f", "lavfi", "-i", f"color=c=black:s=1080x1920:r={fps}:d={dur}", "-c:v", "libx264", "-crf", "30", "-preset", "veryfast", "-pix_fmt", "yuv420p", f"media/{name}"])
    p = info("media/plate.mp4")
    jdump({"source": args.voice or None, "width": 1080, "height": 1920, "fps": fps, "duration": p["duration"], "keep": None,
           "gaps": [[0, p["duration"]]], "blank": True, "hdr_tonemapped": False}, "media/meta.json")
    print(f"Bo'sh plate: {p['duration']}s {fps}fps (spikersiz). Butun vaqt b-roll bilan to'liq yopilishi shart (cut: true).")


def cmd_broll(args) -> None:
    """B-roll fayllarini media/broll/ ga 1080×1920 (lanczos + unsharp) qilib tayyorlaydi."""
    out = Path("media/broll")
    out.mkdir(parents=True, exist_ok=True)
    meta = jload("media/meta.json") if Path("media/meta.json").exists() else {"fps": 30}
    existing = len([p for p in out.iterdir() if p.is_file()])
    for k, f in enumerate(args.files, start=existing + 1):
        src = Path(f)
        if not src.exists():
            print(f"  {f}: topilmadi — o'tkazib yuborildi")
            continue
        if src.suffix.lower() in IMAGE_EXT:
            dst = out / f"{k:02d}{src.suffix.lower()}"
            shutil.copyfile(src, dst)
            note = ""
            try:
                from PIL import Image

                w, h = Image.open(src).size
                if w > h:
                    note = " — DIQQAT: rasm yotiq, tik kadrda kesiladi (b-roll rasmlari 9:16 bo'lsin)"
            except Exception:
                pass
            print(f"  {dst} — rasm ({src.name}){note}")
            continue
        i = info(src)
        if not i["has_video"]:
            print(f"  {f}: video emas — o'tkazib yuborildi")
            continue
        dst = out / f"{k:02d}.mp4"
        vf = "scale=1080:1920:force_original_aspect_ratio=increase:flags=lanczos,crop=1080:1920,unsharp=5:5:0.6:5:5:0.0,setsar=1,format=yuv420p"
        if i.get("color_transfer") in HDR_TRC:
            vf = "zscale=t=linear:npl=100,format=gbrpf32le,zscale=p=bt709,tonemap=tonemap=hable:desat=0,zscale=t=bt709:m=bt709:r=tv," + vf
        ffmpeg(["-i", str(src), "-vf", vf, "-an", "-c:v", "libx264", "-crf", "15", "-preset", "fast", "-g", "30", str(dst)])
        orient = "yotiq→markazdan kesildi" if i["width"] > i["height"] else "tik"
        print(f"  {dst} — {i['duration']}s, asl {i['width']}×{i['height']} {i['fps']}fps ({orient}) ← {src.name}")
    print("B-roll tayyor. Har klipni ishlatishdan oldin `mt sheet media/broll/NN.mp4 --out kadrlar/brollNN` bilan ko'ring.")


def cmd_avatar(args) -> None:
    """CTA uchun dumaloq avatar: yuz atrofidan kvadrat kesim (bosh to'liq, yoqa ko'rinadi)."""
    zones = jload("zones.json") if Path("zones.json").exists() else None
    if not zones:
        die("zones.json yo'q — avval `mt face`")
    t = args.t
    fr = min(zones["frames"], key=lambda f: abs(f["t"] - t))
    if fr.get("face") is None:
        die(f"{t}s atrofida yuz topilmadi — boshqa vaqt tanlang")
    x0, y0, x1, y1 = fr["face"]
    meta = jload("media/meta.json")
    W, H = meta["width"], meta["height"]
    fw, fh = (x1 - x0) * W, (y1 - y0) * H
    side = int(min(W, max(fw, fh) * 2.3))
    cx = (x0 + x1) / 2 * W
    cy = (y0 + y1) / 2 * H + fh * 0.18
    left = int(min(max(0, cx - side / 2), W - side))
    top = int(min(max(0, cy - side / 2), H - side))
    dst = args.out or "media/avatar.jpg"
    ffmpeg(["-ss", f"{t}", "-i", "media/plate.mp4", "-frames:v", "1", "-vf", f"crop={side}:{side}:{left}:{top},scale=512:512:flags=lanczos", "-q:v", "2", dst])
    print(f"Avatar: {dst} ({t}s kadridan). view_images bilan tekshiring: bosh to'liq, yoqa ko'rinadi, qo'l kirmagan bo'lsin.")
