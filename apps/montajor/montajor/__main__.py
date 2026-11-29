"""Ishga tushirish: python -m montajor"""
from __future__ import annotations

import asyncio
import logging
import sys

from .bot import Bot
from .config import Config


def main() -> None:
    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(name)s: %(message)s")
    logging.getLogger("httpx").setLevel(logging.WARNING)
    cfg = Config()
    if not cfg.bot_token:
        sys.exit("MONTAJOR_BOT_TOKEN sozlanmagan (BotFather bergan token).")
    bot = Bot(cfg)
    try:
        asyncio.run(bot.run())
    except KeyboardInterrupt:
        pass


if __name__ == "__main__":
    main()
