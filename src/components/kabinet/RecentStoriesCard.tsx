import { Eye, Type, Video } from "lucide-react";

type Row = { id: string; createdAt: number; expiresAt: number; views: number; kind: "image" | "video" | "text"; thumb: string | null; caption: string | null };

/** Kabinet: so'nggi 7 kun story'lari va ko'rishlar soni (faqat egasiga; story bo'lmasa chizilmaydi) */
export function RecentStoriesCard({ rows, til }: { rows: Row[]; til: "uz" | "ru" }) {
  if (rows.length === 0) return null;
  const total = rows.reduce((a, r) => a + r.views, 0);
  const now = Date.now();
  const fmt = (ms: number) => {
    const d = new Date(ms + 5 * 3_600_000);
    return `${String(d.getUTCDate()).padStart(2, "0")}.${String(d.getUTCMonth() + 1).padStart(2, "0")} ${String(d.getUTCHours()).padStart(2, "0")}:${String(d.getUTCMinutes()).padStart(2, "0")}`;
  };
  return (
    <section className="card mt-5 p-5 m-flat" aria-labelledby="recent-stories-title">
      <div className="mb-3 flex items-center gap-2">
        <h2 id="recent-stories-title" className="font-display text-[15px] font-semibold text-fg">
          {til === "ru" ? "Мои сторис за 7 дней" : "So'nggi 7 kun story'larim"}
        </h2>
        <span className="ml-auto inline-flex items-center gap-1 text-[12px] tabular-nums text-fg-3">
          <Eye size={13} aria-hidden /> {total}
        </span>
      </div>
      <ul className="-mx-1 flex gap-2.5 overflow-x-auto px-1 pb-1">
        {rows.map((r) => (
          <li key={r.id} className="w-[84px] shrink-0">
            <div className="relative aspect-[9/16] overflow-hidden rounded-[10px] bg-surface-2">
              {r.thumb ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={r.thumb} alt="" loading="lazy" className="h-full w-full object-cover" />
              ) : (
                <div className="grid h-full w-full place-items-center p-1.5 text-center text-[10.5px] leading-tight text-fg-3" data-no-auto>
                  {r.kind === "text" ? r.caption || <Type size={18} aria-hidden /> : <Video size={18} aria-hidden />}
                </div>
              )}
              {r.expiresAt > now && <span className="absolute left-1 top-1 rounded-full bg-accent px-1.5 text-[9.5px] font-semibold text-white">{til === "ru" ? "активна" : "faol"}</span>}
              <span className="absolute inset-x-0 bottom-0 flex items-center gap-1 bg-black/55 px-1.5 py-0.5 text-[11px] font-semibold tabular-nums text-white">
                <Eye size={11} aria-hidden /> {r.views}
              </span>
            </div>
            <p className="mt-1 text-[10.5px] tabular-nums text-fg-3">{fmt(r.createdAt)}</p>
          </li>
        ))}
      </ul>
    </section>
  );
}
