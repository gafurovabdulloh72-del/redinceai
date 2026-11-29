"""Render (bo'laklab), SFX, miks, yakuniy fayllar va QC."""
from __future__ import annotations

import json
import math
import re
import subprocess
import sys
import time
from pathlib import Path

from .common import DISSOLVE, REMOTION, die, ffmpeg, info, jdump, jload, load_plan, tc
from .plan import plan_hash, run_check

# ---------------------------------------------------------------- render


def cmd_render(args) -> None:
    plan = load_plan(args.plan)
    h = plan_hash(plan)
    if not args.force:
        chk = jload("check.json") if Path("check.json").exists() else {}
        if chk.get("hash") != h or not chk.get("ok"):
            print("Renderdan oldin tekshiruv (mt check)…")
            res = run_check(args.plan)
            if not res["ok"]:
                for e in res["errors"]:
                    print("❌ " + e)
                die("reja tekshiruvdan o'tmadi — tuzating (`mt check`). Ataylab o'tkazish: --force")
    out = Path("out")
    chunks_dir = out / "chunks" / h
    chunks_dir.mkdir(parents=True, exist_ok=True)
    dur = float(plan["duration"])
    step = float(args.chunk)
    n = max(1, math.ceil(dur / step - 1e-6))
    t0 = time.time()
    files = []
    for k in range(n):
        a, b = k * step, min(dur, (k + 1) * step)
        f = chunks_dir / f"c_{k:03d}.mp4"
        files.append(f)
        if f.exists() and f.stat().st_size > 1000:
            print(f"bo'lak {k + 1}/{n} tayyor (keshdan)")
            continue
        tmp = f.with_suffix(".part.mp4")
        cmd = ["node", str(REMOTION / "render.mjs"), "video", "--plan", args.plan, "--media", "media", "--out", str(tmp),
               "--from", f"{a:.4f}", "--to", f"{b:.4f}", "--crf", str(args.crf)]
        if args.concurrency:
            cmd += ["--concurrency", str(args.concurrency)]
        p = subprocess.Popen(cmd, stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True)
        assert p.stdout
        for line in p.stdout:
            if line.startswith("PROGRESS"):
                m = re.search(r"(\d+)%", line)
                pct = (k + (int(m.group(1)) / 100 if m else 0)) / n * 100
                el = time.time() - t0
                eta = el / pct * (100 - pct) if pct > 1 else 0
                print(f"PROGRESS render {pct:.0f}% (bo'lak {k + 1}/{n}) qoldi ~{round(eta)}s", flush=True)
        err = p.stderr.read() if p.stderr else ""
        if p.wait() != 0:
            die(f"bo'lak {k + 1} render bo'lmadi:\n{err[-2000:]}")
        tmp.rename(f)
    lst = chunks_dir / "list.txt"
    lst.write_text("".join(f"file '{f.resolve().as_posix()}'\n" for f in files), encoding="utf-8")
    raw = out / "video_raw.mp4"
    ffmpeg(["-f", "concat", "-safe", "0", "-i", str(lst), "-c", "copy", "-movflags", "+faststart", str(raw)])
    i = info(raw)
    (out / "video_raw.hash").write_text(h)
    print(f"Render tayyor: {raw} — {i['width']}×{i['height']} {i['fps']}fps {i['duration']}s, {round(time.time() - t0)}s ketdi.")
    if abs(i["duration"] - dur) > 0.12:
        print(f"DIQQAT: davomiylik {i['duration']}s ≠ reja {dur}s")
    print("Keyingi qadam: mt sfx → mt mix → mt finish (QC avtomatik).")


# ---------------------------------------------------------------- SFX

SR = 48000


def _synth(kind: str):
    import numpy as np

    rng = np.random.default_rng(7)

    def env(n, a=0.01, r=0.2):
        t = np.arange(n) / SR
        return np.minimum(1, t / a) * np.exp(-np.maximum(0, t - a) / r)

    if kind == "whoosh":
        n = int(0.42 * SR)
        noise = rng.standard_normal(n)
        # Shovqinni pastdan yuqoriga "suradigan" oddiy bir qutbli filtr
        out = np.zeros(n)
        y = 0.0
        for i in range(n):
            a = 0.02 + 0.22 * (i / n) ** 2
            y += a * (noise[i] - y)
            out[i] = y
        out *= np.hanning(n) ** 1.5
        peak = -27
    elif kind == "pop":
        n = int(0.11 * SR)
        t = np.arange(n) / SR
        f = 520 * np.exp(-t * 14) + 180
        out = np.sin(2 * np.pi * np.cumsum(f) / SR) * env(n, 0.002, 0.03)
        peak = -24
    elif kind == "tick":
        n = int(0.035 * SR)
        t = np.arange(n) / SR
        out = np.sin(2 * np.pi * 2100 * t) * env(n, 0.001, 0.008)
        peak = -30
    elif kind == "thud":
        n = int(0.32 * SR)
        t = np.arange(n) / SR
        f = 95 * np.exp(-t * 9) + 48
        out = np.sin(2 * np.pi * np.cumsum(f) / SR) * env(n, 0.004, 0.09)
        peak = -21
    elif kind == "click":
        n = int(0.06 * SR)
        t = np.arange(n) / SR
        out = np.sin(2 * np.pi * 1500 * t) * env(n, 0.0008, 0.006)
        k = int(0.028 * SR)
        out[k:] += 0.7 * np.sin(2 * np.pi * 1150 * t[: n - k]) * env(n - k, 0.0008, 0.007)
        peak = -25
    else:
        raise ValueError(kind)
    out = out / (np.abs(out).max() + 1e-9) * 10 ** (peak / 20)
    return out.astype("float32")


def cmd_sfx(args) -> None:
    """Rejadan SFX ro'yxatini chiqaradi: karta→pop, b-roll→whoosh, qator→tick, natija→thud, obuna→click."""
    import soundfile as sf

    plan = load_plan(args.plan)
    ev: list[tuple[float, str]] = []
    for b in plan.get("broll") or []:
        if not b.get("cut"):
            ev.append((b["start"] - 0.15, "whoosh"))  # cho'qqisi aynan ochilish lahzasiga tushadi
    for c in plan.get("cards") or []:
        t = c.get("type")
        if t in ("act", "media", "formula", "steps", "neon", "brand"):
            ev.append((c["start"] + 0.02, "pop"))
        if t == "steps":
            ev += [(r["at"], "tick") for r in c.get("rows", [])]
            if c.get("result"):
                ev.append((c["result"]["at"], "thud"))
        if t == "cta":
            ev.append((c["start"] + 0.02, "pop"))
            if c.get("subscribeAt") is not None:
                ev.append((c["subscribeAt"], "click"))
            if c.get("likeAt") is not None:
                ev.append((c["likeAt"], "pop"))
    ev.sort()
    out, last = [], -9.0
    for t, k in ev:
        if t - last < 0.12:  # ustma-ust zarbalar yig'ilib qolmasin
            continue
        out.append({"t": round(max(0, t), 3), "kind": k})
        last = t
    d = Path("audio/sfx")
    d.mkdir(parents=True, exist_ok=True)
    for k in ("whoosh", "pop", "tick", "thud", "click"):
        sf.write(d / f"{k}.wav", _synth(k), SR, subtype="PCM_24")
    jdump({"events": out}, "sfx.json")
    kinds = {}
    for e in out:
        kinds[e["kind"]] = kinds.get(e["kind"], 0) + 1
    print(f"SFX: sfx.json ({len(out)} hodisa: {', '.join(f'{k}×{v}' for k, v in kinds.items()) or 'yoq'}). Kerak bo'lsa tahrirlang (t, kind, ixtiyoriy gain dB).")


def cmd_music(args) -> None:
    """Content-ID xavfsiz fon musiqasi: o'zimiz sintez qilamiz (yumshoq pad + yengil ritm)."""
    import numpy as np
    import soundfile as sf

    dur, bpm = float(args.seconds), float(args.bpm)
    n = int(dur * SR)
    t = np.arange(n) / SR
    beat = 60.0 / bpm
    bar = beat * 4
    moods = {
        "iliq": [(57, 60, 64, 69), (53, 57, 60, 65), (48, 55, 60, 64), (55, 59, 62, 67)],      # Am F C G
        "yorqin": [(48, 52, 55, 60), (55, 59, 62, 67), (57, 60, 64, 69), (53, 57, 60, 65)],    # C G Am F
        "sokin": [(50, 53, 57, 62), (46, 50, 53, 58), (53, 57, 60, 65), (48, 52, 55, 60)],     # Dm Bb F C
    }
    chords = moods.get(args.mood, moods["iliq"])
    rng = np.random.default_rng(int(bpm) + len(args.mood))
    left = np.zeros(n)
    right = np.zeros(n)
    for b in range(int(dur / bar) + 1):
        ch = chords[b % len(chords)]
        a0, a1 = int(b * bar * SR), min(n, int((b + 1) * bar * SR) + int(0.4 * SR))
        if a0 >= n:
            break
        tt = t[a0:a1] - b * bar
        env = np.minimum(1, tt / 0.5) * np.minimum(1, np.maximum(0, (bar + 0.4 - tt) / 0.5))
        for j, note in enumerate(ch):
            f = 440 * 2 ** ((note - 69) / 12)
            det = 1 + 0.0025 * (j - 1.5)
            tone = np.sin(2 * np.pi * f * det * tt) + 0.35 * np.sin(2 * np.pi * 2 * f * tt + 0.3 * j) + 0.12 * np.sin(2 * np.pi * 3 * f * det * tt)
            pan = 0.35 + 0.1 * j
            left[a0:a1] += tone * env * (1 - pan) * 0.16
            right[a0:a1] += tone * env * pan * 0.16
        # bas (akkord asosi, bir oktava past)
        fb = 440 * 2 ** ((ch[0] - 12 - 69) / 12)
        bass = np.sin(2 * np.pi * fb * tt) * env * 0.22
        left[a0:a1] += bass
        right[a0:a1] += bass
    if not args.no_beat:
        k = int(0.22 * SR)
        tk = np.arange(k) / SR
        kick = np.sin(2 * np.pi * np.cumsum(110 * np.exp(-tk * 22) + 45) / SR) * np.exp(-tk * 16) * 0.5
        h = int(0.05 * SR)
        hat = rng.standard_normal(h) * np.exp(-np.arange(h) / SR * 90) * 0.06
        hat = np.diff(hat, prepend=0)  # yuqori chastota
        intro = 2 * bar  # dastlabki 2 takt ritmsiz — yumshoq kirish
        nb = int(dur / beat)
        for i in range(nb):
            pos = int(i * beat * SR)
            if i * beat >= intro and i % 2 == 0 and pos + k < n:
                left[pos:pos + k] += kick
                right[pos:pos + k] += kick
            for off in (0.5,):
                hp = int((i + off) * beat * SR)
                if i * beat >= intro and hp + h < n:
                    left[hp:hp + h] += hat * 0.8
                    right[hp:hp + h] += hat
    mix = np.stack([left, right], axis=1)
    fi, fo = int(0.8 * SR), int(min(2.5, dur / 4) * SR)
    mix[:fi] *= np.linspace(0, 1, fi)[:, None]
    mix[-fo:] *= np.linspace(1, 0, fo)[:, None]
    mix = mix / (np.abs(mix).max() + 1e-9) * 0.7
    out = Path(args.out or f"media/music/sintez_{args.mood}_{int(bpm)}.wav")
    out.parent.mkdir(parents=True, exist_ok=True)
    sf.write(out, mix.astype("float32"), SR, subtype="PCM_16")
    beats = [round(i * beat, 3) for i in range(int(dur / beat) + 1)]
    jdump({"file": str(out), "synth": True, "duration": dur, "bpm": bpm, "beats": beats, "downbeats": beats[::4], "energy": []}, out.with_suffix(".beats.json").name)
    print(f"Sintez musiqa: {out} — {dur:.0f}s, {bpm:.0f} BPM, kayfiyat «{args.mood}» (Content ID xavfsiz — o'zimiz yaratdik).")
    print(f"  zarba har {beat:.3f}s (0 dan), takt boshi har {bar:.3f}s. plan.music ga: {{\"src\": \"{out.relative_to('media')}\", \"start\": 0, \"end\": {dur}}}")


# ---------------------------------------------------------------- miks


def loudness(path: str | Path) -> dict:
    p = subprocess.run(["ffmpeg", "-hide_banner", "-nostdin", "-i", str(path), "-af", "ebur128=peak=true", "-f", "null", "-"], capture_output=True, text=True)
    tail = p.stderr[p.stderr.rfind("Summary:") :]
    i = re.search(r"I:\s+(-?[\d.]+) LUFS", tail)
    tp = re.search(r"Peak:\s+(-?[\d.]+) dBFS", tail)
    lra = re.search(r"LRA:\s+(-?[\d.]+) LU", tail)
    return {"I": float(i.group(1)) if i else -99.0, "TP": float(tp.group(1)) if tp else 0.0, "LRA": float(lra.group(1)) if lra else 0.0}


def cmd_mix(args) -> None:
    """Ovoz: faqat gain + shaffof limiter (−16 LUFS, TP ≤ −1). SFX subtil. Musiqa ovoz ostida avtomatik pasayadi."""
    plan = load_plan(args.plan)
    dur = float(plan["duration"])
    voice = "audio/voice.wav"
    if not Path(voice).exists():
        die("audio/voice.wav yo'q — `mt prep`")
    Path("out").mkdir(exist_ok=True)
    m = loudness(voice)
    silent = m["I"] < -60
    gain = 0.0 if silent else args.lufs - m["I"]
    sfx = jload("sfx.json")["events"] if Path("sfx.json").exists() else []
    music = plan.get("music") or []
    inputs = ["-i", voice]
    parts = [f"[0:a]aresample={SR},aformat=channel_layouts=stereo,volume={gain:.2f}dB,asplit=2[voice][key]"]
    mix_labels = ["[voice]"]
    idx = 1
    for e in sfx:
        f = Path("audio/sfx") / f"{e['kind']}.wav"
        if not f.exists():
            continue
        inputs += ["-i", str(f)]
        ms = int(e["t"] * 1000)
        parts.append(f"[{idx}:a]aformat=channel_layouts=stereo,volume={float(e.get('gain', 0)):.1f}dB,adelay={ms}|{ms}[s{idx}]")
        mix_labels.append(f"[s{idx}]")
        idx += 1
    mus_labels = []
    for k, t in enumerate(music):
        f = Path("media", t["src"])
        if not f.exists():
            die(f"musiqa topilmadi: media/{t['src']}")
        a, b = float(t.get("start", 0)), float(t.get("end", dur))
        seg = max(0.1, b - a)
        ss = float(t.get("srcStart", 0))
        ml = loudness(f)
        # Trek avval −16 LUFS ga keltiriladi. Nutq ostida `level` (standart −22 dB), nutqsiz joyda ~10 dB balandroq
        # (sidechain o'zi ko'taradi); nutqsiz videoda musiqa to'liq balandlikda.
        level = float(t.get("level", -22))
        g = (args.lufs - ml["I"]) + (0.0 if silent else level + 10)
        fi, fo = float(t.get("fadeIn", 0.4)), float(t.get("fadeOut", 1.2))
        ms = int(a * 1000)
        inputs += ["-ss", f"{ss}", "-t", f"{seg}", "-i", str(f)]
        chain = (f"[{idx}:a]aresample={SR},aformat=channel_layouts=stereo,volume={g:.2f}dB,"
                 f"afade=t=in:d={fi},afade=t=out:st={max(0, seg - fo):.3f}:d={fo},adelay={ms}|{ms},apad=whole_dur={dur}")
        # Yakuniy montaj kabi joylarda musiqani ko'tarish: boost=[{start,end,db}] (0.6 s da silliq)
        for bz in t.get("boost") or []:
            k_lin = 10 ** (float(bz.get("db", 5)) / 20)
            bs, be = float(bz["start"]), float(bz["end"])
            chain += f",volume='1+({k_lin:.4f}-1)*clip((t-{bs})/0.6,0,1)*clip(({be}-t)/0.6,0,1)':eval=frame"
        parts.append(chain + f"[m{k}]")
        mus_labels.append(f"[m{k}]")
        idx += 1
    if mus_labels:
        if len(mus_labels) > 1:
            parts.append(f"{''.join(mus_labels)}amix=inputs={len(mus_labels)}:normalize=0[mus]")
        else:
            parts.append(f"{mus_labels[0]}anull[mus]")
        if not silent and music[0].get("duck", True):
            # Ovoz kelganda musiqa ~10 dB pasayadi (6:1, 30/350 ms), pauzada/montajda qaytib ko'tariladi
            parts.append("[mus][key]sidechaincompress=threshold=0.03:ratio=6:attack=30:release=350:makeup=1[musd]")
            mix_labels.append("[musd]")
        else:
            parts.append("[key]anullsink")
            mix_labels.append("[mus]")
    else:
        parts.append("[key]anullsink")
    fade = float(plan.get("fadeOut") or 0)
    tail = f",afade=t=out:st={max(0, dur - fade):.3f}:d={fade}" if fade > 0 else ""
    limit_db = -1.6
    final = Path("out/audio.wav")
    res = {}
    for attempt in range(4):
        lim = 10 ** (limit_db / 20)
        chain = parts + [
            f"{''.join(mix_labels)}amix=inputs={len(mix_labels)}:normalize=0:duration=first,"
            f"aresample=192000,alimiter=limit={lim:.4f}:attack=3:release=60:level=false:asc=1,aresample={SR},apad=whole_dur={dur},atrim=end={dur}{tail}[out]"
        ]
        ffmpeg([*inputs, "-filter_complex", ";".join(chain), "-map", "[out]", "-c:a", "pcm_s24le", "-ar", str(SR), str(final)])
        res = loudness(final)
        if res["TP"] <= -1.2:
            break
        limit_db -= res["TP"] + 1.3
    jdump({"voice_in": m, "gain_db": round(gain, 2), "mix": res, "sfx": len(sfx), "music": len(music)}, "out/audio.json")
    print(f"Miks: {final} — ovoz {m['I']} → {args.lufs} LUFS (gain {gain:+.1f} dB), yakuniy I={res['I']} LUFS, TP={res['TP']} dBTP, SFX {len(sfx)}, musiqa {len(music)} trek")
    if silent and not music:
        print("DIQQAT: ovoz ham, musiqa ham yo'q — video jim chiqadi.")
    if not silent and abs(res["I"] - args.lufs) > 1.5 and not music:
        print("DIQQAT: yakuniy balandlik maqsaddan uzoq — limiter ko'p ishlagan bo'lishi mumkin.")


# ---------------------------------------------------------------- yakun + QC


def _next_version(stem: str) -> int:
    n = 1
    while list(Path("out").glob(f"{stem}_v{n}_*.mp4")):
        n += 1
    return n


def cmd_finish(args) -> None:
    raw = Path("out/video_raw.mp4")
    audio = Path("out/audio.wav")
    if not raw.exists() or not audio.exists():
        die("out/video_raw.mp4 yoki out/audio.wav yo'q — avval `mt render` va `mt mix`")
    plan = load_plan(args.plan)
    hfile = Path("out/video_raw.hash")
    if hfile.exists() and hfile.read_text().strip() != plan_hash(plan) and not args.force:
        die("plan.json renderdan keyin o'zgargan — qayta `mt render` qiling (yoki --force)")
    stem = re.sub(r"[^\w-]+", "_", args.name).strip("_") or "reels"
    v = _next_version(stem)
    i = info(raw)
    tags = ["-color_primaries", "bt709", "-color_trc", "bt709", "-colorspace", "bt709"]
    outs = []
    uhd = i["width"] > 1080
    if uhd:
        master = Path("out") / f"{stem}_v{v}_master4k.mp4"
        ffmpeg(["-i", str(raw), "-i", str(audio), "-map", "0:v", "-map", "1:a", "-c:v", "copy",
                "-bsf:v", "h264_metadata=colour_primaries=1:transfer_characteristics=1:matrix_coefficients=1",
                "-c:a", "aac", "-b:a", "320k", "-ar", "48000", *tags, "-movflags", "+faststart", "-shortest", str(master)])
        outs.append(master)
    ig = Path("out") / f"{stem}_v{v}_1080.mp4"
    vf = ["-vf", "scale=1080:1920:flags=lanczos"] if uhd else []
    ffmpeg(["-i", str(raw), "-i", str(audio), "-map", "0:v", "-map", "1:a", *vf,
            "-c:v", "libx264", "-preset", "slow", "-crf", "17", "-maxrate", "20M", "-bufsize", "40M",
            "-profile:v", "high", "-level", "4.2", "-pix_fmt", "yuv420p", "-r", str(plan["fps"]), "-g", str(int(plan["fps"]) * 2),
            *tags, "-c:a", "aac", "-b:a", "320k", "-ar", "48000", "-movflags", "+faststart", "-shortest", str(ig)])
    outs.append(ig)
    print(f"Yakuniy fayllar (v{v}):")
    ok_all = True
    for f in outs:
        res = run_qc(str(f), plan)
        ok_all &= res["ok"]
        print(f"  {f} — {'✅ QC o`tdi' if res['ok'] else '❌ QC XATO'}")
        for line in res["lines"]:
            print("     " + line)
    if not ok_all:
        print("❌ QC o'tmagan fayl yuborilmaydi — sababini tuzating.")
        raise SystemExit(1)
    print("Endi yakuniy videodan bir necha kadrni ko'zdan kechiring (mt frames FILE T…), so'ng `deliver` bilan yuboring.")


def run_qc(path: str, plan: dict | None = None) -> dict:
    i = info(path)
    lines, ok = [], True

    def check(cond: bool, good: str, bad: str, fatal: bool = True):
        nonlocal ok
        lines.append(("✅ " if cond else ("❌ " if fatal else "⚠️  ")) + (good if cond else bad))
        if not cond and fatal:
            ok = False

    is_ig = i.get("width") == 1080
    check((i.get("width"), i.get("height")) in ((1080, 1920), (2160, 3840)), f"o'lcham {i.get('width')}×{i.get('height')}", f"o'lcham {i.get('width')}×{i.get('height')} (1080×1920 yoki 2160×3840 kutilgan)")
    check(abs(i.get("fps", 0) - i.get("r_fps", 0)) < 0.01 and i.get("fps", 0) in (24, 25, 30, 50, 60), f"fps {i.get('fps')} (doimiy)", f"fps {i.get('fps')}/{i.get('r_fps')} (o'zgaruvchan yoki nostandart)")
    check(i.get("vcodec") == "h264" and i.get("pix_fmt") == "yuv420p", f"H.264 {i.get('profile')} L{(i.get('level') or 0) / 10:.1f} yuv420p", f"kodek {i.get('vcodec')} {i.get('pix_fmt')}")
    if is_ig:
        check(i.get("bitrate_mbps", 99) <= 25.5, f"bitreyt {i.get('bitrate_mbps')} Mbit/s (≤25)", f"bitreyt {i.get('bitrate_mbps')} Mbit/s > 25 (Instagram chegarasi)")
        check((i.get("profile") or "").startswith("High") and (i.get("level") or 99) <= 42, "High@≤4.2", f"profil/daraja {i.get('profile')}@{i.get('level')}")
    check(i.get("color_space") == "bt709" and i.get("color_transfer") == "bt709", "BT.709 teglari", f"rang teglari {i.get('color_space')}/{i.get('color_transfer')}/{i.get('color_primaries')}")
    check(i.get("acodec") == "aac" and i.get("a_rate") == 48000 and i.get("a_bitrate_kbps", 0) >= 120, f"AAC {i.get('a_bitrate_kbps')}k 48 kHz", f"ovoz {i.get('acodec')} {i.get('a_bitrate_kbps')}k {i.get('a_rate')}")
    if plan:
        check(abs(i["duration"] - float(plan["duration"])) < 0.15, f"davomiylik {i['duration']}s", f"davomiylik {i['duration']}s ≠ reja {plan['duration']}s")
    p = subprocess.run(["ffmpeg", "-hide_banner", "-nostdin", "-i", path, "-vf", "scale=270:-2,blackdetect=d=0.25:pix_th=0.06,freezedetect=n=-55dB:d=2.5", "-an", "-f", "null", "-"], capture_output=True, text=True)
    blacks = re.findall(r"black_start:([\d.]+) black_end:([\d.]+)", p.stderr)
    freezes = re.findall(r"freeze_start: ([\d.]+)", p.stderr)
    check(not blacks, "qora kadr yo'q", "qora kadr: " + ", ".join(f"{tc(float(a))}–{tc(float(b))}" for a, b in blacks[:5]))
    check(not freezes, "qotgan kadr yo'q", "qotgan tasvir (≥2.5s): " + ", ".join(tc(float(f)) for f in freezes[:5]) + " — rasm/harakatsiz joy bo'lsa normal", fatal=False)
    ld = loudness(path)
    has_music = bool(plan and plan.get("music"))
    lo, hi = (-17.5, -13.0) if has_music else (-17.5, -14.5)
    if ld["I"] > -60:
        check(lo <= ld["I"] <= hi, f"balandlik {ld['I']} LUFS", f"balandlik {ld['I']} LUFS (maqsad −16)")
    else:
        lines.append("⚠️  ovoz jim (nutqsiz video bo'lsa normal)")
    check(ld["TP"] <= -0.95, f"haqiqiy cho'qqi {ld['TP']} dBTP (≤ −1)", f"haqiqiy cho'qqi {ld['TP']} dBTP > −1")
    res = {"file": path, "ok": ok, "lines": lines, "info": i, "loudness": ld}
    jdump(res, path + ".qc.json")
    return res


def cmd_qc(args) -> None:
    plan = jload(args.plan) if Path(args.plan).exists() else None
    bad = False
    for f in args.files:
        res = run_qc(f, plan)
        print(f"{f}: {'✅ QC o`tdi' if res['ok'] else '❌ QC XATO'}")
        for line in res["lines"]:
            print("   " + line)
        bad |= not res["ok"]
    if bad:
        raise SystemExit(1)


def cmd_frames(args) -> None:
    """Istalgan video fayldan (masalan yakuniy) kadrlar — yakuniy ko'zdan kechirish uchun."""
    from .view import make_sheets

    out = Path(args.out or "kadrlar/yakuniy")
    out.mkdir(parents=True, exist_ok=True)
    i = info(args.file)
    times = [float(t) for t in args.times] if args.times else [i["duration"] * (k + 0.5) / 8 for k in range(8)]
    files = []
    for t in times:
        f = out / f"f_{t:07.2f}.jpg".replace(".", "_", 1)
        ffmpeg(["-ss", f"{t}", "-i", args.file, "-frames:v", "1", "-vf", "scale=540:-2", "-q:v", "3", str(f)])
        files.append((t, str(f)))
    sheets = make_sheets(files, out, "varaq")
    print("Kadrlar: " + " ".join(f for _, f in files))
    print("Varaq: " + " ".join(sheets))
