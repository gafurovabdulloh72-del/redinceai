import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, Clock, Eye, PencilLine } from "lucide-react";
import { after } from "next/server";
import { Avatar } from "@/components/ui";
import { readingMinutes } from "@/lib/blog-shared";
import { ArticleBody } from "@/components/blog/ArticleBody";
import { ArticleSocial } from "@/components/blog/ArticleSocial";
import { articleSocialSummary, listArticleComments } from "@/lib/blog-social";
import { SafeImage } from "@/components/specialists/SafeImage";
import { getCurrentUser } from "@/lib/auth";
import { bumpArticleView, getArticle, listArticles } from "@/lib/blog";
import { SITE } from "@/lib/constants";
import { SITE_URL } from "@/lib/site-url";
import { formatDate } from "@/lib/utils";

import { jsonLdHtml } from "@/lib/seo/json-ld";
// Yumshoq 404 qoidasi: bu papkada loading.tsx YO'Q — yo'q maqola haqiqiy 404 qaytaradi
export const dynamic = "force-dynamic";
type Params = Promise<{ slug: string }>;

export async function generateMetadata({ params }: { params: Params }): Promise<Metadata> {
  const { slug } = await params;
  const a = await getArticle(slug);
  if (!a) return { title: "Maqola topilmadi" };
  return {
    title: a.title.slice(0, 70),
    description: (a.excerpt || a.title).slice(0, 160),
    alternates: { canonical: `/blog/${a.slug}` },
    openGraph: a.coverUrl ? { images: [a.coverUrl.startsWith("http") ? a.coverUrl : `${SITE_URL}${a.coverUrl}`] } : undefined,
    other: { "m-title": "Blog" },
  };
}

export default async function ArticlePage({ params }: { params: Params }) {
  const { slug } = await params;
  const user = await getCurrentUser();
  // Admin va muallifning o'zi qoralamani ham ko'radi (sahifada «Qoralama» belgisi bilan)
  const a = await getArticle(slug, user ? { id: user.id, role: user.role } : null);
  if (!a) notFound();
  if (a.isPublished && user?.id !== a.authorId) after(() => bumpArticleView(a.id).catch(() => undefined));
  const more = a.authorId && a.community ? (await listArticles(4, { authorId: a.authorId })).filter((x) => x.id !== a.id).slice(0, 3) : [];
  // Yurakcha va izohlar — faqat e'lon qilingan maqolada
  const [social, comments] = a.isPublished
    ? await Promise.all([articleSocialSummary(a.id, user?.id ?? null).catch(() => null), listArticleComments(a.id, user ? { id: user.id, role: user.role } : null).catch(() => [])])
    : [null, []];

  const jsonLd = {
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": "Article",
        headline: a.title,
        description: a.excerpt || a.title,
        ...(a.coverUrl ? { image: [a.coverUrl.startsWith("http") ? a.coverUrl : `${SITE_URL}${a.coverUrl}`] } : {}),
        datePublished: a.publishedAt ? new Date(a.publishedAt).toISOString() : undefined,
        dateModified: new Date(a.updatedAt).toISOString(),
        author: a.community && a.authorName ? { "@type": "Person", name: a.authorName, ...(a.authorHref ? { url: `${SITE_URL}${a.authorHref}` } : {}) } : { "@type": "Organization", name: SITE.name },
        publisher: { "@type": "Organization", name: SITE.name, url: SITE_URL },
        mainEntityOfPage: `${SITE_URL}/blog/${a.slug}`,
      },
      {
        "@type": "BreadcrumbList",
        itemListElement: [
          { "@type": "ListItem", position: 1, name: "Blog", item: `${SITE_URL}/blog` },
          { "@type": "ListItem", position: 2, name: a.title, item: `${SITE_URL}/blog/${a.slug}` },
        ],
      },
    ],
  };

  return (
    <div className="container-x animate-fade-up max-w-3xl py-6">
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: jsonLdHtml(jsonLd) }} />
      <Link href="/blog" className="mb-4 inline-flex items-center gap-1.5 text-[13px] font-semibold text-fg-3 transition hover:text-fg">
        <ArrowLeft size={15} /> Blog
      </Link>
      <article>
        <header>
          {!a.isPublished && (
            <p className="mb-3 inline-flex items-center gap-1.5 rounded-full bg-warning-soft px-3 py-1 text-[12px] font-bold text-warning-text">
              <PencilLine size={13} /> {a.reviewState === "pending" ? "Tasdiq kutilmoqda — hali hammaga ko'rinmaydi" : a.reviewState === "rejected" ? "Rad etilgan — faqat siz ko'rasiz" : "Qoralama — faqat adminlar ko'radi"}
            </p>
          )}
          {a.tags.length > 0 && (
            <ul className="mb-3 flex flex-wrap gap-1.5">
              {a.tags.map((t) => (
                <li key={t}>
                  <Link href={`/blog?teg=${encodeURIComponent(t)}`} className="text-[13px] font-semibold text-accent hover:underline">
                    #{t}
                  </Link>
                </li>
              ))}
            </ul>
          )}
          <h1 className="font-display text-[26px] font-bold leading-tight text-fg sm:text-[32px]">{a.title}</h1>
          <div className="mt-4 flex flex-wrap items-center gap-x-3 gap-y-2 text-[13px] text-fg-3">
            {a.community && a.authorName ? (
              a.authorHref ? (
                <Link href={a.authorHref} className="inline-flex items-center gap-2 font-semibold text-fg hover:underline">
                  <Avatar name={a.authorName} src={a.authorAvatar} size={28} decorative /> {a.authorName}
                </Link>
              ) : (
                <span className="inline-flex items-center gap-2 font-semibold text-fg">
                  <Avatar name={a.authorName} src={a.authorAvatar} size={28} decorative /> {a.authorName}
                </span>
              )
            ) : (
              <span className="font-semibold text-fg-2">{SITE.name}</span>
            )}
            <span>{a.publishedAt ? formatDate(new Date(a.publishedAt)) : "E'lon qilinmagan"}</span>
            <span className="inline-flex items-center gap-1">
              <Clock size={13} /> {readingMinutes(a.body)} daq o&apos;qish
            </span>
            {a.viewsCount > 0 && (
              <span className="inline-flex items-center gap-1">
                <Eye size={13} /> {a.viewsCount}
              </span>
            )}
          </div>
        </header>
        {a.coverUrl && (
          <div className="relative mt-5 aspect-[16/9] overflow-hidden rounded-[16px] bg-surface-2 max-sm:-mx-4 max-sm:rounded-none">
            <SafeImage optimize={828} priority src={a.coverUrl} alt={a.title} className="absolute inset-0 h-full w-full object-cover" />
          </div>
        )}
        <div className="mt-6">
          <ArticleBody body={a.body} />
        </div>
      </article>
      {social && <ArticleSocial articleId={a.id} slug={a.slug} loggedIn={Boolean(user)} initialLikes={social.likes} initialLiked={social.liked} initialComments={comments} />}
      {more.length > 0 && (
        <section className="mt-10 border-t border-line pt-6">
          <h2 className="text-[16px] font-bold text-fg">Muallifning boshqa maqolalari</h2>
          <ul className="mt-3 divide-y divide-line">
            {more.map((m) => (
              <li key={m.id}>
                <Link href={`/blog/${m.slug}`} className="block py-3 text-[14.5px] font-semibold text-fg hover:underline">
                  {m.title}
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}
      <div className="mt-10 flex flex-col items-start gap-3 rounded-[16px] border border-line p-5 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <p className="text-[15px] font-bold text-fg">Sizda ham aytadigan gap bormi?</p>
          <p className="mt-1 text-[13px] text-fg-3">Tajribangiz haqida maqola yozing — tasdiqlangach blogda profilingiz bilan chiqadi.</p>
        </div>
        <Link href={user ? "/kabinet/maqolalar/yangi" : "/auth/kirish?next=/kabinet/maqolalar/yangi"} className="btn-accent inline-flex h-10 shrink-0 items-center rounded-full px-5 text-[13.5px] font-semibold">
          Maqola yozish
        </Link>
      </div>
    </div>
  );
}
