import { Easing, interpolate } from "remotion";

const clamp = { extrapolateLeft: "clamp", extrapolateRight: "clamp" } as const;

/** iPhone "bubble" paydo bo'lishi: 88% → 103% → 100% (t — kirishdan beri soniya). */
export function bubbleIn(t: number): { scale: number; opacity: number } {
  const scale =
    t <= 0.24
      ? interpolate(t, [0, 0.24], [0.88, 1.03], { ...clamp, easing: Easing.out(Easing.cubic) })
      : interpolate(t, [0.24, 0.42], [1.03, 1], { ...clamp, easing: Easing.inOut(Easing.quad) });
  const opacity = interpolate(t, [0, 0.14], [0, 1], clamp);
  return { scale, opacity };
}

/** Chiqish: ease-in 0.28 s (left — tugashgacha qolgan soniya). */
export function exitOut(left: number): { scale: number; opacity: number; y: number } {
  const p = interpolate(left, [0, 0.28], [1, 0], { ...clamp, easing: Easing.in(Easing.cubic) });
  return { scale: 1 - 0.04 * p, opacity: 1 - p, y: -14 * p };
}

/** Qator kirishi: 0.07 s stagger bilan yumshoq ko'tarilish. */
export function rowIn(t: number, index: number): { y: number; opacity: number } {
  const local = t - 0.06 - index * 0.07;
  const p = interpolate(local, [0, 0.45], [0, 1], { ...clamp, easing: Easing.bezier(0.16, 1, 0.3, 1) });
  return { y: (1 - p) * 22, opacity: Math.min(1, p * 1.6) };
}

/** Kichik "pop" (tugma holati almashganda, yurak bosilganda). */
export function pop(t: number): number {
  if (t < 0) return 1;
  if (t <= 0.14) return interpolate(t, [0, 0.14], [1, 1.16], { ...clamp, easing: Easing.out(Easing.quad) });
  return interpolate(t, [0.14, 0.36], [1.16, 1], { ...clamp, easing: Easing.inOut(Easing.quad) });
}

export function fade(t: number, start: number, end: number, d: number, holdIn = false, holdOut = false): number {
  const a = holdIn ? (t >= start ? 1 : 0) : interpolate(t, [start, start + d], [0, 1], clamp);
  const b = holdOut ? (t < end ? 1 : 0) : interpolate(t, [end - d, end], [1, 0], clamp);
  return Math.min(a, b);
}

export { clamp };
