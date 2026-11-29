#!/usr/bin/env node
// Montajor render skripti: plan.json -> kadr(lar) yoki video.
//   node render.mjs stills --plan plan.json --media DIR --out DIR --times 1.2,3.4 [--scale 0.5] [--debug] [--card N] [--no-video]
//   node render.mjs video  --plan plan.json --media DIR --out out.mp4 [--from 0 --to 10] [--crf 14] [--concurrency 4]
import { bundle } from "@remotion/bundler";
import { ensureBrowser, openBrowser, renderMedia, renderStill, selectComposition } from "@remotion/renderer";
import crypto from "node:crypto";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));

function parseArgs(argv) {
  const out = { _: [] };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a.startsWith("--")) {
      const key = a.slice(2);
      const next = argv[i + 1];
      if (next === undefined || next.startsWith("--")) out[key] = true;
      else {
        out[key] = next;
        i++;
      }
    } else out._.push(a);
  }
  return out;
}

const MIME = {
  ".mp4": "video/mp4", ".mov": "video/quicktime", ".webm": "video/webm", ".mkv": "video/x-matroska",
  ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".webp": "image/webp", ".svg": "image/svg+xml", ".gif": "image/gif",
};

/** Media papkasini 127.0.0.1 da Range bilan beradi (katta videolar bundle'ga ko'chirilmaydi). */
function serveMedia(root) {
  const base = path.resolve(root);
  const server = http.createServer((req, res) => {
    try {
      const rel = decodeURIComponent(new URL(req.url, "http://x").pathname).replace(/^\/+/, "");
      const file = path.resolve(base, rel);
      if (file !== base && !file.startsWith(base + path.sep)) {
        res.writeHead(403).end();
        return;
      }
      const st = fs.statSync(file);
      const type = MIME[path.extname(file).toLowerCase()] ?? "application/octet-stream";
      const range = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range ?? "");
      const head = { "Content-Type": type, "Accept-Ranges": "bytes", "Access-Control-Allow-Origin": "*" };
      if (range) {
        const start = range[1] ? Number(range[1]) : 0;
        const end = range[2] ? Math.min(Number(range[2]), st.size - 1) : st.size - 1;
        res.writeHead(206, { ...head, "Content-Range": `bytes ${start}-${end}/${st.size}`, "Content-Length": end - start + 1 });
        if (req.method === "HEAD") return void res.end();
        fs.createReadStream(file, { start, end }).pipe(res);
      } else {
        res.writeHead(200, { ...head, "Content-Length": st.size });
        if (req.method === "HEAD") return void res.end();
        fs.createReadStream(file).pipe(res);
      }
    } catch {
      res.writeHead(404).end();
    }
  });
  return new Promise((resolve) => server.listen(0, "127.0.0.1", () => resolve({ server, url: `http://127.0.0.1:${server.address().port}` })));
}

/** Manba o'zgarmaguncha webpack bundle qayta ishlatiladi. */
async function getBundle() {
  const hash = crypto.createHash("sha1");
  const walk = (dir) => {
    for (const name of fs.readdirSync(dir).sort()) {
      const p = path.join(dir, name);
      if (fs.statSync(p).isDirectory()) walk(p);
      else hash.update(name).update(fs.readFileSync(p));
    }
  };
  walk(path.join(here, "src"));
  hash.update(fs.readFileSync(path.join(here, "package.json")));
  const cacheRoot = process.env.MONTAJOR_BUNDLE_DIR || path.join(os.tmpdir(), "montajor-bundle");
  const dir = path.join(cacheRoot, hash.digest("hex").slice(0, 16));
  if (fs.existsSync(path.join(dir, "index.html"))) return dir;
  fs.mkdirSync(cacheRoot, { recursive: true });
  const tmp = `${dir}.tmp${process.pid}`;
  await bundle({ entryPoint: path.join(here, "src/index.ts"), outDir: tmp, publicDir: path.join(here, "public") });
  try {
    fs.renameSync(tmp, dir);
  } catch {
    fs.rmSync(tmp, { recursive: true, force: true }); // boshqa jarayon ulgurgan
  }
  return dir;
}

/** Remotion o'zi yuklagan Headless Shell haqiqatan bormi (yarim yuklangan papka hisobga olinmaydi). */
function hasOwnBrowser(dir, depth) {
  if (depth > 5 || !fs.existsSync(dir)) return false;
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (e.isFile() && /^(chrome-headless-shell|headless_shell)(\.exe)?$/.test(e.name)) return true;
    if (e.isDirectory() && hasOwnBrowser(path.join(dir, e.name), depth + 1)) return true;
  }
  return false;
}

/** Brauzer: MONTAJOR_BROWSER → Remotion'ning o'z Headless Shell'i → tizimdagi Chromium → yuklab olish. */
async function getBrowserExecutable() {
  const forced = process.env.MONTAJOR_BROWSER;
  if (forced) return forced;
  if (hasOwnBrowser(path.join(here, "node_modules/.remotion"), 0)) return null;
  for (const root of ["/opt/pw-browsers", "/ms-playwright"]) {
    if (!fs.existsSync(root)) continue;
    for (const dir of fs.readdirSync(root).filter((d) => d.startsWith("chromium_headless_shell")).sort().reverse()) {
      for (const sub of fs.readdirSync(path.join(root, dir))) {
        for (const bin of ["chrome-headless-shell", "headless_shell"]) {
          const cand = path.join(root, dir, sub, bin);
          if (fs.existsSync(cand)) return cand;
        }
      }
    }
  }
  for (const cand of ["/usr/bin/chromium", "/usr/bin/chromium-browser", "/usr/bin/google-chrome"]) if (fs.existsSync(cand)) return cand;
  await ensureBrowser({ logLevel: "error" }); // birinchi marta yuklab oladi (internet kerak)
  return null;
}

const args = parseArgs(process.argv.slice(2));
const cmd = args._[0];
if (!["stills", "video", "boxes"].includes(cmd) || !args.plan || !args.out) {
  console.error("Foydalanish: render.mjs stills|video --plan plan.json --media DIR --out YO'L ...");
  process.exit(2);
}

const plan = JSON.parse(fs.readFileSync(args.plan, "utf8"));
const mediaDir = args.media ? String(args.media) : path.dirname(path.resolve(args.plan));
const { server, url } = await serveMedia(mediaDir);
let browser;
try {
  const serveUrl = await getBundle();
  const browserExecutable = await getBrowserExecutable();
  const chromiumOptions = { gl: process.env.MONTAJOR_GL || "swangle", enableMultiProcessOnLinux: true };
  const inputProps = {
    ...plan,
    mediaBase: url,
    debug: !!args.debug,
    noVideo: !!args["no-video"],
    noOverlay: !!args["no-overlay"],
    ...(args.card !== undefined ? { debugCard: Number(args.card) } : {}),
  };
  browser = await openBrowser("chrome", { browserExecutable, chromiumOptions, logLevel: "error" });
  const composition = await selectComposition({ serveUrl, id: "Reel", inputProps, puppeteerInstance: browser, browserExecutable, chromiumOptions, logLevel: "error" });
  const total = composition.durationInFrames;

  if (cmd === "boxes") {
    // Har karta (va --phrases bilan har subtitr iborasi) alohida, yakuniy o'lchamida — zona o'lchovi uchun.
    fs.mkdirSync(args.out, { recursive: true });
    const scale = args.scale ? Number(args.scale) : 0.25;
    const times = String(args.times ?? "").split(",").filter(Boolean).map(Number);
    const kind = args.phrases ? "phrase" : "box";
    for (let i = 0; i < times.length; i++) {
      const frame = Math.min(total - 1, Math.max(0, Math.round(times[i] * composition.fps)));
      const props = { ...inputProps, debug: true, noVideo: true, ...(args.phrases ? { debugPhrase: i, debugCard: -1 } : { debugCard: i }) };
      await renderStill({
        // Komponent `composition.props` dan o'qiydi — debug bayroqlari shu yerga ham yoziladi.
        composition: { ...composition, props: { ...composition.props, ...props } }, serveUrl, inputProps: props, frame,
        output: path.join(args.out, `${kind}_${String(i).padStart(3, "0")}.png`), scale,
        imageFormat: "png", puppeteerInstance: browser, browserExecutable, chromiumOptions, logLevel: "error", timeoutInMilliseconds: 120000,
      });
    }
    console.log(JSON.stringify({ ok: true, boxes: times.length }));
  } else if (cmd === "stills") {
    const times = String(args.times ?? "0").split(",").map((s) => Number(s.trim())).filter((n) => Number.isFinite(n));
    fs.mkdirSync(args.out, { recursive: true });
    const scale = args.scale ? Number(args.scale) : 0.5;
    const ext = args.debug ? "png" : "jpeg";
    const result = [];
    for (const t of times) {
      const frame = Math.min(total - 1, Math.max(0, Math.round(t * composition.fps)));
      const name = `${args.prefix ?? (args.debug ? "dbg" : "kadr")}_${t.toFixed(2).replace(".", "_")}.${ext === "jpeg" ? "jpg" : "png"}`;
      const output = path.join(args.out, name);
      await renderStill({
        composition, serveUrl, inputProps, frame, output, scale,
        imageFormat: ext, jpegQuality: 82, puppeteerInstance: browser, browserExecutable, chromiumOptions, logLevel: "error",
        timeoutInMilliseconds: 120000,
      });
      result.push({ t, frame, file: output });
    }
    console.log(JSON.stringify({ ok: true, stills: result }));
  } else {
    const from = args.from !== undefined ? Math.max(0, Math.round(Number(args.from) * composition.fps)) : 0;
    const to = args.to !== undefined ? Math.min(total - 1, Math.round(Number(args.to) * composition.fps) - 1) : total - 1;
    const started = Date.now();
    let last = 0;
    await renderMedia({
      composition, serveUrl, inputProps, codec: "h264", outputLocation: args.out,
      frameRange: [from, to], muted: true, crf: args.crf ? Number(args.crf) : 14, pixelFormat: "yuv420p", colorSpace: "bt709",
      x264Preset: args.preset ? String(args.preset) : "medium",
      concurrency: args.concurrency ? Number(args.concurrency) : null,
      puppeteerInstance: browser, browserExecutable, chromiumOptions, logLevel: "error",
      timeoutInMilliseconds: 180000,
      onProgress: ({ progress, renderedFrames }) => {
        const now = Date.now();
        if (now - last < 4000 && progress < 1) return;
        last = now;
        const elapsed = (now - started) / 1000;
        const eta = progress > 0.01 ? Math.round((elapsed / progress) * (1 - progress)) : null;
        console.log(`PROGRESS ${Math.round(progress * 100)}% kadr ${renderedFrames}/${to - from + 1}${eta !== null ? ` qoldi ~${eta}s` : ""}`);
      },
    });
    console.log(JSON.stringify({ ok: true, video: args.out, frames: to - from + 1, seconds: Math.round((Date.now() - started) / 1000) }));
  }
} catch (e) {
  console.error("RENDER XATO:", e?.stack ?? e);
  process.exitCode = 1;
} finally {
  try {
    await browser?.close({ silent: true });
  } catch {}
  server.close();
  server.closeAllConnections?.();
}
