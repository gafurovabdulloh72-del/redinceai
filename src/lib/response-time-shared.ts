/**
 * DM javob tezligi (2026-11-30) — klientga xavfsiz yordamchilar.
 * Kunlik cron `specialists.dm_response_minutes` (mediana) va `dm_response_samples` ni yozadi (lib/response-time.ts).
 */

/** Kamida shuncha suhbat bo'lsa belgi ko'rsatiladi */
export const DM_RESPONSE_MIN_SAMPLES = 3;

/**
 * Ko'rsatish uchun javob vaqti (soat): DM medianasi yetarli bo'lsa — u, aks holda buyurtmalar bo'yicha o'rtacha (fallback).
 * null — ma'lumot yo'q (belgi chiqmaydi).
 */
export function effectiveResponseHours(sp: { dmResponseMinutes?: number | null; dmResponseSamples?: number | null }, fallbackHours: number | null = null): number | null {
  if (sp.dmResponseMinutes != null && (sp.dmResponseSamples ?? 0) >= DM_RESPONSE_MIN_SAMPLES) return sp.dmResponseMinutes / 60;
  return fallbackHours;
}
