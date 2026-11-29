"""plan.json: boshlang'ich qolip va qoidalar tekshiruvi (zona, vaqt, matn)."""
from __future__ import annotations

import hashlib
import json
import re
import subprocess
from pathlib import Path

from .common import BLUR_FADE, DISSOLVE, REMOTION, SAFE_BOTTOM, SAFE_LEFT, SAFE_RIGHT, SAFE_TOP, die, info, jdump, jload, load_plan, tc
from .face import zone_rect

CARD_IN = 0.45  # "bubble" kirish animatsiyasi tugashi
CARD_OUT = 0.28


def plan_hash(plan: dict) -> str:
    return hashlib.sha1(json.dumps(plan, sort_keys=True, ensure_ascii=False).encode()).hexdigest()[:12]


def cmd_plan_init(args) -> None:
    if Path(args.plan).exists() and not args.force:
        die(f"{args.plan} allaqachon bor (ustidan yozish uchun --force)")
    meta = jload("media/meta.json")
    plan = {
        "version": 1,
        "width": meta["width"],
        "height": meta["height"],
        "fps": meta["fps"],
        "duration": meta["duration"],
        "plate": "plate.mp4",
        "blurPlate": "plate_blur.mp4",
        "camera": {"from": 1.01, "to": 1.055, "origin": _face_origin()},
        "brand": {"name": args.brand or "BREND", "handle": args.handle or "", "avatar": "avatar.jpg", "accent": "#C8102E"},
        "broll": [],
        "blur": [],
        "cards": [],
    }
    jdump(plan, args.plan)
    print(f"{args.plan} yaratildi: {meta['width']}×{meta['height']} {meta['fps']}fps {meta['duration']}s. Endi broll/blur/cards ni to'ldiring (sxema: asboblar qo'llanmasi).")


def _face_origin() -> list[float]:
    """Push markazi yuz atrofida bo'lsin (yuz kadrda siljimaydi)."""
    if Path("zones.json").exists():
        fr = [f["face"] for f in jload("zones.json").get("frames", []) if f.get("face")]
        if fr:
            cx = sum((f[0] + f[2]) / 2 for f in fr) / len(fr)
            cy = sum((f[1] + f[3]) / 2 for f in fr) / len(fr)
            return [round(min(0.7, max(0.3, cx)), 3), round(min(0.6, max(0.2, cy)), 3)]
    return [0.5, 0.42]


def _union(intervals: list[tuple[float, float]]) -> float:
    total, cur_s, cur_e = 0.0, None, None
    for s, e in sorted(intervals):
        if cur_e is None or s > cur_e:
            if cur_e is not None:
                total += cur_e - cur_s
            cur_s, cur_e = s, e
        else:
            cur_e = max(cur_e, e)
    if cur_e is not None:
        total += cur_e - cur_s
    return total


def _merge(intervals: list[tuple[float, float]], gap: float = 0.0) -> list[tuple[float, float]]:
    out: list[list[float]] = []
    for s, e in sorted(intervals):
        if out and s <= out[-1][1] + gap:
            out[-1][1] = max(out[-1][1], e)
        else:
            out.append([s, e])
    return [(a, b) for a, b in out]


def _norm(s: str) -> str:
    return re.sub(r"[^\w]+", " ", (s or "").lower(), flags=re.UNICODE).strip()


def card_texts(c: dict) -> list[str]:
    t = c.get("type")
    if t in ("act", "media"):
        return [x for x in (c.get("kicker"), c.get("big"), c.get("note")) if x]
    if t == "formula":
        return [" ".join(p["text"] for p in c.get("parts", []))]
    if t == "steps":
        return [r["text"] for r in c.get("rows", [])] + ([c["result"]["text"]] if c.get("result") else [])
    if t == "neon":
        return [" ".join(w["text"] for w in c.get("words", []))] if c.get("words") else [c.get("text") or ""]
    return []


def _settle_time(c: dict) -> float:
    """Karta to'liq ochilgan payt (o'lchash va kadr olish uchun)."""
    t = c["start"] + 0.7
    for key in ("rows", "words", "parts"):
        for r in c.get(key, []) or []:
            if isinstance(r.get("at"), (int, float)):
                t = max(t, r["at"] + 0.5)
    if c.get("result"):
        t = max(t, c["result"]["at"] + 0.5)
    return min(t, c["end"] - CARD_OUT - 0.05)


def measure_boxes(plan_path: str, plan: dict, phrases: bool = False) -> list[tuple[float, float, float, float] | None]:
    """Har kartaning (yoki subtitr iborasining) haqiqiy o'lchamini brauzerda o'lchaydi → px (1080×1920)."""
    import numpy as np
    from PIL import Image

    out_dir = Path("kadrlar/_zona")
    out_dir.mkdir(parents=True, exist_ok=True)
    kind = "phrase" if phrases else "box"
    for f in out_dir.glob(f"{kind}_*.png"):
        f.unlink()
    cards = (plan.get("captions") or {}).get("phrases", []) if phrases else plan.get("cards", [])
    if not cards:
        return []
    times = ",".join(f"{(c['start'] + c['end']) / 2:.3f}" if phrases else f"{_settle_time(c):.3f}" for c in cards)
    p = subprocess.run(
        ["node", str(REMOTION / "render.mjs"), "boxes", "--plan", plan_path, "--media", "media", "--out", str(out_dir), "--times", times, "--scale", "0.25",
         *(["--phrases"] if phrases else [])],
        capture_output=True,
        text=True,
    )
    if p.returncode != 0:
        die("karta o'lchamini o'lchab bo'lmadi:\n" + (p.stderr or p.stdout)[-1500:])
    boxes: list = []
    for i in range(len(cards)):
        f = out_dir / f"{kind}_{i:03d}.png"
        if not f.exists():
            boxes.append(None)
            continue
        a = np.asarray(Image.open(f).convert("RGB")).astype(int)
        mask = (a[:, :, 0] > 200) & (a[:, :, 1] < 80) & (a[:, :, 2] > 200)
        ys, xs = np.where(mask)
        if len(xs) == 0:
            boxes.append(None)
            continue
        k = 1080 / a.shape[1]
        boxes.append((float(xs.min() * k), float(ys.min() * k), float((xs.max() + 1) * k), float((ys.max() + 1) * k)))
    return boxes


def run_check(plan_path: str, quiet: bool = False) -> dict:
    plan = load_plan(plan_path)
    errors: list[str] = []
    warns: list[str] = []
    dur = float(plan.get("duration") or 0)
    for key in ("width", "height", "fps", "duration", "plate"):
        if not plan.get(key):
            errors.append(f"plan.{key} yo'q")
    if errors:
        return {"ok": False, "errors": errors, "warnings": warns}
    if not Path("media", plan["plate"]).exists():
        errors.append(f"media/{plan['plate']} topilmadi")
    broll = plan.get("broll") or []
    blur = plan.get("blur") or []
    cards = plan.get("cards") or []

    # --- b-roll va xira fon
    for i, b in enumerate(broll):
        name = b.get("id") or f"broll[{i}]"
        if not (0 <= b["start"] < b["end"] <= dur + 0.05):
            errors.append(f"{name}: vaqt noto'g'ri ({b['start']}–{b['end']}, video {dur}s)")
            continue
        if b["end"] - b["start"] < (0.4 if b.get("cut") else 1.0):
            warns.append(f"{name}: juda qisqa ({b['end'] - b['start']:.2f}s)")
        f = Path("media", b["src"])
        if not f.exists():
            errors.append(f"{name}: media/{b['src']} topilmadi")
            continue
        if f.suffix.lower() in (".mp4", ".mov", ".webm", ".mkv"):
            need = (b.get("srcStart") or 0) + (b["end"] - b["start"]) * (b.get("speed") or 1)
            have = info(f)["duration"]
            if need > have + 0.05:
                errors.append(f"{name}: manba yetmaydi — kerak {need:.2f}s, klip {have:.2f}s (srcStart/speed ni o'zgartiring yoki slow-mo: speed<1)")
    for i in range(len(broll)):
        for j in range(i + 1, len(broll)):
            a, b = broll[i], broll[j]
            if a["src"] != b["src"] or Path(a["src"]).suffix.lower() in (".png", ".jpg", ".jpeg", ".webp", ".svg"):
                continue
            a0, a1 = (a.get("srcStart") or 0), (a.get("srcStart") or 0) + (a["end"] - a["start"]) * (a.get("speed") or 1)
            b0, b1 = (b.get("srcStart") or 0), (b.get("srcStart") or 0) + (b["end"] - b["start"]) * (b.get("speed") or 1)
            if min(a1, b1) - max(a0, b0) > 0.3:
                warns.append(f"broll[{i}] va broll[{j}]: {a['src']} ning bir xil joyi ikki marta ishlatilgan")
    for i, s in enumerate(blur):
        if not (0 <= s["start"] < s["end"] <= dur + 0.05):
            errors.append(f"blur[{i}]: vaqt noto'g'ri")
    if blur and not Path("media", plan.get("blurPlate") or "").is_file():
        errors.append("blur ishlatilgan, lekin plan.blurPlate fayli yo'q")

    # To'liq ochiq (opaque) oraliqlar
    def bd(b):  # b-roll o'tish davomiyligi
        return 0.0 if b.get("cut") else DISSOLVE

    # Karta uchun "ochiq" oraliq: fon to'liq ochilgandan (start+d) fon oxirigacha (karta o'zi 0.28 s da chiqib ketadi)
    b_open = [(b["start"] + bd(b), b["end"]) for b in broll if b["end"] - b["start"] > 2 * bd(b)]
    # Ketma-ket b-roll (keyingisi oldingisining ustidan ochiladi) — orada spiker ko'rinmaydi
    b_open = _merge(b_open, gap=0.02)
    s_open = [(s["start"] + BLUR_FADE, s["end"]) for s in blur if s["end"] - s["start"] > 2 * BLUR_FADE]
    broll_ratio = _union([(b["start"], b["end"]) for b in broll]) / dur if dur else 0
    blur_ratio = _union([(s["start"], s["end"]) for s in blur]) / dur if dur else 0
    if broll_ratio < 0.5:
        warns.append(f"B-roll ulushi {broll_ratio * 100:.0f}% (< 50%). B-roll yetmasa slow-mo yoki xira fon grafikasi bilan to'ldiring; material umuman bo'lmasa — hisobotda ayting.")

    def covered(intervals, a, b):
        """[a,b] butunlay bitta (yoki ulangan) ochiq oraliq ichidami."""
        return _union([(max(a, s), min(b, e)) for s, e in intervals if min(b, e) > max(a, s)]) >= (b - a) - 0.02

    # --- kartalar
    boxes = measure_boxes(plan_path, plan) if cards and not errors else [None] * len(cards)
    zones = jload("zones.json") if Path("zones.json").exists() else None
    if cards and zones is None:
        warns.append("zones.json yo'q — yuz zonasi tekshirilmadi (`mt face`)")
    rows = []
    seen: dict[str, str] = {}
    transitions = [(b["start"], bd(b), "b-roll ochilishi") for b in broll if not b.get("cut")] + [(s["start"], BLUR_FADE, "xira fon ochilishi") for s in blur]
    for i, c in enumerate(cards):
        name = c.get("id") or f"cards[{i}]"
        if c.get("type") not in ("act", "formula", "steps", "cta", "media", "neon", "brand"):
            errors.append(f"{name}: noma'lum type={c.get('type')!r}")
            continue
        if not (0 <= c["start"] < c["end"] <= dur + 0.05):
            errors.append(f"{name}: vaqt noto'g'ri ({c['start']}–{c['end']})")
            continue
        if c["end"] - c["start"] < 1.2:
            warns.append(f"{name}: ekranda {c['end'] - c['start']:.2f}s — o'qishga ulgurilmaydi (≥1.5s)")
        if c.get("type") == "media" and not Path("media", c.get("src", "")).is_file():
            errors.append(f"{name}: media/{c.get('src')} topilmadi")
        if c.get("type") == "cta":
            av = (plan.get("brand") or {}).get("avatar")
            if not av or not Path("media", av).is_file():
                errors.append(f"{name}: CTA uchun brand.avatar fayli yo'q (`mt avatar --t …`)")
            if not (plan.get("brand") or {}).get("name") or (plan.get("brand") or {}).get("name") == "BREND":
                errors.append(f"{name}: brand.name to'ldirilmagan")
        for key in ("rows", "words", "parts"):
            for r in c.get(key) or []:
                at = r.get("at")
                if isinstance(at, (int, float)) and not (c["start"] - 0.01 <= at <= c["end"]):
                    errors.append(f"{name}: `at`={at} karta oralig'idan tashqarida")
        # Bir xil matn ikki marta chiqmaydi
        if c.get("type") != "cta":
            for txt in card_texts(c):
                n = _norm(txt)
                if len(n) >= 4 and n in seen:
                    errors.append(f"{name}: «{txt}» matni {seen[n]} da ham bor — bir xil matn ikki marta chiqmaydi")
                elif len(n) >= 4:
                    seen[n] = name
        # Fon turi
        if covered(b_open, c["start"], c["end"]):
            bg = "b-roll"
        elif covered(s_open, c["start"], c["end"]):
            bg = "xira fon"
        elif covered(b_open + s_open, c["start"], c["end"]):
            bg = "b-roll/xira"
        else:
            bg = "spiker"
        # O'tish qoidasi: karta fon (b-roll / xira) to'liq ochilgandan keyin chiqsin
        for t0, d, what in transitions:
            if t0 - 0.02 <= c["start"] < t0 + d - 0.001:
                errors.append(f"{name}: {what} ({tc(t0)}) tugamasdan chiqyapti — bir lahza yuz ustida ko'rinadi. start ≥ {t0 + d:.2f} qiling")
        box = boxes[i] if i < len(boxes) else None
        row = {"i": i, "name": name, "type": c["type"], "start": c["start"], "end": c["end"], "bg": bg, "box": [round(v) for v in box] if box else None}
        if box is None:
            if not errors:
                errors.append(f"{name}: kartani o'lchab bo'lmadi (bo'sh karta?)")
            rows.append(row)
            continue
        x0, y0, x1, y1 = box
        # 103% "bubble" chiqishi uchun zaxira
        gx, gy = (x1 - x0) * 0.015, (y1 - y0) * 0.015
        if y0 < SAFE_TOP:
            errors.append(f"{name}: tepasi {round(y0)}px < {SAFE_TOP} (Instagram yuqori zonasi) — top ni oshiring")
        if y1 > SAFE_BOTTOM:
            errors.append(f"{name}: pasti {round(y1)}px > {SAFE_BOTTOM} (pastki 20% bo'sh bo'lishi kerak) — top={round(c['top'] - (y1 - SAFE_BOTTOM))} yoki matnni qisqartiring")
        if x1 > 1050 or x0 < 30:
            errors.append(f"{name}: kadr chetiga chiqyapti (x {round(x0)}–{round(x1)}) — maxWidth ni kamaytiring")
        elif x1 > 1000 and y1 > 1250:
            warns.append(f"{name}: o'ng cheti {round(x1)}px — pastki o'ngdagi Instagram tugmalari ustuniga yaqin; uzun matnni chap/markazda tuting")
        # Yuz zonasi: spiker ko'rinadigan har qanday lahzada karta yuz/bo'yinga tegmasin
        if zones and bg != "b-roll":
            visible = [(c["start"], c["end"])]
            if bg != "spiker":
                visible = []  # xira fonda spiker yuzi ko'rinmaydi
            elif b_open:
                # b-roll ochiq qismlarni chiqarib tashlaymiz
                cut = [(max(c["start"], s), min(c["end"], e)) for s, e in b_open if min(c["end"], e) > max(c["start"], s)]
                pts = sorted({c["start"], c["end"], *[v for seg in cut for v in seg]})
                visible = [(a, b) for a, b in zip(pts, pts[1:]) if not any(s <= a and b <= e for s, e in cut)]
            for a, b in visible:
                z = zone_rect(plan, zones, a, b)
                if not z:
                    continue
                ix = min(x1 + gx, z[2]) - max(x0 - gx, z[0])
                iy = min(y1 + gy, z[3]) - max(y0 - gy, z[1])
                if ix > 0 and iy > 0:
                    errors.append(
                        f"{name}: YUZ/BO'YIN zonasiga {round(iy)}px kiryapti ({tc(a)}–{tc(b)}; zona pasti {round(z[3])}px, karta tepasi {round(y0)}px) — top ≥ {round(z[3] + 24 + gy)} qiling, yoki xira fon/b-roll ustiga o'tkazing"
                    )
                    break
                row["zona_oraliq"] = round(y0 - gy - z[3])
        rows.append(row)

    # Kartalar bir-biriga ustma-ust tushmasin
    for i in range(len(rows)):
        for j in range(i + 1, len(rows)):
            a, b = rows[i], rows[j]
            if not a.get("box") or not b.get("box"):
                continue
            if min(a["end"], b["end"]) - max(a["start"], b["start"]) <= 0.02:
                continue
            ax0, ay0, ax1, ay1 = a["box"]
            bx0, by0, bx1, by1 = b["box"]
            if min(ax1, bx1) > max(ax0, bx0) and min(ay1, by1) > max(ay0, by0):
                errors.append(f"{a['name']} va {b['name']} bir vaqtda ustma-ust tushyapti")

    if not any(c.get("type") in ("cta", "brand") for c in cards):
        warns.append("Yakuniy CTA/brend kartasi yo'q — mijoz qoidasiga qarang (seriya CTA yoki brend kartasi)")
    # Uzoq "bo'sh" spiker (vizual g'oya 2–5 s)
    busy = sorted([(b["start"], b["end"]) for b in broll] + [(s["start"], s["end"]) for s in blur] + [(c["start"], c["end"]) for c in cards])
    cur = 0.0
    for s, e in busy:
        if s - cur > 7.0:
            warns.append(f"{tc(cur)}–{tc(s)}: {s - cur:.1f}s davomida hech narsa yo'q (karta/b-roll) — ritm sustlashadi")
        cur = max(cur, e)
    if dur - cur > 7.0:
        warns.append(f"{tc(cur)}–{tc(dur)}: oxirgi {dur - cur:.1f}s da hech narsa yo'q")

    # --- bo'sh joylar (gap / spikersiz plate) b-roll bilan to'liq yopilganmi
    meta = jload("media/meta.json") if Path("media/meta.json").exists() else {}
    for a, b in meta.get("gaps") or []:
        if not covered(b_open, a + 0.01, b - 0.01):
            errors.append(f"{tc(a)}–{tc(b)}: bu oraliqda spiker kadri yo'q (bo'sh joy) — b-roll bilan to'liq yoping (cut: true, oralarida bo'shliqsiz)")

    # --- KARAOKE subtitr
    cap = plan.get("captions") or {}
    phrases = cap.get("phrases") or []
    if phrases:
        prev_end = -1.0
        for k, ph in enumerate(phrases):
            if ph["start"] < prev_end - 0.01:
                errors.append(f"captions[{k}] ({tc(ph['start'])}): oldingi ibora tugamasdan boshlanyapti")
            prev_end = ph["end"]
            if not ph.get("words"):
                errors.append(f"captions[{k}]: so'zlar yo'q")
            for w in ph.get("words", []):
                if "(?)" in w["t"] or "[noaniq]" in w["t"]:
                    errors.append(f"captions[{k}] ({tc(ph['start'])}): noaniq so'z «{w['t']}» ekranga chiqmaydi — aniqlang yoki olib tashlang")
        pboxes = measure_boxes(plan_path, plan, phrases=True) if not errors else []
        for k, (ph, box) in enumerate(zip(phrases, pboxes)):
            if not box:
                continue
            x0, y0, x1, y1 = box
            label = f"captions[{k}] ({tc(ph['start'])} «{' '.join(w['t'] for w in ph['words'][:3])}…»)"
            if y1 > SAFE_BOTTOM or y0 < SAFE_TOP:
                errors.append(f"{label}: xavfsiz zonadan chiqyapti (y {round(y0)}–{round(y1)}) — captions.top ni o'zgartiring")
            if x1 > 1040 or x0 < 40:
                errors.append(f"{label}: kadrga sig'mayapti — iborani bo'ling yoki captions.size ni kamaytiring")
            if zones and not covered(b_open, ph["start"], ph["end"]) and not covered(s_open, ph["start"], ph["end"]):
                z = zone_rect(plan, zones, ph["start"], ph["end"])
                if z and min(x1, z[2]) > max(x0, z[0]) and min(y1, z[3]) > max(y0, z[1]):
                    errors.append(f"{label}: subtitr YUZ/BO'YIN zonasiga tegyapti (zona pasti {round(z[3])}px) — captions.top ≥ {round(z[3] + 20)} qiling yoki shu joyni b-roll bilan yoping")
            for r in rows:
                if r.get("box") and min(r["end"], ph["end"]) - max(r["start"], ph["start"]) > 0.05:
                    bx0, by0, bx1, by1 = r["box"]
                    if min(x1, bx1) > max(x0, bx0) and min(y1, by1) > max(y0, by0):
                        errors.append(f"{label}: {r['name']} kartasi bilan ustma-ust — karta vaqtida subtitrni olib tashlang yoki joyini o'zgartiring")
                        break

    # --- musiqa
    for k, m in enumerate(plan.get("music") or []):
        if not Path("media", m.get("src", "")).is_file():
            errors.append(f"music[{k}]: media/{m.get('src')} topilmadi")
    # Video bir marta yopilsin: oxirgi ~5 s da b-roll almashmaydi
    late = [b for b in broll if dur - 5.0 < b["start"] < dur - 0.5 and not any(c.get("type") in ("cta", "brand") for c in cards)]
    if len(late) > 1:
        warns.append("oxirgi 5 s ichida b-roll bir necha marta almashyapti — video bir marta, xotirjam yopilsin")

    res = {
        "ok": not errors,
        "hash": plan_hash(plan),
        "errors": errors,
        "warnings": warns,
        "broll_pct": round(broll_ratio * 100),
        "blur_pct": round(blur_ratio * 100),
        "captions": len(phrases),
        "cards": rows,
    }
    jdump(res, "check.json")
    return res


def cmd_check(args) -> None:
    res = run_check(args.plan)
    print(f"B-roll {res.get('broll_pct', 0)}% · xira fon {res.get('blur_pct', 0)}% · kartalar {len(res.get('cards', []))} · subtitr iboralari {res.get('captions', 0)}")
    for r in res.get("cards", []):
        box = r.get("box")
        zo = f" · yuzdan {r['zona_oraliq']}px past" if "zona_oraliq" in r else ""
        print(f"  {r['name']:<12} {r['type']:<8} {tc(r['start'])}–{tc(r['end'])} fon={r['bg']:<10} " + (f"quti x{box[0]}–{box[2]} y{box[1]}–{box[3]}{zo}" if box else "o'lchanmadi"))
    for w in res["warnings"]:
        print("⚠️  " + w)
    for e in res["errors"]:
        print("❌ " + e)
    if res["ok"]:
        print("✅ Tekshiruv o'tdi." + (" (ogohlantirishlarni ko'rib chiqing)" if res["warnings"] else ""))
    else:
        print(f"❌ {len(res['errors'])} ta xato — tuzating va qayta `mt check`.")
        raise SystemExit(1)
