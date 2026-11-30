import type { Metadata } from "next";
import Link from "next/link";
import { Newspaper, PenLine } from "lucide-react";
import { getCurrentUser } from "@/lib/auth";
import { cn } from "@/lib/utils";
import { SafeImage } from "@/components/specialists/SafeImage";
import { listArticles, popularTags } from "@/lib/blog";
import { normalizeTags } from "@/lib/blog-shared";
import { SITE } from "@/lib/constants";
import { formatDate } from "@/lib/utils";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Blog — maslahatlar va yangiliklar",
  description: `${SITE.name} blogi: ijodkorlar uchun amaliy maslahatlar, narx-navo, mijoz bilan ishlash va platforma yangiliklari.`,
  alternates: { canonical: "/blog" },
  other: { "m-title": "Blog" },
};

/** Blog ro'yxati (kamchilik #48): SEO maqolalari — karta ko'rinishida, yangisi birinchi */
export default async function BlogPage({ searchParams }: { searchParams: Promise<{ teg?: string }> }) {
  const { teg } = await searchParams;
  const tag = teg ? (normalizeTags([teg])[0] ?? null) : null;
  const [items, tags, user] = await Promise.all([listArticles(60, { tag }), popularTags(20), getCurrentUser()]);
  const writeHref = user ? "/kabinet/maqolalar/yangi" : "/auth/kirish?next=/kabinet/maqolalar/yangi";
  const chip = "inline-flex h-8 shrink-0 items-center rounded-full border px-3 text-[13px] font-semibold transition";
  return (
    <div className="container-x animate-fade-up py-6">
      <header className="mb-4 flex flex-wrap items-end justify-between gap-3">
        <div className="max-sm:hidden">
          <h1 className="display-xl text-fg">Blog</h1>
          <p className="mt-1.5 max-w-xl text-[14px] text-fg-2">Ijodkorlar yozgan maqolalar: tajriba, maslahatlar, narx-navo va platforma yangiliklari.</p>
        </div>
        <Link href={writeHref} className="btn-accent inline-flex h-10 items-center gap-1.5 rounded-full px-4 text-[13.5px] font-semibold max-sm:w-full max-sm:justify-center">
          <PenLine size={15} /> Maqola yozish
        </Link>
      </header>
      {tags.length > 0 && (
        <nav aria-label="Heshteglar" className="no-scrollbar -mx-4 mb-5 flex gap-2 overflow-x-auto px-4 sm:mx-0 sm:flex-wrap sm:px-0">
          <Link href="/blog" aria-current={!tag ? "page" : undefined} className={cn(chip, !tag ? "border-fg bg-fg text-bg" : "border-line text-fg-2 hover:text-fg")}>
            Hammasi
          </Link>
          {tags.map((t) => (
            <Link key={t.tag} href={`/blog?teg=${encodeURIComponent(t.tag)}`} aria-current={tag === t.tag ? "page" : undefined} className={cn(chip, tag === t.tag ? "border-fg bg-fg text-bg" : "border-line text-fg-2 hover:text-fg")}>
              #{t.tag}
            </Link>
          ))}
        </nav>
      )}
      {items.length === 0 ? (
        <div className="card p-10 text-center text-[14px] text-fg-3 max-sm:!border-0 max-sm:!bg-transparent max-sm:!shadow-none">
          <Newspaper size={34} strokeWidth={1.5} className="mx-auto mb-3 text-fg-3" />
          {tag ? <>#{tag} bo&apos;yicha maqola yo&apos;q.</> : <>Hozircha maqola yo&apos;q — birinchisini siz yozing.</>}
        </div>
      ) : (
        <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 max-sm:gap-0 max-sm:divide-y max-sm:divide-line max-sm:border-y max-sm:border-line">
          {items.map((a) => (
            <li key={a.id} className="m-plain card overflow-hidden p-0 transition hover:border-fg/25">
              <Link href={`/blog/${a.slug}`} className="block max-sm:flex max-sm:gap-3.5 max-sm:px-4 max-sm:py-3">
                {a.coverUrl && (
                  <span className="relative block aspect-[16/9] w-full overflow-hidden bg-surface-2 max-sm:h-20 max-sm:w-28 max-sm:shrink-0 max-sm:rounded-xl">
                    <SafeImage optimize={480} src={a.coverUrl} alt="" className="absolute inset-0 h-full w-full object-cover" />
                  </span>
                )}
                <span className="block min-w-0 p-4 max-sm:p-0">
                  <span className="line-clamp-2 block text-[15.5px] font-bold leading-snug text-fg">{a.title}</span>
                  {a.tags.length > 0 && <span className="mb-1 block truncate text-[12px] font-semibold text-accent">{a.tags.slice(0, 3).map((t) => `#${t}`).join(" ")}</span>}
                  {a.excerpt && <span className="mt-1.5 line-clamp-2 block text-[13px] leading-snug text-fg-2 max-sm:line-clamp-1">{a.excerpt}</span>}
                  <span className="mt-2 block text-[12px] text-fg-3">
                    {a.publishedAt ? formatDate(new Date(a.publishedAt)) : ""}
                    {a.community && a.authorName ? ` · ${a.authorName}` : ""}
                  </span>
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
