import { and, eq, inArray } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/lib/db";
import { specialists } from "@/lib/db/schema";
import { handler, ok, parseBody, requireSession } from "@/lib/api";
import { notify } from "@/lib/notifications";
import { audit } from "@/lib/security/audit";

const schema = z.object({ ids: z.array(z.string().trim().min(1).max(64)).min(1, { error: "Kamida bitta profilni tanlang" }).max(100, { error: "Bir martada ko'pi bilan 100 ta" }) });

/**
 * Admin: tanlangan profillarni ommaviy tasdiqlash. Har biri yakka PATCH bilan bir xil mantiq: CAS (faqat hali
 * tasdiqlanmagan), so'rov vaqti/rad sababi tozalanadi, `admin_verify` audit (meta.bulk) va egasiga bildirishnoma.
 */
export const POST = handler(async (req) => {
  const session = await requireSession(["admin"]);
  const { ids } = await parseBody(req, schema);
  const unique = [...new Set(ids)];
  const rows = await db.query.specialists.findMany({ where: inArray(specialists.id, unique), columns: { id: true, userId: true, slug: true, isVerified: true } });
  const verified: string[] = [];
  const skipped: string[] = [];
  for (const sp of rows) {
    const res = await db
      .update(specialists)
      .set({ isVerified: true, verificationRequestedAt: null, verificationNote: null, updatedAt: new Date() })
      .where(and(eq(specialists.id, sp.id), eq(specialists.isVerified, false)));
    if ((res.rowsAffected ?? 0) === 0) {
      skipped.push(sp.id);
      continue;
    }
    verified.push(sp.id);
    await audit(session.sub, "admin_verify", { targetType: "specialist", targetId: sp.id, meta: { bulk: true } }, req);
    await notify(sp.userId, "account", "Profilingiz tasdiqlandi ✅", "Profilingiz tasdiqlandi — endi katalogda «tasdiqlangan» belgisi bilan chiqasiz.", `/mutaxassislar/${sp.slug}`).catch(() => undefined);
  }
  const found = new Set(rows.map((r) => r.id));
  const missing = unique.filter((id) => !found.has(id));
  return ok({ verified, skipped, missing });
});
