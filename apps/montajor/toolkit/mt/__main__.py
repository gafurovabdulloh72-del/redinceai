"""mt — montajor asboblari. `mt -h` yoki `mt <buyruq> -h`."""
from __future__ import annotations

import argparse


def main() -> None:
    ap = argparse.ArgumentParser(prog="mt", description="Montajor asboblari (joriy papka = loyiha papkasi)")
    sub = ap.add_subparsers(dest="cmd", required=True)

    def add(name, help_):
        return sub.add_parser(name, help=help_)

    p = add("probe", "fayl(lar) haqida ma'lumot")
    p.add_argument("files", nargs="+")

    p = add("sheet", "kontakt-varaq (1 fps)")
    p.add_argument("file")
    p.add_argument("--step", type=float)
    p.add_argument("--out")

    p = add("prep", "spiker videosidan plate + ovoz")
    p.add_argument("file")
    p.add_argument("--fps", default="auto")
    p.add_argument("--uhd", action="store_true", help="manba 4K bo'lsa 2160×3840 master")
    p.add_argument("--keep", help='saqlanadigan bo\'laklar: "0-12.4,gap:6,15.1-40"')
    p.add_argument("--crop-x", type=float, default=0.5, dest="crop_x")
    p.add_argument("--crop-y", type=float, default=0.5, dest="crop_y")

    p = add("blank", "spikersiz loyiha (faqat b-roll + musiqa / diktor audio)")
    p.add_argument("--seconds", type=float)
    p.add_argument("--voice")
    p.add_argument("--tail", type=float, default=0.0)
    p.add_argument("--fps", default="30")

    p = add("broll", "b-roll fayllarini tayyorlash")
    p.add_argument("files", nargs="+")

    p = add("shots", "xom kliplardan eng yaxshi bo'laklar")
    p.add_argument("files", nargs="+")
    p.add_argument("--len", type=float, default=2.0)
    p.add_argument("--top", type=int, default=3)
    p.add_argument("--out")

    p = add("beats", "musiqa ritmi (BPM, zarbalar)")
    p.add_argument("file")
    p.add_argument("--out")

    p = add("transcribe", "transkript (Whisper)")
    p.add_argument("file", nargs="?")
    p.add_argument("--prompt")
    p.add_argument("--lang", default="uz")
    p.add_argument("--model")
    p.add_argument("--out")
    p.add_argument("--no-vad", action="store_true", dest="no_vad")

    p = add("listen", "ixtiyoriy: Gemini bilan aniq matn")
    p.add_argument("file", nargs="?")
    p.add_argument("--start", type=float)
    p.add_argument("--end", type=float)
    p.add_argument("--prompt")

    p = add("silence", "jimlik oraliqlari")
    p.add_argument("file", nargs="?")
    p.add_argument("--min", type=float, default=0.6)
    p.add_argument("--noise", type=float, default=-34)

    p = add("face", "yuz zonasi (zones.json)")
    p.add_argument("file", nargs="?")
    p.add_argument("--fps", type=int, default=15)

    p = add("zone", "oraliq uchun xavfsiz karta joyi")
    p.add_argument("start", type=float)
    p.add_argument("end", type=float)
    p.add_argument("--plan", default="plan.json")

    p = add("avatar", "CTA avatari")
    p.add_argument("--t", type=float, required=True)
    p.add_argument("--out")

    p = add("plan-init", "plan.json qolipi")
    p.add_argument("--plan", default="plan.json")
    p.add_argument("--brand")
    p.add_argument("--handle")
    p.add_argument("--force", action="store_true")

    p = add("captions", "KARAOKE subtitr (transkriptdan)")
    p.add_argument("--plan", default="plan.json")
    p.add_argument("--chars", type=int, default=28)
    p.add_argument("--words", type=int, default=5)
    p.add_argument("--start", type=float)
    p.add_argument("--end", type=float)

    p = add("capcolor", "subtitr rangini fonga moslash")
    p.add_argument("--plan", default="plan.json")

    p = add("check", "qoidalar tekshiruvi")
    p.add_argument("plan", nargs="?", default="plan.json")

    p = add("stills", "rejadan kadrlar")
    p.add_argument("times", nargs="*")
    p.add_argument("--plan", default="plan.json")
    p.add_argument("--auto", action="store_true")
    p.add_argument("--scale", type=float, default=0.5)
    p.add_argument("--out")

    p = add("render", "render (bo'laklab)")
    p.add_argument("--plan", default="plan.json")
    p.add_argument("--chunk", type=float, default=12)
    p.add_argument("--crf", type=int, default=14)
    p.add_argument("--concurrency", type=int)
    p.add_argument("--force", action="store_true")

    p = add("sfx", "SFX ro'yxati")
    p.add_argument("--plan", default="plan.json")

    p = add("music", "Content-ID xavfsiz fon musiqasini sintez qilish")
    p.add_argument("--seconds", type=float, required=True)
    p.add_argument("--bpm", type=float, default=96)
    p.add_argument("--mood", default="iliq", choices=["iliq", "yorqin", "sokin"])
    p.add_argument("--no-beat", action="store_true", dest="no_beat")
    p.add_argument("--out")

    p = add("mix", "ovoz miksi")
    p.add_argument("--plan", default="plan.json")
    p.add_argument("--lufs", type=float, default=-16.0)

    p = add("finish", "yakuniy fayllar + QC")
    p.add_argument("--plan", default="plan.json")
    p.add_argument("--name", default="reels")
    p.add_argument("--force", action="store_true")

    p = add("qc", "sifat nazorati")
    p.add_argument("files", nargs="+")
    p.add_argument("--plan", default="plan.json")

    p = add("frames", "video fayldan kadrlar")
    p.add_argument("file")
    p.add_argument("times", nargs="*")
    p.add_argument("--out")

    a = ap.parse_args()
    from . import face, media, plan, prep, render, speech, view

    table = {
        "probe": prep.cmd_probe, "sheet": prep.cmd_sheet, "prep": prep.cmd_prep, "blank": prep.cmd_blank, "broll": prep.cmd_broll,
        "avatar": prep.cmd_avatar, "shots": media.cmd_shots, "beats": media.cmd_beats, "transcribe": speech.cmd_transcribe,
        "listen": media.cmd_listen, "silence": speech.cmd_silence, "face": face.cmd_face, "zone": face.cmd_zone,
        "plan-init": plan.cmd_plan_init, "captions": media.cmd_captions, "capcolor": media.cmd_capcolor, "check": plan.cmd_check,
        "stills": view.cmd_stills, "render": render.cmd_render, "sfx": render.cmd_sfx, "music": render.cmd_music, "mix": render.cmd_mix,
        "finish": render.cmd_finish, "qc": render.cmd_qc, "frames": render.cmd_frames,
    }
    table[a.cmd](a)


if __name__ == "__main__":
    main()
