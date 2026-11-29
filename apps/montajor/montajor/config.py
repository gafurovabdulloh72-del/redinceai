"""Sozlamalar (faqat muhit o'zgaruvchilaridan)."""
from __future__ import annotations

import os
from dataclasses import dataclass, field
from pathlib import Path

APP = Path(__file__).resolve().parents[1]
CLOUD_API = "https://api.telegram.org"

# Opus 5.5 narxi ($/1M token) — xarajatni taxminlash uchun; model almashsa MONTAJOR_PRICE_* bilan o'zgartiring
PRICE_IN = float(os.environ.get("MONTAJOR_PRICE_IN", "4"))
PRICE_OUT = float(os.environ.get("MONTAJOR_PRICE_OUT", "20"))


def _ids(raw: str) -> set[int]:
    return {int(x) for x in raw.replace(";", ",").split(",") if x.strip().lstrip("-").isdigit()}


@dataclass
class Config:
    bot_token: str = field(default_factory=lambda: os.environ.get("MONTAJOR_BOT_TOKEN", ""))
    api_base: str = field(default_factory=lambda: os.environ.get("TELEGRAM_API_BASE", CLOUD_API).rstrip("/"))
    owner_ids: set[int] = field(default_factory=lambda: _ids(os.environ.get("MONTAJOR_OWNER_ID", "")))
    model: str = field(default_factory=lambda: os.environ.get("MONTAJOR_MODEL", "claude-opus-5-5"))
    effort: str = field(default_factory=lambda: os.environ.get("MONTAJOR_EFFORT", "high"))
    data: Path = field(default_factory=lambda: Path(os.environ.get("MONTAJOR_DATA", APP / "data")).resolve())
    max_usd: float = field(default_factory=lambda: float(os.environ.get("MONTAJOR_MAX_USD", "12")))
    max_turns: int = field(default_factory=lambda: int(os.environ.get("MONTAJOR_MAX_TURNS", "300")))
    bash_timeout: int = field(default_factory=lambda: int(os.environ.get("MONTAJOR_BASH_TIMEOUT", "5400")))
    anthropic_base: str | None = field(default_factory=lambda: os.environ.get("MONTAJOR_ANTHROPIC_BASE_URL") or None)

    @property
    def local_api(self) -> bool:
        """True — o'z Bot API serverimiz (2 GB gacha fayl); False — Telegram buluti (20 MB qabul / 50 MB yuborish)."""
        return not self.api_base.startswith(CLOUD_API)

    @property
    def max_download(self) -> int:
        return 2000 * 1024 * 1024 if self.local_api else 20 * 1024 * 1024

    @property
    def max_upload(self) -> int:
        return 2000 * 1024 * 1024 if self.local_api else 50 * 1024 * 1024

    @property
    def jobs_dir(self) -> Path:
        return self.data / "jobs"

    @property
    def bilim_dir(self) -> Path:
        return self.data / "bilim"

    @property
    def music_dir(self) -> Path:
        return self.data / "musiqa"

    def ensure_dirs(self) -> None:
        for d in (self.jobs_dir, self.bilim_dir, self.music_dir):
            d.mkdir(parents=True, exist_ok=True)
