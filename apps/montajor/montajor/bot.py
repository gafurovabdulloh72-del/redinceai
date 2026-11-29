"""Telegram bot: fayllarni qabul qiladi, agentni ishga tushiradi, natijani yetkazadi. Faqat egasi uchun."""
from __future__ import annotations

import asyncio
import json
import logging
import shutil
import subprocess
import time
from pathlib import Path

import anthropic

from .agent import Agent, AgentStopped, BudgetPause
from .config import CLOUD_API, Config
from .jobs import Job, JobStore, safe_name
from .prompt import MEMORY_FILES, now_tashkent
from .telegram import Telegram, TelegramError, keyboard

log = logging.getLogger("montajor.bot")

HELP = (
    "🎬 Montajor — sizning montaj agentingiz.\n\n"
    "Qanday ishlaydi:\n"
    "1. Spiker videosini yuboring (sifat buzilmasligi uchun «Fayl» qilib yuborgan ma'qul). Xohlasangiz b-roll, logo, musiqa va "
    "ko'rsatma matnini ham qo'shing.\n"
    "2. «🎬 Montajni boshlash» tugmasini bosing.\n"
    "3. Agent har qadamni yozib turadi va tayyor Reels'ni shu yerga yuboradi.\n"
    "4. Tuzatish kerakmi — shunchaki yozing («matn pastda qolibdi», «3-kadrni almashtir»).\n\n"
    "Buyruqlar:\n"
    "/yangi — yangi loyiha (joriy qoralamani tozalaydi)\n"
    "/holat — hozir nima bo'lyapti\n"
    "/toxta — joriy ishni to'xtatish\n"
    "/qoidalar — agent eslab qolgan qoidalar\n"
    "/musiqa — musiqa kutubxonasi\n"
    "/papka — kompyuterdagi «kirish» papkasiga tashlangan fayllarni olish (katta videolar uchun)\n"
    "/xarajat — oxirgi loyihaning API xarajati\n"
    "/id — Telegram ID"
)

KINDS = {"video": "🎞 video", "photo": "🖼 rasm", "audio": "🎵 audio", "voice": "🎙 ovozli xabar", "document": "📄 fayl"}
VIDEO_EXT = {".mp4", ".mov", ".m4v", ".mkv", ".webm", ".avi", ".mts"}
AUDIO_EXT = {".mp3", ".wav", ".m4a", ".aac", ".ogg", ".flac", ".oga"}
IMAGE_EXT = {".jpg", ".jpeg", ".png", ".webp", ".heic", ".svg"}


def _mb(n: int | float) -> str:
    return f"{n / 1048576:.1f} MB"


def _kind_of(name: str, fallback: str) -> str:
    ext = Path(name).suffix.lower()
    if ext in VIDEO_EXT:
        return "video"
    if ext in AUDIO_EXT:
        return "audio"
    if ext in IMAGE_EXT:
        return "photo"
    return fallback


class TelegramIO:
    """Agent ↔ foydalanuvchi ko'prigi."""

    def __init__(self, bot: "Bot", chat_id: int):
        self.bot, self.chat = bot, chat_id
        self.status_id: int | None = None
        self.pending: asyncio.Future[str] | None = None
        self.options: list[str] = []

    async def progress(self, text: str) -> None:
        self.status_id = None  # keyingi holat satri yangi xabar bo'lib pastda chiqadi
        await self.bot.say(self.chat, text)

    async def status(self, text: str) -> None:
        line = f"⏳ {text}  ({now_tashkent()[-5:]})"
        try:
            if self.status_id:
                await self.bot.tg.edit_message(self.chat, self.status_id, line)
            else:
                m = await self.bot.tg.send_message(self.chat, line)
                self.status_id = m["message_id"] if m else None
        except TelegramError as e:
            log.debug("status: %s", e)

    async def ask(self, question: str, options: list[str] | None) -> str:
        self.status_id = None
        self.options = [o[:60] for o in (options or [])]
        rows = [[(o, f"ans:{i}")] for i, o in enumerate(self.options)]
        loop = asyncio.get_running_loop()
        self.pending = loop.create_future()
        await self.bot.tg.send_message(self.chat, "❓ " + question + ("\n\n(tugmani bosing yoki javobni yozing)" if rows else "\n\n(javobni yozing)"),
                                       reply_markup=keyboard(rows) if rows else None)
        try:
            return await asyncio.wait_for(self.pending, timeout=45 * 60)
        except asyncio.TimeoutError:
            return "(45 daqiqada javob kelmadi — eng mantiqiy taxmin bilan davom eting va taxminingizni yakuniy javobda ayting)"
        finally:
            self.pending = None

    def answer(self, text: str) -> bool:
        if self.pending and not self.pending.done():
            self.pending.set_result(text)
            return True
        return False

    async def send_file(self, path: Path, caption: str | None, kind: str) -> str:
        size = path.stat().st_size
        cfg = self.bot.cfg
        if size > cfg.max_upload:
            raise ValueError(
                f"{path.name} {_mb(size)} — Telegram chegarasi {_mb(cfg.max_upload)} dan katta. "
                + ("" if cfg.big_files else "Bot hozir oddiy rejimda ishlayapti (50 MB chegara). Shu chegaraga sig'adigan nusxa tayyorlang "
                   "(masalan `ffmpeg -i … -c:v libx264 -crf 22 -maxrate 6M -bufsize 12M -c:a aac -b:a 192k`) va foydalanuvchiga to'liq sifat uchun "
                   "katta fayl rejimini yoqish kerakligini (.env ga TELEGRAM_API_ID / TELEGRAM_API_HASH) ayting. To'liq fayl kompyuterdagi natija papkasida.")
            )
        extra: dict = {}
        if kind == "video":
            try:
                p = subprocess.run(["ffprobe", "-v", "error", "-select_streams", "v:0", "-show_entries", "stream=width,height:format=duration",
                                    "-of", "json", str(path)], capture_output=True, text=True, timeout=30)
                d = json.loads(p.stdout)
                extra = {"width": d["streams"][0]["width"], "height": d["streams"][0]["height"],
                         "duration": int(float(d["format"]["duration"])), "supports_streaming": True}
            except Exception:  # o'lcham aniqlanmasa ham video yuboriladi
                extra = {"supports_streaming": True}
        self.status_id = None
        await self.bot.tg.send_file(self.chat, kind, path, caption, **extra)
        return f"Yuborildi: {path.name} ({_mb(size)})."


class Bot:
    def __init__(self, cfg: Config):
        self.cfg = cfg
        if cfg.transport == "mtproto":
            from .mtproto import MTProtoTelegram  # faqat kerak bo'lganda yuklanadi (telethon)

            self.tg = MTProtoTelegram(cfg)
        else:
            self.tg = Telegram(cfg.bot_token, cfg.api_base, cfg.local_api)
        self.store = JobStore(cfg)
        self.state_path = cfg.data / "state.json"
        self.state: dict = {"owner": None, "offset": None}
        self.draft: Job | None = None
        self.agent: Agent | None = None
        self.io: TelegramIO | None = None
        self.task: asyncio.Task | None = None
        self.last: Job | None = None
        self._summary: asyncio.Task | None = None
        self._dl_lock = asyncio.Lock()
        self._pending_dl = 0

    # ------------------------------------------------------------ holat
    def _load_state(self) -> None:
        if self.state_path.exists():
            self.state.update(json.loads(self.state_path.read_text(encoding="utf-8")))

    def _save_state(self) -> None:
        self.state_path.parent.mkdir(parents=True, exist_ok=True)
        self.state_path.write_text(json.dumps(self.state), encoding="utf-8")

    def owners(self) -> set[int]:
        o = set(self.cfg.owner_ids)
        if self.state.get("owner"):
            o.add(int(self.state["owner"]))
        return o

    async def say(self, chat: int, text: str, markup: dict | None = None) -> None:
        try:
            await self.tg.send_message(chat, text, reply_markup=markup)
        except TelegramError as e:
            log.warning("xabar yuborilmadi: %s", e)

    # ------------------------------------------------------------ ishga tushish
    async def start(self) -> None:
        self.cfg.ensure_dirs()
        self._load_state()
        if self.cfg.local_api:
            await self._switch_to_local()
        me = await self.tg.call("getMe")
        try:
            await self.tg.call("deleteWebhook")
            await self.tg.call("setMyCommands", commands=[
                {"command": "yangi", "description": "Yangi loyiha"}, {"command": "holat", "description": "Hozir nima bo'lyapti"},
                {"command": "toxta", "description": "Ishni to'xtatish"}, {"command": "qoidalar", "description": "Eslab qolingan qoidalar"},
                {"command": "musiqa", "description": "Musiqa kutubxonasi"}, {"command": "papka", "description": "Kompyuterdagi papkadan fayl olish"},
                {"command": "xarajat", "description": "API xarajati"},
                {"command": "yordam", "description": "Qo'llanma"}])
        except TelegramError as e:
            log.warning("sozlash: %s", e)
        mode = {"local": "o'z Bot API serveri — 2 GB gacha fayl", "mtproto": "to'g'ridan-to'g'ri ulanish — 2 GB gacha fayl",
                "cloud": "oddiy rejim — 20 MB qabul / 50 MB yuborish"}[self.cfg.transport]
        log.info("Bot @%s ishga tushdi (%s). Model: %s", me.get("username"), mode, self.cfg.model)
        # Uzilib qolgan ishlar
        for d in sorted(self.cfg.jobs_dir.iterdir()) if self.cfg.jobs_dir.exists() else []:
            j = Job.load(d) if d.is_dir() else None
            if j and j.status == "running":
                j.status = "stopped"
                j.save()
                await self.say(j.chat_id, f"♻️ Bot qayta ishga tushdi — «{j.title or j.id}» ishi to'xtab qolgan. Davom ettirish uchun «davom et» deb yozing.")
        for o in self.owners():
            self.last = (None if self.state.get("fresh") else self.store.latest(o)) or self.last
        if self.last and self.last.status == "draft":
            self.draft, self.last = self.last, None

    async def _switch_to_local(self) -> None:
        """O'z Bot API serveriga birinchi o'tishda bulutdan chiqiladi (Telegram talabi) — bir marta."""
        marker = self.cfg.data / ".local-bot-api"
        if marker.exists():
            return
        cloud = Telegram(self.cfg.bot_token, CLOUD_API, False)
        try:
            await cloud.call("deleteWebhook")
            await cloud.call("logOut")
            log.info("Bulut Bot API'dan chiqildi — endi o'z server ishlatiladi.")
        except TelegramError as e:
            log.info("Bulutdan chiqish: %s (allaqachon chiqilgan bo'lishi mumkin)", e)
        finally:
            await cloud.close()
        self.cfg.data.mkdir(parents=True, exist_ok=True)
        marker.write_text(time.strftime("%Y-%m-%d %H:%M:%S"))

    async def run(self) -> None:
        await self.start()
        while True:
            try:
                updates = await self.tg.get_updates(self.state.get("offset"))
            except TelegramError as e:
                log.warning("getUpdates: %s", e)
                await asyncio.sleep(5)
                continue
            for u in updates:
                self.state["offset"] = u["update_id"] + 1
                try:
                    await self.on_update(u)
                except Exception:
                    log.exception("update xatosi")
            if updates:
                self._save_state()

    # ------------------------------------------------------------ yangilanishlar
    async def on_update(self, u: dict) -> None:
        if "callback_query" in u:
            await self.on_callback(u["callback_query"])
            return
        m = u.get("message")
        if not m or m.get("chat", {}).get("type") != "private":
            return
        chat, user = m["chat"]["id"], m.get("from", {}).get("id")
        text = (m.get("text") or "").strip()
        owners = self.owners()
        if not owners:
            if text.startswith("/start"):
                self.state["owner"] = user
                self._save_state()
                await self.say(chat, "✅ Siz bot egasi sifatida belgilandingiz — endi bot faqat sizga xizmat qiladi.\n\n" + HELP)
            else:
                await self.say(chat, "Bot hali sozlanmagan. Egasi bo'lish uchun /start yuboring.")
            return
        if user not in owners:
            await self.say(chat, f"Bu shaxsiy bot. Sizning ID: {user}" if text == "/id" else "Bu shaxsiy bot.")
            return
        if text.startswith("/"):
            await self.on_command(chat, text)
            return
        media = self._media(m)
        if media:
            asyncio.create_task(self._on_media(chat, media, (m.get("caption") or "").strip()))
            return
        if text:
            await self.on_text(chat, text)

    def _media(self, m: dict) -> dict | None:
        for kind in ("video", "document", "audio", "voice", "video_note", "animation"):
            if kind in m:
                f = m[kind]
                ext = {"video": ".mp4", "voice": ".ogg", "video_note": ".mp4", "animation": ".mp4", "audio": ".mp3"}.get(kind, "")
                name = safe_name(f.get("file_name") or f"{kind}_{m['message_id']}{ext}")
                k = "voice" if kind == "voice" else _kind_of(name, "document" if kind == "document" else "video" if kind != "audio" else "audio")
                return {"file_id": f["file_id"], "name": name, "size": int(f.get("file_size") or 0), "kind": k}
        if "photo" in m:
            f = max(m["photo"], key=lambda p: p.get("file_size") or 0)
            return {"file_id": f["file_id"], "name": f"rasm_{m['message_id']}.jpg", "size": int(f.get("file_size") or 0), "kind": "photo"}
        return None

    # ------------------------------------------------------------ buyruqlar
    async def on_command(self, chat: int, text: str) -> None:
        cmd = text.split()[0].split("@")[0].lower()
        if cmd in ("/start", "/yordam", "/help"):
            await self.say(chat, HELP)
        elif cmd == "/id":
            await self.say(chat, f"Sizning ID: {chat}")
        elif cmd == "/yangi":
            if self.draft:
                shutil.rmtree(self.draft.dir, ignore_errors=True)
                self.draft = None
            if not (self.task and not self.task.done()):
                self.last = None  # endi matn eski loyihaga emas, yangi suhbatga boradi
                self.state["fresh"] = True
                self._save_state()
            await self.say(chat, "🆕 Yangi loyiha. Videoni yuboring (b-roll, musiqa, ko'rsatma ham qo'shishingiz mumkin).")
        elif cmd == "/holat":
            await self.say(chat, self._status_text())
        elif cmd in ("/toxta", "/stop"):
            if self.task and not self.task.done() and self.agent:
                self.agent.cancel()
                if self.io:
                    self.io.answer("(foydalanuvchi ishni to'xtatdi)")
                await self.say(chat, "⏹ To'xtatyapman…")
            else:
                await self.say(chat, "Hozir ishlayotgan vazifa yo'q.")
        elif cmd == "/qoidalar":
            parts = []
            for fname, title in MEMORY_FILES.values():
                f = self.cfg.bilim_dir / fname
                if f.exists() and f.read_text(encoding="utf-8").strip():
                    parts.append(f"📌 {title}\n{f.read_text(encoding='utf-8').strip()}")
            await self.say(chat, "\n\n".join(parts) or "Hozircha yangi qoida yozilmagan. Ish davomida aytgan qoidalaringizni agent shu yerga yozib boradi "
                                                       "(asosiy bilim kitobi doim yuklangan).")
        elif cmd == "/musiqa":
            files = sorted(p.name for p in self.cfg.music_dir.iterdir() if p.is_file()) if self.cfg.music_dir.exists() else []
            await self.say(chat, ("🎵 Musiqa kutubxonasi:\n" + "\n".join(f"• {n}" for n in files) if files else "🎵 Kutubxona bo'sh.")
                           + "\n\nQo'shish: audio faylni yuboring va «🎵 Kutubxonaga saqlash» ni bosing. Faqat Content ID da'vosi bermaydigan "
                             "(litsenziyasi aniq) musiqa. Kutubxona bo'sh bo'lsa agent musiqani o'zi sintez qiladi.")
        elif cmd == "/papka":
            await self._take_folder(chat)
        elif cmd == "/xarajat":
            j = self.agent.job if self.agent and self.task and not self.task.done() else self.last
            if not j:
                await self.say(chat, "Hali loyiha yo'q.")
            else:
                u = j.usage
                await self.say(chat, f"💵 «{j.title or j.id}»: taxminan ${j.cost_usd:.2f}\n"
                                     f"so'rovlar {u['turns']} · kirish {u['in']:,} · keshdan {u['cache_read']:,} · chiqish {u['out']:,} token")
        else:
            await self.say(chat, "Bunday buyruq yo'q. /yordam")

    async def _take_folder(self, chat: int) -> None:
        """Bot ishlayotgan kompyuterdagi «kirish» papkasidan fayllarni qoralamaga oladi (Telegram orqali yuklash shart emas)."""
        drop = self.cfg.drop_dir
        drop.mkdir(parents=True, exist_ok=True)
        files = sorted(p for p in drop.iterdir() if p.is_file() and not p.name.startswith("."))
        if not files:
            await self.say(chat, f"📂 Papka bo'sh: {drop}\nVideo/b-roll/musiqa fayllarini shu papkaga tashlang va yana /papka yuboring.")
            return
        if self.task and not self.task.done():
            await self.say(chat, "Hozir ish ketyapti — u tugagach /papka yuboring.")
            return
        job = self.draft or self.store.create(chat)
        self.draft = job
        for f in files:
            dest = job.inbox / safe_name(f.name)
            if dest.exists():
                dest = job.inbox / f"{int(time.time())}_{safe_name(f.name)}"
            await asyncio.to_thread(shutil.move, str(f), str(dest))
            job.files.append({"name": dest.name, "kind": _kind_of(dest.name, "document"), "size": dest.stat().st_size})
        job.save()
        if self._summary:
            self._summary.cancel()
        self._summary = asyncio.create_task(self._draft_summary(chat))

    def _status_text(self) -> str:
        if self.task and not self.task.done() and self.agent:
            j = self.agent.job
            wait = " — sizdan javob kutyapti ❓" if self.io and self.io.pending else ""
            return f"⚙️ Ishlayapti: «{j.title or j.id}»{wait}\n{j.usage['turns']} qadam, ≈${j.cost_usd:.2f}. To'xtatish: /toxta"
        if self.draft:
            return self._draft_text(self.draft)
        if self.last:
            return f"✅ Oxirgi loyiha: «{self.last.title or self.last.id}» ({self.last.status}). Tuzatish uchun shunchaki yozing; yangi ish uchun video yuboring."
        return "Bo'sh. Video yuboring."

    # ------------------------------------------------------------ fayllar
    async def _on_media(self, chat: int, media: dict, caption: str) -> None:
        cfg = self.cfg
        if media["size"] > cfg.max_download:
            tip = "" if cfg.big_files else ("\n\nBot hozir oddiy rejimda — Telegram botlarga 20 MB dan katta faylni bermaydi. Katta fayl rejimi uchun "
                                            ".env ga TELEGRAM_API_ID va TELEGRAM_API_HASH yozing (my.telegram.org). Yoki faylni kompyuterdagi "
                                            f"{cfg.drop_dir} papkasiga tashlab, /papka yuboring.")
            await self.say(chat, f"⚠️ {media['name']} — {_mb(media['size'])}, chegara {_mb(cfg.max_download)}.{tip}")
            return
        running = bool(self.task and not self.task.done() and self.agent)
        job = self.agent.job if running and self.agent else self.draft
        if job is None:
            job = self.draft = self.store.create(chat)
        self._pending_dl += 1
        try:
            async with self._dl_lock:
                dest = job.inbox / media["name"]
                n = 1
                while dest.exists():
                    n += 1
                    dest = job.inbox / f"{Path(media['name']).stem}_{n}{Path(media['name']).suffix}"
                if media["size"] > 30 * 1048576:
                    await self.say(chat, f"⬇️ {media['name']} ({_mb(media['size'])}) qabul qilinyapti…")
                await self.tg.download(media["file_id"], dest)
        except TelegramError as e:
            await self.say(chat, f"⚠️ {media['name']} ni olib bo'lmadi: {e.description}")
            return
        finally:
            self._pending_dl -= 1
        job.files.append({"name": dest.name, "kind": media["kind"], "size": dest.stat().st_size})
        if caption:
            job.brief.append(caption)
        job.save()
        if running and self.agent:
            note = f"Foydalanuvchi yangi fayl yubordi: kirish/{dest.name} ({KINDS.get(media['kind'], media['kind'])}, {_mb(dest.stat().st_size)})."
            if self.io and self.io.answer(note + (f" Izoh: {caption}" if caption else "")):
                return
            await self.agent.inbox.put(note + (f" Izoh: {caption}" if caption else ""))
            await self.say(chat, f"📎 {dest.name} joriy ishga qo'shildi.")
            return
        # Albom (bir nechta fayl) kelganda bitta umumiy xabar chiqsin
        if self._summary:
            self._summary.cancel()
        self._summary = asyncio.create_task(self._draft_summary(chat))

    async def _draft_summary(self, chat: int) -> None:
        try:
            await asyncio.sleep(1.6)
            while self._pending_dl:
                await asyncio.sleep(0.5)
        except asyncio.CancelledError:
            return
        if not self.draft:
            return
        rows = [[("🎬 Montajni boshlash", "go")]]
        if self.last and self.last.status != "draft":
            rows.append([(f"➕ Oxirgi loyihaga qo'shish", "add")])
        if self.draft.files and all(f["kind"] in ("audio", "voice") for f in self.draft.files):
            rows.append([("🎵 Kutubxonaga saqlash", "lib")])
        rows.append([("🗑 Tozalash", "clear")])
        await self.say(chat, self._draft_text(self.draft), keyboard(rows))

    def _draft_text(self, d: Job) -> str:
        lines = [f"📥 Qabul qilindi ({len(d.files)} fayl):"]
        lines += [f"• {KINDS.get(f['kind'], f['kind'])} — {f['name']} ({_mb(f['size'])})" for f in d.files]
        if d.brief:
            lines.append("📝 Ko'rsatma: " + " | ".join(d.brief))
        lines.append("\nYana fayl yoki ko'rsatma (mijoz, uslub, CTA) yuborishingiz mumkin. Tayyor bo'lsa — boshlang.")
        return "\n".join(lines)

    # ------------------------------------------------------------ matn
    async def on_text(self, chat: int, text: str) -> None:
        if self.task and not self.task.done() and self.agent:
            if self.io and self.io.answer(text):
                return
            await self.agent.inbox.put(text)
            await self.say(chat, "📨 Agentga yetkazildi (joriy qadam tugagach ko'radi).")
            return
        if self.draft:
            self.draft.brief.append(text)
            self.draft.save()
            await self.say(chat, "📝 Ko'rsatma qo'shildi.", keyboard([[("🎬 Montajni boshlash", "go")], [("🗑 Tozalash", "clear")]]))
            return
        if self.last:
            self._launch(chat, self.last, f"[Foydalanuvchi xabari · {now_tashkent()} Toshkent]\n{text}")
            return
        # Fayl yo'q — oddiy suhbat (savol, maslahat, uslublar haqida)
        job = self.store.create(chat, "suhbat")
        self._launch(chat, job, self._brief(job, text))

    # ------------------------------------------------------------ tugmalar
    async def on_callback(self, q: dict) -> None:
        chat = q.get("message", {}).get("chat", {}).get("id")
        user = q.get("from", {}).get("id")
        data = q.get("data") or ""
        await self.tg.answer_callback(q["id"])
        if chat is None or user not in self.owners():
            return
        busy = bool(self.task and not self.task.done())
        if data.startswith("ans:"):
            if self.io and self.io.pending:
                i = int(data[4:])
                self.io.answer(self.io.options[i] if i < len(self.io.options) else data)
            return
        if data == "more" and self.last and not busy:
            self.last.budget_bonus += self.cfg.max_usd
            self.last.save()
            self._launch(chat, self.last, "Davom eting (foydalanuvchi qo'shimcha byudjetga ruxsat berdi).")
            return
        if data in ("go", "add", "lib", "clear") and not self.draft:
            await self.say(chat, "Qoralama yo'q — avval fayl yuboring.")
            return
        d = self.draft
        assert d is not None or data not in ("go", "add", "lib", "clear")
        if data == "clear" and d:
            shutil.rmtree(d.dir, ignore_errors=True)
            self.draft = None
            await self.say(chat, "🗑 Tozalandi.")
        elif data == "lib" and d:
            self.cfg.music_dir.mkdir(parents=True, exist_ok=True)
            for f in d.files:
                shutil.move(str(d.inbox / f["name"]), str(self.cfg.music_dir / f["name"]))
            shutil.rmtree(d.dir, ignore_errors=True)
            self.draft = None
            await self.say(chat, "🎵 Kutubxonaga saqlandi. Agent mos kelganda shu musiqalardan tanlaydi. /musiqa")
        elif data == "go" and d:
            if busy:
                await self.say(chat, "Hozir boshqa ish ketyapti. U tugasin yoki /toxta bosing.")
                return
            self.draft = None
            first = next((f["name"] for f in d.files if f["kind"] == "video"), d.files[0]["name"] if d.files else "loyiha")
            d.title = Path(first).stem[:40]
            self._launch(chat, d, self._brief(d, None))
        elif data == "add" and d and self.last:
            if busy:
                await self.say(chat, "Hozir ish ketyapti — fayllarni shunchaki yuboring, joriy ishga qo'shiladi.")
                return
            names = []
            for f in d.files:
                dest = self.last.inbox / f["name"]
                if dest.exists():
                    dest = self.last.inbox / f"{int(time.time())}_{f['name']}"
                self.last.inbox.mkdir(parents=True, exist_ok=True)
                shutil.move(str(d.inbox / f["name"]), str(dest))
                names.append(f"kirish/{dest.name} ({KINDS.get(f['kind'], f['kind'])})")
            brief = " | ".join(d.brief)
            shutil.rmtree(d.dir, ignore_errors=True)
            self.draft = None
            self._launch(chat, self.last, f"[Foydalanuvchi shu loyihaga yangi fayllar qo'shdi · {now_tashkent()} Toshkent]\n" + "\n".join(names)
                         + (f"\nKo'rsatma: {brief}" if brief else ""))

    # ------------------------------------------------------------ agent
    def _brief(self, job: Job, text: str | None) -> str:
        lines = [f"[Yangi loyiha · {now_tashkent()} Toshkent vaqti]", f"Loyiha papkasi (joriy papka): {job.dir}"]
        if job.files:
            lines.append("Foydalanuvchi yuborgan fayllar (kirish/ papkasida, asl holida — ularga tegmang, o'chirmang):")
            lines += [f"- kirish/{f['name']} — {KINDS.get(f['kind'], f['kind'])}, {_mb(f['size'])}" for f in job.files]
        else:
            lines.append("Fayl yuborilmagan.")
        music = sorted(p.name for p in self.cfg.music_dir.iterdir() if p.is_file()) if self.cfg.music_dir.exists() else []
        lines.append("Musiqa kutubxonasi (" + str(self.cfg.music_dir) + "): " + (", ".join(music) if music else "bo'sh (kerak bo'lsa `mt music` bilan sintez qiling)"))
        lines.append("Telegram fayl chegarasi: " + ("2 GB" if self.cfg.big_files else "yuborish 50 MB (oddiy rejim)")
                     + f". Tayyor video nusxasi kompyuterda ham saqlanadi: {self.cfg.out_dir}")
        brief = " | ".join(job.brief) if job.brief else None
        if text:
            brief = f"{brief} | {text}" if brief else text
        lines.append("Foydalanuvchi ko'rsatmasi: " + (f"«{brief}»" if brief else "yo'q — standart bo'yicha ishlang (mijoz/uslubni fayllardan aniqlang, taxminingizni ayting)."))
        return "\n".join(lines)

    def _launch(self, chat: int, job: Job, user_text: str) -> None:
        job.status = "running"
        job.save()
        if self.state.pop("fresh", None):
            self._save_state()
        self.io = TelegramIO(self, chat)
        self.agent = Agent(self.cfg, job, self.io)
        self.last = job
        self.task = asyncio.create_task(self._run_agent(chat, job, user_text))

    async def _run_agent(self, chat: int, job: Job, user_text: str) -> None:
        assert self.agent
        t0 = time.time()
        try:
            await self.tg.call("sendChatAction", chat_id=chat, action="typing")
        except TelegramError:
            pass
        try:
            final = await self.agent.run(user_text)
            job.status = "done"
            mins = (time.time() - t0) / 60
            await self.say(chat, final + (f"\n\n⏱ {mins:.0f} daq · ≈${job.cost_usd:.2f}" if mins > 2 else ""))
        except AgentStopped:
            job.status = "stopped"
            await self.say(chat, "⏹ To'xtatildi. Davom ettirish uchun yozing, yangi ish uchun — /yangi.")
        except BudgetPause:
            job.status = "stopped"
            await self.say(chat, f"💵 Bu loyiha xarajati ${job.cost_usd:.2f} ga yetdi (chegara ${self.cfg.max_usd + job.budget_bonus:.0f}). Davom ettiraymi?",
                           keyboard([[(f"Davom et (+${self.cfg.max_usd:.0f})", "more")]]))
        except anthropic.AuthenticationError:
            job.status = "error"
            await self.say(chat, "🔑 Claude API kaliti noto'g'ri yoki kiritilmagan (ANTHROPIC_API_KEY). Kalitni tekshirib, botni qayta ishga tushiring.")
        except anthropic.APIStatusError as e:
            job.status = "error"
            log.error("API xatosi: %s", e)
            await self.say(chat, f"⚠️ Claude API xatosi ({e.status_code}): {str(getattr(e, 'message', e))[:500]}\n\nBirozdan keyin «davom et» deb yozing.")
        except asyncio.CancelledError:
            job.status = "stopped"
            raise
        except Exception as e:
            job.status = "error"
            log.exception("agent xatosi")
            await self.say(chat, f"⚠️ Kutilmagan xato: {str(e)[:400]}\n«davom et» deb yozsangiz, to'xtagan joyidan davom etaman.")
        finally:
            job.save()
