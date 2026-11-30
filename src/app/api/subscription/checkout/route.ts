import { eq } from "drizzle-orm";
import { ApiError, handler, ok, parseBody, requireSession } from "@/lib/api";
import { db } from "@/lib/db";
import { specialists } from "@/lib/db/schema";
import { siteOrigin } from "@/lib/payments/config";
import { enforceLimit } from "@/lib/security/rate-limit";
import { buildInvoiceRedirectUrl, createInvoice, invoiceHref, manualRequisites } from "@/lib/subscriptions/billing";
import { subscriptionCheckoutSchema } from "@/lib/subscriptions/schemas";
import { ensurePayAmount, smsAutoActive } from "@/lib/payments/sms-auto";
import { activePaidPlan, DOWNGRADE_BLOCK_DAYS, isDowngradeBlocked } from "@/lib/subscriptions/pro";
import { formatDate } from "@/lib/utils";

/**
 * Obuna to'lovini boshlash (faqat mutaxassis): {months, provider} → hisob ('created', yoki ochig'i qayta ishlatiladi)
 * + Payme/Click havolasi (qaytish: /kabinet/obuna?invoice=<id>) yoki o'tkazma rekvizitlari.
 */
export const POST = handler(async (req) => {
  // Admin ham sinov uchun to'lov oqimidan o'ta oladi (o'z mutaxassis profili bo'yicha)
  const session = await requireSession(["specialist", "admin"]);
  const input = await parseBody(req, subscriptionCheckoutSchema);
  await enforceLimit("subscription", session.sub);

  const sp = await db.query.specialists.findFirst({ where: eq(specialists.userId, session.sub), columns: { id: true, userId: true, subscriptionUntil: true, subscriptionTier: true } });
  if (!sp) throw new ApiError(404, "Avval mutaxassis profilini to'ldiring");
  // Max uzoq muddatga faol (masalan, 1 yillik sovg'a) — Pro sotib olinsa qolgan Max vaqti qisqarib ketadi: rad etamiz
  if (isDowngradeBlocked(sp, input.tier)) {
    const until = activePaidPlan(sp)!.until;
    throw new ApiError(
      422,
      `Sizda Max obuna ${formatDate(until)} gacha faol. Pro'ga o'tib bo'lmaydi — Max muddati ${DOWNGRADE_BLOCK_DAYS} kundan kam qolganda yangilang yoki Max'ni uzaytiring.`,
      { tier: "Max faol — Pro tanlab bo'lmaydi" },
    );
  }

  const { invoice, reused } = await createInvoice(sp, input.months, input.provider, { actorId: session.sub, req }, input.tier);
  const redirectUrl = buildInvoiceRedirectUrl(invoice, siteOrigin(req.headers, req.url));
  if (invoice.provider !== "manual" && !redirectUrl) throw new ApiError(400, "To'lov havolasini tuzib bo'lmadi. Boshqa usulni tanlang");
  return ok(
    {
      invoiceId: invoice.id,
      provider: invoice.provider,
      months: invoice.months,
      amount: invoice.amount,
      /** Qo'lda o'tkazmada aynan shu summa o'tkaziladi (avtomatik tasdiqlash yoqilgan bo'lsa noyob, narx + 1…999 so'm) */
      payAmount: invoice.provider === "manual" ? await ensurePayAmount(invoice) : invoice.amount,
      autoConfirm: invoice.provider === "manual" ? await smsAutoActive() : false,
      state: invoice.state,
      reused,
      redirectUrl,
      manual: invoice.provider === "manual" ? await manualRequisites() : null,
      statusPath: invoiceHref(invoice.id),
    },
    { status: reused ? 200 : 201 },
  );
});
