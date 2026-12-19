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
 * Scene lengths in seconds, in order, fitted to the recorded voiceover
 * (public/audio/voiceover.mp3). Scene cues are frames within each scene.
 */
export const SCENES = {
  hook: 10.8,
  problem: 7.2,
  reveal: 6.2,
  moment: 14,
  bothWays: 8.6,
  ask: 8.3,
  data: 6.2,
  how: 12.7,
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

/**
 * The voiceover, cut into lines and placed in its scenes. `at` is the frame
 * within the scene; `from`/`to` are seconds in voiceover.mp3. The close plays
 * "Every OpenUI app…" before "Dial." so the logo lands on the name.
 */
export const VO: Array<{ scene: SceneName; at: number; from: number; to: number }> = [
  { scene: "hook", at: 9, from: 0, to: 10.2 },
  { scene: "problem", at: 93, from: 10.48, to: 13.85 },
  { scene: "reveal", at: 10, from: 14.2, to: 19.4 },
  { scene: "moment", at: 12, from: 19.75, to: 26.15 }, // Here's a clinic … as a phone call.
  { scene: "moment", at: 256, from: 26.55, to: 27.7 }, // She presses one,
  { scene: "moment", at: 294, from: 27.78, to: 30.0 }, // and the checkbox ticks …
  { scene: "moment", at: 368, from: 30.38, to: 31.05 }, // Live.
  { scene: "bothWays", at: 9, from: 31.33, to: 35.55 },
  { scene: "ask", at: 9, from: 35.98, to: 43.45 },
  { scene: "data", at: 9, from: 43.78, to: 48.95 },
  { scene: "how", at: 9, from: 49.25, to: 61.25 },
  { scene: "close", at: 9, from: 62.5, to: 65.45 }, // Every OpenUI app can now answer the phone.
  { scene: "close", at: 112, from: 61.58, to: 62.22 }, // Dial.
];
