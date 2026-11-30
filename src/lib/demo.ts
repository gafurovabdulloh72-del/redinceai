import { sql, type SQL, type AnyColumn } from "drizzle-orm";

/**
 * DEMO (seed) HISOBLAR — productionda ommaviy ro'yxatlardan yashirish (2026-11-30).
 *
 * `src/lib/db/seed.ts` bo'sh bazada (birinchi deploy, `SEED_ON_START` ≠ "0") ~70 ta demo mutaxassis,
 * mijoz va kontent yaratadi. Ularning barchasining ID'si `seed-` bilan boshlanadi (seed.ts `uid()`),
 * emaili `@example.com` yoki `@redince.uz`. Productionda ular haqiqiy ijodkorlar o'rnida turib qolmasin:
 * katalog / xarita / qidiruv / reels / lenta tavsiyalari / TOP / sitemap'da chiqarilmaydi.
 *
 * Yoqish qoidasi: `HIDE_DEMO=1` — yashiriladi; `HIDE_DEMO=0` — ko'rinadi; berilmasa — faqat Vercel
 * production'da (`VERCEL_ENV=production`) yashiriladi. Lokal dev, CI, `npm start` sinovlari o'zgarmaydi.
 * Profil sahifasining o'zi (to'g'ridan-to'g'ri havola) va admin panel ta'sirlanmaydi.
 */
export function hideDemo(): boolean {
  const v = process.env.HIDE_DEMO;
  if (v === "1") return true;
  if (v === "0") return false;
  return process.env.VERCEL_ENV === "production";
}

/** Seed hisoblari ID prefiksi (seed.ts `uid()`) */
export const DEMO_ID_PREFIX = "seed-";

/**
 * `userIdCol` (users.id / specialists.user_id / posts.author_id …) demo hisobga tegishli bo'lmasin; o'chiq bo'lsa — `1 = 1`.
 * Seed admin ham `seed-` ID oladi — `roleCol` (users.role) berilsa admin yashirilmaydi.
 */
export function notDemoCondition(userIdCol: AnyColumn, roleCol?: AnyColumn): SQL {
  if (!hideDemo()) return sql`1 = 1`;
  if (roleCol) return sql`(${userIdCol} not like ${DEMO_ID_PREFIX + "%"} or ${roleCol} = 'admin')`;
  return sql`${userIdCol} not like ${DEMO_ID_PREFIX + "%"}`;
}

/** Xotiradagi ro'yxatlarni filtrlash uchun */
export function isDemoUserId(id: string | null | undefined): boolean {
  return hideDemo() && typeof id === "string" && id.startsWith(DEMO_ID_PREFIX);
}
