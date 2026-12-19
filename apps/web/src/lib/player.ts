/**
 * The browser half of screen-reader mode: plays VoiceTurns with Web Speech
 * and Web Audio. Same turns a phone gets; any key interrupts (barge-in).
 */
import { EARCONS, toneNotes, type Note, type Segment, type VoiceTurn } from "@dial/voice";

type Listener = (state: { speaking: boolean; text?: string; nodeId?: string }) => void;

export class BrowserVoice {
  private ctx?: AudioContext;
  private active = new Set<OscillatorNode>();
  private gen = 0;
  private listeners = new Set<Listener>();
  rate = 1.02;
  private voice?: SpeechSynthesisVoice;

  constructor() {
    if (typeof speechSynthesis !== "undefined") {
      const pick = () => {
        const vs = speechSynthesis.getVoices();
        const pref = ["en-NG", "en-GB", "en-US"];
        const good = (v: SpeechSynthesisVoice) => /Natural|Neural|Premium|Enhanced|Google|Samantha|Daniel|Serena/i.test(v.name);
        this.voice =
          pref.map((l) => vs.find((v) => v.lang === l && good(v))).find(Boolean) ??
          pref.map((l) => vs.find((v) => v.lang === l)).find(Boolean) ??
          vs.find((v) => v.lang.startsWith("en"));
      };
      pick();
      speechSynthesis.addEventListener?.("voiceschanged", pick);
    }
  }

  on(l: Listener) {
    this.listeners.add(l);
    return () => void this.listeners.delete(l);
  }

  private emit(s: Parameters<Listener>[0]) {
    for (const l of this.listeners) l(s);
  }

  private audio() {
    this.ctx ??= new AudioContext();
    if (this.ctx.state === "suspended") void this.ctx.resume();
    return this.ctx;
  }

  /** Call from a user gesture once so audio is allowed. */
  unlock() {
    this.audio();
  }

  stop() {
    this.gen++;
    if (typeof speechSynthesis !== "undefined") speechSynthesis.cancel();
    for (const o of this.active) {
      try {
        o.stop();
      } catch {}
    }
    this.active.clear();
    this.emit({ speaking: false });
  }

  async play(turn: VoiceTurn) {
    this.stop();
    const gen = this.gen;
    for (const seg of turn.segments) {
      if (gen !== this.gen) return;
      await this.segment(seg, gen);
    }
    if (gen === this.gen) this.emit({ speaking: false });
  }

  private segment(seg: Segment, gen: number): Promise<void> {
    switch (seg.type) {
      case "say":
        return this.say(seg.text, gen, seg.nodeId);
      case "tone":
        this.emit({ speaking: true, text: "♪ chart tone", nodeId: seg.nodeId });
        return this.notes(toneNotes(seg.values, seg.durationMs), gen);
      case "earcon":
        return this.notes(EARCONS[seg.name] ?? [], gen);
      case "pause":
        return new Promise((r) => setTimeout(r, seg.ms));
    }
  }

  private say(text: string, gen: number, nodeId?: string): Promise<void> {
    if (typeof speechSynthesis === "undefined") return Promise.resolve();
    return new Promise((resolve) => {
      const u = new SpeechSynthesisUtterance(text);
      if (this.voice) u.voice = this.voice;
      u.rate = this.rate;
      u.onstart = () => gen === this.gen && this.emit({ speaking: true, text, nodeId });
      u.onend = () => resolve();
      u.onerror = () => resolve();
      speechSynthesis.speak(u);
      // Safari sometimes never fires onend; don't wedge the queue.
      setTimeout(resolve, 600 + text.length * 85);
    });
  }

  private notes(notes: Note[], gen: number): Promise<void> {
    const ctx = this.audio();
    let t = ctx.currentTime + 0.02;
    const total = notes.reduce((a, n) => a + n.ms, 0);
    for (const n of notes) {
      const dur = n.ms / 1000;
      if (n.freq && n.gain) {
        const o = ctx.createOscillator();
        const g = ctx.createGain();
        o.type = "sine";
        o.frequency.value = n.freq;
        g.gain.setValueAtTime(0, t);
        g.gain.linearRampToValueAtTime(n.gain * 0.35, t + Math.min(0.012, dur / 4));
        g.gain.setValueAtTime(n.gain * 0.35, t + dur * 0.7);
        g.gain.linearRampToValueAtTime(0, t + dur);
        o.connect(g).connect(ctx.destination);
        o.start(t);
        o.stop(t + dur + 0.02);
        this.active.add(o);
        o.onended = () => this.active.delete(o);
      }
      t += dur;
    }
    void gen;
    return new Promise((r) => setTimeout(r, total + 40));
  }
}

export const voice = new BrowserVoice();

/** Web Speech recognition, where the browser has it. */
export function recognizer(): { start(onText: (t: string) => void, onEnd: () => void): void; stop(): void } | null {
  const SR = (window as unknown as { SpeechRecognition?: new () => any; webkitSpeechRecognition?: new () => any }).SpeechRecognition ?? (window as any).webkitSpeechRecognition;
  if (!SR) return null;
  let rec: any;
  return {
    start(onText, onEnd) {
      rec = new SR();
      rec.lang = "en-NG";
      rec.interimResults = false;
      rec.maxAlternatives = 1;
      let got = false;
      rec.onresult = (e: any) => {
        got = true;
        onText(String(e.results?.[0]?.[0]?.transcript ?? ""));
      };
      rec.onerror = () => {};
      rec.onend = () => {
        if (!got) onEnd();
      };
      rec.start();
    },
    stop() {
      rec?.stop();
    },
  };
}
