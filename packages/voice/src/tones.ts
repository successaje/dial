/**
 * Sound for charts and earcons, as plain PCM.
 *
 * A chart becomes a short sweep where pitch follows the values: low values
 * low, high values high. Each value is a short note with a soft envelope, so
 * a caller can hear "up, up, dip, up". Rendered as 8 kHz mono 16-bit WAV,
 * which is what phone networks carry anyway. The browser builds the same
 * notes with Web Audio from `toneNotes`.
 */

export interface Note {
  freq: number;
  ms: number;
  gain: number;
}

const LOW = 330; // E4
const HIGH = 990; // ~B5

/** Map values to notes. Pitch is linear in log-frequency, so steps sound even. */
export function toneNotes(values: number[], durationMs = 1600): Note[] {
  const xs = values.filter((v) => Number.isFinite(v));
  if (!xs.length) return [];
  const min = Math.min(...xs);
  const max = Math.max(...xs);
  const span = max - min || 1;
  const ms = Math.max(90, Math.min(400, durationMs / xs.length));
  return xs.map((v) => {
    const t = max === min ? 0.5 : (v - min) / span;
    return { freq: LOW * Math.pow(HIGH / LOW, t), ms, gain: 0.5 };
  });
}

export const EARCONS: Record<string, Note[]> = {
  ok: [{ freq: 880, ms: 70, gain: 0.35 }],
  back: [
    { freq: 660, ms: 60, gain: 0.3 },
    { freq: 440, ms: 80, gain: 0.3 },
  ],
  error: [
    { freq: 220, ms: 140, gain: 0.35 },
    { freq: 0, ms: 40, gain: 0 },
    { freq: 220, ms: 140, gain: 0.35 },
  ],
  update: [
    { freq: 784, ms: 110, gain: 0.35 },
    { freq: 1175, ms: 180, gain: 0.35 },
  ],
  thinking: [
    { freq: 523, ms: 120, gain: 0.2 },
    { freq: 0, ms: 280, gain: 0 },
    { freq: 659, ms: 120, gain: 0.2 },
    { freq: 0, ms: 280, gain: 0 },
    { freq: 784, ms: 120, gain: 0.2 },
    { freq: 0, ms: 400, gain: 0 },
  ],
};

/** Render notes to 16-bit PCM. */
export function renderNotes(notes: Note[], sampleRate = 8000): Int16Array {
  const total = notes.reduce((a, n) => a + Math.round((n.ms / 1000) * sampleRate), 0);
  const out = new Int16Array(total);
  let i = 0;
  let phase = 0;
  for (const n of notes) {
    const len = Math.round((n.ms / 1000) * sampleRate);
    const attack = Math.min(len / 4, sampleRate * 0.012);
    const release = Math.min(len / 3, sampleRate * 0.04);
    for (let k = 0; k < len; k++, i++) {
      if (!n.freq || !n.gain) {
        out[i] = 0;
        continue;
      }
      const env = k < attack ? k / attack : k > len - release ? (len - k) / release : 1;
      phase += (2 * Math.PI * n.freq) / sampleRate;
      // a little second harmonic makes it sound less like a test tone
      const s = Math.sin(phase) * 0.85 + Math.sin(phase * 2) * 0.15;
      out[i] = Math.round(s * env * n.gain * 32767);
    }
  }
  return out;
}

/** Wrap PCM in a WAV container. */
export function encodeWav(pcm: Int16Array, sampleRate = 8000): Uint8Array {
  const dataLen = pcm.length * 2;
  const buf = new ArrayBuffer(44 + dataLen);
  const v = new DataView(buf);
  const w = (o: number, s: string) => [...s].forEach((c, i) => v.setUint8(o + i, c.charCodeAt(0)));
  w(0, "RIFF");
  v.setUint32(4, 36 + dataLen, true);
  w(8, "WAVE");
  w(12, "fmt ");
  v.setUint32(16, 16, true);
  v.setUint16(20, 1, true); // PCM
  v.setUint16(22, 1, true); // mono
  v.setUint32(24, sampleRate, true);
  v.setUint32(28, sampleRate * 2, true);
  v.setUint16(32, 2, true);
  v.setUint16(34, 16, true);
  w(36, "data");
  v.setUint32(40, dataLen, true);
  for (let i = 0; i < pcm.length; i++) v.setInt16(44 + i * 2, pcm[i], true);
  return new Uint8Array(buf);
}

export function toneWav(values: number[], durationMs?: number): Uint8Array {
  return encodeWav(renderNotes(toneNotes(values, durationMs)));
}

export function earconWav(name: keyof typeof EARCONS): Uint8Array {
  return encodeWav(renderNotes(EARCONS[name] ?? EARCONS.ok));
}
