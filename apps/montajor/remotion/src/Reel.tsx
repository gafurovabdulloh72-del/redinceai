import React, { useEffect, useState } from "react";
import { AbsoluteFill, Img, OffthreadVideo, Sequence, continueRender, delayRender, staticFile, useCurrentFrame, useVideoConfig } from "remotion";
import { fade } from "./anim";
import { ActCard } from "./cards/ActCard";
import { CtaCard } from "./cards/Cta";
import { FormulaCard, StepsCard } from "./cards/Explain";
import { BrandCard } from "./cards/Brand";
import { CaptionsLayer } from "./cards/Captions";
import { MediaCard, NeonCard } from "./cards/Extra";
import { ACCENT, BLUR_FADE, DISSOLVE, type Broll, type Card, type Plan } from "./types";

const IMAGE_RE = /\.(png|jpe?g|webp|gif|svg)$/i;

function useFonts(): boolean {
  const [ready, setReady] = useState(false);
  const [handle] = useState(() => delayRender("Shriftlar yuklanmoqda"));
  useEffect(() => {
    const faces = [
      new FontFace("Inter", `url(${staticFile("fonts/Inter.ttf")}) format("truetype")`, { weight: "100 900" }),
      new FontFace("Oswald", `url(${staticFile("fonts/Oswald.ttf")}) format("truetype")`, { weight: "200 700" }),
    ];
    Promise.all(faces.map((f) => f.load()))
      .then((loaded) => {
        for (const f of loaded) document.fonts.add(f);
      })
      .catch((e) => console.error("Shrift yuklanmadi", e))
      .finally(() => {
        setReady(true);
        continueRender(handle);
      });
  }, [handle]);
  return ready;
}

/** Boshqa b-roll shu paytda to'liq ochiqmi (dissolve'da spiker «yiltillab» ko'rinmasin). */
function coveredAt(list: Broll[], t: number, self: number): boolean {
  return list.some((b, i) => {
    if (i === self) return false;
    const d = b.cut ? 0 : DISSOLVE;
    return t >= b.start + d - 0.001 && t <= b.end - d + 0.001;
  });
}

export const Reel: React.FC<Plan> = (plan) => {
  const frame = useCurrentFrame();
  const { fps, width, height, durationInFrames } = useVideoConfig();
  const fontsReady = useFonts();
  const t = frame / fps;
  const k = width / 1080;
  const media = (s: string) => (/^https?:\/\//.test(s) ? s : `${plan.mediaBase ?? ""}/${s.split("/").map(encodeURIComponent).join("/")}`);
  const accent = plan.brand?.accent ?? ACCENT;
  const cam = plan.camera ?? { from: 1.01, to: 1.055 };
  const origin = cam.origin ?? [0.5, 0.45];
  const camScale = cam.from + (cam.to - cam.from) * (durationInFrames > 1 ? frame / (durationInFrames - 1) : 0);
  const broll = plan.broll ?? [];
  const blur = plan.blur ?? [];
  const cards = plan.cards ?? [];
  const debug = !!plan.debug;
  const showVideo = !plan.noVideo && !debug;

  return (
    <AbsoluteFill style={{ backgroundColor: "#000" }}>
      {showVideo ? (
        <AbsoluteFill style={{ transform: `scale(${camScale})`, transformOrigin: `${origin[0] * 100}% ${origin[1] * 100}%` }}>
          <OffthreadVideo src={media(plan.plate)} muted style={{ width: "100%", height: "100%", objectFit: "cover" }} />
          {plan.blurPlate
            ? blur.map((seg, i) => {
                const from = Math.max(0, Math.round(seg.start * fps));
                const dur = Math.max(1, Math.round(seg.end * fps) - from);
                const holdIn = coveredAt(broll, seg.start + 0.01, -1);
                const holdOut = coveredAt(broll, seg.end - 0.01, -1);
                const op = fade(t, seg.start, seg.end, BLUR_FADE, holdIn, holdOut);
                return (
                  <Sequence key={`blur${i}`} from={from} durationInFrames={dur} layout="none">
                    <AbsoluteFill style={{ opacity: op }}>
                      <OffthreadVideo
                        src={media(plan.blurPlate as string)}
                        trimBefore={from}
                        muted
                        style={{ width: "100%", height: "100%", objectFit: "cover" }}
                      />
                      <AbsoluteFill style={{ backgroundColor: `rgba(10,13,16,${seg.dim ?? 0.52})` }} />
                    </AbsoluteFill>
                  </Sequence>
                );
              })
            : null}
        </AbsoluteFill>
      ) : null}

      {showVideo
        ? broll.map((b, i) => {
            const from = Math.max(0, Math.round(b.start * fps));
            const dur = Math.max(1, Math.round(b.end * fps) - from);
            const holdIn = coveredAt(broll, b.start + 0.01, i);
            const holdOut = coveredAt(broll, b.end - 0.01, i);
            const op = b.cut ? 1 : fade(t, b.start, b.end, DISSOLVE, holdIn, holdOut);
            const p = Math.min(1, Math.max(0, (t - b.start) / Math.max(0.001, b.end - b.start)));
            const s = (b.pushFrom ?? 1.03) + ((b.pushTo ?? 1.1) - (b.pushFrom ?? 1.03)) * p;
            const style: React.CSSProperties = { width: "100%", height: "100%", objectFit: b.fit ?? "cover", objectPosition: b.position ?? "50% 50%" };
            return (
              <Sequence key={`b${i}`} from={from} durationInFrames={dur} layout="none">
                <AbsoluteFill style={{ opacity: op, backgroundColor: "#000" }}>
                  <AbsoluteFill style={{ transform: `scale(${s})` }}>
                    {IMAGE_RE.test(b.src) ? (
                      <Img src={media(b.src)} style={style} />
                    ) : (
                      <OffthreadVideo src={media(b.src)} trimBefore={Math.round((b.srcStart ?? 0) * fps)} playbackRate={b.speed ?? 1} muted style={style} />
                    )}
                  </AbsoluteFill>
                </AbsoluteFill>
              </Sequence>
            );
          })
        : null}

      {fontsReady && !plan.noOverlay ? (
        <div style={{ position: "absolute", left: 0, top: 0, width: 1080, height: 1920, transform: `scale(${k})`, transformOrigin: "0 0" }}>
          {plan.captions && (!debug || typeof plan.debugPhrase === "number") ? (
            <CaptionsLayer captions={plan.captions} debug={debug} only={debug ? plan.debugPhrase : undefined} />
          ) : null}
          {cards.map((c: Card, i) => {
            if (debug && typeof plan.debugCard === "number" && plan.debugCard !== i) return null;
            const key = c.id ?? `c${i}`;
            switch (c.type) {
              case "act":
                return <ActCard key={key} card={c} accentColor={accent} debug={debug} />;
              case "formula":
                return <FormulaCard key={key} card={c} accentColor={accent} debug={debug} />;
              case "steps":
                return <StepsCard key={key} card={c} accentColor={accent} debug={debug} />;
              case "cta":
                return <CtaCard key={key} card={c} brand={plan.brand} media={media} debug={debug} />;
              case "media":
                return <MediaCard key={key} card={c} accentColor={accent} media={media} debug={debug} />;
              case "neon":
                return <NeonCard key={key} card={c} accentColor={accent} debug={debug} />;
              case "brand":
                return <BrandCard key={key} card={c} media={media} debug={debug} />;
              default:
                return null;
            }
          })}
        </div>
      ) : null}
      {plan.fadeOut && !debug ? (
        <AbsoluteFill style={{ backgroundColor: "#000", opacity: Math.min(1, Math.max(0, 1 - (plan.duration - t) / plan.fadeOut)) }} />
      ) : null}
    </AbsoluteFill>
  );
};
