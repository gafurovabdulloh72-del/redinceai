import { handler, requireSession } from "@/lib/api";
import { streamProtectedMedia } from "@/lib/media-stream";

/**
 * Rasmni qayta tahrirlash uchun o'z saqlashimizdagi faylni SHU DOMEN orqali beradi (2026-11-30) — R2/Blob CORS'ga
 * bog'liq bo'lmaslik uchun. Faqat kirgan foydalanuvchi, faqat rasm kengaytmasi; xost tekshiruvi `streamProtectedMedia`
 * ichida (o'z /uploads, Vercel Blob, R2_PUBLIC_BASE) — begona URL 404 (SSRF yo'q).
 */
const IMG_RE = /\.(?:jpe?g|png|webp)(?:$|\?)/i;

export const GET = handler(async (req) => {
  await requireSession();
  const url = new URL(req.url).searchParams.get("url") ?? "";
  if (!url || url.length > 600 || !IMG_RE.test(url)) return new Response("Not found", { status: 404 });
  return streamProtectedMedia(url, req, { any: true });
});
