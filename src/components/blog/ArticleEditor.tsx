"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Eye, ImagePlus, Loader2, PencilLine, Send, Trash2, X } from "lucide-react";
import { ArticleBody } from "@/components/blog/ArticleBody";
import { showToast } from "@/components/ui/toast";
import { useConfirm } from "@/components/ui/ConfirmDialog";
import { ARTICLE_BODY_MAX, ARTICLE_EXCERPT_MAX, ARTICLE_TAGS_MAX, ARTICLE_TITLE_MAX, SUGGESTED_TAGS, USER_ARTICLE_BODY_MIN, normalizeTags, readingMinutes } from "@/lib/blog-shared";
import { cn } from "@/lib/utils";

/**
 * Hamjamiyat maqolasi muharriri (2026-11-30): sarlavha, qisqa tavsif, muqova, heshteglar, matn (markdown-lite) +
 * «Ko'rinish» rejimi. Yuborilgach admin tasdiqlaydi; tahrir e'lon qilingan maqolani qayta tasdiqqa tushiradi.
 */
export interface EditorInitial {
  id?: string;
  title: string;
  excerpt: string;
  body: string;
  coverUrl: string;
  tags: string[];
  isPublished?: boolean;
}

type Api<T> = { ok: true; data: T } | { ok: false; error: string; fields?: Record<string, string> };

const HELP = "## Sarlavha · ### Kichik sarlavha · - ro'yxat · > iqtibos · **qalin** · [matn](https://havola) · bo'sh qator — yangi xatboshi";

export function ArticleEditor({ initial, isAdmin = false }: { initial: EditorInitial; isAdmin?: boolean }) {
  const router = useRouter();
  const confirm = useConfirm();
  const [d, setD] = useState(initial);
  const [tagInput, setTagInput] = useState("");
  const [preview, setPreview] = useState(false);
  const [busy, setBusy] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const bodyLen = d.body.trim().length;
  const set = <K extends keyof EditorInitial>(k: K, v: EditorInitial[K]) => setD((p) => ({ ...p, [k]: v }));

  function addTags(raw: string) {
    const next = normalizeTags([...d.tags, ...normalizeTags(raw)]);
    set("tags", next);
    setTagInput("");
  }

  async function uploadCover(file: File) {
    setUploading(true);
    try {
      const fd = new FormData();
      fd.append("file", file);
      const res = await fetch("/api/upload", { method: "POST", body: fd });
      const j = (await res.json()) as Api<{ url: string }>;
      if (j.ok) set("coverUrl", j.data.url);
      else showToast(j.error, "error");
    } catch {
      showToast("Rasm yuklanmadi", "error");
    } finally {
      setUploading(false);
    }
  }

  async function save() {
    const tags = tagInput.trim() ? normalizeTags([...d.tags, ...normalizeTags(tagInput)]) : d.tags;
    const errs: Record<string, string> = {};
    if (d.title.trim().length < 5) errs.title = "Sarlavha kamida 5 belgi";
    if (bodyLen < USER_ARTICLE_BODY_MIN) errs.body = `Matn kamida ${USER_ARTICLE_BODY_MIN} belgi (hozir ${bodyLen})`;
    setErrors(errs);
    if (Object.keys(errs).length) return;
    if (d.id && d.isPublished && !isAdmin) {
      const yes = await confirm({ title: "Qayta tasdiqqa yuborilsinmi?", text: "Maqola e'lon qilingan. O'zgartirsangiz, admin qayta ko'rib chiqquncha blogdan vaqtincha olinadi.", confirmLabel: "Yuborish" });
      if (!yes) return;
    }
    setBusy(true);
    try {
      const res = await fetch(d.id ? `/api/maqolalar/${d.id}` : "/api/maqolalar", {
        method: d.id ? "PATCH" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ title: d.title, excerpt: d.excerpt, body: d.body, coverUrl: d.coverUrl, tags }),
      });
      const j = (await res.json()) as Api<{ published?: boolean; pending?: boolean }>;
      if (!j.ok) {
        setErrors(j.fields ?? {});
        showToast(j.error, "error");
        return;
      }
      const live = j.data.published || (d.id && !j.data.pending);
      showToast(live ? "Saqlandi" : "Yuborildi — admin tasdiqlagach blogda chiqadi", "success");
      router.push("/kabinet/maqolalar");
      router.refresh();
    } catch {
      showToast("Tarmoq xatosi — qayta urinib ko'ring", "error");
    } finally {
      setBusy(false);
    }
  }

  async function remove() {
    if (!d.id) return;
    const yes = await confirm({ title: "Maqola o'chirilsinmi?", text: "Bu amalni qaytarib bo'lmaydi.", confirmLabel: "O'chirish", danger: true });
    if (!yes) return;
    const res = await fetch(`/api/maqolalar/${d.id}`, { method: "DELETE" });
    if (res.ok) {
      showToast("O'chirildi", "success");
      router.push("/kabinet/maqolalar");
      router.refresh();
    } else showToast("O'chirib bo'lmadi", "error");
  }

  const label = "text-[13px] font-semibold text-fg";
  const err = (k: string) => (errors[k] ? <p className="mt-1 text-[12.5px] text-danger">{errors[k]}</p> : null);

  return (
    <div className="space-y-5">
      <div className="flex items-center gap-2" role="tablist">
        {([false, true] as const).map((p) => (
          <button key={String(p)} type="button" role="tab" aria-selected={preview === p} onClick={() => setPreview(p)} className={cn("inline-flex h-9 items-center gap-1.5 rounded-full px-3.5 text-[13px] font-semibold transition", preview === p ? "bg-fg text-bg" : "text-fg-3 hover:text-fg")}>
            {p ? <Eye size={14} /> : <PencilLine size={14} />} {p ? "Ko'rinish" : "Yozish"}
          </button>
        ))}
        <span className="ml-auto text-[12px] text-fg-3">{readingMinutes(d.body)} daq o&apos;qish</span>
      </div>

      {preview ? (
        <article className="rounded-[16px] border border-line p-5" data-no-auto>
          {d.tags.length > 0 && <p className="mb-2 text-[13px] font-semibold text-accent">{d.tags.map((t) => `#${t}`).join(" ")}</p>}
          <h1 className="font-display text-[24px] font-bold leading-tight text-fg">{d.title || "Sarlavha"}</h1>
          {d.coverUrl && (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={d.coverUrl} alt="" className="mt-4 aspect-[16/9] w-full rounded-[12px] object-cover" />
          )}
          <div className="mt-5">{d.body.trim() ? <ArticleBody body={d.body} /> : <p className="text-fg-3">Matn hali yo&apos;q.</p>}</div>
        </article>
      ) : (
        <>
          <div>
            <label htmlFor="art-title" className={label}>
              Sarlavha
            </label>
            <input id="art-title" value={d.title} onChange={(e) => set("title", e.target.value)} maxLength={ARTICLE_TITLE_MAX} placeholder="Masalan: Montajchi narxini qanday belgilaydi" className="field mt-1.5 h-11 w-full text-[15px] max-md:text-[16px]" />
            {err("title")}
          </div>
          <div>
            <label htmlFor="art-excerpt" className={label}>
              Qisqa tavsif <span className="font-normal text-fg-3">— ro&apos;yxatda va Google&apos;da ko&apos;rinadi</span>
            </label>
            <textarea id="art-excerpt" value={d.excerpt} onChange={(e) => set("excerpt", e.target.value)} maxLength={ARTICLE_EXCERPT_MAX} rows={2} className="field mt-1.5 w-full resize-y py-2.5 text-[14px] max-md:text-[16px]" />
          </div>
          <div>
            <p className={label}>Muqova rasmi</p>
            {d.coverUrl ? (
              <div className="relative mt-1.5 overflow-hidden rounded-[12px] border border-line">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={d.coverUrl} alt="" className="aspect-[16/9] w-full object-cover" />
                <button type="button" onClick={() => set("coverUrl", "")} aria-label="Muqovani olib tashlash" className="absolute right-2 top-2 flex h-8 w-8 items-center justify-center rounded-full bg-black/60 text-white">
                  <X size={15} />
                </button>
              </div>
            ) : (
              <label className="mt-1.5 flex h-24 cursor-pointer items-center justify-center gap-2 rounded-[12px] border border-dashed border-line-2 text-[13px] font-semibold text-fg-3 hover:text-fg">
                {uploading ? <Loader2 size={16} className="animate-spin" /> : <ImagePlus size={16} />} {uploading ? "Yuklanmoqda…" : "Rasm tanlash (ixtiyoriy)"}
                <input type="file" accept="image/*" className="sr-only" onChange={(e) => e.target.files?.[0] && void uploadCover(e.target.files[0])} />
              </label>
            )}
          </div>
          <div>
            <p className={label}>
              Heshteglar <span className="font-normal text-fg-3">— {ARTICLE_TAGS_MAX} tagacha</span>
            </p>
            <div className="mt-1.5 flex flex-wrap items-center gap-1.5 rounded-[12px] border border-line p-2">
              {d.tags.map((t) => (
                <span key={t} className="inline-flex h-7 items-center gap-1 rounded-full bg-fg/[0.06] pl-2.5 pr-1 text-[12.5px] font-semibold text-fg">
                  #{t}
                  <button type="button" onClick={() => set("tags", d.tags.filter((x) => x !== t))} aria-label={`#${t} ni olib tashlash`} className="flex h-5 w-5 items-center justify-center rounded-full hover:bg-fg/10">
                    <X size={12} />
                  </button>
                </span>
              ))}
              {d.tags.length < ARTICLE_TAGS_MAX && (
                <input
                  value={tagInput}
                  onChange={(e) => (/[\s,]$/.test(e.target.value) ? addTags(e.target.value) : setTagInput(e.target.value))}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      e.preventDefault();
                      addTags(tagInput);
                    } else if (e.key === "Backspace" && !tagInput && d.tags.length) set("tags", d.tags.slice(0, -1));
                  }}
                  onBlur={() => tagInput.trim() && addTags(tagInput)}
                  placeholder="#montaj"
                  className="h-7 min-w-[90px] flex-1 bg-transparent px-1 text-[13.5px] outline-none max-md:text-[16px]"
                />
              )}
            </div>
            <div className="mt-2 flex flex-wrap gap-1.5">
              {SUGGESTED_TAGS.filter((t) => !d.tags.includes(t))
                .slice(0, 12)
                .map((t) => (
                  <button key={t} type="button" disabled={d.tags.length >= ARTICLE_TAGS_MAX} onClick={() => addTags(t)} className="h-7 rounded-full border border-line px-2.5 text-[12px] font-medium text-fg-3 hover:text-fg disabled:opacity-40">
                    #{t}
                  </button>
                ))}
            </div>
          </div>
          <div>
            <div className="flex items-baseline justify-between gap-2">
              <label htmlFor="art-body" className={label}>
                Matn
              </label>
              <span className={cn("text-[12px] tabular-nums", bodyLen < USER_ARTICLE_BODY_MIN ? "text-fg-3" : "text-success-text")}>
                {bodyLen} / {USER_ARTICLE_BODY_MIN}+
              </span>
            </div>
            <textarea id="art-body" value={d.body} onChange={(e) => set("body", e.target.value)} maxLength={ARTICLE_BODY_MAX} rows={16} placeholder={"Tajribangiz, maslahatlaringiz…\n\n## Bo'lim sarlavhasi\n- birinchi fikr\n- ikkinchi fikr"} className="field mt-1.5 w-full resize-y py-3 font-[inherit] text-[14.5px] leading-relaxed max-md:text-[16px]" />
            <p className="mt-1.5 text-[11.5px] text-fg-3">{HELP}</p>
            {err("body")}
          </div>
        </>
      )}

      <div className="flex flex-wrap items-center gap-2 border-t border-line pt-4">
        <button type="button" disabled={busy || uploading} onClick={() => void save()} className="btn-accent inline-flex h-11 items-center gap-2 rounded-full px-5 text-[14px] font-semibold disabled:opacity-60">
          {busy ? <Loader2 size={16} className="animate-spin" /> : <Send size={15} />} {isAdmin ? "Saqlash va e'lon qilish" : d.id ? "Saqlash va tasdiqqa yuborish" : "Tasdiqqa yuborish"}
        </button>
        {d.id && (
          <button type="button" onClick={() => void remove()} className="inline-flex h-11 items-center gap-1.5 rounded-full px-4 text-[13.5px] font-semibold text-danger hover:bg-danger/10">
            <Trash2 size={15} /> O&apos;chirish
          </button>
        )}
        {!isAdmin && <p className="w-full text-[12px] text-fg-3">Admin 1–2 kun ichida ko&apos;rib chiqadi. Reklama, ko&apos;chirilgan matn va boshqa saytga havola qilish uchun yozilgan maqolalar rad etiladi.</p>}
      </div>
    </div>
  );
}
