"use client";

import type { VideoEmbed } from "@/lib/media/embed";
import { cn } from "@/lib/utils";

/** Tashqi video (YouTube/Vimeo/Instagram/TikTok/Drive/Telegram) iframe'i — tik videoda 9:16, kengda 16:9 */
export function EmbedFrame({ embed, title, className }: { embed: VideoEmbed; title: string; className?: string }) {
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
