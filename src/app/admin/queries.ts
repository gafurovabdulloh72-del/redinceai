import "server-only";
import { and, asc, desc, eq, gte, inArray, lt, or, sql, type SQL } from "drizzle-orm";
import { db } from "@/lib/db";
import { auditLogs, dmMessages, groupMessages, postComments, posts, reports, reviews, specialists, users } from "@/lib/db/schema";
import { auditLabel } from "@/lib/security/audit";
import { escapeLike } from "@/lib/utils";

/** admin_payment bitta kod ostida 4 xil amal — meta.action bo'yicha aniq nom (umumiy nom "tasdiqlandi" chalg'itadi) */
const ADMIN_PAYMENT_LABELS: Record<string, string> = {
  confirm: "Admin: o'tkazma tasdiqlandi",
  release: "Admin: pul mutaxassisga o'tkazildi",
  refund: "Admin: pul mijozga qaytarildi",
  cancel: "Admin: to'lov bekor qilindi",
};
/**
 * Admin vositalari (2026-11-10) harakatlarining nomlari. `lib/security/audit.ts` AUDIT_ACTION_LABEL'da yo'q kodlar uchun
 * shu yerda — jurnal sahifasi va CSV'da xom kod («admin_error_resolved») o'rniga o'qiladigan nom chiqadi.
 */
const ADMIN_TOOL_LABELS: Record<string, string> = {
  admin_error_resolved: "Admin: xato hal qilindi",
  admin_vacancy_source_add: "Admin: vakansiya manbasi qo'shildi",
  admin_vacancy_source_update: "Admin: vakansiya manbasi o'zgartirildi",
  admin_vacancy_source_delete: "Admin: vakansiya manbasi o'chirildi",
  admin_vacancy_import_publish: "Admin: kanal e'loni joylandi",
  admin_vacancy_import_reject: "Admin: kanal e'loni rad etildi",
  admin_vacancy_reparse: "Admin: kanal e'lonlari qayta tahlil qilindi",
  admin_launch_gift: "Admin: 1 yil Max sovg'asi hammaga berildi",
  admin_error_reopened: "Admin: xato qayta ochildi",
  admin_error_deleted: "Admin: xato yozuvi o'chirildi",
  admin_errors_cleared: "Admin: xatolar jurnali tozalandi",
  admin_site_banner: "Admin: sayt e'loni saqlandi",
  admin_site_banner_removed: "Admin: sayt e'loni olib tashlandi",
  admin_maintenance_on: "Admin: texnik ishlar rejimi YOQILDI",
  admin_maintenance_off: "Admin: texnik ishlar rejimi o'chirildi",
  admin_maintenance_message: "Admin: texnik ishlar xabari o'zgartirildi",
  admin_cron_run: "Admin: cron qo'lda ishga tushirildi",
  admin_rate_limit_cleared: "Admin: tezlik cheklovi tozalandi",
  admin_sessions_revoked: "Admin: foydalanuvchi sessiyalari tugatildi",
  admin_password_reset_sent: "Admin: parol tiklash havolasi yuborildi",
  admin_ip_block: "Admin: IP bloklandi",
  admin_ip_unblock: "Admin: IP blokdan chiqarildi",
  admin_feedback_done: "Admin: fikr bajarildi deb belgilandi",
  admin_feedback_replied: "Admin: fikrga javob berildi",
  admin_feedback_reopened: "Admin: fikr qayta ochildi",
  // Kodda ishlatiladigan, lekin nomi yozilmagan harakatlar — chiplar va CSV'da xom kod chiqmasin
  admin_challenge_create: "Admin: konkurs yaratildi",
  admin_demo_clean: "Admin: demo ma'lumotlar tozalandi",
  admin_listed_on: "Admin: katalogda ko'rsatildi",
  admin_listed_off: "Admin: katalogdan yashirildi",
  admin_mentor_create: "Admin: mentor qilindi",
  admin_mentor_approved: "Admin: mentor tasdiqlandi",
  admin_mentor_rejected: "Admin: mentor arizasi rad etildi",
  admin_privilege_on: "Admin: imtiyoz berildi",
  admin_privilege_off: "Admin: imtiyoz bekor qilindi",
  admin_profile_created: "Admin: profil yaratildi (katalogga qo'shildi)",
  admin_top_publish: "Admin: TOP reyting e'lon qilindi",
  admin_verify_rejected: "Admin: tasdiq so'rovi rad etildi",
  verification_requested: "Tasdiqlash so'rovi yuborildi",
  google_link: "Google hisobi ulandi",
  vacancy_create: "Vakansiya joylandi",
  vacancy_update: "Vakansiya tahrirlandi",
  vacancy_delete: "Vakansiya o'chirildi",
  vacancy_invite: "Nomzodga taklif yuborildi",
  application_create: "Vakansiyaga ariza yuborildi",
  application_status: "Ariza holati o'zgartirildi",
  application_withdraw: "Ariza qaytarib olindi",
  applicants_export: "Arizalar eksporti (CSV)",
  resume_upsert: "Rezyume saqlandi",
  resume_delete: "Rezyume o'chirildi",
  group_create: "Jamoa yaratildi",
  group_update: "Jamoa sozlamalari o'zgartirildi",
  group_delete: "Jamoa o'chirildi",
  group_member: "Jamoa a'zosi boshqarildi",
  group_invite_rotate: "Jamoa taklif havolasi yangilandi",
  group_message_pin: "Jamoa xabari qadaldi",
  group_message_delete: "Jamoa xabari o'chirildi",
  post_pin: "Post qadaldi",
  post_delete: "Post o'chirildi",
  comment_delete: "Izoh o'chirildi",
};

export function labelFor(action: string, meta?: Record<string, unknown> | null): string {
  if (action === "admin_payment") {
    const a = typeof meta?.action === "string" ? meta.action : null;
    return (a && ADMIN_PAYMENT_LABELS[a]) || "Admin: to'lov amali";
  }
  return ADMIN_TOOL_LABELS[action] ?? auditLabel(action);
}

/* ------------------------------------------------------------------ */
/* Audit jurnali: filtrlar (harakat, kim, sana) — sahifa va CSV eksport */
/* ------------------------------------------------------------------ */
export interface AuditFilter {
  action?: string;
  /** Ism yoki email bo'yicha (qisman moslik) */
  actor?: string;
  /** YYYY-MM-DD (Toshkent kuni boshidan) */
  from?: string;
  /** YYYY-MM-DD (shu kun oxirigacha) */
  to?: string;
  /** Erkin matn: nishon id, harakat kodi yoki meta (JSON matni) ichida qisman moslik */
  q?: string;
  /** Nishon turi (user, order, platform_settings, error_log…) — aniq moslik */
  targetType?: string;
  /** Nishon id — boshidan moslik (to'liq id yoki uning boshi) */
  targetId?: string;
}

const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;
const TASHKENT_OFFSET_MS = 5 * 60 * 60 * 1000;
/** "2026-10-12" → shu kun 00:00 (Toshkent) ms; noto'g'ri bo'lsa null */
export function dayStartMs(day: string | undefined): number | null {
  if (!day || !DAY_RE.test(day)) return null;
  const t = Date.parse(`${day}T00:00:00Z`);
  return Number.isFinite(t) ? t - TASHKENT_OFFSET_MS : null;
}

/** Querystring'dan xavfsiz filtr (noto'g'ri qiymatlar tashlab yuboriladi) */
export function auditFilterFromQuery(q: { action?: string; actor?: string; from?: string; to?: string; q?: string; target?: string; tid?: string }): AuditFilter {
  return {
    // Harakat kodi: kichik harf, raqam va pastki chiziq («2fa_enabled» ham bor)
    action: q.action && /^[a-z0-9_]{1,40}$/.test(q.action) ? q.action : undefined,
    actor: q.actor?.trim() ? q.actor.trim().slice(0, 120) : undefined,
    from: dayStartMs(q.from) != null ? q.from : undefined,
    to: dayStartMs(q.to) != null ? q.to : undefined,
    q: q.q?.trim() && q.q.trim().length >= 2 ? q.q.trim().slice(0, 80) : undefined,
    targetType: q.target && /^[a-z_]{1,40}$/.test(q.target) ? q.target : undefined,
    targetId: q.tid?.trim() ? q.tid.trim().slice(0, 200) : undefined,
  };
}

/* Kursor bo'yicha sahifalash: `<createdAt ms>_<id>` — shu yozuvdan ESKILARI. Offset'dan farqli: jurnalga yangi yozuv
   tushganda sahifalar siljimaydi va chuqur sahifalar ham indeks bo'yicha tez o'qiladi. */
export interface AuditCursor {
  at: number;
  id: string;
}
export function parseAuditCursor(v: string | undefined | null): AuditCursor | null {
  const m = /^(\d{10,16})_([A-Za-z0-9-]{1,64})$/.exec(v ?? "");
  return m ? { at: Number(m[1]), id: m[2] } : null;
}
export const auditCursorOf = (row: { createdAt: Date; id: string }): string => `${row.createdAt.getTime()}_${row.id}`;

function auditWhere(f: AuditFilter): SQL | undefined {
  const conds: SQL[] = [];
  if (f.action) conds.push(eq(auditLogs.action, f.action));
  if (f.actor) {
    const term = `%${escapeLike(f.actor.toLowerCase())}%`;
    const match = db
      .select({ id: users.id })
      .from(users)
      .where(or(sql`lower(${users.name}) like ${term} escape '\\'`, sql`lower(${users.email}) like ${term} escape '\\'`));
    conds.push(inArray(auditLogs.actorId, match));
  }
  if (f.q) {
    const term = `%${escapeLike(f.q.toLowerCase())}%`;
    const m = or(sql`lower(coalesce(${auditLogs.targetId}, '')) like ${term} escape '\\'`, sql`lower(${auditLogs.action}) like ${term} escape '\\'`, sql`lower(cast(${auditLogs.meta} as text)) like ${term} escape '\\'`);
    if (m) conds.push(m);
  }
  if (f.targetType) conds.push(eq(auditLogs.targetType, f.targetType));
  if (f.targetId) conds.push(sql`${auditLogs.targetId} like ${`${escapeLike(f.targetId)}%`} escape '\\'`);
  const from = dayStartMs(f.from);
  const to = dayStartMs(f.to);
  if (from != null) conds.push(gte(auditLogs.createdAt, new Date(from)));
  if (to != null) conds.push(lt(auditLogs.createdAt, new Date(to + 24 * 60 * 60 * 1000)));
  return conds.length ? and(...conds) : undefined;
}

/** Jurnalda uchraydigan nishon turlari (filtr ro'yxati uchun), ko'p uchraganidan boshlab */
export async function listAuditTargetTypes(): Promise<string[]> {
  const rows = await db
    .select({ t: auditLogs.targetType, n: sql<number>`count(*)` })
    .from(auditLogs)
    .where(sql`${auditLogs.targetType} is not null and ${auditLogs.targetType} <> ''`)
    .groupBy(auditLogs.targetType)
    .orderBy(desc(sql`count(*)`))
    .limit(40);
  return rows.map((r) => r.t).filter((t): t is string => Boolean(t));
}

export async function queryAuditLogs(f: AuditFilter, page: { limit: number; offset?: number; before?: AuditCursor | null }) {
  const base = auditWhere(f);
  const cur = page.before ? or(lt(auditLogs.createdAt, new Date(page.before.at)), and(eq(auditLogs.createdAt, new Date(page.before.at)), lt(auditLogs.id, page.before.id))) : undefined;
  return db
    .select({
      id: auditLogs.id,
      action: auditLogs.action,
      targetType: auditLogs.targetType,
      targetId: auditLogs.targetId,
      ip: auditLogs.ip,
      meta: auditLogs.meta,
      createdAt: auditLogs.createdAt,
      actorId: auditLogs.actorId,
      actorName: users.name,
      actorEmail: users.email,
      actorAvatar: users.avatarUrl,
    })
    .from(auditLogs)
    .leftJoin(users, eq(auditLogs.actorId, users.id))
    .where(base && cur ? and(base, cur) : (base ?? cur))
    .orderBy(desc(auditLogs.createdAt), desc(auditLogs.id))
    .limit(page.limit)
    .offset(page.offset ?? 0);
}

/** Filtrga mos yozuvlar soni va harakat bo'yicha taqsimot (chiplar uchun — filtrning action qismisiz) */
export async function countAuditLogs(f: AuditFilter) {
  const [[{ n }], byAction] = await Promise.all([
    db.select({ n: sql<number>`count(*)` }).from(auditLogs).where(auditWhere(f)),
    db
      .select({ action: auditLogs.action, n: sql<number>`count(*)` })
      .from(auditLogs)
      .where(auditWhere({ ...f, action: undefined }))
      .groupBy(auditLogs.action)
      .orderBy(desc(sql`count(*)`)),
  ]);
  return { total: Number(n), byAction: byAction.map((a) => ({ action: a.action, n: Number(a.n) })) };
}

/* ------------------------------------------------------------------ */
/* Tasdiqlash navbati                                                  */
/* ------------------------------------------------------------------ */
/**
 * Tasdiqlanmagan profillar — ENG ESKISI BIRINCHI (adolatli navbat: uzoq kutganlar tepada).
 * avatarUrl va portfolio soni ham keladi — admin profilni ochmasdan baholay oladi.
 */
/** So'nggi tasdiqlanganlar — "Tasdiqni olib tashlash" uchun (updatedAt bo'yicha, tasdiq vaqtiga eng yaqin belgi) */
export async function listRecentVerified(limit = 30) {
  return db.query.specialists.findMany({
    where: eq(specialists.isVerified, true),
    orderBy: [desc(specialists.updatedAt)],
    limit,
    columns: { id: true, slug: true, title: true, category: true, regionSlug: true, isFeatured: true, updatedAt: true },
    with: { user: { columns: { name: true, avatarUrl: true } } },
  });
}

export async function listPendingSpecialists(limit = 200) {
  return db.query.specialists.findMany({
    where: eq(specialists.isVerified, false),
    // Ko'k belgi so'rovi yuborganlar tepada (eng eski so'rov birinchi), keyin qolganlar — eng uzoq kutganlar birinchi
    orderBy: [sql`${specialists.verificationRequestedAt} is null`, asc(specialists.verificationRequestedAt), asc(specialists.createdAt)],
    limit,
    extras: {
      /** Bitta skalyar subquery — alohida so'rovsiz portfolio soni.
       *  Diqqat: relational builder extras ichida ${specialists.id} ni yalang'och "id" qilib chiqaradi
       *  (subquery ichida portfolio_items.id ga bog'lanib qoladi), shuning uchun hammasi xom
       *  identifikatorlar bilan yozilgan — tashqi jadval aliasi jadval nomi bilan bir xil. */
      portfolioCount: sql<number>`(select count(*) from portfolio_items pi where pi.specialist_id = specialists.id)`.as("portfolio_count"),
    },
    with: { user: { columns: { name: true, email: true, phone: true, avatarUrl: true } } },
  });
}

/* ------------------------------------------------------------------ */
/* Sharhlar moderatsiyasi                                              */
/* ------------------------------------------------------------------ */
export async function listAdminReviews(limit = 30) {
  return db.query.reviews.findMany({
    orderBy: [desc(reviews.createdAt)],
    limit,
    with: {
      author: { columns: { id: true, name: true, email: true } },
      specialist: { columns: { id: true, slug: true }, with: { user: { columns: { name: true } } } },
    },
  });
}

/* ------------------------------------------------------------------ */
/* Shikoyatlar                                                         */
/* ------------------------------------------------------------------ */
export interface AdminReportRow {
  id: string;
  targetType: "specialist" | "review" | "user" | "post" | "comment" | "message";
  targetId: string;
  reason: string;
  status: "open" | "closed";
  createdAt: number;
  reporter: { name: string; email: string };
  /** Nishon: mutaxassis (slug + ism) yoki sharh (muallif + matn parchasi + mutaxassis slug) */
  target: { label: string; href: string | null; snippet: string | null } | null;
  /** Profil shikoyatida — profil egasi (admin shu yerning o'zidan bloklay oladi, F87) */
  owner?: { userId: string; name: string; isBanned: boolean; bannedReason: string | null } | null;
  /** Yopilgan shikoyatda — kim yopgani (reports.resolvedBy → users) */
  resolver?: { name: string; email: string } | null;
}

export async function listAdminReports(status: "open" | "closed" | "all" = "open", limit = 50): Promise<AdminReportRow[]> {
  const rows = await db.query.reports.findMany({
    where: status === "all" ? undefined : eq(reports.status, status),
    orderBy: [sql`case when ${reports.status} = 'open' then 0 else 1 end`, desc(reports.createdAt)],
    limit,
    with: { reporter: { columns: { name: true, email: true } } },
  });
  const spIds = rows.filter((r) => r.targetType === "specialist").map((r) => r.targetId);
  const rvIds = rows.filter((r) => r.targetType === "review").map((r) => r.targetId);
  const usIds = rows.filter((r) => r.targetType === "user").map((r) => r.targetId);
  const postIds = rows.filter((r) => r.targetType === "post").map((r) => r.targetId);
  const cmIds = rows.filter((r) => r.targetType === "comment").map((r) => r.targetId);
  const msgIds = rows.filter((r) => r.targetType === "message").map((r) => r.targetId);
  // Yopgan adminlar — bitta qo'shimcha so'rov (yopiq shikoyatlarda "kim yopdi" ko'rinadi)
  const resolverIds = [...new Set(rows.map((r) => r.resolvedBy).filter((v): v is string => Boolean(v)))];
  const [sps, rvs, us, resolvers] = await Promise.all([
    spIds.length ? db.query.specialists.findMany({ where: inArray(specialists.id, spIds), columns: { id: true, slug: true, userId: true }, with: { user: { columns: { name: true, isBanned: true, bannedReason: true } } } }) : Promise.resolve([]),
    rvIds.length
      ? db.query.reviews.findMany({
          where: inArray(reviews.id, rvIds),
          columns: { id: true, text: true, rating: true },
          with: { author: { columns: { name: true } }, specialist: { columns: { slug: true } } },
        })
      : Promise.resolve([]),
    usIds.length ? db.query.users.findMany({ where: inArray(users.id, usIds), columns: { id: true, name: true, email: true, isBanned: true, bannedReason: true } }) : Promise.resolve([]),
    resolverIds.length ? db.query.users.findMany({ where: inArray(users.id, resolverIds), columns: { id: true, name: true, email: true } }) : Promise.resolve([]),
  ]);
  // Ijtimoiy tarmoq nishonlari: post, izoh, xabar (DM yoki jamoa chati) — muallif + parcha + havola
  const [postRows, cmRows, dmRows, gmRows] = await Promise.all([
    postIds.length ? db.query.posts.findMany({ where: inArray(posts.id, postIds), columns: { id: true, body: true, authorId: true, groupId: true }, with: { author: { columns: { name: true, isBanned: true, bannedReason: true } }, group: { columns: { slug: true } } } }) : Promise.resolve([]),
    cmIds.length ? db.query.postComments.findMany({ where: inArray(postComments.id, cmIds), columns: { id: true, body: true, authorId: true, postId: true }, with: { author: { columns: { name: true, isBanned: true, bannedReason: true } }, post: { columns: { groupId: true, authorId: true }, with: { group: { columns: { slug: true } } } } } }) : Promise.resolve([]),
    msgIds.length ? db.query.dmMessages.findMany({ where: inArray(dmMessages.id, msgIds), columns: { id: true, body: true, senderId: true, attachments: true } }) : Promise.resolve([]),
    msgIds.length ? db.query.groupMessages.findMany({ where: inArray(groupMessages.id, msgIds), columns: { id: true, body: true, senderId: true, attachments: true } }) : Promise.resolve([]),
  ]);
  const senderIds = [...new Set([...dmRows.map((m) => m.senderId), ...gmRows.map((m) => m.senderId)])];
  const senders = new Map((senderIds.length ? await db.query.users.findMany({ where: inArray(users.id, senderIds), columns: { id: true, name: true, isBanned: true, bannedReason: true } }) : []).map((u) => [u.id, u]));
  const authorSlugIds = [...new Set([...postRows.map((p) => p.authorId), ...cmRows.map((c) => c.post.authorId)])];
  const slugs = new Map((authorSlugIds.length ? await db.query.specialists.findMany({ where: inArray(specialists.userId, authorSlugIds), columns: { userId: true, slug: true } }) : []).map((s) => [s.userId, s.slug]));
  const postMap = new Map(postRows.map((p) => [p.id, p]));
  const cmMap = new Map(cmRows.map((c) => [c.id, c]));
  const msgMap = new Map<string, { body: string; senderId: string; attachments: unknown[]; where: string }>([...dmRows.map((m) => [m.id, { ...m, where: "chat" }] as const), ...gmRows.map((m) => [m.id, { ...m, where: "jamoa chati" }] as const)]);
  const postLink = (groupSlug: string | null | undefined, authorId: string, postId: string) => (groupSlug ? `/jamoalar/${groupSlug}?post=${postId}` : slugs.get(authorId) ? `/mutaxassislar/${slugs.get(authorId)}?post=${postId}` : null);
  const excerpt = (body: string, atts: unknown[]) => (body.trim() ? body.trim().slice(0, 160) : atts.length ? "[media]" : "");
  const spMap = new Map(sps.map((s) => [s.id, s]));
  const rvMap = new Map(rvs.map((r) => [r.id, r]));
  const usMap = new Map(us.map((u) => [u.id, u]));
  const resolverMap = new Map(resolvers.map((u) => [u.id, u]));
  return rows.map((r) => {
    let target: AdminReportRow["target"] = null;
    let owner: AdminReportRow["owner"] = null;
    if (r.targetType === "user") {
      // Chatdagi shikoyat — nishon foydalanuvchining o'zi; admin shu yerdan bloklay oladi
      const u = usMap.get(r.targetId);
      target = u ? { label: `${u.name} (chat)`, href: `/admin#foydalanuvchilar`, snippet: u.email } : { label: "O'chirilgan foydalanuvchi", href: null, snippet: null };
      owner = u ? { userId: u.id, name: u.name, isBanned: u.isBanned, bannedReason: u.bannedReason } : null;
    } else if (r.targetType === "specialist") {
      const s = spMap.get(r.targetId);
      target = s ? { label: s.user.name, href: `/mutaxassislar/${s.slug}`, snippet: null } : { label: "O'chirilgan profil", href: null, snippet: null };
      owner = s ? { userId: s.userId, name: s.user.name, isBanned: s.user.isBanned, bannedReason: s.user.bannedReason } : null;
    } else if (r.targetType === "post") {
      const p = postMap.get(r.targetId);
      target = p ? { label: `${p.author.name} posti`, href: postLink(p.group?.slug, p.authorId, p.id), snippet: excerpt(p.body, []) || "[media]" } : { label: "O'chirilgan post", href: null, snippet: null };
      owner = p ? { userId: p.authorId, name: p.author.name, isBanned: p.author.isBanned, bannedReason: p.author.bannedReason } : null;
    } else if (r.targetType === "comment") {
      const c = cmMap.get(r.targetId);
      target = c ? { label: `${c.author.name} izohi`, href: postLink(c.post.group?.slug, c.post.authorId, c.postId), snippet: c.body.slice(0, 160) } : { label: "O'chirilgan izoh", href: null, snippet: null };
      owner = c ? { userId: c.authorId, name: c.author.name, isBanned: c.author.isBanned, bannedReason: c.author.bannedReason } : null;
    } else if (r.targetType === "message") {
      const m = msgMap.get(r.targetId);
      const u = m ? senders.get(m.senderId) : undefined;
      target = m ? { label: `${u?.name ?? "Foydalanuvchi"} xabari (${m.where})`, href: null, snippet: excerpt(m.body, m.attachments) } : { label: "O'chirilgan xabar", href: null, snippet: null };
      owner = m && u ? { userId: u.id, name: u.name, isBanned: u.isBanned, bannedReason: u.bannedReason } : null;
    } else {
      const v = rvMap.get(r.targetId);
      target = v ? { label: `${v.author.name} · ${v.rating}★`, href: `/mutaxassislar/${v.specialist.slug}#sharhlar`, snippet: v.text.slice(0, 160) } : { label: "O'chirilgan sharh", href: null, snippet: null };
    }
    return {
      id: r.id,
      targetType: r.targetType,
      targetId: r.targetId,
      reason: r.reason,
      status: r.status,
      createdAt: r.createdAt.getTime(),
      reporter: { name: r.reporter.name, email: r.reporter.email },
      target,
      owner,
      resolver: r.resolvedBy ? (resolverMap.get(r.resolvedBy) ? { name: resolverMap.get(r.resolvedBy)!.name, email: resolverMap.get(r.resolvedBy)!.email } : null) : null,
    };
  });
}

/** Admin: mutaxassis egalarining blok holati (pending jadvali uchun) */
export async function banFlagsFor(userIds: string[]): Promise<Map<string, { isBanned: boolean; bannedReason: string | null }>> {
  const out = new Map<string, { isBanned: boolean; bannedReason: string | null }>();
  if (!userIds.length) return out;
  const rows = await db.query.users.findMany({ where: inArray(users.id, userIds), columns: { id: true, isBanned: true, bannedReason: true } });
  for (const r of rows) out.set(r.id, { isBanned: r.isBanned, bannedReason: r.bannedReason });
  return out;
}

/* ------------------------------------------------------------------ */
/* Platforma sozlamalari tarixi (F91): audit "admin_settings" before/after */
/* ------------------------------------------------------------------ */
export interface SettingsChange {
  key: string;
  from: number | null;
  to: number | null;
}
export interface SettingsHistoryEntry {
  id: string;
  at: number;
  actor: { name: string; email: string } | null;
  changes: SettingsChange[];
}

const numOrNull = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? v : typeof v === "string" && v.trim() !== "" && Number.isFinite(Number(v)) ? Number(v) : null);
const asRecord = (v: unknown): Record<string, unknown> => (v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {});

/** Oxirgi o'zgarishlar: faqat haqiqatan o'zgargan kalitlar (from → to). O'zgarishsiz saqlashlar tashlab yuboriladi. */
export async function listSettingsHistory(limit = 15): Promise<SettingsHistoryEntry[]> {
  const rows = await db
    .select({ id: auditLogs.id, meta: auditLogs.meta, createdAt: auditLogs.createdAt, actorName: users.name, actorEmail: users.email })
    .from(auditLogs)
    .leftJoin(users, eq(auditLogs.actorId, users.id))
    .where(eq(auditLogs.action, "admin_settings"))
    .orderBy(desc(auditLogs.createdAt))
    .limit(limit * 2);
  const out: SettingsHistoryEntry[] = [];
  for (const r of rows) {
    const before = asRecord(r.meta?.before);
    const after = asRecord(r.meta?.after);
    const keys = [...new Set([...Object.keys(before), ...Object.keys(after)])];
    const changes = keys
      .map((key) => ({ key, from: numOrNull(before[key]), to: numOrNull(after[key]) }))
      .filter((c) => c.to !== null && c.from !== c.to);
    if (!changes.length) continue;
    out.push({ id: r.id, at: r.createdAt.getTime(), actor: r.actorName ? { name: r.actorName, email: r.actorEmail ?? "" } : null, changes });
    if (out.length >= limit) break;
  }
  return out;
}
