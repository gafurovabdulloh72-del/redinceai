"""VITRINA uslubi asboblari: kadr tanlash, musiqa ritmi, KARAOKE subtitr, (ixtiyoriy) Gemini tinglovi."""
from __future__ import annotations

import base64
import json
import os
import re
import subprocess
import urllib.request
from pathlib import Path

from .common import die, ffmpeg, info, jdump, jload, load_plan, tc

# ---------------------------------------------------------------- kadr tanlash


def cmd_shots(args) -> None:
    """Xom kliplarni baholaydi: o'tkirlik, yorug'lik, silkinish → eng yaxshi bo'laklar + varaq."""
    import cv2
    import numpy as np

    from .view import make_sheets

    out = Path(args.out or "kadrlar/tanlov")
    out.mkdir(parents=True, exist_ok=True)
    report = []
    for src in args.files:
        if not Path(src).exists():
            print(f"{src}: topilmadi")
            continue
        i = info(src)
        if not i["has_video"]:
            continue
        cap = cv2.VideoCapture(src)
        fps = cap.get(cv2.CAP_PROP_FPS) or 30
        step = max(1, round(fps / 5))  # 5 o'lchov/s
        prev = None
        samples = []  # (t, sharp, bright, motion)
        n = 0
        while True:
            if not cap.grab():
                break
            if n % step == 0:
                ok, bgr = cap.retrieve()
                if not ok:
                    break
                g = cv2.cvtColor(cv2.resize(bgr, (240, int(240 * bgr.shape[0] / bgr.shape[1]))), cv2.COLOR_BGR2GRAY)
                sharp = float(cv2.Laplacian(g, cv2.CV_64F).var())
                bright = float(g.mean()) / 255
                motion = float(np.abs(g.astype(np.int16) - prev.astype(np.int16)).mean()) / 255 if prev is not None else 0.0
                samples.append((n / fps, sharp, bright, motion))
                prev = g
            n += 1
        cap.release()
        if len(samples) < 4:
            continue
        ts = np.array([s[0] for s in samples])
        sharp = np.array([s[1] for s in samples])
        bright = np.array([s[2] for s in samples])
        motion = np.array([s[3] for s in samples])
        sn = sharp / (np.percentile(sharp, 90) + 1e-6)
        # Keskin sakrash = klip ichidagi kesim yoki kuchli silkinish
        jerk = np.abs(np.diff(motion, prepend=motion[0]))
        win = max(2, int(args.len * 5))
        cands = []
        for a in range(0, len(samples) - win + 1):
            b = a + win
            score = float(sn[a:b].mean()) - 6.0 * float(jerk[a:b].mean()) - (0.4 if bright[a:b].mean() < 0.12 or bright[a:b].mean() > 0.93 else 0) - 3.0 * float(max(0, motion[a:b].mean() - 0.12))
            cands.append((score, float(ts[a]), float(ts[b - 1] + 0.2)))
        cands.sort(reverse=True)
        picks = []
        for sc, a, b in cands:
            if all(b <= pa or a >= pb for _, pa, pb in picks):
                picks.append((sc, a, b))
            if len(picks) >= args.top:
                break
        picks.sort(key=lambda p: p[1])
        # Varaq: klip bo'ylab teng qadamda kadrlar
        stem = re.sub(r"[^\w-]+", "_", Path(src).stem)
        k = min(16, max(4, int(i["duration"] / 1.0)))
        files = []
        for j in range(k):
            t = i["duration"] * (j + 0.5) / k
            f = out / f"{stem}_{j:02d}.jpg"
            ffmpeg(["-ss", f"{t:.2f}", "-i", src, "-frames:v", "1", "-vf", "scale=360:-2", "-q:v", "4", str(f)])
            files.append((t, str(f)))
        sheets = make_sheets(files, out, f"{stem}_varaq", cols=4 if i["height"] > i["width"] else 3, tw=360)
        orient = "tik" if i["height"] > i["width"] else "yotiq"
        print(f"{src}: {i['duration']}s {i['width']}×{i['height']} {orient} {i['fps']}fps · o'rtacha yorug'lik {bright.mean():.2f} · harakat {motion.mean():.3f}")
        for sc, a, b in picks:
            print(f"   ⭐ {a:6.2f}–{b:6.2f}s  ball {sc:.2f}  (o'tkir, barqaror bo'lak)")
        print("   varaq: " + " ".join(sheets))
        for f in files:
            Path(f[1]).unlink(missing_ok=True)
        report.append({"file": src, "duration": i["duration"], "width": i["width"], "height": i["height"], "fps": i["fps"],
                       "picks": [{"start": round(a, 2), "end": round(b, 2), "score": round(sc, 2)} for sc, a, b in picks]})
    jdump({"clips": report}, "shots.json")
    print("shots.json yozildi. Ballar faqat texnik sifat (o'tkirlik/barqarorlik) — MAZMUNNI varaqlarga qarab o'zingiz tanlang: har klipning eng chiroyli qismi, bir joy ikki marta emas.")


# ---------------------------------------------------------------- musiqa ritmi


def cmd_beats(args) -> None:
    import librosa
    import numpy as np

    src = args.file
    if not Path(src).exists():
        die(f"{src} topilmadi")
    out = Path(args.out or Path(src).with_suffix(".beats.json").name)
    if out.exists() and jload(out).get("synth"):
        d = jload(out)  # o'zimiz sintez qilgan trek — zarbalar aniq ma'lum, tahlil shart emas
        print(f"{src}: sintez trek · {d['bpm']:.0f} BPM · zarba har {60 / d['bpm']:.3f}s (0 dan) → {out}")
        print("  takt boshlari: " + " ".join(f"{x:.2f}" for x in d["downbeats"][:40]))
        return
    y, sr = librosa.load(src, sr=22050, mono=True)
    dur = len(y) / sr
    onset = librosa.onset.onset_strength(y=y, sr=sr)
    tempo, beats = librosa.beat.beat_track(onset_envelope=onset, sr=sr, units="frames")
    bt = librosa.frames_to_time(beats, sr=sr)
    strength = onset[beats] if len(beats) else np.array([])
    # Kuchli zarbalar: har 4 zarbadan eng balandi takt boshi deb olinadi
    down = []
    if len(beats) >= 8:
        best = max(range(4), key=lambda o: float(strength[o::4].mean()))
        down = [float(bt[i]) for i in range(best, len(bt), 4)]
    rms = librosa.feature.rms(y=y, frame_length=2048, hop_length=512)[0]
    rt = librosa.frames_to_time(np.arange(len(rms)), sr=sr, hop_length=512)
    energy = []
    ref = float(np.percentile(rms, 95)) + 1e-9
    for a in np.arange(0, dur, 2.0):
        seg = rms[(rt >= a) & (rt < a + 2)]
        energy.append({"t": float(a), "level": round(float(seg.mean() / ref), 2) if len(seg) else 0})
    bpm = float(np.atleast_1d(tempo)[0])
    jdump({"file": src, "duration": round(dur, 2), "bpm": round(bpm, 1), "beats": [round(float(b), 3) for b in bt], "downbeats": [round(d, 3) for d in down], "energy": energy}, out)
    print(f"{src}: {dur:.1f}s · {bpm:.0f} BPM · zarba oralig'i {60 / bpm:.3f}s · {len(bt)} zarba → {out}")
    print("  takt boshlari (kuchli zarba): " + " ".join(f"{d:.2f}" for d in down[:40]))
    print("  energiya (2s qadam, 0..1): " + " ".join(f"{e['t']:.0f}:{e['level']}" for e in energy[:45]))
    print("  Kesimlarni zarbaga qo'ying: reja vaqti = music.start − music.srcStart + zarba vaqti. Eng kuchli joy (energiya 0.8+) — nutqsiz montaj qismiga.")


# ---------------------------------------------------------------- KARAOKE subtitr


def cmd_captions(args) -> None:
    """Transkriptdan so'zma-so'z subtitr iboralarini tuzadi va plan.json ga yozadi."""
    if not Path("transcript.json").exists():
        die("transcript.json yo'q — avval `mt transcribe`")
    plan = load_plan(args.plan)
    tr = jload("transcript.json")
    words = [w for s in tr["segments"] for w in s["words"] if w["w"].strip()]
    lo, hi = (args.start or 0), (args.end or 1e9)
    words = [w for w in words if lo <= w["start"] < hi]
    phrases, cur = [], []

    def flush():
        nonlocal cur
        if cur:
            phrases.append(cur)
            cur = []

    for k, w in enumerate(words):
        cur.append(w)
        chars = sum(len(x["w"]) + 1 for x in cur)
        gap = words[k + 1]["start"] - w["end"] if k + 1 < len(words) else 9
        ends = w["w"].rstrip().endswith((".", "!", "?"))
        soft = w["w"].rstrip().endswith((",", ";", ":"))
        if ends or gap > 0.55 or chars >= args.chars or len(cur) >= args.words or (soft and chars >= args.chars * 0.6):
            flush()
    flush()
    out = []
    for k, ph in enumerate(phrases):
        start = max(0.0, ph[0]["start"] - 0.05)
        nxt = phrases[k + 1][0]["start"] - 0.05 if k + 1 < len(phrases) else 1e9
        end = min(ph[-1]["end"] + 0.35, nxt, float(plan["duration"]))
        out.append({"start": round(start, 2), "end": round(end, 2), "words": [{"t": w["w"].strip(), "at": round(w["start"], 2)} for w in ph]})
    keep = [p for p in (plan.get("captions") or {}).get("phrases", []) if not (lo <= p["start"] < hi)] if args.start or args.end else []
    cap = {**{"top": 1210, "size": 92, "maxWidth": 860}, **{k: v for k, v in (plan.get("captions") or {}).items() if k != "phrases"}}
    cap["phrases"] = sorted(keep + out, key=lambda p: p["start"])
    plan["captions"] = cap
    jdump(plan, args.plan)
    print(f"KARAOKE subtitr: {len(out)} ibora plan.json → captions.phrases ga yozildi.")
    print("MAJBURIY: har so'zni (`t`) to'g'ri o'zbek imlosiga tuzating (vaqtlarga tegmang); noaniq so'zni taxmin qilmang — ovozni qayta tinglang (`mt listen`, `mt transcribe --no-vad`).")
    for p in out[:60]:
        print(f"  [{tc(p['start'])}] " + " ".join(w["t"] for w in p["words"]))


def cmd_capcolor(args) -> None:
    """Har ibora ostidagi fon yorug'ligini o'lchab, subtitr rangini tanlaydi (och fon → qora, to'q fon → oq)."""
    import numpy as np
    from PIL import Image

    from .view import render_stills

    plan = load_plan(args.plan)
    cap = plan.get("captions") or {}
    phrases = cap.get("phrases") or []
    if not phrases:
        die("captions.phrases bo'sh")
    times = [round((p["start"] + p["end"]) / 2, 3) for p in phrases]
    out = "kadrlar/_rang"
    for f in Path(out).glob("*.jpg") if Path(out).exists() else []:
        f.unlink()
    files = render_stills(args.plan, times, out, scale=0.125, extra=["--no-overlay"], prefix="r")
    top = cap.get("top", 1210)
    y0, y1 = top / 1920, min(1.0, (top + 2.3 * cap.get("size", 92)) / 1920)
    dark = light = mid = 0
    for p, (_, f) in zip(phrases, files):
        a = np.asarray(Image.open(f).convert("L")).astype(float) / 255
        h, w = a.shape
        box = a[int(y0 * h) : int(y1 * h), int(0.12 * w) : int(0.88 * w)]
        lum, spread = float(box.mean()), float(box.std())
        if lum >= 0.56:
            p["color"] = "#0E0F11"
            light += 1
        elif lum <= 0.44:
            p["color"] = "#FFFFFF"
            dark += 1
        else:
            p["color"] = "#0E0F11" if lum >= 0.5 else "#FFFFFF"
            mid += 1
        p.pop("contrast", None)
        if 0.42 < lum < 0.58 or spread > 0.30:
            p["contrast"] = "past"
    jdump(plan, args.plan)
    print(f"Subtitr rangi: {light} ta qora (och fon), {dark} ta oq (to'q fon), {mid} ta chegarada.")
    weak = [p for p in phrases if p.get("contrast")]
    if weak:
        print(f"⚠️  {len(weak)} iborada kontrast past (fon o'rtacha/ola-bula) — kadrda tekshiring; kerak bo'lsa captions.top ni o'zgartiring yoki o'sha kadrni almashtiring:")
        for p in weak[:12]:
            print(f"   {tc(p['start'])} «{' '.join(w['t'] for w in p['words'])}»")


# ---------------------------------------------------------------- Gemini (ixtiyoriy)


def cmd_listen(args) -> None:
    """Ixtiyoriy: ovozni Gemini bilan tinglab, aniq matn oladi (Whisper imlosini solishtirish uchun)."""
    key = os.environ.get("GEMINI_API_KEY")
    if not key:
        print("GEMINI_API_KEY sozlanmagan — bu asbob ixtiyoriy. Whisper natijasini kontekst bo'yicha o'zingiz tiklang; noaniq so'zni ekranga chiqarmang.")
        return
    src = args.file or "audio/voice16k.wav"
    tmp = Path("audio/_listen.mp3")
    cmd = ["-i", src]
    if args.start is not None:
        cmd = ["-ss", str(args.start), *cmd]
    if args.end is not None:
        cmd += ["-t", str(args.end - (args.start or 0))]
    ffmpeg([*cmd, "-vn", "-ac", "1", "-ar", "16000", "-b:a", "48k", str(tmp)])
    model = os.environ.get("MONTAJOR_GEMINI_MODEL", "gemini-2.5-flash")
    prompt = (
        "Bu audio yozuvdagi nutqni so'zma-so'z, to'g'ri o'zbek lotin imlosida yozib ber. "
        "Har gapni yangi qatorda, boshida [MM:SS] vaqt bilan. Hech narsa qo'shma, tarjima qilma, tuzatma; eshitilmagan joyni [noaniq] deb belgila."
        + (f" Mavzu: {args.prompt}" if args.prompt else "")
    )
    body = {"contents": [{"parts": [{"text": prompt}, {"inline_data": {"mime_type": "audio/mp3", "data": base64.b64encode(tmp.read_bytes()).decode()}}]}],
            "generationConfig": {"temperature": 0}}
    req = urllib.request.Request(
        f"https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent",
        data=json.dumps(body).encode(), headers={"Content-Type": "application/json", "x-goog-api-key": key}, method="POST")
    try:
        with urllib.request.urlopen(req, timeout=180) as r:
            data = json.loads(r.read())
        text = "".join(p.get("text", "") for p in data["candidates"][0]["content"]["parts"])
    except Exception as e:  # tarmoq/kvota — ixtiyoriy asbob, jarayonni to'xtatmaydi
        print(f"Gemini javob bermadi ({e}). Whisper natijasi bilan davom eting.")
        return
    finally:
        tmp.unlink(missing_ok=True)
    Path("listen.txt").write_text(text + "\n", encoding="utf-8")
    off = f" (vaqtlar {args.start}s dan boshlab sanalgan)" if args.start else ""
    print(f"Gemini tinglovi → listen.txt{off}. Bu MATN uchun manba; aniq vaqtlar — transcript_words.txt dan.")
    print(text)
