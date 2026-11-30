import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { ArticleEditor } from "@/components/blog/ArticleEditor";
import { getCurrentUser, loginRedirectPath } from "@/lib/auth";
import { getArticleById } from "@/lib/blog";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Maqolani tahrirlash", other: { "m-title": "Tahrirlash" } };

export default async function EditArticlePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const user = await getCurrentUser();
  if (!user) redirect(await loginRedirectPath(`/kabinet/maqolalar/${id}`));
  const a = await getArticleById(id);
  if (!a || a.authorId !== user.id) notFound();
  return (
    <div className="animate-fade-up max-w-3xl">
      <Link href="/kabinet/maqolalar" className="mb-3 inline-flex items-center gap-1.5 text-[13px] font-semibold text-fg-3 hover:text-fg">
        <ArrowLeft size={15} /> Maqolalarim
      </Link>
      <h1 className="display-xl mb-5 text-fg max-sm:hidden">Maqolani tahrirlash</h1>
      <ArticleEditor initial={{ id: a.id, title: a.title, excerpt: a.excerpt, body: a.body, coverUrl: a.coverUrl ?? "", tags: a.tags, isPublished: a.isPublished }} isAdmin={user.role === "admin"} />
    </div>
  );
}
