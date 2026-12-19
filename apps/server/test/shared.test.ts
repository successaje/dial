import { describe, expect, it } from "vitest";
import { SharedSession, type Client } from "../src/session.js";
import type { ServerEvent } from "../src/protocol.js";
import type { VoiceTurn } from "@dial/voice";

const said = (turns: VoiceTurn[]) => turns.flatMap((t) => t.segments).flatMap((s) => (s.type === "say" ? [s.text] : [])).join(" ");
const tick = () => new Promise((r) => setTimeout(r, 30));

function setup() {
  const session = new SharedSession("clinic");
  const events: ServerEvent[] = [];
  const web: Client = { id: "web1", send: (e) => events.push(e) };
  session.clients.add(web);
  const call = session.openCall("twilio", "+234 ••• 4567", "inbound");
  const turns: VoiceTurn[] = [];
  call.voice.onTurn((t) => turns.push(t));
  return { session, events, web, call, turns };
}

describe("one $state between the call and the screen", () => {
  it("a keypress on the call ticks the checkbox on the screen", async () => {
    const { session, events, call, turns } = setup();
    await call.voice.start();
    await session.input(call, { key: "1" });
    await tick();
    const state = events.filter((e) => e.type === "state").at(-1);
    expect(state).toMatchObject({ type: "state", by: "caller" });
    expect(JSON.stringify(state)).toContain('"confirmed":true');
    expect(said(turns)).toMatch(/confirmed/i);
  });

  it("a click on the screen is announced on the call", async () => {
    const { session, call, web, turns } = setup();
    await call.voice.start();
    turns.length = 0;
    const msg = session.focused();
    const state = { ...msg.view.state, $status: { confirmed: false, reminder: true } };
    session.onWebState(web, msg.view.id, state);
    await tick();
    expect(said(turns)).toContain("The clinic made a change.");
    expect(said(turns)).toMatch(/reminder/i);
  });

  it("asking without a model key answers offline instead of hanging", async () => {
    const { session, call, turns } = setup();
    await call.voice.start();
    await session.input(call, { key: "9" });
    await session.input(call, { speech: "How much is it?" });
    for (let i = 0; i < 20 && !said(turns).includes("Assistant not connected"); i++) await tick();
    expect(said(turns)).toContain("Assistant not connected");
  });
});
