"""Transkript: faster-whisper (so'z darajasidagi vaqtlar bilan)."""
from __future__ import annotations

import os
import subprocess
import time
from pathlib import Path

from .common import die, jdump, tc


def cmd_transcribe(args) -> None:
    src = args.file or "audio/voice16k.wav"
    if not Path(src).exists():
        die(f"{src} topilmadi — avval `mt prep`")
    from faster_whisper import WhisperModel

    import numpy as np

    name = args.model or os.environ.get("MONTAJOR_WHISPER_MODEL", "large-v3-turbo")
    t0 = time.time()
    # Ovozni o'zimiz dekod qilamiz (16 kHz mono float32) — PyAV versiyasiga bog'liq bo'lmaydi.
    raw = subprocess.run(["ffmpeg", "-nostdin", "-loglevel", "error", "-i", src, "-ac", "1", "-ar", "16000", "-f", "f32le", "-"], capture_output=True)
    if raw.returncode != 0:
        die("ovozni o'qib bo'lmadi: " + raw.stderr.decode()[-400:])
    audio = np.frombuffer(raw.stdout, dtype=np.float32)
    model = WhisperModel(name, device="cpu", compute_type="int8", cpu_threads=os.cpu_count() or 4)
    segments, meta = model.transcribe(
        audio,
        language=None if args.lang == "auto" else args.lang,
        initial_prompt=args.prompt or None,
        word_timestamps=True,
        vad_filter=not args.no_vad,
        vad_parameters={"min_silence_duration_ms": 400, "threshold": 0.35},
        beam_size=5,
        condition_on_previous_text=False,
    )
    out = []
    lines = []
    for k, s in enumerate(segments):
        words = [
            {"w": w.word.strip(), "start": round(w.start, 2), "end": round(w.end, 2), "p": round(w.probability, 2)}
            for w in (s.words or [])
        ]
        out.append({"id": k, "start": round(s.start, 2), "end": round(s.end, 2), "text": s.text.strip(), "words": words})
        # Ishonch past so'zlar (?) bilan belgilanadi — ekranga chiqarilmaydi.
        shown = " ".join(f"{w['w']}(?)" if w["p"] < 0.45 else w["w"] for w in words) or s.text.strip()
        lines.append(f"[{tc(s.start)}–{tc(s.end)}] {shown}")
    dst = Path(args.out or "transcript.json")
    jdump({"model": name, "language": meta.language, "duration": round(meta.duration, 2), "segments": out}, dst)
    dst.with_suffix(".txt").write_text("\n".join(lines) + "\n", encoding="utf-8")
    words_txt = dst.with_name(dst.stem + "_words.txt")
    words_txt.write_text(
        "\n".join(f"{w['start']:7.2f} {w['end']:7.2f} {w['p']:.2f} {w['w']}" for s in out for w in s["words"]) + "\n", encoding="utf-8"
    )
    print(f"Transkript: {dst} ({len(out)} bo'lak, til={meta.language}, {round(time.time() - t0)}s, model={name})")
    print(f"  o'qish uchun: {dst.with_suffix('.txt')} · so'zma-so'z vaqtlar: {words_txt}")
    spoken = sum(s["end"] - s["start"] for s in out)
    if not args.no_vad and meta.duration > 8 and spoken < 0.35 * meta.duration:
        print(f"DIQQAT: nutq faqat {spoken:.0f}s/{meta.duration:.0f}s topildi — fon musiqasi/shovqin bo'lsa `mt transcribe --no-vad` bilan qayta urinib ko'ring.")
    print("ESLATMA: Whisper o'zbekchani ko'pincha turkcha imloda yozadi — matnni o'zbek imlosiga tiklang; (?) belgili so'zlar noaniq.")
    print("\n".join(lines[:80]))
    if len(lines) > 80:
        print(f"… yana {len(lines) - 80} qator ({dst.with_suffix('.txt')} da)")


def cmd_silence(args) -> None:
    """Jimlik oraliqlari (ortiqcha pauzalarni kesish uchun)."""
    import re
    import subprocess

    src = args.file or "audio/voice.wav"
    p = subprocess.run(
        ["ffmpeg", "-hide_banner", "-nostdin", "-i", src, "-af", f"silencedetect=noise={args.noise}dB:d={args.min}", "-f", "null", "-"],
        capture_output=True,
        text=True,
    )
    starts = [float(x) for x in re.findall(r"silence_start: ([\d.]+)", p.stderr)]
    ends = [(float(a), float(b)) for a, b in re.findall(r"silence_end: ([\d.]+) \| silence_duration: ([\d.]+)", p.stderr)]
    if not starts:
        print(f"{args.min}s dan uzun jimlik topilmadi.")
        return
    print(f"Jimliklar (≥{args.min}s, {args.noise} dB):")
    for s, (e, d) in zip(starts, ends):
        print(f"  {tc(s)} – {tc(e)}  ({d:.2f}s)   [{s:.2f}–{e:.2f}]")
