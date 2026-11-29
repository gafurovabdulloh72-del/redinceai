"""Agent tsikli: Claude (Messages API) ↔ asboblar. Suhbat diskda saqlanadi — fikr-mulohaza kelganda davom etadi."""
from __future__ import annotations

import asyncio
import json
import logging
import os
from typing import Any

import anthropic

from .config import Config
from .jobs import Job
from .prompt import memory_system, static_system
from .tools import TOOLS, AgentIO, Executor

log = logging.getLogger("montajor.agent")

# Ixtiyoriy imkoniyatlar. API ulardan birini rad etsa (400), o'sha o'chirilib davom etiladi.
FEATURES = ("fallbacks", "compaction", "eager", "autocache")


class AgentStopped(Exception):
    """Foydalanuvchi /toxta bosdi."""


class BudgetPause(Exception):
    """Loyiha xarajat chegarasiga yetdi."""


def to_param(block: Any) -> dict:
    """Javob blokini keyingi so'rovga qaytariladigan (va JSON'da saqlanadigan) ko'rinishga o'tkazadi.

    Fikrlash (thinking) bloklari AYNAN o'zgarishsiz qaytarilishi shart — aks holda API rad etadi.
    """
    d = block.model_dump(mode="json", exclude_none=True) if hasattr(block, "model_dump") else dict(block)
    t = d.get("type")
    if t == "text":
        out = {"type": "text", "text": d.get("text", "")}
        if d.get("citations"):
            out["citations"] = d["citations"]
        return out
    if t == "tool_use":
        return {"type": "tool_use", "id": d["id"], "name": d["name"], "input": d.get("input") or {}}
    if t == "thinking":
        return {"type": "thinking", "thinking": d.get("thinking", ""), "signature": d.get("signature", "")}
    return d  # redacted_thinking, compaction, fallback va h.k. — o'zgarishsiz


class Agent:
    def __init__(self, cfg: Config, job: Job, io: AgentIO, client: anthropic.AsyncAnthropic | None = None):
        self.cfg, self.job, self.io = cfg, job, io
        kw: dict[str, Any] = {"max_retries": 4, "timeout": 900.0}
        if cfg.anthropic_base:
            kw["base_url"] = cfg.anthropic_base
        # Bulut sessiyada kalit MONTAJOR_CLAUDE_KEY nomi bilan beriladi (ANTHROPIC_API_KEY nomi sessiyaning o'ziga ta'sir qilmasin);
        # shu holatda manzil ham aniq ko'rsatiladi va muhitdagi boshqa Anthropic sozlamalari ishlatilmaydi.
        own = os.environ.get("MONTAJOR_CLAUDE_KEY", "").strip()
        if own:
            kw.update(api_key=own, auth_token=None)
            kw.setdefault("base_url", "https://api.anthropic.com")
        self.client = client or anthropic.AsyncAnthropic(**kw)
        self.exec = Executor(cfg, job, io)
        self.inbox: asyncio.Queue[str] = asyncio.Queue()
        self.stop = asyncio.Event()
        self._static = static_system()
        # Suhbat davomida `system` va `tools` bayt-bayt O'ZGARMASLIGI shart (fikrlash bloklari shu prefiksga bog'langan,
        # kesh ham shunga tayanadi). Shuning uchun xotira va imkoniyatlar loyiha boshida muzlatiladi.
        adir = job.dir / ".agent"
        adir.mkdir(parents=True, exist_ok=True)
        self._mem_path, self._seen_path, self._feat_path = adir / "memory.md", adir / "memory_seen.json", adir / "features.json"
        if not self._mem_path.exists():
            self._mem_path.write_text(memory_system(cfg), encoding="utf-8")
            self._seen_path.write_text(json.dumps(sorted(self._rule_lines())), encoding="utf-8")
        self._memory = self._mem_path.read_text(encoding="utf-8")
        self.features = set(json.loads(self._feat_path.read_text())) if self._feat_path.exists() else set(FEATURES)

    # ------------------------------------------------------------ so'rov
    def _request(self, messages: list[dict]) -> dict:
        f = self.features
        tools = [({k: v for k, v in t.items() if k != "eager_input_streaming"} if "eager" not in f else t) for t in TOOLS]
        betas = []
        req: dict[str, Any] = dict(
            model=self.cfg.model,
            max_tokens=32000,
            system=[
                {"type": "text", "text": self._static, "cache_control": {"type": "ephemeral", "ttl": "1h"}},
                {"type": "text", "text": self._memory},
            ],
            tools=tools,
            messages=messages,
            thinking={"type": "adaptive"},
            output_config={"effort": self.cfg.effort},
        )
        if "autocache" in f:
            req["cache_control"] = {"type": "ephemeral"}  # suhbat dumini avtomatik keshlash
        if "compaction" in f:  # uzoq ishda eski kontekst server tomonda jamlanadi
            betas.append("compact-2026-01-12")
            req["context_management"] = {"edits": [{"type": "compact_20260112"}]}
        if "fallbacks" in f:  # xavfsizlik filtri rad etsa — zaxira modelda qayta ishlanadi
            betas.append("server-side-fallback-2026-07-01")
            req["fallbacks"] = "default"
        if betas:
            req["betas"] = betas
        return req

    async def _call(self, messages: list[dict]):
        json_fail = 0
        net_fail = 0
        while True:
            try:
                async with self.client.beta.messages.stream(**self._request(messages)) as stream:
                    return await stream.get_final_message()
            except ValueError:
                # SDK asbob kirishidagi JSON'ni umuman o'qiy olmadi — navbatni qayta so'raymiz (cheklangan)
                json_fail += 1
                if json_fail > 2:
                    raise
            except anthropic.BadRequestError as e:
                msg = str(e)
                if "different conversation" in msg or "prefix_mismatch_behavior" in msg:
                    # Tarix prefiksi o'zgargan (masalan bot yangilanib, ko'rsatma matni almashgan): hujjatdagi bir martalik
                    # tiklash — barcha fikrlash bloklarini olib tashlab qayta so'raymiz.
                    if not _strip_thinking(messages):
                        raise
                    self.job.save_messages(messages)
                    self.job.log("fikrlash bloklari olib tashlandi (prefiks o'zgargan)")
                    continue
                dropped = self._degrade(msg)
                if not dropped:
                    raise
                self._feat_path.write_text(json.dumps(sorted(self.features)))
                log.warning("API rad etdi, %s o'chirildi: %s", dropped, e)
                self.job.log(f"imkoniyat o'chirildi: {dropped} ({e})")
            except anthropic.RateLimitError:
                net_fail += 1
                if net_fail > 6:
                    raise
                await self.io.status("Claude API band (limit) — biroz kutyapman…")
                await asyncio.sleep(min(120, 15 * net_fail))
            except (anthropic.APIConnectionError, anthropic.InternalServerError):
                net_fail += 1
                if net_fail > 6:
                    raise
                await asyncio.sleep(min(60, 5 * net_fail))

    def _degrade(self, err: str) -> str | None:
        """400 xatosida qaysi ixtiyoriy imkoniyat aybdorligini taxmin qilib o'chiradi (har biri bir marta)."""
        low = err.lower()
        hints = [("fallbacks", ("fallback",)), ("compaction", ("compact", "context_management")),
                 ("eager", ("eager_input_streaming",)), ("autocache", ("cache_control",))]
        for name, keys in hints:
            if name in self.features and any(k in low for k in keys):
                self.features.discard(name)
                return name
        # Aniq aytilmagan bo'lsa — beta imkoniyatlarni birma-bir o'chirib ko'ramiz
        for name in ("fallbacks", "compaction", "eager"):
            if name in self.features and ("beta" in low or "extra inputs" in low or "unexpected" in low or "unknown" in low):
                self.features.discard(name)
                return name
        return None

    # ------------------------------------------------------------ tsikl
    def _drain(self) -> list[dict]:
        out = []
        while not self.inbox.empty():
            out.append({"type": "text", "text": "[Foydalanuvchidan ish davomida yangi xabar]\n" + self.inbox.get_nowait()})
        return out

    def _rule_lines(self) -> set[str]:
        out: set[str] = set()
        for f in self.cfg.bilim_dir.glob("*.md") if self.cfg.bilim_dir.exists() else []:
            out |= {ln.strip() for ln in f.read_text(encoding="utf-8").splitlines() if ln.strip().startswith("- ")}
        return out

    def _new_rules(self) -> list[str]:
        """Loyiha boshlangandan keyin (boshqa ishlarda) o'rganilgan qoidalar — `system` ga emas, yangi xabarga qo'shiladi."""
        seen = set(json.loads(self._seen_path.read_text(encoding="utf-8"))) if self._seen_path.exists() else set()
        return sorted(self._rule_lines() - seen)

    async def run(self, user_text: str) -> str:
        """Bitta foydalanuvchi so'rovini oxirigacha bajaradi. Yakuniy javob matnini qaytaradi."""
        fresh = self._new_rules()
        if fresh:
            user_text += "\n\n[Shu loyiha boshlangandan keyin o'rganilgan qoidalar — ularga ham amal qiling]\n" + "\n".join(fresh)
        try:
            return await self._run(user_text)
        finally:
            self._seen_path.write_text(json.dumps(sorted(self._rule_lines())), encoding="utf-8")

    async def _run(self, user_text: str) -> str:
        job = self.job
        messages = job.load_messages()
        content: list[dict] = [{"type": "text", "text": user_text}]
        if messages and messages[-1]["role"] == "user":
            # Oldingi urinish uzilgan (masalan qayta ishga tushish): javobsiz asbob natijalari ustiga qo'shamiz
            messages[-1]["content"] = _as_list(messages[-1]["content"]) + content
        else:
            messages.append({"role": "user", "content": content})
        job.save_messages(messages)
        turns = 0
        while True:
            if self.stop.is_set():
                raise AgentStopped()
            if job.cost_usd > self.cfg.max_usd + job.budget_bonus:
                raise BudgetPause()
            turns += 1
            if turns > self.cfg.max_turns:
                return "Qadamlar chegarasiga yetdim. «davom et» deb yozsangiz, davom ettiraman."
            resp = await self._call(messages)
            job.add_usage(resp.usage)
            messages.append({"role": "assistant", "content": [to_param(b) for b in resp.content]})
            job.save_messages(messages)
            job.save()

            text = "\n".join(b.text for b in resp.content if b.type == "text").strip()
            if resp.stop_reason == "refusal":
                job.log(f"refusal: {getattr(resp, 'stop_details', None)}")
                return (text + "\n\n" if text else "") + "⚠️ Model bu so'rovni xavfsizlik sababli bajarmadi. So'rovni boshqacha ifodalab ko'ring."
            if resp.stop_reason == "pause_turn":
                continue
            uses = [b for b in resp.content if b.type == "tool_use"]
            if not uses:
                if resp.stop_reason == "max_tokens":
                    messages.append({"role": "user", "content": [{"type": "text", "text": "Javob uzunlik chegarasida kesildi — qisqaroq davom eting."}]})
                    continue
                extra = self._drain()
                if extra:  # agent tugatayotganda yangi xabar kelgan — uni ham ko'rsin
                    messages.append({"role": "user", "content": extra})
                    job.save_messages(messages)
                    continue
                return text or "Tayyor."

            results: list[dict] = []
            truncated = resp.stop_reason == "max_tokens"
            for u in uses:
                if self.stop.is_set():
                    # To'xtatilgan bo'lsa ham har tool_use ga javob yoziladi (suhbat tarixi buzilmasin)
                    results.append({"type": "tool_result", "tool_use_id": u.id, "is_error": True, "content": "Foydalanuvchi ishni to'xtatdi."})
                    continue
                if truncated:
                    results.append({"type": "tool_result", "tool_use_id": u.id, "is_error": True,
                                    "content": "Asbob kirishi uzunlik chegarasida kesilgan — bajarilmadi. Kichikroq bo'laklarda qayta chaqiring."})
                    continue
                job.log(f"asbob: {u.name} {json.dumps(u.input, ensure_ascii=False)[:300]}")
                out, is_err = await self.exec.run(u.name, u.input)
                res: dict[str, Any] = {"type": "tool_result", "tool_use_id": u.id, "content": out}
                if is_err:
                    res["is_error"] = True
                results.append(res)
            # Barcha natijalar BITTA user xabarida; ish davomida kelgan xabarlar shu yerga qo'shiladi
            messages.append({"role": "user", "content": results + self._drain()})
            job.save_messages(messages)
            if self.stop.is_set():
                raise AgentStopped()

    def cancel(self) -> None:
        self.stop.set()
        self.exec.kill()


def _strip_thinking(messages: list[dict]) -> bool:
    found = False
    for m in messages:
        if m["role"] == "assistant" and isinstance(m["content"], list):
            kept = [b for b in m["content"] if b.get("type") not in ("thinking", "redacted_thinking")]
            if len(kept) != len(m["content"]):
                found = True
                m["content"] = kept or [{"type": "text", "text": "…"}]
    return found


def _as_list(content: Any) -> list[dict]:
    return content if isinstance(content, list) else [{"type": "text", "text": str(content)}]
