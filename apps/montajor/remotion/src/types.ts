// Montaj rejasi (plan.json) sxemasi. Vaqtlar SONIYADA, o'lchamlar 1080×1920 dizayn
// maydonida (4K renderda qatlam avtomatik kattalashadi).

export type Brand = {
  name: string;
  handle?: string;
  avatar?: string; // media papkasidagi fayl
  accent?: string; // urg'u rangi, standart #C8102E
};

export type Camera = {
  from: number; // 1.01
  to: number; // 1.055
  origin?: [number, number]; // 0..1, standart [0.5, 0.45]
};

export type Broll = {
  id?: string;
  src: string;
  start: number; // dissolve boshlanishi
  end: number; // butunlay yo'qolgan payt
  srcStart?: number; // manba ichidagi boshlanish (s)
  speed?: number; // 0.5 = slow-mo
  pushFrom?: number;
  pushTo?: number;
  fit?: "cover" | "contain";
  position?: string; // CSS object-position, masalan "50% 30%"
  cut?: boolean; // true = keskin kesim (dissolve'siz) — VITRINA uslubi
};

export type BlurSeg = { start: number; end: number; dim?: number };

type CardBase = {
  id?: string;
  start: number;
  end: number;
  top: number; // karta tepasi (px, 1080×1920 maydonida)
  x?: number; // markaz X (standart 540)
  maxWidth?: number; // standart 780
};

export type ActCard = CardBase & {
  type: "act";
  kicker?: string;
  big?: string;
  note?: string;
  accent?: string[]; // qizil bo'ladigan so'zlar
  bigUpper?: boolean; // standart true
  align?: "center" | "left";
};

export type FormulaCard = CardBase & {
  type: "formula";
  title?: string;
  parts: { text: string; at?: number }[]; // `at` — aytilgan payt (qizil yonadi)
};

export type StepsCard = CardBase & {
  type: "steps";
  title?: string;
  rows: { label?: string; text: string; at: number }[];
  result?: { label?: string; text: string; at: number };
};

export type CtaCard = CardBase & {
  type: "cta";
  subscribeAt?: number;
  likeAt?: number;
  subscribeText?: string;
  subscribedText?: string;
  phones?: string[];
};

export type MediaCard = CardBase & {
  type: "media";
  src: string; // svg / png / jpg (agent chizgan grafika, izoh skrinshoti)
  width?: number; // rasm kengligi (standart 700)
  kicker?: string;
  note?: string;
  accent?: string[];
};

export type NeonCard = CardBase & {
  type: "neon";
  variant: "N1" | "N3" | "N10";
  words?: { text: string; at: number }[]; // N1
  value?: number; // N3
  prefix?: string;
  suffix?: string;
  label?: string;
  text?: string; // N10
  size?: number;
};

/** Brend yakuniy kartasi (to'q, oltin hoshiya): logo → «Buyurtma uchun» → telefon → Instagram ketma-ket ochiladi. */
export type BrandCard = CardBase & {
  type: "brand";
  logo?: string; // media ichidagi rasm (bo'lmasa monogramma + nom)
  title?: string; // SAM ART
  subtitle?: string; // MEBEL
  label?: string; // BUYURTMA UCHUN
  phone?: string;
  handle?: string; // @sam.art.mebel
  city?: string;
  width?: number; // standart 440
  gold?: string;
};

export type Card = ActCard | FormulaCard | StepsCard | CtaCard | MediaCard | NeonCard | BrandCard;

/** KARAOKE subtitr: so'zlar aytilgan payt qorayadi, keyingi so'z kulrang ko'rinadi. */
export type CaptionPhrase = {
  start: number;
  end: number;
  words: { t: string; at: number }[];
  color?: string; // "#0E0F11" (och fonda) yoki "#FFFFFF" (to'q fonda)
};

export type Captions = {
  top?: number; // blok tepasi, standart 1210
  size?: number; // standart 92
  maxWidth?: number; // standart 860
  color?: string;
  phrases: CaptionPhrase[];
};

export type Plan = {
  version?: number;
  width: number;
  height: number;
  fps: number;
  duration: number;
  plate: string;
  blurPlate?: string;
  camera?: Camera;
  brand?: Brand;
  broll?: Broll[];
  blur?: BlurSeg[];
  cards?: Card[];
  captions?: Captions;
  fadeOut?: number; // oxirida qoraga fade (s) — ovoz bilan bir vaqtda
  // render.mjs to'ldiradi:
  mediaBase?: string;
  debug?: boolean; // kartalar o'rniga rangli to'rtburchak (zona tekshiruvi uchun)
  debugCard?: number; // faqat shu indeksdagi karta
  debugPhrase?: number; // faqat shu indeksdagi subtitr iborasi
  noVideo?: boolean; // videosiz (tez kadr)
  noOverlay?: boolean; // karta/subtitrsiz (fon yorug'ligini o'lchash uchun)
};

export const DISSOLVE = 0.3;
export const BLUR_FADE = 0.35;
export const INK = "#14181D";
export const ACCENT = "#C8102E";
