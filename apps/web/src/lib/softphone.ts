/**
 * A real phone call from the browser: Twilio's Voice SDK connects the laptop
 * mic and speaker to our TwiML App, so the call runs through Twilio and the
 * same /twilio/voice webhook as a call from a phone. Keypresses are sent as
 * DTMF tones, exactly like a handset.
 */
import { create } from "zustand";
import type { Call, Device } from "@twilio/voice-sdk";
import { apiBase } from "./store";

type Status = "idle" | "connecting" | "ringing" | "open" | "error";

interface Softphone {
  status: Status;
  error?: string;
  muted: boolean;
  call?: Call;
  start(sessionId: string): Promise<void>;
  digits(key: string): void;
  hangup(): void;
  toggleMute(): void;
}

let device: Device | undefined;

export const useSoftphone = create<Softphone>((set, get) => ({
  status: "idle",
  muted: false,

  async start(sessionId) {
    if (get().call) return;
    set({ status: "connecting", error: undefined });
    try {
      const res = await fetch(`${apiBase()}/api/twilio/token?session=${encodeURIComponent(sessionId)}`);
      const body = (await res.json()) as { token?: string; error?: string };
      if (!res.ok || !body.token) throw new Error(body.error ?? "Could not get a Twilio token.");
      // Loaded on demand: the SDK is only needed for this button.
      const { Device } = await import("@twilio/voice-sdk");
      device?.destroy();
      device = new Device(body.token, { codecPreferences: ["opus", "pcmu"] as never, closeProtection: true });
      const call = await device.connect({ params: { session: sessionId } });
      set({ call, status: "ringing" });
      call.on("accept", () => set({ status: "open" }));
      call.on("mute", (muted: boolean) => set({ muted }));
      const done = () => {
        set({ call: undefined, status: "idle", muted: false });
        device?.destroy();
        device = undefined;
      };
      call.on("disconnect", done);
      call.on("cancel", done);
      call.on("reject", done);
      call.on("error", (e: { message?: string }) => set({ status: "error", error: e.message ?? "Call failed" }));
    } catch (e) {
      const err = e as Error & { code?: number };
      const micDenied = err.code === 31401 || err.code === 31208 || /permission|user media/i.test(err.message);
      set({ status: "error", error: micDenied ? "Allow the microphone for this page, then try again." : err.message, call: undefined });
    }
  },

  digits(key) {
    get().call?.sendDigits(key);
  },

  hangup() {
    get().call?.disconnect();
  },

  toggleMute() {
    const c = get().call;
    if (c) c.mute(!c.isMuted());
  },
}));
