import { handler, ok, parseBody, requireSession } from "@/lib/api";
import { z } from "zod";
import { articleInputSchema, deleteArticle, reviewArticle, updateArticle } from "@/lib/blog";
import { audit } from "@/lib/security/audit";

type Ctx = { params: Promise<{ id: string }> };

/** PATCH — maqolani tahrirlash (faqat admin) */
export const PATCH = handler(async (req, ctx: Ctx) => {
  const session = await requireSession(["admin"]);
  const { id } = await ctx.params;
  const input = await parseBody(req, articleInputSchema);
  await updateArticle(id, input);
  await audit(session.sub, "admin_settings", { targetType: "article", targetId: id }, req);
  return ok({ saved: true });
});

/** DELETE — maqolani o'chirish (faqat admin) */
export const DELETE = handler(async (req, ctx: Ctx) => {
  const session = await requireSession(["admin"]);
  const { id } = await ctx.params;
  await deleteArticle(id);
  await audit(session.sub, "admin_settings", { targetType: "article", targetId: id }, req);
  return ok({ removed: true });
});

/** POST — hamjamiyat maqolasini tasdiqlash / rad etish (sabab bilan) — muallifga xabar ketadi */
const reviewSchema = z.object({ action: z.enum(["approve", "reject"]), note: z.string().trim().max(500).optional() });
export const POST = handler(async (req, ctx: Ctx) => {
  const session = await requireSession(["admin"]);
  const { id } = await ctx.params;
  const input = await parseBody(req, reviewSchema);
  await reviewArticle(id, input.action, input.note);
  await audit(session.sub, "admin_settings", { targetType: "article", targetId: id, meta: { review: input.action } }, req);
  return ok({ saved: true });
});
