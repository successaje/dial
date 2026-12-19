import { describe, expect, it } from "vitest";
import { renderAtXml } from "../src/index.js";

const ctx = { callId: "c1", baseUrl: "https://dial.example" };

describe("Africa's Talking XML", () => {
  it("wraps speech in GetDigits so a key interrupts it", () => {
    const x = renderAtXml({ segments: [{ type: "say", text: "Press 1 to confirm." }], listen: { mode: "key" }, mode: "root" }, ctx);
    expect(x).toContain("<GetDigits");
    expect(x).toMatch(/<GetDigits[^>]*>[\s\S]*Press 1 to confirm\.[\s\S]*<\/GetDigits>/);
  });

  it("plays chart tones as audio files", () => {
    const x = renderAtXml({ segments: [{ type: "tone", values: [1, 2, 3], durationMs: 900 }], listen: { mode: "key" }, mode: "root" }, ctx);
    expect(x).toContain('url="https://dial.example/audio/tone.wav?v=1,2,3&amp;ms=900"');
  });

  it("records speech, since AT has no speech-to-text", () => {
    expect(renderAtXml({ segments: [], listen: { mode: "speech" }, mode: "assistant" }, ctx)).toContain("<Record");
  });
});
