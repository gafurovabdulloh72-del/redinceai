"""Agent asboblari: ta'riflari (Claude ko'radi) va bajaruvchilari (shu serverda ishlaydi)."""
from __future__ import annotations

import asyncio
import base64
import io
import json
import os
import shutil
import signal
import subprocess
import sys
import time
from pathlib import Path
from typing import Any, Awaitable, Callable, Protocol

from .config import APP, Config
from .jobs import Job
from .prompt import remember

TOOLKIT_BIN = APP / "toolkit" / "bin"
MAX_OUT = 14000
IMAGE_EXT = {".jpg", ".jpeg", ".png", ".webp"}
VIDEO_EXT = {".mp4", ".mov", ".m4v", ".webm"}


class AgentIO(Protocol):
    """Agentning foydalanuvchi bilan aloqasi (Telegram yoki sinov)."""

    async def progress(self, text: str) -> None: ...
    async def status(self, text: str) -> None: ...
    async def ask(self, question: str, options: list[str] | None) -> str: ...
    async def send_file(self, path: Path, caption: str | None, kind: str) -> str: ...


def _custom(name: str, description: str, props: dict, required: list[str]) -> dict:
    return {
        "name": name,
        "description": description,
        "eager_input_streaming": True,
        "input_schema": {"type": "object", "properties": props, "required": required, "additionalProperties": False},
    }


TOOLS: list[dict] = [
    {"type": "bash_20250124", "name": "bash"},
    {"type": "text_editor_20250728", "name": "str_replace_based_edit_tool"},
    _custom(
        "view_images",
        "Rasm fayllarini (kadr, kontakt-varaq, avatar) ko'zing bilan ko'rish. Har sahna va o'tishni tekshirishda, b-roll tanlashda shuni ishlat. "
        "Yo'llar loyiha papkasiga nisbatan. Bir chaqiruvda 8 tagacha.",
        {"paths": {"type": "array", "items": {"type": "string"}, "minItems": 1, "maxItems": 8}},
        ["paths"],
    ),
    _custom(
        "send_progress",
        "Foydalanuvchiga qisqa holat xabari (Telegram). Uzoq ishda har yirik qadamda: nima bo'lyapti va Toshkent vaqti bilan qachon tugaydi. "
        "1–3 jumla, o'zbekcha. Yakuniy javob uchun EMAS.",
        {"text": {"type": "string"}},
        ["text"],
    ),
    _custom(
        "ask_user",
        "Foydalanuvchidan savol so'rash va javobini kutish. Faqat qaytarib bo'lmaydigan qaror, pul/kredit yoki sensiz bilib bo'lmaydigan narsa "
        "(brend nomi, telefon, yozma rozilik) uchun; qolganida aniq taxmin qilib, aytib ket. options — tugma sifatida chiqadigan 2–4 qisqa variant.",
        {"question": {"type": "string"}, "options": {"type": "array", "items": {"type": "string"}, "maxItems": 4}},
        ["question"],
    ),
    _custom(
        "send_preview",
        "Foydalanuvchiga oraliq fayl yuborish: dizayn kadri (tasdiq uchun), uslub katalogi rasmi, qisqa demo. Yakuniy video uchun EMAS — unga `deliver`.",
        {"path": {"type": "string"}, "caption": {"type": "string"}},
        ["path"],
    ),
    _custom(
        "deliver",
        "Yakuniy videoni foydalanuvchiga yuborish. FAQAT QC dan o'tgan fayl (`mt finish`/`mt qc` → ✅) qabul qilinadi — aks holda rad etiladi. "
        "video — out/…_1080.mp4 (Instagram nusxasi); master — ixtiyoriy 4K fayl (hujjat sifatida ketadi); "
        "ig_caption — Instagram post matni (iliq o'zbekcha, reklama ohangisiz, 3–6 heshteg).",
        {"video": {"type": "string"}, "master": {"type": "string"}, "ig_caption": {"type": "string"}},
        ["video", "ig_caption"],
    ),
    _custom(
        "remember",
        "O'rganish halqasi: Abdulloh yangi qoida, rad etish yoki mijozga xos talab aytganda O'SHA ZAHOTI yozib qo'y — keyingi barcha ishlarda yuklanadi. "
        "Faqat u aytganini yoz (o'z taxminingni emas). kind: qoida (umumiy) | rad (rad etilgan yechim va o'rniga nima) | mijoz (client majburiy) | saboq (texnik xato→yechim).",
        {"kind": {"type": "string", "enum": ["qoida", "rad", "mijoz", "saboq"]}, "text": {"type": "string"}, "client": {"type": "string"}},
        ["kind", "text"],
    ),
]

ToolResult = tuple[Any, bool]  # (content, is_error)
WINDOWS = os.name == "nt"


def find_bash() -> str:
    """Buyruqlar bash'da bajariladi. Windows'da — ko'chma Git Bash (MONTAJOR_BASH yoki PATH)."""
    forced = os.environ.get("MONTAJOR_BASH")
    if forced and Path(forced).exists():
        return forced
    found = shutil.which("bash")
    if found and not (WINDOWS and "system32" in found.lower()):  # System32\bash.exe — WSL, u kerak emas
        return found
    raise RuntimeError("bash topilmadi" + (" — ko'chma Git Bash o'rnatilmagan (Montajor.bat ni qayta ishga tushiring)" if WINDOWS else ""))


def validate(name: str, args: Any) -> str | None:
    """Eager streaming'da server kirishni tekshirmaydi — sxemaga mosligini o'zimiz tekshiramiz."""
    if not isinstance(args, dict):
        return "kirish obyekt emas"
    spec = next((t for t in TOOLS if t.get("name") == name and "input_schema" in t), None)
    if spec is None:
        return None
    props = spec["input_schema"]["properties"]
    for req in spec["input_schema"]["required"]:
        if req not in args:
            return f"`{req}` maydoni yo'q"
    for k, v in args.items():
        if k not in props:
            return f"noma'lum maydon `{k}`"
        t = props[k]["type"]
        if t == "string" and not isinstance(v, str):
            return f"`{k}` matn bo'lishi kerak"
        if t == "array" and not (isinstance(v, list) and all(isinstance(x, str) for x in v)):
            return f"`{k}` matnlar ro'yxati bo'lishi kerak"
    return None


class Executor:
    def __init__(self, cfg: Config, job: Job, io_: AgentIO):
        self.cfg, self.job, self.io = cfg, job, io_
        self.root = job.dir.resolve()
        self.delivered: list[str] = []
        self._proc: asyncio.subprocess.Process | None = None

    # ------------------------------------------------------------ yo'llar
    def _resolve(self, raw: str, write: bool = False) -> Path:
        """Model bergan yo'l ishonchsiz: loyiha papkasidan chiqmasin (o'qish uchun asboblar/qo'llanma ham ochiq)."""
        p = Path(raw)
        p = (p if p.is_absolute() else self.root / p).resolve()
        if p == self.root or self.root in p.parents:
            return p
        if not write and any(base in p.parents or p == base for base in (APP / "toolkit", APP / "prompts", APP / "remotion" / "src", self.cfg.bilim_dir, self.cfg.music_dir)):
            return p
        raise PermissionError(f"yo'l loyiha papkasidan tashqarida: {raw}")

    # ------------------------------------------------------------ bash
    def _env(self) -> dict[str, str]:
        keep = ("HOME", "LANG", "LC_ALL", "SYSTEMROOT", "SystemRoot", "TEMP", "TMP", "USERPROFILE", "APPDATA", "LOCALAPPDATA", "COMSPEC", "PATHEXT",
                "NUMBER_OF_PROCESSORS", "MONTAJOR_BASH", "MSYS", "CHERE_INVOKING", "HTTPS_PROXY", "https_proxy", "NO_PROXY", "no_proxy", "SSL_CERT_FILE", "REQUESTS_CA_BUNDLE",
                "NODE_EXTRA_CA_CERTS", "GEMINI_API_KEY", "HF_HOME", "MONTAJOR_BROWSER", "MONTAJOR_WHISPER_MODEL", "MONTAJOR_MODELS",
                "MONTAJOR_BUNDLE_DIR", "MONTAJOR_GEMINI_MODEL", "MONTAJOR_PYTHON")
        env = {k: os.environ[k] for k in keep if k in os.environ}
        # Maxfiy kalitlar (Claude, Telegram) buyruq muhitiga ATAYLAB berilmaydi.
        env.update(
            PATH=f"{TOOLKIT_BIN}{os.pathsep}{os.environ.get('PATH', '/usr/local/bin:/usr/bin:/bin')}",
            TZ="Asia/Tashkent",
            PYTHONUNBUFFERED="1",
            PYTHONIOENCODING="utf-8",
            PYTHONUTF8="1",
            GLOG_minloglevel="2",
            HF_HUB_DISABLE_XET="1",  # nutq modeli oddiy HTTP bilan yuklanadi (qo'shimcha xostlarsiz)
            HF_HUB_DISABLE_TELEMETRY="1",
            TF_CPP_MIN_LOG_LEVEL="3",
            MONTAJOR_JOB=str(self.root),
            MONTAJOR_TOOLKIT=str(APP / "toolkit"),
            PYTHONPATH=str(APP / "toolkit"),
        )
        env.setdefault("LANG", "C.UTF-8")
        env.setdefault("HOME", str(self.root))
        return env

    async def bash(self, args: dict) -> ToolResult:
        if args.get("restart"):
            return "Qobiq qayta ishga tushdi (har buyruq baribir alohida, loyiha papkasida bajariladi).", False
        cmd = args.get("command")
        if not isinstance(cmd, str) or not cmd.strip():
            return "command bo'sh", True
        self.job.log(f"$ {cmd[:2000]}")
        t0 = time.time()
        # Alohida jarayon guruhi: to'xtatilganda butun daraxt (ffmpeg, node, brauzer) birga o'chadi
        group: dict[str, Any] = {"creationflags": subprocess.CREATE_NEW_PROCESS_GROUP} if WINDOWS else {"start_new_session": True}
        proc = await asyncio.create_subprocess_exec(
            find_bash(), "-c", cmd, cwd=self.root, env=self._env(), stdin=asyncio.subprocess.DEVNULL,
            stdout=asyncio.subprocess.PIPE, stderr=asyncio.subprocess.STDOUT, **group,
        )
        self._proc = proc
        chunks: list[str] = []
        size = 0
        last_status = 0.0

        async def pump() -> None:
            nonlocal size, last_status
            assert proc.stdout
            while True:
                line = await proc.stdout.readline()
                if not line:
                    break
                s = line.decode("utf-8", "replace")
                if s.startswith("PROGRESS "):
                    if time.time() - last_status > 6:
                        last_status = time.time()
                        await self.io.status(s[9:].strip())
                    continue
                size += len(s)
                chunks.append(s)
                if size > 400_000:  # xotira himoyasi: o'rtasini tashlaymiz
                    del chunks[40:-200]
                    size = sum(len(c) for c in chunks)

        timed_out = False
        try:
            await asyncio.wait_for(pump(), timeout=self.cfg.bash_timeout)
            await proc.wait()
        except asyncio.TimeoutError:
            timed_out = True
            self.kill()
            await proc.wait()
        except asyncio.CancelledError:
            self.kill()
            raise
        finally:
            self._proc = None
        out = "".join(chunks)
        if len(out) > MAX_OUT:
            out = out[:3500] + f"\n… [{len(out) - MAX_OUT} belgi qisqartirildi] …\n" + out[-(MAX_OUT - 3500):]
        dt = time.time() - t0
        tail = f"\n[chiqish kodi {proc.returncode}, {dt:.0f}s]" if proc.returncode or dt > 20 else ""
        if timed_out:
            return out + f"\n[VAQT TUGADI: {self.cfg.bash_timeout}s — buyruq to'xtatildi. Ishni bo'laklarga bo'ling.]", True
        self.job.log(f"  → kod {proc.returncode}, {dt:.0f}s")
        return (out.strip() or "(chiqish yo'q)") + tail, proc.returncode != 0

    def kill(self) -> None:
        p = self._proc
        if p and p.returncode is None:
            try:
                if WINDOWS:
                    subprocess.run(["taskkill", "/T", "/F", "/PID", str(p.pid)], capture_output=True)
                else:
                    os.killpg(p.pid, signal.SIGKILL)
            except (ProcessLookupError, OSError):
                pass

    # ------------------------------------------------------------ matn muharriri
    async def editor(self, a: dict) -> ToolResult:
        cmd = a.get("command")
        try:
            path = self._resolve(str(a.get("path", "")), write=cmd != "view")
        except PermissionError as e:
            return str(e), True
        try:
            if cmd == "view":
                if path.is_dir():
                    items = sorted(path.iterdir())[:200]
                    return "\n".join(("📁 " if p.is_dir() else "   ") + p.name for p in items) or "(bo'sh)", False
                text = path.read_text(encoding="utf-8", errors="replace")
                lines = text.splitlines()
                lo, hi = 1, len(lines)
                vr = a.get("view_range")
                if isinstance(vr, list) and len(vr) == 2:
                    lo, hi = max(1, int(vr[0])), (len(lines) if int(vr[1]) == -1 else min(len(lines), int(vr[1])))
                body = "\n".join(f"{i:5d}\t{lines[i - 1]}" for i in range(lo, hi + 1))
                if len(body) > 60000:
                    body = body[:60000] + "\n… [qisqartirildi — view_range bilan o'qing]"
                return body or "(bo'sh fayl)", False
            if cmd == "create":
                path.parent.mkdir(parents=True, exist_ok=True)
                if path.exists():
                    path.with_name(path.name + ".bak").write_bytes(path.read_bytes())
                path.write_text(str(a.get("file_text", "")), encoding="utf-8")
                return f"Yozildi: {path.relative_to(self.root)}", False
            if cmd == "str_replace":
                text = path.read_text(encoding="utf-8")
                old, new = str(a.get("old_str", "")), str(a.get("new_str", ""))
                n = text.count(old) if old else 0
                if n != 1:
                    return f"old_str {n} marta topildi (aynan 1 marta bo'lishi kerak)", True
                path.write_text(text.replace(old, new, 1), encoding="utf-8")
                return "Almashtirildi.", False
            if cmd == "insert":
                lines = path.read_text(encoding="utf-8").split("\n")
                at = int(a.get("insert_line", 0))
                lines[at:at] = str(a.get("insert_text", a.get("new_str", ""))).split("\n")
                path.write_text("\n".join(lines), encoding="utf-8")
                return "Qo'shildi.", False
            return f"noma'lum buyruq: {cmd}", True
        except FileNotFoundError:
            return f"fayl topilmadi: {a.get('path')}", True
        except (OSError, ValueError) as e:
            return f"xato: {e}", True

    # ------------------------------------------------------------ rasmlar
    async def view_images(self, a: dict) -> ToolResult:
        from PIL import Image

        content: list[dict] = []
        for raw in a["paths"]:
            try:
                p = self._resolve(raw)
                if p.suffix.lower() not in IMAGE_EXT:
                    content.append({"type": "text", "text": f"{raw}: rasm emas (video uchun avval `mt sheet` / `mt frames`)"})
                    continue
                im = Image.open(p).convert("RGB")
                im.thumbnail((1568, 1568))
                buf = io.BytesIO()
                im.save(buf, "JPEG", quality=85)
                content.append({"type": "text", "text": f"{raw} ({im.width}×{im.height}):"})
                content.append({"type": "image", "source": {"type": "base64", "media_type": "image/jpeg", "data": base64.b64encode(buf.getvalue()).decode()}})
            except (OSError, PermissionError) as e:
                content.append({"type": "text", "text": f"{raw}: ochilmadi ({e})"})
        return content, not any(c["type"] == "image" for c in content)

    # ------------------------------------------------------------ foydalanuvchi bilan aloqa
    async def send_progress(self, a: dict) -> ToolResult:
        await self.io.progress(a["text"])
        return "Yuborildi.", False

    async def ask_user(self, a: dict) -> ToolResult:
        answer = await self.io.ask(a["question"], a.get("options") or None)
        return f"Foydalanuvchi javobi: {answer}", False

    async def send_preview(self, a: dict) -> ToolResult:
        try:
            p = self._resolve(a["path"])
        except PermissionError as e:
            return str(e), True
        if not p.is_file():
            return f"fayl topilmadi: {a['path']}", True
        ext = p.suffix.lower()
        kind = "photo" if ext in IMAGE_EXT else "video" if ext in VIDEO_EXT else "document"
        return await self.io.send_file(p, a.get("caption"), kind), False

    async def deliver(self, a: dict) -> ToolResult:
        try:
            video = self._resolve(a["video"])
            master = self._resolve(a["master"]) if a.get("master") else None
        except PermissionError as e:
            return str(e), True
        for f in (video, master):
            if f is None:
                continue
            if not f.is_file():
                return f"fayl topilmadi: {f.name}", True
            qc = Path(str(f) + ".qc.json")
            if not qc.exists():
                return f"{f.name}: QC hisoboti yo'q. Avval `mt qc {f.relative_to(self.root)}` — tekshirilmagan fayl yuborilmaydi.", True
            rep = json.loads(qc.read_text(encoding="utf-8"))
            if not rep.get("ok") or qc.stat().st_mtime < f.stat().st_mtime - 1:
                return f"{f.name}: QC o'tmagan yoki fayl QC dan keyin o'zgargan. Tuzating va qayta `mt qc`.", True
        notes = [await self.io.send_file(video, f"✅ {video.name}", "video")]
        if master:
            notes.append(await self.io.send_file(master, f"Master: {master.name}", "document"))
        cap = a.get("ig_caption", "").strip()
        if cap:
            await self.io.progress("📝 Instagram uchun matn:\n\n" + cap)
        self.delivered.append(video.name)
        # Nusxa kompyuterdagi natija papkasiga ham tushadi (Telegram siqmagan asl fayl)
        try:
            self.cfg.out_dir.mkdir(parents=True, exist_ok=True)
            for f in (video, master):
                if f:
                    shutil.copyfile(f, self.cfg.out_dir / f.name)
            notes.append(f"Nusxa: {self.cfg.out_dir}")
        except OSError as e:
            notes.append(f"(natija papkasiga nusxa olinmadi: {e})")
        return " | ".join(notes) + " Endi yakuniy javobni yozing (natija, o'zgarishlar, nimani tekshirdingiz, noaniq qolgan narsa).", False

    async def remember_(self, a: dict) -> ToolResult:
        if a["kind"] == "mijoz" and not a.get("client"):
            return "mijoz turi uchun `client` (mijoz nomi) kerak", True
        line = remember(self.cfg, a["kind"], a["text"], a.get("client"))
        return f"Yozib qo'yildi: {line}", False

    # ------------------------------------------------------------ dispetcher
    async def run(self, name: str, args: Any) -> ToolResult:
        table: dict[str, Callable[[dict], Awaitable[ToolResult]]] = {
            "bash": self.bash, "str_replace_based_edit_tool": self.editor, "view_images": self.view_images,
            "send_progress": self.send_progress, "ask_user": self.ask_user, "send_preview": self.send_preview,
            "deliver": self.deliver, "remember": self.remember_,
        }
        fn = table.get(name)
        if fn is None:
            return f"noma'lum asbob: {name}", True
        bad = validate(name, args)
        if bad:
            # Buzilgan/kesilgan kirish: asbob ishlamaydi, model qayta urinishi uchun xom kirish qaytariladi
            return json.dumps({"INVALID_JSON": json.dumps(args, ensure_ascii=False), "sabab": bad}, ensure_ascii=False), True
        if not isinstance(args, dict):
            return "kirish obyekt bo'lishi kerak", True
        try:
            return await fn(args)
        except asyncio.CancelledError:
            raise
        except Exception as e:  # asbob xatosi agentga qaytadi — tsikl yiqilmaydi
            self.job.log(f"asbob xatosi {name}: {e!r}")
            return f"asbob xatosi: {e}", True
