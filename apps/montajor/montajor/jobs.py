"""Loyiha (job) papkalari va holatini saqlash."""
from __future__ import annotations

import json
import re
import time
from dataclasses import dataclass, field
from pathlib import Path

from .config import PRICE_IN, PRICE_OUT, Config


def _slug(s: str) -> str:
    s = re.sub(r"[^\w-]+", "-", s.lower(), flags=re.ASCII).strip("-")
    return s[:32] or "loyiha"


def safe_name(name: str) -> str:
    """Fayl nomi: yo'l bo'laklari va g'alati belgilarsiz."""
    name = Path(name).name
    name = re.sub(r"[^\w.\- ]+", "_", name, flags=re.UNICODE).strip(" .")
    return name[:120] or "fayl"


@dataclass
class Job:
    dir: Path
    chat_id: int
    id: str
    status: str = "draft"  # draft | running | done | error | stopped
    title: str = ""
    brief: list[str] = field(default_factory=list)
    files: list[dict] = field(default_factory=list)  # {name, kind, size}
    usage: dict = field(default_factory=lambda: {"in": 0, "out": 0, "cache_read": 0, "cache_write": 0, "turns": 0})
    created: float = field(default_factory=time.time)
    budget_bonus: float = 0.0

    @property
    def inbox(self) -> Path:
        return self.dir / "kirish"

    @property
    def messages_path(self) -> Path:
        return self.dir / ".agent" / "messages.json"

    def save(self) -> None:
        self.dir.mkdir(parents=True, exist_ok=True)
        (self.dir / ".agent").mkdir(exist_ok=True)
        data = {k: getattr(self, k) for k in ("chat_id", "id", "status", "title", "brief", "files", "usage", "created", "budget_bonus")}
        tmp = self.dir / ".agent" / "job.json.tmp"
        tmp.write_text(json.dumps(data, ensure_ascii=False, indent=2), encoding="utf-8")
        tmp.replace(self.dir / ".agent" / "job.json")

    @classmethod
    def load(cls, d: Path) -> "Job | None":
        f = d / ".agent" / "job.json"
        if not f.exists():
            return None
        data = json.loads(f.read_text(encoding="utf-8"))
        return cls(dir=d, **data)

    def load_messages(self) -> list[dict]:
        if self.messages_path.exists():
            return json.loads(self.messages_path.read_text(encoding="utf-8"))
        return []

    def save_messages(self, messages: list[dict]) -> None:
        self.messages_path.parent.mkdir(parents=True, exist_ok=True)
        tmp = self.messages_path.with_suffix(".tmp")
        tmp.write_text(json.dumps(messages, ensure_ascii=False), encoding="utf-8")
        tmp.replace(self.messages_path)

    def log(self, line: str) -> None:
        (self.dir / ".agent").mkdir(parents=True, exist_ok=True)
        with open(self.dir / ".agent" / "log.txt", "a", encoding="utf-8") as fh:
            fh.write(time.strftime("%H:%M:%S ") + line.rstrip() + "\n")

    def add_usage(self, usage) -> None:
        u = self.usage
        u["in"] += int(getattr(usage, "input_tokens", 0) or 0)
        u["out"] += int(getattr(usage, "output_tokens", 0) or 0)
        u["cache_read"] += int(getattr(usage, "cache_read_input_tokens", 0) or 0)
        u["cache_write"] += int(getattr(usage, "cache_creation_input_tokens", 0) or 0)
        u["turns"] += 1

    @property
    def cost_usd(self) -> float:
        """Taxminiy xarajat: kesh o'qish 0.05×, kesh yozish 1.25× (kirish narxiga nisbatan)."""
        u = self.usage
        return (u["in"] * PRICE_IN + u["cache_write"] * PRICE_IN * 1.25 + u["cache_read"] * PRICE_IN * 0.05 + u["out"] * PRICE_OUT) / 1e6


class JobStore:
    def __init__(self, cfg: Config):
        self.cfg = cfg

    def create(self, chat_id: int, title: str = "") -> Job:
        base = time.strftime("%Y%m%d-%H%M%S")
        jid = f"{base}-{_slug(title)}" if title else base
        d = self.cfg.jobs_dir / jid
        n = 1
        while d.exists():
            n += 1
            d = self.cfg.jobs_dir / f"{jid}-{n}"
        job = Job(dir=d, chat_id=chat_id, id=d.name, title=title)
        job.inbox.mkdir(parents=True, exist_ok=True)
        job.save()
        return job

    def latest(self, chat_id: int) -> Job | None:
        best = None
        if not self.cfg.jobs_dir.exists():
            return None
        for d in sorted(self.cfg.jobs_dir.iterdir(), reverse=True):
            if d.is_dir():
                j = Job.load(d)
                if j and j.chat_id == chat_id:
                    best = j
                    break
        return best
