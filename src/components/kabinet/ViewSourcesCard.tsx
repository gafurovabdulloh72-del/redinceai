import type { ViewSource } from "@/lib/queries";

const LABELS: Record<ViewSource, { uz: string; ru: string }> = {
  telegram: { uz: "Telegram", ru: "Telegram" },
  instagram: { uz: "Instagram", ru: "Instagram" },
  google: { uz: "Qidiruv (Google, Yandex)", ru: "Поиск (Google, Яндекс)" },
  direct: { uz: "To'g'ridan-to'g'ri / ilova", ru: "Напрямую / приложение" },
  internal: { uz: "Sayt ichidan", ru: "С сайта" },
  other: { uz: "Boshqa saytlar", ru: "Другие сайты" },
};

/**
 * Kabinet: «Qayerdan keldi» — profil ko'rishlari 30 kun, manba bo'yicha (faqat egasiga).
 * Ma'lumot `profile_views.source` dan; shaxsiy ma'lumot yo'q, faqat dag'al guruhlar.
 */
export function ViewSourcesCard({ rows, til }: { rows: Array<{ source: ViewSource; n: number }>; til: "uz" | "ru" }) {
  const total = rows.reduce((a, r) => a + r.n, 0);
  return (
    <section className="card mt-5 p-5 m-flat" aria-labelledby="view-src-title">
      <div className="mb-3 flex items-center gap-2">
        <h2 id="view-src-title" className="font-display text-[15px] font-semibold text-fg">
          {til === "ru" ? "Откуда приходят на профиль" : "Profilga qayerdan kelishdi"}
        </h2>
        <span className="ml-auto text-[12px] text-fg-3">{til === "ru" ? "за 30 дней" : "30 kun"}</span>
      </div>
      {total === 0 ? (
        <p className="text-[12.5px] text-fg-3">
          {til === "ru" ? "Пока нет данных — поделитесь ссылкой на профиль в Telegram или Instagram." : "Hozircha ma'lumot yo'q — profil havolasini Telegram yoki Instagram'da ulashing."}
        </p>
      ) : (
        <ul className="space-y-2.5">
          {rows.map((r) => {
            const pct = Math.round((r.n * 100) / total);
            return (
              <li key={r.source}>
                <div className="flex items-baseline justify-between gap-3 text-[13px]">
                  <span className="text-fg">{LABELS[r.source]?.[til] ?? r.source}</span>
                  <span className="shrink-0 tabular-nums text-fg-3">
                    {r.n} · {pct}%
                  </span>
                </div>
                <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-surface-2" aria-hidden>
                  <div className="h-full rounded-full bg-accent" style={{ width: `${Math.max(pct, 2)}%` }} />
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
