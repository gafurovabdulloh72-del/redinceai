"use client";

import { canOptimizeImg } from "@/lib/img";

/**
 * Mavjud (yuklangan) rasmni qayta kesish/tahrirlash uchun File'ga aylantiradi (2026-11-30, «rasmlarga tahrirlash»).
 * 1) To'g'ridan-to'g'ri (CORS ruxsat bersa); 2) `/api/upload/rasm` (o'z saqlashimiz, shu domen); 3) Next optimizatori;
 * ikkalasi ham bo'lmasa — null (UI «qayta yuklang» deydi).
 */
export async function imageUrlToFile(url: string): Promise<File | null> {
  const tries = [url, `/api/upload/rasm?url=${encodeURIComponent(url)}`];
  if (canOptimizeImg(url)) tries.push(`/_next/image?url=${encodeURIComponent(url)}&w=2048&q=95`);
  for (const u of tries) {
    try {
      const res = await fetch(u, u.startsWith("/") ? { cache: "no-store" } : { mode: "cors", credentials: "omit", cache: "no-store" });
      if (!res.ok) continue;
      const blob = await res.blob();
      if (!blob.type.startsWith("image/") || blob.size === 0) continue;
      const ext = blob.type.includes("png") ? "png" : blob.type.includes("webp") ? "webp" : "jpg";
      return new File([blob], `rasm.${ext}`, { type: blob.type });
    } catch {
      /* keyingi usul */
    }
  }
  return null;
}
