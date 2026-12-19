import "@fontsource-variable/geist";
import "@fontsource-variable/geist-mono";

/** Dial's own palette (apps/web/src/styles.css), so the video and the product match. */
export const C = {
  paper: "#fafaf9",
  paper2: "#f5f5f4",
  line: "#e7e5e4",
  ink: "#0c0a09",
  ink2: "#44403c",
  ink3: "#78716c",
  night: "#0b0b0c",
  night2: "#151517",
  night3: "#1f1f22",
  nightLine: "#2a2a2e",
  nightInk: "#f5f5f4",
  nightInk3: "#a8a29e",
  live: "#4ade80",
  remote: "#fbbf24",
  twilio: "#F22F46",
  monid: "#2f4bff",
};

export const FONT = "'Geist Variable', ui-sans-serif, system-ui, sans-serif";
export const MONO = "'Geist Mono Variable', ui-monospace, monospace";

export const FPS = 30;

/**
 * Scene lengths in seconds, in order. Retime here to match the voiceover
 * (docs/demo/voiceover.md); everything else follows.
 */
export const SCENES = {
  hook: 8,
  problem: 7,
  reveal: 5,
  moment: 14,
  bothWays: 7,
  ask: 9,
  data: 6,
  how: 10,
  close: 9,
} as const;

export type SceneName = keyof typeof SCENES;

export function sceneStarts(): Record<SceneName, number> {
  let t = 0;
  const out = {} as Record<SceneName, number>;
  for (const k of Object.keys(SCENES) as SceneName[]) {
    out[k] = Math.round(t * FPS);
    t += SCENES[k];
  }
  return out;
}

export const TOTAL_FRAMES = Math.round(Object.values(SCENES).reduce((a, b) => a + b, 0) * FPS);
