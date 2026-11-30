/**
 * Hamjamiyat maqolalari — klientga xavfsiz konstantalar (2026-11-30, zoomerpunk.uz «Maqolalar» g'oyasi).
 * Har kirgan foydalanuvchi maqola yozadi → admin tasdiqlaydi → /blog'da heshteg bilan chiqadi.
 */
export const ARTICLE_TITLE_MAX = 160;
export const ARTICLE_EXCERPT_MAX = 300;
export const ARTICLE_BODY_MAX = 40_000;
/** Foydalanuvchi maqolasi matnining eng kam uzunligi (admin uchun 50) */
export const USER_ARTICLE_BODY_MIN = 300;
export const ARTICLE_TAGS_MAX = 5;
/** Bir vaqtda tasdiq kutayotgan maqolalar soni (bitta muallif) */
export const ARTICLE_PENDING_MAX = 3;

/** Tavsiya etiladigan heshteglar (yozish formasida tugmalar) */
export const SUGGESTED_TAGS = ["montaj", "dizayn", "foto", "video", "motion", "smm", "marketing", "narx", "mijoz", "karyera", "freelance", "portfolio", "ai", "texnika", "dastur", "ilhom", "tajriba", "boshlovchi"] as const;

const TAG_RE = /^[a-z0-9Ѐ-ӿ'ʻ’-]{2,24}$/;

/** «#Montaj, video  ai» → ["montaj","video","ai"] (kichik harf, takrorsiz, ≤5) */
export function normalizeTags(raw: readonly string[] | string): string[] {
  const list = typeof raw === "string" ? raw.split(/[\s,]+/) : raw;
  const out: string[] = [];
  for (const t of list) {
    const v = String(t).trim().replace(/^#+/, "").toLowerCase().replace(/[ʻ’`]/g, "'");
    if (TAG_RE.test(v) && !out.includes(v)) out.push(v);
    if (out.length >= ARTICLE_TAGS_MAX) break;
  }
  return out;
}

/** O'qish vaqti (daqiqa) — ~200 so'z/daqiqa */
export function readingMinutes(body: string): number {
  return Math.max(1, Math.round(body.trim().split(/\s+/).length / 200));
}
