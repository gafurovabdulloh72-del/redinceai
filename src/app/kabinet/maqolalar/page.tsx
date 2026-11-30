import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Eye, Newspaper, PenLine } from "lucide-react";
import { EmptyState } from "@/components/ui";
import { getCurrentUser, loginRedirectPath } from "@/lib/auth";
import { listMyArticles, type ArticleCard } from "@/lib/blog";
import { getLocale } from "@/lib/i18n/server";
import { tr } from "@/lib/i18n";
import { KABINET_NAV } from "@/lib/i18n/dict/kabinet";
import { cn, formatDate } from "@/lib/utils";

export const dynamic = "force-dynamic";
export async function generateMetadata(): Promise<Metadata> {
  const til = await getLocale();
  return { title: tr(til, KABINET_NAV.titles["Maqolalarim"]) };
}

function Status({ a }: { a: ArticleCard }) {
  const [text, cls] = a.isPublished ? ["E'lon qilingan", "bg-success-soft text-success-text"] : a.reviewState === "pending" ? ["Tasdiq kutilmoqda", "bg-warning-soft text-warning-text"] : a.reviewState === "rejected" ? ["Rad etilgan", "bg-danger/10 text-danger"] : ["Qoralama", "bg-fg/[0.06] text-fg-3"];
  return <span className={cn("shrink-0 rounded-full px-2.5 py-0.5 text-[11.5px] font-bold", cls)}>{text}</span>;
}

/** Kabinet → Maqolalarim (hamjamiyat maqolalari, 2026-11-30): holat, rad etish sababi, tahrirlash */
export default async function MyArticlesPage() {
  const user = await getCurrentUser();
  if (!user) redirect(await loginRedirectPath("/kabinet/maqolalar"));
  const items = await listMyArticles(user.id);
  return (
    <div className="animate-fade-up">
      <header className="mb-5 flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="display-xl text-fg max-sm:hidden">Maqolalarim</h1>
          <p className="mt-1 max-w-xl text-[13.5px] text-fg-3">Tajribangiz haqida yozing — admin tasdiqlagach maqola blogda ismingiz va profilingiz bilan chiqadi.</p>
        </div>
        <Link href="/kabinet/maqolalar/yangi" className="btn-accent inline-flex h-10 items-center gap-1.5 rounded-full px-4 text-[13.5px] font-semibold">
          <PenLine size={15} /> Yangi maqola
        </Link>
      </header>
      {items.length === 0 ? (
        <EmptyState icon={Newspaper} title="Hali maqola yo'q" description="Birinchi maqolangiz — portfolio'dan keyingi eng yaxshi tanishtiruv. Mijozlar mutaxassisni fikrlashidan taniydi." action={<Link href="/kabinet/maqolalar/yangi" className="btn-accent inline-flex h-10 items-center rounded-full px-5 text-[13.5px] font-semibold">Maqola yozish</Link>} />
      ) : (
        <ul className="divide-y divide-line rounded-[16px] border border-line max-sm:rounded-none max-sm:border-x-0">
          {items.map((a) => (
            <li key={a.id} className="px-4 py-3.5">
              <div className="flex items-start gap-3">
                <div className="min-w-0 flex-1">
                  <Link href={`/kabinet/maqolalar/${a.id}`} className="line-clamp-2 text-[15px] font-semibold text-fg hover:underline">
                    {a.title}
                  </Link>
                  <p className="mt-1 flex flex-wrap items-center gap-x-2 text-[12px] text-fg-3">
                    {a.publishedAt ? formatDate(new Date(a.publishedAt)) : "E'lon qilinmagan"}
                    {a.tags.length > 0 && <span className="text-accent">{a.tags.map((t) => `#${t}`).join(" ")}</span>}
                    {a.isPublished && (
                      <span className="inline-flex items-center gap-1">
                        <Eye size={12} /> {a.viewsCount}
                      </span>
                    )}
                  </p>
                </div>
                <Status a={a} />
              </div>
              {a.reviewState === "rejected" && a.reviewNote && (
                <p className="mt-2 rounded-[10px] bg-danger/[0.06] px-3 py-2 text-[12.5px] text-fg-2" data-no-auto>
                  <b className="text-danger">Sabab:</b> {a.reviewNote}
                </p>
              )}
              <div className="mt-2 flex gap-3 text-[12.5px] font-semibold">
                <Link href={`/kabinet/maqolalar/${a.id}`} className="text-fg-2 hover:text-fg">
                  Tahrirlash
                </Link>
                <Link href={`/blog/${a.slug}`} className="text-fg-2 hover:text-fg">
                  {a.isPublished ? "Ochish" : "Ko'rib chiqish"}
                </Link>
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
