"use client";

import { useState } from "react";
import Link from "next/link";
import { ArrowRight, Handshake, Images, KeyRound, PlayCircle, Wand2, X } from "lucide-react";
import { usePresence } from "@/components/motion/usePresence";
import { cn } from "@/lib/utils";

/**
 * «Bu qanday sayt?» (2026-11-30): mehmon bosh sahifasida 3 qadam — Ishlarni ko'ring → Kontaktni oling → Bevosita kelishing.
 * Harakat faqat `--animate-*` tokenlari bilan (ikonka suzadi, halqa pulslanadi — ketma-ket kechikish).
 * Yopilsa `ke_how=0` cookie (1 yil) — server keyingi safar umuman chizmaydi; kirgan foydalanuvchiga ko'rsatilmaydi (page.tsx).
 * Video tayyor bo'lsa HOW_VIDEO_URL ga manzil yozing — «Videoni ko'rish» tugmasi paydo bo'ladi (o'z saqlashimizdagi mp4/YouTube embed emas, oddiy fayl).
 */
export const HOW_VIDEO_URL: string | null = null;
export const HOW_COOKIE = "ke_how";

const T = {
  uz: {
    title: "Qanday ishlaydi?",
    steps: [
      { title: "Ishlarni ko'ring", text: "Portfolio, reels va sharhlar — tanlashdan oldin hammasi ochiq." },
      { title: "Kontaktni oling", text: "Yoqqan ijodkorning kontaktini bir martalik to'lov bilan oching." },
      { title: "Bevosita kelishing", text: "Narx va muddatni o'zaro gaplashing — vositachisiz." },
    ],
    find: "Menga mutaxassis toping",
    video: "Videoni ko'rish",
    close: "Yopish",
  },
  ru: {
    title: "Как это работает?",
    steps: [
      { title: "Смотрите работы", text: "Портфолио, рилс и отзывы — всё открыто до выбора." },
      { title: "Получите контакт", text: "Откройте контакт исполнителя разовой оплатой." },
      { title: "Договаривайтесь напрямую", text: "Цену и сроки обсуждаете сами — без посредников." },
    ],
    find: "Найдите мне исполнителя",
    video: "Смотреть видео",
    close: "Закрыть",
  },
} as const;

const ICONS = [Images, KeyRound, Handshake];

export function HowItWorks({ til }: { til: "uz" | "ru" }) {
  const t = T[til];
  const [open, setOpen] = useState(true);
  const [video, setVideo] = useState(false);
  const p = usePresence(open);
  if (!p.mounted) return null;

  function dismiss() {
    try {
      document.cookie = `${HOW_COOKIE}=0; path=/; max-age=31536000; samesite=lax`;
    } catch {
      /* cookie bloklangan — faqat shu sahifada yopiladi */
    }
    setOpen(false);
  }

  return (
    <section aria-labelledby="how-title" className={cn("relative mt-4 rounded-[var(--r-md)] border border-line p-4", p.closing ? "expand-out" : "expand-in")}>
      <div className="flex items-center gap-2">
        <h3 id="how-title" className="text-[14px] font-semibold text-fg">
          {t.title}
        </h3>
        <button type="button" onClick={dismiss} aria-label={t.close} className="press -mr-1 ml-auto flex h-8 w-8 items-center justify-center rounded-full text-fg-3 transition-[background-color,color] hover:bg-fg/6 hover:text-fg">
          <X size={15} />
        </button>
      </div>
      <ol className="stagger mt-3 grid gap-3 sm:grid-cols-3">
        {t.steps.map((s, i) => {
          const Icon = ICONS[i];
          return (
            <li key={s.title} className="relative flex items-start gap-3 sm:flex-col sm:gap-2">
              <span className="relative flex h-11 w-11 shrink-0 items-center justify-center">
                <span aria-hidden className="absolute inset-0 rounded-full bg-accent/15 animate-ping-soft motion-reduce:hidden" style={{ animationDelay: `${i * 0.6}s` }} />
                <span className="relative flex h-11 w-11 items-center justify-center rounded-full bg-accent text-white animate-float motion-reduce:animate-none" style={{ animationDelay: `${i * 0.4}s` }}>
                  <Icon size={19} aria-hidden />
                </span>
                <span className="absolute -right-1 -top-1 flex h-5 w-5 items-center justify-center rounded-full bg-fg text-[11px] font-bold text-bg">{i + 1}</span>
              </span>
              <span className="min-w-0">
                <span className="block text-[13.5px] font-semibold text-fg">{s.title}</span>
                <span className="mt-0.5 block text-[12.5px] leading-snug text-fg-3">{s.text}</span>
              </span>
              {i < 2 && <ArrowRight size={14} aria-hidden className="absolute -right-2.5 top-3.5 hidden text-fg-4 sm:block" />}
            </li>
          );
        })}
      </ol>
      <div className="mt-3.5 flex flex-wrap items-center gap-x-4 gap-y-2">
        <Link href="/topish" className="inline-flex items-center gap-1.5 text-[13px] font-semibold text-accent-text hover:opacity-80">
          <Wand2 size={14} /> {t.find}
        </Link>
        {HOW_VIDEO_URL && (
          <button type="button" onClick={() => setVideo((v) => !v)} className="inline-flex items-center gap-1.5 text-[13px] font-semibold text-fg-2 hover:text-fg">
            <PlayCircle size={14} /> {t.video}
          </button>
        )}
      </div>
      {HOW_VIDEO_URL && video && (
        <video src={HOW_VIDEO_URL} controls autoPlay playsInline className="expand-in mt-3 aspect-video w-full rounded-[var(--r-sm)] bg-black" />
      )}
    </section>
  );
}
