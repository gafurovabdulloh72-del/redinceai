import "server-only";
import { unstable_cache } from "next/cache";
import { sql } from "drizzle-orm";
import { db } from "@/lib/db";
import { collectDailySeries } from "@/lib/telegram-bot/admin";

/**
 * ADMIN KPI (2026-11-30): bosh sahifa «Navbat» tabi tepasidagi 30 kunlik grafik — ro'yxatdan o'tish, tushum
 * (obuna + kontakt + mentorlik + komissiya — `collectDailySeries` bilan bir xil), faol foydalanuvchilar.
 * «Faol» = shu kuni audit jurnalida harakati bor YOKI post ko'rgan kirgan foydalanuvchi (noyob). post_views 30 kun
 * saqlanadi (cron), shuning uchun 30 kundan uzun oyna so'ralmaydi. Natija 10 daqiqa keshlanadi.
 */
export interface KpiPoint {
  day: string;
  users: number;
  revenue: number;
  active: number;
}

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const TZ_MS = 5 * HOUR;

async function computeKpi(days: number): Promise<KpiPoint[]> {
  const now = Date.now();
  const series = await collectDailySeries(days, now);
  const todayIdx = Math.floor((now + TZ_MS) / DAY);
  const firstIdx = todayIdx - (days - 1);
  const from = firstIdx * DAY - TZ_MS;
  const rows = await db.all<{ d: number; v: number }>(sql`
    select d, count(distinct uid) as v from (
      select cast((created_at + ${TZ_MS}) / ${DAY} as integer) as d, actor_id as uid from audit_logs where actor_id is not null and created_at >= ${from}
      union
      select cast((created_at + ${TZ_MS}) / ${DAY} as integer) as d, substr(viewer_key, 3) as uid from post_views where viewer_key like 'u:%' and created_at >= ${from}
    ) group by d`);
  const active = new Map(rows.map((r) => [Number(r.d), Number(r.v)]));
  return series.map((p, i) => ({ day: p.day, users: p.users, revenue: p.revenue, active: active.get(firstIdx + i) ?? 0 }));
}

export const adminKpiSeries = unstable_cache(computeKpi, ["admin-kpi-v1"], { revalidate: 600 });
