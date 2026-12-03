import "server-only";
import { SignJWT } from "jose";

/**
 * LiveKit video qo'ng'iroq token qatlami — o'z serverimizda joylashtirilgan LiveKit SFU uchun.
 *
 * Sabab (do'st-dasturchi maslahati + O'zR ma'lumot lokalizatsiyasi): qo'ng'iroq oqimi uchinchi
 * tomon (Zoom/Agora) serverlaridan emas, O'ZIMIZNING VPS'da turgan LiveKit orqali o'tadi — media
 * va metama'lumot bizda qoladi. Bepul (faqat server haqi), to'liq nazorat.
 *
 * Token — oddiy HS256 JWT (jose bilan, yangi paketsiz): LiveKit AccessToken aynan shu shaklni kutadi.
 * Imzo = API_SECRET, iss = API_KEY, video grant = qaysi xonaga qo'shilish huquqi.
 *
 * Env (barchasi to'liq bo'lsa qo'ng'iroq yoqiladi, aks holda tugma umuman ko'rinmaydi — Google kirish naqshi):
 *  - LIVEKIT_URL           wss://livekit.kasbegalari.uz (brauzer ulanadigan WS manzil, NEXT_PUBLIC ham)
 *  - LIVEKIT_API_KEY       LiveKit API kaliti (server, serverga chiqmaydi)
 *  - LIVEKIT_API_SECRET    LiveKit API siri (server, hech qachon klientga bermaymiz)
 *
 * NEXT_PUBLIC_LIVEKIT_URL — klientga WS manzilni ko'rsatish uchun (sir emas, faqat manzil).
 */

const API_KEY = process.env.LIVEKIT_API_KEY;
const API_SECRET = process.env.LIVEKIT_API_SECRET;
/** Server ↔ klient uchun bitta manzil: avval ommaviy (NEXT_PUBLIC), keyin server-only */
export const LIVEKIT_WS_URL = process.env.NEXT_PUBLIC_LIVEKIT_URL ?? process.env.LIVEKIT_URL ?? "";

/** Qo'ng'iroq yoqilganmi — uchala sir ham to'liq bo'lsa (aks holda UI tugmani yashiradi) */
export function isCallEnabled(): boolean {
  return Boolean(API_KEY && API_SECRET && LIVEKIT_WS_URL);
}

/** Video grant — LiveKit JWT ichidagi "video" klaymi (qaysi xona, qanday huquq) */
type VideoGrant = {
  room: string;
  roomJoin: boolean;
  canPublish: boolean;
  canSubscribe: boolean;
  canPublishData: boolean;
  /** Jonli efir: tomoshabin o'z atributini («qo'l ko'tardi») yangilay oladi */
  canUpdateOwnMetadata?: boolean;
  /** Ruxsat etilgan manbalar (bo'sh/yo'q — hammasi) */
  canPublishSources?: string[];
};

/**
 * Bitta ishtirokchi uchun xonaga kirish tokeni (6 soat amal qiladi).
 * `identity` — foydalanuvchi id (xonada noyob), `name` — ko'rinadigan ism, `room` — xona nomi.
 * Huquqlar: xonaga qo'shilish + ovoz/video chiqarish + obuna + data (chat/reaksiya).
 */
export async function mintCallToken(opts: { identity: string; name: string; room: string; /** false = faqat tomosha (jonli efir tomoshabini) */ publish?: boolean; /** jonli efir: atribut (qo'l ko'tarish) huquqi */ live?: boolean; /** sahnadagi tomoshabin: false — faqat mikrofon */ video?: boolean }): Promise<string> {
  if (!API_KEY || !API_SECRET) throw new Error("LIVEKIT_API_KEY/SECRET sozlanmagan");
  const grant: VideoGrant = { room: opts.room, roomJoin: true, canPublish: opts.publish !== false, canSubscribe: true, canPublishData: true, ...(opts.live ? { canUpdateOwnMetadata: true } : {}), ...(opts.video === false ? { canPublishSources: ["microphone"] } : {}) };
  const secret = new TextEncoder().encode(API_SECRET);
  // LiveKit token: iss = API_KEY, sub = identity, video = grant. jti noyob bo'lishi tavsiya etiladi.
  return new SignJWT({ video: grant, name: opts.name, metadata: "" })
    .setProtectedHeader({ alg: "HS256" })
    .setIssuer(API_KEY)
    .setSubject(opts.identity)
    .setJti(opts.identity)
    .setIssuedAt()
    // Token faqat ULANISH paytida tekshiriladi (ulangan seans muddat o'tgach ham davom etadi; uzilsa mijoz yangisini so'raydi).
    // Qisqa muddat SHART (7-audit): 6 soatlik token bilan efirdan chiqarilgan/taqiqlangan odam o'sha token orqali qayta kira olardi —
    // yangi token esa `liveAccess` taqiqni tekshirgach beriladi.
    .setExpirationTime("10m")
    .sign(secret);
}

/** DM suhbati uchun xona nomi (ikkala tomon bir xil nom oladi) */
export function dmRoom(conversationId: string): string {
  return `dm_${conversationId}`;
}

/** Guruh/jamoa qo'ng'irog'i uchun xona nomi */
export function groupRoom(slug: string): string {
  return `group_${slug}`;
}

/** Jonli efir xonasi nomi */
export function liveRoom(streamId: string): string {
  return `live_${streamId}`;
}

/**
 * LiveKit server API (Twirp/JSON): efirni boshqarish — tomoshabinni chiqarish, sahnaga chiqarish/tushirish, xonani yopish.
 * Admin tokeni (roomAdmin) qisqa muddatli, faqat shu xona uchun.
 */
async function roomAdmin(room: string, method: string, body: Record<string, unknown>, service = "RoomService", withRoom = true): Promise<Record<string, unknown>> {
  if (!API_KEY || !API_SECRET) throw new Error("LIVEKIT sozlanmagan");
  const secret = new TextEncoder().encode(API_SECRET);
  const token = await new SignJWT({ video: { room, roomAdmin: true, roomCreate: true, roomRecord: true } })
    .setProtectedHeader({ alg: "HS256" })
    .setIssuer(API_KEY)
    .setSubject("server")
    .setIssuedAt()
    .setExpirationTime("1m")
    .sign(secret);
  const base = LIVEKIT_WS_URL.replace(/^wss:/, "https:").replace(/^ws:/, "http:");
  const res = await fetch(`${base}/twirp/livekit.${service}/${method}`, {
    method: "POST",
    headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
    body: JSON.stringify(withRoom ? { room, ...body } : body),
    cache: "no-store",
  });
  // 404 (xona/ishtirokchi allaqachon yo'q) — xato emas
  if (!res.ok && res.status !== 404) throw new Error(`LiveKit ${method}: ${res.status}`);
  return res.ok ? ((await res.json().catch(() => ({}))) as Record<string, unknown>) : {};
}

/** Xonadagi ishtirokchilar identity'lari (xona yo'q bo'lsa bo'sh) */
export async function listIdentities(room: string): Promise<string[]> {
  const r = (await roomAdmin(room, "ListParticipants", {})) as { participants?: { identity: string }[] };
  return (r.participants ?? []).map((p) => p.identity);
}

/** Ishtirokchi mikrofonini majburan o'chirish (boshlovchi) */
export async function muteTrack(room: string, identity: string, trackSid: string): Promise<void> {
  await roomAdmin(room, "MutePublishedTrack", { identity, track_sid: trackSid, muted: true });
}

export const removeParticipant = (room: string, identity: string) => roomAdmin(room, "RemoveParticipant", { identity }).then(() => undefined);
export const closeRoom = (room: string) => roomAdmin(room, "DeleteRoom", {}).then(() => undefined);
/** Sahna manbalari: faqat ovoz yoki ovoz + kamera + ekran ulashish (LiveKit TrackSource nomlari) */
const STAGE_SOURCES = { audio: ["MICROPHONE"], video: ["MICROPHONE", "CAMERA", "SCREEN_SHARE", "SCREEN_SHARE_AUDIO"] } as const;
/** Sahnaga chiqarish (mikrofon, `video` bo'lsa kamera ham) yoki tushirish; `stage` atributi ro'yxatda ko'rsatish uchun */
export const setStage = (room: string, identity: string, on: boolean, video = true) =>
  roomAdmin(room, "UpdateParticipant", {
    identity,
    permission: { can_subscribe: true, can_publish: on, can_publish_data: true, can_publish_sources: on ? STAGE_SOURCES[video ? "video" : "audio"] : [], can_update_metadata: true },
    attributes: { stage: on ? (video ? "video" : "audio") : "", hand: "" },
  }).then(() => undefined);

/**
 * Efir yozuvi: LiveKit Egress (RoomComposite, MP4) → bizning R2 bucket'ga. R2 sozlanmagan bo'lsa chaqirilmaydi.
 * Natija: egressId. Fayl `filepath` kaliti bilan R2'da paydo bo'ladi (ommaviy URL — r2PublicUrl).
 */
export async function startRoomRecording(room: string, filepath: string, s3: { accessKey: string; secret: string; endpoint: string; bucket: string }): Promise<string> {
  const r = (await roomAdmin(
    room,
    "StartRoomCompositeEgress",
    { room_name: room, layout: "speaker", preset: "H264_1080P_30", file_outputs: [{ file_type: "MP4", filepath, s3: { access_key: s3.accessKey, secret: s3.secret, region: "auto", endpoint: s3.endpoint, bucket: s3.bucket, force_path_style: true } }] },
    "Egress",
    false,
  )) as { egress_id?: string; egressId?: string };
  const id = r.egress_id ?? r.egressId;
  if (!id) throw new Error("Egress boshlanmadi");
  return id;
}

export const stopRecording = (room: string, egressId: string) => roomAdmin(room, "StopEgress", { egress_id: egressId }, "Egress", false).then(() => undefined);

/**
 * Efir yozuvi xizmatining o'z-o'zini tekshiruvi (5-audit, admin «Tizim holati»): LiveKit + R2 sozlangan bo'lsa
 * Egress `ListEgress` (bo'sh so'rov — hech narsa boshlanmaydi) 5 soniya ichida javob beradimi.
 * `configured=false` — R2 yoki LiveKit env'lari yo'q (yozuv tugmasi ham chiqmaydi); `reachable=false` + `error` — xizmat javob bermadi.
 */
export async function egressHealth(r2Configured: boolean): Promise<{ configured: boolean; reachable: boolean | null; error?: string }> {
  const configured = Boolean(API_KEY && API_SECRET && LIVEKIT_WS_URL && r2Configured);
  if (!configured) return { configured: false, reachable: null };
  try {
    const secret = new TextEncoder().encode(API_SECRET!);
    const token = await new SignJWT({ video: { roomAdmin: true, roomRecord: true } }).setProtectedHeader({ alg: "HS256" }).setIssuer(API_KEY!).setSubject("server").setIssuedAt().setExpirationTime("1m").sign(secret);
    const base = LIVEKIT_WS_URL.replace(/^wss:/, "https:").replace(/^ws:/, "http:");
    const res = await fetch(`${base}/twirp/livekit.Egress/ListEgress`, {
      method: "POST",
      headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
      body: JSON.stringify({ active: true }),
      cache: "no-store",
      signal: AbortSignal.timeout(5000),
    });
    // livekit-server --dev'da egress xizmati yo'q — 501/404 keladi: sozlangan, lekin xizmat yo'q
    if (!res.ok) return { configured: true, reachable: false, error: `HTTP ${res.status}` };
    return { configured: true, reachable: true };
  } catch (e) {
    return { configured: true, reachable: false, error: e instanceof Error ? (e.name === "TimeoutError" ? "Vaqt tugadi (5 s)" : e.message) : "Xato" };
  }
}

export type EgressInfo = { status: string; seconds: number | null };
/** Egress holati: ACTIVE | ENDING | COMPLETE | FAILED | ABORTED | LIMIT_REACHED (matn yoki raqam bo'lishi mumkin) */
export async function egressInfo(room: string, egressId: string): Promise<EgressInfo | null> {
  const r = (await roomAdmin(room, "ListEgress", { egress_id: egressId }, "Egress", false)) as { items?: { status?: string | number; file_results?: { duration?: string | number }[]; fileResults?: { duration?: string | number }[] }[] };
  const it = r.items?.[0];
  if (!it) return null;
  const NUM = ["STARTING", "ACTIVE", "ENDING", "COMPLETE", "FAILED", "ABORTED", "LIMIT_REACHED"];
  const status = typeof it.status === "number" ? (NUM[it.status] ?? String(it.status)) : String(it.status ?? "").replace("EGRESS_", "");
  const dur = (it.file_results ?? it.fileResults)?.[0]?.duration;
  // duration — nanosekund (string)
  const seconds = dur ? Math.max(1, Math.round(Number(dur) / 1e9)) : null;
  return { status, seconds };
}
