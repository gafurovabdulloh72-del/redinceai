# Yo'riqnoma videolarini qanday yasaymiz

Bu hujjat Telegram kanaldagi (@kasb_egalari) «Yo'riqnoma» videolari qanday yasalganini
boshidan oxirigacha tushuntiradi. Maqsad: boshqa odam yoki boshqa Claude akkaunti shu
qo'llanma bo'yicha saytning istalgan bo'limiga xuddi shunday video qila olsin.

Hamma fayllar: `marketing-tools/yoriqnoma/`.

---

## 1. Natija qanday ko'rinadi

- Format: 1920×1080, 30 kadr/s, H.264 + AAC. Uzunligi bitta mavzuga 25–45 soniya.
- **Kirish (2.4 s).** Qoramtir fonda sarlavha chiqadi, masalan «Yo'riqnoma · 12 / Tasdiqlangan profil».
  Keyin brauzer oynasi pastdan qiya holda ko'tarilib keladi.
- **Asosiy qism.** Brauzer oynasining ichida saytning haqiqiy sahifasi ko'rinadi:
  - Oynada macOS uslubidagi uchta nuqta va manzil qatori bor. Manzilda `kasbegalari.vercel.app/...` chiqadi.
  - Sichqoncha kursori kerakli tugmaga silliq boradi. Bosganda marjon rangli halqa chiqadi.
  - Kamera kerakli joyga yaqinlashadi (zoom) va keyin yana uzoqlashadi.
  - Pastda qadam yozuvi turadi: «03 / 08», katta sarlavha, ostida izoh va qadam nuqtalari.
- **Yakun (3 s).** Logo, chaqiruv matni (masalan «Ko'k belgini so'rang»), `@kasb_egalari_bot` tugmasi va sayt manzili.
- **Ovoz.** Ovoz kodda sintez qilinadi:
  - sokin musiqiy fon;
  - qadam almashganda «whoosh», yozuv chiqqanda «tick», bosishda «tap».
  - Hajm cho'qqisi -15 dBTP dan oshmaydi, telefonda ham baland eshitilmaydi.

Hech qanday ekran yozuvchi dastur ishlatilmaydi. Video ikki bosqichda, kadrma-kadr yasaladi,
shuning uchun har safar bir xil va silliq chiqadi.

---

## 2. Ishlash g'oyasi: 2 bosqich

```
 t-<mavzu>.json (ssenariy)                  cf-<mavzu>.json (sarlavha, CTA)
        │                                          │
        ▼                                          ▼
 flow2.mjs  ── haqiqiy sayt, Playwright ──►  fl-<mavzu>/00000.jpg …  + marks.json
                                                   │
                                                   ▼
 compstudio4.mjs + studio4.html  ── har kadr renderAt(t) → skrinshot ──►  v-<mavzu>.mp4 (ovozsiz)
                                                   │
                                                   ▼
 finfull.py → sfx2.py (ovoz)  ── ffmpeg mux ──►  final-<mavzu>.mp4
                                                   │
                     ┌─────────────────────────────┴──────────────┐
                     ▼                                            ▼
          postvid.py (Telegram, 16:9)                  to916.py → 9:16 (Instagram Reels)
```

**A) Yozib olish (`flow2.mjs`).**
- Sayt lokal kompyuterda ishga tushiriladi. Playwright 1280×720 oynada (deviceScaleFactor 1.5 → 1920×1080 kadr) ssenariy qadamlarini bajaradi.
- Har bir kadr alohida JPG qilib saqlanadi. «Kutish» uchun bitta kadr nusxalanadi, «yozish» paytida har harf uchun 2 kadr olinadi.
- Qayerda nima bo'lgani `marks.json` ga yoziladi:
  - `taps`: qayerga bosilgani;
  - `focus`: qayerga yaqinlashilgani;
  - `caps`: qaysi kadrdan qaysi yozuv boshlanishi;
  - `urls`: manzil qatoriga nima yozilishi.
- Kursor, zoom va yozuvlar bu bosqichda chizilmaydi, faqat ularning koordinatasi va vaqti saqlanadi.

**B) Kompozitsiya (`compstudio4.mjs` + `studio4.html`).**
- `studio4.html` 1920×1080 «studiya» sahifasi. Unda quyidagilar bor: fon, brauzer oynasi, kursor, halqa, pastki yozuv, kirish va yakun kartalari.
- `window.renderAt(t)` funksiyasi `t` soniyadagi holatni chizadi:
  - kerakli kadrni oynaga qo'yadi;
  - kamerani `marks.focus/taps` bo'yicha joylashtiradi;
  - kursorni silliq yo'l bo'ylab yuradi;
  - yozuvni so'zma-so'z chiqaradi.
- `compstudio4.mjs` sahifani headless Chromium'da ochadi va har 1/30 soniyada skrinshot oladi. Keyin ffmpeg kadrlarni videoga yig'adi.

**Ovoz (`finfull.py` → `sfx2.py`).**
- `marks.json` dan hodisa vaqtlari olinadi: qadam almashishi, yozuv chiqishi, bosishlar.
- Shu vaqtlarga mos ovoz yasaladi va videoga qo'shiladi.

---

## 3. Kerakli narsalar

| Narsa | Izoh |
|---|---|
| Repo | `redinceai`, `npm install` qilingan |
| Node 20+ va Playwright | `require('playwright')` ishlashi kerak, Chromium o'rnatilgan bo'lsin |
| ffmpeg | `ffmpeg` va `ffprobe` PATH'da |
| Python 3 | `numpy`, `scipy` (`sfx2.py` uchun) |
| Shriftlar | `src/fonts/Manrope.woff2`, `src/fonts/SpaceGrotesk-Bold.ttf` (repoda bor) |
| Lokal baza | `data/redince.db` (dev baza; seed bilan to'ladi) |

---

## 4. Tayyorgarlik

### 4.1. Saytni prod rejimida ishga tushiring

Dev rejim (`npm run dev`) sekin va kompilyatsiya paytida sahifa «sakraydi». Shuning uchun:

```bash
npm run build
```

```bash
npm start
```

Sayt `http://127.0.0.1:3000` da bo'lishi kerak, chunki `flow2.mjs` shu manzilga ulanadi.
Kadrdagi barcha `127.0.0.1:3000` matnlari avtomatik ravishda `kasbegalari.vercel.app` ga almashtiriladi.

### 4.2. Namuna hisob

- Videoda faqat soxta emas, balki **namuna** hisob ishlatiladi. Haqiqiy foydalanuvchining ismi, rasmi yoki kontakti kadrga tushmasligi shart.
- `flow2.mjs` boshida lokal namuna hisobning email va paroli yozilgan. Bu hisob faqat lokal bazada bor.
- Yangi kompyuterda bu hisobni o'zingiz yarating:
  - lokal saytda `/auth/royxat` orqali **mutaxassis** sifatida ro'yxatdan o'ting;
  - profil nomini «Ijodkor», slug'ni `ijodkor` qiling;
  - kasb, hudud va rasmni to'ldiring;
  - keyin `flow2.mjs` dagi email va parolni o'zingiznikiga almashtiring.
- `cleanPortfolio` va `cleanPosts` rejimlari aynan `ijodkor` slug'i va shu email bo'yicha ishlaydi. Boshqa slug qo'ysangiz, ularni ham o'zgartiring.

### 4.3. Nima uchun tozalash kerak

Masalan «Portfolioga ish qo'shish» videosi har safar bo'sh portfoliodan boshlanishi kerak.
- `"cleanPortfolio": true` namuna hisobning barcha ishlarini o'chiradi.
- `"cleanPosts": true` uning profil postlari va storylarini o'chiradi.
- O'chirish **faqat saytning o'z API'lari orqali** bo'ladi (`DELETE /api/portfolio/<id>`, `/api/posts/<id>`, `/api/stories/<id>`). Bazaga to'g'ridan-to'g'ri `DELETE` yozilmaydi.

---

## 5. Ssenariy: `t-<mavzu>.json`

Ssenariy — qadamlar ro'yxati. Har qadam bitta yoki bir nechta amaldan iborat. Ular quyidagi tartibda bajariladi:
`cap → goto → hold → scroll → focus → tap → type → upload → select → blur → key`.

### 5.1. Yuqori darajadagi kalitlar

| Kalit | Standart | Ma'nosi |
|---|---|---|
| `steps` | — | Qadamlar ro'yxati (majburiy) |
| `desktop` | `true` | `false` bo'lsa telefon ko'rinishi (390×693, touch) |
| `login` | `true` | `false` bo'lsa mehmon sifatida |
| `cleanPortfolio` | `false` | Boshlashdan oldin namuna portfolioni tozalash |
| `cleanPosts` | `false` | Boshlashdan oldin namuna postlar va storylarni tozalash |
| `saver` | `false` | `true`: «Ma'lumot tejash» yoqiladi, fon videolari o'ynamaydi (kadr tinch turadi) |
| `tgNudge` | `false` | `true`: «Telegramni ulang» eslatmasi ko'rinadi (odatda yashiriladi) |
| `css` | `""` | Har sahifaga qo'shiladigan CSS (keraksiz bannerni yashirish va hokazo) |

### 5.2. Qadam kalitlari

| Kalit | Misol | Ma'nosi |
|---|---|---|
| `cap`, `sub`, `num` | `"cap":"Sarlavha yozing","sub":"Qisqa va aniq…","num":3` | Shu joydan pastki yozuv almashadi. `num` — «03 / 08» dagi raqam |
| `goto` | `"/kabinet/portfolio"` | Sahifaga o'tish (manzil qatori ham yangilanadi) |
| `wait` | `1800` | Amaldan keyin necha ms kutish (sahifa yuklanishi uchun) |
| `hold` | `2.6` | Kadrni N soniya ushlab turish (tomoshabin o'qib ulgursin) |
| `tap` | `"button:has-text(\"Yana\")"` | Elementga kursor boradi, halqa chiqadi, bosiladi |
| `force` | `true` | Bosishni majburlash (menyu animatsiyasi to'sib qolsa) |
| `file` | `"work1.jpg"` | `tap` fayl tanlash oynasini ochsa, shu fayl tanlanadi |
| `type` | `{"sel":"textarea","text":"…","enter":true}` | Maydonga harfma-harf yozish (har harf 2 kadr) |
| `focus` | `"li:has-text(\"7 kun\")"` | Kamera elementga yaqinlashadi, hech narsa bosilmaydi |
| `fdur` | `2.2` | `focus` qancha davom etishi (s) |
| `z` | `1.6` | Shu nuqta uchun zoom kuchi |
| `zoom` | `1.3` | Kamera guruhidagi aniq zoom (oyna/dialog uchun past qiymat) |
| `scroll` | `600` yoki `{"text":"…","exact":true}` | Silliq aylantirish: piksel yoki elementgacha |
| `off`, `dur` | `260`, `1.4` | `scroll` uchun: element tepadan qancha pastda tursin, necha soniyada |
| `upload` | `{"sel":"input[type=file]","file":"work1.jpg"}` | Faylni to'g'ridan-to'g'ri inputga berish |
| `select` | `{"sel":"select","label":"Toshkent"}` | Ochiluvchi ro'yxatdan tanlash |
| `blur` | `true` | Fokusni olib tashlash (klaviatura yopilsin, maydon belgisi ketsin) |
| `key` | `"Escape"` | Klaviatura tugmasi |

**Element tanlash usullari** (`tap`, `focus`, `type.sel`, `scroll`):
- CSS: `"a[href^='/kabinet/profil']"`, `"button[type=submit]:has-text(\"Qo'shish\")"`;
- N-chi element: `"button.card >> nth=2"`;
- matn bo'yicha: `{"text": "Tasdiqlangan profil", "exact": true}`.

Faqat ko'rinib turgan elementlar olinadi (`filter({visible:true}).first()`).
Element ekran markazidan uzoqda bo'lsa, oldin silliq scroll qilinadi. Modal ichida ham ishlaydi.

### 5.3. Misol: `t-tasdiq.json` (qisqartirilgan)

```json
{"steps": [
  {"goto": "/", "cap": "«Yana» → «Kabinet»", "sub": "Tasdiq so'rovi kabinetdagi profil sahifasida.", "num": 1},
  {"hold": 1.0},
  {"tap": "button:has-text(\"Yana\")", "wait": 900},
  {"tap": "a[role=menuitem][href='/kabinet']", "wait": 1800, "force": true},
  {"tap": "a[href^='/kabinet/profil']", "cap": "Kabinet menyusida «Profil»", "sub": "…", "num": 2, "wait": 1800},
  {"focus": {"text": "Tasdiqlangan profil", "exact": true}, "cap": "«Tasdiqlangan profil»", "sub": "…", "num": 3, "fdur": 2.6},
  {"focus": "li:has-text(\"kamida 7 kun\")", "cap": "4-shart: 7 kun", "sub": "…", "num": 7, "fdur": 2.2},
  {"focus": "button:has-text(\"Tasdiqlash so'rovi\")", "cap": "«Tasdiqlash so'rovi»", "sub": "…", "num": 8, "fdur": 3.0},
  {"hold": 0.8}
]}
```

### 5.4. Ssenariy yozish qoidalari

1. **Har video bosh sahifadan (`/`) boshlanadi.** Bo'limga qanday kirilishini ham ko'rsating: «Yana» → «Kabinet» → «Profil». Tomoshabin yo'lni takrorlay olishi kerak.
2. Bitta videoda **5–9 ta qadam** bo'lsin. Har `cap` — bitta aniq harakat.
3. `cap` qisqa bo'lsin (≤ 30 belgi). `sub` bitta gap bo'lsin (≤ 90 belgi).
4. Har yozuvdan keyin `hold` 1–2.6 s qo'ying, aks holda o'qib bo'lmaydi.
5. Saytdagi tugma va bo'lim nomini **koddan aynan ko'chiring**: guillemet («») ichida, harfma-harf.
6. Matn va raqamlar (limitlar, narxlar, shartlar) faqat koddan olinadi. Masalan, tasdiq shartlari `src/lib/verification.ts` da. Taxminiy raqam yozilmaydi.

---

## 6. Sarlavha va yakun: `cf-<mavzu>.json`

```json
{"kicker":"Yo'riqnoma · 12","title":"Tasdiqlangan profil","sub":"Ko'k belgini qanday olish mumkin","endCta":"Ko'k belgini so'rang"}
```

| Kalit | Ma'nosi |
|---|---|
| `kicker` | Tepadagi kichik marjon yozuv (seriya raqami) |
| `title` | Katta sarlavha (≤ 24 belgi, 112 px) |
| `sub` | Sarlavha ostidagi qator |
| `endCta` | Yakuniy kartadagi katta chaqiruv (≤ 28 belgi) |
| `intro` | Kirish davomiyligi, standart 2.4 s (`finfull.py` dagi `INTRO` bilan bir xil bo'lsin) |
| `endDur` | Yakuniy karta, standart 3.0 s |
| `zoom` | Umumiy zoom kuchi, standart 1.62 |

---

## 7. Ishga tushirish

`marketing-tools/yoriqnoma/` papkasida ishlang.

**1) Yozib olish:**

```bash
node flow2.mjs t-tasdiq.json fl-tasdiq
```

Oxirida `fl-tasdiq … kadr … s` chiqadi. Konsolda `topilmadi` yoki `click …` bo'lsa, selektor xato:
ssenariyni tuzating va qayta yozing.

**2) Tezkor kadr varag'i** (har qadamdan bitta kadr, 3 ustun):

```bash
python3 sheet.py fl-tasdiq sheet-tasdiq.jpg
```

Rasmni oching. Har qadamda kutilgan sahifa va kutilgan element ko'rinyaptimi, tekshiring.

**3) Kompozitsiyadan oldin ayrim soniyalarni ko'rish** (to'liq render qilinmaydi):

```bash
ONLY=1,4.5,9,15 node compstudio4.mjs fl-tasdiq cf-tasdiq.json v-tasdiq.mp4
```

Kadrlar `cfx-v-tasdiq/` ga tushadi. Zoom, kursor va yozuv sig'ishini ko'zdan kechiring.

**4) To'liq video, ovoz va muqova** (bitta buyruq):

```bash
./compose.sh tasdiq
```

Natija:
- `final-tasdiq.mp4` — tayyor video;
- `cover-tasdiq.jpg` — muqova (1 soniyadagi kadr, sarlavha bilan);
- `clog-tasdiq.txt` — jurnal, oxirida `DONE tasdiq`.

Qo'lda bajarish ham mumkin:

```bash
node compstudio4.mjs fl-tasdiq cf-tasdiq.json v-tasdiq.mp4
```

```bash
INTRO=2.4 python3 finfull.py tasdiq fl-tasdiq
```

---

## 8. Ovoz qanday yasaladi

`finfull.py` `marks.json` dan `ev-<mavzu>.json` yasaydi:

| Kalit | Nima | Ovoz |
|---|---|---|
| `dur` | Umumiy uzunlik (intro + yozuv + 3 s) | — |
| `end` | Yakuniy karta boshlanishi | yakuniy zarb |
| `cuts` | Qadam almashishlari (6 tagacha) | whoosh |
| `caps_in` | Yozuv chiqishlari (8 tagacha) | tick |
| `ui` | Har bir `tap` | qisqa «tap», balandligi almashib turadi |

`sfx2.py chiqish.wav ev.json urug'`:
- Musiqa 70.6 BPM tempoda, sokin akkordlar bilan yasaladi.
- Tovush effektlari sintez qilinadi (tayyor fayl yo'q), sintetik reverb qo'shiladi.
- Miks true-peak ≤ -15 dBTP ga normallashtiriladi.

Urug' (oxirgi raqam) o'zgarsa, kuy biroz boshqacha chiqadi.

---

## 9. Sifat tekshiruvi (joylashdan OLDIN)

- [ ] `final-*.mp4` dan har zoom bosqichida **to'liq o'lchamli** kadrni ko'ring. Masalan:

  ```bash
  ffmpeg -ss 9 -i final-tasdiq.mp4 -frames:v 1 k9.jpg
  ```

- [ ] Pastki yozuv kadrga sig'adi va ikki qatordan oshmaydi.
- [ ] Kamera elementga to'g'ri tushadi. Oyna (dialog) ochilganda u chetda kichik bo'lib qolmaydi (11-bo'lim).
- [ ] Kadrda haqiqiy odamning ismi, rasmi yoki kontakti yo'q.
- [ ] «Telegramni ulang» eslatmasi, cookie banneri, xato toast'lari ko'rinmaydi.
- [ ] Manzil qatori to'g'ri yo'lni ko'rsatadi.
- [ ] Ovoz bor va baland emas.
- [ ] Tugma nomlari va raqamlar koddagi bilan bir xil.

---

## 10. Instagram Reels uchun 9:16

Telegramga 16:9 video ketadi, Instagram'ga esa vertikal kerak:

```bash
python3 to916.py final-tasdiq.mp4 "Tasdiqlangan profil" v916-tasdiq.mp4
```

Natija 1080×1920:
- fonda shu videoning xiralashtirilgan va qoraytirilgan nusxasi;
- o'rtada asl video;
- tepada sarlavha, pastda `kasbegalari.vercel.app`.

Joylash: `marketing-tools/instagram/igpost.py` (README'ga qarang). Instagram matnida `@` ishlatilmaydi, o'rniga «Havola profilda» yoziladi.

---

## 11. Ma'lum muammolar va maslahatlar

- **Oyna (dialog) ochilganda** unga alohida past zoom bering: `"zoom": 1.25…1.6`. Uning ichidagi mayda bandlarga 2.2–2.6 bering. Aks holda oyna kadr chetida kichik qoladi.
- **Bosish ishlamasa**, ko'pincha menyu animatsiyasi to'sib qolgan. `"force": true` va kattaroq `wait` qo'ying. Havola (`<a href>`) bosilmasa, `flow2.mjs` o'zi shu manzilga o'tadi.
- **Sahifa hali yuklanmagan** bo'lsa, `goto`/`tap` dan keyin `"wait": 1500–2500` qo'ying.
- **Fon videolari kadrni «tebratsa»**, `"saver": true` qo'ying.
- **Bir-biriga yaqin nuqtalar** (2.4 s dan kam oraliq) bitta yaqinlashuvga birlashadi. Kamera ular orasida uzoqlashmasdan siljiydi, bu ataylab shunday qilingan.
- **Kursor** oxirgi nuqtadan keyingisiga silliq yo'l bilan boradi. Bosishdan 0.15 s oldin yetib keladi.
- **Telefon ko'rinishi** (`"desktop": false`) uchun `studio4.html` brauzer oynasi o'lchamiga moslanmagan. Telefon videosi kerak bo'lsa, kompozitsiyani alohida moslash kerak.
- `fl-*`, `cfx-*`, `v-*.mp4`, `a-*.wav`, `ev-*.json`, `clog-*` — oraliq fayllar, git'ga qo'shilmaydi.

---

## 12. Telegram kanalga joylash

Matn fayli `cap-<mavzu>.txt` (HTML, `parse_mode=HTML`) quyidagi qismlardan iborat:

```
<b>Tasdiqlangan profil: ko'k belgini qanday olish mumkin</b>

Bir-ikki gapda nima uchun kerakligi.

1. Chap menyuda «Yana» → «Kabinet».
2. …
8. «Tasdiqlash so'rovi»ni bosing. Admin 1-3 kunda ko'rib chiqadi.

Qo'shimcha foydali eslatma.

#yoriqnoma
Ro'yxatdan o'tish: @kasb_egalari_bot
```

Joylash jim holda bo'ladi (bildirishnomasiz). Videoga ikki tugma qo'shiladi: «📝 Ro'yxatdan o'tish» va bo'limga havola.

```bash
python3 postvid.py final-tasdiq.mp4 cover-tasdiq.jpg cap12.txt "Kabinetni ochish" "https://kasbegalari.vercel.app/kabinet/profil" 30
```

- Oxirgi raqam — video davomiyligi (soniya).
- Token va kanal `MARKETING_BOT_TOKEN`, `MARKETING_CHANNEL` muhit o'zgaruvchilaridan olinadi. Tokenni **hech qachon** kodga, git'ga yoki chatga yozmang.
- Chiqqan videoni almashtirish: `python3 editvid.py <message_id> final.mp4 cover.jpg cap.txt "Tugma" "url" 30`.
- Yangi matnli post: `python3 sendtext.py send matn.txt "Tugma" "url"` (oxiriga `pin` qo'shsangiz, qadab qo'yadi). Tahrirlash: `python3 sendtext.py <message_id> matn.txt "Tugma" "url"`.
- Yangi video chiqqach, kanaldagi «📚 Yo'riqnomalar» ro'yxatini (`index.txt`) yangilang va `sendtext.py <message_id> index.txt …` bilan tahrirlang.

---

## 13. Matn qoidalari

- O'zbek lotin yozuvida, apostrof oddiy `'` bo'lsin (ʻ yoki ’ emas).
- Uzun tire (—, –) ishlatilmaydi. `postvid.py` buni tekshiradi.
- Taqiqlangan so'zlar (kanal ovozi uchun): «hech kim», «minglab», «hammasi tayyor», «Bepul profil», «Profil ochish bepul», «qotib qoldingizmi», «qayerdan topadi», «yo'qolyaptimi», «topilmayapsizmi», «vaqtingiz yo'qmi», «Kasb Egalari'da:», «ko'pincha», «Mobilograf».
- Soxta statistika, sharh yoki raqam yozilmaydi. Har bir da'vo (limit, narx, shart, muddat) koddan tekshiriladi.
- Kasb nomlari faqat `src/lib/categories.ts` dan olinadi.
- Ijodkorning haqiqiy ishi faqat uning roziligi bilan ko'rsatiladi.

---

## 14. Yangi yo'riqnoma: qisqa retsept

1. Mavzuni tanlang va kodda tekshiring: qaysi sahifa, qaysi tugmalar, qanday shartlar va limitlar.
2. Lokal prod saytda o'zingiz bir marta qo'lda bosib chiqing va qadamlarni yozib qo'ying.
3. `t-<mavzu>.json` ni yozing (mavjud `t-*.json` dan nusxa olish eng tez yo'l).
4. `cf-<mavzu>.json`: `kicker` raqami ro'yxatdagi keyingi raqam bo'lsin.
5. `node flow2.mjs …` → `sheet.py` → `ONLY=… compstudio4` → `./compose.sh <mavzu>`.
6. 9-bo'limdagi tekshiruvdan o'ting.
7. `cap-<mavzu>.txt` ni yozing → `postvid.py` → `index.txt` ni yangilang.
8. Instagram uchun `to916.py` → `igpost.py`.
9. Ssenariy, konfiguratsiya va matnni commit qiling (oraliq fayllarsiz).

---

## 15. Mavjud yo'riqnomalar

Kanalda 19 ta video bor (`index.txt`), alohida tariflar va FAQ postlari ham bor:
- profil;
- Telegramni ulash;
- tasdiqlangan profil;
- QR kod;
- portfolio;
- post, story, reels va post statistikasi;
- chat va papkalar;
- guruh yoki kanal ochish;
- savol berish;
- rezyume;
- ariza;
- vakansiya;
- kontakt rejimi;
- yopiq profil;
- ikki bosqichli himoya (2FA);
- ustoz bo'lish (mentorlik).

Har birining ssenariysi `t-*.json` da, sarlavhasi `cf-*.json` da. Yangi videoga ularni namuna sifatida oling.

## Boshqa uslublar (yo'riqnoma emas)

- `marketing-tools/neon-pack/` — NEON uslubidagi 9:16 qisqa videolar (raqam va faktlar).
- `marketing-tools/styles/kim-kerak/` — chizilgan personajli Reels rubrikalari: «POV: mijoz», «Kutilgan / Bo'lgan», «Bu narx nimadan iborat?», «1 daqiqada kasb», «Saytda bitta funksiya».
