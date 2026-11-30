import { z } from "zod";
import { handler, ok, parseBody, parseQuery, requireSession } from "@/lib/api";
import { getVerifiedSession } from "@/lib/auth";
import { addArticleComment, articleCommentSchema, deleteArticleComment, listArticleComments } from "@/lib/blog-social";
import { enforceLimit } from "@/lib/security/rate-limit";
import { db } from "@/lib/db";
import { users } from "@/lib/db/schema";
import { eq } from "drizzle-orm";

type Ctx = { params: Promise<{ id: string }> };

/** GET: izohlar (ommaviy; faqat e'lon qilingan maqola, aks holda 404) */
export const GET = handler(async (_req, ctx: Ctx) => {
  const { id } = await ctx.params;
  const s = await getVerifiedSession().catch(() => null);
  return ok({ items: await listArticleComments(id, s ? { id: s.sub, role: s.role } : null) });
});

/** POST: izoh yozish — kirgan foydalanuvchi, spam filtri, limit */
export const POST = handler(async (req, ctx: Ctx) => {
  const session = await requireSession();
  const { id } = await ctx.params;
  await enforceLimit("articleComment", session.sub);
  const { body } = await parseBody(req, articleCommentSchema);
  const me = await db.query.users.findFirst({ where: eq(users.id, session.sub), columns: { name: true } });
  return ok({ item: await addArticleComment(id, { id: session.sub, role: session.role, name: me?.name }, body) }, { status: 201 });
});

/** DELETE ?comment=<id>: o'z izohi yoki admin; begona — 404 */
export const DELETE = handler(async (req, ctx: Ctx) => {
  const session = await requireSession();
  const { id } = await ctx.params;
  const { comment } = parseQuery(req.url, z.object({ comment: z.string().min(1).max(64) }), req);
  await deleteArticleComment(id, comment, { id: session.sub, role: session.role });
  return ok({ deleted: true });
});
