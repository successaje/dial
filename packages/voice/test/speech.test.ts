import { describe, expect, it } from "vitest";
import { integerToWords, speakMoney, stripMarkdown, toSpeech } from "../src/index.js";

describe("speech normalisation", () => {
  it("reads integers in words", () => {
    expect(integerToWords(0)).toBe("zero");
    expect(integerToWords(21)).toBe("twenty-one");
    expect(integerToWords(4500)).toBe("four thousand five hundred");
    expect(integerToWords(1_250_000)).toBe("one million two hundred fifty thousand");
  });

  it("reads naira the way a person says it", () => {
    expect(toSpeech("Fee is ₦4,500.")).toBe("Fee is four thousand five hundred naira.");
    expect(toSpeech("₦1")).toBe("one naira");
    expect(toSpeech("NGN 20,000")).toBe("twenty thousand naira");
    expect(toSpeech("2,000 NGN")).toBe("two thousand naira");
  });

  it("reads other currencies, cents and suffixes", () => {
    expect(toSpeech("$12.50")).toBe("twelve dollars and fifty cents");
    expect(toSpeech("£1.01")).toBe("one pound and one penny");
    expect(toSpeech("₦2.5m")).toBe("two million five hundred thousand naira");
    expect(speakMoney("0.004", "$")).toBe("zero point zero zero four dollars");
  });

  it("strips markdown but keeps the words", () => {
    expect(stripMarkdown("**Bold** and _em_ and [a link](https://x.y)")).toBe("Bold and em and a link");
    expect(toSpeech("## Heading\n- one\n- two")).toBe("Heading. one two");
    expect(toSpeech("Up 8% this week")).toBe("Up 8 percent this week");
  });

  it("reads units and weekday abbreviations", () => {
    expect(toSpeech("High °C")).toBe("High");
    expect(toSpeech("Sat: 32°C")).toBe("Saturday: 32 degrees");
    expect(toSpeech("Chance of rain %")).toBe("Chance of rain percent");
    expect(toSpeech("Amoxicillin 500mg, 2 km away")).toBe("Amoxicillin 500 milligrams, 2 kilometres away");
  });

  it("never speaks code", () => {
    expect(toSpeech("Run this:\n```js\nrm -rf /\n```")).toBe("Run this: (code shown on screen)");
  });
});
