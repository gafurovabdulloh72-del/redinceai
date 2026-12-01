import { timingSafeEqual } from "node:crypto";
import { runAutopilot } from "@/lib/ai/autopilot";
import { ensureBotWebhook } from "@/lib/telegram-bot/webhook-health";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

/**
 * Claude avtopiloti (lib/ai/autopilot.ts): moderatsiya, fikrlarga javob, kanal posti/maqola.
 * `.github/workflows/autopilot.yml` har 20 daqiqada `Authorization: Bearer <CRON_SECRET>` bilan chaqiradi.
 */
function authorized(req: Request): boolean {
  const secret = process.env.CRON_SECRET?.trim();
  const m = /^Bearer\s+(.+)$/i.exec((req.headers.get("authorization") ?? "").trim());
  if (!secret) return process.env.NODE_ENV !== "production" && Boolean(req.headers.get("x-vercel-cron"));
  if (!m) return false;
  const a = Buffer.from(m[1].trim());
  const b = Buffer.from(secret);
  return a.length === b.length && timingSafeEqual(a, b);
}

async function run(req: Request) {
  const headers = { "Cache-Control": "no-store" };
  if (!authorized(req)) return Response.json({ ok: false, error: "Ruxsat yo'q" }, { status: 401, headers });
  // Bot webhook'i jim o'chib qolmasin — har 20 daqiqada tekshiriladi va kerak bo'lsa tiklanadi
  const webhook = await ensureBotWebhook();
  const result = await runAutopilot();
  return Response.json({ ok: true, data: { ...result, webhook } }, { headers });
}

export const GET = run;
export const POST = run;
