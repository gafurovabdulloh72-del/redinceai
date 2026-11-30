import { formatPrice } from "@/lib/utils";
import type { KpiPoint } from "@/lib/admin/kpi";

/**
 * Admin KPI kartasi (server komponent, kutubxonasiz inline SVG): 30 kunlik ustunli mini-grafiklar —
 * ro'yxatdan o'tish, tushum, faol foydalanuvchilar. Har ustunda <title> (sichqoncha ustida kun + qiymat).
 * Oxirgi ustun (bugun) to'qroq — kun hali tugamagan.
 */
const W = 300;
const H = 64;

function Bars({ values, days, fmt, tone }: { values: number[]; days: string[]; fmt: (v: number) => string; tone: string }) {
  const max = Math.max(1, ...values);
  const step = W / values.length;
  const bw = Math.max(2, step - 2);
  return (
    <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" className={`mt-2 h-16 w-full ${tone}`} role="img" aria-label="30 kunlik grafik">
      <line x1="0" x2={W} y1={H - 0.5} y2={H - 0.5} stroke="currentColor" strokeOpacity="0.15" />
      {values.map((v, i) => {
        const h = v > 0 ? Math.max(2, (v / max) * (H - 4)) : 0;
        return (
          <rect key={i} x={i * step + 1} y={H - h} width={bw} height={h} rx="1.5" fill="currentColor" fillOpacity={i === values.length - 1 ? 0.45 : 0.85}>
            <title>{`${days[i]}: ${fmt(v)}`}</title>
          </rect>
        );
      })}
    </svg>
  );
}

export function AdminKpiChart({ points }: { points: KpiPoint[] }) {
  if (!points.length) return null;
  const days = points.map((p) => p.day);
  const sum = (k: "users" | "revenue") => points.reduce((a, p) => a + p[k], 0);
  const avgActive = Math.round(points.reduce((a, p) => a + p.active, 0) / points.length);
  const last7 = (k: keyof Omit<KpiPoint, "day">) => points.slice(-7).reduce((a, p) => a + p[k], 0);
  const prev7 = (k: keyof Omit<KpiPoint, "day">) => points.slice(-14, -7).reduce((a, p) => a + p[k], 0);
  const delta = (k: keyof Omit<KpiPoint, "day">) => {
    const c = last7(k);
    const p = prev7(k);
    if (p <= 0) return c > 0 ? "▲ yangi" : "—";
    const pct = Math.round(((c - p) / p) * 100);
    return pct === 0 ? "= o'tgan hafta" : `${pct > 0 ? "▲" : "▼"} ${Math.abs(pct)}% · 7 kun`;
  };
  const cards = [
    { k: "users" as const, title: "Ro'yxatdan o'tish", total: `${sum("users")} ta`, fmt: (v: number) => `${v} ta`, tone: "text-fg" },
    { k: "revenue" as const, title: "Tushum", total: formatPrice(sum("revenue")), fmt: (v: number) => formatPrice(v), tone: "text-accent" },
    { k: "active" as const, title: "Faol foydalanuvchilar", total: `o'rtacha ${avgActive} / kun`, fmt: (v: number) => `${v} kishi`, tone: "text-success" },
  ];
  return (
    <section aria-labelledby="h-kpi" className="card m-flat p-4 sm:p-5">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 id="h-kpi" className="font-display text-[16px] font-semibold text-fg">
          So&apos;nggi 30 kun
        </h2>
        <span className="text-[12px] text-fg-3">
          {days[0]} — {days[days.length - 1]} · Toshkent vaqti
        </span>
      </div>
      <div className="mt-3 grid gap-4 sm:grid-cols-3">
        {cards.map((c) => (
          <div key={c.k} className="min-w-0">
            <p className="text-[12px] font-semibold text-fg-3">{c.title}</p>
            <p className="mt-0.5 truncate font-display text-[19px] font-semibold tabular-nums text-fg">{c.total}</p>
            <p className="text-[11.5px] text-fg-3">{delta(c.k)}</p>
            <Bars values={points.map((p) => p[c.k])} days={days} fmt={c.fmt} tone={c.tone} />
          </div>
        ))}
      </div>
    </section>
  );
}

/** Ma'lumotni o'zi oladi (Suspense ichida — admin sahifasining asosiy so'rovlarini kutdirmaydi); xato bo'lsa jim */
export async function AdminKpi() {
  const { adminKpiSeries } = await import("@/lib/admin/kpi");
  const points = await adminKpiSeries(30).catch((e) => {
    console.error("[admin-kpi]", e);
    return [] as KpiPoint[];
  });
  return <AdminKpiChart points={points} />;
}
