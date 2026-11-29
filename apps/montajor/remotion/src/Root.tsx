import React from "react";
import { Composition } from "remotion";
import { Reel } from "./Reel";
import type { Plan } from "./types";

const fallback: Plan = { width: 1080, height: 1920, fps: 30, duration: 5, plate: "plate.mp4", noVideo: true, cards: [] };

export const Root: React.FC = () => (
  <Composition
    id="Reel"
    component={Reel as unknown as React.FC<Record<string, unknown>>}
    width={1080}
    height={1920}
    fps={30}
    durationInFrames={150}
    defaultProps={fallback as unknown as Record<string, unknown>}
    calculateMetadata={({ props }) => {
      const p = props as unknown as Plan;
      return {
        width: p.width,
        height: p.height,
        fps: p.fps,
        durationInFrames: Math.max(1, Math.round(p.duration * p.fps)),
      };
    }}
  />
);
