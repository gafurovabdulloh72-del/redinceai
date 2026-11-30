import { NextResponse, type NextRequest } from "next/server";
import { getPriceCounts } from "@/lib/map-stats";
import { CATEGORY_BY_SLUG, REGIONS } from "@/lib/constants";

export const dynamic = "force-dynamic";

/** Xarita: boshlang'ich narxi oraliqdagi mutaxassislar soni (hudud kesimida). GET ?min=&max=&category= (max=0 — chegarasiz) */
export async function GET(req: NextRequest) {
  const q = req.nextUrl.searchParams;
  const num = (v: string | null) => (v && /^\d{1,11}$/.test(v) ? Number(v) : 0);
  const min = num(q.get("min"));
  const max = num(q.get("max"));
  if (max > 0 && min >= max) return NextResponse.json({ ok: false, error: "Narx oralig'i noto'g'ri" }, { status: 422 });
  const catParam = q.get("category");
  const category = catParam && CATEGORY_BY_SLUG[catParam] ? catParam : null;
  const counts = await getPriceCounts(min, max, category);
  const total = REGIONS.reduce((a, r) => a + (counts[r.slug] ?? 0), 0);
  return NextResponse.json({ ok: true, data: { min, max, category, counts, total } });
}
