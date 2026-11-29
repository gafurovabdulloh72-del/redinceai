"""To'liq sinov: soxta Telegram + soxta Claude + HAQIQIY montaj asboblari.

Ishga tushirish:  .venv/bin/python tests/e2e.py            (≈2–3 daqiqa; ffmpeg, node, Chromium kerak)
Tekshiradi: egasini belgilash, begonani rad etish, fayl qabul qilish (o'z Bot API rejimi), agent tsikli (oqim, asboblar, rasm ko'rish,
savol-javob tugmasi, holat xabarlari), QC siz yetkazishni rad etish, yakuniy videoni yuborish, qoidani eslab qolish,
fikr-mulohaza bilan davom etish, API rad etganda ixtiyoriy imkoniyatni o'chirib davom etish.
"""
from __future__ import annotations

import asyncio
import json
import os
import shutil
import subprocess
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
APP = HERE.parent
sys.path.insert(0, str(APP))
TMP = HERE / "_tmp"
OWNER = 777001


def make_speaker(dst: Path) -> None:
    """6 s lik sun'iy "spiker" video: rangli fon + ovoz o'rnida ton."""
    subprocess.run([
        "ffmpeg", "-hide_banner", "-loglevel", "error", "-y",
        "-f", "lavfi", "-i", "gradients=s=1080x1920:c0=0x33465c:c1=0x9fb3c8:d=6:r=30:speed=0.01",
        "-f", "lavfi", "-i", "sine=frequency=220:duration=6",
        "-c:v", "libx264", "-crf", "20", "-preset", "veryfast", "-c:a", "aac", "-shortest", str(dst)], check=True)


PLAN_PY = r'''
import json
p = json.load(open("plan.json"))
p["cards"] = [{"id": "hook", "type": "act", "start": 0.8, "end": 3.2, "top": 1110, "kicker": "Sinov", "big": "ishladi", "accent": ["ishladi"]},
              {"id": "yakun", "type": "brand", "start": 3.6, "end": 5.9, "top": 1000, "title": "Sinov Brend", "label": "Buyurtma uchun", "phone": "+998 90 000 00 00"}]
p["fadeOut"] = 0.4
json.dump(p, open("plan.json", "w"), ensure_ascii=False, indent=2)
'''

SCENARIO = [
    # 0: fikrlash bloki + savol
    [{"type": "thinking"}, {"type": "tool_use", "name": "ask_user", "input": {"question": "Brend nomi qanday?", "options": ["Sinov Brend", "Boshqa"]}}],
    # 1: holat + tayyorlov (parallel ikki asbob)
    [{"type": "tool_use", "name": "send_progress", "input": {"text": "Boshladim: tayyorlov ~1 daqiqa."}},
     {"type": "tool_use", "name": "bash", "input": {"command": "mt probe kirish/*.mp4 && mt prep kirish/spiker.mp4 && mt plan-init --brand 'Sinov Brend' && echo MUHIT=${ANTHROPIC_API_KEY:-yoq}/${MONTAJOR_BOT_TOKEN:-yoq}"}}],
    # 2: reja (muharrir + bash)
    [{"type": "tool_use", "name": "str_replace_based_edit_tool", "input": {"command": "create", "path": "reja.py", "file_text": PLAN_PY}},
     {"type": "tool_use", "name": "bash", "input": {"command": "python3 reja.py && mt check && mt stills 2.0 4.8 && mt face > yuz.log 2>&1 && echo YUZ_OK "
                                                                 "&& MONTAJOR_WHISPER_MODEL=tiny mt transcribe > nutq.log 2>&1 && echo NUTQ_OK; tail -n 3 yuz.log; tail -n 3 nutq.log"}}],
    # 3: kadrni ko'rish + loyihadan tashqariga yozishga urinish (rad etilishi kerak)
    [{"type": "tool_use", "name": "view_images", "input": {"paths": ["kadrlar/varaq_01.jpg"]}},
     {"type": "tool_use", "name": "str_replace_based_edit_tool", "input": {"command": "create", "path": "../../tashqari.txt", "file_text": "x"}}],
    # 4: QC siz yetkazishga urinish (rad etilishi kerak)
    [{"type": "tool_use", "name": "deliver", "input": {"video": "media/plate.mp4", "ig_caption": "x"}}],
    # 5: render → yakun
    [{"type": "tool_use", "name": "bash", "input": {"command": "mt render --chunk 3 && mt sfx && mt mix && mt finish --name sinov"}}],
    # 6: yetkazish + qoida
    [{"type": "tool_use", "name": "deliver", "input": {"video": "out/sinov_v1_1080.mp4", "ig_caption": "Sinov videosi. #sinov"}},
     {"type": "tool_use", "name": "remember", "input": {"kind": "qoida", "text": "Sinov qoidasi: matnlar tepada bo'lsin"}}],
    # 7: yakuniy javob
    [{"type": "text", "text": "Video tayyor: out/sinov_v1_1080.mp4. Yuz zonasi va QC tekshirildi."}],
    # 8: fikr-mulohazadan keyin
    [{"type": "text", "text": "Tushundim, tuzatdim (sinov)."}],
]


async def wait_for(cond, timeout: float, what: str) -> None:
    for _ in range(int(timeout / 0.2)):
        if cond():
            return
        await asyncio.sleep(0.2)
    raise AssertionError(f"kutildi, lekin bo'lmadi: {what}")


async def main() -> None:
    from tests.fakes import FakeClaude, FakeTelegram, serve

    shutil.rmtree(TMP, ignore_errors=True)
    TMP.mkdir(parents=True)
    speaker = TMP / "spiker.mp4"
    make_speaker(speaker)

    claude = FakeClaude(SCENARIO)
    claude.reject_once = "fallbacks"  # birinchi so'rov 400 oladi → agent imkoniyatni o'chirib davom etishi kerak
    tg = FakeTelegram(TMP)
    r1, claude_url = await serve(claude.app())
    r2, tg_url = await serve(tg.app())

    os.environ.update(MONTAJOR_BOT_TOKEN="123:TEST", TELEGRAM_API_BASE=tg_url, MONTAJOR_DATA=str(TMP / "data"),
                      MONTAJOR_ANTHROPIC_BASE_URL=claude_url, ANTHROPIC_API_KEY="sk-ant-sinov", MONTAJOR_OWNER_ID="",
                      MONTAJOR_PYTHON=sys.executable, NO_PROXY="127.0.0.1,localhost", no_proxy="127.0.0.1,localhost")
    from montajor.bot import Bot
    from montajor.config import Config

    cfg = Config()
    assert cfg.local_api, "soxta server o'z Bot API rejimi sifatida ko'rinishi kerak"
    bot = Bot(cfg)
    task = asyncio.create_task(bot.run())
    ok: list[str] = []
    try:
        # 1) egasini belgilash va begonani rad etish
        tg.push_text(OWNER, "/start")
        await wait_for(lambda: any("egasi sifatida" in t for t in tg.texts()), 10, "egasi belgilanishi")
        tg.push_text(999, "salom")
        await wait_for(lambda: any(m.get("chat_id") == 999 and "shaxsiy bot" in m["text"] for m in tg.sent), 10, "begonaga rad javobi")
        ok.append("egasi belgilandi, begona rad etildi")

        # 2) fayl + ko'rsatma → qoralama
        tg.push_file(OWNER, speaker, "document", caption="Sinov uchun montaj qil")
        await wait_for(lambda: any("Qabul qilindi" in t for t in tg.texts()), 20, "qoralama xabari")
        ok.append("fayl qabul qilindi (o'z Bot API yo'li orqali)")

        # 3) boshlash → agent savol beradi → tugma bilan javob
        tg.push_callback(OWNER, "go")
        await wait_for(lambda: any("Brend nomi" in t for t in tg.texts()), 30, "agent savoli")
        tg.push_callback(OWNER, "ans:0")
        await wait_for(lambda: any("Boshladim" in t for t in tg.texts()), 30, "holat xabari")
        ok.append("savol-javob va holat xabari ishladi; API 400 dan keyin davom etdi")

        # 4) yakun
        await wait_for(lambda: any("Video tayyor" in t for t in tg.texts()), 600, "yakuniy javob")
        video = [f for f in tg.files_out if f["method"] == "sendVideo"]
        assert len(video) == 1 and video[0]["path"].stat().st_size > 50_000, "yakuniy video yuborilmadi"
        assert any("Instagram uchun matn" in t for t in tg.texts()), "IG caption yuborilmadi"
        ok.append(f"yakuniy video yuborildi ({video[0]['path'].stat().st_size // 1024} KB)")

        # 5) so'rovlar tuzilishi va himoyalar
        assert not claude.errors, f"so'rov tuzilishi xatolari: {claude.errors[:5]}"
        first, later = claude.requests[0], claude.requests[-1]
        assert "fallbacks" in first and "fallbacks" not in later, "400 dan keyin fallbacks o'chirilmadi"
        assert "context_management" in later and later.get("cache_control"), "compaction/kesh sozlamasi yo'qolgan"
        assert later["output_config"]["effort"] == "high" and later["thinking"] == {"type": "adaptive"}

        def results(n: int) -> list[dict]:
            # n-chi assistent navbatidan keyingi user xabari
            msgs = claude.requests[-1]["messages"]
            idx = [i for i, m in enumerate(msgs) if m["role"] == "assistant"][n]
            return [b for b in msgs[idx + 1]["content"] if b.get("type") == "tool_result"]

        bash1 = results(1)[1]
        assert "MUHIT=yoq/yoq" in json.dumps(bash1["content"], ensure_ascii=False), "maxfiy kalitlar buyruq muhitiga o'tib ketgan!"
        step2 = json.dumps(results(2)[1]["content"], ensure_ascii=False)
        assert "YUZ_OK" in step2, "yuz aniqlash (MediaPipe) ishlamadi: " + step2[-600:]
        assert "NUTQ_OK" in step2, "transkript (Whisper) ishlamadi: " + step2[-600:]
        img = results(3)[0]
        assert any(b.get("type") == "image" for b in img["content"]), "rasm agentga yetib bormadi"
        assert results(3)[1].get("is_error") and not (TMP / "data" / "tashqari.txt").exists(), "loyihadan tashqariga yozish to'silmadi"
        assert results(4)[0].get("is_error") and "QC" in results(4)[0]["content"], "QC siz yetkazish rad etilmadi"
        think = [b for m in claude.requests[-1]["messages"] if m["role"] == "assistant" for b in m["content"] if b.get("type") == "thinking"]
        assert think and think[0]["signature"] == "imzo-123", "thinking bloki o'zgarishsiz qaytmadi"
        ok.append("so'rov tuzilishi to'g'ri; kalitlar yashirin; yo'l himoyasi va QC darvozasi ishladi; yuz aniqlash va transkript yuklandi")

        # 6) qoida xotiraga yozildi va keyingi so'rovda yuklandi
        rules = (cfg.bilim_dir / "qoidalar.md").read_text(encoding="utf-8")
        assert "matnlar tepada" in rules

        # 7) fikr-mulohaza → o'sha suhbat davom etadi
        tg.push_text(OWNER, "matn pastda qolibdi")
        await wait_for(lambda: any("tuzatdim" in t for t in tg.texts()), 60, "fikr-mulohazaga javob")
        last = claude.requests[-1]
        job_reqs = [r for r in claude.requests if "Yangi loyiha" in json.dumps(r["messages"][0], ensure_ascii=False)]
        assert len({json.dumps(r["system"], sort_keys=True) for r in job_reqs}) == 1, "system suhbat davomida o'zgargan (fikrlash bloklari yaroqsiz bo'ladi)"
        assert len({json.dumps(r["tools"], sort_keys=True) for r in job_reqs[1:]}) == 1, "tools suhbat davomida o'zgargan"
        assert "matn pastda qolibdi" in json.dumps(last["messages"][-1], ensure_ascii=False)
        assert sum(1 for m in last["messages"] if m["role"] == "assistant") == 8, "suhbat tarixi saqlanmagan"
        ok.append("qoida eslab qolindi; fikr-mulohaza o'sha suhbatda davom etdi")

        # 8) buyruqlar
        tg.push_text(OWNER, "/xarajat")
        await wait_for(lambda: any("taxminan $" in t for t in tg.texts()), 10, "/xarajat")
        tg.push_text(OWNER, "/qoidalar")
        await wait_for(lambda: any("Sinov qoidasi" in t for t in tg.texts()), 10, "/qoidalar")
        ok.append("buyruqlar ishladi")

        # 9) yangi loyiha: o'rganilgan qoida endi tizim ko'rsatmasida
        claude.alt = ("Fayl yuborilmagan", [[{"type": "text", "text": "Salom! Video yuboring."}]])
        tg.push_text(OWNER, "/yangi")
        await wait_for(lambda: any("Yangi loyiha." in t for t in tg.texts()), 10, "/yangi")
        tg.push_text(OWNER, "qanday uslublar bor?")
        await wait_for(lambda: any("Salom! Video yuboring." in t for t in tg.texts()), 30, "suhbat javobi")
        assert "matnlar tepada" in claude.requests[-1]["system"][1]["text"], "o'rganilgan qoida yangi loyihaga yuklanmadi"
        assert "ABDULLOH BILIM KITOBI" in claude.requests[-1]["system"][0]["text"] and "mt check" in claude.requests[-1]["system"][0]["text"]
        ok.append("yangi loyihada o'rganilgan qoida va bilim kitobi yuklandi")
    finally:
        task.cancel()
        await asyncio.gather(task, return_exceptions=True)
        await bot.tg.close()
        await r1.cleanup()
        await r2.cleanup()
    print("\n".join("✅ " + x for x in ok))
    print(f"HAMMASI O'TDI ({len(ok)} bosqich, {len(claude.requests)} ta API so'rovi)")


if __name__ == "__main__":
    asyncio.run(main())
