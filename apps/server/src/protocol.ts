/**
 * WebSocket protocol between the session server and web clients.
 * Shared by apps/server and apps/web (imported as "@dial/server/protocol").
 */
import type { VoiceTurn } from "@dial/voice";

export type OpenUIState = Record<string, unknown>;

export interface ToolCost {
  id: string;
  tool: string;
  /** "monid" for paid lookups, otherwise the data source. */
  source: string;
  provider?: string;
  endpoint?: string;
  usd: number;
  at: number;
  ms: number;
  messageId?: string;
}

export interface MessageView {
  id: string;
  role: "assistant" | "user";
  /** OpenUI Lang for assistant messages; plain text for user messages. */
  text: string;
  streaming: boolean;
  state: OpenUIState;
  version: number;
  /** Who asked (user messages): "web", "caller", or a scenario. */
  by?: string;
  at: number;
  error?: string;
}

export interface CallView {
  id: string;
  kind: "twilio" | "africastalking" | "browser";
  /** Masked number or "Browser". */
  label: string;
  direction: "inbound" | "outbound";
  startedAt: number;
  endedAt?: number;
  mode: string;
  focus?: string;
  menu?: Array<{ key: string; label: string }>;
  lastKey?: string;
}

export interface TranscriptLine {
  id: string;
  callId: string;
  who: "dial" | "caller" | "remote" | "system";
  text: string;
  at: number;
  key?: string;
  nodeId?: string;
}

export interface ScenarioView {
  id: string;
  title: string;
  subtitle: string;
  role: string;
  remoteName: string;
}

export interface SessionView {
  id: string;
  code: string;
  scenario: ScenarioView;
  messages: MessageView[];
  calls: CallView[];
  transcript: TranscriptLine[];
  costs: ToolCost[];
  phone?: { number?: string; provider: string; configured: boolean; softphone?: boolean };
  model: { configured: boolean; name?: string };
  monid: { configured: boolean };
}

/* ------------------------------------------------------------------ server → web */

export type ServerEvent =
  | { type: "session"; session: SessionView; scenarios: ScenarioView[] }
  | { type: "message"; message: MessageView }
  | { type: "state"; messageId: string; state: OpenUIState; version: number; by: "web" | "caller" | "system"; origin?: string }
  | { type: "call"; call: CallView }
  | { type: "transcript"; line: TranscriptLine }
  | { type: "cost"; cost: ToolCost }
  | { type: "sim"; callId: string; turn: VoiceTurn }
  | { type: "error"; message: string };

/* ------------------------------------------------------------------ web → server */

export type ClientEvent =
  | { type: "hello"; sessionId?: string; clientId: string }
  | { type: "state"; messageId: string; state: OpenUIState; baseVersion: number }
  | { type: "action"; messageId: string; action: { type: string; params: Record<string, unknown>; humanFriendlyMessage: string; formState?: Record<string, unknown>; formName?: string } }
  | { type: "ask"; text: string }
  | { type: "scenario"; id: string }
  | { type: "sim:start" }
  | { type: "sim:key"; key: string }
  | { type: "sim:digits"; digits: string }
  | { type: "sim:speech"; text: string }
  | { type: "sim:idle" }
  | { type: "sim:end" };
