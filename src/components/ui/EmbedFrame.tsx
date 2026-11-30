"use client";

import { ExternalLink } from "lucide-react";
import type { VideoEmbed } from "@/lib/media/embed";
import { cn } from "@/lib/utils";

/** Tashqi video (YouTube/Vimeo/Instagram/TikTok/Drive/Telegram) iframe'i — tik videoda 9:16, kengda 16:9 */
export function EmbedFrame({ embed, title, className }: { embed: VideoEmbed; title: string; className?: string }) {
  // Telegram katta videoni sayt ichida bermaydi — ostida ilovada ochish tugmasi (telefonda to'g'ridan-to'g'ri Telegram ochiladi)
  if (embed.provider === "telegram" && embed.page) {
    return (
      <div className={cn("flex w-full flex-col items-center gap-3", className)}>
        <div className="aspect-video w-full overflow-hidden bg-black">
          <iframe src={embed.src} title={title} loading="lazy" referrerPolicy="strict-origin-when-cross-origin" className="h-full w-full border-0 bg-white" />
        </div>
        <a href={embed.page} target="_blank" rel="noopener noreferrer" className="press inline-flex h-10 items-center gap-2 rounded-full bg-white px-4 text-[13.5px] font-semibold !text-[#1a1a1c]">
          Telegramda ochish <ExternalLink size={14} />
        </a>
        <p className="px-4 pb-2 text-center text-[11.5px] text-white/60">Telegram katta videolarni boshqa saytlarda ko&apos;rsatmaydi — bu cheklov Telegram tomonida.</p>
      </div>
    );
  }
  return (
    <div className={cn("overflow-hidden bg-black", embed.vertical ? "aspect-[9/16] h-[min(78vh,760px)] max-w-full" : "aspect-video w-full", className)}>
      <iframe
        src={embed.src}
        title={title}
        loading="lazy"
        allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share; fullscreen"
        allowFullScreen
        referrerPolicy="strict-origin-when-cross-origin"
        className="h-full w-full border-0"
      />
    </div>
  );
}
