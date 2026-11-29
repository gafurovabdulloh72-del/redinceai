"""Tizim ko'rsatmasi: o'zgarmas qism (keshlanadi) + o'rganilgan qoidalar (o'zgaruvchan)."""
from __future__ import annotations

import time
from pathlib import Path

from .config import APP, Config

PROMPTS = APP / "prompts"
MEMORY_FILES = {
    "qoida": ("qoidalar.md", "Yangi qoidalar (Abdulloh aytgan, hamma ishda)"),
    "rad": ("rad-etilganlar.md", "Rad etilgan yechimlar (QAYTARMANG)"),
    "mijoz": ("mijozlar.md", "Mijozlarga xos yangi qoidalar"),
    "saboq": ("saboqlar.md", "Texnik saboqlar"),
}


def static_system() -> str:
    """Agent ko'rsatmasi + asboblar qo'llanmasi + Abdulloh bilim kitobi. Bayt-bayt o'zgarmas bo'lishi shart (kesh)."""
    parts = [(PROMPTS / "tizim.md").read_text(encoding="utf-8"), (PROMPTS / "asboblar.md").read_text(encoding="utf-8")]
    bilim = PROMPTS / "bilim.md"
    if bilim.exists():
        parts.append("# ABDULLOH BILIM KITOBI (to'liq)\n\n" + bilim.read_text(encoding="utf-8"))
    return "\n\n---\n\n".join(parts)


def memory_system(cfg: Config) -> str:
    """O'rganish halqasi: bot ishlagan sari to'planadigan qoidalar. Bilim kitobidan USTUN (yangiroq)."""
    out = []
    for fname, title in MEMORY_FILES.values():
        f = cfg.bilim_dir / fname
        if f.exists() and f.read_text(encoding="utf-8").strip():
            out.append(f"## {title}\n{f.read_text(encoding='utf-8').strip()}")
    if not out:
        return "# O'RGANILGAN QOIDALAR\n(hozircha yo'q)"
    return "# O'RGANILGAN QOIDALAR (bilim kitobidan keyin aytilgan — ustun turadi)\n\n" + "\n\n".join(out)


def remember(cfg: Config, kind: str, text: str, client: str | None = None) -> str:
    fname, _ = MEMORY_FILES[kind]
    cfg.bilim_dir.mkdir(parents=True, exist_ok=True)
    line = f"- {time.strftime('%Y-%m-%d')}: " + (f"[{client}] " if client else "") + " ".join(text.split())
    with open(cfg.bilim_dir / fname, "a", encoding="utf-8") as fh:
        fh.write(line + "\n")
    return line


def now_tashkent() -> str:
    """Toshkent vaqti (UTC+5) — foydalanuvchiga soat shu bo'yicha aytiladi."""
    return time.strftime("%Y-%m-%d %H:%M", time.gmtime(time.time() + 5 * 3600))
