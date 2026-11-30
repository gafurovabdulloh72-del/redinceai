import type { Metadata } from "next";
import { Lock, MessageSquareText, Sparkles } from "lucide-react";
import { PageHeader } from "@/components/ui";
import { BriefMatcher } from "@/components/brief/BriefMatcher";
import { getLocale } from "@/lib/i18n/server";
import { getSession } from "@/lib/auth";
import { SITE } from "@/lib/constants";

export async function generateMetadata(): Promise<Metadata> {
  const til = await getLocale();
  const ru = til === "ru";
  return {
    title: ru ? "Найдите мне исполнителя" : "Menga mutaxassis toping",
    description: ru
      ? "Опишите задачу своими словами — подберём 5 подходящих видеографов, монтажёров и дизайнеров по профессии, региону и бюджету."
      : "Vazifani o'z so'zingiz bilan yozing — kasb, hudud va byudjet bo'yicha 5 ta mos videograf, montajchi yoki dizaynerni topib beramiz.",
    alternates: { canonical: "/topish" },
    other: { "m-title": ru ? "Подбор исполнителя" : "Mutaxassis topish" },
    openGraph: { title: `${ru ? "Найдите мне исполнителя" : "Menga mutaxassis toping"} · ${SITE.name}`, images: ["/opengraph-image"] },
  };
}

/** «Menga mutaxassis toping» (2026-11-30): matn → 5 ta mos ijodkor (POST /api/topish; hech narsa saqlanmaydi) */
export default async function TopishPage({ searchParams }: { searchParams: Promise<{ q?: string | string[] }> }) {
  const [til, sp, session] = await Promise.all([getLocale(), searchParams, getSession()]);
  const ru = til === "ru";
  const q = typeof sp.q === "string" ? sp.q.slice(0, 600) : "";
  const steps = ru
    ? [
        { icon: MessageSquareText, text: "Опишите задачу своими словами" },
        { icon: Sparkles, text: "Мы определим профессию, регион и бюджет" },
        { icon: Lock, text: "Ничего не сохраняется, контакты — только через платформу" },
      ]
    : [
        { icon: MessageSquareText, text: "Vazifani o'z so'zingiz bilan yozing" },
        { icon: Sparkles, text: "Kasb, hudud va byudjetni o'zimiz aniqlaymiz" },
        { icon: Lock, text: "Hech narsa saqlanmaydi, kontakt — faqat platforma orqali" },
      ];
  return (
    <div className="container-x max-w-3xl">
      <PageHeader
        title={ru ? "Найдите мне исполнителя" : "Menga mutaxassis toping"}
        description={ru ? "Напишите, что нужно сделать — подберём 5 подходящих исполнителей и объясним, почему." : "Nima qilish kerakligini yozing — 5 ta mos ijodkorni topib, nega mosligini tushuntiramiz."}
      />
      <ul className="mb-5 mt-4 flex flex-wrap gap-x-5 gap-y-2 max-sm:mt-0">
        {steps.map((s) => (
          <li key={s.text} className="flex items-center gap-1.5 text-[12.5px] text-fg-3">
            <s.icon size={13} className="text-accent" aria-hidden /> {s.text}
          </li>
        ))}
      </ul>
      <BriefMatcher initialText={q} loggedIn={Boolean(session)} />
    </div>
  );
}
