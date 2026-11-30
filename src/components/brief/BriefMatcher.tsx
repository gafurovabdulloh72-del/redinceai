"use client";

import { useState, type FormEvent } from "react";
import Link from "next/link";
import { ArrowRight, ChevronDown, Search, SlidersHorizontal, Sparkles, Star, Wand2 } from "lucide-react";
import { Avatar, Button, ButtonLink, Spinner, VerifiedBadge } from "@/components/ui";
import { CategoryField } from "@/components/ui/CategoryPicker";
import { MoneyInput } from "@/components/ui/MoneyInput";
import { useLocale } from "@/components/i18n/LocaleProvider";
import { usePresence } from "@/components/motion/usePresence";
import { REGIONS } from "@/lib/constants";
import { SaveSearchButton } from "@/components/specialists/SaveSearchButton";
import { describeSavedQuery } from "@/components/specialists/saved-search-label";
import { cn, formatPrice } from "@/lib/utils";

/** /api/topish javobi (lib/brief-match.ts BriefMatchResult bilan bir xil — kontakt maydonlari yo'q) */
type Item = {
  id: string;
  slug: string;
  name: string;
  avatarUrl: string | null;
  title: string;
  categoryName: string | null;
  city: string;
  rating: number;
  reviewCount: number;
  priceFrom: number;
  isVerified: boolean;
  reason: string;
};
type Result = {
  detected: { categoryName: string | null; regionName: string | null; budget: number | null; via: "ai" | "keywords" };
  items: Item[];
  catalogHref: string;
};

const T = {
  uz: {
    label: "Qanday ish kerak?",
    placeholder: "Masalan: To'yimga videograf kerak, Samarqandda, 3 mln so'mgacha. Dron bilan ham olsa yaxshi.",
    more: "Aniqlashtirish (ixtiyoriy)",
    category: "Kasb",
    region: "Hudud",
    anyRegion: "Istalgan hudud",
    budget: "Byudjet (gacha)",
    submit: "Mos ijodkorlarni topish",
    searching: "Qidirilmoqda…",
    examples: "Namunalar",
    detected: "Tushundik",
    ai: "AI tahlili",
    noResults: "Hozircha mos ijodkor topilmadi. Matnni boshqacha yozib ko'ring yoki katalogni oching.",
    catalog: "Barchasini katalogda ko'rish",
    profile: "Ishlarini ko'rish",
    why: "Nega mos",
    upTo: "gacha",
    error: "Xatolik yuz berdi. Qayta urinib ko'ring.",
    privacy: "Matningiz saqlanmaydi. Ijodkor bilan profil orqali bog'lanasiz.",
    noRating: "Yangi",
  },
  ru: {
    label: "Какая работа нужна?",
    placeholder: "Например: Нужен видеограф на свадьбу в Самарканде, до 3 млн сумов. Желательно с дроном.",
    more: "Уточнить (необязательно)",
    category: "Профессия",
    region: "Регион",
    anyRegion: "Любой регион",
    budget: "Бюджет (до)",
    submit: "Найти подходящих",
    searching: "Ищем…",
    examples: "Примеры",
    detected: "Мы поняли",
    ai: "AI-анализ",
    noResults: "Подходящих исполнителей пока нет. Попробуйте описать иначе или откройте каталог.",
    catalog: "Смотреть всех в каталоге",
    profile: "Смотреть работы",
    why: "Почему подходит",
    upTo: "до",
    error: "Произошла ошибка. Попробуйте ещё раз.",
    privacy: "Текст не сохраняется. Связь с исполнителем — через профиль.",
    noRating: "Новый",
  },
} as const;

const EXAMPLES = {
  uz: ["To'yimga videograf kerak, Toshkentda, 5 mln gacha", "Instagram uchun 10 ta reels montaj qilish", "Kafe uchun logo va brendbuk", "Mahsulot fotosessiyasi, Samarqand"],
  ru: ["Нужен видеограф на свадьбу в Ташкенте", "Монтаж 10 рилс для Instagram", "Логотип и брендбук для кафе", "Предметная фотосъёмка, Самарканд"],
} as const;

/**
 * «Menga mutaxassis toping» formasi (/topish): matn + ixtiyoriy kasb/hudud/byudjet → POST /api/topish → 5 ta mos ijodkor.
 */
export function BriefMatcher({ initialText = "", loggedIn = false }: { initialText?: string; loggedIn?: boolean }) {
  const til = useLocale() === "ru" ? "ru" : "uz";
  const t = T[til];
  const [text, setText] = useState(initialText);
  const [category, setCategory] = useState<string | null>(null);
  const [region, setRegion] = useState("");
  const [budget, setBudget] = useState("");
  const [more, setMore] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [res, setRes] = useState<Result | null>(null);
  const moreP = usePresence(more);

  async function submit(e?: FormEvent) {
    e?.preventDefault();
    if (busy || text.trim().length < 8) return;
    setBusy(true);
    setErr(null);
    try {
      const r = await fetch("/api/topish", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ text: text.trim(), category: category ?? "", region, budget: Number(budget.replace(/\D/g, "")) || 0, til }),
      });
      const j = (await r.json().catch(() => null)) as { ok: boolean; data?: Result; error?: string } | null;
      if (!j?.ok || !j.data) throw new Error(j?.error || t.error);
      setRes(j.data);
      requestAnimationFrame(() => document.getElementById("topish-natija")?.scrollIntoView({ behavior: "smooth", block: "start" }));
    } catch (e2) {
      setErr(e2 instanceof Error ? e2.message : t.error);
    } finally {
      setBusy(false);
    }
  }

  const chips = res
    ? [res.detected.categoryName, res.detected.regionName, res.detected.budget ? `${formatPrice(res.detected.budget, { compact: true })} ${t.upTo}` : null].filter((x): x is string => Boolean(x))
    : [];

  return (
    <div className="space-y-6">
      <form onSubmit={submit} className="card m-flat p-4 sm:p-6">
        <label htmlFor="topish-matn" className="block text-[14px] font-semibold text-fg">
          {t.label}
        </label>
        <textarea
          id="topish-matn"
          value={text}
          onChange={(e) => setText(e.target.value.slice(0, 600))}
          onKeyDown={(e) => {
            if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) void submit();
          }}
          rows={4}
          maxLength={600}
          placeholder={t.placeholder}
          className="field mt-2 min-h-[112px] resize-y leading-relaxed max-md:text-[16px]"
          data-no-auto
        />
        <div className="mt-2 flex flex-wrap items-center gap-1.5">
          <span className="text-[12px] text-fg-3">{t.examples}:</span>
          {EXAMPLES[til].map((ex) => (
            <button key={ex} type="button" onClick={() => setText(ex)} className="chip press max-w-full truncate text-[12px]">
              {ex}
            </button>
          ))}
        </div>

        <button type="button" onClick={() => setMore((v) => !v)} aria-expanded={more} className="press mt-4 inline-flex items-center gap-1.5 text-[13px] font-semibold text-fg-2 hover:text-fg">
          <SlidersHorizontal size={14} /> {t.more}
          <ChevronDown size={14} className={cn("transition-[rotate] duration-200", more && "rotate-180")} />
        </button>
        {moreP.mounted && (
          <div className={cn("mt-3 grid gap-3 sm:grid-cols-3", moreP.closing ? "expand-out" : "expand-in")}>
            <div>
              <span className="mb-1.5 block text-[12px] font-semibold text-fg-3">{t.category}</span>
              <CategoryField value={category} onChange={setCategory} onClear={() => setCategory(null)} />
            </div>
            <label className="block">
              <span className="mb-1.5 block text-[12px] font-semibold text-fg-3">{t.region}</span>
              <select value={region} onChange={(e) => setRegion(e.target.value)} className="field max-md:text-[16px]">
                <option value="">{t.anyRegion}</option>
                {REGIONS.map((r) => (
                  <option key={r.slug} value={r.slug}>
                    {r.name}
                  </option>
                ))}
              </select>
            </label>
            <label className="block">
              <span className="mb-1.5 block text-[12px] font-semibold text-fg-3">{t.budget}</span>
              <MoneyInput value={budget} onChange={setBudget} placeholder="3 000 000" className="max-md:text-[16px]" />
            </label>
          </div>
        )}

        <div className="mt-5 flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
          <p className="text-[12px] text-fg-3">{t.privacy}</p>
          <Button type="submit" variant="accent" size="md" disabled={busy || text.trim().length < 8} className="max-sm:w-full">
            {busy ? <Spinner label={t.searching} /> : <Wand2 size={15} />} {busy ? t.searching : t.submit}
          </Button>
        </div>
        {err && (
          <p role="alert" className="mt-3 text-[13px] font-medium text-danger-text">
            {err}
          </p>
        )}
      </form>

      {res && (
        <section id="topish-natija" className="animate-fade-up scroll-mt-24" aria-live="polite">
          {chips.length > 0 && (
            <div className="mb-3 flex flex-wrap items-center gap-1.5">
              <span className="text-[12.5px] text-fg-3">{t.detected}:</span>
              {chips.map((c) => (
                <span key={c} className="inline-flex h-7 items-center rounded-full bg-surface-2 px-2.5 text-[12.5px] font-semibold text-fg">
                  {c}
                </span>
              ))}
              {res.detected.via === "ai" && (
                <span className="inline-flex items-center gap-1 text-[12px] text-fg-3">
                  <Sparkles size={12} className="text-accent" /> {t.ai}
                </span>
              )}
            </div>
          )}
          {res.items.length === 0 ? (
            <p className="card m-flat p-5 text-[14px] text-fg-2">{t.noResults}</p>
          ) : (
            <ol className="stagger grid gap-3 max-sm:gap-0 max-sm:divide-y max-sm:divide-line max-sm:border-y max-sm:border-line">
              {res.items.map((it, i) => (
                <li key={it.id} className="card card-hover m-plain relative flex items-start gap-3 p-4 max-sm:px-4 max-sm:py-3">
                  <Link href={`/mutaxassislar/${it.slug}`} aria-label={`${it.name} — ${t.profile}`} className="absolute inset-0 z-0 rounded-[inherit]" />
                  <span className="pointer-events-none relative">
                    <Avatar name={it.name} src={it.avatarUrl} size={48} decorative />
                    <span className="absolute -left-1 -top-1 flex h-5 w-5 items-center justify-center rounded-full bg-fg text-[11px] font-bold text-bg">{i + 1}</span>
                  </span>
                  <div className="pointer-events-none relative min-w-0 flex-1">
                    <p className="flex items-center gap-1 truncate text-[15px] font-semibold text-fg">
                      <span className="truncate">{it.name}</span>
                      {it.isVerified && <VerifiedBadge size={14} />}
                    </p>
                    <p className="truncate text-[12.5px] text-fg-3">
                      {it.categoryName ? `${it.categoryName} · ` : ""}
                      {it.city}
                    </p>
                    <p className="mt-1.5 flex items-start gap-1.5 text-[13px] leading-snug text-fg-2">
                      <Sparkles size={13} className="mt-0.5 shrink-0 text-accent" aria-label={t.why} />
                      <span>{it.reason}</span>
                    </p>
                    <p className="mt-1 line-clamp-1 text-[12.5px] text-fg-3" data-no-auto>
                      {it.title}
                    </p>
                  </div>
                  <div className="pointer-events-none relative hidden shrink-0 flex-col items-end gap-1 sm:flex">
                    {it.reviewCount > 0 ? (
                      <span className="inline-flex items-center gap-1 text-[13px] font-semibold tabular-nums text-fg">
                        <Star size={12} className="fill-accent text-accent" /> {it.rating.toFixed(1)}
                        <span className="font-normal text-fg-3">({it.reviewCount})</span>
                      </span>
                    ) : (
                      <span className="text-[12px] text-fg-4">{t.noRating}</span>
                    )}
                    <span className="inline-flex items-center gap-1 text-[12.5px] font-semibold text-fg-2">
                      {t.profile} <ArrowRight size={13} />
                    </span>
                  </div>
                </li>
              ))}
            </ol>
          )}
          <div className="mt-4 flex flex-wrap items-start justify-center gap-2">
            {/* Saqlangan qidiruv: yangi mos ijodkor paydo bo'lsa sayt + Telegram orqali xabar (kunlik cron) */}
            {res.catalogHref.includes("?") && (
              <SaveSearchButton
                query={res.catalogHref.split("?")[1]}
                defaultName={describeSavedQuery(res.catalogHref.split("?")[1])}
                loggedIn={loggedIn}
                loginHref={`/auth/kirish?next=${encodeURIComponent(res.catalogHref)}`}
              />
            )}
            <ButtonLink href={res.catalogHref} variant="outline" size="md" className="max-sm:w-full">
              <Search size={14} /> {t.catalog}
            </ButtonLink>
          </div>
        </section>
      )}
    </div>
  );
}
