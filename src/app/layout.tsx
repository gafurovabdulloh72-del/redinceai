import type { Metadata, Viewport } from "next";
import { Suspense } from "react";
import { ToastProvider } from "@/components/ui/toast";
import { ConfirmProvider } from "@/components/ui/ConfirmDialog";
import { NavigationProgress } from "@/components/motion/NavigationProgress";
import { CommandPalette } from "@/components/search/CommandPalette";
import localFont from "next/font/local";
import { cookies, headers } from "next/headers";
import "./globals.css";
import { Navbar } from "@/components/layout/Navbar";
import { Footer } from "@/components/layout/Footer";
import { FooterGate } from "@/components/layout/FooterGate";
import { Backdrop } from "@/components/layout/Backdrop";
import { BackToTop } from "@/components/layout/BackToTop";
import { NetworkBanner } from "@/components/layout/NetworkBanner";
import { Shortcuts } from "@/components/layout/Shortcuts";
import { ServiceWorkerRegister } from "@/components/layout/ServiceWorkerRegister";
import { AppearanceSync } from "@/components/layout/Appearance";
import { THEME_INIT_SCRIPT, ThemeToggle } from "@/components/layout/ThemeToggle";
import { LocaleProvider } from "@/components/i18n/LocaleProvider";
import { CallCenter } from "@/components/call/CallCenter";
import { TgAppBridge } from "@/components/tg/TgAppBridge";
import { ConsoleGreeting } from "@/components/security/ConsoleGreeting";
import { SiteBanner } from "@/components/system/SiteBanner";
import { ClientErrorReporter } from "@/components/system/ClientErrorReporter";
import { getCurrentUser } from "@/lib/auth";
import { getDisplayLocale, getLocale } from "@/lib/i18n/server";
import { DISPLAY_LANG, tr } from "@/lib/i18n";
import { DisplayLocaleProvider } from "@/components/i18n/DisplayLocale";
import { LocaleSwitch } from "@/components/i18n/LocaleSwitch";
import { SHELL } from "@/lib/i18n/dict/shell";
import { SITE } from "@/lib/constants";
import { SITE_URL } from "@/lib/site-url";
import { telegramBotUsername } from "@/lib/telegram";

import { jsonLdHtml } from "@/lib/seo/json-ld";
// Brend shrifti (faqat logotip so'z belgisi): Space Grotesk 300–700 (lotin to'plami, subset)
const spaceGrotesk = localFont({
  src: "../fonts/SpaceGrotesk.woff2",
  variable: "--font-space",
  weight: "300 700",
  display: "swap",
});
const manrope = localFont({
  src: "../fonts/Manrope.woff2",
  variable: "--font-manrope",
  weight: "200 800",
  display: "swap",
});
const instrument = localFont({
  src: [
    { path: "../fonts/InstrumentSerif-Regular.woff2", weight: "400", style: "normal" },
    { path: "../fonts/InstrumentSerif-Italic.woff2", weight: "400", style: "italic" },
  ],
  variable: "--font-instrument",
  display: "swap",
});

const TITLE = `${SITE.name} — ${SITE.tagline}`;

export const metadata: Metadata = {
  metadataBase: new URL(SITE_URL),
  // iOS Safari raqam/sana/manzilni o'zi havolaga aylantirmasin: u DOM'ni React jonlantirishidan OLDIN o'zgartiradi va
  // «server matni mos emas» (React #418) beradi — admin sahifasida (karta/telefon raqamlari, summalar) iOS'dan shu xato kelgan
  formatDetection: { telephone: false, date: false, address: false, email: false },
  title: {
    default: TITLE,
    template: `%s · ${SITE.name}`,
  },
  description: SITE.description,
  applicationName: SITE.name,
  keywords: ["videograf", "montajor", "dizayner", "O'zbekiston", "Toshkent", "Samarqand", "freelancer", "video montaj"],
  openGraph: {
    title: TITLE,
    description: SITE.description,
    type: "website",
    locale: "uz_UZ",
    siteName: SITE.name,
    images: [{ url: "/opengraph-image", width: 1200, height: 630, alt: TITLE }],
  },
  twitter: {
    card: "summary_large_image",
    title: TITLE,
    description: SITE.description,
    images: ["/opengraph-image"],
  },
  icons: { icon: "/icon.svg", apple: "/icons/apple-touch-icon.png" },
  /*
   * Qidiruv tizimlariga egalikni tasdiqlash (Google Search Console / Yandex Webmaster).
   * Domen DNS'iga kira olmaganda (masalan *.vercel.app) yagona qulay usul — meta teg.
   * Env'siz hech narsa chizilmaydi: `GOOGLE_SITE_VERIFICATION` / `YANDEX_VERIFICATION`.
   */
  verification: {
    ...(process.env.GOOGLE_SITE_VERIFICATION ? { google: process.env.GOOGLE_SITE_VERIFICATION } : {}),
    ...(process.env.YANDEX_VERIFICATION ? { yandex: process.env.YANDEX_VERIFICATION } : {}),
  },
  // RSS lentalar — brauzer va lenta o'quvchilar (Feedly, Telegram RSS bot) avtomatik topadi
  alternates: {
    types: {
      "application/rss+xml": [
        { url: "/vakansiyalar/feed.xml", title: "Kasb Egalari — vakansiyalar" },
        { url: "/mentorlik/feed.xml", title: "Kasb Egalari — mentorlik kurslari" },
        { url: "/blog/feed.xml", title: "Kasb Egalari — blog" },
      ],
    },
  },
};

const TG_RECEIVER_STUB =
  "(function(){try{var w=window,q=w.__tgq=w.__tgq||[];var r=function(t,d){if(q.length<50)q.push([t,d])};" +
  "w.Telegram=w.Telegram||{};w.Telegram.WebView=w.Telegram.WebView||{};if(!w.Telegram.WebView.receiveEvent)w.Telegram.WebView.receiveEvent=r;" +
  "w.TelegramGameProxy=w.TelegramGameProxy||{};if(!w.TelegramGameProxy.receiveEvent)w.TelegramGameProxy.receiveEvent=r;" +
  "if(!w.TelegramGameProxy_receiveEvent)w.TelegramGameProxy_receiveEvent=r}catch(e){}})()";

/** Organization + WebSite (SearchAction) strukturaviy ma'lumoti — qidiruv tizimlari uchun ("<" ekranlanadi) */
const ORG_JSONLD = jsonLdHtml([
  {
    "@context": "https://schema.org",
    "@type": "Organization",
    name: SITE.name,
    url: SITE_URL,
    logo: `${SITE_URL}/icons/icon-512.png`,
  },
  {
    "@context": "https://schema.org",
    "@type": "WebSite",
    name: SITE.name,
    url: SITE_URL,
    potentialAction: {
      "@type": "SearchAction",
      target: `${SITE_URL}/qidiruv?q={search_term_string}`,
      "query-input": "required name=search_term_string",
    },
  },
]);

/** Brauzer manzil paneli rangi — globals.css --bg bilan bir xil (yorug' #fafaf8, qorong'u #0c0c0d); qo'lda tanlangan rejimda AppearanceSync yangilaydi */
export const viewport: Viewport = {
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#fafaf8" },
    { media: "(prefers-color-scheme: dark)", color: "#0c0c0d" },
  ],
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  // Android Chrome: klaviatura ochilganda layout viewport kichraysin — `100dvh`/`fixed` chat yozish maydoni klaviatura ustida qoladi
  interactiveWidget: "resizes-content",
};

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  // Nonce asosidagi CSP (src/middleware.ts): tema skripti faqat shu so'rovning nonce'i bilan ishlaydi
  const nonce = (await headers()).get("x-nonce") ?? undefined;
  // Til — "til" cookie'sidan (standart: uz). Almashtirish /api/til orqali, sahifa router.refresh() bilan yangilanadi.
  const display = await getDisplayLocale();
  const locale = await getLocale();
  const currentUser = await getCurrentUser();
  // Telegram Mini App ichida (/tg darvozasi cookie qo'yadi): footer yashirin, qobiq ilova kabi
  const tgApp = (await cookies()).get("tgapp")?.value === "1";
  return (
    <html lang={DISPLAY_LANG[display]} data-display={display} data-tg-app={tgApp ? "" : undefined} data-tg-bot={telegramBotUsername() ?? undefined} suppressHydrationWarning className={`${spaceGrotesk.variable} ${manrope.variable} ${instrument.variable}`}>
      <head>
        {/* suppressHydrationWarning: brauzer ishlatilgan nonce atributini yashiradi ("" qaytaradi) — React bilan solishtirilmasin */}
        <script nonce={nonce} suppressHydrationWarning dangerouslySetInnerHTML={{ __html: THEME_INIT_SCRIPT }} />
        {/* Telegram ilovasi (iOS) Mini App ochilishi bilan, React jonlanmasdan oldin `TelegramGameProxy.receiveEvent`ni
            chaqiradi — qabul qiluvchi yo'q bo'lsa xato. Bu vaqtinchalik qabul qiluvchilar hodisalarni navbatga yig'adi,
            `TgAppBridge` ulanganda ularni o'qiydi. Oddiy brauzerda hech narsa qilmaydi. */}
        <script nonce={nonce} suppressHydrationWarning dangerouslySetInnerHTML={{ __html: TG_RECEIVER_STUB }} />
      </head>
      {/* suppressHydrationWarning: brauzer kengaytmalari (Grammarly, ColorZilla, parol menejerlari) <body>ga o'z atributlarini
          (data-gr-ext-installed, cz-shortcut-listen …) React yuklanishidan OLDIN qo'shadi — «attributes didn't match» ogohlantirishi
          bizning koddan emas. Faqat body'ning O'Z atributlari solishtirilmaydi, ichidagi daraxt odatdagidek tekshiriladi. */}
      <body className="min-h-dvh" suppressHydrationWarning>
        {/* O'tish havolasi (a11y): klaviatura foydalanuvchisi navbarni chetlab asosiy kontentga o'tadi (main tabIndex=-1 — Safari/Firefox'da ham fokus o'tadi) */}
        <a
          href="#asosiy"
          className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-[170] focus:inline-flex focus:h-11 focus:items-center focus:rounded-full focus:bg-ink focus:px-5 focus:text-[14px] focus:font-semibold focus:text-ink-fg focus:outline-none focus:ring-2 focus:ring-accent focus:ring-offset-2 focus:ring-offset-bg"
        >
          {tr(locale, SHELL.skipToContent)}
        </a>
        <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: ORG_JSONLD }} />
        <LocaleProvider locale={locale}>
         <DisplayLocaleProvider value={display}>
          {/* Doimiy til + yorug'lik (tema) boshqaruvi — o'ng tepada bitta kapsulada (desktop; telefonda Profil → Menyu) */}
          <div className="shell-capsule fixed right-4 top-3 z-[115] hidden items-center gap-0.5 md:flex print:hidden">
            <LocaleSwitch className="[&>button]:!border-transparent [&>button]:!bg-transparent [&>button]:!shadow-none" />
            <ThemeToggle />
          </div>
          <ToastProvider>
            <ConfirmProvider>
              <Backdrop />
              <Navbar />
              {/* Ijtimoiy qobiq: md+ da chap yon panel (76px, xl: 244px) — kontent o'ngga suriladi; telefonda yuqori panel + pastki tab-bar.
                  ≥1920px: kontent 1600px bilan cheklanadi va markazda turadi */}
              <div className="app-shell md:pl-[72px] xl:pl-[232px]">
                <main id="asosiy" tabIndex={-1} className="pt-[calc(3.5rem+env(safe-area-inset-top)+0.75rem)] pb-[calc(3.75rem+env(safe-area-inset-bottom)+1rem)] outline-none md:pb-12 md:pt-8 min-[1920px]:mx-auto min-[1920px]:max-w-[100rem]">
                  {/* Sayt e'loni / texnik ishlar chizig'i (admin → Tizim): oqim ichida, navbarni yopmaydi */}
                  <SiteBanner />
                  {children}
                </main>
                <FooterGate guest={!currentUser}>
                  <Footer />
                </FooterGate>
              </div>
              <BackToTop />
              {/* Harakat/qobiq qatlami: progress chizig'i, ⌘K paleti, qisqartmalar, tarmoq banneri, tema sinxroni, SW — server DOM'iga tegmaydi */}
              <Suspense fallback={null}>
                <NavigationProgress />
              </Suspense>
              <CommandPalette />
              <Shortcuts />
              <NetworkBanner />
              <AppearanceSync />
              <ConsoleGreeting />
              {/* Brauzer xatolari → admin «Xatolar» jurnali (POST /api/xato) */}
              <ClientErrorReporter />
              <ServiceWorkerRegister />
              {/* Global qo'ng'iroq markazi (Telegram uslubi): kiruvchi/chiquvchi ekran + jiringlash — faqat kirgan foydalanuvchiga */}
              <CallCenter enabled={!!currentUser} />
              {/* Telegram Mini App ichida: orqaga tugmasi, tema ranglari, surib yopishni o'chirish */}
              {tgApp && <TgAppBridge />}
            </ConfirmProvider>
          </ToastProvider>
         </DisplayLocaleProvider>
        </LocaleProvider>
      </body>
    </html>
  );
}
