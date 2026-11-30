import { handler, ok, requireSession } from "@/lib/api";
import { getVerifiedSession } from "@/lib/auth";
import { articleLikeState, toggleArticleLike } from "@/lib/blog-social";
import { enforceLimit } from "@/lib/security/rate-limit";
import { db } from "@/lib/db";
import { users } from "@/lib/db/schema";
import { eq } from "drizzle-orm";

type Ctx = { params: Promise<{ id: string }> };

/** GET: yurakchalar soni + menikimi (ommaviy); faqat e'lon qilingan maqola */
export const GET = handler(async (_req, ctx: Ctx) => {
  const { id } = await ctx.params;
  const s = await getVerifiedSession().catch(() => null);
  return ok(await articleLikeState(id, s?.sub ?? null, { requirePublished: true }));
});

/** POST: yurakcha qo'yish/olish (toggle) — faqat kirgan foydalanuvchi */
export const POST = handler(async (_req, ctx: Ctx) => {
  const session = await requireSession();
  const { id } = await ctx.params;
  await enforceLimit("articleLike", session.sub);
  const me = await db.query.users.findFirst({ where: eq(users.id, session.sub), columns: { name: true } });
  return ok(await toggleArticleLike(id, { id: session.sub, name: me?.name }));
});
