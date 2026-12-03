#!/usr/bin/env node
/**
 * Deploy oldidan bazani tayyorlash (Vercel build / Railway start):
 *  1) file: URL bo'lsa papkani yaratadi
 *  2) scripts/db-sync.ts — sxemani XAVFSIZ sinxronlaydi (faqat qo'shimcha o'zgarishlar; drizzle-kit'ning
 *     "delete from" jadval tozalash xatosi bloklanadi — 4-raund deployida users/specialists shu tufayli o'chgan)
 *  3) jadval haqiqatan yaratilganini tekshiradi (drizzle-kit ba'zan xatoda ham 0 qaytaradi)
 *  4) baza bo'sh bo'lsa seed (SEED_ON_START=0 bo'lsa o'tkazib yuboradi)
 *  5) ADMIN_PASSWORD berilgan bo'lsa — admin hisobini shu parol bilan tiklaydi/yaratadi (kirish yo'qolmasin)
 */
import { execSync } from "node:child_process";
import { mkdirSync } from "node:fs";
import path from "node:path";
import { createClient } from "@libsql/client";
import bcrypt from "bcryptjs";
import { randomUUID } from "node:crypto";

const url = process.env.DATABASE_URL || process.env.TURSO_DATABASE_URL || "file:./data/redince.db";
const authToken = process.env.DATABASE_AUTH_TOKEN || process.env.TURSO_AUTH_TOKEN || undefined;
process.env.DATABASE_URL = url;

// Vercel'da fayl bazasi ishlamaydi (read-only serverless) — aniq xabar bilan to'xtaymiz
if (process.env.VERCEL && url.startsWith("file:")) {
  const seen = Object.keys(process.env).filter((k) => /TURSO|DATABASE|LIBSQL/i.test(k));
  console.error(
    "✗ Vercel'da masofaviy baza kerak. DATABASE_URL yoki TURSO_DATABASE_URL topilmadi.\n" +
      "  Vercel → Storage → Turso ni loyihaga ulang (Connect) yoki env'larni qo'lda kiriting.\n" +
      `  Topilgan env nomlari: ${seen.length ? seen.join(", ") : "(yo'q)"}`,
  );
  process.exit(1);
}
if (url.startsWith("file:")) mkdirSync(path.dirname(url.slice(5)), { recursive: true });
if (process.env.UPLOAD_DIR) mkdirSync(process.env.UPLOAD_DIR, { recursive: true });

console.log(`→ Baza: ${url.replace(/\/\/.*@/, "//***@")}`);
// MUHIM: "drizzle-kit push --force" ISHLATMANG — u DEFAULT 0/false ustunlarda jadvalni tozalab yuboradi
execSync("npx tsx scripts/db-sync.ts", { stdio: "inherit", env: process.env });

const client = createClient({ url, authToken });
const r = await client.execute("select name from sqlite_master where type='table' and name='users'");
if (r.rows.length === 0) {
  console.error("✗ Sxema yaratilmadi: 'users' jadvali topilmadi. DATABASE_URL / token'ni tekshiring.");
  process.exit(1);
}
console.log("✓ Sxema joyida");

if (process.env.SEED_ON_START !== "0") {
  execSync("npx tsx src/lib/db/seed.ts --if-empty", { stdio: "inherit", env: process.env });
}

// Chat taxalluslari: eski foydalanuvchilarga bir martalik to'ldirish (yangi ustun — additive)
execSync("npx tsx scripts/backfill-usernames.ts", { stdio: "inherit", env: process.env });

// Chat bildirishnomalari saytga yozilmaydi (2026-10-31): eski o'qilmaganlar bir marta yopiladi (idempotent)
try {
  execSync("npx tsx scripts/migrate-chat-notifications.ts", { stdio: "inherit", env: process.env });
} catch (e) {
  console.warn("⚠ migrate-chat-notifications.ts bajarilmadi (deploy davom etadi):", e instanceof Error ? e.message : e);
}

// Minimal narx (200 000 so'm): past/bo'sh narxlar bozor tahlili asosida alohida belgilanadi (idempotent; xatosi deployni to'xtatmaydi)
try {
  execSync("npx tsx scripts/reprice.ts", { stdio: "inherit", env: process.env });
} catch (e) {
  console.warn("⚠ reprice.ts bajarilmadi (deploy davom etadi):", e instanceof Error ? e.message : e);
}

// Avtomatik RU lug'at (2026-11-04): koddagi yangi o'zbekcha iboralar — GEMINI_API_KEY bo'lsa deploy paytida tarjima qilinib
// ru-dict.json ga qo'shiladi (bundle'ga kiradi); kalit bo'lmasa jim o'tadi. --db: prod keshidagi tarjimasiz qatorlar ham to'ldiriladi
if (process.env.GEMINI_API_KEY) {
  try {
    execSync("node scripts/i18n-sync.mjs --db", { stdio: "inherit", env: process.env });
  } catch (e) {
    console.warn("⚠ i18n-sync.mjs bajarilmadi (deploy davom etadi):", e instanceof Error ? e.message : e);
  }
}

// Kontaktlarni shifrlash (4-audit, 2026-11-03): users.phone, specialists.telegram/instagram ochiq matn bo'lsa — AES-GCM
// shifrmatnga (idempotent; SEAL_CONTACTS=0 o'tkazib yuboradi; kalit DATA_ENCRYPTION_KEY yoki AUTH_SECRET)
if (process.env.SEAL_CONTACTS !== "0") {
  try {
    execSync("npx tsx scripts/seal-contacts.ts", { stdio: "inherit", env: process.env });
  } catch (e) {
    console.warn("⚠ seal-contacts.ts bajarilmadi (deploy davom etadi):", e instanceof Error ? e.message : e);
  }
}

// Hisob manbai (7-audit, 2026-11-10): users.signup_via — Telegram hisobini qayta bog'lash faqat Telegram ochgan hisobga
try {
  execSync("npx tsx scripts/backfill-signup-via.ts", { stdio: "inherit", env: process.env });
} catch (e) {
  console.warn("⚠ backfill-signup-via.ts bajarilmadi (deploy davom etadi):", e instanceof Error ? e.message : e);
}

// Demo (seed) obuna to'lovlari (2026-11-23): prod'ga birinchi deployda seed bilan tushgan 2 ta soxta «to'langan» hisob
// (provider_txn_id `payme-seed-sub-1`, `click-seed-sub-2`) admin «Obunalar» tushumini sun'iy ko'paytirardi — o'chiriladi (idempotent)
try {
  const del = await client.execute("delete from subscription_invoices where provider_txn_id like '%-seed-sub-%'");
  if (del.rowsAffected) console.log(`✓ Demo obuna to'lovlari o'chirildi: ${del.rowsAffected}`);
} catch (e) {
  console.warn("⚠ Demo obuna to'lovlarini o'chirib bo'lmadi:", e instanceof Error ? e.message : e);
}

// Tariflar (2026-11-03): Pro narxi 49 000 so'm. Eski standart 50 000 saqlangan bo'lsa (admin o'zgartirmagan) — 49 000 ga
// o'tkaziladi. Boshqa qiymatga (admin qo'lda belgilagan) tegilmaydi. Max narxi yo'q bo'lsa standart 79 000 kod'dan olinadi.
try {
  await client.execute("update platform_settings set value = 49000 where key = 'subscriptionPrice' and value = 50000");
} catch (e) {
  console.warn("⚠ Pro narxini yangilab bo'lmadi:", e instanceof Error ? e.message : e);
}

// Admin hisobi: ADMIN_PASSWORD (kuchli) berilgan bo'lsa admin hisobi YO'Q bo'lganda shu parol bilan yaratiladi.
// MAVJUD admin paroliga TEGILMAYDI (2026-12-01): ilgari parol har deployda ADMIN_PASSWORD'ga qaytarilib, session_version
// oshirilardi — admin parolni saytda tiklasa/o'zgartirsa, keyingi har deployda paroli eskisiga qaytib, hisobdan chiqib
// ketardi. Majburiy qayta tiklash kerak bo'lsa (parol unutilgan va email ham yo'q) — bir martalik ADMIN_PASSWORD_FORCE=1.
const adminPassword = process.env.ADMIN_PASSWORD;
const adminEmail = (process.env.ADMIN_EMAIL || "admin@redince.uz").toLowerCase();
if (adminPassword && adminPassword !== "admin12345" && adminPassword.length >= 10) {
  const hash = await bcrypt.hash(adminPassword, 12);
  const found = await client.execute({ sql: "select id, password_hash from users where lower(email) = ? limit 1", args: [adminEmail] });
  const row = found.rows[0];
  if (row) {
    const force = process.env.ADMIN_PASSWORD_FORCE === "1";
    const same = await bcrypt.compare(adminPassword, String(row.password_hash ?? ""));
    if (force && !same) {
      await client.execute({
        sql: "update users set password_hash = ?, role = 'admin', is_banned = 0, session_version = coalesce(session_version, 1) + 1, password_changed_at = ? where id = ?",
        args: [hash, Date.now(), row.id],
      });
      console.log(`✓ Admin paroli ADMIN_PASSWORD bo'yicha MAJBURIY yangilandi (${adminEmail}) — ADMIN_PASSWORD_FORCE'ni olib tashlang`);
    } else {
      // Faqat rol/blok tiklanadi (kirish yo'qolmasin) — parol va sessiyalar o'zgarmaydi
      await client.execute({ sql: "update users set role = 'admin', is_banned = 0 where id = ? and (role <> 'admin' or is_banned = 1)", args: [row.id] });
      console.log(`✓ Admin hisobi joyida (${adminEmail})`);
    }
  } else {
    await client.execute({
      sql: "insert into users (id, name, email, password_hash, role, email_verified, username, created_at) values (?, ?, ?, ?, 'admin', 1, ?, ?)",
      args: [randomUUID(), "Kasb Egalari Admin", adminEmail, hash, `boshqaruvchi-${Date.now().toString(36)}`, Date.now()],
    });
    console.log(`✓ Admin hisobi yaratildi (${adminEmail})`);
  }
} else if (process.env.VERCEL || process.env.RAILWAY_ENVIRONMENT) {
  console.warn("! ADMIN_PASSWORD (kamida 10 belgi) berilmagan — admin hisobi bo'lmasa shu bilan yaratiladi.");
}

// Admin 2FA'sini favqulodda o'chirish (2026-12-03): telefon/zaxira kodlar yo'qolsa admin o'z hisobiga kira olmay qolardi.
// Vercel'da ADMIN_RESET_2FA=<admin email> qo'yib Redeploy → 2FA o'chadi, barcha sessiyalar yopiladi. BIR MARTALIK:
// bajarilgach rate_limits'ga belgi yoziladi va shu qiymat keyingi deploylarda e'tiborsiz qoladi (o'zgaruvchi unutilib
// qolsa ham qayta yoqilgan 2FA o'chmaydi). Yana kerak bo'lsa qiymatni o'zgartiring: <email>#2, <email>#3 …
// Faqat admin rolidagi hisobga ta'sir qiladi.
const reset2faRaw = (process.env.ADMIN_RESET_2FA || "").trim().toLowerCase();
const reset2fa = reset2faRaw.split("#")[0].trim();
if (reset2fa.includes("@")) {
  const onceKey = `once:reset2fa:${reset2faRaw}`;
  const done = await client.execute({ sql: "select 1 from rate_limits where key = ?", args: [onceKey] });
  if (done.rows.length) {
    console.log(`· ADMIN_RESET_2FA allaqachon bajarilgan (${reset2faRaw}) — o'tkazildi. O'zgaruvchini olib tashlashingiz mumkin.`);
  } else {
    const r = await client.execute({
      sql: "update users set totp_enabled = 0, totp_secret_enc = null, recovery_codes = '[]', session_version = coalesce(session_version, 1) + 1 where lower(email) = ? and role = 'admin' and (totp_enabled = 1 or totp_secret_enc is not null)",
      args: [reset2fa],
    });
    // Belgi har holda yoziladi: 2FA allaqachon o'chiq bo'lsa ham keyingi deploy uni qayta yoqilgandan keyin o'chirmasin.
    await client.execute({
      sql: "insert or ignore into rate_limits (key, count, reset_at) values (?, 1, ?)",
      args: [onceKey, 253402300799000],
    });
    console.log(r.rowsAffected ? `✓ Admin 2FA o'chirildi (${reset2fa}) — bir martalik, qayta ishlamaydi` : `! ADMIN_RESET_2FA: ${reset2fa} — 2FA yoqilgan admin topilmadi (belgi qo'yildi, keyin ishlamaydi)`);
  }
}
