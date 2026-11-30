import { and, eq, inArray } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/lib/db";
import { articles } from "@/lib/db/schema";
import { handler, ok, parseBody, requireSession } from "@/lib/api";
import { reviewArticle } from "@/lib/blog";
import { audit } from "@/lib/security/audit";

const schema = z.object({ ids: z.array(z.string().trim().min(1).max(64)).min(1, { error: "Kamida bitta maqolani tanlang" }).max(100, { error: "Bir martada ko'pi bilan 100 ta" }) });

/**
 * Admin: tasdiq kutayotgan hamjamiyat maqolalarini ommaviy e'lon qilish. Har biri yakka tasdiq bilan bir xil:
 * `reviewArticle(id, "approve")` (muallifga xabar, birinchi e'londa kanalga post) + audit. Faqat `pending` holatdagilar.
 */
export const POST = handler(async (req) => {
  const session = await requireSession(["admin"]);
  const { ids } = await parseBody(req, schema);
  const rows = await db.query.articles.findMany({ where: and(inArray(articles.id, [...new Set(ids)]), eq(articles.reviewState, "pending")), columns: { id: true } });
  const approved: string[] = [];
  const failed: string[] = [];
  for (const a of rows) {
    try {
      await reviewArticle(a.id, "approve");
      approved.push(a.id);
      await audit(session.sub, "admin_settings", { targetType: "article", targetId: a.id, meta: { review: "approve", bulk: true } }, req);
    } catch {
      failed.push(a.id);
    }
  }
  return ok({ approved, failed, skipped: ids.length - rows.length });
});
