import type { Metadata } from "next";
import { getLocale } from "@/lib/i18n/server";
import { tr, type Locale } from "@/lib/i18n";
import { KABINET_NAV } from "@/lib/i18n/dict/kabinet";
import { OBUNA_HOLATI, UMUMIY, greetingLabel, orderStatusLabel } from "@/lib/i18n/dict/kabinet-pages";
import { timeAgoLabel } from "@/lib/i18n/dict/catalog";
import Link from "next/link";
import { redirect } from "next/navigation";
import { and, count, desc, eq, gte, inArray, isNull, lte, or } from "drizzle-orm";
import {
  ArrowRight,
  Bell,
  Contact,
  Briefcase,
  CalendarClock,
  Check,
  CheckCircle2,
  ChevronRight,
  ClipboardList,
  Clock3,
  CreditCard,
  Eye,
  Heart,
  Inbox,
  Megaphone,
  MessageCircle,
  PenSquare,
  RadioTower,
  Send,
  Star,
  Users,
  UsersRound,
  type LucideIcon,
} from "lucide-react";
import { ActivityFeed } from "@/components/kabinet/ActivityFeed";
import { profileCompletion } from "@/lib/profile/completion";
import { BANNER_DAYS, SubscriptionBanner } from "@/components/subscription/SubscriptionBanner";
import { Avatar, Badge, ButtonLink, IconTile, VerifiedBadge } from "@/components/ui";
import { getCurrentUser, loginRedirectPath } from "@/lib/auth";
import { unreadDmCount } from "@/lib/chat/dm";
import { db } from "@/lib/db";
import { applications, favorites, follows, groupMembers, groups, jobs, notifications, orders, portfolioItems, posts, proposals, subscriptionInvoices, vacancies, contactUnlocks } from "@/lib/db/schema";
import { ORDER_STATUS_LABEL, type OrderStatus } from "@/lib/constants";
import { proposalsSentToday } from "@/lib/jobs/server";
import { getSettings } from "@/lib/payments/settings";
import { isOnVacation, tashkentNow } from "@/lib/privacy";
import { dailyProfileViews, getOrdersForUser, proStats, profileViewSources } from "@/lib/queries";
import { ViewSourcesCard } from "@/components/kabinet/ViewSourcesCard";
import { RecentStoriesCard } from "@/components/kabinet/RecentStoriesCard";
import { myRecentStories } from "@/lib/stories/service";
import { proposalLimitFor, tierOf, VIEWERS_LIST } from "@/lib/subscriptions/pro";
import { TierBadge } from "@/components/subscription/TierBadge";
import { subscriptionState, type SubscriptionState } from "@/lib/subscriptions/access";
import { cn, formatDate, formatDateTime, formatNumber, formatPrice, greetingFor } from "@/lib/utils";

export const dynamic = "force-dynamic";
export async function generateMetadata(): Promise<Metadata> {
  const til = await getLocale();
  return { title: tr(til, KABINET_NAV.titles["Umumiy"])  };
}

/** Buyurtmalar sahifasi (OrdersList) bilan bir xil: yangi — coral, qabul qilindi — binafsha */
const STATUS_TONE: Record<OrderStatus, "accent" | "purple" | "warning" | "success" | "neutral"> = {
  new: "accent",
  accepted: "purple",
  in_progress: "warning",
  done: "success",
  cancelled: "neutral",
};

/** «Bugun» blokida muddati shu kun ichida (yoki o'tib ketgan) buyurtmalar */
const DUE_SOON_DAYS = 3;
/** «Bugun» blokida yaqin efirlar: shu kun ichida */
const EVENT_SOON_DAYS = 7;

/* ------------------------------------------------------------------ */
/* Kichik bo'laklar                                                    */
/* ------------------------------------------------------------------ */
function Tile({ value, label, href }: { icon?: LucideIcon; value: React.ReactNode; label: string; href?: string }) {
  const inner = (
    <>
      <div className="text-[12.5px] font-medium text-fg-3">{label}</div>
      <div className="mt-2 font-display text-[28px] font-semibold leading-none tracking-tight text-fg">{value}</div>
    </>
  );
  const cls = "card group block p-4";
  return href ? (
    <Link href={href} className={cn(cls, "card-hover")}>
      {inner}
    </Link>
  ) : (
    <div className={cls}>{inner}</div>
  );
}

function ProgressRing({ pct, label, size = 72, stroke = 6 }: { pct: number; label: string; size?: number; stroke?: number }) {
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;
  return (
    <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} role="img" aria-label={label} className="shrink-0">
      <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="var(--line-2)" strokeWidth={stroke} />
      <circle
        cx={size / 2}
        cy={size / 2}
        r={r}
        fill="none"
        stroke="var(--accent)"
        strokeWidth={stroke}
        strokeLinecap="round"
        strokeDasharray={`${(c * pct) / 100} ${c}`}
        transform={`rotate(-90 ${size / 2} ${size / 2})`}
        style={{ transition: "stroke-dasharray var(--dur-3) var(--ease-out)" }}
      />
      <text x="50%" y="50%" dominantBaseline="central" textAnchor="middle" fontSize={14} fontWeight={700} fill="var(--fg)" fontFamily="var(--font-display)">
        {pct}%
      </text>
    </svg>
  );
}

/** list-inset qatori: ikonka · yorliq · (qiymat) · chevron */
function Row({ href, icon: Icon, label, value, tone, external }: { href: string; icon: LucideIcon; label: string; value?: React.ReactNode; tone?: "warning" | "danger" | "success"; external?: boolean }) {
  const inner = (
    <>
      <Icon size={18} className="shrink-0 text-fg-3" aria-hidden="true" />
      {/* Yorliq kamida 55% joy oladi (qisqa yorliq hech qachon «T.» bo'lib qolmaydi); qiymat ko'pi bilan 45% va o'zi qisqaradi */}
      <span className="min-w-0 flex-1 truncate text-[14px] font-medium text-fg">{label}</span>
      {value !== undefined && (
        <span className={cn("max-w-[45%] shrink-0 truncate text-right text-[13px] tabular-nums", tone === "warning" ? "font-semibold text-warning-text" : tone === "danger" ? "font-semibold text-danger-text" : tone === "success" ? "font-semibold text-success-text" : "text-fg-3")}>
          {value}
        </span>
      )}
      <ChevronRight size={16} className="shrink-0 text-fg-4" aria-hidden="true" />
    </>
  );
  const cls = "press flex min-h-12 items-center gap-3 px-4 py-2.5 transition hover:bg-fg/4";
  return external ? (
    <a href={href} target="_blank" rel="noopener noreferrer" className={cls}>
      {inner}
    </a>
  ) : (
    <Link href={href} className={cls}>
      {inner}
    </Link>
  );
}

interface CheckItem {
  key: string;
  label: string;
  done: boolean;
  href: string;
  hint?: string;
}

/** Obuna holati yorliqlari — lug'atda (`OBUNA_HOLATI`), kalit `SubscriptionState["status"]` */
const subLabel = (til: Locale, status: SubscriptionState["status"]) => tr(til, OBUNA_HOLATI[status]);

/* ------------------------------------------------------------------ */
/* Sahifa                                                              */
/* ------------------------------------------------------------------ */
export default async function KabinetPage() {
  const user = await getCurrentUser();
  if (!user) redirect(await loginRedirectPath("/kabinet"));
  const til = await getLocale();

  const sp = user.specialist;
  const now = new Date();
  const today = tashkentNow().date;
  const dueLimit = tashkentNow(Date.now() + DUE_SOON_DAYS * 86_400_000).date;

  const [{ asClient, asSpecialist }, portfolioCount, favCount, unreadNotif, unreadDm, followersCount, myGroupIds, viewSeries] = await Promise.all([
    getOrdersForUser(user.id, sp?.id),
    sp ? db.select({ n: count() }).from(portfolioItems).where(eq(portfolioItems.specialistId, sp.id)).then((r) => r[0]?.n ?? 0) : Promise.resolve(0),
    db.select({ n: count() }).from(favorites).where(eq(favorites.userId, user.id)).then((r) => r[0]?.n ?? 0),
    db.select({ n: count() }).from(notifications).where(and(eq(notifications.userId, user.id), isNull(notifications.readAt))).then((r) => r[0]?.n ?? 0).catch(() => 0),
    unreadDmCount(user.id).catch(() => 0),
    db.select({ n: count() }).from(follows).where(eq(follows.followingId, user.id)).then((r) => r[0]?.n ?? 0).catch(() => 0),
    db.select({ id: groupMembers.groupId }).from(groupMembers).where(and(eq(groupMembers.userId, user.id), eq(groupMembers.status, "active"))).then((r) => r.map((x) => x.id)).catch(() => [] as string[]),
    // Kunlik ko'rishlar grafigi (kamchilik #32) — faqat mutaxassis profiliga
    sp ? dailyProfileViews(sp.id, 14).catch(() => []) : Promise.resolve([] as Array<{ day: string; n: number }>),
  ]);

  /* ---------- PRO statistikasi: faqat Pro mutaxassisga (oddiyga — taklif kartasi) ---------- */
  const tier = sp ? tierOf(sp) : "free";
  const isPro = tier !== "free";
  const pstats = sp && isPro ? await proStats(sp.id, user.id, VIEWERS_LIST[tier]).catch(() => null) : null;
  const viewSources = sp ? await profileViewSources(sp.id).catch(() => []) : [];
  const recentStories = await myRecentStories(user.id).catch(() => []);

  /* ---------- To'lov kutilmoqda banneri (kamchilik #54): oxirgi 7 kunda ochilgan, hali to'lanmagan hisob ---------- */
  const pendingInvoice = await db.query.subscriptionInvoices
    .findFirst({
      where: and(eq(subscriptionInvoices.userId, user.id), inArray(subscriptionInvoices.state, ["created", "pending"]), gte(subscriptionInvoices.createdAt, new Date(Date.now() - 7 * 86_400_000))),
      orderBy: [desc(subscriptionInvoices.createdAt)],
      columns: { id: true, amount: true, meta: true },
    })
    .catch(() => null);
  const invoiceHref = pendingInvoice
    ? ((pendingInvoice.meta as Record<string, unknown>)?.kind === "purchase"
        ? `/mentorlik/tolov/${pendingInvoice.id}`
        : (pendingInvoice.meta as Record<string, unknown>)?.kind === "contact"
          ? `/kontakt/tolov/${pendingInvoice.id}`
          : "/kabinet/obuna")
    : null;

  /* ---------- «Bugun»: yaqin efirlar, muddati yaqin buyurtmalar, yangi arizalar ---------- */
  const [events, dueOrders, newApplications, settings, proposalStats, jobStats] = await Promise.all([
    myGroupIds.length
      ? db
          .select({ id: posts.id, body: posts.body, eventAt: posts.eventAt, groupSlug: groups.slug, groupName: groups.name })
          .from(posts)
          .innerJoin(groups, eq(groups.id, posts.groupId))
          .where(and(inArray(posts.groupId, myGroupIds), gte(posts.eventAt, now), lte(posts.eventAt, new Date(now.getTime() + EVENT_SOON_DAYS * 86_400_000))))
          .orderBy(posts.eventAt)
          .limit(3)
          .catch(() => [])
      : Promise.resolve([]),
    db
      .select({ id: orders.id, title: orders.title, dueDate: orders.dueDate, deadline: orders.deadline, specialistId: orders.specialistId })
      .from(orders)
      .where(and(sp ? or(eq(orders.clientId, user.id), eq(orders.specialistId, sp.id)) : eq(orders.clientId, user.id), inArray(orders.status, ["accepted", "in_progress"]), lte(orders.dueDate, dueLimit)))
      .orderBy(orders.dueDate)
      .limit(3)
      .catch(() => []),
    db
      .select({ n: count() })
      .from(applications)
      .innerJoin(vacancies, eq(vacancies.id, applications.vacancyId))
      .where(and(eq(vacancies.authorId, user.id), eq(vacancies.status, "open"), eq(applications.status, "new")))
      .then((r) => r[0]?.n ?? 0)
      .catch(() => 0),
    sp ? getSettings() : Promise.resolve(null),
    sp
      ? Promise.all([proposalsSentToday(sp.id), db.select({ status: proposals.status, n: count() }).from(proposals).where(eq(proposals.specialistId, sp.id)).groupBy(proposals.status)])
          .then(([today, rows]) => ({ today, by: Object.fromEntries(rows.map((r) => [r.status, r.n])) as Record<string, number> }))
          .catch(() => null)
      : Promise.resolve(null),
    user.role === "client"
      ? Promise.all([
          db.select({ n: count() }).from(jobs).where(and(eq(jobs.clientId, user.id), eq(jobs.status, "open"))),
          db
            .select({ n: count() })
            .from(proposals)
            .innerJoin(jobs, eq(proposals.jobId, jobs.id))
            .where(and(eq(jobs.clientId, user.id), eq(jobs.status, "open"), eq(proposals.status, "pending"))),
        ])
          .then(([[o], [p]]) => ({ open: o?.n ?? 0, newProposals: p?.n ?? 0 }))
          .catch(() => null)
      : Promise.resolve(null),
  ]);
  const subState = sp && settings ? subscriptionState(sp, settings) : null;
  const firstName = user.name.split(" ")[0] || user.name;

  /* ---------- Statistika (faqat real raqamlar) ---------- */
  const newIncoming = asSpecialist.filter((o) => o.status === "new").length;
  const activeIncoming = asSpecialist.filter((o) => o.status === "accepted" || o.status === "in_progress").length;
  const doneIncoming = asSpecialist.filter((o) => o.status === "done").length;
  const sent = asClient.length;
  const inProgress = asClient.filter((o) => o.status === "accepted" || o.status === "in_progress").length;
  const doneOutgoing = asClient.filter((o) => o.status === "done").length;
  const partners = new Set(asClient.map((o) => o.specialistId)).size;

  /* ---------- Profil to'liqligi (mutaxassis) ---------- */
  const needsProfile = !sp && user.role === "specialist";
  // Yagona manba (lib/profile/completion.ts, 2026-11-04): ProfileMeter va Kabinet → Profil bilan bir xil foiz
  const completion = sp ? await profileCompletion(user).catch(() => null) : null;
  const checklist: CheckItem[] = completion
    ? completion.steps.map((st) => ({
        key: st.key,
        label: tr(til, st.label),
        done: st.done,
        href: st.href,
        hint: st.key === "portfolio" ? UMUMIY.ck.portfolioHint[til](portfolioCount) : st.key === "bio" ? tr(til, UMUMIY.ck.bioHint) : undefined,
      }))
    : [];
  const doneCount = completion?.done ?? 0;
  const pct = completion?.pct ?? 0;
  const onVacation = Boolean(sp && isOnVacation(sp.vacationUntil));
  const showOnboarding = Boolean(sp && pct < 100);

  /* ---------- So'nggi buyurtmalar (ikkala rol birgalikda) ---------- */
  const recent = [
    ...asSpecialist.map((o) => ({ id: o.id, title: o.title, status: o.status, budget: o.budget, amount: o.amount, createdAt: o.createdAt.getTime(), who: o.client.name, avatar: o.client.avatarUrl, kind: "incoming" as const })),
    ...asClient.map((o) => ({ id: o.id, title: o.title, status: o.status, budget: o.budget, amount: o.amount, createdAt: o.createdAt.getTime(), who: o.specialist.user.name, avatar: o.specialist.user.avatarUrl, kind: "outgoing" as const })),
  ]
    .sort((a, b) => b.createdAt - a.createdAt)
    .slice(0, 5);

  /* ---------- Tezkor amallar: rolga ko'ra, 1 ta asosiy (accent) + kontur ---------- */

  /* ---------- «Bugun» qatorlari (faqat nol bo'lmaganlar) ---------- */
  const todayRows: Array<{ key: string; href: string; icon: LucideIcon; label: string; value: React.ReactNode; tone?: "warning" | "danger" | "success" }> = [];
  if (newIncoming > 0) todayRows.push({ key: "new", href: "/kabinet/buyurtmalar?tab=kelgan", icon: Inbox, label: tr(til, UMUMIY.newOrder), value: newIncoming, tone: "warning" });
  for (const o of dueOrders) {
    const overdue = o.dueDate ? o.dueDate < today : false;
    todayRows.push({ key: `due-${o.id}`, href: `/kabinet/buyurtmalar?id=${o.id}`, icon: CalendarClock, label: o.title.length > 48 ? `${o.title.slice(0, 48)}…` : o.title, value: o.dueDate ? (overdue ? tr(til, UMUMIY.overdue) : o.dueDate === today ? tr(til, UMUMIY.dueToday) : formatDate(o.dueDate, til)) : "", tone: overdue ? "danger" : "warning" });
  }
  for (const e of events) {
    todayRows.push({ key: `ev-${e.id}`, href: `/jamoalar/${e.groupSlug}?post=${e.id}`, icon: RadioTower, label: UMUMIY.live[til](e.groupName), value: e.eventAt ? formatDateTime(e.eventAt) : "" });
  }
  if (newApplications > 0) todayRows.push({ key: "apps", href: "/kabinet/vakansiyalar", icon: Briefcase, label: tr(til, UMUMIY.newApplication), value: newApplications, tone: "warning" });
  if (jobStats && jobStats.newProposals > 0) todayRows.push({ key: "props", href: "/kabinet/elonlar", icon: Megaphone, label: tr(til, UMUMIY.newProposal), value: jobStats.newProposals, tone: "warning" });
  if (unreadDm > 0) todayRows.push({ key: "dm", href: "/kabinet/chat", icon: MessageCircle, label: tr(til, UMUMIY.unreadDm), value: unreadDm });
  if (unreadNotif > 0) todayRows.push({ key: "notif", href: "/kabinet/bildirishnomalar?filter=unread", icon: Bell, label: tr(til, UMUMIY.unreadNotif), value: unreadNotif });
  // Kontakt sotuvi (2026-10-31): mutaxassis — kontaktini olganlar; mijoz — ochgan kontaktlari
  const [contactBuyersN, contactsUnlockedN] = await Promise.all([
    sp ? db.select({ n: count() }).from(contactUnlocks).where(and(eq(contactUnlocks.specialistId, sp.id), eq(contactUnlocks.status, "paid"))).then((r) => r[0]?.n ?? 0).catch(() => 0) : Promise.resolve(0),
    db.select({ n: count() }).from(contactUnlocks).where(and(eq(contactUnlocks.clientId, user.id), eq(contactUnlocks.status, "paid"))).then((r) => r[0]?.n ?? 0).catch(() => 0),
  ]);
  if (contactBuyersN > 0) todayRows.push({ key: "cbuy", href: "/kabinet/kontaktlar", icon: Contact, label: tr(til, UMUMIY.contactBuyers), value: contactBuyersN, tone: "success" });
  if (contactsUnlockedN > 0) todayRows.push({ key: "cunl", href: "/kabinet/kontaktlar", icon: Contact, label: tr(til, UMUMIY.contactsUnlocked), value: contactsUnlockedN });


  return (
    <div className="animate-fade-up">
      {/* ---------- To'liq obuna banneri (G6/#74): faqat shu umumiy sahifada ---------- */}
      {subState && <SubscriptionBanner status={subState.status} until={subState.until} daysLeft={subState.daysLeft} graceUntil={subState.graceUntil} til={til} />}

      {/* ---------- To'lov kutilmoqda (kamchilik #54) ---------- */}
      {pendingInvoice && invoiceHref && (
        <Link href={invoiceHref} className="mb-5 flex min-h-12 items-center gap-3 rounded-[16px] border border-warning/40 bg-warning-soft px-4 py-2.5 transition hover:border-warning">
          <span className="text-[13.5px] leading-snug text-fg">
            <strong className="font-bold">{til === "ru" ? "Ожидается оплата" : "To'lov kutilmoqda"}:</strong>{" "}
            <span className="text-fg-2">{formatPrice(pendingInvoice.amount)} — {til === "ru" ? "продолжить оплату" : "to'lovni davom ettirish"} →</span>
          </span>
        </Link>
      )}

      {/* ---------- Sarlavha ---------- */}
      <header className="mb-5 sm:mb-6">
        <span className="eyebrow">
          {greetingLabel(til, greetingFor())} · {tr(til, sp ? KABINET_NAV.role.specialist : user.role === "admin" ? KABINET_NAV.role.admin : KABINET_NAV.role.client)}
        </span>
        <h1 className="display-xl mt-3 text-fg">
          {tr(til, UMUMIY.hello)} <span className="accent-serif">{firstName}</span>
        </h1>
      </header>

      {/* ---------- Bugun ---------- */}
      <section className="card m-flat mb-5" aria-labelledby="today-title">
        <div className="flex items-center justify-between gap-3 px-4 pb-2 pt-4 sm:px-5">
          <h2 id="today-title" className="font-display text-[17px] font-semibold text-fg">
            {tr(til, UMUMIY.today)}
          </h2>
          <span className="text-[12px] text-fg-4" suppressHydrationWarning>
            {formatDate(Date.now(), til)}
          </span>
        </div>
        {todayRows.length === 0 ? (
          <p className="flex items-center gap-2 border-t border-line px-4 py-4 text-[13px] text-fg-3 sm:px-5">
            <CheckCircle2 size={16} className="text-success" aria-hidden="true" /> {tr(til, UMUMIY.todayEmpty)}
          </p>
        ) : (
          <ul className="divide-y divide-line border-t border-line">
            {todayRows.map((r) => (
              <li key={r.key}>
                <Row href={r.href} icon={r.icon} label={r.label} value={r.value} tone={r.tone} />
              </li>
            ))}
          </ul>
        )}
      </section>

      {/* ---------- Profil yaratish (mutaxassis roli, profil yo'q) ---------- */}
      {needsProfile && (
        <section className="card mb-5 flex flex-col gap-4 p-5 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-start gap-4">
            <ProgressRing pct={0} label={UMUMIY.profileAria[til](0)} />
            <div>
              <p className="font-display text-[17px] font-semibold leading-tight text-fg">{tr(til, UMUMIY.createTitle)}</p>
              <p className="mt-1 max-w-md text-[13px] leading-relaxed text-fg-2">{tr(til, UMUMIY.createText)}</p>
            </div>
          </div>
          <ButtonLink href="/kabinet/profil#mutaxassis" variant="accent" className="shrink-0">
            {tr(til, UMUMIY.createBtn)} <ArrowRight size={15} />
          </ButtonLink>
        </section>
      )}

      {/* ---------- Statistika plitkalari ---------- */}
      <div className="stagger grid grid-cols-2 gap-3 sm:gap-4 xl:grid-cols-4 [&>*]:animate-fade-up">
        {sp ? (
          <>
            <Tile icon={Eye} value={formatNumber(sp.viewCount)} label={tr(til, UMUMIY.views)} href={`/mutaxassislar/${sp.slug}`} />
            <Tile
              icon={Star}
              value={sp.rating > 0 ? sp.rating.toFixed(1) : <span className="text-[18px] font-medium text-fg-3 sm:text-[20px]">{tr(til, UMUMIY.notYet)}</span>}
              label={sp.reviewCount > 0 ? UMUMIY.ratingReviews[til](sp.reviewCount) : tr(til, UMUMIY.rating)}
              href={sp.reviewCount > 0 ? `/mutaxassislar/${sp.slug}#sharhlar` : undefined}
            />
            <Tile icon={UsersRound} value={followersCount} label={tr(til, UMUMIY.followers)} href="/kabinet/obunalar" />
            <Tile icon={ClipboardList} value={activeIncoming} label={UMUMIY.inProgressDone[til](doneIncoming)} href="/kabinet/buyurtmalar?tab=kelgan" />
          </>
        ) : (
          <>
            <Tile icon={Send} value={sent} label={tr(til, UMUMIY.sentOrders)} href="/kabinet/buyurtmalar" />
            <Tile icon={Clock3} value={inProgress} label={tr(til, UMUMIY.inProgress)} href="/kabinet/buyurtmalar" />
            <Tile icon={CheckCircle2} value={doneOutgoing} label={tr(til, UMUMIY.done)} href="/kabinet/buyurtmalar" />
            <Tile icon={Users} value={partners} label={tr(til, UMUMIY.partners)} href="/kabinet/mutaxassislarim" />
          </>
        )}
      </div>

      {/* ---------- Ko'rishlar kunlik grafigi (kamchilik #32) — egasiga, faqat ma'lumot bo'lsa ---------- */}
      {sp && viewSeries.some((d) => d.n > 0) && (
        <section className="card mt-5 p-5" aria-label={tr(til, UMUMIY.viewsChart)}>
          <div className="mb-3 flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
            <h2 className="font-display text-[15px] font-semibold text-fg">{tr(til, UMUMIY.viewsChart)}</h2>
            <p className="text-[12px] text-fg-3">{tr(til, UMUMIY.viewsChartHint)}</p>
          </div>
          {(() => {
            const max = Math.max(...viewSeries.map((d) => d.n), 1);
            return (
              <div className="flex h-[88px] items-end gap-1.5">
                {viewSeries.map((d) => {
                  const dd = d.day.slice(8, 10);
                  const mm = d.day.slice(5, 7);
                  return (
                    <div key={d.day} className="group/bar flex min-w-0 flex-1 flex-col items-center gap-1" title={`${dd}.${mm} — ${d.n}`}>
                      <span
                        className={cn("w-full rounded-t-[4px] transition-colors", d.n > 0 ? "bg-accent/80 group-hover/bar:bg-accent" : "bg-fg/8")}
                        style={{ height: `${Math.max(Math.round((d.n / max) * 64), 3)}px` }}
                        aria-hidden
                      />
                      <span className="text-[9.5px] tabular-nums text-fg-4 max-sm:hidden">{dd}</span>
                    </div>
                  );
                })}
              </div>
            );
          })()}
        </section>
      )}

      {/* ---------- PRO statistikasi (Pro tarif) / oddiy mutaxassisga taklif kartasi ---------- */}
      {sp && pstats && (
        <section className="card mt-5 p-5" aria-labelledby="pro-stats-title">
          <div className="mb-4 flex items-center gap-2">
            <h2 id="pro-stats-title" className="font-display text-[15px] font-semibold text-fg">
              {til === "ru" ? "Статистика профиля" : "Profil statistikasi"}
            </h2>
            <TierBadge tier={tier} />
            <span className="ml-auto text-[12px] text-fg-3">{til === "ru" ? "за 30 дней" : "30 kun"}</span>
          </div>
          <dl className="grid grid-cols-3 gap-3">
            {[
              { v: pstats.viewers30, l: til === "ru" ? "уникальных зрителей" : "noyob ko'ruvchi" },
              { v: pstats.registered30, l: til === "ru" ? "из них с аккаунтом" : "shundan ro'yxatdagi" },
              { v: pstats.contactsSold, l: til === "ru" ? "контактов продано" : "kontakt sotilgan" },
            ].map((x) => (
              <div key={x.l} className="rounded-[12px] bg-surface-2 px-3 py-2.5">
                <dd className="font-display text-[22px] font-semibold leading-none tabular-nums text-fg">{x.v}</dd>
                <dt className="mt-1 text-[11.5px] leading-tight text-fg-3">{x.l}</dt>
              </div>
            ))}
          </dl>
          <div className="mt-5 grid gap-5 md:grid-cols-2 [&>*]:min-w-0">
            <div>
              <h3 className="mb-2 text-[12.5px] font-semibold text-fg-2">{til === "ru" ? "Кто смотрел профиль" : "Profilingizni kim ko'rdi"}</h3>
              {pstats.recentViewers.length === 0 ? (
                <p className="text-[12.5px] text-fg-3">{til === "ru" ? "Пока нет зрителей с аккаунтом." : "Hozircha ro'yxatdan o'tgan ko'ruvchi yo'q."}</p>
              ) : (
                <ul className="space-y-2">
                  {pstats.recentViewers.map((v) => (
                    <li key={v.id} className="flex items-center gap-2.5">
                      <Avatar name={v.name} src={v.avatarUrl} size={28} decorative />
                      <span className="min-w-0 flex-1 truncate text-[13px] font-medium text-fg">{v.name}</span>
                      <span className="shrink-0 text-[11.5px] text-fg-3">
                        {v.role === "client" ? (til === "ru" ? "клиент" : "mijoz") : v.role === "specialist" ? (til === "ru" ? "специалист" : "mutaxassis") : ""} · {v.day.slice(8, 10)}.{v.day.slice(5, 7)}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
            <div>
              <h3 className="mb-2 text-[12.5px] font-semibold text-fg-2">{til === "ru" ? "Самые просматриваемые посты" : "Eng ko'p ko'rilgan postlar"}</h3>
              {pstats.topPosts.length === 0 ? (
                <p className="text-[12.5px] text-fg-3">{til === "ru" ? "Пока нет просмотров постов." : "Hozircha post ko'rishlari yo'q."}</p>
              ) : (
                <ol className="space-y-2">
                  {pstats.topPosts.map((p, i) => (
                    <li key={p.id}>
                      <Link href={`/mutaxassislar/${sp.slug}?post=${p.id}`} className="flex items-center gap-2.5 rounded-[10px] px-1 py-0.5 transition hover:bg-fg/5">
                        <span className="w-4 shrink-0 text-center text-[12px] font-bold text-fg-4">{i + 1}</span>
                        <span className="min-w-0 flex-1 truncate text-[13px] text-fg">{p.body || (til === "ru" ? "Медиа-пост" : "Media post")}</span>
                        <span className="shrink-0 text-[11.5px] tabular-nums text-fg-3">
                          👁 {p.views} · ❤ {p.likes}
                        </span>
                      </Link>
                    </li>
                  ))}
                </ol>
              )}
            </div>
          </div>
        </section>
      )}
      {sp && <ViewSourcesCard rows={viewSources} til={til === "ru" ? "ru" : "uz"} />}
      <RecentStoriesCard rows={recentStories} til={til === "ru" ? "ru" : "uz"} />
      {sp && !isPro && (
        <section className="card mt-5 flex flex-col gap-3 p-5 sm:flex-row sm:items-center" aria-labelledby="pro-teaser-title">
          <div className="min-w-0 flex-1">
            <h2 id="pro-teaser-title" className="flex items-center gap-2 font-display text-[15px] font-semibold text-fg">
              <span className="rounded-[5px] bg-ink px-1.5 py-px text-[10px] font-bold tracking-wide text-ink-fg">PRO</span>
              {til === "ru" ? "Больше клиентов с Pro" : "Pro bilan ko'proq mijoz"}
            </h2>
            <p className="mt-1 text-[13px] leading-snug text-fg-2">
              {til === "ru"
                ? "Выше в каталоге, новые заказы сразу в Telegram, кто смотрел профиль, больше постов, сторис и предложений."
                : "Katalogda yuqorida, yangi e'lonlar darhol Telegramga, profilni kim ko'rgani, ko'proq post, story va taklif."}
            </p>
          </div>
          <ButtonLink href="/kabinet/obuna#rejalar" variant="accent" size="sm" className="shrink-0">
            {til === "ru" ? "Подключить Pro" : "Pro'ga o'tish"}
          </ButtonLink>
        </section>
      )}

      {/* ---------- Profil to'liqligi (mutaxassis, 100% bo'lmaguncha) ---------- */}
      {showOnboarding && sp && (
        <section className="card mt-5 p-5" aria-labelledby="onb-title">
          <div className="flex flex-col gap-5 sm:flex-row">
            <div className="flex items-start gap-4 sm:w-[280px] sm:shrink-0">
              <ProgressRing pct={pct} label={UMUMIY.profileAria[til](pct)} />
              <div className="min-w-0">
                <h2 id="onb-title" className="font-display text-[17px] font-semibold leading-tight text-fg">
                  {tr(til, pct < 50 ? UMUMIY.fillProfile : UMUMIY.almostThere)}
                </h2>
                <p className="mt-1 text-[13px] leading-snug text-fg-2">
                  {UMUMIY.progress[til](doneCount, checklist.length, sp.isVerified)}
                </p>
              </div>
            </div>
            <ul className="grid min-w-0 flex-1 grid-cols-1 gap-1 sm:grid-cols-2">
              {checklist.map((c) => (
                <li key={c.key}>
                  {c.done ? (
                    <span className="flex min-h-10 items-center gap-2.5 rounded-[10px] px-2 text-[13px] text-fg-3">
                      <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-success-soft text-success-text">
                        <Check size={12} strokeWidth={3} />
                      </span>
                      <span className="line-through decoration-line-2">{c.label}</span>
                    </span>
                  ) : (
                    <Link href={c.href} className="press group flex min-h-10 items-center gap-2.5 rounded-[10px] px-2 text-[13px] font-medium text-fg transition hover:bg-fg/4">
                      <span className="h-5 w-5 shrink-0 rounded-full border-2 border-line-2 transition group-hover:border-accent" />
                      <span className="min-w-0 flex-1">
                        <span className="block truncate">{c.label}</span>
                        {c.hint && <span className="block truncate text-[11px] font-normal text-fg-4">{c.hint}</span>}
                      </span>
                      <ArrowRight size={14} className="shrink-0 text-fg-4 transition group-hover:translate-x-0.5 group-hover:text-fg" />
                    </Link>
                  )}
                </li>
              ))}
            </ul>
          </div>
        </section>
      )}

      <div className="mt-5 grid grid-cols-1 gap-5 lg:grid-cols-3 lg:items-start">
        {/* ---------- Chap: so'nggi buyurtmalar + faollik ---------- */}
        <div className="space-y-5 lg:col-span-2">
          <section className="card m-flat" aria-labelledby="recent-title">
            <div className="flex items-center justify-between gap-3 px-5 pb-3 pt-5">
              <div>
                <h2 id="recent-title" className="font-display text-[17px] font-semibold text-fg">
                  {tr(til, UMUMIY.recent)}
                </h2>
                <p className="text-[12px] text-fg-3">
                  {sp && asSpecialist.length > 0 ? UMUMIY.recentSub[til](activeIncoming, doneIncoming) : asClient.length > 0 ? UMUMIY.recentSub[til](inProgress, doneOutgoing) : tr(til, UMUMIY.recentEmptySub)}
                </p>
              </div>
              {recent.length > 0 && (
                <Link href="/kabinet/buyurtmalar" className="text-[13px] font-semibold text-fg-2 underline-offset-2 hover:underline">
                  {tr(til, UMUMIY.all)}
                </Link>
              )}
            </div>

            {recent.length === 0 ? (
              <div className="flex flex-col items-center border-t border-line px-6 pb-7 pt-6 text-center">
                <IconTile icon={Inbox} tone="soft" size="lg" className="mb-3" />
                <p className="font-display text-[15px] font-semibold text-fg">{tr(til, sp ? UMUMIY.noIncoming : UMUMIY.noOutgoing)}</p>
                <p className="mt-1 max-w-xs text-[13px] text-fg-3">{tr(til, sp ? UMUMIY.noIncomingText : UMUMIY.noOutgoingText)}</p>
                {!sp && (
                  <ButtonLink href="/xarita" variant="outline" size="sm" className="mt-4">
                    {tr(til, UMUMIY.openMap)} <ArrowRight size={14} />
                  </ButtonLink>
                )}
              </div>
            ) : (
              <ul className="divide-y divide-line border-t border-line">
                {recent.map((o) => (
                  <li key={o.id}>
                    <Link href={`/kabinet/buyurtmalar?id=${o.id}`} className="press flex min-h-14 items-center gap-3 px-5 py-3 transition hover:bg-fg/4">
                      <Avatar name={o.who} src={o.avatar} size={38} decorative />
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-[14px] font-semibold text-fg">{o.title}</p>
                        <p className="truncate text-[12px] text-fg-3">
                          {tr(til, o.kind === "incoming" ? UMUMIY.clientPrefix : UMUMIY.specialistPrefix)}
                          {o.who}
                          {o.amount ? UMUMIY.amount[til](formatPrice(o.amount, { compact: true })) : o.budget ? UMUMIY.budget[til](formatPrice(o.budget, { compact: true })) : ""}
                          {" · "}
                          <time dateTime={new Date(o.createdAt).toISOString()}>{timeAgoLabel(til, o.createdAt)}</time>
                        </p>
                      </div>
                      <Badge tone={STATUS_TONE[o.status]} className="shrink-0">
                        {orderStatusLabel(til, o.status, ORDER_STATUS_LABEL[o.status])}
                      </Badge>
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </section>

          <ActivityFeed userId={user.id} specialist={sp ? { id: sp.id, slug: sp.slug } : null} />
        </div>

        {/* ---------- O'ng ustun: profil + tezkor amallar + bo'limlar ---------- */}
        <div className="space-y-5">
          <section className="card m-flat p-4" aria-labelledby="profile-card-title">
            <h2 id="profile-card-title" className="sr-only">
              {tr(til, UMUMIY.profile)}
            </h2>
            <div className="flex items-center gap-3">
              <Avatar name={user.name} src={user.avatarUrl} size={40} decorative />
              <div className="min-w-0 flex-1">
                <p className="flex items-center gap-1.5 text-[14.5px] font-semibold text-fg">
                  <span className="truncate">{user.name}</span>
                  {sp?.isVerified && <VerifiedBadge size={15} />}
                </p>
                <p className="truncate text-[12.5px] text-fg-3">{sp ? sp.title : user.email}</p>
              </div>
              {completion && completion.pct < 100 && (
                <Link href="/kabinet/profil" className="shrink-0 rounded-full bg-accent-soft px-2 py-0.5 text-[11.5px] font-bold tabular-nums text-accent-text" title={UMUMIY.profileAria[til](completion.pct)}>
                  {completion.pct}%
                </Link>
              )}
              {sp && (user.isPaused ? <Badge tone="warning">{tr(til, UMUMIY.paused)}</Badge> : onVacation ? <Badge tone="warning">{tr(til, UMUMIY.vacation)}</Badge> : sp.isAvailable ? <Badge tone="success">{tr(til, UMUMIY.available)}</Badge> : <Badge tone="warning">{tr(til, UMUMIY.busy)}</Badge>)}
            </div>
          </section>

          {/* Bo'limlar: obuna / takliflar (mutaxassis), e'lonlar / sevimlilar (mijoz) — bitta inset ro'yxat */}
          <ul className="list-inset m-flat">
            {sp && subState && subState.status !== "off" && (
              <li>
                <Row
                  href="/kabinet/obuna"
                  icon={CreditCard}
                  label={tr(til, UMUMIY.subscription)}
                  value={subState.status === "expired" || subState.status === "exempt" ? subLabel(til, subState.status) : UMUMIY.subDays[til](subLabel(til, subState.status), subState.daysLeft)}
                  tone={subState.status === "expired" ? "danger" : subState.status === "grace" || subState.daysLeft <= BANNER_DAYS ? "warning" : undefined}
                />
              </li>
            )}
            {sp && proposalStats && (
              <li>
                <Row href="/kabinet/takliflar" icon={Send} label={tr(til, UMUMIY.proposals)} value={UMUMIY.proposalsValue[til](Math.min(proposalStats.today, proposalLimitFor(tier)), proposalLimitFor(tier), (proposalStats.by.pending ?? 0) + (proposalStats.by.shortlisted ?? 0))} />
              </li>
            )}
            {jobStats && (
              <li>
                <Row href="/kabinet/elonlar" icon={Megaphone} label={tr(til, UMUMIY.myJobs)} value={UMUMIY.openJobs[til](jobStats.open)} />
              </li>
            )}
            {(!sp || favCount > 0) && (
              <li>
                <Row href={favCount > 0 ? "/kabinet/sevimlilar" : "/mutaxassislar"} icon={Heart} label={tr(til, UMUMIY.favorites)} value={favCount > 0 ? favCount : tr(til, UMUMIY.pickSpecialist)} />
              </li>
            )}
            <li>{sp ? <Row href="/kabinet/postlar" icon={PenSquare} label={tr(til, UMUMIY.myPosts)} /> : <Row href="/kabinet/saqlanganlar" icon={PenSquare} label={tr(til, UMUMIY.savedPosts)} />}</li>
          </ul>

          {/* Mijoz uchun maslahat */}
          {!sp && user.role === "client" && (
            <section className="card p-5">
              <p className="font-display text-[15px] font-semibold text-fg">{tr(til, UMUMIY.creatorQ)}</p>
              <p className="mt-1 text-[13px] leading-relaxed text-fg-2">{tr(til, UMUMIY.creatorText)}</p>
              <ButtonLink href="/kabinet/profil#mutaxassis" variant="outline" size="md" className="mt-4 w-full">
                {tr(til, UMUMIY.becomeSpecialist)} <ArrowRight size={14} />
              </ButtonLink>
            </section>
          )}
        </div>
      </div>
    </div>
  );
}
