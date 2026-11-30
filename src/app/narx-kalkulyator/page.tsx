import type { Metadata } from "next";
import Link from "next/link";
import { PageHeader } from "@/components/ui";
import { PriceCalculator } from "@/components/pricing/PriceCalculator";
import { getCategoryPriceStats } from "@/lib/queries";
import { getLocale } from "@/lib/i18n/server";
import { CATEGORY_BY_SLUG, SITE } from "@/lib/constants";

/** Katalog statistikasi soatiga bir yangilanadi */
export const revalidate = 3600;

export async function generateMetadata(): Promise<Metadata> {
  const til = await getLocale();
  const ru = til === "ru";
  const title = ru ? "Калькулятор цен на услуги видеографа, монтажёра, дизайнера" : "Narx kalkulyatori — videograf, montajchi, dizayner xizmatlari narxi";
  const description = ru
    ? "Сколько стоит видеограф, монтаж или дизайн в Узбекистане? Выберите профессию, опыт и регион — покажем ориентировочную цену в сумах."
    : "Videograf, montaj yoki dizayn O'zbekistonda qancha turadi? Kasb, tajriba va hududni tanlang — so'mdagi taxminiy narxni ko'rsatamiz.";
  return {
    title,
    description,
    alternates: { canonical: "/narx-kalkulyator" },
    other: { "m-title": ru ? "Калькулятор цен" : "Narx kalkulyatori" },
    openGraph: { title: `${title} · ${SITE.name}`, description, images: ["/opengraph-image"] },
  };
}

/** Ommaviy narx kalkulyatori (2026-11-30): lib/pricing.ts suggestPrice + katalogdagi o'rtacha narxlar. ?kasb=<slug> — boshlang'ich kasb */
export default async function PriceCalculatorPage({ searchParams }: { searchParams: Promise<{ kasb?: string }> }) {
  const [til, stats, sp] = await Promise.all([getLocale(), getCategoryPriceStats(), searchParams]);
  const ru = til === "ru";
  const initial = sp.kasb && CATEGORY_BY_SLUG[sp.kasb] ? sp.kasb : "videograf";
  return (
    <div className="container-x max-w-5xl">
      <PageHeader
        title={ru ? "Калькулятор цен" : "Narx kalkulyatori"}
        description={ru ? "Узнайте, сколько стоят услуги исполнителя — до того, как писать ему." : "Ijodkor xizmati qancha turishini unga yozishdan oldin bilib oling."}
      />
      <div className="mt-6 max-sm:mt-0">
        <PriceCalculator stats={stats} initialCategory={initial} />
      </div>
      <p className="mt-6 text-[13px] text-fg-3">
        {ru ? "Не знаете, кого искать? " : "Kimni izlashni bilmaysizmi? "}
        <Link href="/topish" className="font-semibold text-accent-text hover:opacity-80">
          {ru ? "Опишите задачу — подберём" : "Vazifani yozing — topib beramiz"}
        </Link>
        {" · "}
        <Link href="/narxlar" className="font-semibold text-fg-2 hover:text-fg">
          {ru ? "Тарифы платформы" : "Platforma tariflari"}
        </Link>
      </p>
    </div>
  );
}
