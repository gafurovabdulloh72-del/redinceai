import React from "react";
import { Easing, Img, interpolate, useCurrentFrame, useVideoConfig } from "remotion";
import { bubbleIn, clamp, exitOut } from "../anim";
import { INTER } from "../fonts";
import type { BrandCard as BrandT } from "../types";

const GOLD = "#D9B36A";

/** To'q brend kartasi: yupqa oltin hoshiya; qatorlar ketma-ket ochiladi. */
export const BrandCard: React.FC<{ card: BrandT; media: (s: string) => string; debug?: boolean }> = ({ card, media, debug }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const now = frame / fps;
  if (now < card.start || now >= card.end) return null;
  const t = now - card.start;
  const a = bubbleIn(t);
  const b = exitOut(card.end - now);
  const gold = card.gold ?? GOLD;
  const width = card.width ?? 440;
  const rows: React.ReactNode[] = [];
  if (card.logo) {
    rows.push(<Img key="logo" src={media(card.logo)} style={{ maxWidth: width - 96, maxHeight: 130, objectFit: "contain" }} />);
  } else if (card.title) {
    const mono = card.title.split(/\s+/).map((w) => w[0]).join("").slice(0, 2).toUpperCase();
    rows.push(
      <div key="title" style={{ display: "flex", alignItems: "center", gap: 18 }}>
        <span style={{ fontFamily: "Georgia, 'Times New Roman', serif", fontSize: 76, lineHeight: 1, color: gold, letterSpacing: "-0.06em" }}>{mono}</span>
        <span style={{ width: 2, height: 66, background: `${gold}99` }} />
        <span style={{ textAlign: "center" }}>
          <span style={{ display: "block", fontFamily: "Georgia, 'Times New Roman', serif", fontSize: 44, letterSpacing: "0.06em", color: "#F4E7C8" }}>{card.title.toUpperCase()}</span>
          {card.subtitle ? (
            <span style={{ display: "block", fontFamily: INTER, fontWeight: 500, fontSize: 19, letterSpacing: "0.42em", color: gold, marginTop: 6 }}>{card.subtitle.toUpperCase()}</span>
          ) : null}
        </span>
      </div>,
    );
  }
  if (card.label) {
    rows.push(
      <div key="label" style={{ width: "100%" }}>
        <div style={{ width: 150, height: 1.5, background: `${gold}88`, margin: "0 auto 22px" }} />
        <div style={{ fontFamily: INTER, fontWeight: 500, fontSize: 21, letterSpacing: "0.3em", color: "#D8D2C4" }}>{card.label.toUpperCase()}</div>
      </div>,
    );
  }
  if (card.phone) {
    const m = /^(\+\d{1,3})\s*(.*)$/.exec(card.phone);
    rows.push(
      <div key="phone" style={{ fontFamily: INTER, fontWeight: 700, fontSize: 40, letterSpacing: "0.01em", color: "#FFFFFF", whiteSpace: "nowrap" }}>
        {m ? (
          <>
            <span style={{ color: gold }}>{m[1]}</span> {m[2]}
          </>
        ) : (
          card.phone
        )}
      </div>,
    );
  }
  if (card.handle) {
    rows.push(
      <div key="handle" style={{ display: "flex", alignItems: "center", gap: 12, fontFamily: INTER, fontWeight: 500, fontSize: 27, color: "#ECE6D8" }}>
        <svg width="30" height="30" viewBox="0 0 24 24" fill="none" stroke={gold} strokeWidth="2">
          <rect x="3" y="3" width="18" height="18" rx="5" />
          <circle cx="12" cy="12" r="4.2" />
          <circle cx="17.3" cy="6.7" r="1" fill={gold} stroke="none" />
        </svg>
        {card.handle}
      </div>,
    );
  }
  if (card.city) {
    rows.push(
      <div key="city" style={{ fontFamily: INTER, fontWeight: 500, fontSize: 17, letterSpacing: "0.34em", color: `${gold}CC` }}>
        — {card.city.toUpperCase()} —
      </div>,
    );
  }
  return (
    <div
      style={{
        position: "absolute",
        top: card.top,
        left: card.x ?? 540,
        width,
        boxSizing: "border-box",
        transform: `translateX(-50%) translateY(${debug ? 0 : b.y}px) scale(${debug ? 1 : a.scale * b.scale})`,
        opacity: debug ? 1 : Math.min(a.opacity, b.opacity),
        background: debug ? "#FF00FF" : "#0B0B0C",
        border: debug ? "none" : `2px solid ${gold}`,
        borderRadius: 14,
        boxShadow: debug ? "none" : "0 22px 60px rgba(0,0,0,0.45)",
        padding: "44px 40px 40px",
        display: "flex",
        flexDirection: "column",
        alignItems: "center",
        gap: 26,
        textAlign: "center",
      }}
    >
      {rows.map((r, i) => {
        // Har qator 0.32 s oralatib ochiladi (logo → yozuv → telefon → Instagram)
        const p = debug ? 1 : interpolate(t - 0.3 - i * 0.32, [0, 0.4], [0, 1], { ...clamp, easing: Easing.out(Easing.cubic) });
        return (
          <div key={i} style={{ opacity: p, transform: `translateY(${(1 - p) * 10}px)`, visibility: debug ? "hidden" : "visible", display: "flex", justifyContent: "center", width: "100%" }}>
            {r}
          </div>
        );
      })}
    </div>
  );
};
