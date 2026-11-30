import { vimeoId, youtubeId } from "@/lib/utils";

/**
 * Tashqi video havolasini sayt ichida o'ynaladigan iframe manziliga aylantiradi (portfolio ishlari).
 * Qo'llab-quvvatlanadi: YouTube (shorts ham), Vimeo, Instagram (post/reel/tv), TikTok, Google Drive fayli,
 * Telegram ochiq kanal posti. Tanilmasa — null (tashqi havola tugmasi chiqadi).
 * DIQQAT: yangi xizmat qo'shsangiz `middleware.ts` CSP `frame-src` ga ham xostini yozing.
 */
export interface VideoEmbed {
  src: string;
  /** Tik (9:16) yoki keng (16:9) — ko'ruvchi o'lchamini tanlash uchun */
  vertical: boolean;
  provider: "youtube" | "vimeo" | "instagram" | "tiktok" | "drive" | "telegram";
  /** Asl havola — «Manbada ochish» tugmasi uchun */
  page?: string;
}

export function videoEmbed(url: string): VideoEmbed | null {
  if (!url) return null;
  let u: URL;
  try {
    u = new URL(url);
  } catch {
    return null;
  }
  if (u.protocol !== "https:" && u.protocol !== "http:") return null;
  const host = u.hostname.replace(/^www\.|^m\./, "").toLowerCase();

  const yt = youtubeId(url);
  if (yt) return { src: `https://www.youtube-nocookie.com/embed/${encodeURIComponent(yt)}?autoplay=1&rel=0&playsinline=1`, vertical: /\/shorts\//.test(u.pathname), provider: "youtube" };
  const vm = vimeoId(url);
  if (vm) return { src: `https://player.vimeo.com/video/${vm}?autoplay=1&dnt=1`, vertical: false, provider: "vimeo" };

  if (host === "instagram.com") {
    const m = u.pathname.match(/^\/(?:[\w.]+\/)?(p|reel|reels|tv)\/([\w-]{5,40})/);
    if (m) return { src: `https://www.instagram.com/${m[1] === "reels" ? "reel" : m[1]}/${m[2]}/embed/`, vertical: m[1] !== "p", provider: "instagram" };
  }
  if (host === "tiktok.com") {
    const m = u.pathname.match(/\/video\/(\d{8,25})/);
    if (m) return { src: `https://www.tiktok.com/embed/v2/${m[1]}`, vertical: true, provider: "tiktok" };
  }
  if (host === "drive.google.com") {
    const m = u.pathname.match(/\/file\/d\/([\w-]{10,80})/) ?? (u.pathname === "/open" ? [null, u.searchParams.get("id") ?? ""] : null);
    const id = m?.[1];
    if (id && /^[\w-]{10,80}$/.test(id)) return { src: `https://drive.google.com/file/d/${id}/preview`, vertical: false, provider: "drive" };
  }
  if (host === "t.me" || host === "telegram.me") {
    const m = u.pathname.match(/^\/(?:s\/)?([A-Za-z][\w]{3,31})\/(\d{1,9})\/?$/);
    // DIQQAT: Telegram katta videolarni (~20 MB+) tashqi saytda ko'rsatmaydi («Media is too big») — UI ostida «Telegramda ochish» bor
    if (m) return { src: `https://t.me/${m[1]}/${m[2]}?embed=1&mode=tme`, vertical: false, provider: "telegram", page: `https://t.me/${m[1]}/${m[2]}` };
  }
  return null;
}
