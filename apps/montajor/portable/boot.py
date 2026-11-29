#!/usr/bin/env python3
"""Montajor — ko'chma ishga tushirgich.

Hech narsa tizimga o'rnatilmaydi: Python, kutubxonalar, ffmpeg, Node, render brauzeri, (Windows'da) bash va modellar
shu papkaning `.portable/` ichiga yuklanadi; loyihalar va sozlamalar `data/` va `.env` da. Papkani o'chirsangiz — iz qolmaydi.

Faqat standart kutubxona ishlatiladi (bu skriptni `uv run` ishga tushiradi).
  boot.py            — tayyorlaydi va botni ishga tushiradi
  boot.py --tayyorla — faqat tayyorlaydi
  boot.py --sinov    — tayyorlaydi va to'liq sinovni (tests/e2e.py) o'tkazadi
"""
from __future__ import annotations

import hashlib
import json
import os
import re
import shutil
import subprocess
import sys
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
P = ROOT / ".portable"
WIN = os.name == "nt"
VENV = P / "venv"
PY = VENV / ("Scripts/python.exe" if WIN else "bin/python")
BIN = P / "bin"
FACE_URL = "https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task"

for stream in (sys.stdout, sys.stderr):
    try:
        stream.reconfigure(encoding="utf-8", errors="replace")  # type: ignore[union-attr]
    except Exception:
        pass


def say(msg: str) -> None:
    print(msg, flush=True)


def fail(msg: str) -> "None":
    say("\n❌ " + msg)
    say("   Jurnal: " + str(ROOT / "data" / "montajor.log"))
    raise SystemExit(1)


def run(cmd: list, **kw) -> subprocess.CompletedProcess:
    return subprocess.run([str(c) for c in cmd], **kw)


def uv() -> str:
    cand = os.environ.get("MONTAJOR_UV") or shutil.which("uv")
    if not cand or not Path(cand).exists():
        fail("uv topilmadi — Montajor.bat (Windows) yoki montajor.sh orqali ishga tushiring.")
    return str(cand)


def digest(*files: Path) -> str:
    h = hashlib.sha1()
    for f in files:
        h.update(f.read_bytes())
    return h.hexdigest()


def stamp(name: str, value: str | None = None) -> str | None:
    f = P / f"{name}.stamp"
    if value is None:
        return f.read_text().strip() if f.exists() else None
    f.write_text(value)
    return value


def download(url: str, dest: Path, label: str) -> None:
    dest.parent.mkdir(parents=True, exist_ok=True)
    tmp = dest.with_suffix(dest.suffix + ".part")
    req = urllib.request.Request(url, headers={"User-Agent": "montajor-portable"})
    with urllib.request.urlopen(req, timeout=120) as r, open(tmp, "wb") as out:
        total = int(r.headers.get("Content-Length") or 0)
        got, last = 0, -1
        while chunk := r.read(1 << 20):
            out.write(chunk)
            got += len(chunk)
            pct = int(got * 100 / total) if total else -1
            if pct // 10 != last // 10:
                last = pct
                say(f"   {label}: {got >> 20} MB" + (f" / {total >> 20} MB" if total else ""))
    tmp.replace(dest)


# ---------------------------------------------------------------- qadamlar


def step_python() -> None:
    if not PY.exists():
        say("[1/8] Python muhiti yaratilmoqda…")
        if run([uv(), "venv", VENV, "--python", "3.12"]).returncode:
            fail("Python muhitini yaratib bo'lmadi (internet bormi?).")
    reqs = (ROOT / "requirements.txt", ROOT / "portable" / "requirements.txt")
    want = digest(*reqs)
    if stamp("deps") != want:
        say("[2/8] Kutubxonalar yuklanmoqda (birinchi marta 5–10 daqiqa, ~1,5 GB)…")
        if run([uv(), "pip", "install", "--python", PY, "-r", reqs[0], "-r", reqs[1]]).returncode:
            fail("Kutubxonalarni o'rnatib bo'lmadi.")
        stamp("deps", want)


def py_out(code: str) -> str:
    p = run([PY, "-c", code], capture_output=True, text=True)
    if p.returncode:
        fail("ichki tekshiruv xatosi:\n" + (p.stderr or p.stdout)[-800:])
    return p.stdout.strip()


def step_node() -> tuple[Path, Path]:
    """Node papkasi va npm skripti (paket ichidagi `npm` fayli to'g'ridan-to'g'ri ishlamaydi — node orqali chaqiriladi)."""
    d = Path(py_out("import nodejs_wheel, os; print(os.path.dirname(nodejs_wheel.__file__))"))
    cli = next((c for c in (d / "lib" / "node_modules" / "npm" / "bin" / "npm-cli.js", d / "node_modules" / "npm" / "bin" / "npm-cli.js") if c.exists()), None)
    if cli is None:
        fail("npm topilmadi (nodejs paketi to'liq o'rnatilmagan).")
    return (d if WIN else d / "bin"), cli


def step_ffmpeg() -> Path | None:
    """Tizimda ffmpeg+ffprobe bo'lsa shular; bo'lmasa papka ichiga statik yig'ma yuklanadi."""
    if not WIN and shutil.which("ffmpeg") and shutil.which("ffprobe"):
        return None
    say("[3/8] ffmpeg tekshirilmoqda…")
    out = py_out("from static_ffmpeg import run; a, b = run.get_or_fetch_platform_executables_else_raise(); print(a); print(b)")
    ff = Path(out.splitlines()[-2])
    return ff.parent


def step_bash() -> list[Path]:
    """Windows: ko'chma Git Bash (agent buyruqlari bash'da bajariladi)."""
    if not WIN:
        return []
    git = P / "git"
    bash = git / "bin" / "bash.exe"
    if not bash.exists():
        say("[4/8] Bash (ko'chma Git) yuklanmoqda (~60 MB)…")
        try:
            req = urllib.request.Request("https://api.github.com/repos/git-for-windows/git/releases/latest", headers={"User-Agent": "montajor-portable"})
            with urllib.request.urlopen(req, timeout=60) as r:
                assets = json.load(r)["assets"]
            url = next(a["browser_download_url"] for a in assets if re.fullmatch(r"PortableGit-[\d.]+-64-bit\.7z\.exe", a["name"]))
        except Exception as e:
            fail(f"Git Bash manzilini olib bo'lmadi: {e}")
        exe = P / "PortableGit.7z.exe"
        download(url, exe, "Git Bash")
        say("   ochilmoqda…")
        if run([exe, "-y", f"-o{git}"]).returncode or not bash.exists():
            fail("Git Bash ochilmadi.")
        exe.unlink(missing_ok=True)
    os.environ["MONTAJOR_BASH"] = str(bash)
    return [git / "bin", git / "usr" / "bin"]


def step_shims() -> None:
    """`python3` buyrug'i hamma joyda shu papkadagi Python'ni chaqirsin (Windows'da python3 yo'q)."""
    BIN.mkdir(parents=True, exist_ok=True)
    sh = BIN / "python3"
    sh.write_text('#!/usr/bin/env bash\nexec "$MONTAJOR_PYTHON" "$@"\n', newline="\n")
    if WIN:
        (BIN / "python3.cmd").write_text('@"%MONTAJOR_PYTHON%" %*\r\n')
    else:
        sh.chmod(0o755)
        (ROOT / "toolkit" / "bin" / "mt").chmod(0o755)


def step_remotion(env: dict, npm_cli: Path) -> None:
    rem = ROOT / "remotion"
    want = digest(rem / "package-lock.json")
    node = shutil.which("node", path=env["PATH"]) or "node"
    if stamp("npm") != want or not (rem / "node_modules").exists():
        say("[5/8] Render dvigateli (Remotion) o'rnatilmoqda…")
        if run([node, npm_cli, "ci", "--no-audit", "--no-fund"], cwd=rem, env=env).returncode:
            fail("Remotion o'rnatilmadi.")
        stamp("npm", want)
    if stamp("browser") != want:
        say("[6/8] Render brauzeri yuklanmoqda (~100 MB)…")
        p = run([node, "-e", "import('@remotion/renderer').then(m => m.ensureBrowser()).then(() => console.log('ok')).catch(e => { console.error(String(e.message || e).split('\\n')[0]); process.exit(3) })"],
                cwd=rem, env=env)
        if p.returncode:
            say("   (brauzer yuklanmadi — tizimdagi Chromium ishlatib ko'riladi)")
        else:
            stamp("browser", want)


def step_models() -> None:
    f = ROOT / "toolkit" / "models" / "face_landmarker.task"
    if not f.exists():
        say("[7/8] Yuz aniqlash modeli yuklanmoqda (4 MB)…")
        try:
            download(FACE_URL, f, "model")
        except Exception as e:
            say(f"   (hozir yuklanmadi: {e} — birinchi ishlatishda qayta urinadi)")


# ---------------------------------------------------------------- sozlamalar (.env)

FIELDS = [
    ("ANTHROPIC_API_KEY", "Claude API kaliti (platform.claude.com → API keys; sk-ant- bilan boshlanadi)", r"sk-ant-\S{20,}", True),
    ("MONTAJOR_BOT_TOKEN", "Telegram bot tokeni (@BotFather → /newbot; 123456:ABC… ko'rinishida)", r"\d{6,}:[\w-]{30,}", True),
    ("TELEGRAM_API_ID", "api_id (my.telegram.org → API development tools; faqat raqam). 2 GB fayl uchun. O'tkazish — Enter", r"\d{4,}", False),
    ("TELEGRAM_API_HASH", "api_hash (o'sha sahifadan; 32 belgi). O'tkazish — Enter", r"[0-9a-f]{32}", False),
]


def read_env() -> dict[str, str]:
    out: dict[str, str] = {}
    f = ROOT / ".env"
    if f.exists():
        for line in f.read_text(encoding="utf-8").splitlines():
            line = line.strip()
            if line and not line.startswith("#") and "=" in line:
                k, _, v = line.partition("=")
                out[k.strip()] = v.strip().strip('"').strip("'")
    return out


def step_env(interactive: bool) -> dict[str, str]:
    env = read_env()
    # Muhit o'zgaruvchilari ustun (bulut sessiya, Docker): .env shart emas
    for key in ("MONTAJOR_BOT_TOKEN", "ANTHROPIC_API_KEY", "MONTAJOR_CLAUDE_KEY", "TELEGRAM_API_ID", "TELEGRAM_API_HASH"):
        if os.environ.get(key):
            env[key] = os.environ[key]
    if env.get("MONTAJOR_CLAUDE_KEY"):
        env.setdefault("ANTHROPIC_API_KEY", "")
        missing = [f for f in FIELDS if f[3] and f[0] != "ANTHROPIC_API_KEY" and not env.get(f[0])]
        if not missing:
            return {k: v for k, v in env.items() if v}
    missing = [f for f in FIELDS if f[3] and not env.get(f[0])]
    if not missing:
        return env
    if not interactive or not sys.stdin.isatty():
        fail(".env to'ldirilmagan: " + ", ".join(f[0] for f in missing) + f"\n   {ROOT / '.env'} faylini to'ldiring (.env.example namunasi).")
    say("\n[8/8] Bir martalik sozlash. Qiymatni joylashtirib (o'ng tugma → Paste) Enter bosing.\n")
    for key, label, pattern, required in FIELDS:
        if env.get(key):
            continue
        while True:
            val = input(f"• {label}\n  > ").strip()
            if not val and not required:
                break
            if re.fullmatch(pattern, val):
                env[key] = val
                break
            say("  ⚠️ Ko'rinishi noto'g'ri — qayta kiriting." + ("" if required else " (yoki bo'sh qoldirib Enter)"))
    if bool(env.get("TELEGRAM_API_ID")) != bool(env.get("TELEGRAM_API_HASH")):
        env.pop("TELEGRAM_API_ID", None)
        env.pop("TELEGRAM_API_HASH", None)
    lines = ["# Montajor sozlamalari (maxfiy — hech kimga bermang). O'zgartirish: shu faylni Bloknotda tahrirlang.\n"]
    lines += [f"{k}={v}\n" for k, v in env.items()]
    (ROOT / ".env").write_text("".join(lines), encoding="utf-8")
    say(f"\n✅ Saqlandi: {ROOT / '.env'}")
    if not env.get("TELEGRAM_API_ID"):
        say("ℹ️ api_id/api_hash kiritilmadi — bot oddiy rejimda (20 MB gacha fayl) ishlaydi. Katta fayllarni data/kirish papkasiga tashlab, botga /papka yuboring.")
    return env


# ---------------------------------------------------------------- asosiy


def main() -> None:
    mode = "sinov" if "--sinov" in sys.argv else "tayyorla" if "--tayyorla" in sys.argv else "bot"
    P.mkdir(exist_ok=True)
    (ROOT / "data").mkdir(exist_ok=True)
    tmp = P / "tmp"
    tmp.mkdir(exist_ok=True)
    say("Montajor tayyorlanmoqda — hamma narsa shu papka ichida: " + str(ROOT))

    step_python()
    node_dir, npm_cli = step_node()
    ff_dir = step_ffmpeg()
    extra = step_bash()
    step_shims()
    paths = [BIN, PY.parent, node_dir, *([ff_dir] if ff_dir else []), *extra]
    env = dict(os.environ)
    env["PATH"] = os.pathsep.join(str(p) for p in paths) + os.pathsep + env.get("PATH", "")
    env.update(
        MONTAJOR_PYTHON=str(PY), MONTAJOR_DATA=str(ROOT / "data"), MONTAJOR_BUNDLE_DIR=str(P / "bundle"), HF_HOME=str(P / "hf"),
        PYTHONUTF8="1", PYTHONIOENCODING="utf-8", PYTHONUNBUFFERED="1", TEMP=str(tmp), TMP=str(tmp), TMPDIR=str(tmp),
        HF_HUB_DISABLE_XET="1", HF_HUB_DISABLE_TELEMETRY="1",
        MONTAJOR_LOG=str(ROOT / "data" / "montajor.log"),
    )
    step_remotion(env, npm_cli)
    step_models()

    if mode == "tayyorla":
        say("\n✅ Tayyor.")
        return
    if mode == "sinov":
        say("\nSinov boshlanmoqda (2–5 daqiqa)…")
        code = run([PY, ROOT / "tests" / "mtproto_test.py"], cwd=ROOT, env=env).returncode
        raise SystemExit(code or run([PY, ROOT / "tests" / "e2e.py"], cwd=ROOT, env=env).returncode)

    env.update(step_env(interactive=True))
    say("\n🎬 Bot ishga tushdi. Telegram'da botingizga /start yuboring.\n   To'xtatish: shu oynani yoping (yoki Ctrl+C). Qayta yoqish: shu faylni yana ishga tushiring.\n")
    while True:
        code = run([PY, "-m", "montajor"], cwd=ROOT, env=env).returncode
        if code in (0, 130, -2, 3221225786):  # oddiy to'xtatish / Ctrl+C
            break
        if code == 2:  # sozlama xatosi (masalan token noto'g'ri) — qayta urinish foydasiz
            say("   Sozlamani tuzating: " + str(ROOT / ".env") + " (yoki muhit o'zgaruvchilari), so'ng qayta ishga tushiring.")
            raise SystemExit(2)
        say(f"\n⚠️ Bot kutilmaganda to'xtadi (kod {code}). 10 soniyadan keyin qayta ishga tushadi… (to'xtatish: oynani yoping)")
        try:
            import time

            time.sleep(10)
        except KeyboardInterrupt:
            break


if __name__ == "__main__":
    try:
        main()
    except KeyboardInterrupt:
        pass
