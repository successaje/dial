/**
 * Phone routes. Twilio (default) and Africa's Talking webhooks both run the
 * same flow: find the session, open a call, feed caller input to the
 * VoiceSession, answer with the provider's markup.
 */
import { createHmac } from "node:crypto";
import express, { type Request, type Response, type Router } from "express";
import { CallBuffer } from "@dial/voice";
import { hangupTwiml, placeCall, redirectCall, renderTwiml, validateSignature, type TwilioConfig } from "@dial/adapter-twilio";
import { renderAtXml } from "@dial/adapter-africastalking";
import { env, hasSoftphone, hasTwilio } from "./env.js";
import { sessionForCall, sessions, type Call, type SharedSession } from "./session.js";

const twilioCfg: TwilioConfig = {
  accountSid: env.twilio.accountSid,
  authToken: env.twilio.authToken,
  from: env.twilio.from,
  voice: env.twilio.voice,
  language: env.twilio.language,
};

interface Live {
  session: SharedSession;
  call: Call;
  buffer: CallBuffer;
  provider: "twilio" | "africastalking";
}

const live = new Map<string, Live>();

/**
 * A Twilio Voice SDK access token (a JWT signed with the API key secret) that
 * lets a browser place calls into our TwiML App, so the call runs through
 * Twilio and the same /twilio/voice webhook as a phone call.
 */
export function softphoneToken(identity: string, ttlSeconds = 3600): string {
  const { accountSid, apiKey, apiSecret, appSid } = env.twilio;
  const now = Math.floor(Date.now() / 1000);
  const b64 = (v: unknown) => Buffer.from(JSON.stringify(v)).toString("base64url");
  const header = b64({ typ: "JWT", alg: "HS256", cty: "twilio-fpa;v=1" });
  const payload = b64({
    jti: `${apiKey}-${now}`,
    iss: apiKey,
    sub: accountSid,
    iat: now,
    exp: now + ttlSeconds,
    grants: { identity, voice: { incoming: { allow: false }, outgoing: { application_sid: appSid } } },
  });
  const sig = createHmac("sha256", apiSecret!).update(`${header}.${payload}`).digest("base64url");
  return `${header}.${payload}.${sig}`;
}

const mask = (n?: string) => (n ? n.replace(/^(\+?\d{3,4})\d+(\d{3})$/, "$1•••$2") : "Unknown number");

function baseUrl(req: Request) {
  if (env.publicUrl) return env.publicUrl;
  const proto = (req.headers["x-forwarded-proto"] as string) ?? req.protocol;
  return `${proto}://${req.headers["x-forwarded-host"] ?? req.headers.host}`;
}

function twilioOk(req: Request): boolean {
  if (!env.twilio.validate || !env.twilio.authToken) return true;
  const url = `${baseUrl(req)}${req.originalUrl}`;
  return validateSignature(env.twilio.authToken, req.header("x-twilio-signature"), url, req.body ?? {});
}

function sendXml(res: Response, xml: string) {
  res.type("text/xml").send(xml);
}

function startLive(session: SharedSession, label: string, direction: "inbound" | "outbound", provider: Live["provider"], providerCallId?: string): Live {
  const call = session.openCall(provider, label, direction);
  call.providerCallId = providerCallId;
  const buffer = new CallBuffer(call.voice, () => {
    // Something was said while the caller waited (a web click): interrupt and fetch it.
    if (provider === "twilio" && call.providerCallId && hasTwilio()) {
      const url = `${env.publicUrl}/twilio/next?call=${call.view.id}`;
      redirectCall(twilioCfg, call.providerCallId, url).catch((e) => console.warn("[twilio] push failed:", e.message));
    }
  });
  const l: Live = { session, call, buffer, provider };
  live.set(call.view.id, l);
  return l;
}

export function telephonyRouter(): Router {
  const r = express.Router();
  r.use(express.urlencoded({ extended: false }));

  /* ---------------------------------------------------------- Twilio */

  // Incoming (or answered outbound) call.
  r.post("/twilio/voice", async (req, res) => {
    if (!twilioOk(req)) return res.status(403).send("bad signature");
    const session = sessionForCall(String(req.query.session ?? req.body.session ?? ""));
    const outbound = req.query.outbound === "1";
    const from = String(req.body.From ?? "");
    const label = from.startsWith("client:") ? "Browser softphone" : mask(outbound ? req.body.To : from);
    const l = startLive(session, label, outbound ? "outbound" : "inbound", "twilio", req.body.CallSid);
    const turn = await l.buffer.handle((s) => s.start());
    sendXml(res, renderTwiml(turn, { callId: l.call.view.id, baseUrl: baseUrl(req) }, twilioCfg));
  });

  // Caller input: Digits (one key or a #-terminated run) or SpeechResult.
  r.post("/twilio/gather", async (req, res) => {
    if (!twilioOk(req)) return res.status(403).send("bad signature");
    const l = live.get(String(req.query.call));
    if (!l) return sendXml(res, `<?xml version="1.0" encoding="UTF-8"?><Response><Say>This call has ended.</Say><Hangup/></Response>`);
    const kind = String(req.query.kind ?? "key");
    const digits: string | undefined = req.body.Digits || undefined;
    const speech: string | undefined = req.body.SpeechResult;
    const turn = await l.buffer.handle(async () => {
      if (kind === "speech" && speech !== undefined) await l.session.input(l.call, { speech });
      else if (kind === "digits" && digits !== undefined) await l.session.input(l.call, { digits });
      else if (digits) await l.session.input(l.call, { key: digits[0] });
      else if (kind === "speech") await l.session.input(l.call, { speech: "" });
    });
    sendXml(res, renderTwiml(turn, { callId: l.call.view.id, baseUrl: baseUrl(req) }, twilioCfg));
  });

  // Fetch whatever is queued (streaming answers, pushed web changes, timeouts).
  r.post("/twilio/next", async (req, res) => {
    if (!twilioOk(req)) return res.status(403).send("bad signature");
    const l = live.get(String(req.query.call));
    if (!l) return sendXml(res, `<?xml version="1.0" encoding="UTF-8"?><Response><Hangup/></Response>`);
    const idle = req.query.idle === "1" && !l.buffer.pending;
    if (idle && l.call.idle >= 2) {
      const turn = await l.buffer.handle((s) => s.goodbye("I haven't heard anything, so I'll hang up. Call back any time. Goodbye."));
      return sendXml(res, hangupTwiml(turn, baseUrl(req), twilioCfg));
    }
    const turn = await l.buffer.handle(idle ? () => l.session.input(l.call, { idle: true }) : undefined);
    if (!turn.segments.length && turn.listen.mode !== "none") {
      // Nothing new: keep listening without repeating the whole menu.
      turn.segments = [{ type: "pause", ms: 1000 }];
    }
    sendXml(res, renderTwiml(turn, { callId: l.call.view.id, baseUrl: baseUrl(req) }, twilioCfg));
  });

  r.post("/twilio/status", (req, res) => {
    for (const [id, l] of live) {
      if (l.call.providerCallId === req.body.CallSid && ["completed", "failed", "busy", "no-answer", "canceled"].includes(req.body.CallStatus)) {
        l.session.endCall(id);
        live.delete(id);
      }
    }
    res.sendStatus(204);
  });

  /* ---------------------------------------------------------- Africa's Talking */

  r.post("/africastalking/voice", async (req, res) => {
    const callId = String(req.body.sessionId ?? "");
    if (req.body.isActive === "0") {
      for (const [id, l] of live) if (l.call.providerCallId === callId) (l.session.endCall(id), live.delete(id));
      return res.sendStatus(200);
    }
    const session = sessionForCall();
    const l = startLive(session, mask(req.body.callerNumber), req.body.direction === "Outbound" ? "outbound" : "inbound", "africastalking", callId);
    const turn = await l.buffer.handle((s) => s.start());
    sendXml(res, renderAtXml(turn, { callId: l.call.view.id, baseUrl: baseUrl(req) }, { voice: env.africasTalking.voice }));
  });

  r.post("/africastalking/input", async (req, res) => {
    const l = live.get(String(req.query.call));
    if (!l) return sendXml(res, `<?xml version="1.0" encoding="UTF-8"?><Response><Reject/></Response>`);
    const kind = String(req.query.kind ?? "key");
    const digits: string | undefined = req.body.dtmfDigits || undefined;
    const turn = await l.buffer.handle(async () => {
      if (kind === "speech") await l.session.input(l.call, { speech: "" }); // AT has no speech-to-text
      else if (kind === "digits" && digits) await l.session.input(l.call, { digits });
      else if (digits) await l.session.input(l.call, { key: digits[0] });
      else if (req.query.next !== "1") await l.session.input(l.call, { idle: true });
    });
    sendXml(res, renderAtXml(turn, { callId: l.call.view.id, baseUrl: baseUrl(req) }, { voice: env.africasTalking.voice }));
  });

  /* ---------------------------------------------------------- softphone */

  r.get("/api/twilio/token", (req, res) => {
    if (!hasSoftphone()) return res.status(400).json({ error: "The softphone needs TWILIO_API_KEY, TWILIO_API_SECRET and TWILIO_TWIML_APP_SID." });
    const session = sessions.get(String(req.query.session ?? ""));
    if (!session) return res.status(404).json({ error: "No such session" });
    const identity = `dial-${session.id}-${Math.random().toString(36).slice(2, 7)}`;
    res.json({ token: softphoneToken(identity), identity });
  });

  /* ---------------------------------------------------------- outbound */

  r.post("/api/sessions/:id/call", express.json(), async (req, res) => {
    const session = sessions.get(req.params.id);
    if (!session) return res.status(404).json({ error: "No such session" });
    if (!hasTwilio() || !env.twilio.from) return res.status(400).json({ error: "Outbound calls need TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN and TWILIO_FROM." });
    if (!env.publicUrl) return res.status(400).json({ error: "Outbound calls need PUBLIC_URL (a tunnel Twilio can reach)." });
    const to = String(req.body?.to ?? "").replace(/[^\d+]/g, "");
    if (!/^\+\d{8,15}$/.test(to)) return res.status(400).json({ error: "Use an E.164 number, like +2348012345678." });
    try {
      const r = await placeCall(twilioCfg, to, `${env.publicUrl}/twilio/voice?session=${session.id}&outbound=1`, `${env.publicUrl}/twilio/status`);
      res.json({ ok: true, sid: r.sid });
    } catch (e) {
      res.status(502).json({ error: (e as Error).message });
    }
  });

  return r;
}
