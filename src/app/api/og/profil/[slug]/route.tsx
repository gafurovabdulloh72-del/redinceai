import { ImageResponse } from "next/og";
import { readFile } from "node:fs/promises";
import { join, normalize } from "node:path";
import { CATEGORY_BY_SLUG, REGION_BY_SLUG } from "@/lib/constants";
import { GUEST_VIEWER, filterSpecialistForViewer } from "@/lib/privacy";
import { ensureShortCode, getSpecialistBySlug } from "@/lib/queries";
import { hashHue, initials } from "@/lib/utils";
import { SITE_URL } from "@/lib/site-url";
import { OgMark, OgWordmark, brandFonts } from "@/lib/og/brand";
import { qrSvg } from "@/lib/profile/qr";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * GET /api/og/profil/<slug>?f=story|wide[&yuklab=1] — ulashiladigan profil kartasi rasmi (PNG).
 *  - story: 1080×1920 (Instagram/Telegram story), pastida QR kod;
 *  - wide: 1200×630 (post/OG).
 * Faqat MEHMON ko'radigan ma'lumot (filterSpecialistForViewer + GUEST_VIEWER) — kontakt yo'q.
 * Avatar faqat o'z saqlashimizdan (lokal /uploads yoki Blob/R2 ommaviy hosti), PNG/JPEG bo'lsa qo'yiladi;
 * aks holda bosh harflar (satori tashqi tarmoqqa bog'lanib qolmasin).
 */
const HOST = SITE_URL.replace(/^https?:\/\//, "").replace(/\/$/, "");
const FONT = "ui-sans-serif, system-ui, -apple-system, 'Segoe UI', sans-serif";
const AVATAR_MAX = 2 * 1024 * 1024;

function isOwnStorageHost(u: URL): boolean {
  const host = u.hostname.toLowerCase();
  if (u.protocol !== "https:") return false;
  if (host.endsWith(".public.blob.vercel-storage.com")) return true;
  const r2 = (process.env.R2_PUBLIC_BASE ?? "").trim();
  if (!r2) return false;
  try {
    return new URL(r2).hostname.toLowerCase() === host;
  } catch {
    return false;
  }
}

/** PNG/JPEG imzosi bo'yicha MIME (satori boshqa formatni ishonchli chizmaydi) */
function sniff(b: Uint8Array): string | null {
  if (b.length > 8 && b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) return "image/png";
  if (b.length > 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return "image/jpeg";
  return null;
}

async function avatarDataUri(src: string | null): Promise<string | null> {
  if (!src) return null;
  try {
    let bytes: Uint8Array | null = null;
    if (src.startsWith("/uploads/") && !src.includes("..")) {
      const pub = join(process.cwd(), "public");
      const file = normalize(join(pub, src));
      if (!file.startsWith(pub)) return null;
      const buf = await readFile(file);
      if (buf.byteLength > AVATAR_MAX) return null;
      bytes = new Uint8Array(buf);
    } else {
      const u = new URL(src);
      if (!isOwnStorageHost(u)) return null;
      const res = await fetch(u, { redirect: "error", signal: AbortSignal.timeout(3000) });
      if (!res.ok) return null;
      const len = Number(res.headers.get("content-length") ?? 0);
      if (len > AVATAR_MAX) return null;
      const ab = await res.arrayBuffer();
      if (ab.byteLength > AVATAR_MAX) return null;
      bytes = new Uint8Array(ab);
    }
    const mime = sniff(bytes);
    if (!mime) return null;
    return `data:${mime};base64,${Buffer.from(bytes).toString("base64")}`;
  } catch {
    return null;
  }
}

const clip = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);

export async function GET(req: Request, ctx: { params: Promise<{ slug: string }> }) {
  const { slug } = await ctx.params;
  const url = new URL(req.url);
  const story = url.searchParams.get("f") !== "wide";
  const size = story ? { width: 1080, height: 1920 } : { width: 1200, height: 630 };

  const raw = await getSpecialistBySlug(slug).catch(() => undefined);
  if (!raw) return new Response("Topilmadi", { status: raw === null ? 404 : 503 });

  const sp = filterSpecialistForViewer(raw, GUEST_VIEWER);
  const cat = CATEGORY_BY_SLUG[sp.category];
  const region = REGION_BY_SLUG[sp.regionSlug];
  const place = region ? (sp.city && sp.city !== region.capital ? `${sp.city}, ${region.short}` : region.name) : sp.city || "";
  const hue = hashHue(sp.slug);
  const name = clip(sp.user.name, story ? 26 : 28);
  const profession = clip(sp.title || cat?.name || "", story ? 70 : 60);
  const rating = sp.reviewCount > 0 ? `${sp.rating.toFixed(1)} · ${sp.reviewCount} ta sharh` : "Yangi ijodkor";

  const code = raw.shortCode ?? (await ensureShortCode(raw.id).catch(() => null));
  const path = code ? `/u/${code.toUpperCase()}` : `/mutaxassislar/${sp.slug}`;
  const link = `${HOST}${path}`;
  const qr = story ? qrSvg(`${SITE_URL.replace(/\/$/, "")}${path}`, { size: 300, fg: "#121213", bg: "#ffffff" }) : null;

  const [brand, avatar] = await Promise.all([brandFonts(), avatarDataUri(sp.user.avatarUrl)]);
  const avSize = story ? 340 : 180;

  const avatarEl = avatar ? (
    // eslint-disable-next-line @next/next/no-img-element
    <img src={avatar} width={avSize} height={avSize} alt="" style={{ width: avSize, height: avSize, borderRadius: 9999, objectFit: "cover", border: "8px solid rgba(255,255,255,0.92)" }} />
  ) : (
    <div
      style={{
        width: avSize,
        height: avSize,
        borderRadius: 9999,
        background: `hsl(${hue} 45% 42%)`,
        border: "8px solid rgba(255,255,255,0.92)",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        fontSize: avSize * 0.4,
        fontWeight: 700,
        color: "#ffffff",
      }}
    >
      {initials(sp.user.name)}
    </div>
  );

  const chip = (text: string, icon?: "pin" | "star") => (
    <div
      style={{
        display: "flex",
        alignItems: "center",
        gap: 12,
        height: story ? 72 : 52,
        padding: story ? "0 32px" : "0 24px",
        borderRadius: 9999,
        fontSize: story ? 32 : 24,
        fontWeight: 600,
        background: "rgba(255,255,255,0.08)",
        border: "1px solid rgba(255,255,255,0.16)",
        color: icon === "star" ? "#ffd27a" : "#ffffff",
      }}
    >
      {icon === "pin" && (
        <svg width={story ? 32 : 24} height={story ? 32 : 24} viewBox="0 0 24 24" fill="none" stroke="#ff5a36" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
          <path d="M12 21s7-6.2 7-12a7 7 0 1 0-14 0c0 5.8 7 12 7 12z" />
          <circle cx="12" cy="9" r="2.5" />
        </svg>
      )}
      {icon === "star" && (
        <svg width={story ? 32 : 24} height={story ? 32 : 24} viewBox="0 0 24 24">
          <path d="M12 2.5l2.9 6.1 6.6.8-4.9 4.6 1.3 6.6L12 17.3l-5.9 3.3 1.3-6.6-4.9-4.6 6.6-.8z" fill="#ffc24a" />
        </svg>
      )}
      {text}
    </div>
  );

  const verified = sp.isVerified ? (
    <svg width={story ? 64 : 48} height={story ? 64 : 48} viewBox="0 0 24 24">
      <circle cx="12" cy="12" r="11" fill="#ff5a36" />
      <path d="M7.5 12.5l3 3 6-6.5" fill="none" stroke="#ffffff" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  ) : null;

  const body = story ? (
    <div style={{ width: "100%", height: "100%", display: "flex", flexDirection: "column", alignItems: "center", padding: "110px 80px 100px", background: "#121213", color: "#fff", fontFamily: FONT, position: "relative" }}>
      <div style={{ position: "absolute", right: -260, top: -260, width: 820, height: 820, borderRadius: 9999, background: "#ff5a36", opacity: 0.24 }} />
      <div style={{ position: "absolute", left: -300, bottom: 220, width: 760, height: 760, borderRadius: 9999, background: "#7b61ff", opacity: 0.12 }} />
      <div style={{ display: "flex", alignItems: "center", gap: 20 }}>
        <OgMark size={72} />
        <OgWordmark fontSize={46} />
      </div>
      <div style={{ display: "flex", flexDirection: "column", alignItems: "center", marginTop: 150 }}>
        {avatarEl}
        <div style={{ display: "flex", alignItems: "center", gap: 20, marginTop: 56, fontSize: 84, fontWeight: 800, letterSpacing: -2.5, lineHeight: 1.05, textAlign: "center" }}>
          {name}
          {verified}
        </div>
        {profession && <div style={{ display: "flex", marginTop: 22, fontSize: 40, color: "rgba(255,255,255,0.78)", textAlign: "center", maxWidth: 900, justifyContent: "center" }}>{profession}</div>}
        <div style={{ display: "flex", flexWrap: "wrap", justifyContent: "center", gap: 18, marginTop: 48 }}>
          {cat && chip(cat.name)}
          {place && chip(place, "pin")}
          {chip(rating, sp.reviewCount > 0 ? "star" : undefined)}
        </div>
      </div>
      <div style={{ display: "flex", flex: 1 }} />
      <div style={{ display: "flex", alignItems: "center", gap: 40, padding: 32, borderRadius: 36, background: "rgba(255,255,255,0.06)", border: "1px solid rgba(255,255,255,0.14)" }}>
        {qr && (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={`data:image/svg+xml;base64,${Buffer.from(qr).toString("base64")}`} width={220} height={220} alt="" style={{ borderRadius: 20 }} />
        )}
        <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
          <div style={{ display: "flex", fontSize: 30, color: "rgba(255,255,255,0.6)" }}>Ishlarimni ko'ring</div>
          <div style={{ display: "flex", fontSize: 40, fontWeight: 700, color: "#ff8a6b" }}>{link}</div>
        </div>
      </div>
    </div>
  ) : (
    <div style={{ width: "100%", height: "100%", display: "flex", flexDirection: "column", justifyContent: "space-between", padding: "60px 72px", background: "#121213", color: "#fff", fontFamily: FONT, position: "relative" }}>
      <div style={{ position: "absolute", right: -200, top: -240, width: 700, height: 700, borderRadius: 9999, background: "#ff5a36", opacity: 0.26 }} />
      <div style={{ display: "flex", alignItems: "center", gap: 16 }}>
        <OgMark size={56} />
        <OgWordmark fontSize={34} />
      </div>
      <div style={{ display: "flex", alignItems: "center", gap: 40 }}>
        {avatarEl}
        <div style={{ display: "flex", flexDirection: "column", minWidth: 0 }}>
          <div style={{ display: "flex", alignItems: "center", gap: 18, fontSize: 64, fontWeight: 800, letterSpacing: -2, lineHeight: 1.05 }}>
            {name}
            {verified}
          </div>
          {profession && <div style={{ display: "flex", marginTop: 14, fontSize: 30, color: "rgba(255,255,255,0.78)" }}>{profession}</div>}
        </div>
      </div>
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
        <div style={{ display: "flex", gap: 14 }}>
          {place && chip(place, "pin")}
          {chip(rating, sp.reviewCount > 0 ? "star" : undefined)}
        </div>
        <div style={{ display: "flex", fontSize: 26, fontWeight: 700, color: "#ff8a6b" }}>{link}</div>
      </div>
    </div>
  );

  const img = new ImageResponse(body, { ...size, ...brand });
  const headers = new Headers(img.headers);
  headers.set("Cache-Control", "public, max-age=600, s-maxage=3600");
  headers.set("X-Content-Type-Options", "nosniff");
  if (url.searchParams.get("yuklab") === "1") {
    headers.set("Content-Disposition", `attachment; filename="${sp.slug}-${story ? "story" : "karta"}.png"`);
  }
  return new Response(img.body, { status: 200, headers });
}
