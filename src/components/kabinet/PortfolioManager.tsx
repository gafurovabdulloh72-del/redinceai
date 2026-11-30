"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, type DragEvent, type FormEvent, type KeyboardEvent } from "react";
import { AlertCircle, ArrowDown, ArrowUp, ArrowUpRight, Camera, CheckCircle2, CheckSquare, ChevronsLeftRight, GripVertical, Hash, ImageIcon, Link2, Pencil, Plus, Play, Square, Star, Trash2, X, type LucideIcon } from "lucide-react";
import { Button, ButtonLink, Spinner } from "@/components/ui";
import { SafeImage } from "@/components/specialists/SafeImage";
import { cn, hashHue, youtubeId } from "@/lib/utils";
import { useLocale } from "@/components/i18n/LocaleProvider";
import { tr, type Locale, type Tr } from "@/lib/i18n";
import { FORMA, PORTF as P } from "@/lib/i18n/dict/kabinet-forms";
import { captureVideoPosterFromUrl, uploadAttachment } from "@/components/chat/attachments";

/* ------------------------------------------------------------------ */
/* Turlar                                                              */
/* ------------------------------------------------------------------ */
export type PortfolioType = "image" | "video" | "link";

export interface PortfolioItemDTO {
  id: string;
  title: string;
  type: PortfolioType;
  url: string;
  thumbnailUrl: string | null;
  description: string | null;
  /** Teglar (F61), 5 tagacha */
  tags: string[];
  /** Oldin/keyin juftligi (F63): "oldin" rasmi; url — "keyin" */
  beforeUrl: string | null;
  /** ms timestamp */
  createdAt: number;
}

const MAX_TAGS = 5;

const TYPE_META: Record<PortfolioType, { label: Tr; icon: LucideIcon; hint: Tr; placeholder: Tr }> = {
  image: { label: P.typeImage, icon: ImageIcon, hint: P.typeImageHint, placeholder: { uz: "https://…/rasm.jpg", ru: "https://…/rasm.jpg" } },
  video: { label: P.typeVideo, icon: Play, hint: P.typeVideoHint, placeholder: P.typeVideoPh },
  link: { label: P.typeLink, icon: Link2, hint: P.typeLinkHint, placeholder: { uz: "https://behance.net/…", ru: "https://behance.net/…" } },
};

type ApiResponse<T> = { ok: true; data: T } | { ok: false; error: string; fields?: Record<string, string> };

function thumbFor(item: { type: PortfolioType; url: string; thumbnailUrl: string | null }) {
  if (item.thumbnailUrl) return item.thumbnailUrl;
  if (item.type === "image") return item.url;
  if (item.type === "video") {
    const id = youtubeId(item.url);
    if (id) return `https://i.ytimg.com/vi/${id}/hqdefault.jpg`;
  }
  return null;
}

/* ---------- Eski video ishlarga muqova (2026-11-30) ----------
 * Muqovasiz eski video ishlar uchun egasi Kabinet → Portfolio'ni ochganda birinchi kadr klientda olinadi
 * (video → canvas → JPEG), yuklanadi va PATCH bilan thumbnailUrl yoziladi. Bir tashrifda ≤3 ta, jim;
 * ochilmagan videolar localStorage'da eslab qolinadi (har tashrifda o'shalarga qayta urinilmaydi). */
const AUTO_THUMB_MAX = 3;
const AUTO_THUMB_FAILED_KEY = "pf-thumb-failed";
/** O'z saqlashimizdagi fayl video: /uploads, R2 (r2.dev yoki o'z domen — kengaytma bilan), Vercel Blob */
const OWN_VIDEO_RE = /^\/uploads\/[\w.-]+\.(?:mp4|webm|mov|m4v)$|^https:\/\/[^/\s]+\/[^\s?#]+\.(?:mp4|webm|mov|m4v)(?:$|[?#])/i;

function needsAutoThumb(item: { type: PortfolioType; url: string; thumbnailUrl: string | null }): boolean {
  return item.type === "video" && !item.thumbnailUrl && !youtubeId(item.url) && OWN_VIDEO_RE.test(item.url);
}

function readFailedThumbs(): string[] {
  try {
    const v = JSON.parse(window.localStorage.getItem(AUTO_THUMB_FAILED_KEY) ?? "[]");
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === "string").slice(-200) : [];
  } catch {
    return [];
  }
}

function rememberFailedThumb(id: string) {
  try {
    const list = readFailedThumbs();
    if (!list.includes(id)) window.localStorage.setItem(AUTO_THUMB_FAILED_KEY, JSON.stringify([...list, id].slice(-200)));
  } catch {
    /* saqlab bo'lmasa — keyingi safar yana urinadi */
  }
}

function hostOf(til: Locale, url: string) {
  if (url.startsWith("/")) return tr(til, P.uploadedImage);
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return url;
  }
}

/** Tartibni saqlashdan oldin kutish (ketma-ket bosishlar bitta so'rovga yig'iladi) */
const REORDER_DEBOUNCE_MS = 600;

/** Rasm yo'q plita: past to'yinganlikdagi, palitraga mos fon (sun'iy rang-barang gradient emas) */
function fallbackBg(seed: string) {
  const hue = hashHue(seed);
  return `linear-gradient(135deg, hsl(${hue} 20% 34%), hsl(${(hue + 40) % 360} 24% 24%))`;
}

/** Bo'sh portfolio illyustratsiyasi: uchta ramka + plyus (inline SVG, tokenlar bilan) */
function EmptyIllustration({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 200 140" width={200} height={140} className={className} aria-hidden="true" focusable="false">
      <ellipse cx="100" cy="126" rx="76" ry="7" fill="var(--fg)" opacity="0.06" />
      <g transform="rotate(-8 60 70)">
        <rect x="24" y="36" width="72" height="56" rx="10" fill="var(--surface)" stroke="var(--line-2)" strokeWidth="2" />
        <path d="M34 82 L54 60 L68 74 L78 66 L88 82 Z" fill="var(--accent-soft)" />
        <circle cx="76" cy="50" r="5" fill="var(--accent)" opacity="0.7" />
      </g>
      <g transform="rotate(6 140 70)">
        <rect x="104" y="30" width="72" height="56" rx="10" fill="var(--surface)" stroke="var(--line-2)" strokeWidth="2" />
        <path d="M114 76 L134 54 L148 68 L158 60 L168 76 Z" fill="var(--accent-soft)" />
        <circle cx="156" cy="44" r="5" fill="var(--accent)" opacity="0.7" />
      </g>
      <rect x="64" y="56" width="72" height="56" rx="10" fill="var(--surface)" stroke="var(--fg)" strokeWidth="2.5" />
      <path d="M74 102 L94 80 L108 94 L118 86 L128 102 Z" fill="var(--accent)" opacity="0.85" />
      <circle cx="140" cy="60" r="16" fill="var(--accent)" />
      <path d="M140 52v16M132 60h16" stroke="#fff" strokeWidth="3.5" strokeLinecap="round" />
    </svg>
  );
}

/* ------------------------------------------------------------------ */
/* Boshqaruvchi                                                        */
/* ------------------------------------------------------------------ */
export function PortfolioManager({ items, max = 30, publicHref }: { items: PortfolioItemDTO[]; max?: number; publicHref: string }) {
  const router = useRouter();
  const til = useLocale();
  const [open, setOpen] = useState(items.length === 0);
  const [removed, setRemoved] = useState<string[]>([]);
  const [confirmId, setConfirmId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  /* Tahrirlash: ochiq karta + saqlangan qiymatlar (router.refresh kelguncha darhol ko'rinsin) */
  const [editingId, setEditingId] = useState<string | null>(null);
  const [edited, setEdited] = useState<Record<string, Editable>>({});

  /* ---------- Tartib (mahalliy holat; server ro'yxati o'zgarsa — qayta o'rnatiladi) ---------- */
  const serverKey = items.map((i) => i.id).join("|");
  const [orderKey, setOrderKey] = useState(serverKey);
  const [order, setOrder] = useState<string[]>(() => items.map((i) => i.id));
  if (orderKey !== serverKey) {
    setOrderKey(serverKey);
    setOrder(items.map((i) => i.id));
  }
  const [savingOrder, setSavingOrder] = useState(false);
  const saveTimer = useRef<number | null>(null);
  const pendingOrder = useRef<string[] | null>(null);
  /* ---------- Tanlash rejimi (bir nechta ishni o'chirish) ---------- */
  const [selectMode, setSelectMode] = useState(false);
  const [selected, setSelected] = useState<ReadonlySet<string>>(() => new Set());
  const [bulkBusy, setBulkBusy] = useState(false);
  const [confirmBulk, setConfirmBulk] = useState(false);
  /* ---------- Sudrab tartiblash (pointer) ---------- */
  const [dragId, setDragId] = useState<string | null>(null);
  const [overId, setOverId] = useState<string | null>(null);

  const byId = new Map(items.map((i) => [i.id, edited[i.id] ? { ...i, ...edited[i.id] } : i]));
  const visible: PortfolioItemDTO[] = [];
  for (const id of order) {
    const it = byId.get(id);
    if (it && !removed.includes(id)) visible.push(it);
  }
  const full = visible.length >= max;

  /* Muqovasiz eski video ishlar — birinchi kadrdan muqova (≤3 ta, jim) */
  const autoThumbDone = useRef(false);
  useEffect(() => {
    if (autoThumbDone.current) return;
    autoThumbDone.current = true;
    const failed = readFailedThumbs();
    const todo = items.filter((i) => needsAutoThumb(i) && !failed.includes(i.id)).slice(0, AUTO_THUMB_MAX);
    if (!todo.length) return;
    // Bekor qilinmaydi: StrictMode'da effekt ikki marta ishlaydi, ref esa ikkinchisini to'xtatadi
    void (async () => {
      for (const it of todo) {
        try {
          const file = await captureVideoPosterFromUrl(it.url);
          if (!file) throw new Error("kadr olinmadi");
          const att = await uploadAttachment(file);
          const res = await fetch(`/api/portfolio/${it.id}`, {
            method: "PATCH",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ title: it.title, thumbnailUrl: att.url }),
          });
          const json = (await res.json()) as ApiResponse<{ thumbnailUrl: string | null }>;
          if (!json.ok) throw new Error(json.error);
          const thumb = json.data.thumbnailUrl;
          setEdited((prev) => ({ ...prev, [it.id]: { ...(prev[it.id] ?? { title: it.title, url: it.url, description: it.description, thumbnailUrl: it.thumbnailUrl, tags: it.tags, beforeUrl: it.beforeUrl }), thumbnailUrl: thumb } }));
        } catch {
          rememberFailedThumb(it.id);
        }
      }
    })();
    // Faqat birinchi ochilishda (bir tashrif — bir urinish)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (!success) return;
    const t = window.setTimeout(() => setSuccess(null), 4000);
    return () => window.clearTimeout(t);
  }, [success]);

  const saveOrder = async (ids: string[]) => {
    setSavingOrder(true);
    try {
      const res = await fetch("/api/portfolio/reorder", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ids }) });
      const json = (await res.json()) as ApiResponse<{ reordered: number }>;
      if (!json.ok) {
        setError(json.error);
        setOrder(items.map((i) => i.id));
        return;
      }
      setSuccess(tr(til, P.orderSaved));
    } catch {
      setError(tr(til, P.orderNotSaved));
      setOrder(items.map((i) => i.id));
    } finally {
      setSavingOrder(false);
    }
  };

  /** Kutayotgan tartibni darhol saqlash (o'chirish/qo'shishdan oldingi refresh uni yo'qotmasin) */
  const flushOrder = async () => {
    if (saveTimer.current) {
      window.clearTimeout(saveTimer.current);
      saveTimer.current = null;
    }
    const ids = pendingOrder.current;
    pendingOrder.current = null;
    if (ids) await saveOrder(ids);
  };

  // Sahifadan chiqib ketilsa — kutayotgan tartib keepalive bilan yuboriladi
  useEffect(() => {
    return () => {
      if (saveTimer.current) window.clearTimeout(saveTimer.current);
      const ids = pendingOrder.current;
      if (ids) {
        pendingOrder.current = null;
        void fetch("/api/portfolio/reorder", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ids }), keepalive: true }).catch(() => {});
      }
    };
  }, []);

  /** Yangi tartibni qo'llash: darhol ko'rinadi, 600 ms'dan keyin serverga (ketma-ket bosishlar bitta so'rovga yig'iladi) */
  const applyOrder = (ids: string[]) => {
    setError(null);
    setOrder(ids);
    pendingOrder.current = ids;
    if (saveTimer.current) window.clearTimeout(saveTimer.current);
    saveTimer.current = window.setTimeout(() => {
      saveTimer.current = null;
      const next = pendingOrder.current;
      pendingOrder.current = null;
      if (next) void saveOrder(next);
    }, REORDER_DEBOUNCE_MS);
  };

  /** Ishni `to` indeksga ko'chirish (sudrash, «Muqova qilish») */
  const moveTo = (id: string, to: number) => {
    if (deletingId) return;
    const ids = visible.map((i) => i.id);
    const from = ids.indexOf(id);
    if (from < 0 || to < 0 || to >= ids.length || from === to) return;
    ids.splice(from, 1);
    ids.splice(to, 0, id);
    applyOrder(ids);
  };

  const move = (id: string, dir: -1 | 1) => {
    const from = visible.findIndex((i) => i.id === id);
    moveTo(id, from + dir);
  };

  /** Tutqichda klaviatura: ↑/↓ — bir pog'ona, Home/End — boshi/oxiri */
  const onHandleKey = (e: KeyboardEvent<HTMLButtonElement>, id: string) => {
    const keys: Record<string, () => void> = {
      ArrowUp: () => move(id, -1),
      ArrowLeft: () => move(id, -1),
      ArrowDown: () => move(id, 1),
      ArrowRight: () => move(id, 1),
      Home: () => moveTo(id, 0),
      End: () => moveTo(id, visible.length - 1),
    };
    const fn = keys[e.key];
    if (!fn) return;
    e.preventDefault();
    fn();
  };

  /* HTML5 drag & drop (sichqoncha / trackpad); sensorli ekranlar uchun strelkalar va tutqich klaviaturasi qoladi */
  const onDragStart = (e: DragEvent<HTMLLIElement>, id: string) => {
    if (selectMode || deletingId) return e.preventDefault();
    setDragId(id);
    e.dataTransfer.effectAllowed = "move";
    e.dataTransfer.setData("text/plain", id);
  };
  const onDragOver = (e: DragEvent<HTMLLIElement>, id: string) => {
    if (!dragId || dragId === id) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = "move";
    if (overId !== id) setOverId(id);
  };
  const onDrop = (e: DragEvent<HTMLLIElement>, id: string) => {
    e.preventDefault();
    if (dragId && dragId !== id) moveTo(dragId, visible.findIndex((i) => i.id === id));
    setDragId(null);
    setOverId(null);
  };
  const onDragEnd = () => {
    setDragId(null);
    setOverId(null);
  };

  /* ---------- Tanlash va ommaviy o'chirish ---------- */
  const toggleSelect = (id: string) =>
    setSelected((s) => {
      const next = new Set(s);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  const exitSelect = () => {
    setSelectMode(false);
    setSelected(new Set());
    setConfirmBulk(false);
  };
  const removeSelected = async () => {
    if (bulkBusy || selected.size === 0) return;
    setBulkBusy(true);
    setError(null);
    await flushOrder();
    const ids = [...selected];
    setRemoved((r) => [...r, ...ids]);
    try {
      const res = await fetch("/api/portfolio", { method: "DELETE", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ids }) });
      const json = (await res.json()) as ApiResponse<{ deleted: number }>;
      if (!json.ok) {
        setRemoved((r) => r.filter((x) => !ids.includes(x)));
        setError(json.error);
        return;
      }
      setSuccess(P.deletedN[til](json.data.deleted));
      exitSelect();
      router.refresh();
    } catch {
      setRemoved((r) => r.filter((x) => !ids.includes(x)));
      setError(tr(til, FORMA.networkRetry));
    } finally {
      setBulkBusy(false);
    }
  };

  const remove = async (id: string) => {
    if (deletingId) return;
    setConfirmId(null);
    setError(null);
    setDeletingId(id);
    await flushOrder();
    setRemoved((r) => [...r, id]);
    try {
      const res = await fetch(`/api/portfolio/${id}`, { method: "DELETE" });
      const json = (await res.json()) as ApiResponse<{ deleted: boolean }>;
      if (!json.ok) {
        setRemoved((r) => r.filter((x) => x !== id));
        setError(json.error);
        return;
      }
      setSuccess(tr(til, P.deletedOne));
      router.refresh();
    } catch {
      setRemoved((r) => r.filter((x) => x !== id));
      setError(tr(til, FORMA.networkRetry));
    } finally {
      setDeletingId(null);
    }
  };

  return (
    <div className="space-y-4">
      {/* Yuqori panel */}
      <div className="card m-flat flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between sm:p-5">
        <div className="flex min-w-0 items-center gap-3">
          <div className="min-w-0">
            <p className="font-display text-[16px] font-semibold text-fg">
              {P.count[til](visible.length, max)}
            </p>
            <p className="text-[12px] text-fg-3">
              {full ? tr(til, P.full) : visible.length > 1 ? tr(til, P.reorderHint) : tr(til, P.addHint)}
            </p>
            <div className="mt-2 h-1.5 w-full max-w-[220px] overflow-hidden rounded-full bg-fg/8" aria-hidden="true">
              <div className="h-full rounded-full bg-accent transition-[width] duration-700" style={{ width: `${Math.min(100, (visible.length / max) * 100)}%` }} />
            </div>
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          {visible.length > 1 && (
            <Button size="md" variant={selectMode ? "primary" : "outline"} onClick={() => (selectMode ? exitSelect() : setSelectMode(true))} aria-pressed={selectMode}>
              {selectMode ? <X size={14} /> : <CheckSquare size={14} />} {tr(til, selectMode ? FORMA.cancelShort : P.select)}
            </Button>
          )}
          <ButtonLink href={publicHref} variant="outline" size="md">
            {tr(til, P.public)} <ArrowUpRight size={14} />
          </ButtonLink>
          <Button size="md" variant={open ? "outline" : "accent"} onClick={() => setOpen((v) => !v)} disabled={full && !open}>
            {open ? (
              <>
                <X size={14} /> {tr(til, FORMA.close)}
              </>
            ) : (
              <>
                <Plus size={14} /> {tr(til, P.addWork)}
              </>
            )}
          </Button>
        </div>
      </div>

      {(error || success) && (
        <div className="flex flex-wrap gap-2" aria-live="polite">
          {error && (
            <span role="alert" className="inline-flex items-center gap-2 rounded-full bg-danger-soft px-3.5 py-2 text-[13px] font-medium text-danger-text">
              <AlertCircle size={15} /> {error}
            </span>
          )}
          {success && (
            <span className="inline-flex items-center gap-2 rounded-full bg-success-soft px-3.5 py-2 text-[13px] font-semibold text-success-text">
              <CheckCircle2 size={15} /> {success}
            </span>
          )}
        </div>
      )}

      {/* Tanlash rejimi paneli: tanlanganlar soni + ommaviy o'chirish (inline tasdiq) */}
      {selectMode && (
        <div className="expand-in card flex flex-wrap items-center justify-between gap-3 p-3 sm:px-4" role="region" aria-label={tr(til, P.selectedRegion)}>
          <div className="flex items-center gap-2 text-[13px]">
            <span className="font-semibold text-fg tabular-nums">{P.selectedCount[til](selected.size)}</span>
            <button type="button" onClick={() => setSelected(new Set(visible.map((i) => i.id)))} className="press rounded-full px-2.5 py-1 font-semibold text-fg-2 transition hover:bg-fg/6 hover:text-fg">
              {tr(til, P.all)}
            </button>
            {selected.size > 0 && (
              <button type="button" onClick={() => setSelected(new Set())} className="press rounded-full px-2.5 py-1 font-semibold text-fg-3 transition hover:bg-fg/6 hover:text-fg">
                {tr(til, P.clear)}
              </button>
            )}
          </div>
          {confirmBulk ? (
            <div className="expand-in flex items-center gap-2" role="group" aria-label={tr(til, P.confirmDeleteAria)}>
              <span className="text-[12.5px] font-medium text-fg-2">{P.deleteNQ[til](selected.size)}</span>
              <Button size="sm" variant="danger" className="!h-10" onClick={removeSelected} disabled={bulkBusy}>
                {bulkBusy ? <Spinner /> : tr(til, FORMA.yes)}
              </Button>
              <Button size="sm" variant="outline" className="!h-10" onClick={() => setConfirmBulk(false)} disabled={bulkBusy} autoFocus>
                {tr(til, FORMA.no)}
              </Button>
            </div>
          ) : (
            <Button size="sm" variant="outline" className="!h-10" onClick={() => setConfirmBulk(true)} disabled={selected.size === 0}>
              <Trash2 size={14} /> {tr(til, P.deleteSelected)}
            </Button>
          )}
        </div>
      )}

      {/* Qo'shish formasi */}
      {open && !full && (
        <AddForm
          onAdded={async () => {
            await flushOrder();
            setSuccess(tr(til, P.added));
            setError(null);
            router.refresh();
          }}
          onClose={visible.length > 0 ? () => setOpen(false) : undefined}
        />
      )}

      {/* Mavjud ishlar — bir xil 4:3 nisbatli to'r */}
      {visible.length === 0 ? (
        !open && (
          <div className="card-outline flex flex-col items-center justify-center px-6 py-12 text-center">
            <EmptyIllustration className="mb-4 h-auto w-[180px]" />
            <h3 className="font-display text-[17px] font-semibold text-fg">{tr(til, P.emptyTitle)}</h3>
            <p className="mt-1.5 max-w-sm text-sm text-fg-3">{tr(til, P.emptyDesc)}</p>
            <Button size="md" className="mt-5" onClick={() => setOpen(true)}>
              <Plus size={15} /> {tr(til, P.addWork)}
            </Button>
          </div>
        )
      ) : (
        <ul className="grid grid-cols-1 items-start gap-3 min-[460px]:grid-cols-2 sm:gap-4 lg:grid-cols-3">
          {visible.map((item, idx) => {
            const Icon = TYPE_META[item.type].icon;
            const src = thumbFor(item);
            const fallback = (
              <div className="flex h-full w-full items-center justify-center grain" style={{ background: fallbackBg(item.id) }} aria-hidden>
                <Icon size={28} className="text-white/80" />
              </div>
            );
            const confirming = confirmId === item.id;
            return (
              <li
                key={item.id}
                draggable={!selectMode && visible.length > 1 && !deletingId}
                onDragStart={(e) => onDragStart(e, item.id)}
                onDragOver={(e) => onDragOver(e, item.id)}
                onDrop={(e) => onDrop(e, item.id)}
                onDragEnd={onDragEnd}
                className={cn(
                  "card group relative flex flex-col overflow-hidden transition",
                  dragId === item.id && "opacity-50",
                  overId === item.id && dragId && dragId !== item.id && "ring-2 ring-accent ring-offset-2 ring-offset-surface",
                  selectMode && selected.has(item.id) && "ring-2 ring-fg",
                )}
                aria-busy={deletingId === item.id || savingOrder}
              >
                {/* Tanlash rejimi: butun karta ustida katta nishon */}
                {selectMode && (
                  <button
                    type="button"
                    role="checkbox"
                    aria-checked={selected.has(item.id)}
                    aria-label={P.selectAria[til](item.title)}
                    onClick={() => toggleSelect(item.id)}
                    className="absolute inset-0 z-10 flex items-start justify-end p-2.5 text-left"
                  >
                    <span className={cn("flex h-9 w-9 items-center justify-center rounded-full shadow-[var(--shadow-1)]", selected.has(item.id) ? "bg-fg text-surface" : "bg-surface text-fg-3")}>
                      {selected.has(item.id) ? <CheckSquare size={18} /> : <Square size={18} />}
                    </span>
                  </button>
                )}
                <div className="relative aspect-[4/3] overflow-hidden bg-surface-3">
                  {src ? <SafeImage src={src} alt={item.title} loading="lazy" fallback={fallback} className="h-full w-full object-cover transition duration-700 group-hover:scale-[1.04]" /> : fallback}
                  <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-black/35 via-transparent to-transparent" />
                  {idx === 0 && (
                    <span className="absolute bottom-2.5 left-2.5 inline-flex h-7 items-center gap-1 rounded-full bg-accent-strong px-2.5 text-[11px] font-bold text-white shadow-[var(--shadow-1)]" title={tr(til, P.coverTitle)}>
                      <Star size={11} className="fill-current" aria-hidden="true" /> {tr(til, P.cover)}
                    </span>
                  )}
                  {item.type === "image" && item.beforeUrl && (
                    <span className="absolute bottom-2.5 right-2.5 inline-flex h-7 items-center gap-1 rounded-full bg-surface px-2.5 text-[11px] font-semibold text-fg shadow-[var(--shadow-1)]">
                      <ChevronsLeftRight size={11} aria-hidden="true" /> {tr(til, P.beforeAfter)}
                    </span>
                  )}
                  <span className="absolute left-2.5 top-2.5 inline-flex h-7 items-center gap-1 rounded-full bg-surface px-2.5 text-[11px] font-semibold text-fg shadow-[var(--shadow-1)]">
                    <span className="tabular-nums text-fg-3">{idx + 1}</span>
                    <span className="text-fg-4" aria-hidden="true">
                      ·
                    </span>
                    <Icon size={11} className="text-fg-3" /> {tr(til, TYPE_META[item.type].label)}
                  </span>
                  {/* Tartib: oldinga / orqaga (44px nishonlar, chekkada o'chiq) */}
                  {visible.length > 1 && !selectMode && (
                    <div className="absolute right-2.5 top-2.5 inline-flex h-11 overflow-hidden rounded-full bg-surface shadow-[var(--shadow-1)]" role="group" aria-label={P.orderAria[til](item.title)}>
                      <button
                        type="button"
                        onKeyDown={(e) => onHandleKey(e, item.id)}
                        aria-label={P.dragAria[til](item.title)}
                        title={tr(til, P.dragTitle)}
                        className="flex h-11 w-9 cursor-grab items-center justify-center text-fg-3 transition hover:bg-fg/8 hover:text-fg active:cursor-grabbing"
                      >
                        <GripVertical size={15} />
                      </button>
                      <span className="my-3 w-px bg-line" aria-hidden="true" />
                      {idx > 0 && (
                        <>
                          <button type="button" onClick={() => moveTo(item.id, 0)} aria-label={P.makeCoverAria[til](item.title)} title={tr(til, P.makeCover)} className="flex h-11 w-11 items-center justify-center text-fg transition hover:bg-fg/8 active:scale-95">
                            <Star size={15} />
                          </button>
                          <span className="my-3 w-px bg-line" aria-hidden="true" />
                        </>
                      )}
                      <button
                        type="button"
                        onClick={() => move(item.id, -1)}
                        disabled={idx === 0 || Boolean(deletingId)}
                        aria-label={P.moveUpAria[til](item.title)}
                        title={tr(til, P.moveUp)}
                        className="flex h-11 w-11 items-center justify-center text-fg transition hover:bg-fg/8 active:scale-95 disabled:pointer-events-none disabled:opacity-35"
                      >
                        <ArrowUp size={15} />
                      </button>
                      <span className="my-3 w-px bg-line" aria-hidden="true" />
                      <button
                        type="button"
                        onClick={() => move(item.id, 1)}
                        disabled={idx === visible.length - 1 || Boolean(deletingId)}
                        aria-label={P.moveDownAria[til](item.title)}
                        title={tr(til, P.moveDown)}
                        className="flex h-11 w-11 items-center justify-center text-fg transition hover:bg-fg/8 active:scale-95 disabled:pointer-events-none disabled:opacity-35"
                      >
                        <ArrowDown size={15} />
                      </button>
                    </div>
                  )}
                </div>

                {editingId === item.id ? (
                  <EditForm
                    item={item}
                    onCancel={() => setEditingId(null)}
                    onSaved={(next) => {
                      setEdited((m) => ({ ...m, [item.id]: next }));
                      setEditingId(null);
                      setError(null);
                      setSuccess(tr(til, P.changesSaved));
                      router.refresh();
                    }}
                  />
                ) : (
                <div className="flex flex-1 flex-col p-3">
                  <p className="truncate text-[14px] font-semibold text-fg" title={item.title}>
                    {item.title}
                  </p>
                  <p className="mt-0.5 truncate text-[12px] text-fg-3">{item.description || hostOf(til, item.url)}</p>
                  {item.tags.length > 0 && (
                    <ul className="mt-2 flex flex-wrap gap-1" aria-label={tr(til, P.tagsAria)}>
                      {item.tags.map((t) => (
                        <li key={t} className="rounded-full bg-fg/6 px-2 py-0.5 text-[11px] font-medium text-fg-2">
                          #{t}
                        </li>
                      ))}
                    </ul>
                  )}

                  {/* Amallar: "Ochish" 44px pill + o'chirish (inline tasdiq, window.confirm emas) */}
                  {confirming ? (
                    <div className="expand-in mt-3 flex items-center gap-2" role="group" aria-label={tr(til, P.confirmDeleteAria)}>
                      <span className="min-w-0 flex-1 text-[12px] font-medium text-fg-2">{tr(til, P.deleteQ)}</span>
                      <Button size="sm" variant="danger" className="!h-10" onClick={() => remove(item.id)}>
                        {tr(til, FORMA.yes)}
                      </Button>
                      <Button size="sm" variant="outline" className="!h-10" onClick={() => setConfirmId(null)} autoFocus>
                        {tr(til, FORMA.no)}
                      </Button>
                    </div>
                  ) : (
                    <div className="mt-3 flex items-center gap-2">
                      <a
                        href={item.url}
                        target="_blank"
                        rel="noreferrer noopener"
                        className="inline-flex h-11 flex-1 items-center justify-center gap-1.5 rounded-full border border-line-2 text-[13px] font-semibold text-fg transition hover:border-fg hover:bg-fg/4 active:scale-[0.97]"
                      >
                        {tr(til, P.open)} <ArrowUpRight size={14} />
                        <span className="sr-only">{tr(til, P.newWindow)}</span>
                      </a>
                      <button
                        type="button"
                        onClick={() => {
                          setConfirmId(null);
                          setEditingId(item.id);
                        }}
                        disabled={Boolean(deletingId)}
                        aria-label={P.editAria[til](item.title)}
                        title={tr(til, P.edit)}
                        className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full border border-line text-fg-3 transition hover:border-fg hover:bg-fg/4 hover:text-fg active:scale-95 disabled:opacity-50"
                      >
                        <Pencil size={15} />
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmId(item.id)}
                        disabled={Boolean(deletingId)}
                        aria-label={P.deleteAria[til](item.title)}
                        className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full border border-line text-fg-3 transition hover:border-danger hover:bg-danger-soft hover:text-danger-text active:scale-95 disabled:opacity-50"
                      >
                        {deletingId === item.id ? <Spinner /> : <Trash2 size={15} />}
                      </button>
                    </div>
                  )}
                </div>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Kartadagi tahrirlash formasi (sarlavha, tavsif, muqova)             */
/* ------------------------------------------------------------------ */
type Editable = Pick<PortfolioItemDTO, "title" | "url" | "description" | "thumbnailUrl" | "tags" | "beforeUrl">;

/** Teglar kiritish (F61): Enter/vergul bilan qo'shish, chipni bosib olib tashlash, 5 tagacha */
function TagInput({ id, value, onChange, error }: { id: string; value: string[]; onChange: (next: string[]) => void; error?: string }) {
  const til = useLocale();
  const [text, setText] = useState("");
  const add = (raw: string) => {
    const v = raw.trim().replace(/^#/, "").replace(/,+$/, "").trim().slice(0, 30);
    setText("");
    if (!v || value.length >= MAX_TAGS || value.some((x) => x.toLowerCase() === v.toLowerCase())) return;
    onChange([...value, v]);
  };
  return (
    <div>
      <label htmlFor={id} className="field-label">
        {tr(til, P.tags)} <span className="font-normal text-fg-4">{P.tagsCount[til](value.length, MAX_TAGS)}</span>
      </label>
      <div className="field flex flex-wrap items-center gap-1.5 !py-1.5" onClick={() => document.getElementById(id)?.focus()}>
        {value.map((t) => (
          <button
            key={t}
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onChange(value.filter((x) => x !== t));
            }}
            className="inline-flex min-h-8 items-center gap-1 rounded-full bg-fg/8 px-2.5 text-[12px] font-semibold text-fg transition hover:bg-fg/12"
            aria-label={P.removeTagAria[til](t)}
          >
            #{t} <X size={11} />
          </button>
        ))}
        <span className="flex min-w-[120px] flex-1 items-center gap-1">
          <Hash size={13} className="shrink-0 text-fg-4" aria-hidden="true" />
          <input
            id={id}
            value={text}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" || e.key === ",") {
                e.preventDefault();
                add(text);
              } else if (e.key === "Backspace" && !text && value.length) onChange(value.slice(0, -1));
            }}
            onBlur={() => text.trim() && add(text)}
            disabled={value.length >= MAX_TAGS}
            maxLength={30}
            placeholder={tr(til, value.length ? FORMA.more : P.tagPh)}
            className="min-w-0 flex-1 bg-transparent py-1 text-[14px] text-fg outline-none placeholder:text-fg-4"
          />
        </span>
      </div>
      {error ? <p className="field-error">{error}</p> : <p className="mt-1 text-[12px] text-fg-4">{tr(til, P.tagHint)}</p>}
    </div>
  );
}

/** "Oldin" rasmi (F63): havola yoki yuklash */
function BeforeImageField({ id, value, onChange, error }: { id: string; value: string; onChange: (v: string) => void; error?: string }) {
  const til = useLocale();
  const [uploading, setUploading] = useState(false);
  const [progress, setProgress] = useState(0);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const upload = async (file: File) => {
    setUploadError(null);
    setUploading(true);
    setProgress(0);
    try {
      const json = await uploadWithProgress(file, setProgress);
      if (!json.ok) setUploadError(json.error);
      else onChange(json.data.url);
    } catch {
      setUploadError(tr(til, FORMA.imageUploadFailed));
    } finally {
      setUploading(false);
      if (fileRef.current) fileRef.current.value = "";
    }
  };
  return (
    <div>
      <label htmlFor={id} className="field-label">
        {tr(til, P.beforeLabel)} <span className="font-normal text-fg-4">{tr(til, P.beforeLabelHint)}</span>
      </label>
      {/* Har doim ustma-ust: tahrirlash kartasi tor (3 ustunli to'r), havola kesilib qolmasin */}
      <div className="flex flex-col items-start gap-2">
        <input id={id} className="field w-full" type="url" inputMode="url" value={value} onChange={(e) => onChange(e.target.value)} maxLength={300} placeholder="https://…/oldin.jpg" aria-invalid={Boolean(error)} />
        <Button type="button" variant="outline" size="md" onClick={() => fileRef.current?.click()} disabled={uploading} className="shrink-0">
          {uploading ? <Spinner /> : <Camera size={15} />} {uploading ? `${progress}%` : tr(til, FORMA.upload)}
        </Button>
        <input
          ref={fileRef}
          type="file"
          accept="image/*"
          className="sr-only"
          aria-label={tr(til, P.beforeUploadAria)}
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) void upload(f);
          }}
        />
      </div>
      {error || uploadError ? <p className="field-error">{error ?? uploadError}</p> : <p className="mt-1 text-[12px] text-fg-4">{tr(til, P.beforeHint)}</p>}
    </div>
  );
}

function EditForm({ item, onSaved, onCancel }: { item: PortfolioItemDTO; onSaved: (next: Editable) => void; onCancel: () => void }) {
  const til = useLocale();
  const [title, setTitle] = useState(item.title);
  const [description, setDescription] = useState(item.description ?? "");
  // Rasm turida muqova — rasmning o'zi; YouTube muqovasi avtomatik bo'lsa maydon bo'sh ko'rsatiladi
  const autoThumb = item.type === "video" && youtubeId(item.url) ? `https://i.ytimg.com/vi/${youtubeId(item.url)}/hqdefault.jpg` : null;
  const [thumbnailUrl, setThumbnailUrl] = useState(item.type === "image" || item.thumbnailUrl === autoThumb ? "" : (item.thumbnailUrl ?? ""));
  const [tags, setTags] = useState<string[]>(item.tags);
  const [beforeUrl, setBeforeUrl] = useState(item.beforeUrl ?? "");
  const [videoUrl, setVideoUrl] = useState(item.url);
  const [uploading, setUploading] = useState(false);
  const [progress, setProgress] = useState(0);
  const [busy, setBusy] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const titleRef = useRef<HTMLInputElement>(null);
  const videoRef = useRef<HTMLInputElement>(null);
  const uid = `pe-${item.id}`;

  /** Videoni almashtirish: yangi fayl yuklanadi, muqova — yangi videoning birinchi kadri */
  const replaceVideo = async (file: File) => {
    setError(null);
    setUploading(true);
    setProgress(0);
    try {
      const att = await uploadAttachment(file, { docs: true, onProgress: (r) => setProgress(Math.min(99, Math.round(r * 100))) });
      if (!/^video\//.test(att.type ?? "") && !/\.(?:mp4|webm|mov)(?:$|\?)/i.test(att.url)) {
        setError(tr(til, P.videoUploadHint));
        return;
      }
      setVideoUrl(att.url);
      setThumbnailUrl(att.poster ?? "");
    } catch (e) {
      setError(e instanceof Error ? e.message : tr(til, FORMA.networkError));
    } finally {
      setUploading(false);
      if (videoRef.current) videoRef.current.value = "";
    }
  };

  useEffect(() => {
    titleRef.current?.focus();
  }, []);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (busy) return;
    setError(null);
    setErrors({});
    setBusy(true);
    try {
      const res = await fetch(`/api/portfolio/${item.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title: title.trim(),
          description: description.trim(),
          tags,
          ...(item.type === "image" ? { beforeUrl: beforeUrl.trim() } : { thumbnailUrl: thumbnailUrl.trim() }),
          ...(item.type === "video" && videoUrl.trim() !== item.url ? { url: videoUrl.trim() } : {}),
        }),
      });
      const json = (await res.json()) as ApiResponse<Editable & { id: string }>;
      if (!json.ok) {
        setError(json.error);
        if (json.fields) setErrors(json.fields);
        return;
      }
      onSaved({ title: json.data.title, url: json.data.url, description: json.data.description, thumbnailUrl: json.data.thumbnailUrl, tags: json.data.tags, beforeUrl: json.data.beforeUrl });
    } catch {
      setError(tr(til, FORMA.networkRetry));
    } finally {
      setBusy(false);
    }
  };

  return (
    <form
      onSubmit={submit}
      onKeyDown={(e) => {
        if (e.key === "Escape") onCancel();
      }}
      className="flex flex-1 flex-col gap-3 p-3 animate-fade-up"
      style={{ animationDuration: "0.2s" }}
      aria-label={P.editAria[til](item.title)}
      noValidate
    >
      <div>
        <label htmlFor={`${uid}-title`} className="field-label">
          {tr(til, P.title)}
        </label>
        <input ref={titleRef} id={`${uid}-title`} className="field" value={title} onChange={(e) => setTitle(e.target.value)} maxLength={100} aria-invalid={Boolean(errors.title)} />
        {errors.title && <p className="field-error">{errors.title}</p>}
      </div>
      <div>
        <label htmlFor={`${uid}-desc`} className="field-label">
          {tr(til, P.description)} <span className="font-normal text-fg-4">{tr(til, FORMA.optional)}</span>
        </label>
        <textarea id={`${uid}-desc`} className="field min-h-[72px] resize-y" value={description} onChange={(e) => setDescription(e.target.value.slice(0, 500))} maxLength={500} aria-invalid={Boolean(errors.description)} />
        <div className="mt-1 flex items-start justify-between gap-3">
          {errors.description ? <p className="field-error !mt-0">{errors.description}</p> : <span />}
          <span className="shrink-0 text-[12px] tabular-nums text-fg-4">{description.length}/500</span>
        </div>
      </div>
      {item.type === "video" && (
        <div>
          <label htmlFor={`${uid}-video`} className="field-label">
            {tr(til, P.videoLink)}
          </label>
          <div className="flex flex-col gap-2">
            <input id={`${uid}-video`} className="field" type="url" inputMode="url" value={videoUrl} onChange={(e) => setVideoUrl(e.target.value)} maxLength={500} aria-invalid={Boolean(errors.url)} />
            <Button type="button" variant="outline" size="sm" className="!h-10" onClick={() => videoRef.current?.click()} disabled={uploading || busy}>
              {uploading ? <Spinner /> : <Play size={14} />} {uploading ? `${progress}%` : tr(til, P.replaceVideo)}
            </Button>
            <input
              ref={videoRef}
              type="file"
              accept="video/mp4,video/webm,video/quicktime,.mp4,.webm,.mov"
              className="sr-only"
              aria-label={tr(til, P.replaceVideo)}
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) void replaceVideo(f);
              }}
            />
          </div>
          {errors.url ? <p className="field-error">{errors.url}</p> : videoUrl.trim() !== item.url && <p className="mt-1 text-[12px] text-fg-4">{tr(til, P.videoReplacedHint)}</p>}
        </div>
      )}
      {item.type !== "image" && (
        <div>
          <label htmlFor={`${uid}-thumb`} className="field-label">
            {tr(til, P.thumb)} <span className="font-normal text-fg-4">{tr(til, FORMA.optional)}</span>
          </label>
          <input id={`${uid}-thumb`} className="field" type="url" inputMode="url" value={thumbnailUrl} onChange={(e) => setThumbnailUrl(e.target.value)} maxLength={300} placeholder="https://…/muqova.jpg" aria-invalid={Boolean(errors.thumbnailUrl)} />
          {errors.thumbnailUrl ? <p className="field-error">{errors.thumbnailUrl}</p> : item.type === "video" && <p className="mt-1 text-[12px] text-fg-4">{tr(til, P.thumbAutoHint)}</p>}
        </div>
      )}
      <TagInput id={`${uid}-tags`} value={tags} onChange={setTags} error={errors.tags} />
      {item.type === "image" && <BeforeImageField id={`${uid}-before`} value={beforeUrl} onChange={setBeforeUrl} error={errors.beforeUrl} />}
      {error && (
        <p role="alert" className="inline-flex items-center gap-1.5 text-[12.5px] font-medium text-danger">
          <AlertCircle size={14} /> {error}
        </p>
      )}
      <div className="mt-auto flex items-center gap-2">
        <Button type="submit" size="sm" variant="accent" className="!h-10 flex-1" disabled={busy || uploading}>
          {busy ? <Spinner /> : tr(til, FORMA.save)}
        </Button>
        <Button type="button" size="sm" variant="outline" className="!h-10" onClick={onCancel} disabled={busy}>
          {tr(til, FORMA.cancel)}
        </Button>
      </div>
    </form>
  );
}

/* ------------------------------------------------------------------ */
/* Ish qo'shish formasi                                                */
/* ------------------------------------------------------------------ */
function uploadWithProgress(file: File, onProgress: (pct: number) => void): Promise<ApiResponse<{ url: string }>> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("POST", "/api/upload");
    xhr.upload.onprogress = (e) => {
      if (e.lengthComputable) onProgress(Math.round((e.loaded / e.total) * 100));
    };
    xhr.onload = () => {
      try {
        resolve(JSON.parse(xhr.responseText) as ApiResponse<{ url: string }>);
      } catch {
        reject(new Error("bad json"));
      }
    };
    xhr.onerror = () => reject(new Error("network"));
    const fd = new FormData();
    fd.append("file", file);
    xhr.send(fd);
  });
}

function AddForm({ onAdded, onClose }: { onAdded: () => void; onClose?: () => void }) {
  const til = useLocale();
  const [type, setType] = useState<PortfolioType>("image");
  const [title, setTitle] = useState("");
  const [url, setUrl] = useState("");
  const [thumbnailUrl, setThumbnailUrl] = useState("");
  const [description, setDescription] = useState("");
  const [tags, setTags] = useState<string[]>([]);
  const [pair, setPair] = useState(false);
  const [beforeUrl, setBeforeUrl] = useState("");
  const [uploading, setUploading] = useState(false);
  const [progress, setProgress] = useState(0);
  const [busy, setBusy] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const videoRef = useRef<HTMLInputElement>(null);
  const titleRef = useRef<HTMLInputElement>(null);
  const urlRef = useRef<HTMLInputElement>(null);

  const meta = TYPE_META[type];
  const preview = thumbFor({ type, url: url.trim(), thumbnailUrl: thumbnailUrl.trim() || null });

  const upload = async (file: File) => {
    setError(null);
    setUploading(true);
    setProgress(0);
    try {
      const json = await uploadWithProgress(file, setProgress);
      if (!json.ok) {
        setError(json.error);
        return;
      }
      setProgress(100);
      // Server qaytargan yo'l o'zgarishsiz saqlanadi (/uploads/… — domen bazaga yozilmaydi)
      setUrl(json.data.url);
      if (!title.trim()) setTitle(file.name.replace(/\.[a-z0-9]+$/i, "").replace(/[-_]+/g, " ").slice(0, 100));
    } catch {
      setError(tr(til, FORMA.imageUploadFailed));
    } finally {
      setUploading(false);
      if (fileRef.current) fileRef.current.value = "";
    }
  };

  /** Video fayl: R2/Blob'ga to'g'ridan-to'g'ri (katta fayl ham), muqova — birinchi kadr */
  const uploadVideoFile = async (file: File) => {
    setError(null);
    setUploading(true);
    setProgress(0);
    try {
      const att = await uploadAttachment(file, { docs: true, onProgress: (r) => setProgress(Math.min(99, Math.round(r * 100))) });
      if (!/^video\//.test(att.type ?? "") && !/\.(?:mp4|webm|mov)(?:$|\?)/i.test(att.url)) {
        setError(tr(til, P.videoUploadHint));
        return;
      }
      setProgress(100);
      setUrl(att.url);
      if (att.poster && !thumbnailUrl.trim()) setThumbnailUrl(att.poster);
      if (!title.trim()) setTitle(file.name.replace(/\.[a-z0-9]+$/i, "").replace(/[-_]+/g, " ").slice(0, 100));
    } catch (e) {
      setError(e instanceof Error ? e.message : tr(til, FORMA.networkError));
    } finally {
      setUploading(false);
      if (videoRef.current) videoRef.current.value = "";
    }
  };

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (busy) return;
    setError(null);
    setErrors({});
    setBusy(true);
    try {
      const res = await fetch("/api/portfolio", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title: title.trim(),
          type,
          url: url.trim(),
          thumbnailUrl: type === "image" ? "" : thumbnailUrl.trim(),
          description: description.trim(),
          tags,
          beforeUrl: type === "image" && pair ? beforeUrl.trim() : "",
        }),
      });
      const json = (await res.json()) as ApiResponse<{ id: string }>;
      if (!json.ok) {
        setError(json.error);
        if (json.fields) {
          setErrors(json.fields);
          // Server xatosidan keyin birinchi noto'g'ri maydonga fokus
          if (json.fields.title) titleRef.current?.focus();
          else if (json.fields.url) urlRef.current?.focus();
        }
        return;
      }
      setTitle("");
      setUrl("");
      setThumbnailUrl("");
      setDescription("");
      setTags([]);
      setPair(false);
      setBeforeUrl("");
      setProgress(0);
      onAdded();
    } catch {
      setError(tr(til, FORMA.networkError));
    } finally {
      setBusy(false);
    }
  };

  return (
    <form onSubmit={submit} className="card expand-in p-5 sm:p-6" noValidate>
      <div className="flex items-start justify-between gap-3">
        <div>
          <h2 className="font-display text-[17px] font-semibold text-fg">{tr(til, P.newWork)}</h2>
          <p className="text-[12px] text-fg-3">{tr(til, meta.hint)}</p>
        </div>
        {onClose && (
          <button type="button" onClick={onClose} aria-label={tr(til, FORMA.close)} className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-fg-2 transition hover:bg-fg/6 hover:text-fg active:scale-95">
            <X size={17} />
          </button>
        )}
      </div>

      <div className="mt-4 grid grid-cols-1 gap-5 lg:grid-cols-[minmax(0,1fr)_220px]">
        <div className="space-y-4">
          {/* Tur */}
          <div>
            <span className="field-label">{tr(til, P.type)}</span>
            <div className="segment" role="radiogroup" aria-label={tr(til, P.typeAria)}>
              {(Object.keys(TYPE_META) as PortfolioType[]).map((t) => {
                const I = TYPE_META[t].icon;
                return (
                  <button key={t} type="button" role="radio" aria-checked={type === t} className="segment-item inline-flex min-h-[38px] items-center gap-1.5" data-active={type === t} onClick={() => setType(t)}>
                    <I size={13} /> {tr(til, TYPE_META[t].label)}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Sarlavha */}
          <div>
            <label htmlFor="pm-title" className="field-label">
              {tr(til, P.title)}
            </label>
            <input ref={titleRef} id="pm-title" className="field" value={title} onChange={(e) => setTitle(e.target.value)} maxLength={100} placeholder={tr(til, P.titlePh)} aria-invalid={Boolean(errors.title)} />
            {errors.title && <p className="field-error">{errors.title}</p>}
          </div>

          {/* Havola */}
          <div>
            <label htmlFor="pm-url" className="field-label">
              {tr(til, type === "image" ? P.typeImage : type === "video" ? P.videoLink : P.typeLink)}
            </label>
            <div className="flex flex-col gap-2 sm:flex-row">
              <div className="relative flex-1">
                <Link2 size={15} className="pointer-events-none absolute inset-y-0 left-4 my-auto text-fg-4" />
                <input ref={urlRef} id="pm-url" className="field pl-10" type="url" inputMode="url" value={url} onChange={(e) => setUrl(e.target.value)} maxLength={500} placeholder={tr(til, meta.placeholder)} aria-invalid={Boolean(errors.url)} />
              </div>
              {type === "image" && (
                <>
                  <Button type="button" variant="outline" size="md" onClick={() => fileRef.current?.click()} disabled={uploading} className="shrink-0">
                    {uploading ? <Spinner /> : <Camera size={15} />} {uploading ? `${progress}%` : tr(til, FORMA.upload)}
                  </Button>
                  <input
                    ref={fileRef}
                    type="file"
                    accept="image/*"
                    className="sr-only"
                    aria-label={tr(til, P.uploadImageAria)}
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      if (f) void upload(f);
                    }}
                  />
                </>
              )}
              {type === "video" && (
                <>
                  <Button type="button" variant="outline" size="md" onClick={() => videoRef.current?.click()} disabled={uploading} className="shrink-0">
                    {uploading ? <Spinner /> : <Play size={15} />} {uploading ? `${progress}%` : tr(til, P.uploadVideo)}
                  </Button>
                  <input
                    ref={videoRef}
                    type="file"
                    accept="video/mp4,video/webm,video/quicktime,.mp4,.webm,.mov"
                    className="sr-only"
                    aria-label={tr(til, P.uploadVideoAria)}
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      if (f) void uploadVideoFile(f);
                    }}
                  />
                </>
              )}
            </div>
            {type === "video" && /^https?:\/\/(?:www\.)?(?:t|telegram)\.me\//i.test(url.trim()) && (
              <p className="mt-2 rounded-[10px] bg-warning-soft px-3 py-2 text-[12.5px] leading-snug text-warning-text">
                {til === "ru" ? "Telegram не показывает большие видео (~20 МБ+) на других сайтах — посетители увидят «Media is too big». Лучше загрузите файл кнопкой «Загрузить видео»." : "Telegram katta videolarni (~20 MB+) boshqa saytlarda ko'rsatmaydi — mijoz «Media is too big» ko'radi. Yaxshisi videoni «Video yuklash» tugmasi bilan fayl qilib yuklang."}
              </p>
            )}
            {/* Yuklash jarayoni */}
            {(uploading || (progress > 0 && progress < 100)) && (
              <div className="mt-2" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={progress} aria-label={tr(til, P.uploadingAria)}>
                <div className="h-1.5 overflow-hidden rounded-full bg-fg/8">
                  <div className={cn("h-full rounded-full bg-accent transition-[width] duration-300", progress >= 100 && "animate-pulse")} style={{ width: `${Math.max(4, progress)}%` }} />
                </div>
                <p className="mt-1 text-[12px] text-fg-3">{progress < 100 ? P.uploadingPct[til](progress) : tr(til, P.processing)}</p>
              </div>
            )}
            {errors.url ? (
              <p className="field-error">{errors.url}</p>
            ) : type === "image" && !uploading ? (
              <p className="mt-1 text-[12px] text-fg-4">{tr(til, P.imageHint)}</p>
            ) : type === "video" && !uploading ? (
              <p className="mt-1 text-[12px] text-fg-4">{tr(til, P.videoUploadHint)}</p>
            ) : null}
          </div>

          {/* Muqova (video/havola uchun) */}
          {type !== "image" && (
            <div>
              <label htmlFor="pm-thumb" className="field-label">
                {tr(til, P.thumb)} <span className="font-normal text-fg-4">{tr(til, FORMA.optional)}</span>
              </label>
              <input id="pm-thumb" className="field" type="url" inputMode="url" value={thumbnailUrl} onChange={(e) => setThumbnailUrl(e.target.value)} maxLength={300} placeholder="https://…/muqova.jpg" aria-invalid={Boolean(errors.thumbnailUrl)} />
              {errors.thumbnailUrl ? <p className="field-error">{errors.thumbnailUrl}</p> : type === "video" && <p className="mt-1 text-[12px] text-fg-4">{tr(til, P.thumbYoutubeHint)}</p>}
            </div>
          )}

          {/* Oldin / keyin (F63) — faqat rasm */}
          {type === "image" && (
            <div className="space-y-3">
              <div className="flex min-h-11 items-center justify-between gap-3 rounded-[var(--r-sm)] border border-line px-3.5 py-2">
                <span id="pm-pair-label" className="text-[13.5px] font-medium text-fg">
                  {tr(til, P.pair)}
                  <span className="block text-[12px] font-normal text-fg-3">{tr(til, P.pairHint)}</span>
                </span>
                <button type="button" role="switch" aria-checked={pair} aria-labelledby="pm-pair-label" onClick={() => setPair((v) => !v)} className="switch" />
              </div>
              {pair && <BeforeImageField id="pm-before" value={beforeUrl} onChange={setBeforeUrl} error={errors.beforeUrl} />}
            </div>
          )}

          <TagInput id="pm-tags" value={tags} onChange={setTags} error={errors.tags} />

          {/* Tavsif */}
          <div>
            <label htmlFor="pm-desc" className="field-label">
              {tr(til, P.description)} <span className="font-normal text-fg-4">{tr(til, FORMA.optional)}</span>
            </label>
            <textarea id="pm-desc" className="field min-h-[88px] resize-y" value={description} onChange={(e) => setDescription(e.target.value.slice(0, 500))} maxLength={500} placeholder={tr(til, P.descPh)} aria-invalid={Boolean(errors.description)} />
            <div className="mt-1 flex items-start justify-between gap-3">
              {errors.description ? <p className="field-error !mt-0">{errors.description}</p> : <span />}
              <span className="shrink-0 text-[12px] tabular-nums text-fg-4">{description.length}/500</span>
            </div>
          </div>
        </div>

        {/* Ko'rinish */}
        <div>
          <span className="field-label">{tr(til, P.preview)}</span>
          <div className="card-outline relative aspect-[4/3] overflow-hidden">
            {preview ? (
              <SafeImage
                key={preview}
                src={preview}
                alt={tr(til, P.preview)}
                className="h-full w-full object-cover"
                fallback={
                  <div className="flex h-full w-full items-center justify-center grain" style={{ background: fallbackBg(title || url || "x") }}>
                    <meta.icon size={28} className="text-white/80" />
                  </div>
                }
              />
            ) : (
              <div className="flex h-full w-full flex-col items-center justify-center gap-1 text-[12px] text-fg-3">
                <meta.icon size={22} className="text-fg-4" />
                {tr(til, type === "link" ? P.linkCard : P.imageShown)}
              </div>
            )}
            {title && (
              <div className="pointer-events-none absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/55 to-transparent p-2.5">
                <p className="line-clamp-2 text-[12px] font-semibold text-white drop-shadow">{title}</p>
              </div>
            )}
          </div>
        </div>
      </div>

      {error && (
        <div role="alert" className="mt-4 inline-flex items-center gap-2 rounded-full bg-danger-soft px-3.5 py-2 text-[13px] font-medium text-danger-text">
          <AlertCircle size={15} /> {error}
        </div>
      )}

      <div className="mt-5 flex items-center justify-end gap-2 border-t border-line pt-4">
        <Button type="submit" variant="accent" disabled={busy || uploading} className="min-w-[160px]">
          {busy ? (
            <Spinner />
          ) : (
            <>
              <Plus size={15} /> {tr(til, P.add)}
            </>
          )}
        </Button>
      </div>
    </form>
  );
}
