/**
 * Cloud recognizer of the voice session (ADR 0027): any transcription model
 * on OpenRouter, with the key already connected. The session records 16 kHz
 * mono 16-bit PCM; this wraps it as WAV, sends it as base64 JSON and returns
 * the text. On any failure the session transcribes the same audio on the
 * device. Pure, with the network and the file injected.
 */

export const OPENROUTER_TRANSCRIPTION_URL = 'https://openrouter.ai/api/v1/audio/transcriptions';
export const OPENROUTER_TRANSCRIPTION_MODELS_URL = 'https://openrouter.ai/api/v1/audio/transcriptions/models';

/** Gives up early enough for the device fallback to still feel quick (the session waits 8 s). */
export const TRANSCRIPTION_TIMEOUT_MS = 6_000;

export const STT_CLOUD_ENGINE = 'cloud';

export const SAMPLE_RATE = 16_000;

export type TranscriptionModel = { id: string; name: string; description: string };

type Json = Record<string, unknown>;
const isRecord = (v: unknown): v is Json => typeof v === 'object' && v !== null && !Array.isArray(v);

/** The models of `GET /audio/transcriptions/models` that take WAV (or don't say), by name. */
export function transcriptionModels(body: unknown): TranscriptionModel[] {
  const data = isRecord(body) ? body.data : null;
  if (!Array.isArray(data)) return [];
  return data
    .flatMap((m): TranscriptionModel[] => {
      if (!isRecord(m) || typeof m.id !== 'string') return [];
      const audio = (Array.isArray(m.input_modalities) ? m.input_modalities : []).find((i) => isRecord(i) && i.type === 'audio');
      const formats = isRecord(audio) && Array.isArray(audio.formats) ? audio.formats.filter((f): f is string => typeof f === 'string') : [];
      if (formats.length > 0 && !formats.includes('audio/wav')) return [];
      return [{ id: m.id, name: typeof m.name === 'string' ? m.name : m.id, description: typeof m.description === 'string' ? m.description : '' }];
    })
    .sort((a, b) => a.name.localeCompare(b.name));
}

/** A 44-byte WAV header for [dataBytes] of 16-bit mono PCM at [rate], then the PCM. */
export function wav(pcm: Uint8Array, rate = SAMPLE_RATE): Uint8Array {
  const out = new Uint8Array(44 + pcm.length);
  const v = new DataView(out.buffer);
  const text = (at: number, s: string) => [...s].forEach((c, i) => v.setUint8(at + i, c.charCodeAt(0)));
  text(0, 'RIFF');
  v.setUint32(4, 36 + pcm.length, true);
  text(8, 'WAVE');
  text(12, 'fmt ');
  v.setUint32(16, 16, true);
  v.setUint16(20, 1, true); // PCM
  v.setUint16(22, 1, true); // mono
  v.setUint32(24, rate, true);
  v.setUint32(28, rate * 2, true); // byte rate
  v.setUint16(32, 2, true); // block align
  v.setUint16(34, 16, true); // bits
  text(36, 'data');
  v.setUint32(40, pcm.length, true);
  out.set(pcm, 44);
  return out;
}

const B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';

/** Base64 without relying on `btoa` or `Buffer`, which the headless runtime may lack. */
export function base64(bytes: Uint8Array): string {
  let out = '';
  for (let i = 0; i < bytes.length; i += 3) {
    const a = bytes[i];
    const b = i + 1 < bytes.length ? bytes[i + 1] : 0;
    const c = i + 2 < bytes.length ? bytes[i + 2] : 0;
    const n = (a << 16) | (b << 8) | c;
    out += B64[(n >> 18) & 63] + B64[(n >> 12) & 63];
    out += i + 1 < bytes.length ? B64[(n >> 6) & 63] : '=';
    out += i + 2 < bytes.length ? B64[n & 63] : '=';
  }
  return out;
}

export type TranscriptionDeps = {
  fetch: typeof globalThis.fetch;
  key: string | null;
  /** Reads the session's recording (raw PCM). */
  read(path: string): Promise<Uint8Array>;
  timeoutMs?: number;
};

export type TranscriptionResult = { ok: true; text: string } | { ok: false; reason: string };

/** Sends the recording at [path] to [model] in Portuguese. Never throws. */
export async function transcribe(deps: TranscriptionDeps, model: string, path: string): Promise<TranscriptionResult> {
  if (!deps.key) return { ok: false, reason: 'OpenRouter não está conectado' };
  if (!model) return { ok: false, reason: 'Falta escolher o modelo de transcrição' };
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), deps.timeoutMs ?? TRANSCRIPTION_TIMEOUT_MS);
  try {
    const audio = base64(wav(await deps.read(path)));
    const res = await deps.fetch(OPENROUTER_TRANSCRIPTION_URL, {
      method: 'POST',
      headers: { Authorization: `Bearer ${deps.key}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ model, input_audio: { data: audio, format: 'wav' }, language: 'pt' }),
      signal: controller.signal,
    });
    if (!res.ok) return { ok: false, reason: `A transcrição respondeu ${res.status}` };
    const body: unknown = await res.json();
    const text = isRecord(body) && typeof body.text === 'string' ? body.text.trim() : '';
    return text ? { ok: true, text } : { ok: false, reason: 'A transcrição veio vazia' };
  } catch {
    return { ok: false, reason: controller.signal.aborted ? 'A transcrição demorou' : 'Sem rede para a transcrição' };
  } finally {
    clearTimeout(timer);
  }
}
