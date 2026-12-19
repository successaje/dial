import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Check, Copy, Ear, Headphones, Mic, MicOff, Phone, PhoneOff, Volume2 } from "lucide-react";
import type { CallView, TranscriptLine } from "@dial/server/protocol";
import type { VoiceTurn } from "@dial/voice";
import { apiBase, onSimTurn, useDial } from "../lib/store";
import { recognizer, voice } from "../lib/player";
import { useSoftphone } from "../lib/softphone";

const KEYS: Array<[string, string]> = [
  ["1", ""],
  ["2", "ABC"],
  ["3", "DEF"],
  ["4", "GHI"],
  ["5", "JKL"],
  ["6", "MNO"],
  ["7", "PQRS"],
  ["8", "TUV"],
  ["9", "Ask"],
  ["*", "Back"],
  ["0", "Repeat"],
  ["#", "Done"],
];

const MODE_LABEL: Record<string, string> = {
  root: "Menu",
  choice: "Choosing",
  table: "Reading a table",
  form: "Filling a form",
  text: "Entering",
  toggle: "Yes or no",
  assistant: "Listening",
};

function useClock(since?: number) {
  const [, tick] = useState(0);
  useEffect(() => {
    if (!since) return;
    const t = setInterval(() => tick((n) => n + 1), 1000);
    return () => clearInterval(t);
  }, [since]);
  if (!since) return "0:00";
  const s = Math.floor((Date.now() - since) / 1000);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

export function CallPanel() {
  const session = useDial((s) => s.session);
  const calls = useDial((s) => s.calls);
  const simCallId = useDial((s) => s.simCallId);
  const transcript = useDial((s) => s.transcript);
  const send = useDial((s) => s.send);
  const [turn, setTurn] = useState<VoiceTurn>();
  const [speaking, setSpeaking] = useState<{ speaking: boolean; text?: string }>({ speaking: false });
  const [pressed, setPressed] = useState<string>();
  const [listening, setListening] = useState(false);
  const [typed, setTyped] = useState("");
  const live = useRef<HTMLDivElement>(null);
  const tw = useSoftphone();
  const onTwilio = !!tw.call;

  const active = useMemo(() => Object.values(calls).filter((c) => !c.endedAt), [calls]);
  const focusCall: CallView | undefined = (simCallId && calls[simCallId]) || active[0];

  useEffect(() => onSimTurn((t) => {
    setTurn(t);
    void voice.play(t);
  }), []);
  useEffect(() => voice.on(setSpeaking), []);
  useEffect(() => {
    if (!simCallId) voice.stop();
  }, [simCallId]);

  const press = useCallback(
    (key: string) => {
      if (!simCallId && !onTwilio) return;
      setPressed(key);
      setTimeout(() => setPressed(undefined), 180);
      if (onTwilio) return tw.digits(key); // a real DTMF tone down the Twilio call
      voice.stop(); // barge-in
      send({ type: "sim:key", key });
    },
    [simCallId, send, onTwilio, tw],
  );

  // Laptop number keys are the keypad (screen-reader mode).
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement;
      if (t.closest("input, textarea, select, [contenteditable], [data-keypad-ignore]")) return;
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      const k = e.key === "Backspace" || e.key === "Escape" ? "*" : e.key === "Enter" ? "#" : e.key;
      if (/^[0-9*#]$/.test(k) && (simCallId || onTwilio)) {
        e.preventDefault();
        press(k);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [press, simCallId, onTwilio]);

  const start = () => {
    voice.unlock();
    send({ type: "sim:start" });
  };
  const end = () => {
    voice.stop();
    send({ type: "sim:end" });
    setTurn(undefined);
  };

  const sr = useMemo(() => recognizer(), []);
  const speak = () => {
    voice.stop();
    if (!sr) return;
    setListening(true);
    sr.start(
      (text) => {
        setListening(false);
        send({ type: "sim:speech", text });
      },
      () => setListening(false),
    );
  };

  const wantsSpeech = turn?.listen.mode === "speech";
  const lines = focusCall ? transcript.filter((l) => l.callId === focusCall.id) : transcript.slice(-40);

  return (
    <aside className="flex h-full min-h-0 flex-col bg-night text-night-ink" aria-label="On the call">
      <div ref={live} className="sr-only" aria-live="polite">
        {speaking.text}
      </div>

      <header className="flex items-center justify-between gap-3 border-b border-night-line px-5 py-4">
        <div>
          <h2 className="text-[13px] font-medium tracking-tight text-night-ink">On the call</h2>
          <p className="text-[12px] text-night-ink-4">The same answer, as sound and keypad</p>
        </div>
        <PhoneNumber number={session?.phone?.number} code={session?.code} configured={!!session?.phone?.configured} />
      </header>

      {focusCall ? <ActiveCall call={focusCall} speaking={simCallId === focusCall.id ? speaking : undefined} others={active.length - 1} /> : <NoCall onStart={start} hasPhone={!!session?.phone?.configured} sessionId={session?.id} canDialOut={session?.phone?.provider === "twilio"} softphone={!!session?.phone?.softphone} />}

      <Transcript lines={lines} />

      {onTwilio && (
        <div className="border-t border-night-line px-5 pb-5 pt-4">
          <div className="mb-3 flex items-center gap-2 rounded-xl bg-night-2 px-3 py-2.5 text-[12.5px] text-night-ink-2 ring-1 ring-night-line">
            <Headphones className="size-4 shrink-0 text-live" />
            <span className="flex-1">
              {tw.status === "open" ? (focusCall?.mode === "assistant" ? "Speak your question. Twilio is listening." : "Live through Twilio. Keys send real tones.") : "Connecting through Twilio…"}
            </span>
            <button onClick={tw.toggleMute} className="rounded-lg p-1 text-night-ink-3 hover:bg-night-3 hover:text-night-ink" aria-label={tw.muted ? "Unmute" : "Mute"}>
              {tw.muted ? <MicOff className="size-4" /> : <Mic className="size-4" />}
            </button>
          </div>
          <Keypad onPress={press} pressed={pressed} />
          <button onClick={tw.hangup} className="mt-4 flex w-full items-center justify-center gap-2 rounded-xl bg-red-500/90 py-2.5 text-[13px] font-medium text-white transition hover:bg-red-500">
            <PhoneOff className="size-4" /> Hang up
          </button>
        </div>
      )}

      {simCallId && !onTwilio ? (
        <div className="border-t border-night-line px-5 pb-5 pt-4">
          {wantsSpeech && (
            <div className="mb-3 flex items-center gap-2">
              {sr ? (
                <button
                  onClick={speak}
                  className={`flex flex-1 items-center justify-center gap-2 rounded-xl py-2.5 text-[13px] font-medium transition ${listening ? "bg-live text-night animate-ring" : "bg-night-3 text-night-ink hover:bg-night-line"}`}
                >
                  <Mic className="size-4" /> {listening ? "Listening…" : "Tap to speak"}
                </button>
              ) : null}
              <form
                className="flex flex-1"
                onSubmit={(e) => {
                  e.preventDefault();
                  if (!typed.trim()) return;
                  voice.stop();
                  send({ type: "sim:speech", text: typed.trim() });
                  setTyped("");
                }}
              >
                <input
                  data-keypad-ignore
                  value={typed}
                  onChange={(e) => setTyped(e.target.value)}
                  placeholder={sr ? "…or type it" : "Type what you'd say"}
                  className="w-full rounded-xl bg-night-2 px-3 py-2.5 text-[13px] text-night-ink outline-none ring-1 ring-night-line placeholder:text-night-ink-4 focus:ring-live/60"
                />
              </form>
            </div>
          )}
          <Keypad onPress={press} pressed={pressed} />
          <button onClick={end} className="mt-4 flex w-full items-center justify-center gap-2 rounded-xl bg-red-500/90 py-2.5 text-[13px] font-medium text-white transition hover:bg-red-500">
            <PhoneOff className="size-4" /> End call
          </button>
        </div>
      ) : null}
    </aside>
  );
}

function PhoneNumber({ number, code, configured }: { number?: string; code?: string; configured: boolean }) {
  const [copied, setCopied] = useState(false);
  if (!configured || !number) return <span className="rounded-full bg-night-2 px-2.5 py-1 text-[11.5px] text-night-ink-3 ring-1 ring-night-line">Browser line</span>;
  return (
    <button
      onClick={() => {
        void navigator.clipboard?.writeText(number);
        setCopied(true);
        setTimeout(() => setCopied(false), 1200);
      }}
      className="group flex items-center gap-2 rounded-full bg-night-2 py-1 pl-2.5 pr-3 text-[12px] ring-1 ring-night-line transition hover:ring-night-ink-4"
      title={`Call this number from any phone. Session code ${code}`}
    >
      <Phone className="size-3.5 text-live" strokeWidth={2} />
      <span className="font-mono tabular-nums tracking-tight">{number}</span>
      {copied ? <Check className="size-3.5 text-live" /> : <Copy className="size-3.5 text-night-ink-4 group-hover:text-night-ink-2" />}
    </button>
  );
}

function CallMe({ sessionId }: { sessionId: string }) {
  const [to, setTo] = useState("");
  const [state, setState] = useState<{ busy?: boolean; msg?: string; ok?: boolean }>({});
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setState({ busy: true });
    try {
      const res = await fetch(`${apiBase()}/api/sessions/${sessionId}/call`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ to }),
      });
      const body = (await res.json()) as { error?: string };
      setState(res.ok ? { ok: true, msg: "Ringing your phone…" } : { msg: body.error ?? "Could not place the call." });
    } catch {
      setState({ msg: "Could not reach the server." });
    }
  };
  return (
    <form onSubmit={submit} className="mt-3">
      <div className="flex gap-2">
        <input
          value={to}
          onChange={(e) => setTo(e.target.value)}
          onKeyDown={(e) => e.stopPropagation()}
          inputMode="tel"
          placeholder="+234 801 234 5678"
          aria-label="Your phone number"
          className="min-w-0 flex-1 rounded-xl bg-night px-3 py-2.5 text-[13.5px] text-night-ink placeholder:text-night-ink-4 ring-1 ring-night-line outline-none focus:ring-live/50"
        />
        <button
          disabled={state.busy || to.replace(/\D/g, "").length < 8}
          className="flex items-center gap-1.5 rounded-xl bg-night-2 px-3.5 text-[13px] font-medium text-night-ink ring-1 ring-night-line transition hover:ring-live/40 disabled:opacity-40"
        >
          <Phone className="size-3.5" strokeWidth={2} /> Call my phone
        </button>
      </div>
      {state.msg && <p className={`mt-2 text-[12px] ${state.ok ? "text-live" : "text-remote"}`}>{state.msg}</p>}
    </form>
  );
}

function NoCall({ onStart, hasPhone, sessionId, canDialOut, softphone }: { onStart: () => void; hasPhone: boolean; sessionId?: string; canDialOut: boolean; softphone: boolean }) {
  const tw = useSoftphone();
  return (
    <div className="border-b border-night-line px-5 py-6">
      <div className="rounded-2xl bg-gradient-to-b from-night-2 to-night p-5 ring-1 ring-night-line">
        <div className="mb-4 flex items-center gap-3">
          <div className="grid size-10 place-items-center rounded-full bg-live/10 ring-1 ring-live/30">
            <Ear className="size-5 text-live" strokeWidth={1.8} />
          </div>
          <div>
            <p className="text-[14px] font-medium">No one is on the line</p>
            <p className="text-[12.5px] text-night-ink-3">{hasPhone ? "Call the number above from any phone, or try it here." : "Try it in the browser: it speaks, and your number keys are the keypad."}</p>
          </div>
        </div>
        <button onClick={onStart} className="flex w-full items-center justify-center gap-2 rounded-xl bg-live py-3 text-[14px] font-semibold text-night transition hover:brightness-110">
          <Volume2 className="size-4" strokeWidth={2.2} /> Hear this answer
        </button>
        {softphone && sessionId && (
          <button
            onClick={() => void tw.start(sessionId)}
            disabled={tw.status === "connecting" || tw.status === "ringing"}
            className="mt-2 flex w-full items-center justify-center gap-2 rounded-xl bg-night-2 py-3 text-[14px] font-medium text-night-ink ring-1 ring-night-line transition hover:ring-live/40 disabled:opacity-60"
          >
            <Headphones className="size-4" strokeWidth={2.2} /> {tw.status === "connecting" || tw.status === "ringing" ? "Connecting…" : "Real call through Twilio"}
          </button>
        )}
        {tw.status === "error" && tw.error && <p className="mt-2 text-center text-[12px] text-remote">{tw.error}</p>}
        <p className="mt-3 text-center text-[11.5px] text-night-ink-4">Screen-reader mode · keys 0–9, * and # work from your keyboard</p>
        {canDialOut && sessionId && <CallMe sessionId={sessionId} />}
      </div>
    </div>
  );
}

function ActiveCall({ call, speaking, others }: { call: CallView; speaking?: { speaking: boolean; text?: string }; others: number }) {
  const clock = useClock(call.startedAt);
  return (
    <div className="border-b border-night-line px-5 py-4">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-3">
          <span className="relative flex size-2.5">
            <span className="absolute inline-flex size-full animate-ping rounded-full bg-live opacity-60" />
            <span className="relative inline-flex size-2.5 rounded-full bg-live" />
          </span>
          <div>
            <p className="text-[14px] font-medium leading-tight">
              {call.kind === "browser" ? "Browser call" : call.label}
              {others > 0 && <span className="ml-2 text-[12px] font-normal text-night-ink-4">+{others} more</span>}
            </p>
            <p className="text-[12px] text-night-ink-4">
              {call.kind === "browser" ? "Screen-reader mode" : call.direction === "outbound" ? "Outbound" : "Inbound"} · <span className="tabular-nums">{clock}</span>
            </p>
          </div>
        </div>
        <span className="rounded-full bg-night-2 px-2.5 py-1 text-[11.5px] text-night-ink-2 ring-1 ring-night-line">{MODE_LABEL[call.mode] ?? call.mode}</span>
      </div>
      {speaking?.speaking && speaking.text && (
        <div className="mt-3 flex items-start gap-2 rounded-xl bg-night-2 px-3 py-2 text-[12.5px] leading-relaxed text-night-ink-2 ring-1 ring-night-line">
          <Wave />
          <span className="line-clamp-2">{speaking.text}</span>
        </div>
      )}
      {call.menu && call.menu.length > 0 && (
        <ul className="mt-3 flex flex-wrap gap-1.5" aria-label="Current menu">
          {call.menu.map((m) => (
            <li key={m.key} className="flex items-center gap-1.5 rounded-lg bg-night-2 py-1 pl-1 pr-2.5 text-[12px] text-night-ink-2 ring-1 ring-night-line">
              <kbd className="grid size-5 place-items-center rounded-md bg-night-3 font-mono text-[11px] text-night-ink">{m.key}</kbd>
              {m.label}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function Wave() {
  return (
    <span className="mt-1 flex h-3 shrink-0 items-end gap-[2px]" aria-hidden>
      {[0, 1, 2, 3].map((i) => (
        <span key={i} className="w-[2px] animate-pulse rounded-full bg-live" style={{ height: `${[6, 12, 8, 10][i]}px`, animationDelay: `${i * 120}ms` }} />
      ))}
    </span>
  );
}

function Transcript({ lines }: { lines: TranscriptLine[] }) {
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    box.current?.scrollTo({ top: box.current.scrollHeight, behavior: "smooth" });
  }, [lines.length]);
  return (
    <div ref={box} className="scroll-night min-h-0 flex-1 space-y-2.5 overflow-y-auto px-5 py-4" aria-label="Call transcript">
      {lines.length === 0 && <p className="pt-6 text-center text-[12.5px] text-night-ink-4">The live transcript appears here.</p>}
      {lines.map((l) => (
        <Line key={l.id} l={l} />
      ))}
    </div>
  );
}

function Line({ l }: { l: TranscriptLine }) {
  if (l.who === "system")
    return (
      <p className="animate-rise py-1 text-center text-[11px] uppercase tracking-[0.08em] text-night-ink-4">
        {l.text} · {new Date(l.at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}
      </p>
    );
  if (l.who === "caller")
    return (
      <div className="flex animate-rise justify-end">
        <span className="flex items-center gap-2 rounded-2xl rounded-tr-md bg-night-3 px-3 py-1.5 text-[12.5px] text-night-ink">
          {l.key ? (
            <>
              Pressed <kbd className="grid min-w-5 place-items-center rounded-md bg-live px-1 font-mono text-[11.5px] font-semibold text-night">{l.key}</kbd>
            </>
          ) : (
            l.text
          )}
        </span>
      </div>
    );
  const remote = l.who === "remote";
  return (
    <div className="flex animate-rise gap-2.5">
      <span className={`mt-1.5 size-1.5 shrink-0 rounded-full ${remote ? "bg-remote" : "bg-night-ink-4"}`} />
      <p className={`text-[13px] leading-relaxed ${remote ? "text-remote" : "text-night-ink-2"}`}>{l.text}</p>
    </div>
  );
}

function Keypad({ onPress, pressed }: { onPress: (k: string) => void; pressed?: string }) {
  return (
    <div className="grid grid-cols-3 gap-2" role="group" aria-label="Keypad">
      {KEYS.map(([k, sub]) => (
        <button
          key={k}
          onClick={() => onPress(k)}
          data-pressed={pressed === k}
          aria-label={`Key ${k}${sub ? `, ${sub}` : ""}`}
          className="keycap flex h-12 flex-col items-center justify-center rounded-xl bg-night-2 transition-[background,transform] duration-100 active:scale-[0.97]"
        >
          <span className="font-mono text-[17px] leading-none">{k}</span>
          {sub && <span className="mt-0.5 text-[9px] uppercase tracking-[0.12em] text-night-ink-4">{sub}</span>}
        </button>
      ))}
    </div>
  );
}
