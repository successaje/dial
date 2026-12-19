import { AbsoluteFill, Audio, interpolate, Sequence, staticFile, useCurrentFrame } from "remotion";
import { C, FONT, MONO } from "../theme";
import { Bars, DialWordmark, fade, NightBackground, Partner, Rise, useSpring, Words } from "../parts";

/* Close cues, in frames: the headline is spoken first, then "Dial." lands with the logo. */
const LOGO = 108;

const PROGRAM = `root = Stack([header, summary, status, actions])
$status = {confirmed: false, reminder: false}
header = CardHeader("Ade's Clinic", "Appointment for Chioma Okafor")
status = CheckBoxGroup("status", [confirmedItem, reminderItem], null, $status)
confirmedItem = CheckBoxItem("Appointment confirmed", "Confirmed by the patient", "confirmed")
confirmBtn = Button("Confirm", @Set($status, {confirmed: true}), "primary")`;

/* 8 · How it works: one program, two renderers. */
export function How() {
  const frame = useCurrentFrame();
  const lines = PROGRAM.split("\n");
  const split = fade(frame, 92, 127);
  const pull = interpolate(frame, [0, 381], [1.06, 1]);
  const left = useSpring(100, { damping: 18 });
  const right = useSpring(162, { damping: 18 });
  return (
    <AbsoluteFill>
      <NightBackground intensity={0.1} />
      <Sequence from={96}>
        <Audio src={staticFile("audio/whoosh.wav")} volume={0.4} />
      </Sequence>
      <AbsoluteFill style={{ transform: `scale(${pull})` }}>
        <div style={{ position: "absolute", left: 0, right: 0, top: 70, textAlign: "center" }}>
          <Rise>
            <div style={{ fontFamily: FONT, fontSize: 54, fontWeight: 650, letterSpacing: "-0.035em", color: C.nightInk }}>One OpenUI program.</div>
          </Rise>
        </div>
        {/* the program */}
        <div
          style={{
            position: "absolute",
            left: "50%",
            top: 190,
            width: 1240,
            marginLeft: -620,
            padding: "30px 36px",
            borderRadius: 22,
            background: C.night2,
            border: `1px solid ${C.nightLine}`,
            fontFamily: MONO,
            fontSize: 21,
            lineHeight: 1.7,
            color: C.nightInk3,
            transform: `translateY(${-split * 30}px) scale(${1 - split * 0.12})`,
            boxShadow: `0 0 80px ${C.live}${Math.round(split * 40).toString(16).padStart(2, "0")}`,
          }}
        >
          {lines.map((l, i) => {
            const p = fade(frame, 8 + i * 9, 22 + i * 9);
            const [name, ...rest] = l.split("=");
            return (
              <div key={i} style={{ opacity: p, transform: `translateX(${(1 - p) * -20}px)`, whiteSpace: "pre" }}>
                <span style={{ color: C.live }}>{name}</span>=<span style={{ color: C.nightInk }}>{rest.join("=").replace(/(\$\w+)/g, "\u0000$1\u0000").split("\u0000").map((s, j) => (s.startsWith("$") ? <span key={j} style={{ color: C.remote }}>{s}</span> : s))}</span>
              </div>
            );
          })}
        </div>
        {/* connector lines */}
        <svg style={{ position: "absolute", inset: 0 }} width={1920} height={1080}>
          {[
            [960, 560, 520, 680],
            [960, 560, 1400, 680],
          ].map(([x1, y1, x2, y2], i) => {
            const p = fade(frame, 100 + i * 60, 135 + i * 60);
            return <path key={i} d={`M${x1} ${y1} C ${x1} ${y1 + 80}, ${x2} ${y2 - 80}, ${x2} ${y1 + (y2 - y1) * p}`} stroke={i ? C.remote : C.live} strokeWidth={3} fill="none" opacity={p} strokeDasharray="4 8" />;
          })}
        </svg>
        {/* two renderers */}
        <div style={{ position: "absolute", left: 230, top: 690, width: 580, opacity: left, transform: `translateY(${(1 - left) * 50}px)` }}>
          <Renderer
            title="React renderer"
            sub="the screen"
            body={
              <div style={{ background: C.paper, borderRadius: 14, padding: 18, fontFamily: FONT, color: C.ink, fontSize: 20 }}>
                <div style={{ fontWeight: 650 }}>Ade's Clinic</div>
                <div style={{ marginTop: 8, display: "flex", alignItems: "center", gap: 10 }}>
                  <span style={{ width: 20, height: 20, borderRadius: 5, background: C.ink, color: C.paper, display: "grid", placeItems: "center", fontSize: 14 }}>✓</span> Appointment confirmed
                </div>
              </div>
            }
          />
        </div>
        <div style={{ position: "absolute", right: 230, top: 690, width: 580, opacity: right, transform: `translateY(${(1 - right) * 50}px)` }}>
          <Renderer
            title="Voice renderer"
            sub="the phone call"
            color={C.remote}
            body={
              <div style={{ display: "flex", alignItems: "center", gap: 16, padding: "14px 18px", borderRadius: 14, background: C.night3, fontFamily: FONT, color: C.nightInk, fontSize: 20 }}>
                <Bars color={C.remote} n={5} />
                <span>“Press 1 to confirm.”</span>
              </div>
            }
          />
        </div>
        <div style={{ position: "absolute", left: 0, right: 0, bottom: 52, display: "flex", justifyContent: "center", gap: 34, fontFamily: FONT, fontSize: 24, color: C.nightInk3 }}>
          {["menus → keypad", "checkboxes → toggles", "tables → read aloud", "charts → sound"].map((t, i) => (
            <Rise key={t} delay={[225, 240, 255, 272][i]}>
              <span>{t}</span>
            </Rise>
          ))}
        </div>
        {/* "Twilio carries the call." */}
        <div style={{ position: "absolute", right: 230, top: 880, width: 580, display: "flex", justifyContent: "center" }}>
          <Rise delay={325}>
            <div style={{ display: "flex", alignItems: "center", gap: 14, fontFamily: FONT, fontSize: 22, color: C.nightInk3 }}>
              <span>The call is carried by</span>
              <Partner name="twilio" dark size={28} />
            </div>
          </Rise>
        </div>
      </AbsoluteFill>
    </AbsoluteFill>
  );
}

function Renderer({ title, sub, body, color = C.live }: { title: string; sub: string; body: React.ReactNode; color?: string }) {
  return (
    <div style={{ padding: 24, borderRadius: 22, background: "rgba(255,255,255,0.04)", border: `1px solid ${C.nightLine}` }}>
      <div style={{ display: "flex", alignItems: "baseline", justifyContent: "space-between", marginBottom: 16 }}>
        <span style={{ fontFamily: FONT, fontSize: 30, fontWeight: 650, color: C.nightInk, letterSpacing: "-0.02em" }}>{title}</span>
        <span style={{ fontFamily: MONO, fontSize: 18, color }}>{sub}</span>
      </div>
      {body}
    </div>
  );
}

/* 9 · Close: the line, the logo, the partners. */
export function Close() {
  const frame = useCurrentFrame();
  const logo = useSpring(LOGO, { damping: 14, stiffness: 90 });
  const out = fade(frame, 245, 270);
  return (
    <AbsoluteFill>
      <NightBackground intensity={0.16} />
      <Sequence from={LOGO - 2}>
        <Audio src={staticFile("audio/hit.wav")} volume={0.7} />
      </Sequence>
      <AbsoluteFill style={{ display: "grid", placeItems: "center" }}>
        <div style={{ textAlign: "center", marginTop: -80 }}>
          <div style={{ fontFamily: FONT, fontSize: 76, fontWeight: 650, letterSpacing: "-0.04em", color: C.nightInk, lineHeight: 1.1, opacity: 1 - fade(frame, 55, 75) * 0.0 }}>
            <Words text="Every OpenUI app can now" delay={8} every={6} />
            <br />
            <span style={{ color: C.live }}>
              <Words text="answer the phone." delay={58} every={7} />
            </span>
          </div>
          <div style={{ marginTop: 80, display: "flex", justifyContent: "center", transform: `scale(${0.7 + logo * 0.3})`, opacity: logo }}>
            <DialWordmark size={96} dark glow={18 * logo} />
          </div>
        </div>
      </AbsoluteFill>
      <div style={{ position: "absolute", left: 0, right: 0, bottom: 90, display: "flex", flexDirection: "column", alignItems: "center", gap: 26 }}>
        <Rise delay={140}>
          <div style={{ display: "flex", alignItems: "center", gap: 56 }}>
            <Label t="Built on" />
            <Partner name="openui" dark size={30} />
            <Label t="Calls by" />
            <Partner name="twilio" dark size={30} />
            <Label t="Live data by" />
            <Partner name="monid" dark size={30} />
          </div>
        </Rise>
        <Rise delay={165}>
          <div style={{ fontFamily: MONO, fontSize: 24, color: C.nightInk3 }}>github.com/successaje/dial</div>
        </Rise>
      </div>
      <AbsoluteFill style={{ background: "#000", opacity: out }} />
    </AbsoluteFill>
  );
}

const Label = ({ t }: { t: string }) => <span style={{ fontFamily: FONT, fontSize: 20, color: C.nightInk3, marginRight: -36 }}>{t}</span>;
