import "server-only";
import { and, asc, desc, eq, gt, inArray, lt, or, sql } from "drizzle-orm";
import { ApiError } from "@/lib/api";
import { db } from "@/lib/db";
import { stories, storyViews, users, type FileAttachment, type PostMusic, type StorySticker } from "@/lib/db/schema";
import { briefUsers } from "@/lib/groups/service";
import { privateProfileCondition } from "@/lib/privacy/private-profile";
import { STORY_TTL_MS } from "@/lib/social/limits";
import { assertQuota } from "@/lib/social/quota";
import { uid } from "@/lib/utils";
import type { AuthorStories, StoryRailItem, StoryView } from "./types";

type Viewer = { id: string; role: string } | null;

/**
 * Story'lar (Instagram uslubi): 24 soat yashaydi, hammaga ochiq (bloklangan hisob muallifi chiqmaydi).
 * Qator tartibi: o'zim → ko'rilmaganlar (yangisi birinchi) → ko'rilganlar. Limit — lib/social/quota (oddiy: sutkada 4).
 */
export async function createStory(authorId: string, input: { media: FileAttachment | null; caption: string; bg: string | null; music: PostMusic | null; audience?: "public" | "close"; design?: import("./design").StoryDesign | null; sticker?: StorySticker | null }): Promise<{ id: string }> {
  await assertQuota(authorId, "story");
  const now = Date.now();
  const id = uid();
  await db.insert(stories).values({
    id,
    authorId,
    media: input.media,
    caption: input.caption || null,
    bg: input.media ? null : (input.bg ?? "coral"),
    music: input.music,
    audience: input.audience ?? "public",
    sticker: input.sticker ?? null,
    design: input.design ?? null,
    createdAt: new Date(now),
    expiresAt: new Date(now + STORY_TTL_MS),
  });
  return { id };
}

/** Faol story'lari bor mualliflar (bloklanmagan) — qator uchun */
/** «Yaqin do'stlar» story'lari: faqat muallifning ro'yxatidagilarga (va o'ziga/adminga) ko'rinadi */
function closeCond(viewer: Viewer) {
  if (viewer?.role === "admin") return undefined;
  return viewer
    ? or(eq(stories.audience, "public"), eq(stories.authorId, viewer.id), sql`${stories.authorId} in (select cf.owner_id from close_friends cf where cf.friend_id = ${viewer.id})`)
    : eq(stories.audience, "public");
}

export async function storyRail(viewer: Viewer, limit = 30): Promise<StoryRailItem[]> {
  const now = new Date();
  const rows = await db
    .select({ authorId: stories.authorId, n: sql<number>`count(*)`, latest: sql<number>`max(${stories.createdAt})` })
    .from(stories)
    .innerJoin(users, eq(users.id, stories.authorId))
    .where(and(gt(stories.expiresAt, now), eq(users.isBanned, false), closeCond(viewer), privateProfileCondition(stories.authorId, viewer)))
    .groupBy(stories.authorId)
    .orderBy(desc(sql`max(${stories.createdAt})`))
    .limit(limit);
  if (!rows.length) return [];
  // Ko'ruvchi har muallifdan nechtasini ko'rgan
  const seenBy = new Map<string, number>();
  if (viewer) {
    const seen = await db
      .select({ authorId: stories.authorId, n: sql<number>`count(*)` })
      .from(storyViews)
      .innerJoin(stories, eq(stories.id, storyViews.storyId))
      .where(and(eq(storyViews.viewerId, viewer.id), gt(stories.expiresAt, now), inArray(stories.authorId, rows.map((r) => r.authorId))))
      .groupBy(stories.authorId);
    for (const s of seen) seenBy.set(s.authorId, Number(s.n));
  }
  const brief = await briefUsers(rows.map((r) => r.authorId));
  const items = rows
    .map((r) => {
      const author = brief.get(r.authorId);
      if (!author) return null;
      const isMe = viewer?.id === r.authorId;
      return { author, count: Number(r.n), latestAt: Number(r.latest), allSeen: isMe || (seenBy.get(r.authorId) ?? 0) >= Number(r.n), isMe };
    })
    .filter((x): x is StoryRailItem => x !== null);
  return items.sort((a, b) => Number(b.isMe) - Number(a.isMe) || Number(a.allSeen) - Number(b.allSeen) || b.latestAt - a.latestAt);
}

/** Bitta muallifning faol story'lari (eskisi birinchi — Instagram tartibi) */
export async function authorStories(authorId: string, viewer: Viewer): Promise<AuthorStories | null> {
  const author = (await briefUsers([authorId])).get(authorId);
  if (!author) return null;
  const u = await db.query.users.findFirst({ where: eq(users.id, authorId), columns: { isBanned: true } });
  if (!u || u.isBanned) return null;
  const rows = await db.query.stories.findMany({ where: and(eq(stories.authorId, authorId), gt(stories.expiresAt, new Date()), closeCond(viewer), privateProfileCondition(stories.authorId, viewer)), orderBy: [asc(stories.createdAt)] });
  if (!rows.length) return null;
  const isMe = viewer?.id === authorId;
  const canSeeViews = isMe || viewer?.role === "admin";
  const seen = viewer
    ? new Set((await db.select({ id: storyViews.storyId }).from(storyViews).where(and(eq(storyViews.viewerId, viewer.id), inArray(storyViews.storyId, rows.map((r) => r.id))))).map((r) => r.id))
    : new Set<string>();
  const items: StoryView[] = rows.map((r) => ({
    id: r.id,
    sticker: r.sticker ?? null,
    design: r.design ?? null,
    audience: r.audience,
    media: r.media ?? null,
    caption: r.caption,
    bg: r.bg,
    music: r.music ?? null,
    createdAt: r.createdAt.getTime(),
    expiresAt: r.expiresAt.getTime(),
    seen: isMe || seen.has(r.id),
    viewsCount: canSeeViews ? r.viewsCount : null,
  }));
  return { author, items, isMe };
}

/** Ko'rildi: bir marta yoziladi; muallifning o'zi hisoblanmaydi */
export async function markStoryViewed(storyId: string, viewerId: string): Promise<void> {
  const s = await db.query.stories.findFirst({ where: eq(stories.id, storyId), columns: { authorId: true, expiresAt: true } });
  if (!s || s.authorId === viewerId) return;
  const res = await db.insert(storyViews).values({ id: uid(), storyId, viewerId }).onConflictDoNothing();
  if (res.rowsAffected) await db.update(stories).set({ viewsCount: sql`${stories.viewsCount} + 1` }).where(eq(stories.id, storyId));
}

export async function deleteStory(storyId: string, viewer: { id: string; role: string }): Promise<void> {
  const s = await db.query.stories.findFirst({ where: eq(stories.id, storyId), columns: { authorId: true } });
  if (!s) throw new ApiError(404, "Story topilmadi");
  if (s.authorId !== viewer.id && viewer.role !== "admin") throw new ApiError(403, "Faqat muallif o'chira oladi");
  await db.delete(stories).where(eq(stories.id, storyId));
}

/** Kim ko'rdi — faqat muallif/admin */
export async function storyViewers(storyId: string, viewer: { id: string; role: string }) {
  const s = await db.query.stories.findFirst({ where: eq(stories.id, storyId), columns: { authorId: true } });
  if (!s) throw new ApiError(404, "Story topilmadi");
  if (s.authorId !== viewer.id && viewer.role !== "admin") throw new ApiError(403, "Ruxsat yo'q");
  const rows = await db.query.storyViews.findMany({ where: eq(storyViews.storyId, storyId), orderBy: [desc(storyViews.createdAt)], limit: 200 });
  const brief = await briefUsers(rows.map((r) => r.viewerId));
  return rows.map((r) => ({ user: brief.get(r.viewerId), at: r.createdAt.getTime() })).filter((x) => x.user);
}

export interface StoryStats {
  views: number;
  /** Stiker javoblari (so'rovnoma/savol) — aniq, shu story bo'yicha */
  answers: number;
  /** DM orqali kelgan ❤️ va javoblar — TAXMINIY: shu story va muallifning keyingi story'si orasidagi oyna */
  likes: number;
  replies: number;
}

/**
 * Story statistikasi (faqat muallif/admin). ❤️/javob DM sifatida yuboriladi (story ID'si xabarda yo'q),
 * shuning uchun ular story'ning faol oynasida (keyingi story yoki muddat tugaguncha) muallifga kelgan
 * «❤️ Story…» / «↩ Story…» xabarlari bo'yicha sanaladi.
 */
export async function storyStats(storyId: string, viewer: { id: string; role: string }): Promise<StoryStats> {
  const s = await db.query.stories.findFirst({ where: eq(stories.id, storyId), columns: { authorId: true, viewsCount: true, createdAt: true, expiresAt: true } });
  if (!s) throw new ApiError(404, "Story topilmadi");
  if (s.authorId !== viewer.id && viewer.role !== "admin") throw new ApiError(403, "Ruxsat yo'q");
  const from = s.createdAt.getTime();
  const nextRow = await db.get<{ t: number | null }>(sql`select min(created_at) as t from stories where author_id = ${s.authorId} and created_at > ${from}`);
  const to = Math.min(s.expiresAt.getTime(), Number(nextRow?.t ?? Infinity));
  const [ans, dm] = await Promise.all([
    db.get<{ n: number }>(sql`select count(*) as n from story_sticker_answers where story_id = ${storyId}`),
    db.get<{ likes: number; replies: number }>(sql`
      select
        sum(case when m.body like '❤️ Story%' then 1 else 0 end) as likes,
        sum(case when m.body like '↩ Story%' then 1 else 0 end) as replies
      from dm_messages m join conversations c on c.id = m.conversation_id
      where (c.a_id = ${s.authorId} or c.b_id = ${s.authorId}) and m.sender_id <> ${s.authorId}
        and m.deleted_at is null and m.created_at >= ${from} and m.created_at < ${to}`),
  ]);
  return { views: s.viewsCount, answers: Number(ans?.n ?? 0), likes: Number(dm?.likes ?? 0), replies: Number(dm?.replies ?? 0) };
}

/** Egasining so'nggi N kundagi story'lari (Kabinet ro'yxati): ko'rishlar soni bilan */
export async function myRecentStories(userId: string, days = 7): Promise<Array<{ id: string; createdAt: number; expiresAt: number; views: number; kind: "image" | "video" | "text"; thumb: string | null; caption: string | null }>> {
  const rows = await db.query.stories.findMany({
    where: and(eq(stories.authorId, userId), gt(stories.createdAt, new Date(Date.now() - days * 86_400_000))),
    orderBy: [desc(stories.createdAt)],
    limit: 40,
    columns: { id: true, createdAt: true, expiresAt: true, viewsCount: true, media: true, caption: true },
  });
  return rows.map((r) => {
    const isVideo = Boolean(r.media && (r.media.type?.startsWith("video") || /\.(mp4|webm|mov)(\?|$)/i.test(r.media.url)));
    return {
      id: r.id,
      createdAt: r.createdAt.getTime(),
      expiresAt: r.expiresAt.getTime(),
      views: r.viewsCount,
      kind: r.media ? (isVideo ? "video" : "image") : "text",
      thumb: r.media ? (isVideo ? (r.media.poster ?? null) : r.media.url) : null,
      caption: r.caption ? r.caption.slice(0, 80) : null,
    };
  });
}

/** Cron: muddati 3 kundan oldin tugagan story'lar o'chiriladi (ko'rishlar kaskad bilan) */
export async function purgeExpiredStories(): Promise<number> {
  const res = await db.delete(stories).where(lt(stories.expiresAt, new Date(Date.now() - 3 * 86_400_000)));
  return res.rowsAffected;
}
