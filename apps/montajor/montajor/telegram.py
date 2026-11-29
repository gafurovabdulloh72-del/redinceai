"""Telegram Bot API mijozi (aiohttp). Bulut va o'z (local) Bot API serveri bilan bir xil ishlaydi."""
from __future__ import annotations

import asyncio
import json
import logging
import shutil
from pathlib import Path
from typing import Any

import aiohttp

log = logging.getLogger("montajor.tg")


class TelegramError(Exception):
    def __init__(self, method: str, code: int, description: str):
        super().__init__(f"{method}: {code} {description}")
        self.method, self.code, self.description = method, code, description


class Telegram:
    def __init__(self, token: str, base: str, local: bool):
        self.token, self.base, self.local = token, base, local
        self._session: aiohttp.ClientSession | None = None

    async def session(self) -> aiohttp.ClientSession:
        if self._session is None or self._session.closed:
            # trust_env: HTTPS_PROXY bo'lsa (korporativ/bulut muhit) shu orqali ishlaydi
            self._session = aiohttp.ClientSession(trust_env=True, timeout=aiohttp.ClientTimeout(total=None, sock_connect=30, sock_read=3600))
        return self._session

    async def close(self) -> None:
        if self._session and not self._session.closed:
            await self._session.close()

    def url(self, method: str) -> str:
        return f"{self.base}/bot{self.token}/{method}"

    async def call(self, method: str, _timeout: float = 60, **params: Any) -> Any:
        s = await self.session()
        payload = {k: v for k, v in params.items() if v is not None}
        for attempt in range(4):
            try:
                async with s.post(self.url(method), json=payload, timeout=aiohttp.ClientTimeout(total=_timeout)) as r:
                    data = await r.json(content_type=None)
            except (aiohttp.ClientError, asyncio.TimeoutError) as e:
                if attempt == 3:
                    raise TelegramError(method, 0, f"tarmoq xatosi: {e}") from e
                await asyncio.sleep(1.5 * (attempt + 1))
                continue
            if data.get("ok"):
                return data["result"]
            retry = (data.get("parameters") or {}).get("retry_after")
            if retry and attempt < 3:
                await asyncio.sleep(min(30, int(retry) + 1))
                continue
            raise TelegramError(method, int(data.get("error_code") or 0), str(data.get("description")))
        raise TelegramError(method, 0, "javob yo'q")

    async def get_updates(self, offset: int | None, timeout: int = 50) -> list[dict]:
        return await self.call("getUpdates", _timeout=timeout + 15, offset=offset, timeout=timeout,
                               allowed_updates=["message", "callback_query"])

    async def send_message(self, chat_id: int, text: str, reply_markup: dict | None = None, reply_to: int | None = None) -> dict | None:
        """Uzun matn 4000 belgidan bo'laklab yuboriladi; oxirgi xabar qaytadi."""
        last = None
        chunks = _split(text or "…")
        for i, chunk in enumerate(chunks):
            last = await self.call(
                "sendMessage", chat_id=chat_id, text=chunk, disable_web_page_preview=True,
                reply_markup=reply_markup if i == len(chunks) - 1 else None,
                reply_to_message_id=reply_to if i == 0 else None, allow_sending_without_reply=True,
            )
        return last

    async def edit_message(self, chat_id: int, message_id: int, text: str, reply_markup: dict | None = None) -> None:
        try:
            await self.call("editMessageText", chat_id=chat_id, message_id=message_id, text=text[:4000],
                            disable_web_page_preview=True, reply_markup=reply_markup)
        except TelegramError as e:
            if "not modified" not in e.description:
                log.debug("edit: %s", e)

    async def answer_callback(self, callback_id: str, text: str | None = None) -> None:
        try:
            await self.call("answerCallbackQuery", callback_query_id=callback_id, text=text)
        except TelegramError:
            pass

    async def send_file(self, chat_id: int, kind: str, path: Path, caption: str | None = None, **extra: Any) -> dict:
        """kind: video | document | photo | audio. Fayl oqim bilan yuklanadi (xotiraga to'liq o'qilmaydi)."""
        method = {"video": "sendVideo", "document": "sendDocument", "photo": "sendPhoto", "audio": "sendAudio"}[kind]
        s = await self.session()
        form = aiohttp.FormData()
        form.add_field("chat_id", str(chat_id))
        if caption:
            form.add_field("caption", caption[:1000])
        for k, v in extra.items():
            if v is not None:
                form.add_field(k, json.dumps(v) if isinstance(v, (dict, list, bool)) else str(v))
        with open(path, "rb") as fh:
            form.add_field(kind, fh, filename=path.name)
            async with s.post(self.url(method), data=form, timeout=aiohttp.ClientTimeout(total=3 * 3600)) as r:
                data = await r.json(content_type=None)
        if not data.get("ok"):
            raise TelegramError(method, int(data.get("error_code") or 0), str(data.get("description")))
        return data["result"]

    async def download(self, file_id: str, dest: Path) -> Path:
        """Faylni yuklab oladi. O'z Bot API serverida fayl diskda tayyor turadi (umumiy volume) — shunchaki ko'chiriladi."""
        info = await self.call("getFile", _timeout=3600, file_id=file_id)
        fp = info.get("file_path") or ""
        dest.parent.mkdir(parents=True, exist_ok=True)
        if self.local and Path(fp).is_absolute():
            src = Path(fp)
            if src.exists():
                await asyncio.to_thread(shutil.copyfile, src, dest)
                return dest
            raise TelegramError("getFile", 0, f"fayl serverda bor, lekin bu konteynerdan ko'rinmayapti: {fp} (umumiy volume ulanganini tekshiring)")
        s = await self.session()
        async with s.get(f"{self.base}/file/bot{self.token}/{fp}", timeout=aiohttp.ClientTimeout(total=3600)) as r:
            if r.status != 200:
                raise TelegramError("download", r.status, await r.text())
            with open(dest, "wb") as out:
                async for chunk in r.content.iter_chunked(1 << 20):
                    out.write(chunk)
        return dest


def _split(text: str, limit: int = 4000) -> list[str]:
    out = []
    while len(text) > limit:
        cut = text.rfind("\n", 0, limit)
        if cut < limit // 2:
            cut = limit
        out.append(text[:cut])
        text = text[cut:].lstrip("\n")
    out.append(text)
    return out


def keyboard(rows: list[list[tuple[str, str]]]) -> dict:
    return {"inline_keyboard": [[{"text": t, "callback_data": d} for t, d in row] for row in rows]}
