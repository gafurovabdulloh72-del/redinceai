import { LiveBar } from "@/components/live/LiveBar";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { BookOpen, GraduationCap, MessagesSquare, RadioTower, Settings2, Star, Users } from "lucide-react";
import { Avatar } from "@/components/ui";
import { SafeImage } from "@/components/specialists/SafeImage";
import { ShareButton } from "@/components/specialists/ShareButton";
import { JoinButton } from "@/components/groups/JoinButton";
import { GroupFeed } from "@/components/groups/GroupFeed";
import { GroupChat } from "@/components/groups/GroupChat";
import { EventsCard, EventsList } from "@/components/groups/Events";
import { getCurrentUser } from "@/lib/auth";
import { getGroupView, listEvents, listPosts, loadGroupBySlug, markGroupRead, type PostView } from "@/lib/groups/service";
import { getLocale } from "@/lib/i18n/server";
import { tr, type Tr } from "@/lib/i18n";
import { MS, categoryLabelTr, formatSomTr, lessonsTr, levelLabelTr, mentorBadgeLabelTr, minutesTr } from "@/lib/i18n/dict/mentorship";
import { getMentorPageBySlug } from "@/lib/mentorship/service";
import { Recordings } from "@/components/live/Recordings";
import { BuyButton, RefCapture } from "@/components/mentorship/PurchaseDialog";
import { WorkReviewCard } from "@/components/mentorship/WorkReview";
import { mentorBadges } from "@/lib/mentorship/growth";
import { listRoadmaps, listShowcase } from "@/lib/mentorship/learning";
import { listSlots, myConsults } from "@/lib/mentorship/purchases";
import { db as _db } from "@/lib/db";
import { mentorSubs, posts as _posts } from "@/lib/db/schema";
import { and as _and, eq as _eq, sql as _sql } from "drizzle-orm";
import { MENTOR_FEATURES } from "@/lib/mentorship/format";
import { DeleteLiveButton } from "@/components/live/DeleteLiveButton";
import { activeLive, listRecordings, pastLives } from "@/lib/live/service";
import { cn, compactCount, formatDateTime } from "@/lib/utils";

import { jsonLdHtml } from "@/lib/seo/json-ld";
export const dynamic = "force-dynamic";

type Params = Promise<{ slug: string }>;
// Soddalashtirilgan (2026-11-02): ko'rinadigan tablar — Postlar · Kurslar · Efirlar (+ «1:1» faqat bo'sh vaqt bo'lsa).
// «Muhokama» endi hero'dagi tugma (Chat bo'limida ochiladi); eski ?tab=muhokama havolasi baribir ishlaydi.
const TABS: ReadonlyArray<{ key: "lenta" | "bolimlar" | "efirlar" | "muhokama" | "konsultatsiya"; label: Tr }> = [
  { key: "lenta", label: MS.tabPosts },
  { key: "bolimlar", label: MS.tabCourses },
  { key: "efirlar", label: MS.tabLives },
  { key: "muhokama", label: MS.tabChat },
  { key: "konsultatsiya", label: { uz: "1:1", ru: "1:1" } },
];
type Tab = (typeof TABS)[number]["key"];

export async function generateMetadata({ params }: { params: Params }): Promise<Metadata> {
  const { slug } = await params;
  const [data, til] = await Promise.all([getMentorPageBySlug(slug, null), getLocale()]);
  if (!data) return { title: tr(til, MS.mentorNotFound) };
  const { profile } = data;
  return {
    title: MS.mentorMeta[til](profile.name),
    description: (profile.bio || profile.headline).slice(0, 160),
    alternates: { canonical: `/mentorlik/ustoz/${profile.slug}` },
    openGraph: profile.photoUrl ? { images: [profile.photoUrl] } : undefined,
  };
}

/**
 * Mentor sahifasi = kanal: katta portret va sarlavha, ma'lumot kartalari, so'ng lenta (postlar), bo'limlar (kurslar) va efirlar.
 * Obuna — kanalga qo'shilish; ustoz (yoki admin) lentaning o'zida post va efir qo'yadi.
 */
export default async function MentorChannelPage({ params, searchParams }: { params: Params; searchParams: Promise<Record<string, string | undefined>> }) {
  const [{ slug }, sp, user, til] = await Promise.all([params, searchParams, getCurrentUser(), getLocale()]);
  const viewer = user ? { id: user.id, role: user.role } : null;
  const data = await getMentorPageBySlug(slug, user ? { id: user.id, admin: user.role === "admin" } : null);
  if (!data) notFound();
  const { profile, courses, isOwner } = data;

  const channel = profile.channelSlug ? await loadGroupBySlug(profile.channelSlug) : null;
  const view = channel ? await getGroupView(channel.slug, viewer) : null;
  const isMember = view ? view.membership === "owner" || view.membership === "admin" || view.membership === "member" : false;
  if (user && channel && isMember) await markGroupRead(channel.id, user.id).catch(() => undefined);

  // Kanalda post bo'lmasa (2026-11-12) «Postlar» tabi mehmonga ko'rinmaydi va sahifa «Kurslar»dan ochiladi — bo'sh lenta yomon taassurot
  const postsCount = channel
    ? Number((await _db.select({ n: _sql<number>`count(*)` }).from(_posts).where(_eq(_posts.groupId, channel.id)))[0]?.n ?? 0)
    : 0;
  const canStudioEarly = isOwner || user?.role === "admin";
  const showPosts = postsCount > 0 || canStudioEarly;
  const defaultTab: Tab = !showPosts && courses.length > 0 ? "bolimlar" : "lenta";
  const tab: Tab = TABS.some((t) => t.key === sp.tab) ? (sp.tab as Tab) : defaultTab;
  const [liveNow, past, recs] = channel && view?.canView ? await Promise.all([activeLive(channel.id), tab === "efirlar" ? pastLives(channel.id) : Promise.resolve([]), tab === "efirlar" || tab === "lenta" ? listRecordings(channel.id, Boolean(view.canManage), viewer) : Promise.resolve([])]) : [null, [], []];
  const [feed, ev] = await Promise.all([
    // Kanal yopiq bo'lsa (a'zo emas) — postlar va efir e'lonlari yuklanmaydi (view.canView); ilgari bu yerda tekshirilmasdi
    channel && view?.canView && tab === "lenta" ? listPosts(channel, viewer, null) : null,
    channel && view?.canView ? listEvents(channel, viewer, tab === "efirlar" ? 30 : 3) : { upcoming: [] as PostView[], past: [] as PostView[] },
  ]);
  const canStudio = isOwner || user?.role === "admin";
  const badges = !MENTOR_FEATURES.badges ? [] : await mentorBadges({ id: profile.id, userId: profile.userId, channelId: channel?.id ?? null, studentsCount: profile.studentsCount, rating: profile.rating, reviewsCount: profile.reviewsCount });
  const subRow = user && profile.subPrice > 0 ? await _db.query.mentorSubs.findFirst({ where: _and(_eq(mentorSubs.userId, user.id), _eq(mentorSubs.mentorId, profile.id)) }) : null;
  const subActive = Boolean(subRow && subRow.until.getTime() > Date.now());
  const [roadmaps, showcase] = tab === "bolimlar" ? await Promise.all([listRoadmaps(profile.id, user?.id ?? null), listShowcase(profile.id)]) : [[], []];
  // Bo'sh vaqtlar har doim o'qiladi — «1:1» tabi faqat ular bo'lsa ko'rinadi
  const [slots, myBooked] = await Promise.all([listSlots(profile.id, false), user && tab === "konsultatsiya" ? myConsults(user.id, null) : Promise.resolve([])]);
  const visibleTabs = TABS.filter((t) => {
    if (t.key === "muhokama") return false;
    if (t.key === "konsultatsiya") return slots.length > 0 || tab === "konsultatsiya";
    if (t.key === "bolimlar") return courses.length > 0 || canStudio || tab === "bolimlar";
    if (t.key === "lenta") return showPosts || tab === "lenta";
    return true;
  });

  const tabHref = (k: Tab) => (k === defaultTab ? `/mentorlik/ustoz/${profile.slug}` : `/mentorlik/ustoz/${profile.slug}?tab=${k}`);
  // Sarlavha ostidagi qator: rol yorlig'i va asosiy sarlavha (umumiy «Mentor» so'zi takrorlanmaydi)
  const subtitle = [profile.roleLabel, profile.headline].filter((x, i, a) => x && x.trim() && x.trim().toLowerCase() !== "mentor" && a.indexOf(x) === i).join(" · ");
  const stats = [
    { icon: Users, v: compactCount(view?.membersCount ?? 0), l: tr(til, MS.followersL) },
    { icon: BookOpen, v: String(courses.length), l: tr(til, MS.coursesL) },
    { icon: GraduationCap, v: compactCount(profile.studentsCount), l: tr(til, MS.studentsL) },
    ...(profile.rating > 0 ? [{ icon: Star, v: String(profile.rating), l: tr(til, MS.ratingL) }] : []),
  ];

  return (
    <div className="container-x animate-fade-up">
      <RefCapture />
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{
          __html: jsonLdHtml({ "@context": "https://schema.org", "@type": "Person", name: profile.name, jobTitle: profile.roleLabel || profile.headline, description: profile.bio || profile.headline, image: profile.photoUrl || undefined, url: `/mentorlik/ustoz/${profile.slug}` }),
        }}
      />
      <nav aria-label={tr(til, MS.breadcrumb)} className="text-[13px] text-fg-3">
        <Link href="/mentorlik" className="transition hover:text-fg">
          {tr(til, MS.mentorship)}
        </Link>
        <span className="mx-1.5">/</span>
        <span className="text-fg-2">{profile.name}</span>
      </nav>

      {/* Muqova (bo'lsa) — telefonda portret doirasi muqova ustida */}
      {profile.coverUrl && (
        <div className="mt-4">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={profile.coverUrl} alt="" className="aspect-[3/1] w-full rounded-[20px] object-cover sm:rounded-[28px]" />
          <div className="-mt-9 px-3 sm:hidden">
            <span className="grid h-[76px] w-[76px] place-items-center overflow-hidden rounded-full bg-surface-2 ring-4 ring-bg">
              {profile.photoUrl ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={profile.photoUrl} alt={profile.name} className="h-full w-full object-cover object-top" />
              ) : (
                <Avatar name={profile.name} src={profile.avatarUrl} size={76} decorative />
              )}
            </span>
          </div>
        </div>
      )}

      {/* Hero (soddalashtirilgan, 2026-11-02): bitta qora karta — portret + ism + tavsif + ko'rsatkichlar + amallar */}
      <section className="mt-3 overflow-hidden rounded-[20px] bg-[#1b1b1d] text-white sm:rounded-[28px]">
        <div className="flex flex-col gap-5 p-5 sm:flex-row sm:items-start sm:gap-7 sm:p-7">
          <div className={cn("relative aspect-[16/11] w-full shrink-0 overflow-hidden rounded-[16px] bg-white/5 sm:aspect-[4/5] sm:w-[210px]", profile.coverUrl && "max-sm:hidden")}>
            {profile.photoUrl ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={profile.photoUrl} alt={profile.name} className="absolute inset-0 h-full w-full object-cover object-top" />
            ) : (
              <div className="absolute inset-0 grid place-items-center">
                <Avatar name={profile.name} src={profile.avatarUrl} size={96} decorative />
              </div>
            )}
          </div>

          <div className="min-w-0 flex-1">
            {profile.expertise.length > 0 && (
              <p className="mb-2.5 flex flex-wrap gap-1.5">
                {profile.expertise.map((e) => (
                  <span key={e} className="rounded-full bg-white/12 px-2.5 py-1 text-[11.5px] font-semibold text-white/85">
                    {categoryLabelTr(til, e)}
                  </span>
                ))}
              </p>
            )}
            <h1 className="font-display text-[26px] font-extrabold leading-[1.1] tracking-tight sm:text-[34px]">{profile.name}</h1>
            {subtitle && <p className="mt-1.5 text-[15px] font-medium text-white/70">{subtitle}</p>}
            {badges.length > 0 && (
              <p className="mt-3 flex flex-wrap gap-1.5">
                {badges.map((b) => (
                  <span key={b.key} title={b.hint} className="inline-flex items-center gap-1 rounded-full bg-white/14 px-2.5 py-1 text-[12px] font-semibold text-white">
                    ✓ {mentorBadgeLabelTr(til, b.label)}
                  </span>
                ))}
              </p>
            )}
            {profile.bio && <p className="mt-3.5 max-w-2xl whitespace-pre-line text-[15px] leading-relaxed text-white/72">{profile.bio}</p>}

            <dl className="mt-5 flex flex-wrap gap-x-6 gap-y-2">
              {stats.map((s) => (
                <div key={s.l} className="flex items-center gap-2">
                  <s.icon size={15} className="text-white/55" aria-hidden />
                  <dd className="font-display text-[18px] font-extrabold tabular-nums">{s.v}</dd>
                  <dt className="text-[12.5px] text-white/60">{s.l}</dt>
                </div>
              ))}
            </dl>
            {liveNow && (
              <Link href={`/efir/${liveNow.id}`} className="mt-4 inline-flex items-center gap-2 rounded-full bg-danger px-3.5 py-1.5 text-[13px] font-bold text-white">
                <span className="h-2 w-2 animate-ping-soft rounded-full bg-white" /> {tr(til, MS.liveJoin)}
              </Link>
            )}
            <div className="mt-5 flex flex-wrap items-center gap-2" data-theme="dark">
              {profile.subPrice > 0 &&
                !canStudio &&
                (MENTOR_FEATURES.monthlySub || subActive) &&
                (subActive ? (
                  <span className="inline-flex h-10 items-center rounded-full bg-white/15 px-4 text-[13.5px] font-semibold">{MS.subscribedUntil[til](formatDateTime(subRow!.until.getTime()))}</span>
                ) : (
                  <BuyButton type="sub" id={profile.id} loggedIn={Boolean(user)} className="inline-flex h-10 items-center rounded-full bg-white px-5 text-[14px] font-bold text-black">
                    {MS.subscribe[til](formatSomTr(til, profile.subPrice))}
                  </BuyButton>
                ))}
              {view && (view.membership === "member" || view.membership === "pending" || view.membership === null) && <JoinButton slug={view.slug} membership={view.membership} isPrivate={view.isPrivate} loggedIn={Boolean(user)} official={view.isOfficial} />}
              {/* Muhokama — alohida tab emas: Chat bo'limida ochiladi */}
              {view && isMember && !view.chatDisabled && (
                <Link href={`/jamoalar/${view.slug}?tab=chat`} className="inline-flex h-10 items-center gap-1.5 rounded-full border border-white/25 px-4 text-[13.5px] font-semibold text-white transition hover:bg-white/10">
                  <MessagesSquare size={15} /> {tr(til, MS.tabChat)}
                </Link>
              )}
              {view?.canManage && !liveNow && (
                <Link href={tabHref("efirlar")} className="inline-flex h-10 items-center gap-1.5 rounded-full border border-white/25 px-4 text-[13.5px] font-semibold text-white transition hover:bg-white/10">
                  <RadioTower size={15} /> {tr(til, MS.startLive)}
                </Link>
              )}
              {canStudio && (
                <Link href={user?.role === "admin" && !isOwner ? `/admin/mentorlik/${profile.id}` : "/kabinet/mentorlik"} className="inline-flex h-10 items-center gap-1.5 rounded-full border border-white/25 px-4 text-[13.5px] font-semibold text-white transition hover:bg-white/10">
                  <Settings2 size={15} /> {tr(til, MS.settings)}
                </Link>
              )}
              <ShareButton title={profile.name} size="md" variant="outline" iconOnly />
            </div>
          </div>
        </div>
      </section>

      {/* Ma'lumot kartalari */}
      {profile.highlights.length > 0 && (
        <section className={cn("mt-3 grid gap-3", profile.highlights.length === 1 ? "" : profile.highlights.length === 3 ? "sm:grid-cols-3" : "sm:grid-cols-2")}>
          {profile.highlights.map((h, i) => (
            <article key={i} className="card rounded-[18px] p-4 sm:p-5">
              <h2 className="text-[13px] font-semibold text-fg-3">{h.title}</h2>
              {h.text && <p className="mt-1 text-[15px] font-semibold leading-snug text-fg">{h.text}</p>}
            </article>
          ))}
        </section>
      )}

      {/* «Ishimni baholang» — pullik ish sharhi (ustoz yoqqan bo'lsa) */}
      {profile.isApproved && profile.review.enabled && (
        <WorkReviewCard mentorId={profile.id} price={profile.review.price} days={profile.review.days} about={profile.review.about} loggedIn={Boolean(user)} isOwner={isOwner} settingsHref="/kabinet/mentorlik/sahifa#ish-sharhi-sozlama" />
      )}

      <nav className="no-scrollbar -mx-4 mt-7 flex gap-1 overflow-x-auto border-b border-line px-4 sm:mx-0 sm:px-0" aria-label={tr(til, MS.mentorTabsAria)}>
        {visibleTabs.map((t) => (
          <Link key={t.key} href={tabHref(t.key)} aria-current={t.key === tab ? "page" : undefined} className={cn("relative inline-flex h-11 shrink-0 items-center px-4 text-[14px] font-semibold transition-colors", t.key === tab ? "text-fg" : "text-fg-3 hover:text-fg")}>
            {tr(til, t.label)}
            {t.key === "bolimlar" && courses.length > 0 && <span className="ml-1.5 text-[12px] font-medium text-fg-4">{courses.length}</span>}
            {t.key === tab && <span aria-hidden className="absolute inset-x-4 bottom-0 h-[2px] rounded-full bg-fg" />}
          </Link>
        ))}
      </nav>

      <div key={tab} className="mx-auto mt-6 max-w-[720px] animate-fade-in">
        {tab === "lenta" && view && (
          <>
            {ev.upcoming.length > 0 && <EventsCard events={ev.upcoming.slice(0, 3)} />}
            {feed ? (
              <GroupFeed slug={view.slug} kind={view.kind} canPost={view.canPost} canInteract={isMember} canSchedule={view.canManage} allowSubOnly={MENTOR_FEATURES.monthlySub && view.canManage && profile.subPrice > 0} loggedIn={Boolean(user)} initial={feed} highlightId={typeof sp.post === "string" ? sp.post : null} />
            ) : null}
          </>
        )}
        {tab === "lenta" && !view && <p className="card p-8 text-center text-[14px] text-fg-3">{tr(til, MS.channelNotReady)}</p>}
        {tab === "bolimlar" && roadmaps.length > 0 && (
          <div className="mb-5 space-y-3">
            {roadmaps.map((r) => (
              <section key={r.id} className="card p-4 sm:p-5">
                <h2 className="font-display text-[17px] font-extrabold text-fg">{r.title}</h2>
                {r.description && <p data-no-auto className="mt-0.5 text-[13.5px] text-fg-3">{r.description}</p>}
                <ol className="mt-3 space-y-2">
                  {r.steps.map((st, i) => (
                    <li key={st.id}>
                      <Link href={`/mentorlik/${st.slug}`} className="flex items-center gap-3 rounded-[12px] border border-line px-3 py-2.5 transition hover:border-fg">
                        <span className={cn("grid h-7 w-7 shrink-0 place-items-center rounded-full text-[12px] font-bold", st.progressPct === 100 ? "bg-success text-white" : "bg-fg text-bg")}>{st.progressPct === 100 ? "✓" : i + 1}</span>
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-[14px] font-semibold text-fg">{st.title}</span>
                          <span className="text-[12px] text-fg-3">{lessonsTr(til, st.lessonsCount)} · {formatSomTr(til, st.priceFrom)}{st.progressPct != null && st.progressPct < 100 ? ` · ${MS.pctDone[til](st.progressPct)}` : ""}</span>
                        </span>
                      </Link>
                    </li>
                  ))}
                </ol>
              </section>
            ))}
          </div>
        )}
        {tab === "bolimlar" &&
          (courses.length === 0 ? (
            <p className="card p-8 text-center text-[14px] text-fg-3">{tr(til, MS.noOpenCourses)}</p>
          ) : (
            <ul className="grid grid-cols-2 gap-3">
              {courses.map((c) => (
                <li key={c.id}>
                  <Link href={`/mentorlik/${c.slug}`} className="card card-hover group flex h-full flex-col overflow-hidden">
                    <div className="relative aspect-video overflow-hidden bg-surface-2">
                      {c.coverUrl ? <SafeImage src={c.coverUrl} alt={c.title} width={480} height={270} className="img-zoom h-full w-full object-cover" /> : <div className="grid h-full w-full place-items-center bg-fg/5"><GraduationCap size={28} className="text-fg-4" /></div>}
                    </div>
                    <div className="flex flex-1 flex-col p-3.5">
                      <span className="text-[11px] font-bold uppercase tracking-wide text-accent-text">{categoryLabelTr(til, c.category)} · {levelLabelTr(til, c.level)}</span>
                      <h3 className="mt-1 line-clamp-2 text-[15px] font-semibold leading-snug text-fg">{c.title}</h3>
                      <p className="mt-auto pt-3 text-[12.5px] text-fg-3">
                        {lessonsTr(til, c.lessonsCount)} · {c.sale ? <><b className="text-accent">{formatSomTr(til, c.sale.price)}</b> <s className="text-fg-4">{formatSomTr(til, c.sale.old)}</s> <span className="font-semibold text-accent">-{c.sale.pct}%</span></> : formatSomTr(til, c.priceFrom)}
                      </p>
                    </div>
                  </Link>
                </li>
              ))}
            </ul>
          ))}
        {tab === "bolimlar" && showcase.length > 0 && (
          <section className="card mt-5 p-4 sm:p-5">
            <h2 className="text-[15px] font-bold text-fg">{tr(til, MS.studentsWork)}</h2>
            <ul className="mt-3 grid gap-3 sm:grid-cols-2">
              {showcase.map((w) => (
                <li key={w.id} className="rounded-[14px] border border-line p-3">
                  <p className="flex items-center gap-2 text-[13px] font-semibold text-fg"><Avatar name={w.student} src={w.avatarUrl} size={22} decorative /> {w.student}{w.grade != null && <span className="ml-auto rounded bg-success-soft px-1.5 py-0.5 text-[11.5px] text-success-text">{w.grade}/100</span>}</p>
                  {w.body && <p className="mt-1.5 line-clamp-4 whitespace-pre-line text-[13.5px] text-fg-2">{w.body}</p>}
                  {w.fileUrl && /\.(?:jpe?g|png|webp|gif)(?:\?|$)/i.test(w.fileUrl) && (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={w.fileUrl} alt="" className="mt-2 max-h-56 w-full rounded-lg object-cover" />
                  )}
                  {w.fileUrl && /\.(?:mp4|webm|mov)(?:\?|$)/i.test(w.fileUrl) && <video src={w.fileUrl} controls controlsList="nodownload noremoteplayback" disablePictureInPicture playsInline className="mt-2 aspect-video w-full rounded-lg bg-black" />}
                </li>
              ))}
            </ul>
          </section>
        )}
        {tab === "konsultatsiya" && (
          <div className="space-y-4">
            {myBooked.length > 0 && (
              <section className="card p-4 sm:p-5">
                <h2 className="text-[15px] font-bold text-fg">{tr(til, MS.myConsults)}</h2>
                <ul className="mt-3 divide-y divide-line">
                  {myBooked.map((b) => (
                    <li key={b.id} className="flex flex-wrap items-center gap-3 py-2.5 text-[14px]">
                      <span className="font-semibold text-fg">{formatDateTime(b.startsAt.getTime())}</span>
                      <span className="text-fg-3">{minutesTr(til, b.durationMin)} · {b.mentor.user.name}{b.bookedBy !== user?.id ? ` ↔ ${b.buyerName}` : ""}</span>
                      <Link href={`/mentorlik/konsultatsiya/${b.id}`} className="ml-auto text-[13px] font-semibold text-accent-text">{tr(til, MS.open)}</Link>
                    </li>
                  ))}
                </ul>
              </section>
            )}
            <section className="card p-4 sm:p-5">
              <h2 className="text-[15px] font-bold text-fg">{tr(til, MS.consultTitle)}</h2>
              <p className="mt-0.5 text-[13px] text-fg-3">{tr(til, MS.consultLead)}</p>
              {slots.length === 0 ? (
                <p className="mt-4 text-[14px] text-fg-3">{tr(til, MS.noSlots)}{canStudio ? tr(til, MS.addSlotsHint) : ""}</p>
              ) : (
                <ul className="mt-3 divide-y divide-line">
                  {slots.map((sl) => (
                    <li key={sl.id} className="flex flex-wrap items-center gap-3 py-3 text-[14px]">
                      <span className="font-semibold text-fg">{formatDateTime(sl.startsAt.getTime())}</span>
                      <span className="text-fg-3">{minutesTr(til, sl.durationMin)}</span>
                      <span className="ml-auto font-semibold tabular-nums text-fg">{formatSomTr(til, sl.priceSom)}</span>
                      {!canStudio && (
                        <BuyButton type="consult" id={sl.id} loggedIn={Boolean(user)} className="btn-accent inline-flex h-9 items-center px-4 text-[13px] font-semibold">
                          {tr(til, MS.book)}
                        </BuyButton>
                      )}
                    </li>
                  ))}
                </ul>
              )}
            </section>
          </div>
        )}
        {tab === "efirlar" && (
          <>
            {view && <LiveBar slug={view.slug} canHost={view.canManage} loggedIn={Boolean(user)} />}
            <EventsList ev={ev} />
            <Recordings items={recs} canManage={Boolean(view?.canManage)} courses={courses.map((c) => ({ id: c.id, title: c.title }))} />
            {past.length > 0 && (
              <section className="card mt-4 p-4 sm:p-5">
                <h2 className="flex items-center gap-2 text-[15px] font-bold text-fg">
                  <RadioTower size={16} className="text-fg-3" /> {tr(til, MS.pastLives)}
                </h2>
                <ul className="mt-3 divide-y divide-line">
                  {past.map((l) => (
                    <li key={l.id} className="flex items-center gap-3 py-2.5">
                      <p className="min-w-0 flex-1 truncate text-[14px] font-semibold text-fg">{l.title}</p>
                      <span className="shrink-0 text-[12px] text-fg-3">{formatDateTime(l.startedAt)} · {minutesTr(til, l.minutes)}{l.peak > 0 ? ` · ${MS.viewers[til](l.peak)}` : ""}</span>
                      {view?.canManage && <DeleteLiveButton id={l.id} title={l.title} />}
                    </li>
                  ))}
                </ul>
              </section>
            )}
          </>
        )}
        {tab === "muhokama" &&
          (view && isMember ? (
            <GroupChat slug={view.slug} membersCount={view.membersCount} kind={view.kind} canManage={view.canManage} />
          ) : (
            <p className="card p-8 text-center text-[14px] text-fg-3">{tr(til, MS.joinToChat)}</p>
          ))}
      </div>
    </div>
  );
}
