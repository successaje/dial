import { AbsoluteFill, Audio, interpolate, Sequence, staticFile, useCurrentFrame } from "remotion";
import { C, FONT, MONO } from "../theme";
import { DialWordmark, fade, FeaturePhone, NightBackground, PaperBackground, Rise, useSpring, Words } from "../parts";

/* 1 · Hook: two billion people, one old phone. */
export function Hook() {
  const frame = useCurrentFrame();
  const count = Math.round(interpolate(frame, [10, 70], [0, 2_000_000_000], { extrapolateRight: "clamp", extrapolateLeft: "clamp" }));
  const zoom = interpolate(frame, [0, 324], [1.08, 1.0], { extrapolateRight: "clamp" });
  const calling = frame >= 256;
  const phoneIn = fade(frame, 0, 45);
  return (
    <AbsoluteFill>
      <NightBackground intensity={0.07} />
      <AbsoluteFill style={{ transform: `scale(${zoom})` }}>
        <div style={{ position: "absolute", right: 250, top: 230, opacity: phoneIn, transform: `translateY(${(1 - phoneIn) * 40}px) rotate(-6deg)` }}>
          <FeaturePhone
            scale={1}
            screen={
              <div style={{ display: "grid", placeItems: "center", height: "100%", textAlign: "center" }}>
                {calling ? (
                  <div>
                    <div style={{ fontSize: 15, opacity: 0.7 }}>Calling…</div>
                    <div style={{ fontSize: 24, fontWeight: 700, marginTop: 6 }}>Ade's Clinic</div>
                  </div>
                ) : (
                <div>
                  <div style={{ fontSize: 15, opacity: 0.7 }}>MTN NG</div>
                  <div style={{ fontSize: 46, fontWeight: 700, letterSpacing: "-0.02em" }}>09:41</div>
                  <div style={{ fontSize: 15, opacity: 0.7 }}>Sat 19 Dec</div>
                </div>
                )}
              </div>
            }
          />
        </div>
        <div style={{ position: "absolute", left: 170, top: 300, width: 1000 }}>
          <div style={{ fontFamily: MONO, fontSize: 132, fontWeight: 600, color: C.nightInk, letterSpacing: "-0.04em", fontVariantNumeric: "tabular-nums" }}>
            {count.toLocaleString("en-US")}
          </div>
          <Rise delay={50}>
            <div style={{ fontFamily: FONT, fontSize: 56, color: C.nightInk3, letterSpacing: "-0.02em", marginTop: 8 }}>people still don't own a smartphone.</div>
          </Rise>
          <div style={{ marginTop: 90, fontFamily: FONT, fontSize: 46, lineHeight: 1.3, letterSpacing: "-0.02em" }}>
            <Rise delay={106}>
              <span style={{ color: C.nightInk }}>In Nigeria, a phone call reaches </span>
              <span style={{ color: C.live }}>everyone.</span>
            </Rise>
            <Rise delay={198}>
              <span style={{ color: C.nightInk3 }}>An app reaches some.</span>
            </Rise>
          </div>
        </div>
      </AbsoluteFill>
    </AbsoluteFill>
  );
}

/* 2 · Problem: the phone menu nobody chose. */
export function Problem() {
  const frame = useCurrentFrame();
  const lines = ["For appointments, press 1.", "For billing, press 2.", "To repeat, press 9.", "Invalid option.", "For appointments, press 1."];
  const shake = frame > 160 && frame < 175 ? Math.sin(frame * 3) * 6 : 0;
  const zoom = interpolate(frame, [0, 210], [1, 1.12]);
  // The tree of options nobody chose.
  const nodes = [
    { x: 0, y: 0, l: "Menu" },
    { x: -260, y: 150, l: "1" },
    { x: 0, y: 150, l: "2" },
    { x: 260, y: 150, l: "9" },
    { x: -380, y: 300, l: "1·1" },
    { x: -140, y: 300, l: "1·2" },
    { x: 140, y: 300, l: "2·1" },
    { x: 380, y: 300, l: "↺" },
  ];
  const edges: Array<[number, number]> = [
    [0, 1],
    [0, 2],
    [0, 3],
    [1, 4],
    [1, 5],
    [2, 6],
    [3, 7],
  ];
  return (
    <AbsoluteFill>
      <NightBackground tint="#ef4444" intensity={0.06} />
      <Audio src={staticFile("audio/ivr.wav")} volume={(f) => interpolate(f, [0, 85, 95], [0.75, 0.75, 0.2], { extrapolateRight: "clamp" })} />
      <AbsoluteFill style={{ transform: `scale(${zoom}) translateX(${shake}px)` }}>
        <div style={{ position: "absolute", left: 170, top: 210 }}>
          <FeaturePhone
            pressed={frame % 60 < 8 && frame > 20 ? ["1", "2", "9"][Math.floor(frame / 60) % 3] : undefined}
            screen={
              <div>
                {lines.map((l, i) => {
                  const p = fade(frame, i * 28, i * 28 + 10);
                  return (
                    <div key={i} style={{ opacity: p, color: l.startsWith("Invalid") ? "#7a1010" : undefined, fontWeight: l.startsWith("Invalid") ? 700 : 400 }}>
                      {l}
                    </div>
                  );
                })}
              </div>
            }
          />
        </div>
        <svg style={{ position: "absolute", left: 1150, top: 240, overflow: "visible" }} width={10} height={10}>
          {edges.map(([a, b], i) => {
            const p = fade(frame, 20 + i * 9, 40 + i * 9);
            const A = nodes[a];
            const B = nodes[b];
            return <line key={i} x1={A.x} y1={A.y + 34} x2={A.x + (B.x - A.x) * p} y2={A.y + 34 + (B.y - A.y) * p} stroke="#57534e" strokeWidth={3} strokeDasharray="6 8" />;
          })}
          {nodes.map((n, i) => {
            const p = fade(frame, 10 + i * 9, 26 + i * 9);
            return (
              <g key={i} opacity={p} transform={`translate(${n.x}, ${n.y})`}>
                <rect x={-58} y={0} width={116} height={68} rx={16} fill="#1c1c1f" stroke="#3f3f46" strokeWidth={2} />
                <text x={0} y={44} textAnchor="middle" fill="#a8a29e" fontFamily={MONO} fontSize={26}>
                  {n.l}
                </text>
              </g>
            );
          })}
        </svg>
        <div style={{ position: "absolute", left: 790, top: 700, width: 1000, textAlign: "center", fontFamily: FONT, letterSpacing: "-0.03em" }}>
          <Rise delay={93}>
            <div style={{ fontSize: 62, color: C.nightInk, fontWeight: 600 }}>Phone menus are fixed trees.</div>
          </Rise>
          <Rise delay={158}>
            <div style={{ fontSize: 62, color: "#f87171", fontWeight: 600 }}>Nobody chose them.</div>
          </Rise>
        </div>
      </AbsoluteFill>
    </AbsoluteFill>
  );
}

/* 3 · Reveal: Dial. */
export function Reveal() {
  const frame = useCurrentFrame();
  const s = useSpring(8, { damping: 13, stiffness: 90 });
  const wipe = fade(frame, 0, 16);
  return (
    <AbsoluteFill>
      <Audio src={staticFile("audio/whoosh.wav")} volume={0.6} />
      <Sequence from={6}>
        <Audio src={staticFile("audio/hit.wav")} volume={0.8} />
      </Sequence>
      <PaperBackground />
      {/* the dark world opens like a circle into the light */}
      <AbsoluteFill style={{ background: C.night, clipPath: `circle(${(1 - wipe) * 120}% at 50% 50%)` }} />
      <AbsoluteFill style={{ display: "grid", placeItems: "center" }}>
        <div style={{ textAlign: "center", transform: `scale(${0.6 + s * 0.4})`, opacity: Math.min(1, s * 1.5) }}>
          <div style={{ display: "flex", justifyContent: "center" }}>
            <DialWordmark size={150} glow={20 * s} />
          </div>
          <div style={{ marginTop: 56, fontFamily: FONT, fontSize: 52, letterSpacing: "-0.025em", color: C.ink2 }}>
            <Words text="One OpenUI answer you can" delay={54} every={4} />
            <Words text="see, hear, and press." delay={104} every={8} style={{ color: C.ink, fontWeight: 600 }} />
          </div>
        </div>
      </AbsoluteFill>
    </AbsoluteFill>
  );
}
