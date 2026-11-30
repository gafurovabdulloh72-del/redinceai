import "server-only";
import { and, asc, count, eq, gt } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/lib/db";
import { articleComments, articleLikes, articles, notifications } from "@/lib/db/schema";
import { ApiError } from "@/lib/api";
import { assertNotSpam } from "@/lib/security/spam-filter";
import { briefUsers, type UserBrief } from "@/lib/groups/service";
import { uid } from "@/lib/utils";

/**
 * MAQOLA YURAKCHASI va IZOHLARI (2026-11-30): faqat E'LON QILINGAN maqolaga (qoralama/rad etilgan → 404).
 * Yurakcha — toggle (maqola+foydalanuvchi noyob); izoh — kirgan foydalanuvchi, spam filtri, o'chirish: muallif yoki admin.
 * Maqola muallifiga bildirishnoma: bir maqola bo'yicha har turdan 24 soatda bittadan (xabar bombardimoni bo'lmasin).
 */
export const ARTICLE_COMMENT_MAX = 1000;

export const articleCommentSchema = z.object({
  body: z
    .string({ error: "Izoh matnini yozing" })
    .trim()
    .min(2, { error: "Izoh juda qisqa" })
    .max(ARTICLE_COMMENT_MAX, { error: `Izoh ${ARTICLE_COMMENT_MAX} belgidan oshmasin` }),
});

export interface ArticleCommentView {
  id: string;
  body: string;
  createdAt: number;
  author: Pick<UserBrief, "id" | "name" | "avatarUrl" | "slug" | "isVerified"> | null;
  canDelete: boolean;
}

type Viewer = { id: string; role: string } | null;

/** E'lon qilingan maqolani topadi, aks holda 404 */
async function publishedArticle(id: string) {
  const a = await db.query.articles.findFirst({ where: eq(articles.id, id), columns: { id: true, slug: true, title: true, authorId: true, isPublished: true } });
  if (!a || !a.isPublished) throw new ApiError(404, "Maqola topilmadi");
  return a;
}

async function notifyOnce(userId: string, type: "post_like" | "post_comment", title: string, body: string | null, href: string) {
  try {
    const dup = await db.query.notifications.findFirst({
      where: and(eq(notifications.userId, userId), eq(notifications.type, type), eq(notifications.href, href), gt(notifications.createdAt, new Date(Date.now() - 86_400_000))),
      columns: { id: true },
    });
    if (dup) return;
    const { notify } = await import("@/lib/notifications");
    await notify(userId, type, title, body, href, { skipMail: true });
  } catch (e) {
    console.error("[article:notify]", e);
  }
}

/** Yurakchalar soni + menikimi */
export async function articleLikeState(articleId: string, viewerId: string | null, opts: { requirePublished?: boolean } = {}): Promise<{ count: number; liked: boolean }> {
  if (opts.requirePublished) await publishedArticle(articleId);
  const [[c], mine] = await Promise.all([
    db.select({ n: count() }).from(articleLikes).where(eq(articleLikes.articleId, articleId)),
    viewerId ? db.query.articleLikes.findFirst({ where: and(eq(articleLikes.articleId, articleId), eq(articleLikes.userId, viewerId)), columns: { id: true } }) : Promise.resolve(undefined),
  ]);
  return { count: Number(c?.n ?? 0), liked: Boolean(mine) };
}

/** Yurakcha qo'yish/olish (toggle) */
export async function toggleArticleLike(articleId: string, user: { id: string; name?: string | null }): Promise<{ count: number; liked: boolean }> {
  const a = await publishedArticle(articleId);
  const removed = await db
    .delete(articleLikes)
    .where(and(eq(articleLikes.articleId, articleId), eq(articleLikes.userId, user.id)))
    .returning({ id: articleLikes.id });
  if (!removed.length) {
    const ins = await db.insert(articleLikes).values({ id: uid(), articleId, userId: user.id }).onConflictDoNothing().returning({ id: articleLikes.id });
    if (ins.length && a.authorId && a.authorId !== user.id) {
      await notifyOnce(a.authorId, "post_like", `${user.name || "Foydalanuvchi"} maqolangizga ❤️ qo'ydi`, a.title, `/blog/${a.slug}`);
    }
  }
  return articleLikeState(articleId, user.id);
}

/** Izohlar (yashirilganlari faqat adminga) — eskisi birinchi */
export async function listArticleComments(articleId: string, viewer: Viewer): Promise<ArticleCommentView[]> {
  await publishedArticle(articleId);
  const isAdmin = viewer?.role === "admin";
  const rows = await db.query.articleComments.findMany({
    where: isAdmin ? eq(articleComments.articleId, articleId) : and(eq(articleComments.articleId, articleId), eq(articleComments.hidden, false)),
    orderBy: [asc(articleComments.createdAt)],
    limit: 300,
  });
  const brief = await briefUsers(rows.map((r) => r.authorId));
  return rows.map((r) => {
    const u = brief.get(r.authorId);
    return {
      id: r.id,
      body: r.body,
      createdAt: r.createdAt.getTime(),
      author: u ? { id: u.id, name: u.name, avatarUrl: u.avatarUrl, slug: u.slug, isVerified: u.isVerified } : null,
      canDelete: Boolean(viewer && (viewer.id === r.authorId || isAdmin)),
    };
  });
}

export async function addArticleComment(articleId: string, user: { id: string; role: string; name?: string | null }, body: string): Promise<ArticleCommentView> {
  const a = await publishedArticle(articleId);
  await assertNotSpam(body, "body");
  const row = { id: uid(), articleId, authorId: user.id, body, hidden: false, createdAt: new Date() };
  await db.insert(articleComments).values(row);
  if (a.authorId && a.authorId !== user.id) {
    await notifyOnce(a.authorId, "post_comment", `${user.name || "Foydalanuvchi"} maqolangizga izoh yozdi`, body.slice(0, 120), `/blog/${a.slug}#izohlar`);
  }
  const u = (await briefUsers([user.id])).get(user.id);
  return { id: row.id, body, createdAt: row.createdAt.getTime(), author: u ? { id: u.id, name: u.name, avatarUrl: u.avatarUrl, slug: u.slug, isVerified: u.isVerified } : null, canDelete: true };
}

/** Izohni o'chirish: faqat izoh muallifi yoki admin; begona — 404 (mavjudligini oshkor qilmaydi) */
export async function deleteArticleComment(articleId: string, commentId: string, viewer: { id: string; role: string }): Promise<void> {
  const c = await db.query.articleComments.findFirst({ where: and(eq(articleComments.id, commentId), eq(articleComments.articleId, articleId)), columns: { id: true, authorId: true } });
  if (!c || (c.authorId !== viewer.id && viewer.role !== "admin")) throw new ApiError(404, "Izoh topilmadi");
  await db.delete(articleComments).where(eq(articleComments.id, commentId));
}

/** Maqola sahifasi uchun: yurakcha holati + izohlar soni */
export async function articleSocialSummary(articleId: string, viewerId: string | null): Promise<{ likes: number; liked: boolean; comments: number }> {
  const [like, [c]] = await Promise.all([
    articleLikeState(articleId, viewerId),
    db.select({ n: count() }).from(articleComments).where(and(eq(articleComments.articleId, articleId), eq(articleComments.hidden, false))),
  ]);
  return { likes: like.count, liked: like.liked, comments: Number(c?.n ?? 0) };
}
