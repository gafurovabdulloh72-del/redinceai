"use client";

import { useMemo, useState } from "react";
import { Check, Copy, Download, ExternalLink, ImageDown, MonitorPlay, QrCode } from "lucide-react";
import { showToast } from "@/components/ui/toast";
import { Sheet } from "@/components/ui/Sheet";
import { qrSvg } from "@/lib/profile/qr";

/** SVG satrini PNG faylga aylantirib yuklab beradi (canvas orqali, tarmoqsiz) */
async function downloadPng(svg: string, name: string, px = 1024) {
  const img = new Image();
  const url = URL.createObjectURL(new Blob([svg], { type: "image/svg+xml" }));
  try {
    await new Promise<void>((res, rej) => {
      img.onload = () => res();
      img.onerror = () => rej(new Error("svg"));
      img.src = url;
    });
    const c = document.createElement("canvas");
    c.width = px;
    c.height = px;
    const ctx = c.getContext("2d");
    if (!ctx) return;
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(img, 0, 0, px, px);
    const blob = await new Promise<Blob | null>((res) => c.toBlob(res, "image/png"));
    if (!blob) return;
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = name;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  } finally {
    URL.revokeObjectURL(url);
  }
}

function downloadSvg(svg: string, name: string) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([svg], { type: "image/svg+xml" }));
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}

/**
 * Kabinet → Portfolio: «Portfolio saytingiz» — mijozga yuboriladigan vitrina havolasi (nusxalash + ochish),
 * QR kod (SVG/PNG yuklab olish) va story uchun profil kartasi rasmi (/api/og/profil/<slug>).
 */
export function ShowcaseLinkCard({ path, slug, til }: { path: string; slug?: string; til: "uz" | "ru" }) {
  const t = (uz: string, ru: string) => (til === "ru" ? ru : uz);
  const [copied, setCopied] = useState(false);
  const [qrOpen, setQrOpen] = useState(false);
  const [origin, setOrigin] = useState("");
  const fullUrl = origin ? `${origin}${path}` : "";
  const svg = useMemo(() => (fullUrl ? qrSvg(fullUrl, { size: 512, fg: "#121213", bg: "#ffffff", title: fullUrl }) : null), [fullUrl]);
  const fileBase = slug ? `${slug}-portfolio-qr` : "portfolio-qr";

  async function copy() {
    const url = `${window.location.origin}${path}`;
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      showToast(url);
    }
  }
  function openQr() {
    setOrigin(window.location.origin);
    setQrOpen(true);
  }

  return (
    <div className="mb-6 flex flex-wrap items-center gap-3 rounded-[var(--r-md)] border border-line bg-[#1a110b] p-4 text-[#f6ebe0] m-flat sm:p-5">
      <span className="grid h-11 w-11 shrink-0 place-items-center rounded-full bg-[#ff5a36] text-[#1a110b]">
        <MonitorPlay size={20} />
      </span>
      <div className="min-w-0 flex-1">
        <p className="text-[15px] font-bold">{t("Portfolio saytingiz", "Ваш сайт-портфолио")}</p>
        <p className="mt-0.5 truncate text-[12.5px] text-[#f6ebe0]/60">{t("Mijozga Telegram kanal o'rniga shu havolani yuboring — ishlaringiz bitta chiroyli sahifada.", "Отправляйте клиенту эту ссылку вместо канала — все работы на одной странице.")}</p>
      </div>
      <div className="flex flex-wrap gap-2">
        <button type="button" onClick={() => void copy()} className="inline-flex h-10 items-center gap-1.5 rounded-full border border-[#f6ebe0]/40 px-4 text-[13px] font-semibold hover:border-[#f6ebe0]">
          {copied ? <Check size={14} /> : <Copy size={14} />} {copied ? t("Nusxalandi", "Скопировано") : t("Nusxalash", "Копировать")}
        </button>
        <button type="button" onClick={openQr} className="inline-flex h-10 items-center gap-1.5 rounded-full border border-[#f6ebe0]/40 px-4 text-[13px] font-semibold hover:border-[#f6ebe0]" aria-haspopup="dialog">
          <QrCode size={14} /> {t("QR va rasm", "QR и картинка")}
        </button>
        <a href={path} target="_blank" rel="noopener noreferrer" className="inline-flex h-10 items-center gap-1.5 rounded-full bg-[#ff5a36] px-4 text-[13px] font-bold text-[#1a110b] hover:brightness-110">
          {t("Ochish", "Открыть")} <ExternalLink size={14} />
        </a>
      </div>

      <Sheet open={qrOpen} onClose={() => setQrOpen(false)} title={t("QR kod va story rasmi", "QR-код и картинка для сторис")} size="sm">
        <div className="flex flex-col items-center gap-4">
          {svg ? (
            <div className="w-full max-w-[240px] overflow-hidden rounded-[var(--r-md)] border border-line bg-white p-2" dangerouslySetInnerHTML={{ __html: svg.replace(/width="512" height="512"/, 'width="100%" height="100%"') }} />
          ) : (
            <p className="text-[13px] text-fg-3">{t("Havola juda uzun", "Ссылка слишком длинная")}</p>
          )}
          <p className="max-w-full truncate text-[12.5px] text-fg-3" data-no-auto>
            {fullUrl}
          </p>
          {svg && (
            <div className="grid w-full grid-cols-2 gap-2">
              <button type="button" onClick={() => void downloadPng(svg, `${fileBase}.png`)} className="press inline-flex h-10 items-center justify-center gap-1.5 rounded-full border border-line px-3 text-[13px] font-semibold text-fg hover:border-fg">
                <Download size={14} /> PNG
              </button>
              <button type="button" onClick={() => downloadSvg(svg, `${fileBase}.svg`)} className="press inline-flex h-10 items-center justify-center gap-1.5 rounded-full border border-line px-3 text-[13px] font-semibold text-fg hover:border-fg">
                <Download size={14} /> SVG
              </button>
            </div>
          )}
          {slug && (
            <div className="w-full border-t border-line pt-4">
              <p className="text-[13.5px] font-semibold text-fg">{t("Profil kartasi rasmi", "Картинка-визитка профиля")}</p>
              <p className="mt-0.5 text-[12.5px] text-fg-3">{t("Ism, kasb, hudud, reyting va QR — Instagram/Telegram story'ga tayyor.", "Имя, профессия, регион, рейтинг и QR — готово для сторис.")}</p>
              <div className="mt-3 grid grid-cols-2 gap-2">
                <a href={`/api/og/profil/${encodeURIComponent(slug)}?f=story&yuklab=1`} download className="btn-accent press inline-flex h-10 items-center justify-center gap-1.5 rounded-full px-3 text-[13px] font-semibold">
                  <ImageDown size={14} /> {t("Story uchun rasm", "Для сторис")}
                </a>
                <a href={`/api/og/profil/${encodeURIComponent(slug)}?f=wide&yuklab=1`} download className="press inline-flex h-10 items-center justify-center gap-1.5 rounded-full border border-line px-3 text-[13px] font-semibold text-fg hover:border-fg">
                  <ImageDown size={14} /> 1200×630
                </a>
              </div>
            </div>
          )}
        </div>
      </Sheet>
    </div>
  );
}
