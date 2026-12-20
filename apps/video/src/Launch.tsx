import type React from "react";
import { AbsoluteFill, Audio, getInputProps, interpolate, Sequence, staticFile, useCurrentFrame } from "remotion";
import { FPS, SCENES, sceneStarts, TOTAL_FRAMES, VO, type SceneName } from "./theme";
import { Hook, Problem, Reveal } from "./scenes/Opening";
import { Ask, BothWays, Data, Moment } from "./scenes/Product";
import { Close, How } from "./scenes/Closing";

const COMPONENTS: Record<SceneName, React.FC> = { hook: Hook, problem: Problem, reveal: Reveal, moment: Moment, bothWays: BothWays, ask: Ask, data: Data, how: How, close: Close };

/** Each scene fades and slightly scales in, and fades out, so cuts breathe. */
function Shot({ name, len }: { name: SceneName; len: number }) {
  const frame = useCurrentFrame();
  const Comp = COMPONENTS[name];
  const inF = name === "reveal" ? 1 : 10;
  const opacity = interpolate(frame, [0, inF, len - 8, len], [0, 1, 1, name === "close" ? 1 : 0], { extrapolateLeft: "clamp", extrapolateRight: "clamp" });
  const scale = interpolate(frame, [0, 14], [1.025, 1], { extrapolateRight: "clamp" });
  return (
    <AbsoluteFill style={{ opacity, transform: `scale(${scale})` }}>
      <Comp />
    </AbsoluteFill>
  );
}

/**
 * The music bed: Nastelbom's track is from Pixabay (Pixabay Content License: free for commercial
 * use, no attribution). `gain` sets each one about 15 dB under the voice.
 * Try another with --props='{"music":"pad"}'.
 */
const TRACKS = {
  nastelbom: { src: "audio/music-nastelbom-471453.mp3", gain: 0.045 },
  pad: { src: "audio/pad.mp3", gain: 0.22 },
} as const;
const DEFAULT_TRACK: keyof typeof TRACKS = "nastelbom";

export function Launch() {
  const track = TRACKS[(getInputProps() as { music?: keyof typeof TRACKS }).music ?? DEFAULT_TRACK] ?? TRACKS[DEFAULT_TRACK];
  const frame = useCurrentFrame();
  const starts = sceneStarts();
  // Music sits low under the voice, dips for the problem's menu, and lifts after "Dial."
  const end = TOTAL_FRAMES;
  const music = interpolate(
    frame,
    [0, starts.problem, starts.problem + 10, starts.reveal, starts.reveal + 20, starts.close + 125, starts.close + 150, end - 30, end],
    [1, 1, 0.45, 0.45, 1, 1, 1.9, 1.9, 0],
    { extrapolateLeft: "clamp", extrapolateRight: "clamp" },
  ) * track.gain;
  return (
    <AbsoluteFill style={{ background: "#000" }}>
      <Audio src={staticFile(track.src)} volume={music} />
      {VO.map((v, i) => (
        <Sequence key={i} from={starts[v.scene] + v.at} durationInFrames={Math.ceil((v.to - v.from) * FPS)} name={`vo ${i + 1}`}>
          <Audio src={staticFile("audio/voiceover.mp3")} trimBefore={Math.round(v.from * FPS)} trimAfter={Math.round(v.to * FPS)} />
        </Sequence>
      ))}
      {(Object.keys(SCENES) as SceneName[]).map((name) => {
        const len = Math.round(SCENES[name] * FPS);
        return (
          <Sequence key={name} from={starts[name]} durationInFrames={len} name={name}>
            <Shot name={name} len={len} />
          </Sequence>
        );
      })}
    </AbsoluteFill>
  );
}

