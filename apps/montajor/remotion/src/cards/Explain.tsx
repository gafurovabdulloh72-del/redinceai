import React from "react";
import { Easing, interpolate, useCurrentFrame, useVideoConfig } from "remotion";
import { clamp, rowIn } from "../anim";
import { INTER } from "../fonts";
import { INK, type FormulaCard as FormulaT, type StepsCard as StepsT } from "../types";
import { CARD_MAX, CardShell, Row } from "./shell";

/** Formula kartasi: aytilayotgan qism qizil yonadi. */
export const FormulaCard: React.FC<{ card: FormulaT; accentColor: string; debug?: boolean }> = ({ card, accentColor, debug }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const now = frame / fps;
  const t = now - card.start;
  const timed = card.parts.map((p, i) => ({ i, at: p.at })).filter((p) => typeof p.at === "number") as { i: number; at: number }[];
  let active = -1;
  for (const p of timed) if (now >= p.at) active = p.i;
  const anim = (n: number) => (debug ? { y: 0, opacity: 1 } : rowIn(t, n));
  return (
    <CardShell start={card.start} end={card.end} top={card.top} x={card.x} maxWidth={card.maxWidth ?? CARD_MAX} debug={debug}>
      {card.title ? (
        <Row {...anim(0)} style={{ fontFamily: INTER, fontWeight: 700, fontSize: 40, letterSpacing: "0.04em", opacity: 0.62, marginBottom: 12 }}>
          {card.title}
        </Row>
      ) : null}
      <Row
        {...anim(1)}
        style={{ fontFamily: INTER, fontWeight: 800, fontSize: 66, lineHeight: 1.16, letterSpacing: "-0.015em", textWrap: "balance" as never }}
      >
        {card.parts.map((p, i) => {
          const on = i === active;
          const since = on ? now - (p.at as number) : 1;
          const mix = on ? interpolate(since, [0, 0.18], [0, 1], clamp) : 0;
          return (
            <span
              key={i}
              style={{
                color: debug ? undefined : mix > 0.5 ? accentColor : INK,
                display: "inline-block",
                margin: "0 0.14em",
                transform: `scale(${1 + 0.05 * mix})`,
              }}
            >
              {p.text}
            </span>
          );
        })}
      </Row>
    </CardShell>
  );
};

const ROW_H = 92;

/** Hisob kartasi: 1-AMAL / 2-AMAL / 3-AMAL qatorma-qator o'sadi, oxirida natija. */
export const StepsCard: React.FC<{ card: StepsT; accentColor: string; debug?: boolean }> = ({ card, accentColor, debug }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const now = frame / fps;
  const rows = [...card.rows.map((r) => ({ ...r, result: false })), ...(card.result ? [{ ...card.result, result: true }] : [])];
  return (
    <CardShell
      start={card.start}
      end={card.end}
      top={card.top}
      x={card.x}
      maxWidth={card.maxWidth ?? CARD_MAX}
      debug={debug}
      align="left"
      padding="32px 48px 36px"
    >
      {card.title ? (
        <div style={{ fontFamily: INTER, fontWeight: 700, fontSize: 40, letterSpacing: "0.04em", opacity: 0.62, marginBottom: 6 }}>{card.title}</div>
      ) : null}
      {rows.map((r, i) => {
        // Zona tekshiruvida karta to'liq (barcha qatorlar ochiq) holatda o'lchanadi.
        // Birinchi qator karta bilan birga keladi (bo'sh karta ko'rinmasin); qolganlari aytilgan lahzada.
        const p = debug || i === 0 ? 1 : interpolate(now - r.at, [0, 0.34], [0, 1], { ...clamp, easing: Easing.out(Easing.cubic) });
        return (
          <div key={i} style={{ height: p * ROW_H, opacity: p, overflow: "hidden", minWidth: 560 }}>
            <div
              style={{
                height: ROW_H,
                display: "flex",
                alignItems: "center",
                gap: 22,
                borderTop: i > 0 || card.title ? "2px solid rgba(20,24,29,0.08)" : "none",
                transform: `translateY(${(1 - p) * 14}px)`,
              }}
            >
              {r.label ? (
                <span
                  style={{
                    fontFamily: INTER,
                    fontWeight: 800,
                    fontSize: 30,
                    letterSpacing: "0.06em",
                    color: debug ? undefined : r.result ? "#FFFFFF" : INK,
                    background: debug ? undefined : r.result ? accentColor : "rgba(20,24,29,0.07)",
                    borderRadius: 12,
                    padding: "8px 14px",
                    whiteSpace: "nowrap",
                  }}
                >
                  {r.label}
                </span>
              ) : null}
              <span
                style={{
                  fontFamily: INTER,
                  fontWeight: r.result ? 900 : 700,
                  fontSize: r.result ? 58 : 50,
                  letterSpacing: "-0.01em",
                  whiteSpace: "nowrap",
                  color: debug ? undefined : r.result ? accentColor : INK,
                }}
              >
                {r.text}
              </span>
            </div>
          </div>
        );
      })}
    </CardShell>
  );
};
