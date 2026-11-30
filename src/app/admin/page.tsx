import { Suspense } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { and, like, ne, or, sql } from "drizzle-orm";
import { db } from "@/lib/db";
import { users as usersTable } from "@/lib/db/schema";
import { AdminSectionHeading, QueueChip } from "@/components/admin/AdminSectionHeading";
import { AdminTabs } from "@/components/admin/AdminTabs";
import { AdminModeration } from "@/components/admin/AdminModeration";
import { AdminMentors } from "@/components/admin/AdminMentors";
import { AdminEvents } from "@/components/admin/AdminEvents";
import { AdminHealthCard } from "@/components/admin/AdminHealthCard";
import { AdminFeedback } from "@/components/admin/AdminFeedback";
import { AdminHoneypot } from "@/components/admin/AdminHoneypot";
import { AdminAutopilot } from "@/components/admin/AdminAutopilot";
import { AdminReadiness } from "@/components/admin/AdminReadiness";
import { AdminSiteNotice } from "@/components/admin/AdminSiteNotice";
import { AdminErrors } from "@/components/admin/AdminErrors";
import { AdminCron } from "@/components/admin/AdminCron";
import { AdminRateLimits } from "@/components/admin/AdminRateLimits";
import { SpamFilterPanel } from "@/components/admin/SpamFilterPanel";
import { DemoCleanButton } from "@/components/admin/DemoCleanButton";
import { PaymentProvidersPanel } from "@/components/admin/PaymentProvidersPanel";
import { SmsAutoPanel } from "@/components/admin/SmsAutoPanel";
import { UsersPanel } from "@/components/admin/UsersPanel";
import { AdminBroadcast } from "@/components/admin/AdminBroadcast";
import { TelegramAdminPanel } from "@/components/admin/TelegramAdminPanel";
import { R2AdminPanel } from "@/components/admin/R2AdminPanel";
import {
  ArrowRight,
  ArrowUpRight,
  BadgePercent,
  Banknote,
  CalendarDays,
  ChartColumn,
  ClipboardList,
  CreditCard,
  Crown,
  GraduationCap,
  Flag,
  HeartPulse,
  Hourglass,
  Landmark,
  MapPinned,
  MessageSquareText,
  Receipt,
  Scale,
  ScrollText,
  ShieldAlert,
  ShieldCheck,
  SlidersHorizontal,
  UserCheck,
  Users,
  UsersRound,
  Wallet,
  type LucideIcon, Contact, Newspaper } from "lucide-react";
import { AdminAnalytics } from "@/components/admin/AdminAnalytics";
import { AdminDisputes, type AdminDisputeRow } from "@/components/admin/AdminDisputes";
import { AdminFraudSignals } from "@/components/admin/AdminFraudSignals";
import { AdminPaymentsTable, type AdminPaymentRow } from "@/components/admin/AdminPaymentsTable";
import { AdminPayoutsQueue, type AdminPayoutRow } from "@/components/admin/AdminPayoutsQueue";
import { AdminReports } from "@/components/admin/AdminReports";
import { AdminReviews, type AdminReviewRow } from "@/components/admin/AdminReviews";
import { AdminSpecialistsTable, type PendingSpecialist } from "@/components/admin/AdminSpecialistsTable";
import { AdminKpi } from "@/components/admin/AdminKpiChart";
import { AutoVerifyToggle } from "@/components/admin/AutoVerifyToggle";
import { PlatformSettingsForm } from "@/components/admin/PlatformSettingsForm";
import { LaunchGiftCard } from "@/components/admin/LaunchGiftCard";
import { AdminVacancySources } from "@/components/admin/AdminVacancySources";
import { launchGiftStats } from "@/lib/subscriptions/launch-gift";
import { Avatar, Badge, type BadgeTone } from "@/components/ui";
import { getCurrentUser, loginRedirectPath } from "@/lib/auth";
import { ORDER_STATUS_LABEL, REGIONS, type OrderStatus } from "@/lib/constants";
import { listOpenDisputes } from "@/lib/payments/disputes";
import { ADMIN_2FA_PATH, adminTwoFactorRequired } from "@/lib/security/admin-2fa";
import { getAdminFinance, listAdminPayments, listAdminPayouts } from "@/lib/payments/queries";
import { getSettings } from "@/lib/payments/settings";
import { getAdminOverview } from "@/lib/queries";
import { getSubscriptionRevenueSummary } from "@/lib/subscriptions/queries";
import { contactUnlockStats, pendingContactInvoices } from "@/lib/contacts/unlock";
import { countOpenErrors } from "@/lib/observability/errors";
import { cn, formatPrice, timeAgo } from "@/lib/utils";
import { getAdminAnalytics } from "./analytics";
import { getFraudSignals } from "./fraud";
import { banFlagsFor, listAdminReports, listAdminReviews, listPendingSpecialists, listRecentVerified, listSettingsHistory } from "./queries";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Admin panel",
  robots: { index: false, follow: false },
};

type Role = "client" | "specialist" | "admin";
const ROLE_LABEL: Record<Role, string> = { client: "Mijoz", specialist: "Mutaxassis", admin: "Administrator" };
const ROLE_TONE: Record<Role, BadgeTone> = { client: "neutral", specialist: "accent", admin: "ink" };

const STATUS_TONE: Record<OrderStatus, BadgeTone> = {
  new: "accent",
  accepted: "purple",
  in_progress: "warning",
  done: "success",
  cancelled: "neutral",
};

/**
 * Statistika plitkasi — yassi karta, hairline, soyasiz. Hamma plitka havola (burchak strelkasi hammasida bir xil):
 * ikonka plitkasi yo'q — yorliq tepada, qiymat 22–24px, ixtiyoriy izoh.
 */
function Tile({ icon: Icon, value, label, hint, hintTone = "neutral", href }: { icon: LucideIcon; value: React.ReactNode; label: string; hint?: string; hintTone?: "neutral" | "warning" | "success"; href: string }) {
  return (
    <Link href={href} className="card card-hover group block min-w-0 p-4">
      <div className="flex items-center justify-between gap-3">
        <span className="inline-flex min-w-0 items-center gap-1.5 text-[12px] font-medium text-fg-3">
          <Icon size={14} className="shrink-0 text-fg-4" aria-hidden="true" />
          <span className="truncate">{label}</span>
        </span>
        <ArrowUpRight size={14} className="shrink-0 text-fg-4 transition group-hover:text-fg" aria-hidden="true" />
      </div>
      <div className="mt-2.5 font-display text-[22px] font-semibold leading-none tracking-tight text-fg tabular-nums sm:text-[24px]">{value}</div>
      {hint && <div className={cn("mt-1.5 truncate text-[12px] font-medium", hintTone === "warning" ? "text-warning-text" : hintTone === "success" ? "text-success-text" : "text-fg-4")}>{hint}</div>}
    </Link>
  );
}

/** Pul — ixcham (mln/ming) ko'rinish: plitkada ikki qatorga tushmasin */
const money = (n: number) => formatPrice(n, { compact: n >= 1_000_000 });

/** Ro'yxat chegaralari — jadval ostidagi "Oxirgi N tasi ko'rsatilgan" izohi uchun */
const PAYMENTS_CAP = 60;
const REVIEWS_CAP = 30;

/** Bo'lim o'rami: bir xil vertikal ritm va langar siljishi (telefonda tepadagi panel 56px; desktopda yopishqoq tab qatori ~53px — sarlavha uning ostida qolmasin) */
const SECTION = "mt-10 scroll-mt-20 sm:mt-12 md:scroll-mt-[4.5rem]";

/** «Tizim» tabi uzun (11 bo'lim) — tepada bo'limlarga tezkor o'tish chiplari (hash → AdminTabs ochadi va aylantiradi) */
const TIZIM_NAV: Array<[id: string, label: string]> = [
  ["avtopilot", "Claude avtopiloti"],
  ["tayyorlik", "Tayyorlik"],
  ["sayt-elon", "E'lon va texnik ishlar"],
  ["xatolar", "Xatolar"],
  ["cron", "Cron"],
  ["limitlar", "Limitlar"],
  ["telegram-bot", "Telegram bot"],
  ["r2-saqlash", "Fayl saqlash"],
  ["tizim", "Tizim holati"],
  ["fikrlar", "Fikrlar"],
  ["tuzoq", "Tuzoq"],
  ["sozlamalar", "Sozlamalar"],
];

export default async function AdminPage() {
  const user = await getCurrentUser();
  if (!user) redirect(await loginRedirectPath("/admin"));
  if (user.role !== "admin") redirect("/kabinet");
  if (adminTwoFactorRequired() && !user.totpEnabled) redirect(ADMIN_2FA_PATH);

  // Tasdiqlash navbati listPendingSpecialists'dan keladi (eng eskisi birinchi, 200 tagacha, avatar + portfolio soni bilan)
  const [{ stats, latestUsers, latestOrders }, pending, recentVerified, finance, payouts, payments, settings, disputes, reviewsLatest, reports, analytics, fraud, settingsHistory, subRevenue, contactStats, contactPending, openErrors] = await Promise.all([
    getAdminOverview(),
    listPendingSpecialists(200),
    listRecentVerified(30),
    getAdminFinance(),
    listAdminPayouts(),
    listAdminPayments(PAYMENTS_CAP),
    getSettings(),
    listOpenDisputes(),
    listAdminReviews(REVIEWS_CAP),
    listAdminReports("all", 60),
    getAdminAnalytics(),
    getFraudSignals(),
    listSettingsHistory(12),
    getSubscriptionRevenueSummary(),
    contactUnlockStats(),
    pendingContactInvoices().then((r) => r.length).catch(() => 0),
    // Xatolar jurnali: ochiq xatolar soni — «Tizim» tabi belgisi (xato bo'lsa 0, sahifa buzilmaydi)
    countOpenErrors(),
  ]);
  const bans = await banFlagsFor(pending.map((sp) => sp.userId));
  // Demo (seed) yozuvlari soni — tozalash tugmasi faqat ular borida ko'rinadi
  const [{ n: demoCount }] = await db
    .select({ n: sql<number>`count(*)` })
    .from(usersTable)
    .where(and(like(usersTable.id, "seed-%"), or(ne(usersTable.role, "admin"), like(usersTable.email, "%@redince.uz")), ne(usersTable.id, user.id)));

  // Mijoz komponentga faqat seriyalanadigan ma'lumot beramiz (sanalar — ms)
  const pendingRows: PendingSpecialist[] = pending.map((sp) => ({
    id: sp.id,
    slug: sp.slug,
    title: sp.title,
    category: sp.category,
    regionSlug: sp.regionSlug,
    city: sp.city,
    isVerified: sp.isVerified,
    isFeatured: sp.isFeatured,
    isHidden: sp.isHidden,
    createdAt: sp.createdAt.getTime(),
    user: { name: sp.user.name, email: sp.user.email, phone: sp.user.phone, avatarUrl: sp.user.avatarUrl },
    userId: sp.userId,
    bio: sp.bio,
    portfolioCount: Number(sp.portfolioCount ?? 0),
    requestedAt: sp.verificationRequestedAt?.getTime() ?? null,
    isBanned: bans.get(sp.userId)?.isBanned ?? false,
    bannedReason: bans.get(sp.userId)?.bannedReason ?? null,
  }));

  const disputeRows: AdminDisputeRow[] = disputes.map((o) => ({
    orderId: o.id,
    title: o.title,
    status: o.status,
    amount: o.amount,
    commissionPct: o.commissionPct,
    reason: o.disputeReason ?? "",
    by: o.disputeOpenedBy === o.clientId ? "client" : "specialist",
    // updatedAt — bu nizo ochilgan vaqt emas, buyurtmadagi so'nggi faollik (UI "So'nggi faollik" deb ko'rsatadi)
    openedAt: o.updatedAt.getTime(),
    client: { name: o.client.name, email: o.client.email },
    specialist: { name: o.specialist.user.name, email: o.specialist.user.email, slug: o.specialist.slug },
  }));

  const reviewRows: AdminReviewRow[] = reviewsLatest.map((r) => ({
    id: r.id,
    rating: r.rating,
    text: r.text,
    createdAt: r.createdAt.getTime(),
    author: { name: r.author.name, email: r.author.email },
    specialist: { slug: r.specialist.slug, name: r.specialist.user.name },
  }));
  const openReports = reports.filter((r) => r.status === "open").length;

  const payoutRows: AdminPayoutRow[] = payouts.map((p) => ({
    id: p.id,
    amount: p.amount,
    state: p.state,
    method: p.method,
    details: p.details,
    note: p.note,
    createdAt: p.createdAt.getTime(),
    processedAt: p.processedAt?.getTime() ?? null,
    releasedBalance: p.releasedBalance,
    specialist: { id: p.specialist.id, slug: p.specialist.slug, title: p.specialist.title, name: p.specialist.user.name, email: p.specialist.user.email, phone: p.specialist.user.phone },
  }));

  const paymentRows: AdminPaymentRow[] = payments.map((p) => ({
    id: p.id,
    orderId: p.orderId,
    orderTitle: p.order.title,
    provider: p.provider,
    state: p.state,
    amount: p.amount,
    commissionPct: p.commissionPct,
    commissionAmount: p.commissionAmount,
    netAmount: p.netAmount,
    providerTxnId: p.providerTxnId,
    createdAt: p.createdAt.getTime(),
    paidAt: p.paidAt?.getTime() ?? null,
    releasedAt: p.releasedAt?.getTime() ?? null,
    client: { name: p.client.name, email: p.client.email },
    specialist: { id: p.specialist.id, slug: p.specialist.slug, name: p.specialist.user.name },
  }));

  const users = latestUsers.map((u) => ({
    id: u.id,
    name: u.name,
    email: u.email,
    role: u.role as Role,
    avatarUrl: u.avatarUrl,
    createdAt: u.createdAt.getTime(),
    isBanned: u.isBanned,
  }));

  const orders = latestOrders.map((o) => ({
    id: o.id,
    title: o.title,
    status: o.status as OrderStatus,
    budget: o.budget,
    amount: o.amount,
    createdAt: o.createdAt.getTime(),
    client: o.client.name,
    specialist: o.specialist.user.name,
    specialistSlug: o.specialist.slug,
  }));

  const lastOrderAt = orders[0]?.createdAt;
  const openPayouts = payoutRows.filter((p) => p.state === "requested" || p.state === "approved").length;

  // Admin redizayn (2026-11-02): 20 bo'lim 5 ta tab'ga guruhlangan — AdminTabs ko'rsatish qatlami
  const adminTabs = [
    { key: "navbat", label: "Navbat", count: pendingRows.length + disputeRows.length + openPayouts + openReports, ids: ["tasdiqlash", "nizolar", "payoutlar", "shikoyatlar", "mentorlar"] },
    { key: "moliya", label: "Moliya", count: finance.manualPending + fraud.total, ids: ["tolovlar", "moliya", "analitika", "shubhali", "tolov-sozlamalari"] },
    { key: "kontent", label: "Kontent", ids: ["moderatsiya", "sharhlar", "efirlar", "vakansiya-manbalari", "xabar"] },
    { key: "odamlar", label: "Odamlar", ids: ["foydalanuvchilar", "faollik"] },
    // Belgi — ochiq xatolar soni (AdminErrors amal bajarilganda `admin-tab-count` hodisasi bilan jonli yangilaydi)
    { key: "tizim", label: "Tizim", count: openErrors, ids: TIZIM_NAV.map(([id]) => id) },
  ];

  return (
    <div className="container-x animate-fade-up">
      <div className="min-w-0">
        {/* ---------- Sarlavha: boshqaruv vositasi uchun tinch o'lchamlar (h1 26/30px) ---------- */}
        <header className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
          <div className="min-w-0 flex-1">
            <p className="inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-[0.12em] text-fg-4">
              <ShieldCheck size={12} aria-hidden="true" /> Admin panel
            </p>
            <h1 className="mt-1.5 font-display text-[26px] font-semibold leading-tight tracking-tight text-fg sm:text-[30px]">Boshqaruv markazi</h1>
            <p className="mt-1.5 text-[13.5px] leading-relaxed text-fg-3">Navbatlar, moliya, foydalanuvchilar va sozlamalar — bir joyda.</p>
          </div>
          {/* md+: o'ng tepada til/tema kapsulasi (fixed, ~96px) suzib turadi — havolalar uning ostida qolmasligi uchun o'ngdan joy
              qoldiriladi (≥1920px da kontent markazlashgan, kapsula undan tashqarida — joy kerak emas) */}
          <nav aria-label="Admin sahifalari" className="flex shrink-0 flex-wrap items-center gap-x-4 gap-y-2 text-[13.5px] font-semibold sm:max-w-[60%] sm:justify-end md:pr-28 min-[1920px]:pr-0">
            {[
              { href: "/admin/obunalar", label: "Obunalar", icon: CreditCard, badge: subRevenue.pendingManual },
              { href: "/admin/mentorlik", label: "Mentorlik", icon: GraduationCap, badge: 0 },
              { href: "/admin/kontaktlar", label: "Kontaktlar", icon: Contact, badge: 0 },
              { href: "/admin/reyting", label: "TOP reyting", icon: Crown, badge: 0 },
              { href: "/admin/audit", label: "Audit", icon: ScrollText, badge: 0 },
              { href: "/admin/blog", label: "Blog", icon: Newspaper, badge: 0 },
              { href: "/kabinet", label: "Kabinet", icon: ArrowRight, badge: 0 },
            ].map((l) => (
              <Link key={l.href} href={l.href} className="inline-flex items-center gap-1.5 text-fg-2 transition hover:text-fg">
                <l.icon size={14} aria-hidden="true" /> {l.label}
                {l.badge > 0 && <span className="rounded-full bg-accent-soft px-1.5 py-0.5 text-[11px] font-bold tabular-nums text-accent-text">{l.badge}</span>}
              </Link>
            ))}
            <DemoCleanButton count={demoCount} />
          </nav>
        </header>
        {!user.totpEnabled && (
          <div role="alert" className="mt-4 flex flex-wrap items-start gap-3 rounded-2xl border border-warning/40 bg-warning-soft p-4 text-[13.5px] sm:flex-nowrap">
            <ShieldAlert size={18} className="mt-0.5 shrink-0 text-warning-text" aria-hidden="true" />
            {/* basis-[13rem]: telefonda tugma matn yonida turib uni ~150px ga siqmasin — sig'masa pastga tushadi */}
            <div className="min-w-0 flex-1 basis-[13rem]">
              <p className="font-semibold text-fg">Admin hisobida ikki bosqichli himoya (2FA) yoqilmagan</p>
              <p className="mt-0.5 leading-relaxed text-fg-3">Admin parolini bilgan odam butun platformani boshqara oladi. Autentifikator ilovasi bilan 2FA&apos;ni yoqing — bir daqiqa. Barcha adminlar yoqqach, Vercel&apos;da <code className="font-mono text-[12px]">ADMIN_REQUIRE_2FA=1</code> qo&apos;ying — 2FA&apos;siz admin panel va admin bot yopiladi.</p>
            </div>
            <a href="/kabinet/xavfsizlik" className="btn-ink inline-flex h-9 shrink-0 items-center rounded-full px-4 text-[13px] font-semibold max-sm:ml-[30px]">2FA&apos;ni yoqish</a>
          </div>
        )}


        {/* ---------- Statistika: 4 ta plitka, hammasi havola ---------- */}
        <div className="mt-5 grid grid-cols-2 gap-3 lg:grid-cols-4">
          {/* Profili to'ldirilgan mutaxassislar sanaladi — rol "mutaxassis" bo'lib profil yaratmaganlar kirmaydi */}
          <Tile icon={Users} value={stats.specialists} label="Mutaxassis profillari" hint={pending.length > 0 ? `${pending.length} ta tekshiruvda` : "Hammasi tasdiqlangan"} hintTone={pending.length > 0 ? "warning" : "success"} href="/mutaxassislar" />
          <Tile icon={ClipboardList} value={stats.orders} label="Buyurtmalar" hint={lastOrderAt ? `Oxirgisi ${timeAgo(lastOrderAt)}` : undefined} href="#faollik" />
          <Tile icon={MessageSquareText} value={stats.reviews} label="Sharhlar" href="#sharhlar" />
          <Tile
            icon={MapPinned}
            value={
              <>
                {stats.regions}
                <span className="text-[15px] text-fg-3">/{REGIONS.length}</span>
              </>
            }
            label="Hududlar qamrovi"
            href="/xarita"
          />
        </div>

        <AdminTabs tabs={adminTabs}>
          <div>
        {/* ---------- 30 kunlik KPI (ro'yxat · tushum · faollar) — o'z ma'lumotini Suspense ichida oladi ---------- */}
        <Suspense fallback={<div className="card m-flat h-[172px] animate-pulse" aria-hidden="true" />}>
          <AdminKpi />
        </Suspense>
        {/* ---------- Tasdiqlash navbati ---------- */}
        <section id="tasdiqlash" className={SECTION} aria-labelledby="h-tasdiqlash">
          <AdminSectionHeading
            title={<span id="h-tasdiqlash">Tasdiqlash navbati</span>}
            description="Eng uzoq kutganlar tepada. Tasdiqlangan profil katalogda belgi bilan chiqadi."
            action={<QueueChip n={pending.length} some={(n) => `${n} ta kutmoqda`} none="Navbat bo'sh" />}
          />
          <AutoVerifyToggle initial={settings.autoVerifySpecialists === 1} />
          <AdminSpecialistsTable
            pending={pendingRows}
            verified={recentVerified.map((sp) => ({
              id: sp.id,
              slug: sp.slug,
              title: sp.title,
              category: sp.category,
              regionSlug: sp.regionSlug,
              isFeatured: sp.isFeatured,
              verifiedAt: sp.updatedAt.getTime(),
              user: { name: sp.user.name, avatarUrl: sp.user.avatarUrl },
            }))}
          />
        </section>

        {/* ---------- Nizolar ---------- */}
        <section id="nizolar" className={SECTION} aria-labelledby="h-nizolar">
          <AdminSectionHeading
            title={<span id="h-nizolar">Nizolar</span>}
            description="Pul eskrouda turadi — tomonlarni ko'rib chiqib, mutaxassisga o'tkazing yoki mijozga qaytaring."
            action={<QueueChip n={disputeRows.length} some={(n) => `${n} ta ochiq`} none="Nizolar yo'q" />}
          />
          <AdminDisputes rows={disputeRows} />
        </section>

        {/* ---------- Payout so'rovlari ---------- */}
        <section id="payoutlar" className={SECTION} aria-labelledby="h-payoutlar">
          <AdminSectionHeading
            title={<span id="h-payoutlar">Payout so&apos;rovlari</span>}
            description="«Tasdiqlash» — rekvizit tekshirildi; «To'landi» — o'tkazma bajarildi. Rad sababi mutaxassisga ko'rinadi."
            action={<QueueChip n={openPayouts} some={(n) => `${n} ta kutmoqda`} none="Navbat bo'sh" />}
          />
          <AdminPayoutsQueue rows={payoutRows} />
        </section>

        {/* ---------- Shikoyatlar ---------- */}
        <section id="shikoyatlar" className={SECTION} aria-labelledby="h-shikoyatlar">
          <AdminSectionHeading
            title={<span id="h-shikoyatlar">Shikoyatlar</span>}
            description="Nishonni ko'ring, kerak bo'lsa kontentni o'chiring yoki foydalanuvchini bloklang, so'ng yoping."
            action={<QueueChip n={openReports} some={(n) => `${n} ta ochiq`} none="Ochiq shikoyat yo'q" />}
          />
          <AdminReports rows={reports} />
        </section>

        {/* ---------- Mentorlik arizalari ---------- */}
        <section id="mentorlar" className={SECTION} aria-labelledby="h-mentorlar">
          <AdminSectionHeading title={<span id="h-mentorlar">Mentorlik arizalari</span>} description="Ustoz bo'lish arizalari — tasdiqlangach kurs ocha oladi." />
          <AdminMentors />
        </section>
          </div>
          <div>
        {/* ---------- To'lovlar ---------- */}
        <section id="tolovlar" className={SECTION} aria-labelledby="h-tolovlar">
          <AdminSectionHeading
            title={<span id="h-tolovlar">To&apos;lovlar</span>}
            description="Qo'lda o'tkazmalarni tasdiqlash, qaytarish yoki mutaxassisga o'tkazish."
            action={finance.manualPending > 0 ? <QueueChip n={finance.manualPending} some={(n) => `${n} ta tasdiq kutmoqda`} none="" /> : undefined}
          />
          <AdminPaymentsTable rows={paymentRows} />
          {/* Ro'yxat chegaraga yetgan — eski yozuvlar jadvalda yo'qligi haqida halol izoh */}
          {paymentRows.length === PAYMENTS_CAP && <p className="mt-2 px-1 text-[12px] text-fg-4">Oxirgi {PAYMENTS_CAP} tasi ko&apos;rsatilgan</p>}
        </section>

        {/* ---------- Moliya ---------- */}
        <section id="moliya" className={SECTION} aria-labelledby="h-moliya">
          <AdminSectionHeading
            title={<span id="h-moliya">Moliya</span>}
            description={`Komissiya: yangi ${settings.commissionPctNew}% · oddiy ${settings.commissionPct}% · top ${settings.commissionPctTop}%. Daromad — yakunlangan to'lovlar komissiyasi, obuna (${formatPrice(settings.subscriptionPrice)} / oy) va kontakt sotuvi.`}
          />
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-3">
            <Tile icon={BadgePercent} value={money(finance.revenue)} label="Platforma daromadi" hint={`${finance.releasedCount} ta yakunlangan to'lovdan`} hintTone="success" href="#analitika" />
            <Tile
              icon={Crown}
              value={money(subRevenue.revenueTotal)}
              label="Obuna daromadi"
              hint={subRevenue.pendingManual > 0 ? `${subRevenue.pendingManual} ta o'tkazma tasdiq kutmoqda` : `Bu oy: ${money(subRevenue.revenueMonth)}`}
              hintTone={subRevenue.pendingManual > 0 ? "warning" : "success"}
              href="/admin/obunalar"
            />
            <Tile
              icon={Contact}
              value={money(contactStats.revenue)}
              label="Kontakt sotuvi"
              hint={contactPending > 0 ? `${contactPending} ta o'tkazma tasdiq kutmoqda` : `${contactStats.count} ta ochilgan · 30 kun: ${contactStats.last30} ta`}
              hintTone={contactPending > 0 ? "warning" : "success"}
              href="/admin/kontaktlar"
            />
            <Tile icon={Hourglass} value={money(finance.escrowCommission)} label="Eskroudagi komissiya" hint={finance.paidCount > 0 ? `${finance.paidCount} ta to'lov eskrouda · hali daromad emas` : "Eskrou bo'sh"} hintTone={finance.paidCount > 0 ? "warning" : "neutral"} href="#tolovlar" />
            <Tile icon={ShieldCheck} value={money(finance.escrow)} label="Eskrouda (mutaxassis ulushi)" hint={`${finance.paymentsCount} ta to'lov`} href="#tolovlar" />
            <Tile icon={Landmark} value={money(finance.payoutsPaid)} label="To'langan payoutlar" hint={`O'tkazilgan jami: ${money(finance.released)}`} href="#payoutlar" />
            <Tile icon={Banknote} value={money(finance.payoutsOpen)} label="Kutilayotgan payoutlar" hint={finance.payoutsOpenCount > 0 ? `${finance.payoutsOpenCount} ta so'rov` : "Navbat bo'sh"} hintTone={finance.payoutsOpenCount > 0 ? "warning" : "neutral"} href="#payoutlar" />
          </div>
        </section>

        {/* ---------- Analitika (F86) ---------- */}
        <section id="analitika" className={SECTION} aria-labelledby="h-analitika">
          <AdminSectionHeading title={<span id="h-analitika">Analitika</span>} description="Daromad, buyurtmalar, yangi foydalanuvchilar va voronka — oxirgi 30 kun; jadval ko'rinishi ham bor." />
          <AdminAnalytics data={analytics} />
        </section>

        {/* ---------- Shubhali faollik (F89) ---------- */}
        <section id="shubhali" className={SECTION} aria-labelledby="h-shubhali">
          <AdminSectionHeading
            title={<span id="h-shubhali">Shubhali faollik</span>}
            description="Avtomatik signallar — ayblov emas (bitta ofis bir IP'dan kirishi mumkin). Audit jurnalini ko'rib chiqing."
            action={<QueueChip n={fraud.total} some={(n) => `${n} ta signal`} none="Signal yo'q" />}
          />
          <AdminFraudSignals data={fraud} />
        </section>

        {/* ---------- To'lov tizimlari ---------- */}
        <section id="tolov-sozlamalari" className={SECTION} aria-labelledby="h-tolov-tizimlari">
          <AdminSectionHeading title={<span id="h-tolov-tizimlari">To&apos;lov tizimlari</span>} description="Payme va Click kalitlari holati avtomatik tekshiriladi; qo'lda o'tkazma kartasi shu yerdan sozlanadi." />
          <PaymentProvidersPanel />
          <SmsAutoPanel />
        </section>
          </div>
          <div>
        {/* ---------- Moderatsiya: jamoalar va vakansiyalar ---------- */}
        <section id="moderatsiya" className={SECTION} aria-labelledby="h-moderatsiya">
          <AdminSectionHeading title={<span id="h-moderatsiya">Jamoalar va vakansiyalar</span>} description="Egasini almashtirish, yopiq/ochiq, o'chirish; vakansiyani yopish yoki qayta ochish. Oldindan to'lov so'ragan e'lonlar avtomatik belgilanadi." />
          <AdminModeration />
        </section>

        {/* ---------- Sharhlar ---------- */}
        <section id="sharhlar" className={SECTION} aria-labelledby="h-sharhlar">
          <AdminSectionHeading title={<span id="h-sharhlar">Sharhlar</span>} description={`So'nggi ${REVIEWS_CAP} ta. O'chirilgan sharh — reyting qayta hisoblanadi, shu sharh bo'yicha shikoyatlar yopiladi.`} />
          <AdminReviews rows={reviewRows} />
          {/* Ro'yxat chegaraga yetgan — eski sharhlar jadvalda yo'qligi haqida halol izoh */}
          {reviewRows.length === REVIEWS_CAP && <p className="mt-2 px-1 text-[12px] text-fg-4">Oxirgi {REVIEWS_CAP} tasi ko&apos;rsatilgan</p>}
        </section>

        {/* ---------- Efirlar kalendari ---------- */}
        <section id="efirlar" className={SECTION} aria-labelledby="h-efirlar">
          <AdminSectionHeading title={<span id="h-efirlar">Efirlar kalendari</span>} description="Barcha kanal va jamoalardagi jonli efir e'lonlari — kelgusi va o'tgan 7 kun." />
          <AdminEvents />
        </section>

        {/* ---------- Vakansiya manbalari (2026-11-19) ---------- */}
        <section id="vakansiya-manbalari" className={SECTION} aria-labelledby="h-vak-manba">
          <AdminSectionHeading title={<span id="h-vak-manba">Kanallardan vakansiya</span>} description="Ochiq Telegram kanallaridagi vakansiyalar AI bilan saralanib saytga joylanadi — matn o'zgarishsiz, manba va asl postga havola bilan." />
          <AdminVacancySources />
        </section>

        {/* ---------- Ommaviy xabar ---------- */}
        <section id="xabar" className={SECTION} aria-labelledby="h-xabar">
          <AdminSectionHeading title={<span id="h-xabar">Ommaviy xabar</span>} description="Tanlangan auditoriyaning sayt bildirishnomasiga va Telegramiga (ulanganlarga); xohlasangiz emailga ham." />
          <AdminBroadcast />
        </section>
          </div>
          <div>
        {/* ---------- Foydalanuvchilar ---------- */}
        <section id="foydalanuvchilar" className={SECTION} aria-labelledby="h-foydalanuvchilar">
          <AdminSectionHeading title={<span id="h-foydalanuvchilar">Foydalanuvchilar</span>} description="Qidiruv, katalogda ko'rsatish, imtiyoz va bloklash — bloklangan foydalanuvchi kira olmaydi." />
          <UsersPanel />
        </section>

        {/* ---------- So'nggi faollik ---------- */}
        <section id="faollik" className={SECTION} aria-labelledby="h-faollik">
          <AdminSectionHeading title={<span id="h-faollik">So&apos;nggi faollik</span>} description="Oxirgi ro'yxatdan o'tganlar va buyurtmalar. Bloklash — «Foydalanuvchilar» bo'limida." />
          <div className="grid gap-4 lg:grid-cols-2">
            {/* Foydalanuvchilar — faqat ko'rish (bloklash tugmasi Foydalanuvchilar panelida, takror emas) */}
            <div className="card overflow-hidden">
              <div className="flex items-center justify-between gap-3 border-b border-line px-4 py-3 sm:px-5">
                <h3 className="text-[14px] font-semibold text-fg">So&apos;nggi foydalanuvchilar</h3>
                <span className="text-[12px] text-fg-4">Oxirgi {users.length} ta</span>
              </div>
              {users.length === 0 ? (
                <p className="px-5 py-6 text-[14px] text-fg-3">Hali foydalanuvchilar yo&apos;q.</p>
              ) : (
                <ul className="divide-y divide-line">
                  {users.map((u) => (
                    <li key={u.id} className="flex items-center gap-3 px-4 py-2.5 sm:px-5">
                      <Avatar name={u.name} src={u.avatarUrl} size={34} decorative />
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-[13.5px] font-semibold text-fg">{u.name}</p>
                        <p className="truncate text-[12px] text-fg-3">
                          {u.email}
                          <time dateTime={new Date(u.createdAt).toISOString()} className="text-fg-4" suppressHydrationWarning>
                            {" · "}
                            {timeAgo(u.createdAt)}
                          </time>
                        </p>
                      </div>
                      <Badge tone={u.isBanned ? "danger" : ROLE_TONE[u.role]} className="shrink-0">
                        {u.isBanned ? "Bloklangan" : ROLE_LABEL[u.role]}
                      </Badge>
                    </li>
                  ))}
                </ul>
              )}
            </div>

            {/* Buyurtmalar */}
            <div className="card overflow-hidden">
              <div className="flex items-center justify-between gap-3 border-b border-line px-4 py-3 sm:px-5">
                <h3 className="text-[14px] font-semibold text-fg">So&apos;nggi buyurtmalar</h3>
                <span className="text-[12px] text-fg-4">Mijoz → mutaxassis</span>
              </div>
              {orders.length === 0 ? (
                <p className="px-5 py-6 text-[14px] text-fg-3">Hali buyurtmalar yo&apos;q.</p>
              ) : (
                <ul className="divide-y divide-line">
                  {orders.map((o) => (
                    <li key={o.id} className="flex items-center gap-3 px-4 py-2.5 sm:px-5">
                      <div className="min-w-0 flex-1">
                        <Link href={`/admin/buyurtmalar/${o.id}`} className="-my-1.5 block truncate py-1.5 text-[13.5px] font-semibold text-fg transition hover:text-accent">
                          {o.title}
                        </Link>
                        <p className="truncate text-[12px] text-fg-3">
                          {o.client} <span className="text-fg-4">→</span>{" "}
                          <Link href={`/mutaxassislar/${o.specialistSlug}`} className="text-fg-2 transition hover:text-accent">
                            {o.specialist}
                          </Link>
                          {o.amount ? ` · ${formatPrice(o.amount, { compact: true })}` : o.budget ? ` · byudjet ${formatPrice(o.budget, { compact: true })}` : ""}
                          {" · "}
                          <time dateTime={new Date(o.createdAt).toISOString()} suppressHydrationWarning>
                            {timeAgo(o.createdAt)}
                          </time>
                        </p>
                      </div>
                      <Badge tone={STATUS_TONE[o.status]} className="shrink-0">
                        {ORDER_STATUS_LABEL[o.status]}
                      </Badge>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>
        </section>
          </div>
          <div>
        {/* ---------- «Tizim» tabi: bo'limlarga tezkor o'tish ---------- */}
        <nav aria-label="Tizim bo'limlari" className="no-scrollbar -mx-4 mt-5 flex gap-1.5 overflow-x-auto px-4 sm:mx-0 sm:flex-wrap sm:overflow-visible sm:px-0">
          {TIZIM_NAV.map(([id, label]) => (
            <a key={id} href={`#${id}`} className="chip shrink-0">
              {label}
              {id === "xatolar" && openErrors > 0 && <span className="rounded-full bg-accent-soft px-1.5 text-[11px] font-bold tabular-nums text-accent-text">{openErrors}</span>}
            </a>
          ))}
        </nav>

        {/* ---------- Claude avtopiloti (2026-11-30) ---------- */}
        <section id="avtopilot" className={SECTION} aria-labelledby="h-avtopilot">
          <AdminSectionHeading title={<span id="h-avtopilot">Claude avtopiloti</span>} description="Moderatsiya, fikrlarga javob va kontentni avtomatik bajaradi; har qaror sababi bilan yoziladi va bekor qilinadi." />
          <AdminAutopilot />
        </section>

        {/* ---------- Ishga tushirishga tayyorlik (2026-11-10) ---------- */}
        <section id="tayyorlik" className={SECTION} aria-labelledby="h-tayyorlik">
          <AdminSectionHeading title={<span id="h-tayyorlik">Ishga tushirishga tayyorlik</span>} description="Ochilishdan oldingi tekshiruv: sozlamalar, xavfsizlik, to'lov, aloqa va media. Har band — holat va qanday tuzatish; kalit qiymatlari hech qayerda ko'rsatilmaydi." />
          <AdminReadiness />
        </section>

        {/* ---------- Sayt e'loni va texnik ishlar rejimi (2026-11-10) ---------- */}
        <section id="sayt-elon" className={SECTION} aria-labelledby="h-sayt-elon">
          <AdminSectionHeading title={<span id="h-sayt-elon">Sayt e&apos;loni va texnik ishlar</span>} description="Sayt tepasidagi e'lon chizig'i (ikki tilda) va «faqat o'qish» rejimi. Tashrifchiga sahifa ochilganda yoki yangilanganda ko'rinadi; har amal audit jurnalida." />
          <AdminSiteNotice />
        </section>

        {/* ---------- Xatolar jurnali (2026-11-10) ---------- */}
        <section id="xatolar" className={SECTION} aria-labelledby="h-xatolar">
          <AdminSectionHeading title={<span id="h-xatolar">Xatolar</span>} description="Server va brauzer xatolari — bir xili bitta qatorda, necha marta va qachon uchragani bilan. Shaxsiy ma'lumot (email, telefon, token) yozilmaydi." />
          <AdminErrors initialOpen={openErrors} />
        </section>

        {/* ---------- Cron holati (2026-11-10) ---------- */}
        <section id="cron" className={SECTION} aria-labelledby="h-cron">
          <AdminSectionHeading title={<span id="h-cron">Cron holati</span>} description="Kunlik fon vazifasi: har qadam nima qiladi va oxirgi safar nima bo'ldi. Jadval ishlamay qolsa — shu yerdan qo'lda ishga tushiring." />
          <AdminCron />
        </section>

        {/* ---------- Tezlik cheklovlari (2026-11-10) ---------- */}
        <section id="limitlar" className={SECTION} aria-labelledby="h-limitlar">
          <AdminSectionHeading title={<span id="h-limitlar">Tezlik cheklovlari</span>} description="Hozir faol hisoblagichlar. Haqiqiy foydalanuvchi «juda ko'p urinish»ga tushib qolsa — toping va limitini tozalang." />
          <AdminRateLimits />
        </section>

        {/* ---------- Telegram bot ---------- */}
        <section id="telegram-bot" className={SECTION} aria-labelledby="h-telegram">
          <AdminSectionHeading title={<span id="h-telegram">Telegram bot</span>} description="Token Vercel'da bo'lsa webhook shu yerdan bir tugmada o'rnatiladi." />
          <TelegramAdminPanel />
        </section>

        {/* ---------- Fayl saqlash ---------- */}
        <section id="r2-saqlash" className={SECTION} aria-labelledby="h-saqlash">
          <AdminSectionHeading title={<span id="h-saqlash">Fayl saqlash</span>} description="Faol saqlash usuli va real yuklash testi. Vercel Blob — eng oson; Cloudflare R2 — eng arzon." />
          <R2AdminPanel />
        </section>

        {/* ---------- Tizim holati ---------- */}
        <section id="tizim" className={SECTION} aria-labelledby="h-tizim">
          <AdminSectionHeading title={<span id="h-tizim">Tizim holati</span>} description="Baza kechikishi, saqlash usuli, kunlik cron, rate-limit bosimi va kanallar — bir qarashda." />
          <AdminHealthCard />
        </section>

        {/* ---------- Foydalanuvchi fikrlari (2026-11-04) ---------- */}
        <section id="fikrlar" className={SECTION} aria-labelledby="h-fikrlar">
          <AdminSectionHeading title={<span id="h-fikrlar">Fikrlar</span>} description="«Fikr bildirish» tugmasi orqali kelgan xato va g'oyalar — yangi fikr Telegramga ham keladi." />
          <AdminFeedback />
        </section>

        {/* ---------- Honeypot / tuzoq (2026-11-06) ---------- */}
        <section id="tuzoq" className={SECTION} aria-labelledby="h-tuzoq">
          <AdminSectionHeading title={<span id="h-tuzoq">Tuzoq (honeypot)</span>} description="Hujumchi skanerlar tushgan soxta yo'llar va avtomatik bloklangan IP'lar. Canary kalit ishlatilsa — aniq hujum." />
          <AdminHoneypot />
        </section>

        {/* ---------- Sozlamalar ---------- */}
        <section id="sozlamalar" className={SECTION} aria-labelledby="h-sozlamalar">
          <AdminSectionHeading title={<span id="h-sozlamalar">Sozlamalar</span>} description="Komissiya, limitlar va obuna. Foiz narx belgilanganda buyurtmaga muhrlanadi; har bir o'zgarish tarixda va audit jurnalida." />
          <div className="max-w-3xl space-y-4">
            <LaunchGiftCard initial={await launchGiftStats()} />
            <PlatformSettingsForm initial={settings} history={settingsHistory} />
            <SpamFilterPanel />
          </div>
        </section>
          </div>
        </AdminTabs>
      </div>

    </div>
  );
}
