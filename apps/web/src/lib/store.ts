/**
 * Live session store: one WebSocket to the session server, everything the UI
 * shows derived from its events.
 */
import { create } from "zustand";
import type { CallView, ClientEvent, MessageView, ScenarioView, ServerEvent, SessionView, ToolCost, TranscriptLine } from "@dial/server/protocol";
import type { VoiceTurn } from "@dial/voice";

export type Flash = { id: string; messageId: string; text: string; key?: string; at: number };

interface DialState {
  status: "connecting" | "open" | "closed";
  clientId: string;
  session?: SessionView;
  scenarios: ScenarioView[];
  messages: MessageView[];
  /** Bumps when a message's state arrives from elsewhere: the web render re-hydrates. */
  remoteRev: Record<string, number>;
  calls: Record<string, CallView>;
  transcript: TranscriptLine[];
  costs: ToolCost[];
  flashes: Flash[];
  simCallId?: string;
  simTurn?: VoiceTurn;
  error?: string;
  send(ev: ClientEvent): void;
  setLocalState(messageId: string, state: Record<string, unknown>): void;
}

const clientId = (() => {
  const k = "dial:client";
  const v = sessionStorage.getItem(k) ?? Math.random().toString(36).slice(2, 10);
  sessionStorage.setItem(k, v);
  return v;
})();

let ws: WebSocket | undefined;
let retry = 0;
const queue: ClientEvent[] = [];

function wsUrl() {
  const base = import.meta.env.VITE_DIAL_SERVER as string | undefined;
  if (base) return base.replace(/^http/, "ws").replace(/\/$/, "") + "/ws";
  return `${location.protocol === "https:" ? "wss" : "ws"}://${location.host}/ws`;
}

export const apiBase = () => ((import.meta.env.VITE_DIAL_SERVER as string | undefined) ?? "").replace(/\/$/, "");

export const useDial = create<DialState>((set, get) => ({
  status: "connecting",
  clientId,
  scenarios: [],
  messages: [],
  remoteRev: {},
  calls: {},
  transcript: [],
  costs: [],
  flashes: [],
  send(ev) {
    if (ws?.readyState === WebSocket.OPEN) ws.send(JSON.stringify(ev));
    else queue.push(ev);
  },
  setLocalState(messageId, state) {
    set({ messages: get().messages.map((m) => (m.id === messageId ? { ...m, state } : m)) });
  },
}));

function onEvent(ev: ServerEvent) {
  const s = useDial.getState();
  switch (ev.type) {
    case "session": {
      const url = new URL(location.href);
      if (url.searchParams.get("s") !== ev.session.id) {
        url.searchParams.set("s", ev.session.id);
        history.replaceState(null, "", url);
      }
      const calls: Record<string, CallView> = {};
      for (const c of ev.session.calls) calls[c.id] = c;
      const rev: Record<string, number> = {};
      for (const m of ev.session.messages) rev[m.id] = (s.remoteRev[m.id] ?? 0) + 1;
      useDial.setState({
        session: ev.session,
        scenarios: ev.scenarios,
        messages: ev.session.messages,
        remoteRev: rev,
        calls,
        transcript: ev.session.transcript,
        costs: ev.session.costs,
        simCallId: s.simCallId && calls[s.simCallId] ? s.simCallId : undefined,
      });
      break;
    }
    case "message": {
      const exists = s.messages.some((m) => m.id === ev.message.id);
      const prev = s.messages.find((m) => m.id === ev.message.id);
      const messages = exists ? s.messages.map((m) => (m.id === ev.message.id ? ev.message : m)) : [...s.messages, ev.message];
      // A finished stream carries the settled state: re-hydrate once.
      const rev = prev?.streaming && !ev.message.streaming ? { ...s.remoteRev, [ev.message.id]: (s.remoteRev[ev.message.id] ?? 0) + 1 } : s.remoteRev;
      useDial.setState({ messages, remoteRev: rev });
      break;
    }
    case "state": {
      if (ev.origin === s.clientId) break;
      const messages = s.messages.map((m) => (m.id === ev.messageId ? { ...m, state: ev.state, version: ev.version } : m));
      const flashes = ev.by === "caller" ? [...s.flashes.slice(-4), { id: Math.random().toString(36).slice(2), messageId: ev.messageId, text: "Updated from the call", key: lastKeyOf(ev.origin), at: Date.now() }] : s.flashes;
      useDial.setState({ messages, remoteRev: { ...s.remoteRev, [ev.messageId]: (s.remoteRev[ev.messageId] ?? 0) + 1 }, flashes });
      if (flashes !== s.flashes) {
        const id = flashes[flashes.length - 1].id;
        setTimeout(() => useDial.setState({ flashes: useDial.getState().flashes.filter((f) => f.id !== id) }), 2600);
      }
      break;
    }
    case "call": {
      const calls = { ...s.calls, [ev.call.id]: ev.call };
      if (ev.call.endedAt) delete calls[ev.call.id];
      useDial.setState({ calls, simCallId: ev.call.endedAt && s.simCallId === ev.call.id ? undefined : s.simCallId });
      break;
    }
    case "transcript":
      useDial.setState({ transcript: [...s.transcript.slice(-300), ev.line] });
      break;
    case "cost":
      useDial.setState({ costs: [...s.costs, ev.cost] });
      break;
    case "sim":
      useDial.setState({ simCallId: ev.callId, simTurn: ev.turn });
      simListeners.forEach((l) => l(ev.turn));
      break;
    case "error":
      useDial.setState({ error: ev.message });
      setTimeout(() => useDial.setState({ error: undefined }), 6000);
      break;
  }
}

function lastKeyOf(callId?: string) {
  return callId ? useDial.getState().calls[callId]?.lastKey : undefined;
}

const simListeners = new Set<(t: VoiceTurn) => void>();
export function onSimTurn(cb: (t: VoiceTurn) => void) {
  simListeners.add(cb);
  return () => void simListeners.delete(cb);
}

export function connect() {
  if (ws && ws.readyState <= WebSocket.OPEN) return;
  useDial.setState({ status: "connecting" });
  ws = new WebSocket(wsUrl());
  ws.onopen = () => {
    retry = 0;
    useDial.setState({ status: "open" });
    const sessionId = new URL(location.href).searchParams.get("s") ?? undefined;
    ws!.send(JSON.stringify({ type: "hello", sessionId, clientId } satisfies ClientEvent));
    while (queue.length) ws!.send(JSON.stringify(queue.shift()));
  };
  ws.onmessage = (m) => onEvent(JSON.parse(m.data));
  ws.onclose = () => {
    useDial.setState({ status: "closed", simCallId: undefined });
    setTimeout(connect, Math.min(8000, 500 * 2 ** retry++));
  };
}

/** Key-order-independent JSON (same as the server's). */
export function stable(v: unknown): string {
  if (Array.isArray(v)) return `[${v.map(stable).join(",")}]`;
  if (v && typeof v === "object")
    return `{${Object.keys(v as object)
      .sort()
      .map((k) => `${JSON.stringify(k)}:${stable((v as Record<string, unknown>)[k])}`)
      .join(",")}}`;
  return JSON.stringify(v ?? null);
}
