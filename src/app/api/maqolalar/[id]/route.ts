import { handler, ok, parseBody, requireSession } from "@/lib/api";
import { deleteMyArticle, getMyArticle, updateMyArticle, userArticleSchema } from "@/lib/blog";
import { enforceLimit } from "@/lib/security/rate-limit";
import { assertOwnUploads } from "@/app/api/orders/_lib/attachments";
import { db } from "@/lib/db";
import { users } from "@/lib/db/schema";
import { eq } from "drizzle-orm";

type Ctx = { params: Promise<{ id: string }> };

/** Muallifning o'z maqolasi: GET (tahrir formasi), PATCH (qayta tasdiqqa), DELETE. Begona maqola — 404 */
export const GET = handler(async (_req, ctx: Ctx) => {
  const session = await requireSession();
  const { id } = await ctx.params;
  return ok({ item: await getMyArticle(session.sub, id) });
});

export const PATCH = handler(async (req, ctx: Ctx) => {
  const session = await requireSession();
  const { id } = await ctx.params;
  await enforceLimit("article", session.sub);
  const input = await parseBody(req, userArticleSchema);
  const cur = await getMyArticle(session.sub, id);
  if (input.coverUrl) await assertOwnUploads(session.sub, [input.coverUrl], cur.coverUrl ? [cur.coverUrl] : [], "coverUrl");
  const me = await db.query.users.findFirst({ where: eq(users.id, session.sub), columns: { name: true } });
  return ok(await updateMyArticle({ id: session.sub, role: session.role, name: me?.name }, id, input));
});

export const DELETE = handler(async (_req, ctx: Ctx) => {
  const session = await requireSession();
  const { id } = await ctx.params;
  await deleteMyArticle(session.sub, id);
  return ok({ removed: true });
});
