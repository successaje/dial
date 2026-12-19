/** All configuration, from environment variables (see .env.example). */
// Empty values (KEY= in .env) count as unset.
const e: Record<string, string | undefined> = Object.fromEntries(
  Object.entries(process.env).filter(([, v]) => v !== undefined && v.trim() !== ""),
);

export const env = {
  port: Number(e.PORT ?? 8787),
  /** Public https URL that Twilio can reach (ngrok, cloudflared, a deploy). */
  publicUrl: (e.PUBLIC_URL ?? "").replace(/\/$/, ""),
  webOrigin: e.WEB_ORIGIN ?? "http://localhost:5173",

  model: {
    baseURL: e.DIAL_MODEL_BASE_URL ?? (e.THESYS_API_KEY ? "https://api.thesys.dev/v1" : e.NEBIUS_API_KEY ? "https://api.studio.nebius.com/v1" : undefined),
    apiKey: e.DIAL_MODEL_API_KEY ?? e.THESYS_API_KEY ?? e.NEBIUS_API_KEY ?? e.OPENAI_API_KEY,
    model: e.DIAL_MODEL ?? (e.THESYS_API_KEY ? "c1/openai/gpt-5/v-20251230" : e.NEBIUS_API_KEY ? "meta-llama/Llama-3.3-70B-Instruct" : "gpt-4.1-mini"),
  },

  twilio: {
    accountSid: e.TWILIO_ACCOUNT_SID,
    authToken: e.TWILIO_AUTH_TOKEN,
    from: e.TWILIO_FROM,
    /** Browser softphone (Twilio Voice SDK): an API key and a TwiML App whose Voice URL is /twilio/voice. */
    apiKey: e.TWILIO_API_KEY,
    apiSecret: e.TWILIO_API_SECRET,
    appSid: e.TWILIO_TWIML_APP_SID,
    voice: e.TWILIO_VOICE ?? "Polly.Joanna-Neural",
    language: e.TWILIO_SPEECH_LANGUAGE ?? "en-US",
    /** Set to "false" to skip X-Twilio-Signature checks during local tunnels. */
    validate: (e.TWILIO_VALIDATE ?? "true") !== "false",
  },

  africasTalking: {
    number: e.AT_NUMBER,
    voice: e.AT_VOICE,
  },

  monid: {
    apiKey: e.MONID_API_KEY,
    maxCostUsd: Number(e.MONID_MAX_COST ?? 0.02),
  },
};

export const hasModel = () => !!env.model.apiKey;
export const hasTwilio = () => !!(env.twilio.accountSid && env.twilio.authToken);
export const hasSoftphone = () => !!(env.twilio.accountSid && env.twilio.apiKey && env.twilio.apiSecret && env.twilio.appSid);
