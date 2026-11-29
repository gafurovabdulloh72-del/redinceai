import React from "react";
import { Easing, Img, interpolate, useCurrentFrame, useVideoConfig } from "remotion";
import { clamp, rowIn } from "../anim";
import { INTER, OSWALD } from "../fonts";
import type { MediaCard as MediaT, NeonCard as NeonT } from "../types";
import { CardShell, Row, accentText } from "./shell";

/** Rasm/SVG kartasi: agent chizgan grafika yoki obunachi izohi skrinshoti. */
export const MediaCard: React.FC<{ card: MediaT; accentColor: string; media: (s: string) => string; debug?: boolean }> = ({
  card,
  accentColor,
  media,
  debug,
}) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const t = frame / fps - card.start;
  const anim = (n: number) => (debug ? { y: 0, opacity: 1 } : rowIn(t, n));
  const width = Math.min(card.width ?? 700, (card.maxWidth ?? 780) - 56);
  let i = 0;
  return (
    <CardShell start={card.start} end={card.end} top={card.top} x={card.x} maxWidth={card.maxWidth ?? 780} debug={debug} padding="28px 28px 30px">
      {card.kicker ? (
        <Row {...anim(i++)} style={{ fontFamily: INTER, fontWeight: 700, fontSize: 46, lineHeight: 1.14, marginBottom: 16 }}>
          {accentText(card.kicker, card.accent, accentColor)}
        </Row>
      ) : null}
      <Row {...anim(i++)} style={{ width, visibility: debug ? "hidden" : "visible" }}>
        <Img src={media(card.src)} style={{ width: "100%", display: "block", borderRadius: 16 }} />
      </Row>
      {card.note ? (
        <Row {...anim(i++)} style={{ fontFamily: INTER, fontWeight: 500, fontSize: 42, lineHeight: 1.18, marginTop: 16, maxWidth: width }}>
          {accentText(card.note, card.accent, accentColor)}
        </Row>
      ) : null}
    </CardShell>
  );
};

const neonGlow = (c: string) => `0 0 18px ${c}, 0 0 46px ${c}99, 0 4px 26px rgba(0,0,0,0.55)`;

/** NEON PACK (qism): N1 so'z-blur, N3 hisoblagich, N10 yozuv mashinkasi. */
export const NeonCard: React.FC<{ card: NeonT; accentColor: string; debug?: boolean }> = ({ card, accentColor, debug }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const now = frame / fps;
  const t = now - card.start;
  if (card.variant === "N1") {
    const words = card.words ?? [];
    const size = card.size ?? 170;
    return (
      <CardShell start={card.start} end={card.end} top={card.top} x={card.x} maxWidth={card.maxWidth ?? 780} debug={debug} bare>
        <div style={{ display: "flex", flexWrap: "wrap", justifyContent: "center", gap: `0 ${size * 0.22}px`, fontFamily: OSWALD, fontWeight: 650, fontSize: size, lineHeight: 1.04, textTransform: "uppercase" }}>
          {words.map((w, i) => {
            const p = debug ? 1 : interpolate(now - w.at, [0, 0.32], [0, 1], { ...clamp, easing: Easing.out(Easing.cubic) });
            return (
              <span
                key={i}
                style={{
                  color: debug ? undefined : i === words.length - 1 ? accentColor : "#FFFFFF",
                  background: debug ? "#FF00FF" : undefined,
                  opacity: p,
                  filter: debug ? undefined : `blur(${(1 - p) * 14}px)`,
                  transform: `translateY(${(1 - p) * 18}px)`,
                  textShadow: debug ? undefined : "0 6px 30px rgba(0,0,0,0.55)",
                }}
              >
                {w.text}
              </span>
            );
          })}
        </div>
      </CardShell>
    );
  }
  if (card.variant === "N3") {
    const dur = Math.min(1.6, Math.max(0.6, card.end - card.start - 1));
    const p = debug ? 1 : interpolate(t, [0.15, 0.15 + dur], [0, 1], { ...clamp, easing: Easing.out(Easing.cubic) });
    const value = Math.round((card.value ?? 0) * p);
    const hit = t - (0.15 + dur);
    const echo = hit >= 0 && hit < 0.5 && !debug ? interpolate(hit, [0, 0.5], [1, 1.5], clamp) : 0;
    const size = card.size ?? 230;
    const text = `${card.prefix ?? ""}${value.toLocaleString("ru-RU").replace(/,/g, " ")}${card.suffix ?? ""}`;
    return (
      <CardShell start={card.start} end={card.end} top={card.top} x={card.x} maxWidth={card.maxWidth ?? 820} debug={debug} bare>
        <div style={{ position: "relative", fontFamily: OSWALD, fontWeight: 650, fontSize: size, lineHeight: 1, whiteSpace: "nowrap", background: debug ? "#FF00FF" : undefined }}>
          {echo ? (
            <span style={{ position: "absolute", inset: 0, color: accentColor, opacity: (1.5 - echo) * 0.7, transform: `scale(${echo})` }}>{text}</span>
          ) : null}
          <span style={{ position: "relative", color: debug ? undefined : "#FFFFFF", textShadow: debug ? undefined : neonGlow(accentColor) }}>{text}</span>
        </div>
        {card.label ? (
          <div style={{ fontFamily: INTER, fontWeight: 700, fontSize: 46, marginTop: 14, color: debug ? undefined : "#FFFFFF", background: debug ? "#FF00FF" : undefined, textShadow: debug ? undefined : "0 4px 22px rgba(0,0,0,0.6)" }}>
            {card.label}
          </div>
        ) : null}
      </CardShell>
    );
  }
  // N10 — yozuv mashinkasi (oq kartada)
  const full = card.text ?? "";
  const cps = 22;
  const shown = debug ? full.length : Math.max(0, Math.min(full.length, Math.floor((t - 0.25) * cps)));
  const caret = !debug && Math.floor(now * 2.4) % 2 === 0;
  return (
    <CardShell start={card.start} end={card.end} top={card.top} x={card.x} maxWidth={card.maxWidth ?? 780} debug={debug} align="left">
      <div style={{ fontFamily: INTER, fontWeight: 700, fontSize: card.size ?? 54, lineHeight: 1.2, position: "relative" }}>
        <span style={{ visibility: "hidden" }}>{full}</span>
        <span style={{ position: "absolute", inset: 0 }}>
          {full.slice(0, shown)}
          <span style={{ color: accentColor, opacity: caret ? 1 : 0 }}>▍</span>
        </span>
      </div>
    </CardShell>
  );
};
