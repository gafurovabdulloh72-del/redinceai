import React from "react";
import { interpolate, useCurrentFrame, useVideoConfig } from "remotion";
import { clamp } from "../anim";
import { INTER } from "../fonts";
import type { Captions } from "../types";

const DARK = "#0E0F11";

/**
 * KARAOKE subtitr (VITRINA uslubi): kartasiz, qalin, zich harflar; ibora joyi oldindan
 * band qilinadi (so'zlar sakramaydi), keyingi so'z kulrang bo'lib ko'rinadi, aytilganda qorayadi.
 */
export const CaptionsLayer: React.FC<{ captions: Captions; debug?: boolean; only?: number }> = ({ captions, debug, only }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const now = frame / fps;
  const size = captions.size ?? 92;
  const idx = captions.phrases.findIndex((p, i) => (debug ? i === only : now >= p.start && now < p.end));
  if (idx < 0) return null;
  const phrase = captions.phrases[idx];
  const color = phrase.color ?? captions.color ?? DARK;
  const fadeIn = debug ? 1 : interpolate(now - phrase.start, [0, 0.08], [0, 1], clamp);
  const fadeOut = debug ? 1 : interpolate(phrase.end - now, [0, 0.08], [0, 1], clamp);
  return (
    <div
      style={{
        position: "absolute",
        top: captions.top ?? 1210,
        left: 540,
        transform: "translateX(-50%)",
        width: "max-content",
        maxWidth: captions.maxWidth ?? 860,
        fontFamily: INTER,
        fontWeight: 800,
        fontSize: size,
        lineHeight: 1.04,
        letterSpacing: "-0.04em",
        color,
        textAlign: "left",
        opacity: Math.min(fadeIn, fadeOut),
        background: debug ? "#FF00FF" : undefined,
      }}
    >
      {phrase.words.map((w, i) => {
        const pre = interpolate(now - (w.at - 0.22), [0, 0.1], [0, 0.34], clamp); // kulrang "oldindan ko'rinish"
        const on = interpolate(now - w.at, [0, 0.07], [0, 1], clamp);
        const opacity = debug ? 1 : i === 0 ? Math.max(on, 0.34) : pre + (1 - pre) * on;
        return (
          <React.Fragment key={i}>
            <span style={{ opacity, color: debug ? "#FF00FF" : undefined }}>{w.t}</span>
            {i < phrase.words.length - 1 ? " " : null}
          </React.Fragment>
        );
      })}
    </div>
  );
};
