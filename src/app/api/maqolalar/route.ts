import { handler, ok, parseBody, requireSession } from "@/lib/api";
import { listMyArticles, submitArticle, userArticleSchema } from "@/lib/blog";
import { enforceLimit } from "@/lib/security/rate-limit";
import { assertOwnUploads } from "@/app/api/orders/_lib/attachments";
import { db } from "@/lib/db";
import { users } from "@/lib/db/schema";
import { eq } from "drizzle-orm";

/**
 * Hamjamiyat maqolalari (2026-11-30): GET — o'z maqolalarim (barcha holatlar), POST — yangi maqola
 * (admin bo'lmasa tasdiqqa tushadi). Muqova faqat o'z yuklamamiz.
 */
export const GET = handler(async () => {
  const session = await requireSession();
  return ok({ items: await listMyArticles(session.sub) });
});

export const POST = handler(async (req) => {
  const session = await requireSession();
  await enforceLimit("article", session.sub);
  const input = await parseBody(req, userArticleSchema);
  if (input.coverUrl) await assertOwnUploads(session.sub, [input.coverUrl], [], "coverUrl");
  const me = await db.query.users.findFirst({ where: eq(users.id, session.sub), columns: { name: true } });
  const r = await submitArticle({ id: session.sub, role: session.role, name: me?.name }, input);
  return ok(r, { status: 201 });
});
