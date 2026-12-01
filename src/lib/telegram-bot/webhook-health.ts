import "server-only";
import { SITE_URL } from "@/lib/site-url";
import { isTelegramEnabled, telegramApi, telegramWebhookSecret } from "@/lib/telegram";
import { tryConsume } from "@/lib/security/rate-limit";
import { notifyAdmins } from "@/lib/notifications";

/**
 * Bot webhook'ining o'z-o'zini tiklashi (2026-12-01: bot jim qolib, foydalanuvchi /start'ga javob olmagan).
 * Har 20 daqiqada (avtopilot cron) va kunlik cron'da chaqiriladi:
 *  - webhook manzili boshqa yoki bo'sh → qayta o'rnatiladi (shu sayt manzili + joriy sir + update turlari);
 *  - Telegram yaqinda 401/403 olgan (sir mos emas) → qayta o'rnatiladi (sir yangilanadi);
 *  - boshqa xato (5xx, timeout) va navbatda xabarlar to'planyapti → adminlarga ogohlantirish (6 soatda 1 marta).
 * Hech qachon xato tashlamaydi.
 */

/** Webhook qabul qiladigan update turlari — o'zgarsa admin panelda «Webhookni yangilash» yoki keyingi avto-tekshiruv yangilaydi */
export const WEBHOOK_UPDATES = ["message", "callback_query", "pre_checkout_query", "inline_query", "my_chat_member"];

export function expectedWebhookUrl(): string {
  return `${SITE_URL.replace(/\/$/, "")}/api/telegram/webhook`;
}

interface TgWebhookInfo {
  url?: string;
  pending_update_count?: number;
  last_error_message?: string;
  last_error_date?: number;
  allowed_updates?: string[];
}

export async function setBotWebhook(): Promise<{ ok: boolean; description?: string }> {
  const res = await telegramApi("setWebhook", {
    url: expectedWebhookUrl(),
    secret_token: telegramWebhookSecret(),
    allowed_updates: WEBHOOK_UPDATES,
  });
  if (!res) return { ok: false, description: "Telegram API'ga ulanib bo'lmadi" };
  return { ok: Boolean(res.ok), description: res.description };
}

export type WebhookHealth = "ok" | "skipped" | "repaired" | "repair_failed" | "erroring" | "unknown";

const RECENT_MS = 30 * 60_000;

export async function ensureBotWebhook(): Promise<WebhookHealth> {
  try {
    if (!isTelegramEnabled()) return "skipped";
    const url = expectedWebhookUrl();
    // Lokal/preview (https bo'lmagan yoki boshqa sayt) — prod webhook'ini o'g'irlamaslik uchun tegilmaydi
    if (!url.startsWith("https://") || process.env.NODE_ENV !== "production" || (process.env.VERCEL_ENV && process.env.VERCEL_ENV !== "production")) return "skipped";

    const info = await telegramApi<TgWebhookInfo>("getWebhookInfo");
    if (!info?.ok || !info.result) return "unknown";
    const w = info.result;
    const errAge = w.last_error_date ? Date.now() - w.last_error_date * 1000 : null;
    const recentErr = errAge != null && errAge < RECENT_MS;
    const authErr = recentErr && /\b(401|403)\b|unauthori[sz]ed|forbidden/i.test(w.last_error_message ?? "");
    const updatesMissing = WEBHOOK_UPDATES.some((u) => !(w.allowed_updates ?? WEBHOOK_UPDATES).includes(u));

    if (w.url !== url || authErr || updatesMissing) {
      const r = await setBotWebhook();
      const why = w.url !== url ? (w.url ? `manzil boshqa edi: ${w.url}` : "webhook o'rnatilmagan edi") : authErr ? `Telegram xatosi: ${w.last_error_message}` : "update turlari eskirgan edi";
      if (await tryConsume("tgWebhookAlert:repair", 60 * 60_000)) {
        await notifyAdmins(
          "report",
          r.ok ? "Bot webhook'i avtomatik tiklandi" : "Bot webhook'ini tiklab bo'lmadi",
          r.ok ? `Sabab: ${why}. Bot yana xabarlarni qabul qiladi.` : `Sabab: ${why}. Telegram javobi: ${r.description ?? "—"}. Admin panel → Telegram → «Webhookni yangilash».`,
          "/admin#telegram",
          { skipMail: r.ok },
        );
      }
      return r.ok ? "repaired" : "repair_failed";
    }

    if (recentErr && (w.pending_update_count ?? 0) > 0) {
      if (await tryConsume("tgWebhookAlert:error", 6 * 60 * 60_000)) {
        await notifyAdmins(
          "report",
          "Bot xabarlarni qabul qila olmayapti",
          `Telegram webhook'ga yetkaza olmadi: ${w.last_error_message ?? "noma'lum xato"} · navbatda ${w.pending_update_count} ta xabar. Admin → Tizim → «Xatolar» bo'limida /api/telegram/webhook ni ko'ring.`,
          "/admin#telegram",
        );
      }
      return "erroring";
    }
    return "ok";
  } catch (e) {
    console.warn("[tg-webhook] tekshiruv xatosi", e);
    return "unknown";
  }
}
