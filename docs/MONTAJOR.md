# Montajor — Telegram orqali ishlaydigan montaj agenti

Kod: `apps/montajor/` (saytdan mustaqil xizmat). Agent — Claude (Messages API), qo'lida montaj asboblari (ffmpeg, Whisper,
MediaPipe, Remotion). Siz Telegram botga video yuborasiz — u tayyor, tekshirilgan Reels qaytaradi.

## Nima qila oladi
- **Spiker videosidan Reels** (standart: ACT KARTA + APPLE KAMERA): transkript → ssenariy → yuz/bo'yin zonasi → kartalar, b-roll,
  xira fon sahnalari (formula / hisob), seriya CTA → render → SFX → ovoz miksi (−16 LUFS) → QC → 1080 Instagram nusxa (+4K master).
- **03 TOZA SUBTITR + MUSIQA MONTAJ** (Sam Art Mebel namunasidagi uslub): xom kadrlardan eng yaxshilarini tanlaydi, spiker ovozi
  ostiga keskin kesim bilan qo'yadi, so'zma-so'z (karaoke) subtitr, musiqa nutq ostida past, nutq tugagach musiqa ko'tarilib
  kadrlar ritmga tushadi, oxirida BREND KARTA.
- **Faqat kadrlar + musiqa** (nutqsiz montaj). Musiqa: kutubxonangizdan yoki agent o'zi sintez qiladi (Content ID xavfsiz).
- Qoidalaringizni biladi: `apps/montajor/prompts/bilim.md` — sizning bilim kitobingiz to'liq yuklangan. Ish davomida aytgan yangi
  qoidalaringizni eslab qoladi (`/qoidalar`) va keyingi hamma ishda qo'llaydi.
- Tuzatish: natijadan keyin shunchaki yozasiz («matn pastda qolibdi») — faqat o'sha joyni tuzatib, yangi versiya (`_v2`) yuboradi.

Hozircha **yo'q** (ulanmagan): Higgsfield/Seedance, ElevenLabs, Gemini generatsiyasi, Instagram'ga joylash, Premiere/After Effects;
katalogdagi PRO PACK 01–04 va NEON N2/N4–N9/N11 effektlari. Agent bularni so'rasangiz ochiq aytadi.

## Ishga tushirish — A) oddiy kompyuterda, hech narsa o'rnatmasdan (ko'chma variant)
Kompyuterga hech narsa o'rnatilmaydi: Python, kutubxonalar, ffmpeg, Node, render brauzeri, bash va modellar **bitta papka ichiga**
yuklanadi (`.portable/`), admin huquqi kerak emas. Papkani o'chirsangiz — iz qolmaydi. Kerak: Windows 10/11 64-bit (yoki macOS/Linux),
internet, ~8 GB joy; Core i5 / 16 GB yetarli.

1. GitHub → repo → **Releases** → «Montajor — ko'chma variant» → `montajor.zip` ni yuklab oling.
2. Qisqa manzilga oching: `C:\montajor` (uzun manzilda Windows xato beradi).
3. `Montajor.bat` ni ikki marta bosing (Windows ogohlantirsa: More info → Run anyway). Birinchi marta 10–20 daqiqa yuklaydi.
4. So'ralganda 4 ta qiymatni joylashtiring:
   - Claude API kaliti — platform.claude.com → API keys;
   - bot tokeni — Telegram'da @BotFather → `/newbot` (montajor uchun ALOHIDA bot; sayt botini ishlatmang);
   - `api_id` va `api_hash` — my.telegram.org → «API development tools» (2 GB gacha fayl uchun; bot Telegram'ga to'g'ridan-to'g'ri
     ulanadi). O'tkazib yuborsangiz — 20 MB gacha; kattasini `data\kirish` papkasiga tashlab, botga `/papka` yuborasiz.
5. «Bot ishga tushdi» chiqqach — botga `/start`. Birinchi yozgan odam egasi bo'ladi.

Bot shu oyna ochiq va kompyuter yoniq (uxlamagan) paytda ishlaydi; o'chiq paytda yuborilgan xabarlar yoqilganda qayta ishlanadi.
Tayyor videolar nusxasi `data\natija` da, jurnal `data\montajor.log`, sozlama `.env`. Qisqa qo'llanma: papkadagi `OQING.txt`.
Bu variant har o'zgarishda GitHub'da Windows va Linux mashinalarida avtomatik sinaladi (`.github/workflows/montajor.yml`).

## Bir martalik sinov — bulut sessiyada (claude.ai/code)
Kompyutersiz, tez sinab ko'rish uchun. Bot sessiya ochiq turgan paytdagina ishlaydi; Telegram orqali fayl 20 MB gacha
(kattasi — videoni sessiya chatiga yuklab, `data/kirish` ga qo'yish + botga `/papka`).
1. Muhit sozlamalarida (sessiya sarlavhasidagi muhit menyusi → Edit → Environment variables) ikki o'zgaruvchi:
   `MONTAJOR_BOT_TOKEN` (@BotFather tokeni) va `MONTAJOR_CLAUDE_KEY` (Claude API kaliti). Qiymatlarni foydalanuvchi o'zi kiritadi.
2. Yangi sessiya oching (o'zgaruvchilar faqat yangi sessiyada ko'rinadi) va `apps/montajor/bulut-sinov.sh` ni ishga tushiring.
3. Botga `/start` va qisqa video yuboring.

## Ishga tushirish — B) serverda (Docker)
Doim yoniq server (kamida 4 yadro / 8 GB / 40 GB) bo'lsa. 2 GB fayl uchun to'plam ichida Telegram'ning rasmiy Bot API serveri ishlaydi.

1. Claude API kaliti, yangi bot tokeni, `api_id`/`api_hash` (yuqoridagidek).
2. Serverda:
   ```bash
   cd apps/montajor
   ```
   ```bash
   cp .env.example .env
   ```
   `.env` ni to'ldiring, so'ng:
   ```bash
   docker compose up -d --build
   ```
3. Botga `/start` yuboring.

Yangilash: `git pull` → `docker compose up -d --build`. Jurnal: `docker compose logs -f montajor`.

## Ishlatish
1. Videoni yuboring (sifat buzilmasligi uchun «Fayl» qilib). B-roll, logo, musiqa, ko'rsatma matni (mijoz, uslub, CTA) — ixtiyoriy.
2. «🎬 Montajni boshlash». Agent har yirik qadamda yozadi va tugash soatini (Toshkent vaqti) aytadi.
3. Savol bersa — tugmani bosing yoki javob yozing. Ish davomida yozgan xabaringizni ham ko'radi.
4. Tayyor video + Instagram matni keladi. Tuzatish kerak bo'lsa — yozing.

Buyruqlar: `/yangi` · `/holat` · `/toxta` · `/qoidalar` · `/musiqa` · `/papka` · `/xarajat` · `/yordam`.
Musiqa kutubxonasi: audio yuboring → «🎵 Kutubxonaga saqlash».

## Xarajat va tezlik
- Claude API: bitta 60 s lik video odatda bir necha dollar atrofida (kadrlarni ko'rish va tuzatishlar soniga bog'liq). Aniq raqam —
  `/xarajat`. Loyiha `MONTAJOR_MAX_USD` (standart $12) ga yetsa, bot to'xtab ruxsat so'raydi.
- 4 yadroli serverda 60 s 1080p30 render ≈ 6 daqiqa; 4K 60 fps — bir necha barobar uzoq.
- Arzonroq/tezroq kerak bo'lsa `.env` da `MONTAJOR_EFFORT=medium` yoki boshqa model (`MONTAJOR_MODEL`).

## Tuzilishi
```
apps/montajor/
  Montajor.bat     ko'chma ishga tushirgich (Windows); montajor.sh / Montajor.command — Linux / macOS
  portable/        boot.py — hamma narsani papka ichiga yuklab, botni yoqadi
  montajor/        bot.py (Telegram) · agent.py (Claude tsikli) · tools.py (asboblar) · telegram.py (Bot API) · mtproto.py (to'g'ridan-to'g'ri ulanish)
  prompts/         tizim.md (agent ko'rsatmasi) · asboblar.md (buyruqlar, plan.json, retseptlar) · bilim.md (Abdulloh bilim kitobi)
  toolkit/         `mt` buyruqlari: prep, transcribe, face, check, stills, render, sfx, mix, finish, qc, shots, beats, captions…
  remotion/        render dvigateli (kartalar, kamera, b-roll, subtitr) — plan.json dan kadr/video chiqaradi
  tests/e2e.py     soxta Telegram + soxta Claude + haqiqiy asboblar bilan to'liq sinov
  data/            (git'da yo'q) loyihalar, o'rganilgan qoidalar, musiqa kutubxonasi
```
- Agent tsikli o'z serverimizda ishlaydi (Messages API + asboblar): video fayllar gigabaytli va render shu yerda bo'lgani uchun.
- Xavfsizlik: bot faqat egasiga javob beradi; agent buyruqlari konteyner ichida, loyiha papkasida bajariladi; Claude va Telegram
  kalitlari buyruq muhitiga berilmaydi; tekshiruvdan (QC) o'tmagan video yuborilmaydi.
- Bilimni yangilash: `prompts/bilim.md` ni almashtiring va qayta yig'ing. Ish davomida o'rganilgan qoidalar `data/bilim/` da.

## Sinov
```bash
cd apps/montajor && python -m venv .venv && .venv/bin/pip install -r requirements.txt && (cd remotion && npm ci)
```
```bash
.venv/bin/python tests/e2e.py
```
Sinov haqiqiy Claude API'ni chaqirmaydi (soxta server) — kalit kerak emas. Haqiqiy API bilan birinchi tekshiruv: botga kichik video
yuborib ko'ring.

## Muammolar
| Belgi | Yechim |
|---|---|
| «Claude API kaliti noto'g'ri» | `.env` dagi `ANTHROPIC_API_KEY`, keyin `docker compose up -d` |
| Bot jim | `docker compose logs montajor`; token to'g'riligi; shu bot boshqa joyda ham ishlamayotgani |
| Katta fayl qabul qilinmadi | `tgapi` xizmati ishlayaptimi (`docker compose ps`), `TELEGRAM_API_ID/HASH` to'g'rimi |
| Transkript chalkash | fon musiqasiz nusxa yuboring; `.env` ga `GEMINI_API_KEY` qo'shsangiz agent matnni qo'shimcha tekshiradi |
| Render sekin | kuchliroq server; yoki 1080 da ishlash (4K master so'ralmasa) |
