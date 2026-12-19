import { describe, expect, it } from "vitest";
import { isSettled, VoiceSession, messageSurface, type VoiceTurn } from "../src/index.js";
import { message, spoken } from "./helpers.js";

const FULL = `root = Stack([title, fee, btns])
title = CardHeader("Consultation fees")
fee = TextContent("A general consultation is " + price + ".")
price = "₦4,500"
btns = Buttons([Button("Book now", @ToAssistant("Book"), "primary"), Button("Call me back", @ToAssistant("Call back"))])
`;

/** Feed a program in small chunks, as a model stream would. */
async function stream(text: string, size: number) {
  const msg = message("", { streaming: true, id: "a1" });
  const turns: VoiceTurn[] = [];
  const session = new VoiceSession(messageSurface(() => msg, async () => {}), { announceGrammar: false });
  session.onTurn((t) => turns.push(t));
  await session.start();
  for (let i = size; i < text.length + size; i += size) {
    msg.setResponse(text.slice(0, i), i < text.length);
    await session.refresh();
  }
  msg.setResponse(text, false);
  await session.refresh();
  return turns;
}

describe("streaming", () => {
  it("knows when a statement is settled", () => {
    expect(isSettled(`root = Stack([a])\na = TextContent("hi " + b)\n`, "a")).toBe(false);
    expect(isSettled(`root = Stack([a])\na = TextContent("hi " + b)\nb = "x"\n`, "a")).toBe(true);
    // the last line is not complete until it ends
    expect(isSettled(`a = TextContent("hel`, "a")).toBe(false);
    // object keys are not references
    expect(isSettled(`a = Button("x", @Set($s, {confirmed: true}))\n`, "a")).toBe(true);
  });

  for (const size of [1, 3, 7, 16, 50]) {
    it(`never speaks a half-parsed string or number (chunks of ${size})`, async () => {
      const turns = await stream(FULL, size);
      const all = turns.map(spoken).join(" | ");
      // Every spoken fee sentence is the complete one.
      const fees = all.match(/A general consultation is[^|]*/g) ?? [];
      expect(fees.length).toBe(1);
      expect(fees[0]).toContain("A general consultation is four thousand five hundred naira.");
      expect(all).not.toMatch(/null|undefined/);
      // The title is spoken before the stream ends
      const titleTurn = turns.findIndex((t) => spoken(t).includes("Consultation fees"));
      const menuTurn = turns.findIndex((t) => spoken(t).includes("Press 1"));
      expect(titleTurn).toBeGreaterThan(-1);
      expect(menuTurn).toBeGreaterThan(titleTurn);
      // The menu is only announced once, complete, after streaming ends
      const menus = turns.filter((t) => spoken(t).includes("Press 1"));
      expect(menus.length).toBe(1);
      expect(spoken(menus[0])).toContain("Press 1 to book now. Press 2 to call me back.");
      // While streaming, the caller hears a thinking tone and is not asked for keys
      expect(turns.some((t) => t.listen.mode === "none" && t.segments.some((s) => s.type === "earcon" && s.name === "thinking"))).toBe(true);
    });
  }
});
