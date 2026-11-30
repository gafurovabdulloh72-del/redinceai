"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { ArrowUpRight, Check, GraduationCap, Link2, Play, VolumeX } from "lucide-react";
import { useDataSaver } from "@/components/motion/useDataSaver";
import { prefersReducedMotion } from "@/components/motion/haptics";
import { useToast } from "@/components/ui/toast";
import { SafeImage } from "@/components/specialists/SafeImage";
import { useLocale } from "@/components/i18n/LocaleProvider";
import { tr } from "@/lib/i18n";
import { MS, formatDurationTr } from "@/lib/i18n/dict/mentorship";

export type PreviewVideo = { lessonId: string; title: string; url: string; durationMin: number };

/**
 * Kurs sahifasi hero (Udemy «Preview this course»): muqova ustida «Kursni ko'rib chiqish» tugmasi — bosilganda
 * birinchi bepul namuna darsining videosi shu yerning o'zida o'ynaydi (sahifa almashmaydi), ostida darsga havola.
 * Namuna video bo'lmasa — oddiy muqova.
 */
export function CoursePreview({ coverUrl, title, preview }: { coverUrl: string | null; title: string; preview: PreviewVideo | null }) {
  const [playing, setPlaying] = useState(false);
  const [copied, setCopied] = useState(false);
  const { toast } = useToast();
  const til = useLocale();
  const saver = useDataSaver();
  // Ovozsiz avto-ko'rinish (Udemy/Skillshare odati): faqat klientda, «Ma'lumot tejash» va kamaytirilgan harakatda O'CHIQ.
  // Video manzili faqat blok ekranda ko'ringanda beriladi — sahifa ochilishi bilan trafik sarflanmaydi.
  const [autoOk, setAutoOk] = useState(false);
  const [visible, setVisible] = useState(false);
  const [autoFailed, setAutoFailed] = useState(false);
  const boxRef = useRef<HTMLDivElement>(null);
  const vidRef = useRef<HTMLVideoElement>(null);

  useEffect(() => {
    setAutoOk(Boolean(preview) && !saver && !prefersReducedMotion());
  }, [preview, saver]);

  useEffect(() => {
    const el = boxRef.current;
    if (!autoOk || !el || typeof IntersectionObserver === "undefined") return;
    const io = new IntersectionObserver(([e]) => setVisible(e.isIntersecting && e.intersectionRatio >= 0.5), { threshold: [0, 0.5, 1] });
    io.observe(el);
    return () => io.disconnect();
  }, [autoOk]);

  // Ko'rinsa — o'ynaydi, ko'rinmasa — pauza (ovoz yoqilmagan bo'lsa)
  useEffect(() => {
    const v = vidRef.current;
    if (!v || playing) return;
    if (visible) {
      v.muted = true; // brauzerlar faqat ovozsiz videoni o'zi boshlashga ruxsat beradi
      // AbortError (tez pauza) — oddiy holat; faqat brauzer ruxsat bermasa muqovaga qaytamiz
      v.play().catch((e: unknown) => {
        if (e instanceof DOMException && e.name === "NotAllowedError") setAutoFailed(true);
      });
    }
    else v.pause();
  }, [visible, playing]);

  /** Ovozni yoqish: shu videoning o'zi davom etadi (boshidan emas), boshqaruv paneli chiqadi */
  const unmute = () => {
    const v = vidRef.current;
    if (v) {
      v.muted = false;
      v.play().catch(() => undefined);
    }
    setPlaying(true);
  };

  const showInline = autoOk && !autoFailed && Boolean(preview);

  if (playing && preview && !showInline) {
    return (
      <div className="card overflow-hidden">
        <div className="relative aspect-video bg-black">
          {/* eslint-disable-next-line jsx-a11y/media-has-caption */}
          <video src={preview.url} controls autoPlay playsInline controlsList="nodownload" className="h-full w-full bg-black" />
        </div>
        <div className="flex items-center justify-between gap-3 px-4 py-2.5 text-[13px]">
          <span className="min-w-0 truncate text-fg-2">
            <span className="font-semibold text-fg">{tr(til, MS.freeSample)}</span> {preview.title}
          </span>
          <span className="flex shrink-0 items-center gap-2.5">
            {/* Kamchilik #30: bepul namunani alohida havola bilan ulashish (marketing) */}
            <button
              type="button"
              onClick={() => {
                const url = `${window.location.origin}/mentorlik/dars/${preview.lessonId}`;
                navigator.clipboard
                  .writeText(url)
                  .then(() => {
                    setCopied(true);
                    toast(tr(til, MS.sampleCopied), "success");
                    window.setTimeout(() => setCopied(false), 1800);
                  })
                  .catch(() => toast(url, "info"));
              }}
              className="inline-flex items-center gap-1 font-semibold text-fg-3 transition hover:text-fg"
              title={tr(til, MS.copySample)}
            >
              {copied ? <Check size={13} className="text-success-text" /> : <Link2 size={13} />} {tr(til, MS.share)}
            </button>
            <Link href={`/mentorlik/dars/${preview.lessonId}`} className="inline-flex items-center gap-1 font-semibold text-fg underline-offset-2 hover:underline">
              {tr(til, MS.goToLesson)} <ArrowUpRight size={13} />
            </Link>
          </span>
        </div>
      </div>
    );
  }

  if (showInline && preview) {
    return (
      <div ref={boxRef} className="card overflow-hidden">
        <div className="relative aspect-video bg-black">
          {/* eslint-disable-next-line jsx-a11y/media-has-caption */}
          <video
            ref={vidRef}
            src={visible || playing ? preview.url : undefined}
            poster={coverUrl ?? undefined}
            muted={!playing}
            loop={!playing}
            playsInline
            preload="none"
            controls={playing}
            controlsList="nodownload"
            onError={() => !playing && setAutoFailed(true)}
            className="h-full w-full bg-black object-contain"
          />
          {!playing && (
            <>
              <button type="button" onClick={unmute} aria-label={`${tr(til, MS.previewCourse)} — ${preview.title}`} className="absolute inset-0 bg-gradient-to-t from-black/45 via-transparent to-transparent" />
              <span className="pointer-events-none absolute bottom-3 left-3 max-w-[calc(100%-10.5rem)] truncate rounded-full bg-black/55 px-3 py-1 text-[12.5px] font-semibold text-white backdrop-blur-sm">
                {tr(til, MS.freeSample)} {preview.title}
              </span>
              <button type="button" onClick={unmute} className="press absolute bottom-3 right-3 inline-flex h-9 items-center gap-1.5 rounded-full bg-white px-3 text-[13px] font-semibold text-black">
                <VolumeX size={15} aria-hidden /> {til === "ru" ? "Включить звук" : "Ovozni yoqish"}
              </button>
            </>
          )}
        </div>
        {playing && (
          <div className="flex items-center justify-end gap-3 px-4 py-2.5 text-[13px]">
            <Link href={`/mentorlik/dars/${preview.lessonId}`} className="inline-flex items-center gap-1 font-semibold text-fg underline-offset-2 hover:underline">
              {tr(til, MS.goToLesson)} <ArrowUpRight size={13} />
            </Link>
          </div>
        )}
      </div>
    );
  }

  return (
    <div ref={boxRef} className="card overflow-hidden">
      <div className="relative aspect-video bg-surface-2">
        {coverUrl ? (
          <SafeImage optimize={720} src={coverUrl} alt={title} width={900} height={506} className="h-full w-full object-cover" />
        ) : (
          <div className="flex h-full w-full items-center justify-center bg-fg/5">
            <GraduationCap size={40} className="text-fg-4" />
          </div>
        )}
        {preview && (
          <button type="button" onClick={() => setPlaying(true)} aria-label={`${tr(til, MS.previewCourse)} — ${preview.title}`} className="group absolute inset-0 flex flex-col items-center justify-center gap-2.5 bg-black/30 text-white transition hover:bg-black/40">
            <span className="grid h-16 w-16 place-items-center rounded-full bg-white text-black shadow-lg transition group-hover:scale-105 group-active:scale-95">
              <Play size={26} className="ml-1 fill-current" />
            </span>
            <span className="rounded-full bg-black/55 px-3 py-1 text-[13px] font-semibold backdrop-blur-sm">
              {tr(til, MS.previewCourse)}{preview.durationMin > 0 ? ` · ${formatDurationTr(til, preview.durationMin)}` : ""}
            </span>
          </button>
        )}
      </div>
    </div>
  );
}
