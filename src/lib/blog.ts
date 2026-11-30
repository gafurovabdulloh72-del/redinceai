import "server-only";
import { z } from "zod";
import { and, count, desc, eq, ne, sql } from "drizzle-orm";
import { db } from "@/lib/db";
import { articles, specialists, users, type Article } from "@/lib/db/schema";
import { ApiError } from "@/lib/api";
import { assertNotSpam } from "@/lib/security/spam-filter";
import { uid } from "@/lib/utils";
import { ARTICLE_BODY_MAX, ARTICLE_EXCERPT_MAX, ARTICLE_PENDING_MAX, ARTICLE_TAGS_MAX, ARTICLE_TITLE_MAX, USER_ARTICLE_BODY_MIN, normalizeTags } from "@/lib/blog-shared";

export { ARTICLE_BODY_MAX, ARTICLE_EXCERPT_MAX, ARTICLE_TITLE_MAX } from "@/lib/blog-shared";

/**
 * Blog (kamchilik #48) + HAMJAMIYAT MAQOLALARI (2026-11-30). Admin `/admin/blog`dan to'g'ridan-to'g'ri e'lon qiladi;
 * har kirgan foydalanuvchi `/kabinet/maqolalar`dan yozadi → `reviewState = "pending"` → admin tasdiqlaydi/rad etadi.
 * E'lon qilingan maqolani muallif tahrirlasa — qayta tasdiqqa tushadi (almashtirib qo'yish firibgarligiga qarshi).
 * Matn markdown-lite (ArticleBody), xom HTML yo'q.
 */
const SLUG_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

/** Admin API kiritmasi (route'larda ishlatiladi — route faylidan eksport qilib bo'lmaydi) */
export const articleInputSchema = z.object({
  slug: z.string().trim().min(3).max(80),
  title: z.string().trim().min(5).max(ARTICLE_TITLE_MAX),
  excerpt: z.string().trim().max(ARTICLE_EXCERPT_MAX).optional().default(""),
  body: z.string().trim().min(50).max(ARTICLE_BODY_MAX),
  coverUrl: z.string().trim().max(500).optional().default(""),
  isPublished: z.boolean().optional().default(false),
  tags: z.array(z.string().max(40)).max(10).optional(),
});

/** Foydalanuvchi maqolasi (slug avtomatik, e'lon — faqat admin tasdig'i bilan) */
export const userArticleSchema = z.object({
  title: z.string().trim().min(5).max(ARTICLE_TITLE_MAX),
  excerpt: z.string().trim().max(ARTICLE_EXCERPT_MAX).optional().default(""),
  body: z.string().trim().min(USER_ARTICLE_BODY_MIN, { error: `Matn kamida ${USER_ARTICLE_BODY_MIN} belgi bo'lsin` }).max(ARTICLE_BODY_MAX),
  coverUrl: z.string().trim().max(500).optional().default(""),
  tags: z.array(z.string().max(40)).max(10).optional().default([]),
});
export type UserArticleInput = z.infer<typeof userArticleSchema>;

export type ReviewState = "pending" | "rejected" | null;

export interface ArticleCard {
  id: string;
  slug: string;
  title: string;
  excerpt: string;
  coverUrl: string | null;
  authorName: string | null;
  authorAvatar: string | null;
  /** Mutaxassis bo'lsa — profil manzili */
  authorHref: string | null;
  publishedAt: number | null;
  isPublished: boolean;
  tags: string[];
  reviewState: ReviewState;
  reviewNote: string | null;
  viewsCount: number;
  /** Admin yozganmi (aks holda hamjamiyat maqolasi) */
  community: boolean;
}

type Row = { a: Article; authorName: string | null; authorAvatar: string | null; authorRole: string | null; spSlug: string | null };

function toCard(r: Row): ArticleCard {
  const a = r.a;
  return {
    id: a.id,
    slug: a.slug,
    title: a.title,
    excerpt: a.excerpt,
    coverUrl: a.coverUrl,
    authorName: r.authorName,
    authorAvatar: r.authorAvatar,
    authorHref: r.spSlug ? `/mutaxassislar/${r.spSlug}` : null,
    publishedAt: a.publishedAt?.getTime() ?? null,
    isPublished: a.isPublished,
    tags: Array.isArray(a.tags) ? a.tags : [],
    reviewState: (a.reviewState as ReviewState) ?? null,
    reviewNote: a.reviewNote ?? null,
    viewsCount: a.viewsCount ?? 0,
    community: r.authorRole !== null && r.authorRole !== "admin",
  };
}

const baseSelect = () =>
  db
    .select({ a: articles, authorName: users.name, authorAvatar: users.avatarUrl, authorRole: users.role, spSlug: specialists.slug })
    .from(articles)
    .leftJoin(users, eq(users.id, articles.authorId))
    .leftJoin(specialists, eq(specialists.userId, articles.authorId));

const tagCond = (tag: string) => sql`exists (select 1 from json_each(${articles.tags}) where json_each.value = ${tag})`;

/** Ommaviy ro'yxat — faqat e'lon qilinganlar, yangisi birinchi; `tag` — heshteg filtri */
export async function listArticles(limit = 50, opts: { tag?: string | null; authorId?: string } = {}): Promise<ArticleCard[]> {
  const tag = opts.tag ? normalizeTags([opts.tag])[0] : null;
  const rows = await baseSelect()
    .where(and(eq(articles.isPublished, true), tag ? tagCond(tag) : undefined, opts.authorId ? eq(articles.authorId, opts.authorId) : undefined))
    .orderBy(desc(articles.publishedAt))
    .limit(limit);
  return rows.map(toCard);
}

/** E'lon qilingan maqolalardagi eng ko'p heshteglar */
export async function popularTags(limit = 24): Promise<Array<{ tag: string; n: number }>> {
  const rows = await db.all<{ tag: string; n: number }>(
    sql`select json_each.value as tag, count(*) as n from ${articles}, json_each(${articles.tags}) where ${articles.isPublished} = 1 group by json_each.value order by n desc, tag asc limit ${limit}`,
  );
  return rows.map((r) => ({ tag: String(r.tag), n: Number(r.n) }));
}

/** Admin ro'yxati — qoralamalar va tasdiq kutayotganlar bilan (kutayotganlar birinchi) */
export async function listAllArticles(): Promise<ArticleCard[]> {
  const rows = await baseSelect()
    .orderBy(sql`case when ${articles.reviewState} = 'pending' then 0 else 1 end`, desc(articles.createdAt))
    .limit(300);
  return rows.map(toCard);
}

export async function pendingArticlesCount(): Promise<number> {
  const [r] = await db.select({ n: count() }).from(articles).where(eq(articles.reviewState, "pending"));
  return r?.n ?? 0;
}

export interface ArticleView extends ArticleCard {
  body: string;
  updatedAt: number;
  authorId: string | null;
}

/** Maqola sahifasi: e'lon qilingan; qoralamani faqat admin yoki muallifning o'zi ko'radi */
export async function getArticle(slug: string, viewer: { id: string; role: string } | boolean | null = null): Promise<ArticleView | null> {
  const row = await baseSelect().where(eq(articles.slug, slug)).limit(1).then((r) => r[0]);
  if (!row) return null;
  if (!row.a.isPublished) {
    const ok = viewer === true || (typeof viewer === "object" && viewer !== null && (viewer.role === "admin" || viewer.id === row.a.authorId));
    if (!ok) return null;
  }
  return { ...toCard(row), body: row.a.body, updatedAt: row.a.updatedAt.getTime(), authorId: row.a.authorId };
}

/** Ko'rishlar soni (sahifa ochilganda; bot/takrorlar uchun aniqlik shart emas) */
export async function bumpArticleView(id: string): Promise<void> {
  await db.update(articles).set({ viewsCount: sql`${articles.viewsCount} + 1` }).where(eq(articles.id, id));
}

export interface ArticleInput {
  slug: string;
  title: string;
  excerpt?: string;
  body: string;
  coverUrl?: string | null;
  isPublished?: boolean;
  tags?: string[];
}

function validate(input: ArticleInput) {
  const slug = input.slug.trim().toLowerCase();
  const title = input.title.trim();
  const body = input.body.trim();
  if (!SLUG_RE.test(slug) || slug.length < 3 || slug.length > 80) throw new ApiError(422, "Manzil (slug) noto'g'ri", { slug: "3–80 belgi: kichik lotin harf, raqam, defis" });
  if (title.length < 5 || title.length > ARTICLE_TITLE_MAX) throw new ApiError(422, "Sarlavha 5–160 belgi", { title: "Sarlavha 5–160 belgi" });
  if (body.length < 50 || body.length > ARTICLE_BODY_MAX) throw new ApiError(422, "Matn kamida 50 belgi", { body: `Matn 50–${ARTICLE_BODY_MAX} belgi` });
  assertNotSpam(`${title}\n${body}`);
  return { slug, title, body, excerpt: (input.excerpt ?? "").trim().slice(0, ARTICLE_EXCERPT_MAX), coverUrl: input.coverUrl?.trim() || null, isPublished: Boolean(input.isPublished), tags: normalizeTags(input.tags ?? []) };
}

export async function createArticle(authorId: string, input: ArticleInput): Promise<{ id: string; slug: string }> {
  const v = validate(input);
  const taken = await db.query.articles.findFirst({ where: eq(articles.slug, v.slug), columns: { id: true } });
  if (taken) throw new ApiError(409, "Bu manzil band", { slug: "Boshqa slug tanlang" });
  const id = uid();
  await db.insert(articles).values({ id, ...v, authorId, publishedAt: v.isPublished ? new Date() : null, reviewState: null });
  return { id, slug: v.slug };
}

export async function updateArticle(id: string, input: ArticleInput): Promise<void> {
  const cur = await db.query.articles.findFirst({ where: eq(articles.id, id) });
  if (!cur) throw new ApiError(404, "Maqola topilmadi");
  const v = validate({ ...input, tags: input.tags ?? cur.tags });
  const taken = await db.query.articles.findFirst({ where: and(eq(articles.slug, v.slug), ne(articles.id, id)), columns: { id: true } });
  if (taken) throw new ApiError(409, "Bu manzil band", { slug: "Boshqa slug tanlang" });
  await db
    .update(articles)
    .set({ ...v, updatedAt: new Date(), publishedAt: v.isPublished ? (cur.publishedAt ?? new Date()) : cur.publishedAt, reviewState: v.isPublished ? null : cur.reviewState })
    .where(eq(articles.id, id));
}

/** Admin tahriri uchun: id bo'yicha to'liq maqola (body bilan) */
export async function getArticleById(id: string): Promise<ArticleView | null> {
  const row = await baseSelect().where(eq(articles.id, id)).limit(1).then((r) => r[0]);
  if (!row) return null;
  return { ...toCard(row), body: row.a.body, updatedAt: row.a.updatedAt.getTime(), authorId: row.a.authorId };
}

export async function deleteArticle(id: string): Promise<void> {
  await db.delete(articles).where(eq(articles.id, id));
}

/* ------------------------------------------------------------------ */
/* Hamjamiyat maqolalari                                                */
/* ------------------------------------------------------------------ */
const CYR: Record<string, string> = { а: "a", б: "b", в: "v", г: "g", ғ: "g", д: "d", е: "e", ё: "yo", ж: "j", з: "z", и: "i", й: "y", к: "k", қ: "q", л: "l", м: "m", н: "n", о: "o", ў: "o", п: "p", р: "r", с: "s", т: "t", у: "u", ф: "f", х: "x", ҳ: "h", ц: "s", ч: "ch", ш: "sh", щ: "sh", ъ: "", ы: "i", ь: "", э: "e", ю: "yu", я: "ya" };

/** Sarlavhadan manzil: lotinlashtirish + qisqa tasodifiy qo'shimcha (band bo'lmasin) */
export function slugFromTitle(title: string): string {
  const base = title
    .toLowerCase()
    .split("")
    .map((c) => CYR[c] ?? c)
    .join("")
    .replace(/['ʻ’`]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60)
    .replace(/-+$/g, "");
  return `${base || "maqola"}-${uid().replace(/[^a-z0-9]/gi, "").toLowerCase().slice(0, 5)}`;
}

function checkUserInput(input: UserArticleInput) {
  const title = input.title.trim();
  const body = input.body.trim();
  if (body.length < USER_ARTICLE_BODY_MIN) throw new ApiError(422, `Matn kamida ${USER_ARTICLE_BODY_MIN} belgi bo'lsin`, { body: `Kamida ${USER_ARTICLE_BODY_MIN} belgi` });
  assertNotSpam(`${title}\n${input.excerpt ?? ""}\n${body}`);
  const tags = normalizeTags(input.tags ?? []);
  if (tags.length > ARTICLE_TAGS_MAX) throw new ApiError(422, `Ko'pi bilan ${ARTICLE_TAGS_MAX} ta heshteg`);
  return { title, body, excerpt: (input.excerpt ?? "").trim().slice(0, ARTICLE_EXCERPT_MAX), coverUrl: input.coverUrl?.trim() || null, tags };
}

/** Muallifning maqolalari (barcha holatlar) */
export async function listMyArticles(userId: string): Promise<ArticleCard[]> {
  const rows = await baseSelect().where(eq(articles.authorId, userId)).orderBy(desc(articles.updatedAt)).limit(100);
  return rows.map(toCard);
}

/** Muallif uchun bitta maqola (tahrir formasi) — boshqasiniki 404 */
export async function getMyArticle(userId: string, id: string): Promise<ArticleView> {
  const a = await getArticleById(id);
  if (!a || a.authorId !== userId) throw new ApiError(404, "Maqola topilmadi");
  return a;
}

/** Yangi maqola: admin — darhol e'lon; boshqalar — tasdiqqa (bir vaqtda ≤3 kutayotgan) */
export async function submitArticle(user: { id: string; role: string; name?: string | null }, input: UserArticleInput): Promise<{ id: string; slug: string; published: boolean }> {
  const v = checkUserInput(input);
  const isAdmin = user.role === "admin";
  if (!isAdmin) {
    const [p] = await db.select({ n: count() }).from(articles).where(and(eq(articles.authorId, user.id), eq(articles.reviewState, "pending")));
    if ((p?.n ?? 0) >= ARTICLE_PENDING_MAX) throw new ApiError(429, `Tasdiq kutayotgan ${ARTICLE_PENDING_MAX} ta maqolangiz bor — ko'rib chiqilishini kuting`);
  }
  const id = uid();
  const slug = slugFromTitle(v.title);
  await db.insert(articles).values({ id, slug, ...v, authorId: user.id, isPublished: isAdmin, publishedAt: isAdmin ? new Date() : null, reviewState: isAdmin ? null : "pending" });
  if (!isAdmin) await notifyAdminsAboutArticle(v.title, user.name ?? null);
  return { id, slug, published: isAdmin };
}

/** Muallif tahriri: e'lon qilingan maqola qayta tasdiqqa tushadi (admin bundan mustasno) */
export async function updateMyArticle(user: { id: string; role: string; name?: string | null }, id: string, input: UserArticleInput): Promise<{ pending: boolean }> {
  const cur = await db.query.articles.findFirst({ where: eq(articles.id, id) });
  if (!cur || cur.authorId !== user.id) throw new ApiError(404, "Maqola topilmadi");
  const v = checkUserInput(input);
  const isAdmin = user.role === "admin";
  const now = new Date();
  await db
    .update(articles)
    .set(isAdmin ? { ...v, updatedAt: now } : { ...v, updatedAt: now, isPublished: false, reviewState: "pending", reviewNote: null })
    .where(and(eq(articles.id, id), eq(articles.authorId, user.id)));
  if (!isAdmin) await notifyAdminsAboutArticle(v.title, user.name ?? null);
  return { pending: !isAdmin };
}

export async function deleteMyArticle(userId: string, id: string): Promise<void> {
  const r = await db.delete(articles).where(and(eq(articles.id, id), eq(articles.authorId, userId))).returning({ id: articles.id });
  if (!r.length) throw new ApiError(404, "Maqola topilmadi");
}

/** Admin qarori: tasdiqlash (e'lon) yoki rad etish (sabab bilan) — muallifga xabar */
export async function reviewArticle(id: string, action: "approve" | "reject", note?: string | null): Promise<void> {
  const cur = await db.query.articles.findFirst({ where: eq(articles.id, id) });
  if (!cur) throw new ApiError(404, "Maqola topilmadi");
  const reason = (note ?? "").trim().slice(0, 500);
  if (action === "reject" && reason.length < 3) throw new ApiError(422, "Rad etish sababini yozing", { note: "Sabab kerak" });
  if (action === "approve") {
    await db.update(articles).set({ isPublished: true, publishedAt: cur.publishedAt ?? new Date(), reviewState: null, reviewNote: null, updatedAt: new Date() }).where(eq(articles.id, id));
  } else {
    await db.update(articles).set({ isPublished: false, reviewState: "rejected", reviewNote: reason, updatedAt: new Date() }).where(eq(articles.id, id));
  }
  if (cur.authorId) {
    const { notify } = await import("@/lib/notifications");
    if (action === "approve") await notify(cur.authorId, "account", "Maqolangiz e'lon qilindi", cur.title, `/blog/${cur.slug}`);
    else await notify(cur.authorId, "account", "Maqolangiz rad etildi", `${cur.title} — ${reason}`, "/kabinet/maqolalar");
  }
  // Hamjamiyat maqolasi BIRINCHI marta e'lon qilinganda — rasmiy kanalga e'lon (tahrirdan keyingi qayta tasdiqda takrorlanmaydi)
  if (action === "approve" && !cur.publishedAt) await announceArticleInChannel(cur);
}

/** Rasmiy kanalga «Yangi maqola» posti: sarlavha + qisqa tavsif + /blog/<slug>. Xato tasdiqni to'xtatmaydi. */
async function announceArticleInChannel(a: Pick<Article, "slug" | "title" | "excerpt" | "body" | "authorId">): Promise<void> {
  try {
    const { groups } = await import("@/lib/db/schema");
    const ch = await db.query.groups.findFirst({ where: and(eq(groups.isOfficial, true), eq(groups.kind, "channel")) });
    if (!ch) return;
    const author = a.authorId ? await db.query.users.findFirst({ where: eq(users.id, a.authorId), columns: { name: true } }) : null;
    const excerpt = (a.excerpt || a.body.replace(/[#>*_\-[\]()]/g, " ").replace(/\s+/g, " ")).trim().slice(0, 240);
    const { SITE_URL } = await import("@/lib/site-url");
    const link = `${SITE_URL.replace(/\/$/, "")}/blog/${a.slug}`;
    const body = [`📝 Yangi maqola: ${a.title}`, author?.name ? `Muallif: ${author.name}` : "", excerpt, link].filter(Boolean).join("\n\n").slice(0, 2000);
    const { createPost } = await import("@/lib/groups/service");
    await createPost(ch, ch.ownerId, body, []);
  } catch (e) {
    console.warn("[blog] kanalga e'lon yuborilmadi", e instanceof Error ? e.message : e);
  }
}

async function notifyAdminsAboutArticle(title: string, author: string | null): Promise<void> {
  void import("@/lib/ai/autopilot").then((m) => m.kickAutopilot("moderation")).catch(() => undefined);
  try {
    const { ADMIN_GROUPS, notifyAdmins } = await import("@/lib/notifications");
    await notifyAdmins("report", "Yangi maqola tasdiq kutmoqda", `${author ? `${author}: ` : ""}${title}`, "/admin/blog", { skipMail: true, group: ADMIN_GROUPS.article });
  } catch {
    /* bildirishnoma xatosi maqolani to'xtatmasin */
  }
}

/** Sitemap va RSS uchun e'lon qilinganlar */
export async function getSitemapArticles(): Promise<Array<{ slug: string; title: string; excerpt: string; publishedAt: Date; updatedAt: Date }>> {
  const rows = await db
    .select({ slug: articles.slug, title: articles.title, excerpt: articles.excerpt, publishedAt: articles.publishedAt, updatedAt: articles.updatedAt })
    .from(articles)
    .where(and(eq(articles.isPublished, true), sql`${articles.publishedAt} is not null`))
    .orderBy(desc(articles.publishedAt))
    .limit(500);
  return rows.map((r) => ({ ...r, publishedAt: r.publishedAt ?? r.updatedAt }));
}
