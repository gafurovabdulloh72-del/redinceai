"""Telegram'ga to'g'ridan-to'g'ri (MTProto, Telethon) ulanish — Docker va alohida Bot API serverisiz 2 GB gacha fayl.

Bot kodi o'zgarmasligi uchun bu sinf `telegram.Telegram` bilan bir xil usullarni beradi va hodisalarni Bot API
ko'rinishidagi lug'atlarga aylantiradi.
"""
from __future__ import annotations

import asyncio
import logging
import time
from pathlib import Path
from typing import Any

from .config import Config
from .telegram import TelegramError, _split

log = logging.getLogger("montajor.mtproto")


class MTProtoTelegram:
    local = False

    def __init__(self, cfg: Config):
        from telethon import TelegramClient

        cfg.data.mkdir(parents=True, exist_ok=True)
        self.cfg = cfg
        self.client = TelegramClient(str(cfg.data / "telegram"), int(cfg.api_id), cfg.api_hash, catch_up=True,
                                     connection_retries=None, auto_reconnect=True, flood_sleep_threshold=120)
        self.client.parse_mode = None  # matn aynan yozilganidek ketadi (markdown talqin qilinmaydi)
        self.updates: asyncio.Queue[dict] = asyncio.Queue()
        self.media: dict[str, Any] = {}  # file_id → xabar (yuklab olish uchun)
        self._uid = int(time.time())
        self._started = False

    # ------------------------------------------------------------ ulanish
    async def _ensure(self) -> None:
        if self._started:
            return
        from telethon import events

        await self.client.start(bot_token=self.cfg.bot_token)
        self.client.add_event_handler(self._on_message, events.NewMessage(incoming=True))
        self.client.add_event_handler(self._on_callback, events.CallbackQuery())
        self._started = True

    async def close(self) -> None:
        if self._started:
            await self.client.disconnect()

    def _next(self) -> int:
        self._uid += 1
        return self._uid

    # ------------------------------------------------------------ hodisalar → Bot API ko'rinishi
    async def _on_message(self, event: Any) -> None:
        m = event.message
        msg: dict[str, Any] = {
            "message_id": m.id,
            "chat": {"id": event.chat_id, "type": "private" if event.is_private else "group"},
            "from": {"id": event.sender_id},
        }
        text = m.message or ""
        if m.media and m.file is not None:
            kind = "photo" if m.photo else "voice" if m.voice else "video_note" if m.video_note else "video" if (m.video or m.gif) \
                else "audio" if m.audio else "document"
            fid = f"mt{m.id}"
            self.media[fid] = m
            if len(self.media) > 500:  # eski yozuvlarni tashlaymiz
                for k in list(self.media)[:200]:
                    self.media.pop(k, None)
            info = {"file_id": fid, "file_size": int(m.file.size or 0)}
            if m.file.name:
                info["file_name"] = m.file.name
            elif kind == "document" and m.file.ext:
                info["file_name"] = f"fayl_{m.id}{m.file.ext}"
            msg["photo" if kind == "photo" else kind] = [info] if kind == "photo" else info
            if text:
                msg["caption"] = text
        else:
            msg["text"] = text
        await self.updates.put({"update_id": self._next(), "message": msg})

    async def _on_callback(self, event: Any) -> None:
        try:
            await event.answer()
        except Exception:  # tugma eskirgan bo'lishi mumkin
            pass
        await self.updates.put({"update_id": self._next(), "callback_query": {
            "id": str(event.id), "from": {"id": event.sender_id}, "data": (event.data or b"").decode("utf-8", "replace"),
            "message": {"message_id": event.message_id, "chat": {"id": event.chat_id, "type": "private" if event.is_private else "group"}}}})

    # ------------------------------------------------------------ Telegram sinfi bilan bir xil usullar
    async def get_updates(self, offset: int | None, timeout: int = 50) -> list[dict]:
        await self._ensure()
        out: list[dict] = []
        try:
            out.append(await asyncio.wait_for(self.updates.get(), timeout=timeout))
            while not self.updates.empty():
                out.append(self.updates.get_nowait())
        except asyncio.TimeoutError:
            pass
        return out

    async def call(self, method: str, _timeout: float = 60, **params: Any) -> Any:
        await self._ensure()
        try:
            if method == "getMe":
                me = await self.client.get_me()
                return {"id": me.id, "username": me.username}
            if method == "setMyCommands":
                from telethon.tl.functions.bots import SetBotCommandsRequest
                from telethon.tl.types import BotCommand, BotCommandScopeDefault

                cmds = [BotCommand(command=c["command"], description=c["description"]) for c in params.get("commands", [])]
                await self.client(SetBotCommandsRequest(scope=BotCommandScopeDefault(), lang_code="", commands=cmds))
                return True
            if method == "sendChatAction":
                async with self.client.action(params["chat_id"], "typing"):
                    await asyncio.sleep(0.1)
                return True
            return True  # deleteWebhook va h.k. — bu ulanishda kerak emas
        except Exception as e:
            raise TelegramError(method, 0, str(e)) from e

    @staticmethod
    def _buttons(markup: dict | None) -> Any:
        if not markup:
            return None
        from telethon import Button

        return [[Button.inline(b["text"], b["callback_data"].encode()) for b in row] for row in markup.get("inline_keyboard", [])]

    async def send_message(self, chat_id: int, text: str, reply_markup: dict | None = None, reply_to: int | None = None) -> dict | None:
        await self._ensure()
        last = None
        chunks = _split(text or "…")
        try:
            for i, chunk in enumerate(chunks):
                m = await self.client.send_message(chat_id, chunk, link_preview=False,
                                                   buttons=self._buttons(reply_markup) if i == len(chunks) - 1 else None,
                                                   reply_to=reply_to if i == 0 else None)
                last = {"message_id": m.id}
        except Exception as e:
            raise TelegramError("sendMessage", 0, str(e)) from e
        return last

    async def edit_message(self, chat_id: int, message_id: int, text: str, reply_markup: dict | None = None) -> None:
        try:
            await self.client.edit_message(chat_id, message_id, text[:4000], link_preview=False, buttons=self._buttons(reply_markup))
        except Exception as e:  # «o'zgarmagan» va shunga o'xshash xatolar muhim emas
            log.debug("edit: %s", e)

    async def answer_callback(self, callback_id: str, text: str | None = None) -> None:
        return None  # _on_callback ichida javob berilgan

    async def send_file(self, chat_id: int, kind: str, path: Path, caption: str | None = None, **extra: Any) -> dict:
        await self._ensure()
        attributes = None
        if kind == "video" and extra.get("width"):
            from telethon.tl.types import DocumentAttributeVideo

            attributes = [DocumentAttributeVideo(duration=int(extra.get("duration") or 0), w=int(extra["width"]), h=int(extra["height"]),
                                                 supports_streaming=True)]
        try:
            m = await self.client.send_file(chat_id, str(path), caption=(caption or "")[:1000] or None, force_document=kind == "document",
                                            supports_streaming=kind == "video", attributes=attributes)
        except Exception as e:
            raise TelegramError("sendFile", 0, str(e)) from e
        return {"message_id": m.id}

    async def download(self, file_id: str, dest: Path) -> Path:
        m = self.media.get(file_id)
        if m is None:
            raise TelegramError("download", 0, "fayl endi mavjud emas — qayta yuboring")
        dest.parent.mkdir(parents=True, exist_ok=True)
        try:
            got = await self.client.download_media(m, file=str(dest))
        except Exception as e:
            raise TelegramError("download", 0, str(e)) from e
        if not got or not Path(got).exists():
            raise TelegramError("download", 0, "fayl yuklanmadi")
        if Path(got) != dest:
            Path(got).replace(dest)
        return dest
