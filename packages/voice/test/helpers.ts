import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { openuiLibrary } from "@openuidev/react-ui/genui-lib";
import { OpenUIMessage, VoiceSession, messageSurface, type VoiceTurn, type OpenUIState } from "../src/index.js";

export const fixture = (name: string) => readFileSync(fileURLToPath(new URL(`./fixtures/${name}`, import.meta.url)), "utf8");

export function message(program: string, opts: { state?: OpenUIState; streaming?: boolean; onStateChange?: (s: OpenUIState) => void; id?: string } = {}) {
  return new OpenUIMessage({ id: opts.id ?? "m1", library: openuiLibrary, response: program, streaming: opts.streaming, state: opts.state, onStateChange: opts.onStateChange });
}

/** A call wired to one message, recording every turn. */
export function call(program: string, opts: { onStateChange?: (s: OpenUIState) => void; ask?: (q: string) => Promise<void>; announceGrammar?: boolean } = {}) {
  const msg = message(program, { onStateChange: opts.onStateChange });
  let focused = msg;
  const session = new VoiceSession(
    messageSurface(() => focused, opts.ask ?? (async () => {})),
    { remoteName: "The clinic", announceGrammar: opts.announceGrammar ?? false },
  );
  const turns: VoiceTurn[] = [];
  session.onTurn((t) => turns.push(t));
  const said = () => turns.map(spoken).join(" | ");
  const lastSaid = () => spoken(turns[turns.length - 1]);
  return { msg, session, turns, said, lastSaid, focus: (m: OpenUIMessage) => (focused = m) };
}

export function spoken(t: VoiceTurn | undefined): string {
  if (!t) return "";
  return t.segments
    .map((s) => (s.type === "say" ? s.text : s.type === "tone" ? `<tone ${s.values.length}>` : s.type === "earcon" ? `<${s.name}>` : ""))
    .filter(Boolean)
    .join(" ");
}
