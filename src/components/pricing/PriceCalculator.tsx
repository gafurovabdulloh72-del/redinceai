"use client";

import { useMemo, useState } from "react";
import { ArrowRight, Info, MapPin, Search } from "lucide-react";
import { ButtonLink } from "@/components/ui";
import { CategoryField } from "@/components/ui/CategoryPicker";
import { useLocale } from "@/components/i18n/LocaleProvider";
import { CATEGORY_BY_SLUG, EXPERIENCE_LEVELS, REGIONS } from "@/lib/constants";
import { suggestPrice } from "@/lib/pricing";
import { cn, formatPrice } from "@/lib/utils";

type Stats = Record<string, { n: number; avg: number | null; min: number | null }>;

const T = {
  uz: {
    profession: "Kasb",
    experience: "Tajriba",
    region: "Hudud",
    anyRegion: "Butun O'zbekiston",
    result: "Taxminiy narx",
    perProject: "bitta kichik loyiha / oylik xizmat uchun",
    byLevel: "Tajriba bo'yicha",
    market: (n: number, avg: string | null, min: string | null) =>
      `Saytda ${n} ta mutaxassis${avg ? ` · o'rtacha boshlang'ich narx ${avg}` : ""}${min ? ` · eng arzoni ${min} dan` : ""}`,
    note: "Hisob bozor tahliliga asoslangan taxmin: aniq narx loyiha hajmi, muddat va ijodkor bilan kelishuvga bog'liq.",
    find: "Shu narxda ijodkor topish",
    exp: { junior: "Boshlang'ich", middle: "O'rta", senior: "Tajribali", expert: "Ekspert" } as Record<string, string>,
  },
  ru: {
    profession: "Профессия",
    experience: "Опыт",
    region: "Регион",
    anyRegion: "Весь Узбекистан",
    result: "Ориентировочная цена",
    perProject: "за небольшой проект / месяц работы",
    byLevel: "По уровню опыта",
    market: (n: number, avg: string | null, min: string | null) =>
      `На сайте ${n} исполнителей${avg ? ` · средняя стартовая цена ${avg}` : ""}${min ? ` · от ${min}` : ""}`,
    note: "Расчёт — оценка на основе анализа рынка: итоговая цена зависит от объёма, сроков и договорённости.",
    find: "Найти исполнителя в этом бюджете",
    exp: { junior: "Начинающий", middle: "Средний", senior: "Опытный", expert: "Эксперт" } as Record<string, string>,
  },
} as const;

/** Ommaviy narx kalkulyatori: kasb + tajriba + hudud → suggestPrice() diapazoni (lib/pricing.ts) va katalog statistikasi */
export function PriceCalculator({ stats, initialCategory = "videograf" }: { stats: Stats; initialCategory?: string }) {
  const til = useLocale() === "ru" ? "ru" : "uz";
  const t = T[til];
  const [category, setCategory] = useState(initialCategory);
  const [experience, setExperience] = useState<string>("middle");
  const [region, setRegion] = useState("");

  const price = useMemo(() => suggestPrice({ category, experience, regionSlug: region || null }), [category, experience, region]);
  const levels = useMemo(() => EXPERIENCE_LEVELS.map((e) => ({ key: e.value, ...suggestPrice({ category, experience: e.value, regionSlug: region || null }) })), [category, region]);
  const maxTo = Math.max(...levels.map((l) => l.to));
  const st = stats[category];
  const compact = (n: number) => formatPrice(n, { compact: true });
  const href = `/mutaxassislar?category=${category}${region ? `&region=${region}` : ""}&experience=${experience}&priceMax=${price.to}`;

  return (
    <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)]">
      <div className="card m-flat space-y-4 p-4 sm:p-5">
        <div>
          <span className="mb-1.5 block text-[12px] font-semibold text-fg-3">{t.profession}</span>
          <CategoryField value={category} onChange={setCategory} />
        </div>
        <div>
          <span className="mb-1.5 block text-[12px] font-semibold text-fg-3">{t.experience}</span>
          <div role="radiogroup" aria-label={t.experience} className="grid grid-cols-2 gap-1.5 sm:grid-cols-4">
            {EXPERIENCE_LEVELS.map((e) => (
              <button
                key={e.value}
                type="button"
                role="radio"
                aria-checked={experience === e.value}
                onClick={() => setExperience(e.value)}
                className={cn("press h-10 rounded-[var(--r-sm)] border px-2 text-[13px] font-semibold transition-[background-color,border-color,color]", experience === e.value ? "border-fg bg-fg text-bg" : "border-line text-fg-2 hover:border-fg/40")}
              >
                {t.exp[e.value]}
              </button>
            ))}
          </div>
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
      </div>

      <div className="card m-flat p-4 sm:p-5" aria-live="polite">
        <p className="text-[12.5px] font-semibold text-fg-3">
          {t.result} · {CATEGORY_BY_SLUG[category]?.name}
        </p>
        <p key={`${price.from}-${price.to}`} className="animate-fade-in mt-1 font-display text-[28px] font-semibold leading-tight tabular-nums text-fg sm:text-[32px]">
          {compact(price.from)} – {compact(price.to)}
        </p>
        <p className="text-[12.5px] text-fg-3">{t.perProject}</p>

        <p className="mt-5 text-[12px] font-semibold text-fg-3">{t.byLevel}</p>
        <ul className="mt-2 space-y-2">
          {levels.map((l) => (
            <li key={l.key} className="grid grid-cols-[92px_minmax(0,1fr)] items-center gap-2 text-[12.5px]">
              <span className={cn("truncate", l.key === experience ? "font-semibold text-fg" : "text-fg-3")}>{t.exp[l.key]}</span>
              <span className="min-w-0">
                <span className="relative block h-2 rounded-full bg-surface-2">
                  <span
                    className={cn("absolute inset-y-0 rounded-full transition-[left,width] duration-300", l.key === experience ? "bg-accent" : "bg-fg/20")}
                    style={{ left: `${(l.from / maxTo) * 100}%`, width: `${Math.max(4, ((l.to - l.from) / maxTo) * 100)}%` }}
                  />
                </span>
                <span className={cn("mt-0.5 block text-[11.5px] tabular-nums", l.key === experience ? "font-semibold text-fg" : "text-fg-3")}>
                  {compact(l.from)} – {compact(l.to)}
                </span>
              </span>
            </li>
          ))}
        </ul>

        {st && st.n > 0 && (
          <p className="mt-4 flex items-start gap-1.5 text-[12.5px] text-fg-2">
            <MapPin size={13} className="mt-0.5 shrink-0 text-accent" /> {t.market(st.n, st.avg ? compact(st.avg) : null, st.min ? compact(st.min) : null)}
          </p>
        )}
        <p className="mt-2 flex items-start gap-1.5 text-[12px] text-fg-3">
          <Info size={13} className="mt-0.5 shrink-0" /> {t.note}
        </p>
        <ButtonLink href={href} variant="accent" size="md" className="mt-4 max-sm:w-full">
          <Search size={15} /> {t.find} <ArrowRight size={15} />
        </ButtonLink>
      </div>
    </div>
  );
}
