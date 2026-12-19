/**
 * A shared session: one OpenUI thread, one `$state` per message, any number
 * of screens (WebSocket) and calls (phone or browser) subscribed to it.
 *
 *   keypress → server runtime → state → every screen re-renders
 *   web click → state → server runtime → every call hears what changed
 *
 * Neither path calls the model. Only key 9 and @ToAssistant do.
 */
import { randomUUID } from "node:crypto";
import { openuiLibrary } from "@openuidev/react-ui/genui-lib";
import { OpenUIMessage, VoiceSession, messageSurface, type VoiceTurn } from "@dial/voice";
import type { CallView, MessageView, OpenUIState, ServerEvent, SessionView, ToolCost, TranscriptLine } from "./protocol.js";
import { SCENARIOS, scenario as findScenario, scenarioView, type Scenario } from "./scenarios.js";
import { cleanProgram, streamAnswer, type Turn } from "./model.js";
import { TOOLS } from "./tools.js";
import { env, hasModel, hasSoftphone, hasTwilio } from "./env.js";
import { monidConfigured } from "./monid.js";

export interface Client {
  id: string;
  send(ev: ServerEvent): void;
  simCallId?: string;
}

interface Msg {
  view: MessageView;
  openui?: OpenUIMessage;
}

export interface Call {
  view: CallView;
  voice: VoiceSession;
  providerCallId?: string;
  client?: Client;
  idle: number;
}

const OFFLINE = `root = Stack([note])
note = Callout("warning", "Assistant not connected", "Questions need a model key. Everything else on this line still works.")
`;

/** Key-order-independent JSON, for "did the state really change?" */
export function stable(v: unknown): string {
  if (Array.isArray(v)) return `[${v.map(stable).join(",")}]`;
  if (v && typeof v === "object")
    return `{${Object.keys(v as object)
      .sort()
      .map((k) => `${JSON.stringify(k)}:${stable((v as Record<string, unknown>)[k])}`)
      .join(",")}}`;
  return JSON.stringify(v ?? null);
}

export class SharedSession {
  readonly id = randomUUID().slice(0, 8);
  readonly code = String(1000 + Math.floor(Math.random() * 9000));
  scenario: Scenario;
  messages: Msg[] = [];
  calls = new Map<string, Call>();
  transcript: TranscriptLine[] = [];
  costs: ToolCost[] = [];
  clients = new Set<Client>();
  lastActive = Date.now();
  private toolCache = new Map<string, { at: number; value: Promise<unknown> }>();
  private abort?: AbortController;
  /** The call whose input is being handled right now (to attribute state changes). */
  private activeCall?: string;

  constructor(scenarioId = "clinic") {
    this.scenario = findScenario(scenarioId);
    this.load();
  }

  /* ------------------------------------------------------------ messages */

  private load() {
    this.abort?.abort();
    for (const m of this.messages) m.openui?.dispose();
    this.messages = [];
    this.costs = [];
    this.toolCache.clear();
    this.addAssistant(this.scenario.program, false);
  }

  switchScenario(id: string) {
    this.scenario = findScenario(id);
    this.load();
    for (const c of this.calls.values()) void c.voice.refresh({ remote: true, by: this.scenario.remoteName });
    this.broadcastSession();
  }

  focused(): Msg {
    for (let i = this.messages.length - 1; i >= 0; i--) if (this.messages[i].view.role === "assistant") return this.messages[i];
    return this.messages[0];
  }

  private addAssistant(text: string, streaming: boolean): Msg {
    const id = randomUUID().slice(0, 8);
    const view: MessageView = { id, role: "assistant", text, streaming, state: {}, version: 0, at: Date.now() };
    const msg: Msg = { view };
    msg.openui = new OpenUIMessage({
      id,
      library: openuiLibrary,
      response: text,
      streaming,
      toolProvider: this.toolProvider(id),
      onStateChange: (s) => this.onVoiceState(msg, s),
      onAction: (e) => void this.onAction(msg, e),
      onError: (errs) => console.warn("[openui]", JSON.stringify(errs).slice(0, 400)),
    });
    // A Query() resolving on the server can change what the call should say.
    msg.openui.onChange(() => {
      if (msg === this.focused()) for (const c of this.calls.values()) void c.voice.refresh();
    });
    view.state = msg.openui.getState();
    this.messages.push(msg);
    return msg;
  }

  /* ------------------------------------------------------------ tools */

  toolProvider(messageId: string) {
    const map: Record<string, (args: Record<string, unknown>) => Promise<unknown>> = {};
    for (const name of Object.keys(TOOLS)) map[name] = (args) => this.runTool(name, args, messageId);
    return map;
  }

  /** Cached for 60 s per session, so the call and the screen share one lookup (and one cost). */
  runTool(name: string, args: Record<string, unknown>, messageId?: string): Promise<unknown> {
    const tool = TOOLS[name];
    if (!tool) return Promise.reject(new Error(`Unknown tool ${name}`));
    const key = `${name}:${stable(args)}`;
    const hit = this.toolCache.get(key);
    if (hit && Date.now() - hit.at < 60_000) return hit.value;
    const started = Date.now();
    const value = tool.run(args).then((r) => {
      const cost: ToolCost = {
        id: randomUUID().slice(0, 8),
        tool: name,
        source: r.source,
        provider: r.provider,
        endpoint: r.endpoint,
        usd: r.usd,
        at: Date.now(),
        ms: Date.now() - started,
        messageId,
      };
      this.costs.push(cost);
      this.broadcast({ type: "cost", cost });
      return r.data;
    });
    value.catch(() => this.toolCache.delete(key));
    this.toolCache.set(key, { at: Date.now(), value });
    return value;
  }

  /* ------------------------------------------------------------ state sync */

  /** A keypress changed state on the server runtime. */
  private onVoiceState(msg: Msg, state: OpenUIState) {
    if (stable(state) === stable(msg.view.state)) return;
    msg.view.state = state;
    msg.view.version++;
    this.broadcast({ type: "state", messageId: msg.view.id, state, version: msg.view.version, by: "caller", origin: this.activeCall });
    for (const c of this.calls.values()) if (c.view.id !== this.activeCall) void c.voice.refresh({ remote: true, by: "Another caller" });
  }

  /** A click on a screen changed state. */
  onWebState(from: Client, messageId: string, state: OpenUIState) {
    const msg = this.messages.find((m) => m.view.id === messageId);
    if (!msg?.openui) return;
    if (stable(state) === stable(msg.view.state)) return;
    msg.view.state = state;
    msg.view.version++;
    msg.openui.setState(state);
    this.lastActive = Date.now();
    this.broadcast({ type: "state", messageId, state, version: msg.view.version, by: "web", origin: from.id }, from);
    if (msg === this.focused()) for (const c of this.calls.values()) void c.voice.refresh({ remote: true, by: this.scenario.remoteName });
  }

  /** @ToAssistant (and other non-local actions) from either side. */
  async onAction(msg: Msg, e: { type: string; params: Record<string, unknown>; humanFriendlyMessage: string; formState?: Record<string, unknown> }) {
    if (e.type === "continue_conversation") {
      const text = String(e.params.message ?? e.humanFriendlyMessage ?? "");
      const context = e.params.context ?? undefined;
      await this.ask(text, this.activeCall ? "caller" : "web", context);
    }
  }

  /* ------------------------------------------------------------ the model */

  private history(): Turn[] {
    return this.messages.map((m) => ({
      role: m.view.role,
      content: m.view.role === "assistant" ? m.view.text : m.view.text,
    }));
  }

  async ask(text: string, by: string, context?: unknown) {
    this.abort?.abort();
    const abort = (this.abort = new AbortController());
    const focused = this.focused();
    const stateNote = Object.keys(focused.view.state).length ? `\n\n[Current state of the previous answer: ${JSON.stringify(focused.view.state)}]` : "";
    const ctxNote = context !== undefined ? `\n\n[Context: ${JSON.stringify(context)}]` : "";
    const user: Msg = { view: { id: randomUUID().slice(0, 8), role: "user", text, streaming: false, state: {}, version: 0, by, at: Date.now() } };
    this.messages.push(user);
    this.broadcast({ type: "message", message: user.view });
    const history = this.history();
    history[history.length - 1] = { role: "user", content: `${text}${stateNote}${ctxNote}` };

    if (!hasModel()) {
      const msg = this.addAssistant(OFFLINE, false);
      this.broadcast({ type: "message", message: msg.view });
      for (const c of this.calls.values()) void c.voice.refresh({ remote: by !== "caller", by: this.scenario.remoteName });
      return;
    }

    const msg = this.addAssistant("", true);
    this.broadcast({ type: "message", message: msg.view });
    let raw = "";
    let lastSent = 0;
    const push = (final: boolean) => {
      const program = cleanProgram(raw);
      msg.view.text = program;
      msg.view.streaming = !final;
      msg.openui!.setResponse(program, !final);
      if (final) msg.view.state = msg.openui!.getState();
      this.broadcast({ type: "message", message: msg.view });
      const remote = by !== "caller";
      for (const c of this.calls.values()) void c.voice.refresh({ remote, by: this.scenario.remoteName });
    };
    try {
      // Free gateway models sometimes fail mid-stream: start over once.
      for (let attempt = 0; ; attempt++) {
        try {
          for await (const delta of streamAnswer(this.scenario, history, abort.signal)) {
            raw += delta;
            if (Date.now() - lastSent > 90) {
              lastSent = Date.now();
              push(false);
            }
          }
          break;
        } catch (err) {
          if (abort.signal.aborted || attempt >= 1) throw err;
          console.warn("[model] retrying after:", (err as Error).message);
          raw = "";
        }
      }
      push(true);
    } catch (err) {
      if (abort.signal.aborted) return;
      console.error("[model]", err);
      msg.view.error = (err as Error).message;
      raw = raw || `root = Stack([e])\ne = Callout("error", "The assistant had a problem", "Please try again in a moment.")\n`;
      push(true);
    }
  }

  /* ------------------------------------------------------------ calls */

  openCall(kind: CallView["kind"], label: string, direction: CallView["direction"], client?: Client): Call {
    const id = randomUUID().slice(0, 8);
    const voice = new VoiceSession(
      messageSurface(
        () => this.focused().openui!,
        (q) => this.ask(q, "caller"),
      ),
      { remoteName: this.scenario.remoteName, greeting: this.scenario.greeting },
    );
    const view: CallView = { id, kind, label, direction, startedAt: Date.now(), mode: "root" };
    const call: Call = { view, voice, client, idle: 0 };
    voice.onTurn((t) => this.onTurn(call, t));
    this.calls.set(id, call);
    this.line(call, "system", kind === "browser" ? "Browser call started" : `${direction === "inbound" ? "Incoming call from" : "Calling"} ${label}`);
    this.broadcast({ type: "call", call: view });
    this.lastActive = Date.now();
    return call;
  }

  private onTurn(call: Call, t: VoiceTurn) {
    call.view.mode = t.mode;
    call.view.focus = t.focus;
    if (t.menu) call.view.menu = t.menu;
    for (const s of t.segments) if (s.type === "say") this.line(call, s.tone === "update" ? "remote" : "dial", s.text, undefined, s.nodeId);
    this.broadcast({ type: "call", call: call.view });
    if (call.client) call.client.send({ type: "sim", callId: call.view.id, turn: t });
  }

  /** Run caller input with attribution, logging what they did. */
  async input(call: Call, what: { key?: string; digits?: string; speech?: string; idle?: boolean }) {
    this.activeCall = call.view.id;
    this.lastActive = Date.now();
    try {
      if (what.key !== undefined) {
        call.view.lastKey = what.key;
        this.broadcast({ type: "call", call: call.view });
        this.line(call, "caller", `Pressed ${what.key === "*" ? "star" : what.key === "#" ? "hash" : what.key}`, what.key);
        await call.voice.press(what.key);
      } else if (what.digits !== undefined) {
        this.line(call, "caller", `Entered ${what.digits}`);
        await call.voice.digits(what.digits);
      } else if (what.speech !== undefined) {
        this.line(call, "caller", what.speech ? `“${what.speech}”` : "(silence)");
        await call.voice.speech(what.speech);
      } else if (what.idle) {
        call.idle++;
        await call.voice.idle();
      }
      if (!what.idle) call.idle = 0;
    } finally {
      this.activeCall = undefined;
    }
  }

  endCall(id: string) {
    const call = this.calls.get(id);
    if (!call) return;
    call.view.endedAt = Date.now();
    call.voice.end();
    this.line(call, "system", "Call ended");
    this.broadcast({ type: "call", call: call.view });
    this.calls.delete(id);
  }

  private line(call: Call, who: TranscriptLine["who"], text: string, key?: string, nodeId?: string) {
    const l: TranscriptLine = { id: randomUUID().slice(0, 8), callId: call.view.id, who, text, at: Date.now(), key, nodeId };
    this.transcript.push(l);
    if (this.transcript.length > 400) this.transcript.shift();
    this.broadcast({ type: "transcript", line: l });
  }

  /* ------------------------------------------------------------ broadcast */

  broadcast(ev: ServerEvent, except?: Client) {
    for (const c of this.clients) if (c !== except) c.send(ev);
  }

  broadcastSession() {
    for (const c of this.clients) c.send({ type: "session", session: this.view(), scenarios: SCENARIOS.map(scenarioView) });
  }

  view(): SessionView {
    return {
      id: this.id,
      code: this.code,
      scenario: scenarioView(this.scenario),
      messages: this.messages.map((m) => m.view),
      calls: [...this.calls.values()].map((c) => c.view),
      transcript: this.transcript.slice(-120),
      costs: this.costs,
      phone: { number: env.twilio.from ?? env.africasTalking.number, provider: env.twilio.from ? "twilio" : env.africasTalking.number ? "africastalking" : "none", configured: hasTwilio() || !!env.africasTalking.number, softphone: hasSoftphone() },
      model: { configured: hasModel(), name: hasModel() ? env.model.model : undefined },
      monid: { configured: monidConfigured() },
    };
  }
}

/* ---------------------------------------------------------------- registry */

export const sessions = new Map<string, SharedSession>();

export function getSession(id?: string): SharedSession {
  if (id && sessions.has(id)) return sessions.get(id)!;
  const s = new SharedSession();
  sessions.set(s.id, s);
  return s;
}

/** The session a phone call joins: by code, else the most recently active screen. */
export function sessionForCall(code?: string): SharedSession {
  if (code) for (const s of sessions.values()) if (s.code === code || s.id === code) return s;
  let best: SharedSession | undefined;
  for (const s of sessions.values()) if (!best || s.lastActive > best.lastActive) best = s;
  return best ?? getSession();
}
