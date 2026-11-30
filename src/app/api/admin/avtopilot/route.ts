import { z } from "zod";
import { after } from "next/server";
import { ApiError, handler, ok, parseBody, requireSession } from "@/lib/api";
import { audit } from "@/lib/security/audit";
import { autopilotStatus, listAiActions, listAiSkips, runAutopilot, setAutopilotSettings, undoAiAction } from "@/lib/ai/autopilot";

export const maxDuration = 300;

/** Claude avtopiloti boshqaruvi (faqat admin): holat + so'nggi qarorlar, yo'nalishlarni yoqish/o'chirish, hozir yugurtirish, qarorni bekor qilish */
export const GET = handler(async () => {
  await requireSession(["admin"]);
  const [status, actions, skipped] = await Promise.all([autopilotStatus(), listAiActions(80), listAiSkips(40)]);
  return ok({ status, skipped, actions: actions.map((a) => ({ ...a, createdAt: a.createdAt.getTime(), undoneAt: a.undoneAt?.getTime() ?? null })) });
});

const patchSchema = z.object({ moderation: z.boolean().optional(), feedback: z.boolean().optional(), content: z.boolean().optional() });
export const PATCH = handler(async (req) => {
  const session = await requireSession(["admin"]);
  const input = await parseBody(req, patchSchema);
  const settings = await setAutopilotSettings(input);
  await audit(session.sub, "admin_settings", { targetType: "platform_settings", meta: { aiAutopilot: settings } }, req);
  return ok({ settings });
});

const postSchema = z.discriminatedUnion("action", [z.object({ action: z.literal("run") }), z.object({ action: z.literal("undo"), id: z.string().min(1).max(64) })]);
export const POST = handler(async (req) => {
  const session = await requireSession(["admin"]);
  const input = await parseBody(req, postSchema);
  if (input.action === "run") {
    // Uzoq ishlaydi (Claude chaqiruvlari) — javobdan keyin
    after(() => runAutopilot().then(() => undefined).catch(() => undefined));
    await audit(session.sub, "ai_run", {}, req);
    return ok({ started: true });
  }
  try {
    const note = await undoAiAction(input.id, session.sub);
    return ok({ note });
  } catch (e) {
    const status = (e as { status?: number }).status;
    if (status) throw new ApiError(status, (e as Error).message);
    throw e;
  }
});
