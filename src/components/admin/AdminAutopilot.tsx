"use client";

import { useCallback, useEffect, useState } from "react";
import { ArrowUpRight, Bot, Hand, Loader2, Play, Undo2 } from "lucide-react";
import { adminApi, errText } from "@/components/admin/admin-api";
import { showToast } from "@/components/ui/toast";
import { useConfirm } from "@/components/ui/ConfirmDialog";
import { cn, formatDateTime } from "@/lib/utils";

/**
 * Admin → Tizim: «Claude avtopiloti» (lib/ai/autopilot.ts). Uch yo'nalish kaliti, oxirgi yugurish, so'nggi qarorlar va bekor qilish.
 */
type Area = "moderation" | "feedback" | "content";
interface Action {
  id: string;
  kind: string;
  targetType: string;
  targetId: string;
  decision: string;
  reason: string;
  label: string;
  createdAt: number;
  undoneAt: number | null;
}
interface Data {
  status: { configured: boolean; settings: Record<Area, boolean>; lastRun: { at: number; counts: Record<string, number> } | null; last24h: number };
  actions: Action[];
  skipped: Array<{ id: string; kind: string; label: string; reason: string; createdAt: number; href: string }>;
}

const AREAS: Array<{ key: Area; title: string; text: string }> = [
  { key: "moderation", title: "Moderatsiya", text: "Profil tasdig'i, maqolalar, shikoyatlar (yashiradi), mentor arizalari" },
  { key: "feedback", title: "Fikrlarga javob", text: "Foydalanuvchi murojaatlariga javob yozadi va yuboradi" },
  { key: "content", title: "Kontent", text: "Rasmiy kanalga kuniga 1 post, haftasiga 1 blog maqola" },
];

const KIND: Record<string, string> = { verify: "Profil", article: "Maqola", report: "Shikoyat", mentor: "Mentor", feedback: "Fikr", channel_post: "Kanal posti", blog_post: "Blog maqola" };
const DECISION: Record<string, [string, string]> = {
  approve: ["Tasdiqlandi", "bg-success-soft text-success-text"],
  reject: ["Rad etildi", "bg-danger/10 text-danger"],
  hide: ["Yashirildi", "bg-warning-soft text-warning-text"],
  keep: ["Qoldirildi", "bg-fg/[0.06] text-fg-2"],
  reply: ["Javob berildi", "bg-fg/[0.06] text-fg-2"],
  publish: ["Joylandi", "bg-success-soft text-success-text"],
};
const UNDOABLE = (a: Action) => !a.undoneAt && (["approve", "hide", "publish"].includes(a.decision) || (a.kind === "verify" && a.decision === "reject") || (a.kind === "article" && a.decision === "reject"));

export function AdminAutopilot() {
  const [d, setD] = useState<Data | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const confirm = useConfirm();

  const load = useCallback(async () => {
    try {
      setD(await adminApi<Data>("/api/admin/avtopilot"));
    } catch (e) {
      showToast(errText(e, "Yuklab bo'lmadi"), "error");
    }
  }, []);
  useEffect(() => {
    void load();
  }, [load]);

  async function toggle(key: Area, on: boolean) {
    setBusy(key);
    try {
      await adminApi("/api/admin/avtopilot", { method: "PATCH", json: { [key]: on } });
      await load();
    } catch (e) {
      showToast(errText(e), "error");
    } finally {
      setBusy(null);
    }
  }

  async function run() {
    setBusy("run");
    try {
      await adminApi("/api/admin/avtopilot", { method: "POST", json: { action: "run" } });
      showToast("Avtopilot ishga tushdi — natijalar bir-ikki daqiqada shu ro'yxatda chiqadi", "success");
      window.setTimeout(() => void load(), 45_000);
    } catch (e) {
      showToast(errText(e), "error");
    } finally {
      setBusy(null);
    }
  }

  async function undo(a: Action) {
    const yes = await confirm({ title: "Qaror bekor qilinsinmi?", text: `${KIND[a.kind] ?? a.kind}: «${a.label}»`, confirmLabel: "Bekor qilish", danger: true });
    if (!yes) return;
    setBusy(a.id);
    try {
      const r = await adminApi<{ note: string }>("/api/admin/avtopilot", { method: "POST", json: { action: "undo", id: a.id } });
      showToast(r.note || "Bekor qilindi", "success");
      await load();
    } catch (e) {
      showToast(errText(e), "error");
    } finally {
      setBusy(null);
    }
  }

  if (!d) return <div className="card h-28 skeleton" aria-busy="true" />;
  const { status } = d;

  return (
    <div className="card p-5 sm:p-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h3 className="flex items-center gap-2 text-[15px] font-semibold text-fg">
            <Bot size={17} className={status.configured ? "text-accent" : "text-fg-3"} /> Claude avtopiloti
          </h3>
          <p className="mt-1 max-w-[64ch] text-[13px] leading-relaxed text-fg-3">
            Sizning o&apos;rningizga moderatsiya, javoblar va kontentni bajaradi. Har bir qaror quyida sababi bilan yoziladi — keragini bir bosishda bekor qilasiz. Ishonchi yetmagan holatlarni navbatda sizga qoldiradi. To&apos;lovlarga tegmaydi.
          </p>
        </div>
        <button type="button" disabled={!status.configured || busy === "run"} onClick={() => void run()} className="inline-flex h-9 items-center gap-1.5 rounded-full bg-ink px-4 text-[12.5px] font-semibold text-ink-fg disabled:opacity-40">
          {busy === "run" ? <Loader2 size={13} className="animate-spin" /> : <Play size={13} />} Hozir ishga tushirish
        </button>
      </div>

      {!status.configured && (
        <p className="mt-3 rounded-[12px] bg-warning-soft px-3 py-2 text-[12.5px] text-warning-text">Vercel'da <code>ANTHROPIC_API_KEY</code> qo&apos;yilmagan — avtopilot ishlamaydi.</p>
      )}

      <ul className="mt-4 grid gap-2 sm:grid-cols-3">
        {AREAS.map((a) => {
          const on = status.settings[a.key];
          return (
            <li key={a.key}>
              <label className={cn("flex h-full cursor-pointer items-start gap-3 rounded-[14px] border p-3 transition-colors", on ? "border-fg/30" : "border-line")}>
                <input type="checkbox" className="mt-0.5 h-4 w-4 accent-[var(--accent)]" checked={on} disabled={busy === a.key} onChange={(e) => void toggle(a.key, e.target.checked)} />
                <span className="min-w-0">
                  <span className="block text-[13.5px] font-semibold text-fg">{a.title}</span>
                  <span className="mt-0.5 block text-[12px] leading-snug text-fg-3">{a.text}</span>
                </span>
              </label>
            </li>
          );
        })}
      </ul>

      <p className="mt-3 text-[12px] text-fg-3">
        So&apos;nggi 24 soatda: <b className="text-fg-2">{status.last24h}</b> ta qaror
        {status.lastRun ? ` · oxirgi yugurish ${formatDateTime(status.lastRun.at)}` : " · hali ishlamagan"}
      </p>

      {d.skipped.length > 0 && (
        <div className="mt-4">
          <p className="flex items-center gap-1.5 text-[13px] font-semibold text-fg">
            <Hand size={14} className="text-warning-text" /> Sizga qoldirildi
            <span className="rounded-full bg-warning-soft px-1.5 text-[11px] font-bold tabular-nums text-warning-text">{d.skipped.length}</span>
          </p>
          <p className="mt-0.5 text-[12px] text-fg-3">Claude ko&apos;rib chiqdi, lekin ishonchi yetmagani uchun o&apos;zi hal qilmadi — sababi bilan. Siz hal qilsangiz yoki holat o&apos;zgarsa, ro&apos;yxatdan tushadi.</p>
          <ul className="mt-2 divide-y divide-line rounded-[14px] border border-warning/30">
            {d.skipped.map((a) => (
              <li key={a.id} className="px-3 py-2.5">
                <div className="flex min-w-0 items-center gap-2">
                  <span className="shrink-0 text-[11.5px] font-semibold text-fg-3">{KIND[a.kind] ?? a.kind}</span>
                  <span className="min-w-0 flex-1 truncate text-[13px] font-semibold text-fg" data-no-auto>
                    {a.label}
                  </span>
                  <a href={a.href} className="inline-flex h-7 shrink-0 items-center gap-1 rounded-full border border-line-2 px-2.5 text-[11.5px] font-semibold text-fg-2 hover:text-fg">
                    Hal qilish <ArrowUpRight size={12} />
                  </a>
                </div>
                <p className="mt-1 line-clamp-2 text-[12px] leading-snug text-fg-3" data-no-auto>
                  {a.reason}
                </p>
                <p className="mt-0.5 text-[11px] text-fg-4">{formatDateTime(a.createdAt)}</p>
              </li>
            ))}
          </ul>
        </div>
      )}

      <div className="mt-4">
        <p className="text-[13px] font-semibold text-fg">So&apos;nggi qarorlar</p>
        {d.actions.length ? (
          <ul className="mt-2 divide-y divide-line rounded-[14px] border border-line">
            {d.actions.map((a) => {
              const [dLabel, dCls] = DECISION[a.decision] ?? [a.decision, "bg-fg/[0.06] text-fg-2"];
              return (
                <li key={a.id} className={cn("px-3 py-2.5", a.undoneAt ? "opacity-55" : null)}>
                  <div className="flex min-w-0 items-center gap-2">
                    <span className="shrink-0 text-[11.5px] font-semibold text-fg-3">{KIND[a.kind] ?? a.kind}</span>
                    <span className="min-w-0 flex-1 truncate text-[13px] font-semibold text-fg" data-no-auto>
                      {a.label}
                    </span>
                    <span className={cn("shrink-0 rounded-full px-2 py-0.5 text-[10.5px] font-bold", dCls)}>{a.undoneAt ? "Bekor qilingan" : dLabel}</span>
                    {UNDOABLE(a) && (
                      <button type="button" disabled={busy === a.id} onClick={() => void undo(a)} aria-label="Bekor qilish" title="Bekor qilish" className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-fg-3 hover:bg-fg/6 hover:text-fg">
                        {busy === a.id ? <Loader2 size={13} className="animate-spin" /> : <Undo2 size={13} />}
                      </button>
                    )}
                  </div>
                  <p className="mt-1 line-clamp-2 text-[12px] leading-snug text-fg-3" data-no-auto>
                    {a.reason}
                  </p>
                  <p className="mt-0.5 text-[11px] text-fg-4">{formatDateTime(a.createdAt)}</p>
                </li>
              );
            })}
          </ul>
        ) : (
          <p className="mt-1 text-[12.5px] text-fg-3">Hali qaror yo&apos;q.</p>
        )}
      </div>
    </div>
  );
}
