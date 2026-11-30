export const maxDuration = 30;
import { handler, ok, parseBody } from "@/lib/api";
import { getSession } from "@/lib/auth";
import { briefMatchSchema, matchBrief } from "@/lib/brief-match";
import { enforceLimit } from "@/lib/security/rate-limit";
import { clientIp } from "@/lib/security/request";

/**
 * POST «Menga mutaxassis toping»: vazifa matni (+ ixtiyoriy kasb/hudud/byudjet) → 5 ta mos mutaxassis va «nega mos».
 * Mehmon ham foydalanadi; limit `briefMatch` 20/soat (kirgan — userId, mehmon — IP). Hech narsa saqlanmaydi, kontakt chiqmaydi.
 */
export const POST = handler(async (req) => {
  const session = await getSession();
  await enforceLimit("briefMatch", session ? `u:${session.sub}` : `ip:${clientIp(req)}`);
  const input = await parseBody(req, briefMatchSchema);
  return ok(await matchBrief(input));
});
