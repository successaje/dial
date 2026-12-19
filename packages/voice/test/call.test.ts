import { describe, expect, it } from "vitest";
import { tidy } from "../src/call.js";
import type { Segment } from "../src/types.js";

const think: Segment = { type: "earcon", name: "thinking" };
const say = (text: string): Segment => ({ type: "say", text }) as Segment;

describe("merging buffered call turns", () => {
  it("drops thinking tones that speech already followed", () => {
    expect(tidy([think, think, say("Your refill."), think, say("Ready."), think, think])).toEqual([
      say("Your refill."),
      say("Ready."),
      think,
    ]);
  });
});
