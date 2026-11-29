import React from "react";
import { measureText } from "@remotion/layout-utils";
import { useCurrentFrame, useVideoConfig } from "remotion";
import { rowIn } from "../anim";
import { INTER } from "../fonts";
import type { ActCard as ActCardT } from "../types";
import { CARD_MAX, CardShell, Row, accentText } from "./shell";

const BIG_MAX = 150;
const BIG_MIN = 100;

/** KATTA SO'Z o'lchami: karta ichiga sig'adigan eng katta 100–150 px. */
function fitBig(text: string, inner: number): number {
  let widest = 0;
  try {
    // Eng uzun so'z bitta qatorga sig'ishi shart; butun matn sig'masa ikki qatorga o'tadi.
    const whole = measureText({ text, fontFamily: "Inter", fontSize: BIG_MAX, fontWeight: "900", letterSpacing: "-0.02em" }).width;
    if (whole <= inner) return BIG_MAX;
    const sized = (whole > 0 ? (inner / whole) * BIG_MAX : BIG_MAX);
    if (sized >= BIG_MIN) return Math.floor(sized);
    for (const w of text.split(/\s+/)) {
      const m = measureText({ text: w, fontFamily: "Inter", fontSize: BIG_MIN, fontWeight: "900", letterSpacing: "-0.02em" }).width;
      widest = Math.max(widest, m);
    }
  } catch {
    return 120;
  }
  // Bitta so'z 100 px da ham sig'masa — kichraytiramiz (kesilmasin).
  return widest > inner ? Math.floor((inner / widest) * BIG_MIN) : BIG_MIN;
}

export const ActCard: React.FC<{ card: ActCardT; accentColor: string; debug?: boolean }> = ({ card, accentColor, debug }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const t = frame / fps - card.start;
  const maxWidth = card.maxWidth ?? CARD_MAX;
  const inner = maxWidth - 112;
  const upper = card.bigUpper !== false;
  const bigText = card.big ? (upper ? card.big.toLocaleUpperCase("uz") : card.big) : "";
  const bigSize = bigText ? fitBig(bigText, inner) : 0;
  const accent = upper ? (card.accent ?? []).flatMap((a) => [a, a.toLocaleUpperCase("uz")]) : card.accent;
  let i = 0;
  const anim = (n: number) => (debug ? { y: 0, opacity: 1 } : rowIn(t, n));
  return (
    <CardShell start={card.start} end={card.end} top={card.top} x={card.x} maxWidth={maxWidth} debug={debug} align={card.align}>
      {card.kicker ? (
        <Row {...anim(i++)} style={{ fontFamily: INTER, fontWeight: 700, fontSize: 50, lineHeight: 1.14, letterSpacing: "-0.01em" }}>
          {accentText(card.kicker, card.accent, accentColor)}
        </Row>
      ) : null}
      {bigText ? (
        <Row
          {...anim(i++)}
          style={{
            fontFamily: INTER,
            fontWeight: 900,
            fontSize: bigSize,
            lineHeight: 1.0,
            letterSpacing: "-0.02em",
            marginTop: card.kicker ? 10 : 0,
            textWrap: "balance" as never,
          }}
        >
          {accentText(bigText, accent, accentColor)}
        </Row>
      ) : null}
      {card.note ? (
        <Row
          {...anim(i++)}
          style={{ fontFamily: INTER, fontWeight: 500, fontSize: 46, lineHeight: 1.18, marginTop: card.big || card.kicker ? 14 : 0, textWrap: "balance" as never }}
        >
          {accentText(card.note, card.accent, accentColor)}
        </Row>
      ) : null}
    </CardShell>
  );
};
