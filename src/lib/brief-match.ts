import "server-only";
import { z } from "zod";
import { CATEGORIES, CATEGORY_BY_SLUG, REGIONS, REGION_BY_SLUG } from "./constants";
import { claudeJson, isClaudeConfigured } from "./ai/claude";
import { detectRegion, detectSalary } from "./vacancies/assistant";
import { listSpecialists, responseTimeLabel, type SpecialistListItem } from "./queries";
import { specialistFilterSchema } from "./validators";
import { effectiveResponseHours } from "./response-time-shared";
import { formatPrice, translit } from "./utils";

/**
 * «Menga mutaxassis toping» (2026-11-30): mijoz vazifani o'z so'zi bilan yozadi → server kasb/hudud/byudjetni aniqlaydi
 * (ANTHROPIC_API_KEY bo'lsa Claude, aks holda kalit so'zlar) → katalogda ko'rinadigan (listable) 5 ta eng mos mutaxassis
 * + har biriga bir qatorli «nega mos». HECH NARSA SAQLANMAYDI. Kontaktlar chiqmaydi — javob faqat oq ro'yxatdagi maydonlar.
 */

const CATEGORY_SLUGS = CATEGORIES.map((c) => c.slug) as [string, ...string[]];
const REGION_SLUGS = REGIONS.map((r) => r.slug) as [string, ...string[]];

export const briefMatchSchema = z.strictObject({
  text: z.string().trim().min(8, { error: "Vazifani batafsilroq yozing (kamida 8 belgi)" }).max(600, { error: "Matn 600 belgidan oshmasin" }),
  category: z.union([z.enum(CATEGORY_SLUGS), z.literal("")]).optional(),
  region: z.union([z.enum(REGION_SLUGS), z.literal("")]).optional(),
  /** Byudjet (so'm) — ixtiyoriy; 0 — ko'rsatilmagan */
  budget: z.coerce.number().int().min(0).max(10_000_000_000).optional(),
  til: z.enum(["uz", "ru"]).optional(),
});
export type BriefInput = z.infer<typeof briefMatchSchema>;

/** Aniq so'zlar avval (montaj → montajor, to'y foto → to'y fotografi), umumiylari keyin. Matn translit() dan o'tgan bo'ladi */
const KEYWORD_RULES: Array<[string, RegExp]> = [
  ["reels-maker", /\b(reels|rils|shorts|tik ?tok|vertikal video)/],
  ["dronograf", /\b(dron|drone|kvadrokopter|havodan)/],
  ["kolorist", /(rang korreks|color ?grad|kolorist|grading)/],
  ["montajor", /(montaj|montaz|edit|videoni kes)/],
  ["toy-fotograf", /(toy|nikoh|wedding|svadb)\w* ?(foto|surat|fotograf)/],
  ["mahsulot-fotograf", /(mahsulot|tovar|predmet|katalog)\w* ?(foto|surat)/],
  ["videograf", /(videograf|video ?(olish|syomka|suratga)|syomka|videosyomka|toy video|klip ol|kamera bilan)/],
  ["motion-dizayner", /(motion|intro|logo animats|infografik video)/],
  ["animator", /(multfilm|multik|animats|animator|mult)/],
  ["retusher", /(retush|retouch)/],
  ["fotograf", /(fotograf|foto ?(sessiya|syomka)|fotosessiya|surat ?(ol|tush)|portret)/],
  ["logo-brending", /(logo|logotip|brendbuk|brending|firma uslub|fir?mennyy)/],
  ["prezentatsiya", /(prezentats|taqdimot|slayd|pitch ?deck)/],
  ["smm-dizayner", /(post dizayn|smm dizayn|storis dizayn|stories dizayn|banner|kreativ)/],
  ["ui-ux", /(\bui\b|\bux\b|figma|interfeys|prototip|ilova dizayn)/],
  ["interyer-dizayner", /(interyer|interer|uy dizayn|kvartira dizayn)/],
  ["3d-artist", /(\b3d\b|3 ?d model|render|blender)/],
  ["telegram-bot", /(telegram ?bot|\bbot\b)/],
  ["mobil-dasturchi", /(mobil ilova|android|\bios\b|ilova yarat|app yarat)/],
  ["veb-dizayner", /(sayt|website|veb|landing|internet magazin|onlayn dokon)/],
  ["targetolog", /(target|reklama sozla|reklama ber|targ)/],
  ["smm-menejer", /(\bsmm\b|instagram (yurit|sahifa)|sahifa yurit|kontent reja|blog yurit)/],
  ["seo", /\bseo\b/],
  ["kopirayter", /(kopirayt|copywrit|matn yoz|tekst yoz|post matn)/],
  ["ssenarist", /(ssenariy|scenari|stsenari)/],
  ["tarjimon", /(tarjima|perevod|translat)/],
  ["diktor", /(diktor|ovoz ber|ozvuch|voice ?over|ovozlashtir)/],
  ["musiqa-prodyuser", /(musiqa|\bbit\b|minus|aranjirov|qoshiq yoz)/],
  ["dizayner", /(dizayn|dizayner|poster|flayer|afisha|vizitka|grafik)/],
  ["buxgalter", /(buxgalter|hisobchi|soliq hisobot)/],
  ["repetitor", /(repetitor|dars ber|oqituvchi)/],
];

/** Matndan kasb slug'i: avval qoidalar, keyin kasb nomi/ko'plik shakli (stem) */
export function detectCategory(text: string): string | null {
  const low = translit(text);
  for (const [slug, re] of KEYWORD_RULES) if (CATEGORY_BY_SLUG[slug] && re.test(low)) return slug;
  for (const c of CATEGORIES) {
    for (const n of [c.name, c.plural]) {
      const stem = translit(n).split(" ")[0];
      if (stem.length >= 5 && low.includes(stem.slice(0, Math.max(5, stem.length - 2)))) return c.slug;
    }
  }
  return null;
}

/** Byudjet (so'm): «3 mln gacha», «500 ming», «2-4 mln» — yuqori chegara (bo'lmasa quyi) */
export function detectBudget(text: string): number | null {
  const s = detectSalary(text);
  return s.salaryMax ?? s.salaryMin ?? null;
}

const aiSchema = z.object({
  category: z.string().nullable(),
  region: z.string().nullable(),
  budget: z.number().nullable(),
});

async function detectWithAi(text: string): Promise<{ category: string | null; region: string | null; budget: number | null } | null> {
  if (!isClaudeConfigured()) return null;
  const system =
    "Siz O'zbekistondagi ijodkorlar marketpleysi uchun mijoz so'rovini tahlil qilasiz. Faqat berilgan ro'yxatlardan tanlang, mos kelmasa null. " +
    `Kasb slug'lari: ${CATEGORIES.map((c) => `${c.slug} (${c.name})`).join(", ")}. ` +
    `Hudud slug'lari: ${REGIONS.map((r) => `${r.slug} (${r.name})`).join(", ")}. ` +
    "budget — so'mdagi butun son (dollar bo'lsa 12800 ga ko'paytiring), aytilmagan bo'lsa null.";
  const r = await claudeJson(system, text, aiSchema, { timeoutMs: 12_000, maxTokens: 300, effort: "low" });
  if (!r) return null;
  return {
    category: r.category && CATEGORY_BY_SLUG[r.category] ? r.category : null,
    region: r.region && REGION_BY_SLUG[r.region] ? r.region : null,
    budget: r.budget && Number.isFinite(r.budget) && r.budget > 0 ? Math.round(r.budget) : null,
  };
}

export interface BriefMatchItem {
  id: string;
  slug: string;
  name: string;
  avatarUrl: string | null;
  title: string;
  category: string;
  categoryName: string | null;
  city: string;
  rating: number;
  reviewCount: number;
  priceFrom: number;
  priceTo: number | null;
  isVerified: boolean;
  reason: string;
}

export interface BriefMatchResult {
  detected: { category: string | null; categoryName: string | null; region: string | null; regionName: string | null; budget: number | null; via: "ai" | "keywords" };
  items: BriefMatchItem[];
  catalogHref: string;
}

function reasonFor(sp: SpecialistListItem, d: { category: string | null; region: string | null; budget: number | null }, words: string[], ru: boolean): string {
  const parts: string[] = [];
  const cat = CATEGORY_BY_SLUG[sp.category];
  if (d.category && sp.category === d.category && cat) parts.push(ru ? `Профессия: ${cat.name}` : `Kasbi: ${cat.name}`);
  if (d.region && sp.regionSlug === d.region) parts.push(ru ? `в регионе ${REGION_BY_SLUG[d.region]?.short ?? sp.city}` : `${REGION_BY_SLUG[d.region]?.short ?? sp.city}da ishlaydi`);
  if (d.budget && sp.priceFrom > 0 && sp.priceFrom <= d.budget) parts.push(ru ? `цена от ${formatPrice(sp.priceFrom, { compact: true })} — в бюджете` : `narxi ${formatPrice(sp.priceFrom, { compact: true })} dan — byudjetga mos`);
  const skillHit = sp.skills.find((k) => words.some((w) => translit(k).includes(w)));
  if (skillHit) parts.push(ru ? `навык: ${skillHit}` : `ko'nikma: ${skillHit}`);
  if (sp.reviewCount > 0 && sp.rating >= 4.5) parts.push(ru ? `рейтинг ${sp.rating.toFixed(1)} (${sp.reviewCount})` : `reyting ${sp.rating.toFixed(1)} (${sp.reviewCount} sharh)`);
  const reply = responseTimeLabel(effectiveResponseHours(sp), ru ? "ru" : "uz", true);
  if (reply && parts.length < 3) parts.push(ru ? `отвечает ${reply}` : `javob: ${reply}`);
  if (sp.isVerified && parts.length < 3) parts.push(ru ? "проверенный профиль" : "tasdiqlangan profil");
  if (!parts.length) parts.push(ru ? "Активный профиль с портфолио" : "Faol profil, portfoliosi bor");
  const line = parts.slice(0, 3).join(" · ");
  return line.charAt(0).toUpperCase() + line.slice(1);
}

export async function matchBrief(input: BriefInput): Promise<BriefMatchResult> {
  const ru = input.til === "ru";
  const ai = await detectWithAi(input.text);
  const d = {
    category: input.category || ai?.category || detectCategory(input.text),
    region: input.region || ai?.region || detectRegion(input.text),
    budget: input.budget && input.budget > 0 ? input.budget : (ai?.budget ?? detectBudget(input.text)),
  };
  const words = translit(input.text)
    .split(/[^a-z0-9]+/)
    .filter((w) => w.length >= 4);

  // Bosqichma-bosqich yumshatish: kasb+hudud+byudjet → kasb+hudud → kasb+byudjet → kasb → (kasbsiz) eng yaxshilari
  const steps: Array<Record<string, string | number | undefined>> = [];
  const base: Record<string, string | undefined> = d.category ? { category: d.category } : {};
  if (d.region && d.budget) steps.push({ ...base, region: d.region, priceMax: d.budget });
  if (d.region) steps.push({ ...base, region: d.region });
  if (d.budget) steps.push({ ...base, priceMax: d.budget });
  steps.push(base);

  const picked = new Map<string, SpecialistListItem>();
  for (const st of steps) {
    if (picked.size >= 5) break;
    const filter = specialistFilterSchema.parse({ ...st, limit: 12 });
    const { items } = await listSpecialists(filter);
    for (const sp of items) {
      if (picked.size >= 5) break;
      if (!picked.has(sp.id)) picked.set(sp.id, sp);
    }
  }

  const items: BriefMatchItem[] = [...picked.values()].map((sp) => ({
    // Oq ro'yxat: kontakt maydonlari (telefon/telegram/instagram/email) HECH QACHON qo'shilmaydi
    id: sp.id,
    slug: sp.slug,
    name: sp.user.name,
    avatarUrl: sp.user.avatarUrl,
    title: sp.title,
    category: sp.category,
    categoryName: CATEGORY_BY_SLUG[sp.category]?.name ?? null,
    city: sp.city,
    rating: sp.rating,
    reviewCount: sp.reviewCount,
    priceFrom: sp.priceFrom,
    priceTo: sp.priceTo ?? null,
    isVerified: Boolean(sp.isVerified),
    reason: reasonFor(sp, d, words, ru),
  }));

  const qs = new URLSearchParams();
  if (d.category) qs.set("category", d.category);
  if (d.region) qs.set("region", d.region);
  if (d.budget) qs.set("priceMax", String(d.budget));
  return {
    detected: {
      category: d.category,
      categoryName: d.category ? (CATEGORY_BY_SLUG[d.category]?.name ?? null) : null,
      region: d.region,
      regionName: d.region ? (REGION_BY_SLUG[d.region]?.name ?? null) : null,
      budget: d.budget,
      via: ai ? "ai" : "keywords",
    },
    items,
    catalogHref: `/mutaxassislar${qs.size ? `?${qs}` : ""}`,
  };
}
