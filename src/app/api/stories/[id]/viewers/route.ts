import { handler, ok, requireSession } from "@/lib/api";
import { storyStats, storyViewers } from "@/lib/stories/service";

type Ctx = { params: Promise<{ id: string }> };

/** GET: story'ni kim ko'rdi + qisqa statistika (ko'rish, stiker javobi, ❤️/javob) — faqat muallif/admin */
export const GET = handler(async (_req, ctx: Ctx) => {
  const session = await requireSession();
  const { id } = await ctx.params;
  const v = { id: session.sub, role: session.role };
  const [items, stats] = await Promise.all([storyViewers(id, v), storyStats(id, v)]);
  return ok({ items, stats });
});
