import React from "react";
import { Img, interpolate, useCurrentFrame, useVideoConfig } from "remotion";
import { clamp, pop, rowIn } from "../anim";
import { INTER } from "../fonts";
import type { Brand, CtaCard as CtaT } from "../types";
import { CardShell, Row } from "./shell";

const GREEN = "#1FAE55";

/** Seriyada doim bir xil CTA: avatar + brend + «Obuna bo'lish» → «Obuna bo'ldingiz» + yurak. */
export const CtaCard: React.FC<{ card: CtaT; brand?: Brand; media: (s: string) => string; debug?: boolean }> = ({ card, brand, media, debug }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const now = frame / fps;
  const t = now - card.start;
  const subAt = card.subscribeAt ?? Number.POSITIVE_INFINITY;
  const likeAt = card.likeAt ?? Number.POSITIVE_INFINITY;
  const subscribed = now >= subAt;
  const liked = now >= likeAt;
  const subMix = interpolate(now - subAt, [0, 0.2], [0, 1], clamp);
  const anim = (n: number) => (debug ? { y: 0, opacity: 1 } : rowIn(t, n));
  const hide = debug ? { visibility: "hidden" as const } : {};
  return (
    <CardShell start={card.start} end={card.end} top={card.top} x={card.x} maxWidth={card.maxWidth ?? 800} debug={debug} padding="32px 36px 34px" align="left">
      <Row {...anim(0)} style={{ display: "flex", alignItems: "center", gap: 24, width: 700 }}>
        <div
          style={{
            width: 128,
            height: 128,
            borderRadius: "50%",
            overflow: "hidden",
            flex: "none",
            background: "#E7E9EC",
            boxShadow: "0 0 0 4px #FFFFFF, 0 0 0 7px rgba(20,24,29,0.10)",
            ...hide,
          }}
        >
          {brand?.avatar ? <Img src={media(brand.avatar)} style={{ width: "100%", height: "100%", objectFit: "cover" }} /> : null}
        </div>
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ fontFamily: INTER, fontWeight: 800, fontSize: 48, lineHeight: 1.1, letterSpacing: "-0.015em", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
            {brand?.name ?? "Brend"}
          </div>
          {brand?.handle ? (
            <div style={{ fontFamily: INTER, fontWeight: 500, fontSize: 36, marginTop: 6, opacity: 0.58 }}>{brand.handle}</div>
          ) : null}
        </div>
        <svg width="76" height="76" viewBox="0 0 24 24" style={{ flex: "none", transform: `scale(${pop(now - likeAt)})`, ...hide }}>
          <path
            d="M12 21.35l-1.45-1.32C5.4 15.36 2 12.28 2 8.5 2 5.42 4.42 3 7.5 3c1.74 0 3.41.81 4.5 2.09C13.09 3.81 14.76 3 16.5 3 19.58 3 22 5.42 22 8.5c0 3.78-3.4 6.86-8.55 11.54L12 21.35z"
            fill={liked ? "#E8112D" : "none"}
            stroke={liked ? "#E8112D" : "#9AA0A8"}
            strokeWidth="1.8"
            strokeLinejoin="round"
          />
        </svg>
      </Row>
      <Row {...anim(1)} style={{ width: 700, marginTop: 26 }}>
        <div
          style={{
            height: 96,
            borderRadius: 22,
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            gap: 14,
            fontFamily: INTER,
            fontWeight: 800,
            fontSize: 44,
            letterSpacing: "-0.01em",
            color: debug ? undefined : subscribed ? "#14181D" : "#FFFFFF",
            background: debug ? undefined : subscribed ? `rgba(20,24,29,${0.08 * subMix})` : GREEN,
            border: subscribed && !debug ? "2px solid rgba(20,24,29,0.12)" : "2px solid transparent",
            boxSizing: "border-box",
            transform: `scale(${pop(now - subAt)})`,
          }}
        >
          {subscribed ? (
            <>
              <svg width="40" height="40" viewBox="0 0 24 24" style={hide}>
                <path d="M4.5 12.5l5 5 10-11" fill="none" stroke={GREEN} strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
              {card.subscribedText ?? "Obuna bo'ldingiz"}
            </>
          ) : (
            (card.subscribeText ?? "Obuna bo'lish")
          )}
        </div>
      </Row>
      {(card.phones ?? []).length ? (
        <Row {...anim(2)} style={{ width: 700, marginTop: 20, fontFamily: INTER, fontWeight: 700, fontSize: 42, textAlign: "center" }}>
          {(card.phones ?? []).map((p, i) => (
            <div key={i} style={{ marginTop: i ? 6 : 0 }}>
              {p}
            </div>
          ))}
        </Row>
      ) : null}
    </CardShell>
  );
};
