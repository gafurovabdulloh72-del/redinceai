/**
 * ESKI VIDEOLARNI «FASTSTART» QILISH — bir martalik / admin ishga tushiradigan skript (2026-11-30).
 *
 * Muammo: 2026-11-22 dan oldin yuklangan ko'p mp4/mov fayllarda `moov` (mundarija) faylning OXIRIDA —
 * brauzer butun faylni yuklab bo'lmaguncha o'ynata olmaydi («video sekin yuklanmoqda»). Yangi yuklamalarda
 * klient buni o'zi tuzatadi (`src/lib/media/faststart.ts`); bu skript ESKI fayllarni tuzatadi.
 *
 * Manbalar (faqat O'Z saqlashimizdagi fayllar):
 *   portfolio_items.url (type=video), posts.media[].url, stories.media.url, lessons.video_url
 * Saqlash turlari:
 *   - R2: URL `R2_PUBLIC_BASE/<kalit>` bilan boshlanadi → GetObject, tuzatib, AYNAN SHU kalitga PutObject
 *   - lokal: `/uploads/<nom>` → UPLOAD_DIR yoki public/uploads ichidagi fayl joyida almashtiriladi (atomar rename)
 *   - Vercel Blob va tashqi havolalar o'tkazib yuboriladi (hisobotda «o'tkazildi» sifatida sanaladi)
 * Video QAYTA KODLANMAYDI — faqat atomlar joyi almashadi, hajm o'zgarmaydi. IDEMPOTENT: moov allaqachon
 * boshida bo'lsa fayl tegilmaydi (qayta ishga tushirish xavfsiz).
 *
 * Ishga tushirish (.env/.env.local o'zi o'qiladi; DATABASE_URL/TURSO_* va R2_* bazadagi bilan bir xil bo'lsin):
 *   npx tsx scripts/faststart-videos.ts --dry            # faqat tekshiradi: qaysi fayllar tuzatilishi kerak
 *   npx tsx scripts/faststart-videos.ts                  # tuzatadi va qayta yuklaydi
 *   Opsiyalar: --limit=50 (nechta fayl ko'rib chiqiladi), --max-mb=700 (bundan katta fayl o'tkaziladi),
 *              --only=portfolio|posts|stories|lessons
 * VPS: docker compose exec app npx tsx scripts/faststart-videos.ts --dry
 * DIQQAT: R2 obyektlari `immutable` kesh bilan saqlanadi — Custom Domain (Cloudflare CDN) bo'lsa, tuzatilgan
 * fayllar uchun Cloudflare'da «Purge cache» qiling (r2.dev manzili keshlamaydi).
 */
import { createReadStream, createWriteStream, existsSync, openAsBlob } from "node:fs";
import { mkdtemp, rename, rm, stat } from "node:fs/promises";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import os from "node:os";
import path from "node:path";
import { loadEnvConfig } from "@next/env";
import { createClient } from "@libsql/client";
import { GetObjectCommand, PutObjectCommand, HeadObjectCommand } from "@aws-sdk/client-s3";
import { faststart, needsFaststart } from "../src/lib/media/faststart";
import { getR2Client, r2Config } from "../src/lib/storage/r2";

loadEnvConfig(process.cwd());

const args = process.argv.slice(2);
const DRY = args.includes("--dry") || args.includes("--dry-run");
const num = (name: string, def: number) => {
  const a = args.find((x) => x.startsWith(`--${name}=`));
  const n = a ? Number(a.split("=")[1]) : def;
  return Number.isFinite(n) && n > 0 ? n : def;
};
const LIMIT = num("limit", 500);
const MAX_BYTES = num("max-mb", 700) * 1024 * 1024;
const ONLY = args.find((x) => x.startsWith("--only="))?.split("=")[1] ?? null;

const VIDEO_EXT_RE = /\.(?:mp4|mov|m4v)(?:[?#]|$)/i;
const UPLOAD_DIR = process.env.UPLOAD_DIR || path.join(process.cwd(), "public", "uploads");

type Target = { kind: "r2"; key: string; url: string } | { kind: "local"; file: string; url: string };

function classify(url: string): Target | null {
  if (!url || !VIDEO_EXT_RE.test(url)) return null;
  const clean = url.split(/[?#]/)[0];
  const local = /^\/uploads\/([\w.-]+)$/.exec(clean);
  if (local) {
    const name = local[1];
    if (name.includes("..")) return null;
    return { kind: "local", file: path.join(UPLOAD_DIR, name), url };
  }
  const cfg = r2Config();
  if (cfg && clean.startsWith(cfg.publicBase + "/")) {
    const key = decodeURIComponent(clean.slice(cfg.publicBase.length + 1));
    if (!key || key.includes("..")) return null;
    return { kind: "r2", key, url };
  }
  return null;
}

function mimeOf(url: string): string {
  return /\.mov(?:[?#]|$)/i.test(url) ? "video/quicktime" : "video/mp4";
}

async function collectUrls(): Promise<Array<{ src: string; url: string }>> {
  const dbUrl = process.env.DATABASE_URL || process.env.TURSO_DATABASE_URL || "file:./data/redince.db";
  const client = createClient({ url: dbUrl, authToken: process.env.DATABASE_AUTH_TOKEN || process.env.TURSO_AUTH_TOKEN });
  const out: Array<{ src: string; url: string }> = [];
  const want = (s: string) => !ONLY || ONLY === s;
  if (want("portfolio")) {
    const r = await client.execute("select id, url from portfolio_items where type = 'video'");
    for (const row of r.rows) out.push({ src: `portfolio:${row.id}`, url: String(row.url ?? "") });
  }
  if (want("posts")) {
    const r = await client.execute("select id, media from posts where media like '%.mp4%' or media like '%.mov%' or media like '%.m4v%'");
    for (const row of r.rows) {
      try {
        const list = JSON.parse(String(row.media ?? "[]")) as Array<{ url?: string }>;
        for (const m of list) if (m?.url) out.push({ src: `post:${row.id}`, url: m.url });
      } catch {
        /* buzilgan JSON — o'tkazamiz */
      }
    }
  }
  if (want("stories")) {
    const r = await client.execute("select id, media from stories where media is not null");
    for (const row of r.rows) {
      try {
        const m = JSON.parse(String(row.media)) as { url?: string } | null;
        if (m?.url) out.push({ src: `story:${row.id}`, url: m.url });
      } catch {
        /* o'tkazamiz */
      }
    }
  }
  if (want("lessons")) {
    const r = await client.execute("select id, video_url from lessons where video_url is not null");
    for (const row of r.rows) out.push({ src: `lesson:${row.id}`, url: String(row.video_url ?? "") });
  }
  client.close();
  return out;
}

/** Faylni tmp papkaga yuklab oladi (R2) yoki lokal yo'lni qaytaradi */
async function fetchToFile(t: Target, tmp: string): Promise<{ file: string; size: number } | null> {
  if (t.kind === "local") {
    if (!existsSync(t.file)) return null;
    return { file: t.file, size: (await stat(t.file)).size };
  }
  const cfg = r2Config()!;
  const head = await getR2Client().send(new HeadObjectCommand({ Bucket: cfg.bucket, Key: t.key }));
  const size = Number(head.ContentLength ?? 0);
  if (size > MAX_BYTES) return { file: "", size };
  const res = await getR2Client().send(new GetObjectCommand({ Bucket: cfg.bucket, Key: t.key }));
  if (!res.Body) return null;
  const file = path.join(tmp, "in" + path.extname(t.key));
  await pipeline(res.Body as Readable, createWriteStream(file));
  return { file, size: (await stat(file)).size };
}

async function writeBlob(blob: Blob, file: string) {
  await pipeline(Readable.fromWeb(blob.stream() as never), createWriteStream(file));
}

async function main() {
  const cfg = r2Config();
  console.log(`→ Faststart: ${DRY ? "SINOV (--dry, hech narsa yozilmaydi)" : "TUZATISH"} · R2: ${cfg ? cfg.bucket : "yo'q"} · lokal papka: ${UPLOAD_DIR} · limit ${LIMIT}`);
  const rows = await collectUrls();
  // Bir fayl bir necha joyda ishlatilgan bo'lishi mumkin — URL bo'yicha bir marta
  const seen = new Map<string, { src: string; t: Target }>();
  let foreign = 0;
  for (const r of rows) {
    const t = classify(r.url);
    if (!t) {
      if (VIDEO_EXT_RE.test(r.url)) foreign++;
      continue;
    }
    const k = t.kind === "r2" ? `r2:${t.key}` : `local:${t.file}`;
    if (!seen.has(k)) seen.set(k, { src: r.src, t });
  }
  const list = [...seen.values()].slice(0, LIMIT);
  console.log(`  ${list.length} ta o'z saqlashimizdagi video (${foreign} ta tashqi/Blob o'tkazildi)`);

  const stats = { ok: 0, fixed: 0, skipped: 0, missing: 0, failed: 0, big: 0 };
  const tmp = await mkdtemp(path.join(os.tmpdir(), "faststart-"));
  try {
    for (let i = 0; i < list.length; i++) {
      const { src, t } = list[i];
      const label = `[${i + 1}/${list.length}] ${t.kind === "r2" ? t.key : path.basename(t.file)} (${src})`;
      try {
        const got = await fetchToFile(t, tmp);
        if (!got) {
          stats.missing++;
          console.log(`${label} — fayl topilmadi`);
          continue;
        }
        if (got.size > MAX_BYTES || !got.file) {
          stats.big++;
          console.log(`${label} — ${(got.size / 1048576).toFixed(0)} MB, --max-mb dan katta, o'tkazildi`);
          continue;
        }
        const blob = await openAsBlob(got.file, { type: mimeOf(t.url) });
        if (!(await needsFaststart(blob))) {
          stats.ok++;
          console.log(`${label} — joyida (moov boshida yoki MP4 emas)`);
          continue;
        }
        const fixed = await faststart(blob);
        if (fixed === blob || fixed.size !== blob.size) {
          stats.skipped++;
          console.log(`${label} — tuzatib bo'lmadi (siqilgan moov yoki 32-bit chegara), asl fayl qoldi`);
          continue;
        }
        if (DRY) {
          stats.fixed++;
          console.log(`${label} — TUZATILADI (${(got.size / 1048576).toFixed(1)} MB)`);
          continue;
        }
        const outFile = path.join(t.kind === "local" ? path.dirname(t.file) : tmp, `.faststart-${process.pid}-${i}.tmp`);
        await writeBlob(fixed, outFile);
        // Natija yana tekshiriladi: endi moov boshida bo'lishi shart
        if (await needsFaststart(await openAsBlob(outFile))) throw new Error("natija tekshiruvdan o'tmadi");
        if (t.kind === "local") {
          await rename(outFile, t.file);
        } else {
          await getR2Client().send(
            new PutObjectCommand({
              Bucket: cfg!.bucket,
              Key: t.key,
              Body: createReadStream(outFile),
              ContentLength: (await stat(outFile)).size,
              ContentType: mimeOf(t.url),
              CacheControl: "public, max-age=31536000, immutable",
            }),
          );
          await rm(outFile, { force: true });
          await rm(got.file, { force: true });
        }
        stats.fixed++;
        console.log(`${label} — ✓ tuzatildi`);
      } catch (e) {
        stats.failed++;
        console.log(`${label} — XATO: ${e instanceof Error ? e.message : String(e)}`);
      }
    }
  } finally {
    await rm(tmp, { recursive: true, force: true });
  }
  console.log(
    `\nNatija: ${DRY ? "tuzatilishi kerak" : "tuzatildi"} ${stats.fixed} · joyida ${stats.ok} · tuzatib bo'lmadi ${stats.skipped} · katta ${stats.big} · topilmadi ${stats.missing} · xato ${stats.failed}`,
  );
  if (stats.failed) process.exitCode = 1;
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
