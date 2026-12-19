/**
 * Transport-agnostic glue between a VoiceSession and a request/response
 * telephony API (Twilio webhooks, Africa's Talking callbacks).
 *
 * Phone providers ask "what next?" with an HTTP request. A VoiceSession
 * speaks whenever it likes (a web click can make it speak mid-wait). The
 * CallBuffer collects turns until the provider asks, and when a turn arrives
 * while nobody is asking, it calls `push()` so the adapter can interrupt the
 * call (e.g. Twilio's "update call" REST API) and fetch the new output.
 */
import type { Listen, Segment, VoiceTurn } from "./types.js";
import type { VoiceSession } from "./session.js";

export interface MergedTurn {
  segments: Segment[];
  listen: Listen;
  mode: string;
  focus?: string;
}

/** What every telephony adapter implements. */
export interface TelephonyAdapter<Req = unknown> {
  readonly name: string;
  /** Render merged output into the provider's markup (TwiML, AT XML, …). */
  render(turn: MergedTurn, ctx: { callId: string; baseUrl: string }): string;
  /** Ask the provider to fetch new output now (barge in on a waiting call). */
  push?(callId: string, providerCallId: string, url: string): Promise<void>;
  /** Pull caller input out of a provider webhook request. */
  input(req: Req): { digits?: string; speech?: string; ended?: boolean };
}

export class CallBuffer {
  private turns: VoiceTurn[] = [];
  private inFlight = 0;
  private pushTimer: ReturnType<typeof setTimeout> | undefined;
  idleCount = 0;

  constructor(
    readonly session: VoiceSession,
    private onPush: () => void,
  ) {
    session.onTurn((t) => {
      this.turns.push(t);
      if (this.inFlight === 0) this.schedulePush();
    });
  }

  private schedulePush() {
    clearTimeout(this.pushTimer);
    // Debounce: a burst of state changes becomes one interruption.
    this.pushTimer = setTimeout(() => {
      if (this.inFlight === 0 && this.turns.length) this.onPush();
    }, 120);
  }

  /** Run caller input (or nothing) and return everything the session said. */
  async handle(fn?: (s: VoiceSession) => Promise<void>): Promise<MergedTurn> {
    this.inFlight++;
    try {
      if (fn) await fn(this.session);
    } finally {
      this.inFlight--;
    }
    return this.take();
  }

  get pending() {
    return this.turns.length > 0;
  }

  /** Merge buffered turns: all segments, the last turn's listen. */
  take(): MergedTurn {
    const turns = this.turns;
    this.turns = [];
    clearTimeout(this.pushTimer);
    if (!turns.length) return { segments: [], listen: { mode: "key" }, mode: this.session.mode.type };
    const last = turns[turns.length - 1];
    return {
      segments: tidy(turns.flatMap((t) => t.segments)),
      listen: last.listen,
      mode: last.mode,
      focus: last.focus,
    };
  }
}

const isThinking = (s: Segment) => s.type === "earcon" && s.name === "thinking";

/**
 * Buffered turns stack up while a call waits on a request: keep the words,
 * drop thinking tones that real speech already followed, keep one trailing
 * tone if the answer is still on its way, and never repeat an earcon.
 */
export function tidy(segments: Segment[]): Segment[] {
  const out: Segment[] = [];
  segments.forEach((s, i) => {
    if (isThinking(s) && segments.slice(i + 1).some((n) => n.type === "say")) return;
    const prev = out[out.length - 1];
    if (s.type === "earcon" && prev?.type === "earcon" && prev.name === s.name) return;
    out.push(s);
  });
  return out;
}
