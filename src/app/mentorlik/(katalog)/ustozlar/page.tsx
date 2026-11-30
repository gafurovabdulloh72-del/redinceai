import type { Metadata } from "next";
import Link from "next/link";
import { BookOpen, ChevronLeft, Star, Users } from "lucide-react";
import { Avatar, EmptyState } from "@/components/ui";
import { rankMentors, type MentorRankSort } from "@/lib/mentorship/service";
import { MENTOR_CATEGORIES } from "@/lib/mentorship/format";
import { cn } from "@/lib/utils";
import { getLocale } from "@/lib/i18n/server";
import type { Locale } from "@/lib/i18n";
import { categoryLabelTr } from "@/lib/i18n/dict/mentorship";

export const dynamic = "force-dynamic";

const t = (til: Locale, uz: string, ru: string) => (til === "ru" ? ru : uz);
const SORTS: Array<[MentorRankSort, string, string]> = [
  ["rating", "Reyting", "Рейтинг"],
  ["students", "O'quvchilar", "Ученики"],
  ["courses", "Kurslar", "Курсы"],
];

export async function generateMetadata(): Promise<Metadata> {
  const til = await getLocale();
  return {
    title: t(til, "Ustozlar reytingi — videomontaj, dizayn, SMM ustozlari", "Рейтинг наставников — монтаж, дизайн, SMM"),
    description: t(til, "Kasb Egalari platformasidagi tasdiqlangan ustozlar: reyting, o'quvchilar soni va kurslar bo'yicha saralangan ro'yxat.", "Проверенные наставники Kasb Egalari: рейтинг, ученики и курсы."),
    alternates: { canonical: "/mentorlik/ustozlar" },
    other: { "m-title": t(til, "Ustozlar", "Наставники") },
  };
}

/** Ustozlar reytingi: tasdiqlangan ustozlar — reyting / o'quvchilar / kurslar bo'yicha, yo'nalish filtri bilan */
export default async function MentorsRankingPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const sp = await searchParams;
  const category = sp.kasb && MENTOR_CATEGORIES.some((c) => c.key === sp.kasb) ? sp.kasb : undefined;
  const sort = SORTS.find(([k]) => k === sp.tartib)?.[0] ?? "rating";
  const [til, list] = await Promise.all([getLocale(), rankMentors({ category, sort })]);

  const href = (next: { kasb?: string | null; tartib?: string | null }) => {
    const q = new URLSearchParams();
    const k = next.kasb === undefined ? category : next.kasb;
    const s = next.tartib === undefined ? sort : next.tartib;
    if (k) q.set("kasb", k);
    if (s && s !== "rating") q.set("tartib", s);
    const qs = q.toString();
    return `/mentorlik/ustozlar${qs ? `?${qs}` : ""}`;
  };

  return (
    <div className="container-x py-4 sm:py-6">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div className="min-w-0 max-sm:hidden">
          <Link href="/mentorlik" className="inline-flex items-center gap-1 text-[13px] font-semibold text-fg-3 hover:text-fg">
            <ChevronLeft size={14} /> {t(til, "Mentorlik", "Менторство")}
          </Link>
          <h1 className="display-xl mt-1 text-fg">{t(til, "Ustozlar reytingi", "Рейтинг наставников")}</h1>
          <p className="mt-1 text-[14px] text-fg-3">{t(til, "Tasdiqlangan ustozlar — reyting, o'quvchilar va kurslar bo'yicha.", "Проверенные наставники — по рейтингу, ученикам и курсам.")}</p>
        </div>
        {/* Saralash — segment */}
        <nav aria-label={t(til, "Saralash", "Сортировка")} className="segment">
          {SORTS.map(([k, uz, ru]) => (
            <Link key={k} href={href({ tartib: k })} aria-current={sort === k ? "page" : undefined} data-active={sort === k ? "true" : undefined} className="segment-item">
              {t(til, uz, ru)}
            </Link>
          ))}
        </nav>
      </header>

      {/* Yo'nalish chiplari */}
      <nav aria-label={t(til, "Yo'nalish", "Направление")} className="no-scrollbar -mx-4 mt-4 flex gap-2 overflow-x-auto px-4 sm:mx-0 sm:flex-wrap sm:px-0">
        <Link href={href({ kasb: null })} className="chip shrink-0" aria-current={!category ? "page" : undefined}>
          {t(til, "Hammasi", "Все")}
        </Link>
        {MENTOR_CATEGORIES.map((c) => (
          <Link key={c.key} href={href({ kasb: c.key })} className="chip shrink-0" aria-current={category === c.key ? "page" : undefined}>
            {categoryLabelTr(til, c.key)}
          </Link>
        ))}
      </nav>

      {list.length === 0 ? (
        <div className="mt-6">
          <EmptyState title={t(til, "Bu yo'nalishda hozircha ustoz yo'q", "В этом направлении пока нет наставников")} description={t(til, "Boshqa yo'nalishni tanlang yoki keyinroq qayting.", "Выберите другое направление или зайдите позже.")} />
        </div>
      ) : (
        <ol className="mt-4 grid gap-2.5 sm:grid-cols-2 lg:grid-cols-3 max-sm:-mx-4 max-sm:gap-0 max-sm:divide-y max-sm:divide-line max-sm:border-y max-sm:border-line">
          {list.map((m, i) => (
            <li key={m.id}>
              <Link href={`/mentorlik/ustoz/${m.slug}`} className="card card-hover m-plain flex items-center gap-3 p-3 max-sm:px-4">
                <span className={cn("w-6 shrink-0 text-center text-[15px] font-bold tabular-nums", i < 3 ? "text-accent" : "text-fg-4")}>{i + 1}</span>
                <span className="relative h-12 w-12 shrink-0 overflow-hidden rounded-full bg-surface-2">
                  {m.photoUrl ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={m.photoUrl} alt="" loading="lazy" className="h-full w-full object-cover object-top" />
                  ) : (
                    <Avatar name={m.name} src={m.avatarUrl} size={48} decorative />
                  )}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[14.5px] font-bold text-fg">{m.name}</span>
                  <span className="mt-0.5 block truncate text-[12.5px] text-fg-3">{m.roleLabel || m.headline || t(til, "Ustoz", "Наставник")}</span>
                  <span className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[12px] text-fg-3">
                    {m.rating > 0 && (
                      <span className="inline-flex items-center gap-1 font-semibold text-fg">
                        <Star size={12} className="fill-accent text-accent" aria-hidden /> {m.rating.toFixed(1)}
                        {m.reviewsCount > 0 && <span className="font-normal text-fg-4">({m.reviewsCount})</span>}
                      </span>
                    )}
                    <span className="inline-flex items-center gap-1" title={t(til, "O'quvchilar", "Ученики")}>
                      <Users size={12} aria-hidden /> {m.studentsCount}
                    </span>
                    <span className="inline-flex items-center gap-1" title={t(til, "Kurslar", "Курсы")}>
                      <BookOpen size={12} aria-hidden /> {m.coursesCount}
                    </span>
                  </span>
                </span>
              </Link>
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}
