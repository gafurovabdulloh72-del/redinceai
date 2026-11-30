import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { ArticleEditor } from "@/components/blog/ArticleEditor";
import { getCurrentUser, loginRedirectPath } from "@/lib/auth";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Yangi maqola", other: { "m-title": "Yangi maqola" } };

export default async function NewArticlePage() {
  const user = await getCurrentUser();
  if (!user) redirect(await loginRedirectPath("/kabinet/maqolalar/yangi"));
  return (
    <div className="animate-fade-up max-w-3xl">
      <Link href="/kabinet/maqolalar" className="mb-3 inline-flex items-center gap-1.5 text-[13px] font-semibold text-fg-3 hover:text-fg">
        <ArrowLeft size={15} /> Maqolalarim
      </Link>
      <h1 className="display-xl mb-5 text-fg max-sm:hidden">Yangi maqola</h1>
      <ArticleEditor initial={{ title: "", excerpt: "", body: "", coverUrl: "", tags: [] }} isAdmin={user.role === "admin"} />
    </div>
  );
}
