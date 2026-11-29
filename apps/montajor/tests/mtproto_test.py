"""MTProto ko'prigi sinovi (tarmoqsiz): Telethon mijozi soxtalashtiriladi, hodisalar Bot API ko'rinishiga to'g'ri aylanishi,
tugmalar, fayl yuborish/yuklab olish va bot oqimi (egasi → fayl → qoralama) tekshiriladi.

    .venv/bin/python tests/mtproto_test.py
"""
from __future__ import annotations

import asyncio
import os
import shutil
import sys
import types
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parent))
TMP = HERE / "_tmp_mt"


class FakeClient:
    last: "FakeClient"

    def __init__(self, session, api_id, api_hash, **kw):
        assert isinstance(api_id, int) and api_hash and kw.get("catch_up") is True
        self.handlers, self.sent, self.files, self.parse_mode = [], [], [], "md"
        FakeClient.last = self

    async def start(self, bot_token=None):
        assert bot_token == "123:TEST"

    def add_event_handler(self, fn, ev):
        self.handlers.append((fn, type(ev).__name__))

    async def get_me(self):
        return types.SimpleNamespace(id=1, username="sinov_bot")

    async def send_message(self, chat, text, link_preview=None, buttons=None, reply_to=None):
        self.sent.append({"chat": chat, "text": text, "buttons": buttons})
        return types.SimpleNamespace(id=len(self.sent))

    async def edit_message(self, chat, mid, text, link_preview=None, buttons=None):
        self.sent.append({"chat": chat, "text": text, "edit": mid})

    async def send_file(self, chat, path, **kw):
        self.files.append({"chat": chat, "path": path, **kw})
        return types.SimpleNamespace(id=900)

    async def download_media(self, message, file=None):
        Path(file).write_bytes(b"video-baytlari")
        return file

    async def disconnect(self):
        pass

    def __call__(self, request):
        async def _noop():
            return True

        return _noop()

    async def emit(self, kind: str, event) -> None:
        for fn, name in self.handlers:
            if name == kind:
                await fn(event)


def msg_event(chat: int, mid: int, text: str = "", file=None, **flags):
    m = types.SimpleNamespace(id=mid, message=text, media=object() if file else None, file=file,
                              photo=None, voice=None, video_note=None, video=None, gif=None, audio=None, document=None)
    for k, v in flags.items():
        setattr(m, k, v)
    return types.SimpleNamespace(message=m, chat_id=chat, sender_id=chat, is_private=True)


async def wait_for(cond, what: str, timeout: float = 10) -> None:
    for _ in range(int(timeout / 0.1)):
        if cond():
            return
        await asyncio.sleep(0.1)
    raise AssertionError("kutildi, lekin bo'lmadi: " + what)


async def main() -> None:
    shutil.rmtree(TMP, ignore_errors=True)
    os.environ.update(MONTAJOR_BOT_TOKEN="123:TEST", MONTAJOR_DATA=str(TMP / "data"), TELEGRAM_API_ID="12345",
                      TELEGRAM_API_HASH="0123456789abcdef0123456789abcdef", MONTAJOR_OWNER_ID="")
    os.environ.pop("TELEGRAM_API_BASE", None)
    import telethon

    telethon.TelegramClient = FakeClient  # type: ignore[misc,assignment]
    from montajor.bot import Bot
    from montajor.config import Config

    cfg = Config()
    assert cfg.transport == "mtproto" and cfg.big_files and cfg.max_download == 2000 * 1024 * 1024
    bot = Bot(cfg)
    task = asyncio.create_task(bot.run())
    try:
        await wait_for(lambda: hasattr(FakeClient, "last") and len(FakeClient.last.handlers) == 2, "ulanish")
        c = FakeClient.last
        assert c.parse_mode is None, "matn markdown sifatida talqin qilinmasligi kerak"

        await c.emit("NewMessage", msg_event(77, 1, "/start"))
        await wait_for(lambda: any("egasi sifatida" in s["text"] for s in c.sent), "egasi belgilanishi")

        big = types.SimpleNamespace(name="katta video.mp4", size=900 * 1024 * 1024, ext=".mp4")
        await c.emit("NewMessage", msg_event(77, 2, "Sam Art uchun", file=big, video=object()))
        await wait_for(lambda: any("Qabul qilindi" in s["text"] for s in c.sent), "qoralama xabari (900 MB fayl rad etilmasligi kerak)")
        draft = next(s for s in c.sent if "Qabul qilindi" in s["text"])
        assert "katta video.mp4" in draft["text"] and "Sam Art uchun" in draft["text"]
        assert draft["buttons"] and "b'go'" in str(draft["buttons"][0][0].to_dict()), "tugmalar noto'g'ri"
        saved = list((TMP / "data" / "jobs").glob("*/kirish/katta video.mp4"))
        assert saved and saved[0].read_bytes() == b"video-baytlari", "fayl yuklab olinmadi"

        photo = types.SimpleNamespace(name=None, size=5000, ext=".jpg")
        await c.emit("NewMessage", msg_event(77, 3, "", file=photo, photo=object()))
        await wait_for(lambda: sum("2 fayl" in s["text"] for s in c.sent) >= 1, "ikkinchi fayl (rasm)")

        cb = types.SimpleNamespace(id=5, sender_id=77, chat_id=77, is_private=True, message_id=9, data=b"clear", answered=False)

        async def answer():
            cb.answered = True

        cb.answer = answer
        await c.emit("CallbackQuery", cb)
        await wait_for(lambda: any("Tozalandi" in s["text"] for s in c.sent), "tugma bosilishi")
        assert cb.answered

        f = TMP / "natija.mp4"
        f.write_bytes(b"x" * 10)
        await bot.tg.send_file(77, "video", f, "tayyor", width=1080, height=1920, duration=12, supports_streaming=True)
        sent = c.files[-1]
        assert sent["supports_streaming"] and not sent["force_document"] and sent["attributes"][0].w == 1080
        await bot.tg.send_file(77, "document", f, "master")
        assert c.files[-1]["force_document"]
    finally:
        task.cancel()
        await asyncio.gather(task, return_exceptions=True)
    shutil.rmtree(TMP, ignore_errors=True)
    print("✅ MTProto ko'prigi: hodisalar, tugmalar, 900 MB fayl qabul qilish, video/hujjat yuborish — O'TDI")


if __name__ == "__main__":
    asyncio.run(main())
