import { AbsoluteFill, Audio, Img, interpolate, Sequence, staticFile, useCurrentFrame } from "remotion";
import { C, FONT, MONO } from "../theme";
import { Chip, MacBook, macbookBezel, fade, FeaturePhone, PaperBackground, Rise, Spoken, useSpring, Words } from "../parts";
import boxesJson from "../../public/footage/boxes.json";

type Box = { x: number; y: number; w: number; h: number };
const boxes = (boxesJson as { boxes: Record<string, Box> }).boxes;
const B = (k: string, fallback: Box): Box => boxes[k] ?? fallback;

/**
 * Real app footage on a MacBook. The camera pushes in on the whole laptop
 * toward a region (a normalized box of the screen) and, as it zooms, drifts
 * that region toward the centre of the frame. `at` is where the laptop sits.
 */
function Screen({ src, width = 1300, at, focus, zoom = 1, drift = 0.55, children }: { src: string; width?: number; at: { x: number; y: number }; focus?: Box; zoom?: number; drift?: number; children?: React.ReactNode }) {
  const b = macbookBezel(width);
  const sh = (width * 900) / 1440;
  const cx = focus ? focus.x + focus.w / 2 : 0.5;
  const cy = focus ? focus.y + focus.h / 2 : 0.5;
  const px = b + cx * width;
  const py = b + cy * sh;
  const k = Math.min(1, Math.max(0, (zoom - 1) / 0.6)) * drift;
  const tx = at.x + px + (960 - (at.x + px)) * k;
  const ty = at.y + py + (540 - (at.y + py)) * k;
  const dx = tx - at.x - zoom * px;
  const dy = ty - at.y - zoom * py;
  return (
    <div style={{ transform: `translate(${dx}px, ${dy}px) scale(${zoom})`, transformOrigin: "0 0" }}>
      <MacBook width={width}>
        <Img src={staticFile(`footage/${src}.png`)} style={{ width, height: sh, display: "block" }} />
        {children}
      </MacBook>
    </div>
  );
}

/** A soft ring that pulses around a region of the footage. */
function Ring({ box, width, delay = 0, color = C.live }: { box: Box; width: number; delay?: number; color?: string }) {
  const frame = useCurrentFrame();
  const h = (width * 900) / 1440;
  const p = fade(frame, delay, delay + 14);
  const pulse = 1 + Math.sin((frame - delay) / 6) * 0.015;
  const pad = 10;
  return (
    <div
      style={{
        position: "absolute",
        left: box.x * width - pad,
        top: box.y * h - pad,
        width: box.w * width + pad * 2,
        height: box.h * h + pad * 2,
        borderRadius: 14,
        border: `3px solid ${color}`,
        boxShadow: `0 0 0 8px ${color}22, 0 0 40px ${color}55`,
        opacity: p,
        transform: `scale(${pulse * (0.9 + p * 0.1)})`,
      }}
    />
  );
}

/* 4 · The moment: the nurse's screen and Chioma's phone. Press 1 → tick. */
export function Moment() {
  const frame = useCurrentFrame();
  const W = 1180;
  const enter = useSpring(0, { damping: 20 });
  const press = 282; // frame at which Chioma presses 1, on the word "one"
  const pushIn = interpolate(frame, [press - 40, press - 5, press + 70, press + 110], [1, 1.9, 1.9, 1.15], { extrapolateLeft: "clamp", extrapolateRight: "clamp" });
  const src = frame < press + 6 ? "02-call" : "03-pressed";
  const phoneIn = useSpring(40, { damping: 16 });
  const lineP = (start: number, len: number) => Math.max(0, Math.min(1, (frame - start) / len));
  return (
    <AbsoluteFill>
      <PaperBackground />
      <Sequence from={press}>
        <Audio src={staticFile("audio/dtmf1.wav")} volume={0.7} />
      </Sequence>
      <Sequence from={press + 8}>
        <Audio src={staticFile("audio/tick.wav")} volume={0.8} />
      </Sequence>
      {/* the call's own line: just "Press 1 to confirm." */}
      <Sequence from={210} durationInFrames={40}>
        <Audio src={staticFile("audio/menu.wav")} volume={0.7} />
      </Sequence>

      <div style={{ position: "absolute", left: 90, top: 70 }}>
        <Rise>
          <Chip>Ade's Clinic · the nurse's screen</Chip>
        </Rise>
      </div>
      <div style={{ position: "absolute", left: 90, top: 150, transform: `translateY(${(1 - enter) * 60}px)`, opacity: enter }}>
        <Screen src={src} width={W} at={{ x: 90, y: 150 }} focus={B("checkbox", { x: 0.1, y: 0.33, w: 0.2, h: 0.04 })} zoom={pushIn}>
          {frame > press + 4 && <Ring box={B("checkbox", { x: 0.1, y: 0.33, w: 0.2, h: 0.04 })} width={W} delay={press + 4} />}
        </Screen>
      </div>

      {/* Chioma, on an ordinary phone */}
      <div style={{ position: "absolute", right: 120, top: 140, opacity: phoneIn, transform: `translateX(${(1 - phoneIn) * 200}px)` }}>
        <div style={{ position: "absolute", top: -64, left: 0, right: 0, textAlign: "center" }}>
          <Chip dark={false} color={C.live}>
            Chioma · on a call
          </Chip>
        </div>
        <FeaturePhone
          scale={0.95}
          pressed={frame >= press && frame < press + 14 ? "1" : undefined}
          screen={
            <div>
              <div style={{ fontSize: 14, opacity: 0.7 }}>In call · 00:{String(Math.min(59, 18 + Math.floor(frame / 30))).padStart(2, "0")}</div>
              <div style={{ fontSize: 20, fontWeight: 700, marginTop: 6 }}>Ade's Clinic</div>
              <div style={{ marginTop: 12, fontSize: 15 }}>1 Confirm</div>
              <div style={{ fontSize: 15 }}>2 Change time</div>
              <div style={{ fontSize: 15 }}>3 Directions</div>
            </div>
          }
        />
      </div>

      {/* What the call says, as captions */}
      <div style={{ position: "absolute", right: 70, bottom: 70, width: 560 }}>
        {frame > 210 && frame < press && <Spoken text="Press 1 to confirm." progress={lineP(210, 35)} />}
        {frame >= press + 18 && <Spoken text="Appointment confirmed is now ticked." progress={lineP(press + 18, 50)} />}
      </div>

      {frame > 364 && (
        <div style={{ position: "absolute", left: 90, bottom: 70 }}>
          <Rise delay={364}>
            <div style={{ fontFamily: FONT, fontSize: 64, fontWeight: 650, letterSpacing: "-0.035em", color: C.ink, background: "rgba(250,250,249,0.94)", padding: "10px 28px", borderRadius: 22, boxShadow: "0 20px 50px rgba(0,0,0,0.18)" }}>
              Same program. <span style={{ color: "#16a34a" }}>Live.</span>
            </div>
          </Rise>
        </div>
      )}
    </AbsoluteFill>
  );
}

/* 5 · Both ways: the nurse ticks SMS reminder; the call says so. */
export function BothWays() {
  const frame = useCurrentFrame();
  const W = 1240;
  const click = 38; // on "SMS reminder"
  const remoteLine = 142;
  const sms = B("sms", { x: 0.1, y: 0.4, w: 0.2, h: 0.04 });
  const zoom = interpolate(frame, [0, click, 150, 240], [1.25, 1.6, 1.6, 1.05], { extrapolateRight: "clamp" });
  // A cursor glides to the checkbox.
  const h = (W * 900) / 1440;
  const cx = interpolate(frame, [0, click], [0.55, sms.x + 0.012], { extrapolateRight: "clamp", easing: (t) => 1 - Math.pow(1 - t, 3) });
  const cy = interpolate(frame, [0, click], [0.7, sms.y + sms.h / 2], { extrapolateRight: "clamp", easing: (t) => 1 - Math.pow(1 - t, 3) });
  return (
    <AbsoluteFill>
      <PaperBackground />
      <Sequence from={click}>
        <Audio src={staticFile("audio/tick.wav")} volume={0.8} />
      </Sequence>
      <Sequence from={remoteLine}>
        <Audio src={staticFile("audio/remote.wav")} volume={0.9} />
      </Sequence>
      <div style={{ position: "absolute", left: (1920 - W) / 2, top: 90 }}>
        <Screen src={frame < click ? "03-pressed" : "04-remote"} width={W} at={{ x: (1920 - W) / 2, y: 90 }} focus={sms} zoom={zoom}>
          <svg style={{ position: "absolute", left: cx * W - 4, top: cy * h - 2, transform: `scale(${frame >= click && frame < click + 5 ? 0.85 : 1})` }} width="30" height="36" viewBox="0 0 24 28">
            <path d="M2 2 L2 22 L8 17 L12 26 L16 24 L12 15 L20 15 Z" fill={C.ink} stroke="#fff" strokeWidth="1.6" />
          </svg>
          {frame > click && <Ring box={sms} width={W} delay={click} color={C.remote} />}
        </Screen>
      </div>
      <div style={{ position: "absolute", right: 110, bottom: 90, width: 640 }}>
        {frame > remoteLine && <Spoken text="The clinic made a change. SMS reminder is now ticked." color={C.remote} progress={Math.min(1, (frame - remoteLine) / 70)} />}
      </div>
      <div style={{ position: "absolute", left: 110, bottom: 100 }}>
        <Rise delay={90}>
          <div style={{ fontFamily: FONT, fontSize: 60, fontWeight: 650, letterSpacing: "-0.035em", color: C.ink }}>
            And back again.
          </div>
        </Rise>
      </div>
    </AbsoluteFill>
  );
}

/* 6 · Ask anything: press 9, speak, the answer streams to both. */
export function Ask() {
  const frame = useCurrentFrame();
  const W = 1140;
  const question = "Can I bring my son along, and how long will it take?";
  const typed = question.slice(0, Math.max(0, Math.floor((frame - 25) / 1.3)));
  const hasAnswer = !!boxes.answer;
  const reveal = useSpring(20, { damping: 18 });
  return (
    <AbsoluteFill>
      <PaperBackground />
      <Sequence from={10}>
        <Audio src={staticFile("audio/whoosh.wav")} volume={0.35} />
      </Sequence>
      <div style={{ position: "absolute", left: 90, top: 120, width: 470 }}>
        <Rise>
          <div style={{ display: "inline-flex", alignItems: "center", gap: 18 }}>
            <div style={{ width: 92, height: 92, borderRadius: 24, background: C.ink, color: C.paper, display: "grid", placeItems: "center", fontFamily: FONT, fontSize: 52, fontWeight: 650, boxShadow: `0 0 0 10px ${C.live}33` }}>9</div>
            <div style={{ fontFamily: FONT, fontSize: 44, fontWeight: 650, letterSpacing: "-0.03em", color: C.ink }}>Press 9 and ask.</div>
          </div>
        </Rise>
        <div style={{ marginTop: 60, padding: "26px 30px", borderRadius: 22, background: C.night2, color: C.nightInk, fontFamily: FONT, fontSize: 28, lineHeight: 1.35, minHeight: 190, boxShadow: "0 30px 60px rgba(0,0,0,0.25)" }}>
          <div style={{ fontFamily: MONO, fontSize: 18, color: C.nightInk3, marginBottom: 10 }}>CHIOMA SAYS</div>
          “{typed}
          <span style={{ opacity: frame % 20 < 10 ? 1 : 0 }}>|</span>”
        </div>
        <Rise delay={104}>
          <div style={{ marginTop: 50, fontFamily: FONT, fontSize: 40, color: C.ink2, letterSpacing: "-0.02em", lineHeight: 1.3 }}>
            <Words text="Streams to the screen and the call together." delay={106} every={3} />
            <div style={{ color: C.ink, fontWeight: 650 }}>
              <Words text="Never half a number." delay={198} every={4} />
            </div>
          </div>
        </Rise>
      </div>
      <div style={{ position: "absolute", right: 90, top: 140, opacity: reveal, transform: `translateY(${(1 - reveal) * 80}px) scale(${0.94 + reveal * 0.06})` }}>
        {hasAnswer ? (
          <Screen src={frame < 104 ? "04-remote" : "05-answer"} width={W} at={{ x: 1920 - 90 - W - 2 * macbookBezel(W), y: 140 }} drift={0} focus={B("answer", { x: 0.1, y: 0.5, w: 0.5, h: 0.3 })} zoom={interpolate(frame, [104, 249], [1.0, 1.25], { extrapolateLeft: "clamp", extrapolateRight: "clamp" })} />
        ) : (
          <Screen src="02-call" width={W} at={{ x: 1920 - 90 - W - 2 * macbookBezel(W), y: 140 }} />
        )}
      </div>
    </AbsoluteFill>
  );
}

/* 7 · Real data through Monid, with its cost on the card. */
const costText = ((boxesJson as { costText?: string }).costText ?? "").match(/\$[\d.]+/)?.[0] ?? "$0.0009";
export function Data() {
  const frame = useCurrentFrame();
  const W = 1360;
  const cut = 90; // on "and every card"
  const chart: Box = { x: 0.12, y: 0.31, w: 0.46, h: 0.42 };
  const cost = B("cost", { x: 0.12, y: 0.75, w: 0.2, h: 0.03 });
  const zoom = frame < cut ? interpolate(frame, [0, cut], [1.0, 1.3]) : interpolate(frame, [cut, cut + 40, 180], [1.5, 2.2, 2.3], { extrapolateRight: "clamp" });
  return (
    <AbsoluteFill>
      <PaperBackground />
      <div style={{ position: "absolute", left: (1920 - W) / 2, top: 70 }}>
        <Screen src={frame < cut ? "06-farm" : "06b-cost"} width={W} at={{ x: (1920 - W) / 2, y: 70 }} focus={frame < cut ? chart : cost} zoom={zoom}>
          {frame > cut + 45 && <Ring box={cost} width={W} delay={cut + 45} color={C.monid} />}
        </Screen>
      </div>
      <div style={{ position: "absolute", left: 0, right: 0, bottom: 60, display: "flex", justifyContent: "center", gap: 20 }}>
        <Rise delay={10}>
          <Chip color={C.monid}>Live weather for Kano · via Monid</Chip>
        </Rise>
        <Rise delay={cut + 45}>
          <Chip color={C.live}>This answer cost {costText}</Chip>
        </Rise>
      </div>
    </AbsoluteFill>
  );
}
