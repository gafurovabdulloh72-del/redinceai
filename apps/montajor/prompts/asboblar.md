# ASBOBLAR QO'LLANMASI (bu serverda haqiqatan ishlaydigan buyruqlar)

Hammasi `bash` orqali, loyiha papkasida: `mt <buyruq>`. To'liq yordam: `mt -h`, `mt <buyruq> -h`. ffmpeg, ffprobe, python3 (numpy,
pillow, opencv, librosa, soundfile) ham bor — nostandart ish uchun to'g'ridan-to'g'ri ishlatavering.

## Loyiha papkasi
```
kirish/        foydalanuvchi yuborgan asl fayllar (TEGILMAYDI)
media/         plate.mp4, plate_blur.mp4, meta.json, avatar.jpg, broll/NN.mp4, music/…, gfx/… (o'z SVG/rasmlaringiz)
audio/         voice.wav (48k), voice16k.wav, sfx/
transcript.json · transcript.txt · transcript_words.txt (so'zma-so'z vaqtlar) · zones.json (yuz zonasi)
plan.json      montaj rejasi (yagona haqiqat manbai — render shundan)
kadrlar/       tekshiruv kadrlari va varaqlar
out/           video_raw.mp4, audio.wav, <nom>_vN_1080.mp4 (+ _master4k.mp4), *.qc.json
```

## Buyruqlar
| Bosqich | Buyruq | Nima qiladi |
|---|---|---|
| Qabul | `mt probe FAYL…` | o'lcham, fps, davomiylik, HDR |
| | `mt sheet FAYL [--step 1] [--out kadrlar/x]` | kontakt-varaq (vaqt belgilari bilan) → `view_images` |
| Tayyorlov | `mt prep kirish/video.mp4 [--uhd] [--fps 60] [--keep "0-12.4,15.1-40"] [--crop-x 0.5]` | plate (tik, doimiy fps, HDR→SDR), xira plate, ovoz. `--keep` — faqat shu bo'laklar qoladi (xato dubl/uzun pauzani kesish; gap oxiri yeyilmasin). `gap:6` — 6 s bo'sh joy (nutqsiz montaj uchun, b-roll bilan to'liq yopiladi) |
| | `mt blank --seconds 30` yoki `mt blank --voice kirish/diktor.mp3 [--tail 8]` | spikersiz loyiha: faqat b-roll + musiqa, yoki tayyor diktor ovozi |
| | `mt broll kirish/a.mp4 kirish/b.jpg …` | b-roll → `media/broll/NN.mp4` (1080×1920, lanczos+unsharp) |
| | `mt shots kirish/*.mp4 [--len 2] [--top 3]` | har xom klipdan eng o'tkir/barqaror bo'laklar + varaq (mazmunni varaqdan o'zingiz tanlaysiz) |
| Nutq | `mt transcribe [--prompt "mavzu so'zlari, brend, raqamlar"] [--no-vad]` | Whisper; `(?)` — noaniq so'z. Fon musiqasi bo'lsa `--no-vad` |
| | `mt listen [--start S --end E]` | ixtiyoriy (GEMINI_API_KEY bo'lsa): aniq o'zbekcha matn, imloni solishtirish uchun |
| | `mt silence [--min 0.6]` | jimlik oraliqlari (pauza kesish uchun) |
| Yuz | `mt face` → `zones.json`; `mt zone START END` | oraliqda karta uchun eng yuqori xavfsiz `top` va joy |
| | `mt avatar --t 12.3` | CTA avatari (tinch kadr: bosh to'liq, yoqa ko'rinadi, qo'l yo'q — `view_images` bilan tekshiring) |
| Reja | `mt plan-init --brand "Nomi" --handle "@insta"` | `plan.json` qolipi (kamera markazi yuzga qo'yiladi) |
| | `mt captions [--chars 28] [--words 5] [--start S --end E]` | transkriptdan KARAOKE subtitr → `plan.captions` (keyin imloni tuzatasiz) |
| | `mt capcolor` | subtitr rangini har ibora ostidagi fonga moslaydi (qora/oq) |
| Musiqa | `mt beats media/music/x.mp3` | BPM, zarba vaqtlari, takt boshlari, energiya |
| | `mt music --seconds 60 [--bpm 96] [--mood iliq\|yorqin\|sokin]` | Content-ID xavfsiz fon musiqasini sintez qiladi (kutubxona bo'sh bo'lsa) |
| Tekshiruv | `mt check` | qoidalar: yuz/bo'yin zonasi, Instagram zonasi, o'tish vaqtlari, takror matn, b-roll yetishi → 0 xato shart |
| | `mt stills --auto` yoki `mt stills 1.2 4.5 9.9 [--scale 0.5]` | rejadan kadrlar + varaqlar (har sahna va o'tish) |
| Render | `mt render [--chunk 12]` | bo'laklab; `PROGRESS` satrlari foydalanuvchiga holat bo'lib boradi; to'xtasa qayta ishga tushiring — tayyor bo'laklar o'tkaziladi |
| Ovoz | `mt sfx` → `sfx.json` (tahrirlasa bo'ladi); `mt mix` | sintez SFX; ovoz faqat gain + shaffof limiter (−16 LUFS, TP ≤ −1); musiqa nutq ostida o'zi pasayadi |
| Yakun | `mt finish --name mijoz_mavzu` | `out/<nom>_vN_1080.mp4` (IG) (+4K master), QC avtomatik |
| | `mt qc FAYL` · `mt frames FAYL [T…]` | alohida QC · tayyor fayldan kadrlar |

Tezlik (4 yadro, o'lchangan): prep ≈ 1 s/sekund video; transkript ≈ 0,5–1,5× real vaqt; 1080p30 render ≈ 0,2 s/kadr
(60 s ≈ 6 daq; 60 fps — 2×; 4K — yana ~4×). Kuchsiz serverda sekinroq — `mt render` qolgan vaqtni o'zi aytadi.

## plan.json sxemasi
Vaqtlar soniyada, o'lchamlar 1080×1920 maydonda (4K da avtomatik ×2). Fayl yo'llari `media/` ichida.
```jsonc
{
  "width": 1080, "height": 1920, "fps": 30, "duration": 55.3,     // plan-init to'ldiradi — o'zgartirmang
  "plate": "plate.mp4", "blurPlate": "plate_blur.mp4",
  "camera": {"from": 1.01, "to": 1.055, "origin": [0.5, 0.3]},     // APPLE KAMERA: butun video bo'yi sekin push
  "brand": {"name": "G'olib Real Metall", "handle": "Kogon tumani, Eko bozor", "avatar": "avatar.jpg", "accent": "#C8102E"},
  "fadeOut": 0.6,                                                   // ixtiyoriy: oxirida video+ovoz birga so'nadi
  "broll": [
    {"id": "b1", "src": "broll/01.mp4", "start": 8.2, "end": 12.0, "srcStart": 1.5, "speed": 0.85,
     "pushFrom": 1.03, "pushTo": 1.10, "position": "50% 40%", "cut": false}
  ],
  "blur": [{"start": 12.0, "end": 19.9}],                           // XIRA FON SAHNA (0,35 s o'tish, 52% qoraytirish)
  "cards": [ … ], "captions": { … }, "music": [ … ]
}
```
**b-roll.** `start` — ochilish boshlanishi (0,3 s dissolve), `end` — butunlay ketgan payt. Ketma-ket b-roll: keyingisining `start` =
oldingisining `end − 0.3` (ustidan ochiladi, orada spiker ko'rinmaydi). `cut: true` — keskin kesim (dissolve'siz; ketma-ket bo'lsa
`start` = oldingi `end`). `speed < 1` — slow-mo. Manba yetishi kerak: `srcStart + (end−start)·speed ≤ klip uzunligi` (check tekshiradi).
Rasm ham bo'ladi (`.jpg/.png` — push bilan; rasm tik 9:16 bo'lsin). Bir klipning bir joyi ikki marta ishlatilmaydi.

**Kartalar** (`cards[]`; hammasida `id`, `start`, `end`, `top`; ixtiyoriy `x` (markaz, standart 540), `maxWidth` (standart 920)):
```jsonc
{"type": "act", "start": 6.35, "end": 9.4, "top": 1115, "kicker": "Bir metr profil", "big": "≈ 4,43 kg", "note": "60×40, qalinligi 3 mm",
 "accent": ["≈ 4,43 kg"]}                         // ACT KARTA: kicker 50 / KATTA 100–150 (avto-sig'adi, KATTA HARF) / izoh 46; accent — qizil so'zlar
{"type": "formula", "start": 12.7, "end": 19.6, "top": 430, "maxWidth": 980, "title": "FORMULA",
 "parts": [{"text": "0,0157", "at": 13.4}, {"text": "×"}, {"text": "t", "at": 14.1}, {"text": "× (a + b − 2t)", "at": 15.0}]}   // aytilayotgan qism qizil
{"type": "steps", "start": 13.2, "end": 19.6, "top": 700, "maxWidth": 980,
 "rows": [{"label": "1-AMAL", "text": "60 + 40 − 6 = 94", "at": 13.6}, {"label": "2-AMAL", "text": "94 × 3 = 282", "at": 15.8}],
 "result": {"label": "NATIJA", "text": "≈ 4,43 kg", "at": 17.9}}                                // HISOB KARTASI: qatorma-qator o'sadi
{"type": "cta", "start": 50.3, "end": 55.2, "top": 1100, "subscribeAt": 53.6, "likeAt": 54.5, "phones": ["+998 91 443 44 99"]}   // SERIYA CTA (brand dan oladi)
{"type": "media", "start": 0.2, "end": 5.6, "top": 690, "src": "gfx/izoh.jpg", "width": 760, "kicker": "OBUNACHIMIZ SAVOLI"}    // IZOH HOOK / o'z SVG chizmangiz
{"type": "brand", "start": 56.0, "end": 59.4, "top": 1110, "width": 440, "title": "SAM ART", "subtitle": "MEBEL", "label": "Buyurtma uchun",
 "phone": "+998 99 544 66 99", "handle": "@sam.art.mebel", "city": "Samarqand", "logo": "gfx/logo.png"}   // BREND KARTA (to'q, oltin hoshiya; qatorlar 0,3 s oralatib ochiladi — ekranda ≥ 3 s tursin)
{"type": "neon", "variant": "N1", "start": 2, "end": 5, "top": 520, "words": [{"text": "PROFIL", "at": 2.1}, {"text": "1 METRI", "at": 2.6}]}  // N1 so'z-blur (xira/qorong'i fonda)
{"type": "neon", "variant": "N3", "start": 14.5, "end": 19.8, "top": 820, "value": 443, "suffix": " KG", "label": "1 metr"}      // N3 hisoblagich — faqat haqiqiy son
{"type": "neon", "variant": "N10", "start": 3, "end": 7, "top": 1180, "text": "Yozuv mashinkasi matni"}                        // N10
```
Karta `at` vaqtlari — so'z **aytilgan lahza** (`transcript_words.txt` dan). Karta so'z aytilganda chiqadi: oldin ham, kech ham emas.

**KARAOKE subtitr** (`captions`) — 03 TOZA SUBTITR uslubi: kartasiz qalin matn, so'z aytilganda qorayadi, keyingi so'z kulrang ko'rinadi:
```jsonc
"captions": {"top": 1210, "size": 92, "maxWidth": 860,
  "phrases": [{"start": 0.0, "end": 1.9, "color": "#0E0F11", "words": [{"t": "Bu", "at": 0.02}, {"t": "xonadonimizga", "at": 0.3}]}]}
```
`mt captions` vaqtlarni transkriptdan qo'yadi; **siz har `t` ni to'g'ri o'zbekchaga tuzatasiz** (vaqtga tegmaysiz), ortiqcha/noaniq
so'zni olib tashlaysiz, iborani ma'noli joydan bo'lasiz. Keyin `mt capcolor` (och fon → qora, to'q fon → oq).

**Musiqa** (`music[]`, fayllar `media/music/` da; kutubxonadan nusxa oling yoki `mt music` bilan sintez qiling):
```jsonc
"music": [{"src": "music/trek.mp3", "start": 0, "end": 59.5, "srcStart": 0, "level": -22,
           "boost": [{"start": 38.2, "end": 56.0, "db": 5}], "fadeIn": 0.5, "fadeOut": 1.5}]
```
`level` — nutq ostidagi daraja (ovozdan ≈22 dB past, sidechain bilan); nutqsiz joyda musiqa o'zi ~10 dB ko'tariladi; `boost` — yakuniy
montaj kabi joyda yana +4…6 dB. Bir nechta trek ketma-ket qo'yilsa — vaqtlarini 1 s ustma-ust qiling (fadeOut/fadeIn bilan ulanadi).
Faqat Content-ID xavfsiz musiqa: foydalanuvchi bergan/kutubxonadagi yoki `mt music`. Mashhur qo'shiq — yo'q.

## `mt check` nimani majburlaydi
- Karta/subtitr yuz+soch+bo'yin zonasiga tegmaydi (spiker ko'rinadigan har lahzada; kamera push hisobga olingan).
- Tepa ≥ 210, pasti ≤ 1536; kadrdan chiqmaydi.
- Karta b-roll/xira fon **to'liq ochilgandan keyin** chiqadi (`start ≥ fon.start + 0.3`; xira fonda `+0.35`).
- Bir xil matn ikki marta chiqmaydi; kartalar ustma-ust tushmaydi; b-roll manbai yetadi; bo'sh joy (`gap`) b-roll bilan yopilgan.
- Ogohlantirishlar (o'zingiz baholang): b-roll < 50%, 7 s dan uzun «bo'sh» spiker, yakuniy karta yo'qligi.
`mt render` tekshiruvdan o'tmagan rejani render qilmaydi.

## Retsept A — standart: ACT KARTA + APPLE KAMERA (ekspert/spiker video)
1. `mt probe`, `mt sheet kirish/video.mp4` → ko'ring. Mijoz bo'limini o'qing. Vaqtni chamalab, `send_progress`.
2. `mt prep …` → `mt transcribe --prompt "…"` → matnni tiklang; xato dubl/uzun pauza bo'lsa `--keep` bilan qayta prep + qayta transkript.
3. `mt face` → `mt plan-init …` → b-roll bo'lsa `mt broll …` + har klipni `mt sheet` bilan ko'ring (`mt shots` yordam beradi).
4. Ssenariy: har 2–5 s ga bitta vizual g'oya. Hook (0–3 s), b-roll ≥ 50% (gapga mos), tushuntirishda xira fon + FORMULA/HISOB,
   spiker ustidagi kartalar `mt zone` aytgan `top` dan past (odatda 1090–1120), b-roll/xira fonda `top` 230–600. Oxirida mijozning CTA si.
5. `mt check` → `mt stills --auto` → `view_images` → tuzatish → takror. 6. `mt render` → `mt sfx` → `mt mix` → `mt finish --name …`.
7. `mt frames out/…_1080.mp4` → ko'ring → `deliver` (IG caption bilan) → yakuniy javob.

## Retsept B — 03 TOZA SUBTITR + MUSIQA MONTAJ (mahsulot/obyekt ko'rsatiladigan Reels)
Abdulloh 2026-11-29 da namuna bergan (Sam Art Mebel, eshiklar, 59 s): shu ko'rinish so'ralganda yoki spiker mahsulotni
ko'rsatib gapirgan, ko'p «obyekt» kadrlari bor videolarda ishlating.
Namunaning tuzilishi (o'lchangan):
- **0–1,3 s:** spiker kadrda gap boshlaydi (hook). **1,3 s dan:** spiker ovozi davom etadi, lekin kadrda — mahsulot kadrlari,
  **keskin kesim** bilan (`cut: true`), boshida tez (1,3–2 s dan), keyin gapga mos uzunroq (3–6 s) batafsil kadrlar (qo'l bilan
  ko'rsatilgan petlya, tutqich, nalichnik — aynan aytilgan narsa aytilgan paytda).
- **Subtitr:** KARAOKE, qora qalin zich harflar (≈92 px), `top ≈ 1210`, 1–2 qator, 2–5 so'zli iboralar; kartasiz, soyasiz.
- **Musiqa:** boshidan oxirigacha, nutq ostida past. Nutq tugagach (**38 s**) musiqa ko'tariladi va **~18 s nutqsiz montaj**:
  eng chiroyli kadrlar, subtitrsiz, kesimlar musiqa zarbasiga (har 3–4 s, takt boshida).
- **Yakun (oxirgi ~3,5 s):** spiker yana kadrda, qo'lida/ko'kragi oldida **BREND KARTA** — qatorlar ketma-ket ochiladi
  (logo → «Buyurtma uchun» → telefon → Instagram → shahar).
Qurish tartibi:
1. Spiker videosi + xom kadrlar. `mt shots kirish/*.mp4` → varaqlarni ko'ring, har klipning eng chiroyli va **gapga mos** bo'lagini tanlang.
2. Nutqsiz montaj uchun joy: `mt prep kirish/spiker.mp4 --keep "0-37.9,gap:18,52.1-55.6"` (nutq · bo'sh joy · yakuniy gap). Spiker oxirida
   gapirmasa — yakunni b-roll + BREND KARTA bilan yoping.
3. `mt transcribe` → `mt face` → `mt plan-init` → `mt broll …` → `mt captions` → imloni tuzating.
4. Musiqa: kutubxonadan (`cp <kutubxona>/trek.mp3 media/music/`) yoki `mt music --seconds <davomiylik>`; `mt beats` → nutqsiz
   qismdagi kesimlarni takt boshlariga qo'ying; `boost` shu oraliqqa. Oxirgi ~5 s da b-roll almashmaydi; `fadeOut` 0,5–0,8.
5. B-roll butun nutqni yopsa ham spiker 1-kadrda va yakunda ko'rinsin. Subtitr spiker ko'rinadigan joyda yuz/bo'yinga tegmasin
   (`mt check` aytadi) — kerak bo'lsa o'sha iborada `captions.top` emas, spikerni b-roll bilan yoping yoki iborani olib tashlang.
6. `mt capcolor` → `mt check` → `mt stills --auto` → ko'rish → render → `mt sfx` (bu uslubda SFX deyarli kerak emas — `sfx.json` ni
   bo'shatish mumkin) → `mt mix` → `mt finish` → `deliver`.
Mijoz qoidasi ustun: masalan Sanjar Sirojiddinda so'zma-so'z subtitr rad etilgan — u yerda bu uslub ishlatilmaydi.

## Retsept C — faqat kadrlar + musiqa (nutqsiz)
`mt blank --seconds N` → `mt broll` → `mt music`/kutubxona → `mt beats` → kesimlar zarbada (`cut: true`, bo'shliqsiz) → yakunda BREND KARTA
→ check → stills → render → mix → finish.

## O'z chizmangiz (b-roll yetmasa yoki AI kadr xato bo'lsa)
SVG ni `media/gfx/nom.svg` ga yozing (izometrik buyum, o'lchov chiziqlari a/b/t, toza chiziqlar, shrift Inter) va `media` kartasi
bilan xira fon ustida ko'rsating. Raster kerak bo'lsa python (Pillow) bilan chizing. SVG ni `mt stills` kadrida, PNG/JPG ni `view_images` bilan tekshiring.
