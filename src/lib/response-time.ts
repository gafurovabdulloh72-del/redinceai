import "server-only";
import { sql } from "drizzle-orm";
import { db } from "./db";
import { DM_RESPONSE_MIN_SAMPLES } from "./response-time-shared";

/**
 * «Odatda N soatda javob beradi» (2026-11-30): mutaxassisning so'nggi 30 kundagi DM birinchi javob vaqti MEDIANASI.
 *
 * Har suhbat uchun: oynadagi suhbatdoshning birinchi xabari (t0; undan oldingi 24 soatda mutaxassis o'zi yozmagan bo'lsa —
 * ya'ni bu haqiqatan murojaat) → mutaxassisning undan keyingi birinchi xabari (t1). Javobsiz qolgan va 48 soatdan eski
 * murojaat «juda sekin» deb hisoblanadi (mediana halol bo'lsin). Qo'ng'iroq yozuvlari sanalmaydi.
 * Natija `specialists.dm_response_minutes/dm_response_samples` ga yoziladi — faqat o'zgarganlari (kunlik cron).
 */
const WINDOW_MS = 30 * 24 * 3600_000;
const UNANSWERED_AFTER_MS = 48 * 3600_000;

export async function refreshDmResponseTimes(now = Date.now()): Promise<{ updated: number; withData: number }> {
  const from = now - WINDOW_MS;
  // Xom SQL: sana EMAS, ms soni (libsql Date'ni matnga aylantiradi)
  const rows = await db.all<{ sid: string; t0: number; t1: number | null }>(sql`
    with conv as (
      select c.id as cid, s.id as sid, s.user_id as uid
      from conversations c join specialists s on s.user_id in (c.a_id, c.b_id)
    ),
    first_in as (
      select conv.cid, conv.sid, conv.uid, min(m.created_at) as t0
      from conv join dm_messages m on m.conversation_id = conv.cid
      where m.sender_id <> conv.uid and m.created_at >= ${from} and m.call is null and m.deleted_at is null
      group by conv.cid, conv.sid, conv.uid
    )
    select f.sid as sid, f.t0 as t0,
      (select min(m2.created_at) from dm_messages m2
        where m2.conversation_id = f.cid and m2.sender_id = f.uid and m2.created_at > f.t0 and m2.call is null) as t1
    from first_in f
    where not exists (
      select 1 from dm_messages p where p.conversation_id = f.cid and p.sender_id = f.uid
        and p.created_at < f.t0 and p.created_at >= f.t0 - 86400000
    )
  `);

  const bySp = new Map<string, number[]>();
  for (const r of rows) {
    const t0 = Number(r.t0);
    const t1 = r.t1 == null ? null : Number(r.t1);
    let mins: number;
    if (t1 != null) mins = Math.max(0, (t1 - t0) / 60_000);
    else if (now - t0 > UNANSWERED_AFTER_MS) mins = Number.POSITIVE_INFINITY;
    else continue; // hali kutilmoqda — hisobga olinmaydi
    const list = bySp.get(r.sid) ?? [];
    list.push(mins);
    bySp.set(r.sid, list);
  }

  const next = new Map<string, { minutes: number | null; samples: number }>();
  for (const [sid, list] of bySp) {
    list.sort((a, b) => a - b);
    const mid = Math.floor(list.length / 2);
    const median = list.length % 2 ? list[mid] : (list[mid - 1] + list[mid]) / 2;
    const ok = list.length >= DM_RESPONSE_MIN_SAMPLES && Number.isFinite(median);
    next.set(sid, { minutes: ok ? Math.max(1, Math.round(median)) : null, samples: list.length });
  }

  const current = await db.all<{ id: string; m: number | null; n: number }>(
    sql`select id, dm_response_minutes as m, dm_response_samples as n from specialists where dm_response_minutes is not null or dm_response_samples > 0 or id in (select value from json_each(${JSON.stringify([...next.keys()])}))`,
  );
  const curMap = new Map(current.map((c) => [c.id, c]));
  let updated = 0;
  const ids = new Set([...curMap.keys(), ...next.keys()]);
  for (const id of ids) {
    const want = next.get(id) ?? { minutes: null, samples: 0 };
    const have = curMap.get(id);
    if (have && (have.m == null ? null : Number(have.m)) === want.minutes && Number(have.n) === want.samples) continue;
    await db.run(sql`update specialists set dm_response_minutes = ${want.minutes}, dm_response_samples = ${want.samples} where id = ${id}`);
    updated++;
  }
  return { updated, withData: [...next.values()].filter((v) => v.minutes != null).length };
}
