import React from "react";
import { useCurrentFrame, useVideoConfig } from "remotion";
import { bubbleIn, exitOut } from "../anim";
import { ACCENT, INK } from "../types";

export const CARD_MAX = 920;
export const CARD_PAD_X = 56;

type ShellProps = {
  start: number;
  end: number;
  top: number;
  x?: number;
  maxWidth?: number;
  debug?: boolean;
  bare?: boolean; // oq kartasiz (NEON)
  padding?: string;
  align?: "center" | "left";
  children: React.ReactNode;
};

/** Oq ACT karta qobig'i: joylashuv, "bubble" kirish va ease-in chiqish. */
export const CardShell: React.FC<ShellProps> = ({
  start,
  end,
  top,
  x = 540,
  maxWidth = CARD_MAX,
  debug,
  bare,
  padding = "40px 56px",
  align = "center",
  children,
}) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const t = frame / fps;
  if (t < start || t >= end) return null;
  const a = bubbleIn(t - start);
  const b = exitOut(end - t);
  // Zona tekshiruvida karta yakuniy o'lchamida (animatsiyasiz) chiziladi.
  const scale = debug ? 1 : a.scale * b.scale;
  const opacity = debug ? 1 : Math.min(a.opacity, b.opacity);
  const lift = debug ? 0 : b.y; // chiqishda faqat opacity emas — yuqoriga 14 px harakat ham
  return (
    <div
      style={{
        position: "absolute",
        top,
        left: x,
        transform: `translateX(-50%) translateY(${lift}px) scale(${scale})`,
        transformOrigin: "50% 50%",
        opacity,
        maxWidth,
        width: "max-content",
        boxSizing: "border-box",
        padding: bare ? 0 : padding,
        borderRadius: bare ? 0 : 30,
        background: debug ? "#FF00FF" : bare ? "transparent" : "#FFFFFF",
        boxShadow: debug || bare ? "none" : "0 22px 60px rgba(0,0,0,0.38), 0 4px 14px rgba(0,0,0,0.18)",
        color: debug ? "#FF00FF" : INK,
        textAlign: align,
        display: "flex",
        flexDirection: "column",
        alignItems: align === "left" ? "flex-start" : "center",
      }}
    >
      {children}
    </div>
  );
};

/** Urg'u so'zlarini (accent) qizil rangga bo'yab beradi. */
export function accentText(text: string, accent: string[] | undefined, color = ACCENT): React.ReactNode {
  const list = (accent ?? []).map((s) => s.trim()).filter(Boolean);
  if (!list.length) return text;
  const esc = list
    .sort((a, b) => b.length - a.length)
    .map((s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
  const re = new RegExp(`(${esc.join("|")})`, "giu");
  const parts = text.split(re);
  const lower = new Set(list.map((s) => s.toLocaleLowerCase()));
  return parts.map((p, i) =>
    lower.has(p.toLocaleLowerCase()) ? (
      <span key={i} style={{ color }}>
        {p}
      </span>
    ) : (
      <React.Fragment key={i}>{p}</React.Fragment>
    ),
  );
}

export const Row: React.FC<{ y: number; opacity: number; style?: React.CSSProperties; children: React.ReactNode }> = ({
  y,
  opacity,
  style,
  children,
}) => <div style={{ transform: `translateY(${y}px)`, opacity, ...style }}>{children}</div>;
