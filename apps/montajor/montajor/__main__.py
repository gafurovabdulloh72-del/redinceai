"""Ishga tushirish: python -m montajor"""
from __future__ import annotations

import asyncio
import logging
import os
import sys
from logging.handlers import RotatingFileHandler

from .bot import Bot
from .config import Config
from .telegram import TelegramError


def main() -> None:
    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(name)s: %(message)s")
    logging.getLogger("httpx").setLevel(logging.WARNING)
    logging.getLogger("telethon").setLevel(logging.WARNING)
    if os.environ.get("MONTAJOR_LOG"):  # ko'chma variant: jurnal faylga ham yoziladi (muammo bo'lsa shu fayl yuboriladi)
        fh = RotatingFileHandler(os.environ["MONTAJOR_LOG"], maxBytes=2_000_000, backupCount=2, encoding="utf-8")
        fh.setFormatter(logging.Formatter("%(asctime)s %(levelname)s %(name)s: %(message)s"))
        logging.getLogger().addHandler(fh)
    cfg = Config()
    if not cfg.bot_token:
        sys.exit("MONTAJOR_BOT_TOKEN sozlanmagan (BotFather bergan token).")
    bot = Bot(cfg)

    async def run() -> None:
        try:
            await bot.run()
        finally:
            await bot.tg.close()

    try:
        asyncio.run(run())
    except KeyboardInterrupt:
        pass
    except TelegramError as e:
        if e.code in (401, 404):  # token noto'g'ri — qayta urinish foydasiz
            print("\n❌ Telegram bot tokeni noto'g'ri (MONTAJOR_BOT_TOKEN). @BotFather bergan tokenni tekshiring.", flush=True)
            sys.exit(2)
        raise


if __name__ == "__main__":
    main()
