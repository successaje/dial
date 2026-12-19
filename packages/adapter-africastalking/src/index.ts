/**
 * Africa's Talking Voice adapter for Dial (Nigerian and Kenyan numbers).
 *
 * AT's voice XML is close to TwiML: <Say>, <Play url>, <GetDigits> with a
 * callbackUrl. It has no built-in speech-to-text, so speech input is a
 * <Record> whose recording URL the server transcribes (see apps/server).
 * Mid-call pushes are not supported by AT's API; web changes are spoken at
 * the caller's next keypress instead.
 */
import type { MergedTurn, Segment, TelephonyAdapter } from "@dial/voice";

export interface AfricasTalkingConfig {
  /** AT voices: "en-US-Standard-C", "en-GB-Standard-A", … */
  voice?: string;
  timeout?: number;
}

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

function segmentsToXml(segments: Segment[], baseUrl: string, cfg: AfricasTalkingConfig): string {
  const voice = cfg.voice ? ` voice="${esc(cfg.voice)}"` : "";
  const out: string[] = [];
  let buf: string[] = [];
  const flush = () => {
    if (buf.length) out.push(`<Say${voice}>${esc(buf.join(" "))}</Say>`);
    buf = [];
  };
  for (const s of segments) {
    if (s.type === "say") buf.push(s.text);
    else {
      flush();
      if (s.type === "tone") out.push(`<Play url="${esc(`${baseUrl}/audio/tone.wav?v=${s.values.join(",")}&ms=${s.durationMs}`)}"/>`);
      else if (s.type === "earcon") out.push(`<Play url="${esc(`${baseUrl}/audio/earcon/${s.name}.wav`)}"/>`);
    }
  }
  flush();
  return out.join("");
}

export function renderAtXml(turn: MergedTurn, ctx: { callId: string; baseUrl: string }, cfg: AfricasTalkingConfig = {}): string {
  const cb = esc(`${ctx.baseUrl}/africastalking/input?call=${encodeURIComponent(ctx.callId)}`);
  const body = segmentsToXml(turn.segments, ctx.baseUrl, cfg);
  const timeout = cfg.timeout ?? 10;
  let inner: string;
  switch (turn.listen.mode) {
    case "key":
      inner = `<GetDigits timeout="${timeout}" numDigits="1" callbackUrl="${cb}">${body}</GetDigits>`;
      break;
    case "digits":
      inner = `<GetDigits timeout="${timeout + 5}" finishOnKey="#" callbackUrl="${cb}&amp;kind=digits">${body}</GetDigits>`;
      break;
    case "speech":
      inner = `${body}<Record finishOnKey="#" maxLength="12" trimSilence="true" playBeep="true" callbackUrl="${cb}&amp;kind=speech"/>`;
      break;
    default:
      inner = `${body}<Redirect>${esc(`${ctx.baseUrl}/africastalking/input?call=${encodeURIComponent(ctx.callId)}&next=1`)}</Redirect>`;
  }
  return `<?xml version="1.0" encoding="UTF-8"?><Response>${inner}</Response>`;
}

export function africasTalkingAdapter(cfg: AfricasTalkingConfig = {}): TelephonyAdapter<Record<string, string>> {
  return {
    name: "africastalking",
    render: (turn, ctx) => renderAtXml(turn, ctx, cfg),
    input: (body) => ({
      digits: body.dtmfDigits || undefined,
      // Transcription happens server-side from body.recordingUrl.
      speech: undefined,
      ended: body.isActive === "0",
    }),
  };
}
