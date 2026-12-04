"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import {
  LiveKitRoom,
  RoomAudioRenderer,
  VideoTrack,
  isTrackReference,
  useChat,
  useConnectionQualityIndicator,
  useConnectionState,
  useIsSpeaking,
  useLocalParticipant,
  useLocalParticipantPermissions,
  useParticipantAttributes,
  useParticipants,
  useTracks,
  type TrackReferenceOrPlaceholder,
} from "@livekit/components-react";
import { ConnectionQuality, ConnectionState, DisconnectReason, RemoteTrackPublication, Room, RoomOptions, ScreenSharePresets, Track, VideoPreset, VideoPresets, VideoQuality, type Participant } from "livekit-client";
import { Captions, Circle, Gauge, MoreHorizontal, Hand, HelpCircle, Link2, Loader2, Signal, SignalLow, MessageSquare, Mic, MicOff, MonitorUp, PhoneOff, Pencil, Send, Sparkles, SwitchCamera, SlidersHorizontal, UserX, Users, Video, VideoOff, X, Presentation } from "lucide-react";
import { cn } from "@/lib/utils";
import { useScrollLock } from "@/components/motion/useScrollLock";
import { LiveQA } from "./LiveQA";
import { LiveGate, type Gate } from "./LiveGate";
import { LIVE_REACTIONS, ReactionButton, ReactionLayer, useLiveReactions } from "./LiveReactions";
import { EmojiSticker } from "@/components/social/EmojiSticker";
import { CaptionBar, CaptionButton, captionsSupported, useLiveCaptions } from "./LiveCaptions";
import { LiveWhiteboard } from "./LiveWhiteboard";
import { CohostToggle, HostTools } from "./LiveHostTools";
import { useVirtualBg, type BgMode } from "./useVirtualBg";

type Conn = {
  url: string;
  token: string;
  host: boolean;
  /** Boshlovchi yoki hammuallif — moderatsiya va gapirish huquqi */
  moderator: boolean;
  hostId: string;
  title: string;
  recording?: string;
  canRecord?: boolean;
  /** Kichik xonada bo'lsa — xona nomi */
  breakout: string | null;
  waitingRoom: boolean;
  hasPasscode: boolean;
  /** Faqat boshqaruvchiga: amaldagi kod */
  passcode?: string | null;
  breakoutOpen: boolean;
  startedAt: number;
};
type TokenResp = (Conn & { gate: "open" }) | { gate: Gate; title: string };
type Panel = "chat" | "people" | "qa" | "host" | null;
type HostTab = "navbat" | "xonalar" | "davomat" | "kirish";
type Devices = { video: boolean; audio: boolean; videoId?: string; audioId?: string };

/**
 * Sifat (2026-12-03, efirda qotish/ovoz uzilishi shikoyatidan keyin): boshlovchining YUKLASH tezligi hammaning tajribasini
 * belgilaydi — ilgari 1080p/4.5 Mbit + ekran 5 Mbit (jami ~10 Mbit yuklash) uy internetida tiqilib, kadr qotib, ovoz
 * uzilardi. Endi kamera 720p/30 (kompyuter 1.7 Mbit, telefon 1.2 Mbit) + simulcast 360p/180p (kuchsiz tomoshabin pastki
 * qatlamni oladi), ekran 1080p/15 (2.5 Mbit) + 720p qatlam. DTX O'CHIQ — sukutda paketlarni to'xtatib, so'z boshlarini
 * kesardi. Tomoshabinda adaptiveStream, dynacast — hech kim ko'rmayotgan qatlam kodlanmaydi.
 */
/**
 * Tomoshabin sifat tanlovi (2026-11-03): «auto» — LiveKit adaptiveStream (katak o'lchamiga qarab o'zi tanlaydi);
 * qo'lda (high/medium/low) — adaptiveStream O'CHIRILADI (yoqilganda setVideoQuality ishlamaydi) va har bir masofaviy
 * video publikatsiyaga simulcast qatlami qo'lda beriladi. Tanlov localStorage'da; auto ↔ qo'lda almashganda xona qayta ulanadi.
 */
export type QualityPref = "auto" | "high" | "medium" | "low";
const QUALITY_KEY = "kasb_live_quality";
const QUALITY_LABEL: Record<QualityPref, string> = { auto: "Avto", high: "Yuqori", medium: "O'rta", low: "Past" };
// Simulcast qatlamlari: boshlovchi kuchli kompyuterda 1080/720/360, telefonda 720/360 — shuning uchun aniq piksel emas, daraja ko'rsatiladi
const QUALITY_HINT: Record<QualityPref, string> = { auto: "internetga qarab", high: "eng yuqori qatlam", medium: "o'rtacha", low: "eng past · tejamkor" };
const QUALITY_LK: Record<Exclude<QualityPref, "auto">, VideoQuality> = { high: VideoQuality.HIGH, medium: VideoQuality.MEDIUM, low: VideoQuality.LOW };
function readQualityPref(): QualityPref {
  try {
    const v = localStorage.getItem(QUALITY_KEY);
    return v === "high" || v === "medium" || v === "low" ? v : "auto";
  } catch {
    return "auto";
  }
}

function roomOptions(pref: QualityPref = "auto"): RoomOptions {
  const mobile = typeof navigator !== "undefined" && /Mobi|Android|iPhone|iPad/i.test(navigator.userAgent);
  return {
    adaptiveStream: pref === "auto",
    dynacast: true,
    videoCaptureDefaults: { resolution: VideoPresets.h720.resolution, facingMode: "user" },
    audioCaptureDefaults: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
    publishDefaults: {
      simulcast: true,
      videoEncoding: { maxBitrate: mobile ? 1_200_000 : 1_700_000, maxFramerate: 30 },
      videoSimulcastLayers: [VideoPresets.h180, VideoPresets.h360],
      screenShareEncoding: ScreenSharePresets.h1080fps15.encoding,
      screenShareSimulcastLayers: [new VideoPreset(1280, 720, 800_000, 15)],
      dtx: false,
    },
  };
}

const nameOf = (p: Participant) => p.name || "Ishtirokchi";

/**
 * Jonli efir (Zoom uslubida): markazda boshlovchi/ekran, pastda sahnadagi ishtirokchilar lentasi,
 * pastki boshqaruv paneli (mikrofon · kamera · ekran · qo'l · ishtirokchilar · chat · chiqish),
 * yon panel: chat va ishtirokchilar ro'yxati (boshlovchi: gapirishga ruxsat / chiqarish).
 * Portal (z-135) — sahifa ichida `fixed` transform tuzog'iga tushmaydi.
 */
export function LiveRoomOverlay({ streamId, onClose }: { streamId: string; onClose: () => void }) {
  const [conn, setConn] = useState<Conn | null>(null);
  const [gate, setGate] = useState<{ gate: Gate; title: string } | null>(null);
  const [gateBusy, setGateBusy] = useState(false);
  const [moving, setMoving] = useState(false);
  const [error, setError] = useState("");
  const [bye, setBye] = useState("");
  const [note, setNote] = useState("");
  const [dev, setDev] = useState<Devices | null>(null);
  const [qualityPref, setQualityPrefState] = useState<QualityPref>("auto");
  useEffect(() => setQualityPrefState(readQualityPref()), []);
  const options = useMemo(() => roomOptions(qualityPref), [qualityPref]);
  // auto ↔ qo'lda almashganda LiveKitRoom qayta o'rnatiladi (key) — bu uzilish «chiqish» emas
  const switching = useRef(false);
  const setQualityPref = useCallback((q: QualityPref) => {
    try {
      localStorage.setItem(QUALITY_KEY, q);
    } catch {}
    setQualityPrefState((prev) => {
      if ((prev === "auto") !== (q === "auto")) switching.current = true;
      return q;
    });
  }, []);
  // Xabarlar efir oynasi ichida (umumiy toast boshqaruv tugmalarini to'sib qo'yardi)
  const flash = useCallback((t: string) => {
    setNote(t);
    window.setTimeout(() => setNote(""), 4500);
  }, []);
  const peak = useRef(0);
  const closed = useRef(false);
  useScrollLock(true);

  /**
   * Tokenni so'rash. Darvoza (kod/kutish xonasi) yopiq bo'lsa `gate` qo'yiladi, token berilmaydi.
   * Kichik xonaga ko'chirilganda ham aynan shu chaqiriq ishlaydi — yangi xona tokeni keladi.
   */
  const connect = useCallback(
    async (passcode?: string, silent = false): Promise<boolean> => {
      setGateBusy(true);
      try {
        const r = await fetch(`/api/live/${streamId}/token`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ passcode }) });
        const j = (await r.json().catch(() => ({}))) as { data?: TokenResp; error?: string };
        if (!r.ok || !j.data) {
          if (!silent) setError(j.error || "Efirga ulanib bo'lmadi");
          return false;
        }
        if (j.data.gate !== "open") {
          setGate({ gate: j.data.gate, title: j.data.title });
          setConn(null);
          return false;
        }
        setGate(null);
        setConn(j.data);
        return true;
      } catch {
        if (!silent) setError("Tarmoq xatosi");
        return false;
      } finally {
        setGateBusy(false);
      }
    },
    [streamId],
  );

  useEffect(() => {
    void connect();
  }, [connect]);

  const leave = useCallback(
    async (endStream: boolean) => {
      if (closed.current) return;
      closed.current = true;
      if (endStream) await fetch(`/api/live/${streamId}`, { method: "DELETE", headers: { "content-type": "application/json" }, body: JSON.stringify({ peak: peak.current }) }).catch(() => undefined);
      onClose();
    },
    [streamId, onClose],
  );

  /**
   * Uzilish: xona o'chirilgan yoki chiqarib yuborilgan bo'lsa tokenni qayta so'raymiz —
   * kichik xonaga ko'chirish ham xuddi shunday ko'rinadi (yangi token → yangi xona).
   * Token kelmasa haqiqiy sabab ko'rsatiladi.
   */
  function onDisconnected(reason?: DisconnectReason) {
    if (closed.current) return;
    if (switching.current) {
      switching.current = false;
      return;
    }
    if (reason === DisconnectReason.PARTICIPANT_REMOVED || reason === DisconnectReason.ROOM_DELETED) {
      if (conn?.host && reason === DisconnectReason.ROOM_DELETED) return void leave(false);
      setMoving(true);
      void connect(undefined, true).then((okNow) => {
        setMoving(false);
        if (!okNow) setBye(reason === DisconnectReason.PARTICIPANT_REMOVED ? "Boshlovchi sizni efirdan chiqardi" : "Efir tugadi");
      });
      return;
    }
    void leave(Boolean(conn?.host));
  }

  if (typeof document === "undefined") return null;
  const msg = error || bye;
  return createPortal(
    <div role="dialog" aria-modal="true" aria-label="Jonli efir" className="fixed inset-0 z-[135] bg-[#0b0b0d] text-white" data-theme="dark">
      {msg ? (
        <div className="grid h-full place-items-center p-6 text-center">
          <div>
            <p className="text-[16px] font-semibold">{msg}</p>
            <button type="button" className="btn-accent mt-4 h-10 px-5" onClick={() => void leave(false)}>
              Yopish
            </button>
          </div>
        </div>
      ) : gate ? (
        <LiveGate gate={gate.gate} title={gate.title} busy={gateBusy} onRetry={(code) => void connect(code, true)} onClose={() => void leave(false)} />
      ) : !conn || moving ? (
        <div className="grid h-full place-items-center">
          <div className="text-center">
            <Loader2 className="mx-auto animate-spin" />
            {moving && <p className="mt-3 text-[13.5px] text-white/60">Xonaga ko&apos;chirilmoqda…</p>}
          </div>
        </div>
      ) : conn.host && !dev ? (
        <PreJoin title={conn.title} onCancel={() => void leave(true)} onReady={setDev} />
      ) : (
        <LiveKitRoom key={`${conn.token.slice(-28)}:${qualityPref === "auto" ? "a" : "m"}`} serverUrl={conn.url} token={conn.token} connect options={options} video={conn.host && dev?.video ? { deviceId: dev.videoId } : false} audio={conn.host && dev?.audio ? { deviceId: dev.audioId } : false} onDisconnected={onDisconnected} onMediaDeviceFailure={() => flash("Kamera yoki mikrofonga ruxsat berilmadi — brauzer sozlamalaridan ruxsat bering")} className="absolute inset-0">
          <Stage conn={conn} streamId={streamId} flash={flash} peak={peak} qualityPref={qualityPref} setQualityPref={setQualityPref} onLeave={() => void leave(false)} onEnd={() => void leave(true)} />
          <RoomAudioRenderer />
          {note && (
            <p role="status" className="pointer-events-none absolute inset-x-4 top-14 z-20 mx-auto w-fit max-w-[90%] rounded-xl bg-white px-4 py-2.5 text-center text-[13.5px] font-semibold text-black shadow-lg">
              {note}
            </p>
          )}
        </LiveKitRoom>
      )}
    </div>,
    document.body,
  );
}

function Initial({ name, size = 64 }: { name: string; size?: number }) {
  const hue = [...name].reduce((a, c) => a + c.charCodeAt(0), 0) % 360;
  return (
    <span className="grid place-items-center rounded-full font-bold text-white" style={{ width: size, height: size, fontSize: size * 0.4, background: `hsl(${hue} 45% 38%)` }}>
      {(name.trim()[0] ?? "?").toUpperCase()}
    </span>
  );
}

/** Bitta tomosha katagi: video yoki bosh harf, ism, ovoz holati, gapirganda yashil kontur */
function Tile({ tref, small, onPin, pinned }: { tref: TrackReferenceOrPlaceholder; small?: boolean; onPin?: () => void; pinned?: boolean }) {
  const p = tref.participant;
  const speaking = useIsSpeaking(p);
  const { attributes } = useParticipantAttributes({ participant: p });
  const hasVideo = isTrackReference(tref) && !tref.publication.isMuted;
  const isScreen = tref.source === Track.Source.ScreenShare;
  return (
    <div
      onClick={onPin}
      className={cn("relative overflow-hidden rounded-xl bg-[#17171a] transition-shadow", small ? "h-full w-[150px] shrink-0 cursor-pointer sm:w-[176px]" : "h-full w-full", speaking && "ring-[3px] ring-success", pinned && "ring-2 ring-white/70")}
    >
      {hasVideo ? (
        <VideoTrack trackRef={tref} className={cn("h-full w-full", isScreen || !small ? "object-contain" : "object-cover", p.isLocal && !isScreen && "-scale-x-100")} />
      ) : (
        <div className="grid h-full w-full place-items-center">
          <Initial name={nameOf(p)} size={small ? 44 : 88} />
        </div>
      )}
      <span className="absolute bottom-1.5 left-1.5 flex max-w-[90%] items-center gap-1 rounded-md bg-black/55 px-2 py-0.5 text-[12px] font-medium backdrop-blur">
        {!p.isMicrophoneEnabled && <MicOff size={11} className="shrink-0 text-danger" />}
        <span className="truncate">{nameOf(p)}{p.isLocal ? " (siz)" : ""}{isScreen ? " — ekran" : ""}</span>
      </span>
      {attributes?.hand === "1" && <Hand size={16} className="absolute right-2 top-2 text-[#ffcf40]" />}
    </div>
  );
}

function Stage({ conn, streamId, flash, peak, qualityPref, setQualityPref, onLeave, onEnd }: { conn: Conn; streamId: string; flash: (t: string) => void; peak: React.MutableRefObject<number>; qualityPref: QualityPref; setQualityPref: (q: QualityPref) => void; onLeave: () => void; onEnd: () => void }) {
  const { localParticipant, isMicrophoneEnabled, isCameraEnabled, isScreenShareEnabled } = useLocalParticipant();
  const perms = useLocalParticipantPermissions();
  const canPublish = Boolean(perms?.canPublish);
  // Kamera ruxsati: manbalar ro'yxati bo'sh — hammasi; aks holda CAMERA (=1) bo'lishi kerak (boshlovchi «faqat ovoz» bergan bo'lishi mumkin)
  const canVideo = canPublish && sourceAllowed(perms?.canPublishSources, CAMERA_SOURCE);
  const everyone = useParticipants();
  const { attributes: myAttrs } = useParticipantAttributes({ participant: localParticipant });
  const handUp = myAttrs?.hand === "1";
  const tracks = useTracks([{ source: Track.Source.Camera, withPlaceholder: true }, { source: Track.Source.ScreenShare, withPlaceholder: false }]);
  const { chatMessages, send, isSending } = useChat();

  const connection = useConnectionState();
  const { quality } = useConnectionQualityIndicator({ participant: localParticipant });
  const [rec, setRec] = useState(conn.recording === "recording");
  const [panel, setPanel] = useState<Panel>(null);
  const [hostTab, setHostTab] = useState<HostTab>("navbat");
  const [pin, setPin] = useState<string | null>(null);
  const [elapsed, setElapsed] = useState(0);
  const [text, setText] = useState("");
  const [history, setHistory] = useState<{ id: string; name: string; body: string }[]>([]);
  const [cams, setCams] = useState(0);
  // Zoom qo'shimchalari
  const [cohosts, setCohosts] = useState<string[]>([]);
  const [waitingCount, setWaitingCount] = useState(0);
  const [rules, setRules] = useState({ waitingRoom: conn.waitingRoom, passcode: conn.passcode ?? null });
  const [breakoutOpen, setBreakoutOpen] = useState(conn.breakoutOpen);
  const [board, setBoard] = useState(false);
  const [bgMenu, setBgMenu] = useState(false);
  const [qMenu, setQMenu] = useState(false);
  const [more, setMore] = useState(false);
  useEffect(() => {
    if (!more) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setMore(false);
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [more]);
  // Qo'lda sifat: har bir masofaviy video publikatsiyaga simulcast qatlami (yangi trek kelganda ham)
  useEffect(() => {
    if (qualityPref === "auto") return;
    for (const t of tracks) {
      const pub = t.publication;
      if (pub instanceof RemoteTrackPublication && pub.kind === Track.Kind.Video) pub.setVideoQuality(QUALITY_LK[qualityPref]);
    }
  }, [qualityPref, tracks]);
  const listRef = useRef<HTMLUListElement>(null);
  const wasStage = useRef(canPublish);
  const wasVideo = useRef(canVideo);
  const [invite, setInvite] = useState<null | { video: boolean }>(null);
  const canShare = typeof navigator !== "undefined" && typeof navigator.mediaDevices?.getDisplayMedia === "function";
  const { items: reactions, react } = useLiveReactions();
  const caps = useLiveCaptions({ streamId, speak: canPublish, startedAt: conn.startedAt });
  const bg = useVirtualBg(localParticipant, flash);
  const canDrawBoard = conn.moderator || canPublish;

  // Chat tarixi (kech kirganlar oldingi xabarlarni ko'radi)
  useEffect(() => {
    let alive = true;
    void fetch(`/api/live/${streamId}/chat`)
      .then((r) => r.json())
      .then((j: { data?: { items: { id: string; name: string; body: string }[] } }) => alive && setHistory(j.data?.items ?? []))
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, [streamId]);
  // Keng ekranda chat avtomatik ochiq
  useEffect(() => {
    if (window.matchMedia("(min-width: 1024px)").matches) setPanel("chat");
  }, []);
  // Hammuallif ro'yxati (ro'yxatdagi belgilar uchun)
  useEffect(() => {
    let alive = true;
    void fetch(`/api/live/${streamId}/hammuallif`)
      .then((r) => r.json())
      .then((j: { data?: { items: string[] } }) => alive && setCohosts(j.data?.items ?? []))
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, [streamId]);
  // Davomat: har 60 s «tirik» signal (brauzer yopilsa oxirgi signal chiqish vaqti bo'ladi)
  useEffect(() => {
    const ping = () => void fetch(`/api/live/${streamId}/davomat`, { method: "POST", keepalive: true }).catch(() => undefined);
    const t = window.setInterval(ping, 60_000);
    return () => {
      window.clearInterval(t);
      ping();
    };
  }, [streamId]);
  // Navbatdagilar soni (boshqaruvchi panelni ochmasa ham belgi ko'rinadi)
  useEffect(() => {
    if (!conn.moderator || !rules.waitingRoom) return;
    let alive = true;
    const load = () =>
      void fetch(`/api/live/${streamId}/navbat`)
        .then((r) => r.json())
        .then((j: { data?: { items: unknown[] } }) => alive && setWaitingCount(j.data?.items.length ?? 0))
        .catch(() => undefined);
    load();
    const t = window.setInterval(load, 8000);
    return () => {
      alive = false;
      window.clearInterval(t);
    };
  }, [streamId, conn.moderator, rules.waitingRoom]);
  useEffect(() => {
    peak.current = Math.max(peak.current, everyone.length - 1);
  }, [everyone.length, peak]);
  useEffect(() => {
    const t0 = Date.now();
    const id = setInterval(() => setElapsed(Math.floor((Date.now() - t0) / 1000)), 1000);
    return () => clearInterval(id);
  }, []);
  useEffect(() => {
    listRef.current?.scrollTo({ top: listRef.current.scrollHeight });
  }, [chatMessages.length, history.length, panel]);
  // Sahnaga chiqarilganda / tushirilganda xabar
  useEffect(() => {
    if (!conn.moderator) {
      if (canPublish && !wasStage.current) setInvite({ video: canVideo });
      else if (canPublish && canVideo && !wasVideo.current) setInvite({ video: true });
      else if (canPublish && !canVideo && wasVideo.current) {
        setInvite(null);
        flash("Boshlovchi videoni o'chirdi — faqat ovoz bilan gapirasiz");
      } else if (!canPublish && wasStage.current) {
        setInvite(null);
        flash("Sahnadan tushirildingiz");
        void localParticipant.setAttributes({ hand: "" }).catch(() => undefined);
      }
    }
    wasStage.current = canPublish;
    wasVideo.current = canVideo;
  }, [canPublish, canVideo, conn.moderator, localParticipant, flash]);

  /** Taklifni qabul qilish: bosish (foydalanuvchi harakati) brauzer ruxsat oynasini ochadi */
  async function acceptInvite(withCam: boolean) {
    setInvite(null);
    try {
      await localParticipant.setMicrophoneEnabled(true);
      if (withCam) await localParticipant.setCameraEnabled(true);
    } catch {
      flash("Ruxsat berilmadi — brauzer sozlamalarida mikrofon/kamerani yoqing");
    }
  }
  useEffect(() => {
    if (!canPublish) return;
    let alive = true;
    void Room.getLocalDevices("videoinput").then((d) => alive && setCams(d.length)).catch(() => undefined);
    return () => {
      alive = false;
    };
  }, [canPublish, isCameraEnabled]);
  // Telefon ekrani o'chib qolmasin
  useEffect(() => {
    let lock: WakeLockSentinel | null = null;
    const ask = () => void navigator.wakeLock?.request("screen").then((l) => (lock = l)).catch(() => undefined);
    ask();
    const vis = () => document.visibilityState === "visible" && ask();
    document.addEventListener("visibilitychange", vis);
    return () => {
      document.removeEventListener("visibilitychange", vis);
      void lock?.release().catch(() => undefined);
    };
  }, []);

  // Sahnadagi kataklar: kamera (publish huquqi borlar) + ekran ulashish
  const stageTiles = tracks.filter((t) => (t.source === Track.Source.ScreenShare ? isTrackReference(t) && !t.publication.isMuted : Boolean(t.participant.permissions?.canPublish) || t.participant.identity === conn.hostId));
  const screen = stageTiles.find((t) => t.source === Track.Source.ScreenShare);
  const hostTile = stageTiles.find((t) => t.participant.identity === conn.hostId && t.source === Track.Source.Camera);
  const keyOf = (t: TrackReferenceOrPlaceholder) => `${t.participant.identity}:${t.source}`;
  const pinned = pin ? stageTiles.find((t) => keyOf(t) === pin) : undefined;
  const main = pinned ?? screen ?? hostTile ?? stageTiles[0];
  const strip = stageTiles.filter((t) => t !== main);

  const mm = String(Math.floor(elapsed / 60)).padStart(2, "0");
  const ss = String(elapsed % 60).padStart(2, "0");
  const toggle = (on: boolean, fn: (v: boolean) => Promise<unknown>) => void fn(!on).catch(() => flash("Ruxsat berilmadi — brauzer sozlamalarini tekshiring"));
  const toggleHand = () => void localParticipant.setAttributes({ hand: handUp ? "" : "1" }).catch(() => undefined);
  const pickQuality = (q: QualityPref) => {
    setQualityPref(q);
    flash(q === "auto" ? "Sifat: avtomatik" : `Sifat: ${QUALITY_LABEL[q]} (${QUALITY_HINT[q]})`);
  };

  async function flip() {
    try {
      const list = await Room.getLocalDevices("videoinput");
      if (list.length < 2) return;
      const cur = localParticipant.getTrackPublication(Track.Source.Camera)?.track?.mediaStreamTrack.getSettings().deviceId;
      const i = list.findIndex((d) => d.deviceId === cur);
      await localParticipant.setCameraEnabled(false);
      await localParticipant.setCameraEnabled(true, { deviceId: list[(i + 1) % list.length].deviceId });
    } catch {
      flash("Kamerani almashtirib bo'lmadi");
    }
  }

  async function startRec() {
    try {
      const r = await fetch(`/api/live/${streamId}/recording`, { method: "POST" });
      if (!r.ok) throw new Error(((await r.json()) as { error?: string }).error || "Xatolik");
      setRec(true);
      flash("Yozib olish boshlandi — efir tugagach yozuv ustoz bo'limida paydo bo'ladi");
    } catch (e) {
      flash(e instanceof Error ? e.message : "Yozib olib bo'lmadi");
    }
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const t = text.trim();
    if (!t) return;
    setText("");
    // Tarixga yozish (taqiqlangan bo'lsa server rad etadi) + realtime LiveKit data kanali
    const saved = await fetch(`/api/live/${streamId}/chat`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ body: t }) }).catch(() => null);
    if (saved && !saved.ok) return flash("Xabar yuborilmadi");
    await send(t).catch(() => undefined);
  }

  const raisedCount = everyone.filter((p) => p.attributes?.hand === "1").length;

  /** Efir havolasini nusxalash — boshlovchi efir davomida ham tomoshabin chaqira olsin (doimiy `/efir/<id>`) */
  async function copyLink() {
    const url = `${window.location.origin}/efir/${encodeURIComponent(streamId)}`;
    try {
      if (navigator.share && window.matchMedia("(pointer: coarse)").matches) {
        await navigator.share({ title: conn.title, url });
        return;
      }
      await navigator.clipboard.writeText(url);
      flash("Efir havolasi nusxalandi");
    } catch (e) {
      if ((e as Error)?.name !== "AbortError") flash(url);
    }
  }

  return (
    <div className="absolute inset-0 flex flex-col pl-[env(safe-area-inset-left)] pr-[env(safe-area-inset-right)]">
      {invite && (
        <div className="absolute inset-0 z-30 grid place-items-center bg-black/55 p-4" role="dialog" aria-modal="true" aria-labelledby="stage-invite-title">
          <div className="w-full max-w-[340px] animate-pop rounded-2xl bg-[#1c1c1f] p-5 text-center shadow-[var(--shadow-3)]">
            <span className="mx-auto grid h-12 w-12 place-items-center rounded-full bg-accent text-white">{invite.video ? <Video size={22} /> : <Mic size={22} />}</span>
            <h2 id="stage-invite-title" className="mt-3 text-[16px] font-bold">Sizni sahnaga taklif qilishdi</h2>
            <p className="mt-1 text-[13px] text-white/65">{invite.video ? "Boshlovchi sizga gapirish va kamerani yoqishga ruxsat berdi." : "Boshlovchi sizga gapirishga ruxsat berdi."} Hamma sizni eshitadi{invite.video ? " va ko'radi" : ""}.</p>
            <div className="mt-4 grid gap-2">
              {invite.video && (
                <button type="button" onClick={() => void acceptInvite(true)} className="inline-flex h-11 items-center justify-center gap-2 rounded-xl bg-accent text-[14px] font-bold text-white">
                  <Video size={17} /> Kamera va mikrofonni yoqish
                </button>
              )}
              <button type="button" onClick={() => void acceptInvite(false)} className={cn("inline-flex h-11 items-center justify-center gap-2 rounded-xl text-[14px] font-bold", invite.video ? "bg-white/10" : "bg-accent text-white")}>
                <Mic size={17} /> {invite.video ? "Faqat mikrofon" : "Mikrofonni yoqish"}
              </button>
              <button type="button" onClick={() => setInvite(null)} className="h-10 rounded-xl text-[13px] font-semibold text-white/60 hover:text-white">
                Keyinroq
              </button>
            </div>
          </div>
        </div>
      )}
      {/* Yuqori panel */}
      <header className="flex items-center gap-2 px-3 pb-2 pt-[max(0.6rem,env(safe-area-inset-top))]">
        <span className="inline-flex items-center gap-1.5 rounded-md bg-danger px-2 py-1 text-[11px] font-bold uppercase tracking-wider">
          <span className="h-1.5 w-1.5 animate-ping-soft rounded-full bg-white" /> Jonli
        </span>
        {rec && (
          <span className="inline-flex items-center gap-1 rounded-md bg-white/10 px-2 py-1 text-[11px] font-bold uppercase tracking-wider text-danger">
            <Circle size={8} fill="currentColor" className="animate-ping-soft" /> Yozilmoqda
          </span>
        )}
        <span className="text-[12.5px] tabular-nums text-white/65">{mm}:{ss}</span>
        <p className="min-w-0 flex-1 truncate text-[14px] font-semibold" data-no-auto>{conn.title}</p>
        {(quality === ConnectionQuality.Poor || quality === ConnectionQuality.Lost) && (
          <span className="inline-flex items-center gap-1 rounded-md bg-[#ffcf40]/15 px-2 py-1 text-[11.5px] font-semibold text-[#ffcf40]" title="Internet sekin — sifat avtomatik pasayadi">
            <SignalLow size={12} /> Aloqa sust
          </span>
        )}
        {conn.breakout && <span className="inline-flex items-center gap-1 rounded-md bg-white/10 px-2 py-1 text-[11.5px] font-semibold">{conn.breakout}</span>}
        <button type="button" onClick={copyLink} className="inline-flex h-7 items-center gap-1 rounded-md bg-white/10 px-2 text-[12px] font-semibold hover:bg-white/20" aria-label="Efir havolasini ulashish" title="Efir havolasini ulashish">
          <Link2 size={13} /> <span className="max-sm:hidden">Havola</span>
        </button>
        <span className="inline-flex items-center gap-1 rounded-md bg-white/10 px-2 py-1 text-[12px] font-semibold tabular-nums">
          <Users size={12} /> {everyone.length}
        </span>
      </header>

      {connection === ConnectionState.Reconnecting && (
        <p role="status" className="mx-3 mb-2 flex items-center justify-center gap-2 rounded-lg bg-[#ffcf40] px-3 py-1.5 text-[13px] font-semibold text-black">
          <Loader2 size={14} className="animate-spin" /> Qayta ulanmoqda…
        </p>
      )}
      <div className="relative flex min-h-0 flex-1 gap-2 px-2 lg:px-3">
        {/* Sahna */}
        <div className="flex min-w-0 flex-1 flex-col gap-2">
          <div className="relative min-h-0 flex-1">
            {main ? (
              <Tile tref={main} pinned={Boolean(pinned)} onPin={pinned ? () => setPin(null) : undefined} />
            ) : (
              <div className="grid h-full place-items-center rounded-xl bg-[#17171a] px-6 text-center text-white/65">
                <p className="text-[15px]">{conn.host ? "Kamerangiz yoqilmoqda…" : "Boshlovchi hozircha kamerani yoqmagan"}</p>
              </div>
            )}
            {/* Uchayotgan reaksiyalar · subtitr · umumiy doska — sahna ustida */}
            <ReactionLayer items={reactions} />
            {caps.on && <CaptionBar line={caps.line} />}
            {board && <LiveWhiteboard canDraw={canDrawBoard} onClose={() => setBoard(false)} />}
          </div>
          {strip.length > 0 && (
            <div className="flex h-[92px] gap-2 overflow-x-auto sm:h-[108px]">
              {strip.map((t) => (
                <Tile key={keyOf(t)} tref={t} small onPin={() => setPin(keyOf(t))} />
              ))}
            </div>
          )}
        </div>

        {/* Yon panel: chat / ishtirokchilar (telefonda pastdan varaq) */}
        {panel && (
          <aside className="absolute inset-x-2 bottom-2 z-10 flex h-[62%] flex-col overflow-hidden rounded-2xl bg-[#17171a] shadow-[0_-8px_40px_rgba(0,0,0,0.5)] lg:static lg:h-auto lg:w-[340px] lg:shrink-0 lg:shadow-none">
            {panel === "host" ? (
              <HostTools
                streamId={streamId}
                tab={hostTab}
                setTab={setHostTab}
                waitingCount={waitingCount}
                waitingRoom={rules.waitingRoom}
                passcode={rules.passcode}
                breakoutOpen={breakoutOpen}
                viewerIds={everyone.filter((p) => p.identity !== conn.hostId).map((p) => p.identity)}
                flash={flash}
                onRules={setRules}
                onBreakoutOpen={setBreakoutOpen}
                onWaitingCount={setWaitingCount}
                onClose={() => setPanel(null)}
              />
            ) : (
              <>
            <div className="flex items-center gap-1 border-b border-white/10 p-2">
              {(["chat", "qa", "people"] as const).map((k) => (
                <button key={k} type="button" onClick={() => setPanel(k)} className={cn("h-8 rounded-lg px-3 text-[13px] font-semibold", panel === k ? "bg-white/15" : "text-white/60 hover:text-white")}>
                  {k === "chat" ? "Chat" : k === "qa" ? "Savollar" : `Odamlar ${everyone.length}`}
                </button>
              ))}
              <button type="button" aria-label="Yopish" onClick={() => setPanel(null)} className="ml-auto grid h-8 w-8 place-items-center rounded-lg text-white/70 hover:bg-white/10">
                <X size={16} />
              </button>
            </div>
            {panel === "chat" ? (
              <>
                <ul ref={listRef} className="min-h-0 flex-1 space-y-2 overflow-y-auto p-3 text-[13.5px]">
                  {chatMessages.length + history.length === 0 && <li className="py-6 text-center text-white/45">Savol yoki fikringizni yozing</li>}
                  {history.map((m) => (
                    <li key={m.id} className="leading-snug opacity-80">
                      <span className="font-semibold text-white/60">{m.name}: </span>
                      <span className="break-words">{m.body}</span>
                    </li>
                  ))}
                  {chatMessages.map((m, i) => (
                    <li key={i} className="leading-snug">
                      <span className="font-semibold text-white/60">{m.from?.name || "…"}: </span>
                      <span className="break-words">{m.message}</span>
                    </li>
                  ))}
                </ul>
                <form onSubmit={submit} className="flex gap-2 border-t border-white/10 p-2.5">
                  <input value={text} onChange={(e) => setText(e.target.value)} maxLength={300} placeholder="Xabar yozing…" aria-label="Efir chati" className="h-10 min-w-0 flex-1 rounded-full bg-white/10 px-4 text-[14px] text-white outline-none placeholder:text-white/40 focus:bg-white/15" />
                  <button type="submit" disabled={isSending || !text.trim()} aria-label="Yuborish" className="grid h-10 w-10 place-items-center rounded-full bg-accent text-white disabled:opacity-40">
                    <Send size={16} />
                  </button>
                </form>
              </>
            ) : panel === "qa" ? (
              <LiveQA streamId={streamId} isHost={conn.host} flash={flash} />
            ) : (
              <ul className="min-h-0 flex-1 divide-y divide-white/5 overflow-y-auto">
                {[...everyone]
                  .sort((a, b) => Number(b.identity === conn.hostId) - Number(a.identity === conn.hostId) || Number(b.attributes?.hand === "1") - Number(a.attributes?.hand === "1"))
                  .map((p) => (
                    <PersonRow
                      key={p.identity}
                      p={p}
                      hostId={conn.hostId}
                      iAmHost={conn.moderator}
                      canAssignCohost={conn.host}
                      isCohost={cohosts.includes(p.identity)}
                      onCohost={(on) => setCohosts((l) => (on ? [...l, p.identity] : l.filter((x) => x !== p.identity)))}
                      streamId={streamId}
                      flash={flash}
                    />
                  ))}
              </ul>
            )}
              </>
            )}
          </aside>
        )}
      </div>

      {/* Pastki boshqaruv paneli.
          Keng ekranda (xl+) hamma tugma bir qatorda. Telefon/planshetda (tik va yotiq) faqat
          asosiylari — qolganlari «Yana» varag'ida: ilgari qator ekrandan kengroq bo'lib,
          markazlangani uchun ikki chetidagi tugmalar (mikrofon, kamera, «Efirni tugatish»)
          kesilib qolar va surib ham bo'lmasdi. */}
      <footer className="flex items-center justify-center gap-1 px-2 pb-[max(0.6rem,env(safe-area-inset-bottom))] pt-2 sm:gap-2 xl:gap-3">
        {canPublish && (
          <>
            <Btn label={isMicrophoneEnabled ? "O'chirish" : "Mikrofon"} on={isMicrophoneEnabled} off={!isMicrophoneEnabled} onClick={() => toggle(isMicrophoneEnabled, (v) => localParticipant.setMicrophoneEnabled(v))}>
              {isMicrophoneEnabled ? <Mic size={20} /> : <MicOff size={20} />}
            </Btn>
            {canVideo && <Btn label="Kamera" on={isCameraEnabled} off={!isCameraEnabled} onClick={() => toggle(isCameraEnabled, (v) => localParticipant.setCameraEnabled(v))}>
              {isCameraEnabled ? <Video size={20} /> : <VideoOff size={20} />}
            </Btn>}
            {canVideo && cams > 1 && isCameraEnabled && (
              <Btn className={SECONDARY} label="Almashtirish" onClick={() => void flip()}>
                <SwitchCamera size={20} />
              </Btn>
            )}
            {canShare && canVideo && (
              <Btn className={SECONDARY} label="Ekran" on={isScreenShareEnabled} accent={isScreenShareEnabled} onClick={() => toggle(isScreenShareEnabled, (v) => localParticipant.setScreenShareEnabled(v))}>
                {isScreenShareEnabled ? <Presentation size={20} /> : <MonitorUp size={20} />}
              </Btn>
            )}
            {bg.supported && canVideo && (
              <div className={cn("relative", SECONDARY)}>
                {bgMenu && <BgMenu mode={bg.mode} busy={bg.busy} onPick={(m) => void bg.apply(m)} onClose={() => setBgMenu(false)} />}
                <Btn label="Fon" on={bg.mode !== "off"} onClick={() => setBgMenu((o) => !o)}>
                  <Sparkles size={20} />
                </Btn>
              </div>
            )}
          </>
        )}
        {conn.host && conn.canRecord && !rec && (
          <Btn className={SECONDARY} label="Yozish" onClick={() => void startRec()}>
            <Circle size={20} className="text-danger" fill="currentColor" />
          </Btn>
        )}
        {!conn.host && (
          <Btn className={canPublish ? SECONDARY : undefined} label={handUp ? "Tushirish" : "Qo'l"} accent={handUp} onClick={toggleHand}>
            <Hand size={20} />
          </Btn>
        )}
        <div className={cn("relative", SECONDARY)}>
          {qMenu && (
            <QualityMenu
              pref={qualityPref}
              onPick={pickQuality}
              onClose={() => setQMenu(false)}
            />
          )}
          <Btn label="Sifat" on={qualityPref !== "auto"} onClick={() => setQMenu((o) => !o)}>
            <Gauge size={20} />
          </Btn>
        </div>
        <div className={canPublish ? SECONDARY : undefined}>
          <ReactionButton react={react} />
        </div>
        {captionsSupported() && (
          <div className={SECONDARY}>
            <CaptionButton on={caps.on} onToggle={() => caps.setOn(!caps.on)} />
          </div>
        )}
        <Btn className={SECONDARY} label="Doska" on={board} accent={board} onClick={() => setBoard(!board)}>
          <Pencil size={20} />
        </Btn>
        <Btn label="Odamlar" on={panel === "people"} badge={conn.moderator ? raisedCount : 0} onClick={() => setPanel(panel === "people" ? null : "people")}>
          <Users size={20} />
        </Btn>
        <Btn className={SECONDARY} label="Savollar" on={panel === "qa"} onClick={() => setPanel(panel === "qa" ? null : "qa")}>
          <HelpCircle size={20} />
        </Btn>
        <Btn label="Chat" on={panel === "chat"} onClick={() => setPanel(panel === "chat" ? null : "chat")}>
          <MessageSquare size={20} />
        </Btn>
        {conn.moderator && (
          <Btn className={SECONDARY} label="Boshqaruv" on={panel === "host"} badge={waitingCount} onClick={() => setPanel(panel === "host" ? null : "host")}>
            <SlidersHorizontal size={20} />
          </Btn>
        )}
        <Btn className="xl:hidden" label="Yana" on={more} badge={conn.moderator ? waitingCount : 0} onClick={() => setMore((o) => !o)}>
          <MoreHorizontal size={20} />
        </Btn>
        <button type="button" onClick={conn.host ? onEnd : onLeave} aria-label={conn.host ? "Efirni tugatish" : "Chiqish"} className="ml-1 inline-flex h-12 shrink-0 items-center gap-2 rounded-full bg-danger px-4 text-[13.5px] font-bold sm:px-5">
          <PhoneOff size={18} /> <span className="max-lg:hidden">{conn.host ? "Efirni tugatish" : "Chiqish"}</span>
        </button>
      </footer>

      {/* «Yana» varag'i (xl dan kichik ekranlar) */}
      {more && (
        <div className="absolute inset-0 z-20 flex items-end bg-black/50 xl:hidden" onClick={() => setMore(false)}>
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Qo'shimcha boshqaruv"
            onClick={(e) => e.stopPropagation()}
            className="mx-auto max-h-[85%] w-full max-w-[520px] animate-sheet-up overflow-y-auto rounded-t-2xl bg-[#1c1c1f] px-4 pb-[max(1rem,env(safe-area-inset-bottom))] pt-2 shadow-[0_-8px_40px_rgba(0,0,0,0.5)]"
          >
            <div className="mx-auto mb-3 h-1 w-10 rounded-full bg-white/20" aria-hidden />
            <div className="flex justify-between gap-1" role="group" aria-label="Reaksiya">
              {LIVE_REACTIONS.map((e) => (
                <button key={e} type="button" aria-label={e} onClick={() => react(e)} className="grid h-11 w-11 place-items-center rounded-full bg-white/5 transition active:scale-90">
                  <EmojiSticker e={e} size={26} />
                </button>
              ))}
            </div>
            <div className="mt-4 grid grid-cols-4 gap-y-3">
              {canPublish && canVideo && cams > 1 && isCameraEnabled && (
                <Btn wide label="Almashtirish" onClick={() => { setMore(false); void flip(); }}>
                  <SwitchCamera size={20} />
                </Btn>
              )}
              {canPublish && canShare && canVideo && (
                <Btn wide label="Ekran" on={isScreenShareEnabled} accent={isScreenShareEnabled} onClick={() => { setMore(false); toggle(isScreenShareEnabled, (v) => localParticipant.setScreenShareEnabled(v)); }}>
                  {isScreenShareEnabled ? <Presentation size={20} /> : <MonitorUp size={20} />}
                </Btn>
              )}
              {conn.host && conn.canRecord && !rec && (
                <Btn wide label="Yozish" onClick={() => { setMore(false); void startRec(); }}>
                  <Circle size={20} className="text-danger" fill="currentColor" />
                </Btn>
              )}
              {!conn.host && canPublish && (
                <Btn wide label={handUp ? "Tushirish" : "Qo'l"} accent={handUp} onClick={() => { setMore(false); toggleHand(); }}>
                  <Hand size={20} />
                </Btn>
              )}
              {captionsSupported() && (
                <Btn wide label="Subtitr" on={caps.on} onClick={() => { setMore(false); caps.setOn(!caps.on); }}>
                  <Captions size={20} />
                </Btn>
              )}
              <Btn wide label="Doska" on={board} accent={board} onClick={() => { setMore(false); setBoard(!board); }}>
                <Pencil size={20} />
              </Btn>
              <Btn wide label="Savollar" on={panel === "qa"} onClick={() => { setMore(false); setPanel(panel === "qa" ? null : "qa"); }}>
                <HelpCircle size={20} />
              </Btn>
              {conn.moderator && (
                <Btn wide label="Boshqaruv" on={panel === "host"} badge={waitingCount} onClick={() => { setMore(false); setPanel(panel === "host" ? null : "host"); }}>
                  <SlidersHorizontal size={20} />
                </Btn>
              )}
              <Btn wide label="Havola" onClick={() => { setMore(false); void copyLink(); }}>
                <Link2 size={20} />
              </Btn>
            </div>
            <p className="mb-1.5 mt-5 text-[12px] font-semibold text-white/50">Video sifati</p>
            <div className="grid grid-cols-4 gap-1 rounded-xl bg-white/5 p-1" role="radiogroup" aria-label="Video sifati">
              {(["auto", "high", "medium", "low"] as const).map((k) => (
                <button key={k} type="button" role="radio" aria-checked={qualityPref === k} onClick={() => pickQuality(k)} className={cn("h-9 rounded-lg text-[12.5px] font-semibold transition", qualityPref === k ? "bg-white text-black" : "text-white/75")}>
                  {QUALITY_LABEL[k]}
                </button>
              ))}
            </div>
            {canPublish && bg.supported && canVideo && (
              <>
                <p className="mb-1.5 mt-4 text-[12px] font-semibold text-white/50">Fon</p>
                <div className="grid grid-cols-3 gap-1 rounded-xl bg-white/5 p-1" role="radiogroup" aria-label="Virtual fon">
                  {([["off", "O'chiq"], ["blur", "Bulutlash"], ["blur-strong", "Kuchli"]] as [BgMode, string][]).map(([k, label]) => (
                    <button key={k} type="button" role="radio" aria-checked={bg.mode === k} disabled={bg.busy} onClick={() => void bg.apply(k)} className={cn("h-9 rounded-lg text-[12.5px] font-semibold transition disabled:opacity-50", bg.mode === k ? "bg-white text-black" : "text-white/75")}>
                      {label}
                    </button>
                  ))}
                </div>
              </>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

function PersonRow({ p, hostId, iAmHost, canAssignCohost, isCohost, onCohost, streamId, flash }: { p: Participant; hostId: string; iAmHost: boolean; canAssignCohost: boolean; isCohost: boolean; onCohost: (on: boolean) => void; streamId: string; flash: (t: string) => void }) {
  const { attributes } = useParticipantAttributes({ participant: p });
  const [busy, setBusy] = useState(false);
  const isHost = p.identity === hostId;
  const onStage = Boolean(p.permissions?.canPublish);
  const camOk = onStage && sourceAllowed(p.permissions?.canPublishSources, CAMERA_SOURCE);
  const hand = attributes?.hand === "1";

  async function act(action: "kick" | "allow" | "allow_video" | "revoke" | "mute") {
    setBusy(true);
    try {
      const r = await fetch(`/api/live/${streamId}/participants`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ identity: p.identity, action, trackSid: action === "mute" ? p.getTrackPublication(Track.Source.Microphone)?.trackSid : undefined }) });
      if (!r.ok) throw new Error(((await r.json()) as { error?: string }).error || "Xatolik");
      if (action === "kick") flash(`${nameOf(p)} efirdan chiqarildi`);
      else if (action === "allow_video") flash(`${nameOf(p)}: ovoz va video ruxsati berildi`);
      else if (action === "allow") flash(onStage ? `${nameOf(p)}: video o'chirildi, faqat ovoz` : `${nameOf(p)}: gapirishga ruxsat berildi`);
    } catch (e) {
      flash(e instanceof Error ? e.message : "Xatolik");
    } finally {
      setBusy(false);
    }
  }

  return (
    <li className="flex flex-wrap items-center gap-x-2.5 gap-y-2 px-3 py-2.5">
      <Initial name={nameOf(p)} size={34} />
      <div className="min-w-0 flex-1">
        <p className="truncate text-[13.5px] font-semibold">{nameOf(p)}{p.isLocal ? " (siz)" : ""}</p>
        <p className="text-[11.5px] text-white/50">{isHost ? "Boshlovchi" : isCohost ? "Hammuallif" : onStage ? (camOk ? "Sahnada · ovoz + video" : "Sahnada · faqat ovoz") : "Tomoshabin"}</p>
      </div>
      {hand && <Hand size={16} className="text-[#ffcf40]" aria-label="Qo'l ko'tardi" />}
      {onStage ? (p.isMicrophoneEnabled ? <Mic size={14} className="text-white/60" /> : <MicOff size={14} className="text-danger" />) : null}
      {iAmHost && !isHost && !p.isLocal && (
        <div className="flex basis-full flex-wrap justify-end gap-1 pl-[44px]">
          {canAssignCohost && <CohostToggle streamId={streamId} userId={p.identity} on={isCohost} flash={flash} onToggle={onCohost} />}
          {onStage && p.isMicrophoneEnabled && (
            <button type="button" disabled={busy} onClick={() => void act("mute")} aria-label="Mikrofonni o'chirish" title="Mikrofonni o'chirish" className="grid h-8 w-8 place-items-center rounded-lg bg-white/10 hover:bg-white/20">
              <MicOff size={14} />
            </button>
          )}
          {onStage ? (
            <button type="button" disabled={busy} onClick={() => void act(camOk ? "allow" : "allow_video")} aria-label={camOk ? "Video ruxsatini olish" : "Videoga ruxsat berish"} title={camOk ? "Video ruxsatini olish (faqat ovoz qoladi)" : "Kamerani yoqishga ruxsat berish"} className={cn("grid h-8 w-8 place-items-center rounded-lg", camOk ? "bg-white text-black" : "bg-white/10 hover:bg-white/20")}>
              {camOk ? <Video size={14} /> : <VideoOff size={14} />}
            </button>
          ) : (
            <button type="button" disabled={busy} onClick={() => void act("allow_video")} aria-label="Ovoz va video bilan sahnaga chiqarish" title="Ovoz + video: gapirish va kamerani yoqishga ruxsat" className="grid h-8 w-8 place-items-center rounded-lg bg-white/10 hover:bg-white/20">
              <Video size={14} />
            </button>
          )}
          <button type="button" disabled={busy} onClick={() => void act(onStage ? "revoke" : "allow")} title={onStage ? "Sahnadan tushirish" : "Faqat ovoz bilan gapirishga ruxsat"} className={cn("h-8 rounded-lg px-2.5 text-[12px] font-semibold", onStage ? "bg-white/10" : hand ? "bg-accent text-white" : "bg-white/10")}>
            {onStage ? "Tushirish" : "Gapirsin"}
          </button>
          <button type="button" disabled={busy} onClick={() => void act("kick")} aria-label="Efirdan chiqarish" title="Efirdan chiqarish" className="grid h-8 w-8 place-items-center rounded-lg bg-white/10 text-danger hover:bg-danger hover:text-white">
            <UserX size={14} />
          </button>
        </div>
      )}
    </li>
  );
}

/** LiveKit TrackSource.CAMERA (protokol enum qiymati) */
const CAMERA_SOURCE = 1;
/** Manba ruxsat etilganmi: ro'yxat bo'sh/yo'q — hamma manba ochiq */
function sourceAllowed(list: readonly number[] | undefined, src: number): boolean {
  return !list || list.length === 0 || list.includes(src);
}

function Btn({ label, onClick, children, on, off, accent, badge, className, wide }: { label: string; onClick: () => void; children: React.ReactNode; on?: boolean; off?: boolean; accent?: boolean; badge?: number; className?: string; wide?: boolean }) {
  return (
    <button type="button" onClick={onClick} aria-label={label} aria-pressed={on} className={cn("group relative flex shrink-0 flex-col items-center gap-1 outline-none", wide ? "w-full" : "w-[52px] sm:w-[60px]", className)}>
      <span className={cn("grid h-11 w-11 place-items-center rounded-full transition group-active:scale-90 group-focus-visible:ring-2 group-focus-visible:ring-white/60", accent ? "bg-accent text-white" : off ? "bg-danger/90 text-white" : on ? "bg-white text-black" : "bg-white/12 text-white")}>{children}</span>
      <span className="max-w-full truncate text-[10.5px] font-medium text-white/65">{label}</span>
      {badge ? <span className={cn("absolute top-0 grid h-4 min-w-4 place-items-center rounded-full bg-accent px-1 text-[10px] font-bold", wide ? "left-1/2 ml-2" : "right-1")}>{badge}</span> : null}
    </button>
  );
}

/** Telefon/planshetda «Yana» varag'iga o'tadigan tugmalar (xl+ da qatorda) */
const SECONDARY = "max-xl:hidden";


/** Virtual fon menyusi: o'chiq · bulutlash · kuchli bulutlash (MediaPipe segmentatsiyasi) */
function BgMenu({ mode, busy, onPick, onClose }: { mode: BgMode; busy: boolean; onPick: (m: BgMode) => void; onClose: () => void }) {
  const items: [BgMode, string][] = [
    ["off", "O'chiq"],
    ["blur", "Bulutlash"],
    ["blur-strong", "Kuchli bulutlash"],
  ];
  return (
    <div className="absolute bottom-full left-1/2 mb-2 w-[172px] -translate-x-1/2 rounded-xl bg-[#1f1f23] p-1 shadow-[0_8px_30px_rgba(0,0,0,0.6)]" role="menu" aria-label="Virtual fon">
      {items.map(([k, label]) => (
        <button
          key={k}
          type="button"
          role="menuitem"
          disabled={busy}
          onClick={() => {
            onPick(k);
            onClose();
          }}
          className={cn("flex h-9 w-full items-center gap-2 rounded-lg px-2.5 text-left text-[13px] font-semibold transition disabled:opacity-50", mode === k ? "bg-white/15" : "hover:bg-white/10")}
        >
          {busy && mode !== k ? <Loader2 size={13} className="animate-spin" /> : <Sparkles size={13} className={mode === k ? "text-accent" : "text-white/50"} />}
          {label}
        </button>
      ))}
    </div>
  );
}

/** Tomoshabin sifat menyusi: Avto · Yuqori · O'rta · Past (qo'lda rejimda trafik/batareya tejaladi) */
function QualityMenu({ pref, onPick, onClose }: { pref: QualityPref; onPick: (q: QualityPref) => void; onClose: () => void }) {
  const items: QualityPref[] = ["auto", "high", "medium", "low"];
  return (
    <div className="absolute bottom-full left-1/2 mb-2 w-[196px] -translate-x-1/2 rounded-xl bg-[#1f1f23] p-1 shadow-[0_8px_30px_rgba(0,0,0,0.6)]" role="menu" aria-label="Video sifati">
      {items.map((k) => (
        <button
          key={k}
          type="button"
          role="menuitemradio"
          aria-checked={pref === k}
          onClick={() => {
            onPick(k);
            onClose();
          }}
          className={cn("flex h-10 w-full items-center gap-2 rounded-lg px-2.5 text-left transition", pref === k ? "bg-white/15" : "hover:bg-white/10")}
        >
          <Gauge size={13} className={pref === k ? "text-accent" : "text-white/50"} />
          <span className="flex-1 text-[13px] font-semibold">{QUALITY_LABEL[k]}</span>
          <span className="text-[11px] text-white/50">{QUALITY_HINT[k]}</span>
        </button>
      ))}
    </div>
  );
}

/** Boshlovchi uchun efirdan oldingi oyna: kamera ko'rinishi, qurilma tanlash, mikrofon/kamerani yoqish-o'chirish */
function PreJoin({ title, onReady, onCancel }: { title: string; onReady: (d: Devices) => void; onCancel: () => void }) {
  const [video, setVideo] = useState(true);
  const [audio, setAudio] = useState(true);
  const [cams, setCams] = useState<MediaDeviceInfo[]>([]);
  const [mics, setMics] = useState<MediaDeviceInfo[]>([]);
  const [camId, setCamId] = useState<string>();
  const [micId, setMicId] = useState<string>();
  const [err, setErr] = useState("");
  const ref = useRef<HTMLVideoElement>(null);
  const stream = useRef<MediaStream | null>(null);

  useEffect(() => {
    let alive = true;
    stream.current?.getTracks().forEach((t) => t.stop());
    stream.current = null;
    if (!video) return;
    void navigator.mediaDevices
      .getUserMedia({ video: { deviceId: camId ? { exact: camId } : undefined, width: { ideal: 1280 }, height: { ideal: 720 }, facingMode: "user" }, audio: false })
      .then(async (st) => {
        if (!alive) return st.getTracks().forEach((t) => t.stop());
        stream.current = st;
        if (ref.current) ref.current.srcObject = st;
        setErr("");
        const list = await navigator.mediaDevices.enumerateDevices();
        setCams(list.filter((d) => d.kind === "videoinput"));
        setMics(list.filter((d) => d.kind === "audioinput"));
      })
      .catch(() => alive && setErr("Kameraga ruxsat berilmadi — brauzer sozlamalaridan ruxsat bering yoki kamerasiz davom eting"));
    return () => {
      alive = false;
      stream.current?.getTracks().forEach((t) => t.stop());
    };
  }, [video, camId]);

  // Mikrofon ro'yxati kamera o'chiq bo'lsa ham kerak
  useEffect(() => {
    if (video) return;
    void navigator.mediaDevices.enumerateDevices().then((l) => setMics(l.filter((d) => d.kind === "audioinput"))).catch(() => undefined);
  }, [video]);

  function go() {
    stream.current?.getTracks().forEach((t) => t.stop());
    onReady({ video, audio, videoId: camId, audioId: micId });
  }

  return (
    <div className="grid h-full place-items-center overflow-y-auto p-4">
      <div className="w-full max-w-[560px]">
        <p className="text-center text-[13px] font-semibold uppercase tracking-wider text-white/50">Efirga tayyorlanish</p>
        <h2 className="mt-1 text-center text-[20px] font-bold">{title}</h2>
        <div className="relative mt-4 aspect-video overflow-hidden rounded-2xl bg-[#17171a]">
          {video && !err ? <video ref={ref} autoPlay muted playsInline className="h-full w-full -scale-x-100 object-cover" /> : <div className="grid h-full place-items-center px-6 text-center text-[13.5px] text-white/60">{err || "Kamera o'chiq"}</div>}
          <div className="absolute inset-x-0 bottom-0 flex justify-center gap-3 bg-gradient-to-t from-black/60 to-transparent p-3">
            <Btn label="Mikrofon" on={audio} off={!audio} onClick={() => setAudio(!audio)}>
              {audio ? <Mic size={20} /> : <MicOff size={20} />}
            </Btn>
            <Btn label="Kamera" on={video} off={!video} onClick={() => setVideo(!video)}>
              {video ? <Video size={20} /> : <VideoOff size={20} />}
            </Btn>
          </div>
        </div>
        <div className="mt-3 grid gap-2 sm:grid-cols-2">
          <select value={camId ?? ""} onChange={(e) => setCamId(e.target.value || undefined)} aria-label="Kamera" className="h-10 rounded-lg bg-white/10 px-3 text-[13.5px] text-white outline-none">
            <option value="">Kamera (standart)</option>
            {cams.map((d, i) => (
              <option key={d.deviceId} value={d.deviceId} className="text-black">{d.label || `Kamera ${i + 1}`}</option>
            ))}
          </select>
          <select value={micId ?? ""} onChange={(e) => setMicId(e.target.value || undefined)} aria-label="Mikrofon" className="h-10 rounded-lg bg-white/10 px-3 text-[13.5px] text-white outline-none">
            <option value="">Mikrofon (standart)</option>
            {mics.map((d, i) => (
              <option key={d.deviceId} value={d.deviceId} className="text-black">{d.label || `Mikrofon ${i + 1}`}</option>
            ))}
          </select>
        </div>
        <div className="mt-4 flex justify-center gap-3">
          <button type="button" onClick={onCancel} className="h-11 rounded-full bg-white/10 px-5 text-[14px] font-semibold">Bekor qilish</button>
          <button type="button" onClick={go} className="btn-accent inline-flex h-11 !rounded-full items-center gap-2 px-6 text-[14px]">
            <Signal size={16} /> Efirga chiqish
          </button>
        </div>
      </div>
    </div>
  );
}
