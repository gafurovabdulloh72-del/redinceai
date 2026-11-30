"use client";

import { useEffect, useState } from "react";
import { cn } from "@/lib/utils";
import type { Locale } from "@/lib/i18n";
import { formatSomTr } from "@/lib/i18n/dict/mentorship";
import type { ActiveSale } from "@/lib/mentorship/format";

const DAY_MS = 86_400_000;
const t = (til: Locale, uz: string, ru: string) => (til === "ru" ? ru : uz);

/** Chegirma qolgan vaqti matni: ≤24 soat — «So'nggi kun», aks holda «N kun qoldi» (server ham, klient ham shu funksiya) */
export function saleLeftLabel(til: Locale, endsAt: number, now = Date.now()): string {
  const left = endsAt - now;
  if (left <= DAY_MS) return t(til, "So'nggi kun", "Последний день");
  const d = Math.ceil(left / DAY_MS);
  return til === "ru" ? `Осталось ${d} дн.` : `${d} kun qoldi`;
}

/** Karta narxi: chegirma bo'lsa yangi narx + chizilgan eski narx; bo'lmasa oddiy narx */
export function PriceInline({ price, sale, til, className }: { price: number; sale: ActiveSale | null | undefined; til: Locale; className?: string }) {
  if (!sale) return <span className={cn("shrink-0 font-bold", price ? "text-fg" : "text-success-text", className)}>{formatSomTr(til, price)}</span>;
  return (
    <span className={cn("inline-flex shrink-0 items-baseline gap-1.5", className)}>
      <span className="font-bold text-accent">{formatSomTr(til, sale.price)}</span>
      <s className="text-[11px] font-normal text-fg-4">{formatSomTr(til, sale.old)}</s>
    </span>
  );
}

/** Muqova ustidagi «-N%» belgisi (karta) */
export function SaleBadge({ sale, til, className, short }: { sale: ActiveSale; til: Locale; className?: string; short?: boolean }) {
  return (
    <span className={cn("rounded-md bg-accent px-1.5 py-0.5 text-[10.5px] font-bold uppercase tracking-wide text-white", className)} suppressHydrationWarning>
      -{sale.pct}%{!short && sale.endsAt - Date.now() <= DAY_MS ? ` · ${t(til, "so'nggi kun", "последний день")}` : ""}
    </span>
  );
}

function pad(n: number) {
  return String(n).padStart(2, "0");
}

/**
 * Kurs sahifasi: chegirma bloki — eski narx chizilgan, «-N%», qolgan vaqt. Oxirgi 24 soatda soniyali sanoq
 * (`HH:MM:SS`). Muddat tugasa sahifani yangilashni taklif qiladi — narxni baribir server hal qiladi (quoteItem).
 */
export function SaleCountdown({ sale, til }: { sale: ActiveSale; til: Locale }) {
  const [now, setNow] = useState<number | null>(null);
  useEffect(() => {
    setNow(Date.now());
    const left = sale.endsAt - Date.now();
    const id = window.setInterval(() => setNow(Date.now()), left <= DAY_MS ? 1000 : 60_000);
    return () => window.clearInterval(id);
  }, [sale.endsAt]);
  const left = now == null ? null : sale.endsAt - now;
  const ended = left != null && left <= 0;
  let timer = "";
  if (left != null && left > 0 && left <= DAY_MS) {
    const s = Math.floor(left / 1000);
    timer = `${pad(Math.floor(s / 3600))}:${pad(Math.floor((s % 3600) / 60))}:${pad(s % 60)}`;
  }
  return (
    <div className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-[13px]">
      <s className="text-fg-4">{formatSomTr(til, sale.old)}</s>
      <span className="rounded-md bg-accent px-1.5 py-0.5 text-[11.5px] font-bold text-white">-{sale.pct}%</span>
      <span className={cn("font-semibold", ended ? "text-fg-3" : "text-accent")} suppressHydrationWarning>
        {ended
          ? t(til, "Chegirma tugadi — sahifani yangilang", "Скидка закончилась — обновите страницу")
          : timer
            ? `${t(til, "So'nggi kun", "Последний день")} · ${timer}`
            : saleLeftLabel(til, sale.endsAt, now ?? undefined)}
      </span>
    </div>
  );
}
