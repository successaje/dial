import { describe, expect, it } from "vitest";
import { createHmac } from "node:crypto";
import { renderTwiml, validateSignature } from "../src/index.js";

const ctx = { callId: "c1", baseUrl: "https://dial.example" };

describe("TwiML", () => {
  it("puts speech inside a one-key Gather so any key barges in", () => {
    const x = renderTwiml({ segments: [{ type: "say", text: "Press 1 to confirm." }], listen: { mode: "key" }, mode: "root" }, ctx);
    expect(x).toContain('<Gather input="dtmf" numDigits="1"');
    expect(x).toMatch(/<Gather[^>]*><Say[^>]*>Press 1 to confirm\.<\/Say><\/Gather>/);
    expect(x).toContain("https://dial.example/twilio/next?call=c1&amp;idle=1");
  });

  it("collects digits until hash and speech with speech-to-text", () => {
    expect(renderTwiml({ segments: [], listen: { mode: "digits", finishOnKey: "#" }, mode: "text" }, ctx)).toContain('finishOnKey="#"');
    expect(renderTwiml({ segments: [], listen: { mode: "speech" }, mode: "assistant" }, ctx)).toContain('input="speech dtmf"');
  });

  it("plays chart tones and earcons, and keeps streaming with a redirect", () => {
    const x = renderTwiml({ segments: [{ type: "say", text: "Rising." }, { type: "tone", values: [1, 2, 3], durationMs: 900 }, { type: "earcon", name: "thinking" }], listen: { mode: "none" }, mode: "root" }, ctx);
    expect(x).toContain("<Play>https://dial.example/audio/tone.wav?v=1,2,3&amp;ms=900</Play>");
    expect(x).toContain("<Play>https://dial.example/audio/earcon/thinking.wav</Play>");
    expect(x).toContain('<Redirect method="POST">https://dial.example/twilio/next?call=c1</Redirect>');
  });

  it("escapes text", () => {
    expect(renderTwiml({ segments: [{ type: "say", text: "A & B <c>" }], listen: { mode: "key" }, mode: "root" }, ctx)).toContain("A &amp; B &lt;c&gt;");
  });

  it("validates Twilio signatures", () => {
    const params = { CallSid: "CA1", Digits: "1" };
    const url = "https://dial.example/twilio/gather?call=c1";
    const sig = createHmac("sha1", "tok").update(url + "CallSidCA1Digits1").digest("base64");
    expect(validateSignature("tok", sig, url, params)).toBe(true);
    expect(validateSignature("tok", sig, url, { ...params, Digits: "2" })).toBe(false);
  });
});
