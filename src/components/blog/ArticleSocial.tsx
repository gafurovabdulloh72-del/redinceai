"use client";

import { useState, type FormEvent } from "react";
import Link from "next/link";
import { Heart, MessageCircle, Trash2 } from "lucide-react";
import { Avatar, VerifiedBadge } from "@/components/ui";
import { useToast } from "@/components/ui/toast";
import { useConfirm } from "@/components/ui/ConfirmDialog";
import { cn } from "@/lib/utils";

export interface ArticleCommentItem {
  id: string;
  body: string;
  createdAt: number;
  author: { id: string; name: string; avatarUrl: string | null; slug: string | null; isVerified: boolean } | null;
  canDelete: boolean;
}

const fmt = (ms: number) => {
  const d = new Date(ms + 5 * 3_600_000);
  return `${String(d.getUTCDate()).padStart(2, "0")}.${String(d.getUTCMonth() + 1).padStart(2, "0")}.${d.getUTCFullYear()} ${String(d.getUTCHours()).padStart(2, "0")}:${String(d.getUTCMinutes()).padStart(2, "0")}`;
};

/** Maqola ostida: yurakcha (toggle) + izohlar (o'qish — hamma, yozish — kirgan foydalanuvchi) */
export function ArticleSocial({ articleId, slug, loggedIn, initialLikes, initialLiked, initialComments }: { articleId: string; slug: string; loggedIn: boolean; initialLikes: number; initialLiked: boolean; initialComments: ArticleCommentItem[] }) {
  const { toast } = useToast();
  const confirm = useConfirm();
  const [likes, setLikes] = useState(initialLikes);
  const [liked, setLiked] = useState(initialLiked);
  const [pop, setPop] = useState(0);
  const [comments, setComments] = useState(initialComments);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const loginHref = `/auth/kirish?next=${encodeURIComponent(`/blog/${slug}#izohlar`)}`;

  async function toggleLike() {
    if (!loggedIn) return void (window.location.href = loginHref);
    const prev = { likes, liked };
    setLiked(!liked);
    setLikes(likes + (liked ? -1 : 1));
    if (!liked) setPop((n) => n + 1);
    try {
      const r = await fetch(`/api/maqolalar/${articleId}/like`, { method: "POST" });
      const j = (await r.json()) as { ok: boolean; data?: { count: number; liked: boolean }; error?: string };
      if (!j.ok || !j.data) throw new Error(j.error);
      setLikes(j.data.count);
      setLiked(j.data.liked);
    } catch (e) {
      setLikes(prev.likes);
      setLiked(prev.liked);
      toast(e instanceof Error && e.message ? e.message : "Xatolik", "error");
    }
  }

  async function submit(e: FormEvent) {
    e.preventDefault();
    const body = text.trim();
    if (body.length < 2 || busy) return;
    setBusy(true);
    try {
      const r = await fetch(`/api/maqolalar/${articleId}/izohlar`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ body }) });
      const j = (await r.json()) as { ok: boolean; data?: { item: ArticleCommentItem }; error?: string };
      if (!j.ok || !j.data) throw new Error(j.error);
      setComments((c) => [...c, j.data!.item]);
      setText("");
    } catch (err) {
      toast(err instanceof Error && err.message ? err.message : "Izoh yuborilmadi", "error");
    } finally {
      setBusy(false);
    }
  }

  async function remove(id: string) {
    if (!(await confirm({ title: "Izohni o'chirasizmi?", confirmLabel: "O'chirish", danger: true }))) return;
    const r = await fetch(`/api/maqolalar/${articleId}/izohlar?comment=${encodeURIComponent(id)}`, { method: "DELETE" }).catch(() => null);
    const j = r ? ((await r.json().catch(() => null)) as { ok?: boolean; error?: string } | null) : null;
    if (!j?.ok) return toast(j?.error || "O'chirilmadi", "error");
    setComments((c) => c.filter((x) => x.id !== id));
  }

  return (
    <section id="izohlar" className="mt-8 scroll-mt-20 border-t border-line pt-5" aria-label="Fikrlar">
      <div className="flex items-center gap-2">
        <button
          type="button"
          onClick={() => void toggleLike()}
          aria-pressed={liked}
          aria-label={liked ? "Yurakchani olish" : "Yoqdi"}
          className={cn("press inline-flex h-10 items-center gap-2 rounded-full border px-4 text-[14px] font-semibold transition-[border-color,color]", liked ? "border-[#ff3040] text-[#ff3040]" : "border-line text-fg hover:border-fg")}
        >
          <Heart key={pop} size={18} className={cn(pop > 0 && liked && "animate-heartbeat", liked && "fill-[#ff3040]")} /> <span className="tabular-nums">{likes}</span>
        </button>
        <span className="inline-flex h-10 items-center gap-2 px-2 text-[14px] text-fg-3">
          <MessageCircle size={18} aria-hidden /> <span className="tabular-nums">{comments.length}</span>
        </span>
      </div>

      <h2 className="mt-6 text-[16px] font-bold text-fg">Izohlar</h2>
      {comments.length === 0 ? (
        <p className="mt-2 text-[13.5px] text-fg-3">Hali izoh yo&apos;q — birinchi bo&apos;lib fikr bildiring.</p>
      ) : (
        <ul className="mt-3 divide-y divide-line">
          {comments.map((c) => (
            <li key={c.id} className="flex gap-3 py-3">
              <Avatar name={c.author?.name ?? "?"} src={c.author?.avatarUrl ?? null} size={32} decorative />
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-x-2 text-[13px]">
                  {c.author?.slug ? (
                    <Link href={`/mutaxassislar/${c.author.slug}`} className="font-semibold text-fg hover:underline">
                      {c.author.name}
                    </Link>
                  ) : (
                    <span className="font-semibold text-fg">{c.author?.name ?? "Foydalanuvchi"}</span>
                  )}
                  {c.author?.isVerified && <VerifiedBadge size={13} />}
                  <span className="text-[12px] text-fg-4">{fmt(c.createdAt)}</span>
                </div>
                <p data-no-auto className="mt-1 whitespace-pre-wrap break-words text-[14px] leading-relaxed text-fg-2">
                  {c.body}
                </p>
              </div>
              {c.canDelete && (
                <button type="button" onClick={() => void remove(c.id)} aria-label="Izohni o'chirish" className="grid h-9 w-9 shrink-0 place-items-center rounded-full text-fg-3 hover:bg-fg/6 hover:text-fg">
                  <Trash2 size={15} />
                </button>
              )}
            </li>
          ))}
        </ul>
      )}

      {loggedIn ? (
        <form onSubmit={(e) => void submit(e)} className="mt-4 flex items-end gap-2">
          <textarea
            value={text}
            onChange={(e) => setText(e.target.value)}
            maxLength={1000}
            rows={2}
            placeholder="Fikringizni yozing…"
            aria-label="Izoh"
            className="field min-h-[44px] flex-1 resize-y py-2.5 text-[14px] max-md:text-[16px]"
          />
          <button type="submit" disabled={busy || text.trim().length < 2} className="btn-accent press inline-flex h-11 shrink-0 items-center rounded-full px-5 text-[13.5px] font-semibold disabled:opacity-50">
            Yuborish
          </button>
        </form>
      ) : (
        <p className="mt-4 text-[13.5px] text-fg-3">
          <Link href={loginHref} className="font-semibold text-accent hover:underline">
            Kiring
          </Link>{" "}
          — izoh yozish va yurakcha qo&apos;yish uchun.
        </p>
      )}
    </section>
  );
}
