import type { CSSProperties, ReactNode } from "react";
import { interpolate, spring, useCurrentFrame, useVideoConfig, Easing } from "remotion";
import { C, FONT, MONO } from "./theme";

/* ------------------------------------------------------------ motion */

export function useSpring(delay = 0, config: { damping?: number; stiffness?: number; mass?: number } = {}) {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  return spring({ frame: frame - delay, fps, config: { damping: 18, stiffness: 120, mass: 0.9, ...config } });
}

export const ease = Easing.bezier(0.22, 1, 0.36, 1);

export function fade(frame: number, from: number, to: number, a = 0, b = 1) {
  return interpolate(frame, [from, to], [a, b], { extrapolateLeft: "clamp", extrapolateRight: "clamp", easing: ease });
}

/** A line of text that rises and un-blurs into place. */
export function Rise({ children, delay = 0, style, distance = 28 }: { children: ReactNode; delay?: number; style?: CSSProperties; distance?: number }) {
  const frame = useCurrentFrame();
  const p = fade(frame, delay, delay + 22);
  return (
    <div style={{ opacity: p, transform: `translateY(${(1 - p) * distance}px)`, filter: `blur(${(1 - p) * 10}px)`, ...style }}>{children}</div>
  );
}

/** Words appear one at a time. */
export function Words({ text, delay = 0, every = 4, style }: { text: string; delay?: number; every?: number; style?: CSSProperties }) {
  const frame = useCurrentFrame();
  return (
    <span style={style}>
      {text.split(" ").map((w, i) => {
        const p = fade(frame, delay + i * every, delay + i * every + 14);
        return (
          <span key={i} style={{ display: "inline-block", opacity: p, transform: `translateY(${(1 - p) * 18}px)`, filter: `blur(${(1 - p) * 6}px)`, marginRight: "0.26em" }}>
            {w}
          </span>
        );
      })}
    </span>
  );
}

/* ------------------------------------------------------------ marks */

/** Dial's mark: a 3x3 keypad with the live dot (apps/web/public/favicon.svg). */
export function DialMark({ size = 96, dark = false, glow = 0 }: { size?: number; dark?: boolean; glow?: number }) {
  const bg = dark ? C.nightInk : C.ink;
  const dot = dark ? C.ink : C.paper;
  return (
    <svg width={size} height={size} viewBox="0 0 64 64" style={{ filter: glow ? `drop-shadow(0 0 ${glow}px ${C.live}66)` : undefined }}>
      <rect width="64" height="64" rx="16" fill={bg} />
      {[0, 1, 2].flatMap((r) =>
        [0, 1, 2].map((c) => <circle key={`${r}${c}`} cx={20 + c * 12} cy={20 + r * 12} r="3.6" fill={dot} opacity={r === 0 && c === 2 ? 0 : 0.92} />),
      )}
      <circle cx="44" cy="20" r="5" fill={C.live} />
    </svg>
  );
}

export function DialWordmark({ size = 96, dark = false, glow = 0 }: { size?: number; dark?: boolean; glow?: number }) {
  return (
    <div style={{ display: "flex", alignItems: "center", gap: size * 0.28 }}>
      <DialMark size={size} dark={dark} glow={glow} />
      <span style={{ fontFamily: FONT, fontWeight: 650, fontSize: size * 0.82, letterSpacing: "-0.04em", color: dark ? C.nightInk : C.ink }}>Dial</span>
    </div>
  );
}

/** Twilio's mark: a ring with four dots. */
export function TwilioMark({ size = 44, color = C.twilio }: { size?: number; color?: string }) {
  return (
    <svg width={size} height={size} viewBox="0 0 30 30">
      <circle cx="15" cy="15" r="12.5" fill="none" stroke={color} strokeWidth="3.4" />
      {[
        [11, 11],
        [19, 11],
        [11, 19],
        [19, 19],
      ].map(([x, y]) => (
        <circle key={`${x}${y}`} cx={x} cy={y} r="2.7" fill={color} />
      ))}
    </svg>
  );
}

export function Partner({ name, dark, size = 34 }: { name: "openui" | "twilio" | "monid"; dark?: boolean; size?: number }) {
  const ink = dark ? C.nightInk : C.ink;
  if (name === "twilio")
    return (
      <div style={{ display: "flex", alignItems: "center", gap: size * 0.35 }}>
        <TwilioMark size={size * 1.15} />
        <span style={{ fontFamily: FONT, fontWeight: 650, fontSize: size, color: ink, letterSpacing: "-0.02em" }}>twilio</span>
      </div>
    );
  if (name === "monid")
    return (
      <span style={{ fontFamily: FONT, fontWeight: 700, fontSize: size, color: dark ? "#8fa0ff" : C.monid, letterSpacing: "-0.03em" }}>
        Monid<span style={{ marginLeft: 4 }}>✳</span>
      </span>
    );
  return (
    <div style={{ display: "flex", alignItems: "center", gap: size * 0.3 }}>
      <div style={{ width: size * 1.1, height: size * 1.1, borderRadius: size * 0.28, background: ink, display: "grid", placeItems: "center" }}>
        <span style={{ fontFamily: MONO, fontSize: size * 0.5, fontWeight: 700, color: dark ? C.ink : C.paper }}>{"</>"}</span>
      </div>
      <span style={{ fontFamily: FONT, fontWeight: 650, fontSize: size, color: ink, letterSpacing: "-0.03em" }}>OpenUI</span>
    </div>
  );
}

/* ------------------------------------------------------------ backgrounds */

export function NightBackground({ tint = C.live, intensity = 0.12 }: { tint?: string; intensity?: number }) {
  const frame = useCurrentFrame();
  const drift = Math.sin(frame / 90) * 60;
  return (
    <div style={{ position: "absolute", inset: 0, background: C.night, overflow: "hidden" }}>
      <div
        style={{
          position: "absolute",
          inset: -200,
          background: `radial-gradient(900px 600px at ${50 + drift / 20}% 38%, ${tint}${Math.round(intensity * 255).toString(16).padStart(2, "0")}, transparent 70%)`,
        }}
      />
      <Grain />
      <div style={{ position: "absolute", inset: 0, background: "radial-gradient(ellipse at center, transparent 45%, rgba(0,0,0,0.65))" }} />
    </div>
  );
}

export function PaperBackground() {
  const frame = useCurrentFrame();
  return (
    <div style={{ position: "absolute", inset: 0, background: C.paper, overflow: "hidden" }}>
      <div
        style={{
          position: "absolute",
          inset: 0,
          backgroundImage: `radial-gradient(${C.line} 1.2px, transparent 1.2px)`,
          backgroundSize: "28px 28px",
          backgroundPosition: `${frame * 0.15}px ${frame * 0.1}px`,
          opacity: 0.7,
          maskImage: "radial-gradient(ellipse at center, black 30%, transparent 80%)",
        }}
      />
      <div style={{ position: "absolute", inset: 0, background: `radial-gradient(800px 500px at 70% 20%, ${C.live}1a, transparent 70%)` }} />
    </div>
  );
}

function Grain() {
  const frame = useCurrentFrame();
  return (
    <svg style={{ position: "absolute", inset: 0, width: "100%", height: "100%", opacity: 0.07, mixBlendMode: "screen" }}>
      <filter id="g">
        <feTurbulence type="fractalNoise" baseFrequency="0.9" numOctaves="2" seed={frame % 12} />
      </filter>
      <rect width="100%" height="100%" filter="url(#g)" />
    </svg>
  );
}

/* ------------------------------------------------------------ devices */

/** A candy-bar feature phone, the kind most callers actually hold. */
export function FeaturePhone({ screen, pressed, scale = 1 }: { screen: ReactNode; pressed?: string; scale?: number }) {
  const keys = ["1", "2", "3", "4", "5", "6", "7", "8", "9", "*", "0", "#"];
  return (
    <div style={{ width: 300 * scale, height: 620 * scale, position: "relative" }}>
      <div
        style={{
          position: "absolute",
          inset: 0,
          borderRadius: 54 * scale,
          background: "linear-gradient(160deg, #2b2b30, #111114 60%)",
          boxShadow: `0 ${40 * scale}px ${90 * scale}px rgba(0,0,0,0.6), inset 0 1px 0 rgba(255,255,255,0.12)`,
          border: "1px solid #3a3a40",
        }}
      />
      <div style={{ position: "absolute", left: "50%", top: 22 * scale, width: 60 * scale, height: 6 * scale, marginLeft: -30 * scale, borderRadius: 4, background: "#050506" }} />
      <div
        style={{
          position: "absolute",
          left: 30 * scale,
          right: 30 * scale,
          top: 50 * scale,
          height: 230 * scale,
          borderRadius: 14 * scale,
          background: "linear-gradient(180deg, #a7d7a9, #7fbf86)",
          boxShadow: "inset 0 0 30px rgba(0,0,0,0.35)",
          overflow: "hidden",
          padding: 16 * scale,
          fontFamily: MONO,
          color: "#10331a",
          fontSize: 17 * scale,
          lineHeight: 1.35,
        }}
      >
        {screen}
      </div>
      <div style={{ position: "absolute", left: 34 * scale, right: 34 * scale, top: 305 * scale, display: "grid", gridTemplateColumns: "repeat(3, 1fr)", gap: 12 * scale }}>
        {keys.map((k) => (
          <div
            key={k}
            style={{
              height: 54 * scale,
              borderRadius: 14 * scale,
              display: "grid",
              placeItems: "center",
              fontFamily: FONT,
              fontWeight: 600,
              fontSize: 24 * scale,
              color: pressed === k ? C.ink : "#d6d3d1",
              background: pressed === k ? C.live : "linear-gradient(180deg, #34343a, #222226)",
              boxShadow: pressed === k ? `0 0 ${30 * scale}px ${C.live}` : "inset 0 1px 0 rgba(255,255,255,0.08), 0 2px 0 #000",
              transform: pressed === k ? "scale(0.94)" : undefined,
            }}
          >
            {k}
          </div>
        ))}
      </div>
    </div>
  );
}

/** A browser window around real footage. */
export function BrowserFrame({ children, width, url = "dial.app" }: { children: ReactNode; width: number; url?: string }) {
  const h = (width * 900) / 1440;
  return (
    <div style={{ width, borderRadius: 18, overflow: "hidden", background: C.paper, boxShadow: "0 50px 120px rgba(12,10,9,0.28), 0 0 0 1px rgba(12,10,9,0.08)" }}>
      <div style={{ height: 44, display: "flex", alignItems: "center", gap: 8, padding: "0 16px", background: C.paper2, borderBottom: `1px solid ${C.line}` }}>
        {["#ff5f57", "#febc2e", "#28c840"].map((c) => (
          <span key={c} style={{ width: 13, height: 13, borderRadius: 99, background: c }} />
        ))}
        <div style={{ flex: 1, display: "flex", justifyContent: "center" }}>
          <div style={{ width: "46%", height: 26, borderRadius: 8, background: "#fff", border: `1px solid ${C.line}`, display: "flex", alignItems: "center", justifyContent: "center", fontFamily: FONT, fontSize: 14, color: C.ink3 }}>
            {url}
          </div>
        </div>
        <span style={{ width: 55 }} />
      </div>
      <div style={{ width, height: h, position: "relative", overflow: "hidden" }}>{children}</div>
    </div>
  );
}

/** A chip like the product's own status chips. */
export function Chip({ children, color = C.live, dark }: { children: ReactNode; color?: string; dark?: boolean }) {
  return (
    <div
      style={{
        display: "inline-flex",
        alignItems: "center",
        gap: 10,
        padding: "10px 18px",
        borderRadius: 999,
        background: dark ? "rgba(255,255,255,0.06)" : "#fff",
        border: `1px solid ${dark ? C.nightLine : C.line}`,
        fontFamily: FONT,
        fontSize: 22,
        color: dark ? C.nightInk : C.ink,
        boxShadow: dark ? undefined : "0 8px 24px rgba(12,10,9,0.06)",
      }}
    >
      <span style={{ width: 9, height: 9, borderRadius: 99, background: color, boxShadow: `0 0 12px ${color}` }} />
      {children}
    </div>
  );
}

/** A spoken line on the call, shown as a caption bubble. */
export function Spoken({ text, color = C.live, progress }: { text: string; color?: string; progress: number }) {
  const chars = Math.floor(text.length * Math.min(1, progress * 1.4));
  return (
    <div
      style={{
        opacity: Math.min(1, progress * 4),
        transform: `translateY(${(1 - Math.min(1, progress * 4)) * 16}px)`,
        display: "flex",
        gap: 14,
        alignItems: "flex-start",
        maxWidth: 560,
        padding: "18px 22px",
        borderRadius: 20,
        background: "rgba(21,21,23,0.92)",
        border: `1px solid ${C.nightLine}`,
        boxShadow: "0 20px 50px rgba(0,0,0,0.35)",
        fontFamily: FONT,
        fontSize: 26,
        lineHeight: 1.35,
        color: C.nightInk,
      }}
    >
      <Bars color={color} />
      <span>
        {text.slice(0, chars)}
        <span style={{ opacity: 0.25 }}>{text.slice(chars)}</span>
      </span>
    </div>
  );
}

export function Bars({ color = C.live, n = 4 }: { color?: string; n?: number }) {
  const frame = useCurrentFrame();
  return (
    <div style={{ display: "flex", gap: 4, alignItems: "center", height: 32, paddingTop: 2 }}>
      {Array.from({ length: n }, (_, i) => (
        <span key={i} style={{ width: 5, borderRadius: 3, background: color, height: 8 + Math.abs(Math.sin(frame / 4 + i * 1.3)) * 22 }} />
      ))}
    </div>
  );
}

/**
 * A MacBook: screen (16:10, the footage's own ratio) in a black bezel with a
 * notch, an aluminium lid edge and a base with the thumb groove.
 * Its outer size is width × macbookHeight(width).
 */
export const macbookBezel = (w: number) => Math.round(w * 0.022);
export const macbookHeight = (w: number) => (w * 900) / 1440 + macbookBezel(w) * 2 + Math.round(w * 0.045);

export function MacBook({ children, width }: { children: ReactNode; width: number }) {
  const b = macbookBezel(width);
  const sh = (width * 900) / 1440;
  const lidW = width + b * 2;
  const baseW = lidW * 1.12;
  const baseH = Math.round(width * 0.03);
  return (
    <div style={{ position: "relative", width: lidW, height: sh + b * 2 + baseH, filter: "drop-shadow(0 50px 60px rgba(12,10,9,0.28))" }}>
      {/* lid */}
      <div
        style={{
          position: "absolute",
          left: 0,
          top: 0,
          width: lidW,
          height: sh + b * 2,
          borderRadius: `${b * 1.4}px ${b * 1.4}px ${b * 0.5}px ${b * 0.5}px`,
          background: "#0d0d0f",
          boxShadow: "0 0 0 2px #b9b9be, 0 0 0 3px #8e8e94, inset 0 0 0 1px #2a2a2e",
        }}
      >
        <div style={{ position: "absolute", left: b, top: b, width, height: sh, overflow: "hidden", borderRadius: b * 0.35, background: "#fff" }}>
          {children}
          {/* glass sheen */}
          <div style={{ position: "absolute", inset: 0, background: "linear-gradient(115deg, rgba(255,255,255,0.10) 0%, rgba(255,255,255,0) 38%)", pointerEvents: "none" }} />
        </div>
        {/* notch */}
        <div style={{ position: "absolute", left: "50%", top: b - 1, width: width * 0.11, height: b * 1.05, marginLeft: -width * 0.055, background: "#0d0d0f", borderRadius: `0 0 ${b * 0.6}px ${b * 0.6}px` }}>
          <span style={{ position: "absolute", left: "50%", top: "35%", width: b * 0.32, height: b * 0.32, marginLeft: -b * 0.16, borderRadius: 99, background: "#1d2a3a" }} />
        </div>
      </div>
      {/* base */}
      <div
        style={{
          position: "absolute",
          top: sh + b * 2 - 1,
          left: (lidW - baseW) / 2,
          width: baseW,
          height: baseH,
          borderRadius: `2px 2px ${baseH * 0.9}px ${baseH * 0.9}px / 2px 2px ${baseH}px ${baseH}px`,
          background: "linear-gradient(180deg, #e4e4e7 0%, #c9c9ce 45%, #8f8f95 100%)",
          boxShadow: "inset 0 1px 0 #fafafa",
        }}
      >
        <div style={{ position: "absolute", left: "50%", top: 0, width: baseW * 0.14, height: baseH * 0.38, marginLeft: -baseW * 0.07, borderRadius: `0 0 ${baseH * 0.4}px ${baseH * 0.4}px`, background: "linear-gradient(180deg, #a1a1a7, #c4c4c9)" }} />
      </div>
    </div>
  );
}
