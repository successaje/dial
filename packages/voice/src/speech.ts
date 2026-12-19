/**
 * Text → speakable text.
 *
 * Phone callers can't scroll back, and text-to-speech engines read symbols
 * badly ("₦" is silence on most engines). Everything Dial speaks passes
 * through `toSpeech`: markdown is stripped, currency and large numbers are
 * read out in words, and whitespace is collapsed.
 */

const ONES = [
  "zero", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine",
  "ten", "eleven", "twelve", "thirteen", "fourteen", "fifteen", "sixteen",
  "seventeen", "eighteen", "nineteen",
];
const TENS = ["", "", "twenty", "thirty", "forty", "fifty", "sixty", "seventy", "eighty", "ninety"];
const SCALES: Array<[number, string]> = [
  [1e12, "trillion"],
  [1e9, "billion"],
  [1e6, "million"],
  [1e3, "thousand"],
];

function underThousand(n: number): string {
  const parts: string[] = [];
  if (n >= 100) {
    parts.push(`${ONES[Math.floor(n / 100)]} hundred`);
    n %= 100;
  }
  if (n >= 20) {
    const t = TENS[Math.floor(n / 10)];
    parts.push(n % 10 ? `${t}-${ONES[n % 10]}` : t);
  } else if (n > 0 || parts.length === 0) {
    parts.push(ONES[n]);
  }
  return parts.join(" ");
}

/** 4500 → "four thousand five hundred". Integers only; negative numbers get "minus". */
export function integerToWords(input: number): string {
  if (!Number.isFinite(input)) return String(input);
  let n = Math.round(Math.abs(input));
  if (n === 0) return "zero";
  const parts: string[] = [];
  for (const [value, name] of SCALES) {
    if (n >= value) {
      parts.push(`${underThousand(Math.floor(n / value))} ${name}`);
      n %= value;
    }
  }
  if (n > 0) parts.push(underThousand(n));
  return (input < 0 ? "minus " : "") + parts.join(" ");
}

/** 12.5 → "twelve point five". */
export function numberToWords(n: number): string {
  if (Number.isInteger(n)) return integerToWords(n);
  const [int, frac = ""] = Math.abs(n).toString().split(".");
  const head = (n < 0 ? "minus " : "") + integerToWords(Number(int));
  return `${head} point ${frac.split("").map((d) => ONES[Number(d)]).join(" ")}`;
}

interface Currency {
  major: [string, string];
  minor?: [string, string];
}

const CURRENCIES: Record<string, Currency> = {
  "₦": { major: ["naira", "naira"], minor: ["kobo", "kobo"] },
  NGN: { major: ["naira", "naira"], minor: ["kobo", "kobo"] },
  $: { major: ["dollar", "dollars"], minor: ["cent", "cents"] },
  USD: { major: ["dollar", "dollars"], minor: ["cent", "cents"] },
  "£": { major: ["pound", "pounds"], minor: ["penny", "pence"] },
  GBP: { major: ["pound", "pounds"], minor: ["penny", "pence"] },
  "€": { major: ["euro", "euros"], minor: ["cent", "cents"] },
  EUR: { major: ["euro", "euros"], minor: ["cent", "cents"] },
  KSh: { major: ["shilling", "shillings"], minor: ["cent", "cents"] },
  KES: { major: ["shilling", "shillings"], minor: ["cent", "cents"] },
  "GH₵": { major: ["cedi", "cedis"], minor: ["pesewa", "pesewas"] },
  "₵": { major: ["cedi", "cedis"], minor: ["pesewa", "pesewas"] },
};

const SUFFIX: Record<string, number> = { k: 1e3, K: 1e3, m: 1e6, M: 1e6, bn: 1e9, b: 1e9, B: 1e9 };

/** "4,500" + "₦" → "four thousand five hundred naira". */
export function speakMoney(amount: string, symbol: string, suffix = ""): string {
  const cur = CURRENCIES[symbol];
  const value = Number(amount.replace(/,/g, "")) * (SUFFIX[suffix] ?? 1);
  if (!cur || !Number.isFinite(value)) return `${symbol}${amount}${suffix}`;
  const major = Math.floor(value);
  const minor = Math.round((value - major) * 100);
  let out = `${integerToWords(major)} ${major === 1 ? cur.major[0] : cur.major[1]}`;
  if (minor > 0 && cur.minor) {
    // Tiny amounts (API costs like $0.004) read better as a decimal.
    if (major === 0 && value < 0.01) return `${numberToWords(value)} ${cur.major[1]}`;
    out += ` and ${integerToWords(minor)} ${minor === 1 ? cur.minor[0] : cur.minor[1]}`;
  } else if (major === 0 && value > 0 && value < 0.01) {
    return `${numberToWords(value)} ${cur.major[1]}`;
  }
  return out;
}

const MONEY_SYMBOL = /(GH₵|KSh|₦|\$|£|€|₵)\s?(\d[\d,]*(?:\.\d+)?)(bn|[kKmMbB])?\b/g;
const MONEY_CODE = /\b(NGN|USD|GBP|EUR|KES)\s?(\d[\d,]*(?:\.\d+)?)(bn|[kKmMbB])?\b/g;
const MONEY_TRAILING_CODE = /\b(\d[\d,]*(?:\.\d+)?)\s?(NGN|USD|GBP|EUR|KES)\b/g;

/** Remove markdown syntax but keep the words. */
export function stripMarkdown(md: string): string {
  return (
    md
      // code fences: say nothing of the code itself
      .replace(/```[\s\S]*?```/g, " (code shown on screen) ")
      .replace(/`([^`]+)`/g, "$1")
      // images and links
      .replace(/!\[([^\]]*)\]\([^)]*\)/g, "$1")
      .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
      // headings, blockquotes, list bullets
      .replace(/^\s{0,3}#{1,6}\s+(.*)$/gm, "$1.")
      .replace(/^\s{0,3}>\s?/gm, "")
      .replace(/^\s*[-*+]\s+/gm, "")
      .replace(/^\s*(\d+)\.\s+/gm, "$1, ")
      // tables: turn pipes into commas, drop separator rows
      .replace(/^\s*\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)*\|?\s*$/gm, "")
      .replace(/\s*\|\s*/g, ", ")
      // emphasis
      .replace(/(\*\*|__)(.+?)\1/g, "$2")
      .replace(/(\*|_)(.+?)\1/g, "$2")
      .replace(/~~(.+?)~~/g, "$1")
      // horizontal rules
      .replace(/^\s*([-*_]\s*){3,}$/gm, "")
  );
}

/** Make a sentence end in punctuation so engines pause naturally between items. */
export function sentence(text: string): string {
  const t = text.trim();
  if (!t) return "";
  return /[.!?:;…]$/.test(t) ? t : `${t}.`;
}

/**
 * Turn display text into something a TTS engine will read correctly.
 * Never adds facts: it only rewrites how existing characters are said.
 */
export function toSpeech(text: string): string {
  if (!text) return "";
  let t = stripMarkdown(String(text));
  t = t.replace(MONEY_SYMBOL, (_m, sym: string, amt: string, suf?: string) => speakMoney(amt, sym, suf));
  t = t.replace(MONEY_CODE, (_m, code: string, amt: string, suf?: string) => speakMoney(amt, code, suf));
  t = t.replace(MONEY_TRAILING_CODE, (_m, amt: string, code: string) => speakMoney(amt, code));
  t = t
    .replace(/(\d)\s?°\s?C\b/g, "$1 degrees")
    .replace(/(\d)\s?°\s?F\b/g, "$1 degrees Fahrenheit")
    .replace(/\s*°\s?[CF]\b/g, "")
    .replace(/\b(Mon|Tue|Tues|Wed|Thu|Thur|Thurs|Fri|Sat|Sun)\b\.?/g, (d) => WEEKDAYS[d.replace(".", "")] ?? d)
    .replace(/(\d)\s?mg\b/gi, "$1 milligrams")
    .replace(/(\d)\s?ml\b/gi, "$1 millilitres")
    .replace(/(\d)\s?kg\b/gi, "$1 kilograms")
    .replace(/(\d)\s?km\b/gi, "$1 kilometres")
    .replace(/(\d)\s?%/g, "$1 percent")
    .replace(/\s%/g, " percent")
    .replace(/\s*&\s*/g, " and ")
    .replace(/\s*→\s*/g, " to ")
    .replace(/(\d)\s?[–-]\s?(\d)/g, "$1 to $2")
    .replace(/\be\.g\./gi, "for example")
    .replace(/\bi\.e\./gi, "that is")
    .replace(/\bvs\.?\b/gi, "versus")
    .replace(/[•·]/g, ",")
    .replace(/\s+([,.!?;:])/g, "$1")
    .replace(/([,.;:])(?=[^\s\d])/g, "$1 ")
    .replace(/,\s*,+/g, ",")
    .replace(/\s+/g, " ")
    .trim();
  return t;
}

const WEEKDAYS: Record<string, string> = {
  Mon: "Monday",
  Tue: "Tuesday",
  Tues: "Tuesday",
  Wed: "Wednesday",
  Thu: "Thursday",
  Thur: "Thursday",
  Thurs: "Thursday",
  Fri: "Friday",
  Sat: "Saturday",
  Sun: "Sunday",
};

/** Join list items the way a person says them: "a, b and c". */
export function spokenList(items: string[], conj = "and"): string {
  const xs = items.map((s) => s.trim()).filter(Boolean);
  if (xs.length <= 1) return xs[0] ?? "";
  return `${xs.slice(0, -1).join(", ")} ${conj} ${xs[xs.length - 1]}`;
}

/** "1" → "one" for small ordinal words used in prompts. */
export function ordinal(n: number): string {
  const map = ["zeroth", "first", "second", "third", "fourth", "fifth", "sixth", "seventh", "eighth", "ninth", "tenth"];
  return map[n] ?? `number ${n}`;
}
