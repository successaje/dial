/**
 * Twilio Programmable Voice adapter for Dial.
 *
 * Uses TwiML <Gather> loops: speech goes inside <Gather> so any key barges in,
 * DTMF and speech-to-text come back as webhooks, and a web click mid-wait is
 * pushed with Twilio's "update a call in progress" REST API.
 * No Twilio SDK needed: TwiML is a few tags and the REST calls are two fetches.
 */
import { createHmac, timingSafeEqual } from "node:crypto";
import type { MergedTurn, Segment, TelephonyAdapter } from "@dial/voice";

export interface TwilioConfig {
  accountSid?: string;
  authToken?: string;
  /** Your Twilio number, E.164. */
  from?: string;
  /** Polly voices sound far better than the default. */
  voice?: string;
  /** Speech-to-text language for <Gather input="speech">. */
  language?: string;
  /** Seconds to wait for a key before the idle prompt. */
  timeout?: number;
}

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&apos;");

export function segmentsToTwiml(segments: Segment[], baseUrl: string, cfg: TwilioConfig): string {
  const voice = cfg.voice ?? "Polly.Joanna-Neural";
  const lang = cfg.language ?? "en-US";
  const out: string[] = [];
  let sayBuf: string[] = [];
  const flushSay = () => {
    if (sayBuf.length) out.push(`<Say voice="${esc(voice)}" language="${esc(lang)}">${esc(sayBuf.join(" "))}</Say>`);
    sayBuf = [];
  };
  for (const s of segments) {
    if (s.type === "say") sayBuf.push(s.text);
    else {
      flushSay();
      if (s.type === "tone") out.push(`<Play>${esc(`${baseUrl}/audio/tone.wav?v=${s.values.map((v) => +v.toFixed(3)).join(",")}&ms=${s.durationMs}`)}</Play>`);
      else if (s.type === "earcon") out.push(`<Play>${esc(`${baseUrl}/audio/earcon/${s.name}.wav`)}</Play>`);
      else if (s.type === "pause") out.push(`<Pause length="${Math.max(1, Math.round(s.ms / 1000))}"/>`);
    }
  }
  flushSay();
  return out.join("");
}

/** A merged VoiceTurn → a complete TwiML document. */
export function renderTwiml(turn: MergedTurn, ctx: { callId: string; baseUrl: string }, cfg: TwilioConfig = {}): string {
  const { callId, baseUrl } = ctx;
  const body = segmentsToTwiml(turn.segments, baseUrl, cfg);
  const q = `call=${encodeURIComponent(callId)}`;
  const gatherUrl = esc(`${baseUrl}/twilio/gather?${q}`);
  const nextUrl = esc(`${baseUrl}/twilio/next?${q}`);
  const idleUrl = esc(`${baseUrl}/twilio/next?${q}&idle=1`);
  const timeout = cfg.timeout ?? 8;
  const lang = esc(cfg.language ?? "en-US");
  let inner: string;
  switch (turn.listen.mode) {
    case "key":
      inner = `<Gather input="dtmf" numDigits="1" timeout="${timeout}" action="${gatherUrl}" method="POST">${body}</Gather><Redirect method="POST">${idleUrl}</Redirect>`;
      break;
    case "digits":
      inner = `<Gather input="dtmf" finishOnKey="#" timeout="${timeout + 4}" action="${gatherUrl}&amp;kind=digits" method="POST">${body}</Gather><Redirect method="POST">${idleUrl}</Redirect>`;
      break;
    case "speech":
      // dtmf too, so star still goes back; a short beep marks "speak now".
      inner = `<Gather input="speech dtmf" numDigits="1" speechTimeout="auto" language="${lang}" timeout="${timeout}" action="${gatherUrl}&amp;kind=speech" method="POST">${body}<Play>${esc(`${baseUrl}/audio/earcon/ok.wav`)}</Play></Gather><Redirect method="POST">${idleUrl}</Redirect>`;
      break;
    default:
      // Streaming or thinking: say what we have, then come straight back for more.
      inner = `${body || `<Play>${esc(`${baseUrl}/audio/earcon/thinking.wav`)}</Play>`}<Redirect method="POST">${nextUrl}</Redirect>`;
  }
  return `<?xml version="1.0" encoding="UTF-8"?><Response>${inner}</Response>`;
}

export function hangupTwiml(turn: MergedTurn, baseUrl: string, cfg: TwilioConfig = {}): string {
  return `<?xml version="1.0" encoding="UTF-8"?><Response>${segmentsToTwiml(turn.segments, baseUrl, cfg)}<Hangup/></Response>`;
}

/* ---------------------------------------------------------------- REST */

function auth(cfg: TwilioConfig) {
  if (!cfg.accountSid || !cfg.authToken) throw new Error("TWILIO_ACCOUNT_SID and TWILIO_AUTH_TOKEN are required for REST calls");
  return "Basic " + Buffer.from(`${cfg.accountSid}:${cfg.authToken}`).toString("base64");
}

async function post(cfg: TwilioConfig, path: string, form: Record<string, string>) {
  const res = await fetch(`https://api.twilio.com/2010-04-01/Accounts/${cfg.accountSid}${path}`, {
    method: "POST",
    headers: { Authorization: auth(cfg), "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams(form),
  });
  const json = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  if (!res.ok) throw new Error(`Twilio ${res.status}: ${String(json.message ?? res.statusText)}`);
  return json;
}

/** Interrupt a live call and make it fetch new TwiML from `url`. */
export function redirectCall(cfg: TwilioConfig, providerCallId: string, url: string) {
  return post(cfg, `/Calls/${providerCallId}.json`, { Url: url, Method: "POST" });
}

/** Place an outbound call that runs Dial when answered. */
export function placeCall(cfg: TwilioConfig, to: string, url: string, statusCallback?: string) {
  if (!cfg.from) throw new Error("TWILIO_FROM (your Twilio number) is required for outbound calls");
  const form: Record<string, string> = { To: to, From: cfg.from, Url: url, Method: "POST" };
  if (statusCallback) Object.assign(form, { StatusCallback: statusCallback, StatusCallbackEvent: "completed" });
  return post(cfg, "/Calls.json", form) as Promise<{ sid?: string }>;
}

/** Validate X-Twilio-Signature (HMAC-SHA1 of URL + sorted POST params). */
export function validateSignature(authToken: string, signature: string | undefined, url: string, params: Record<string, string>): boolean {
  if (!signature) return false;
  const data = Object.keys(params)
    .sort()
    .reduce((acc, k) => acc + k + params[k], url);
  const expected = createHmac("sha1", authToken).update(Buffer.from(data, "utf-8")).digest("base64");
  const a = Buffer.from(expected);
  const b = Buffer.from(signature);
  return a.length === b.length && timingSafeEqual(a, b);
}

/* ---------------------------------------------------------------- adapter */

export function twilioAdapter(cfg: TwilioConfig): TelephonyAdapter<Record<string, string>> {
  return {
    name: "twilio",
    render: (turn, ctx) => renderTwiml(turn, ctx, cfg),
    push: async (_callId, providerCallId, url) => {
      await redirectCall(cfg, providerCallId, url);
    },
    input: (body) => ({
      digits: body.Digits || undefined,
      speech: body.SpeechResult ?? undefined,
      ended: body.CallStatus === "completed",
    }),
  };
}
