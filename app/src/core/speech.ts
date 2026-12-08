import type { RoutineSpeechRun, SpeechConfig } from '../../modules/edji-assistant';

/**
 * Cloud voices for the `speak` action (ADR 0024), through OpenRouter's speech
 * API with the key already connected: any of its text-to-speech models and
 * their voices. The audio goes to a file the native side plays with the same
 * route rules as the device voice; when anything fails, the device speaks.
 * Pure, with the network and files injected, so it's tested without a device.
 */

export const OPENROUTER_SPEECH_URL = 'https://openrouter.ai/api/v1/audio/speech';
export const OPENROUTER_SPEECH_MODELS_URL = 'https://openrouter.ai/api/v1/audio/speech/models';

/** Gives up early enough for the audio to play before the native deadline (8 s from the firing). */
export const SPEECH_TIMEOUT_MS = 5_000;

/** `CLOUD` engine as the native side stores it. */
export const CLOUD_ENGINE = 'cloud';

/** Delivery guidance for models that take it: a short notice, read naturally in Brazilian Portuguese. */
export const SPEECH_INSTRUCTIONS = 'Fale em português do Brasil, com naturalidade e calma, como quem lê um aviso curto para alguém dirigindo.';

/** Sample for "Ouvir exemplo". Made up, like every example in the app. */
export const SAMPLE_TEXT = 'Ana disse: chego em dez minutos, pode ir pedindo a pizza.';

/** One OpenRouter speech model, as the picker needs it. */
export type SpeechModel = {
  id: string;
  name: string;
  /** Voice ids; empty when the model takes any id (then the person types one) or has none. */
  voices: string[];
  /** BCP 47 tags; empty when the model doesn't say. */
  languages: string[];
  /** Whether it speaks Brazilian Portuguese: true, false or null when unknown. */
  portuguese: boolean | null;
  instructions: boolean;
};

type Json = Record<string, unknown>;

const isRecord = (v: unknown): v is Json => typeof v === 'object' && v !== null && !Array.isArray(v);
const strings = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : []);

/**
 * The models of `GET /audio/speech/models` that can answer in mp3 (what the
 * native player plays), Portuguese first. A model that doesn't list its
 * formats is kept.
 */
export function speechModels(body: unknown): SpeechModel[] {
  const data = isRecord(body) ? body.data : null;
  if (!Array.isArray(data)) return [];
  const models = data.flatMap((m): SpeechModel[] => {
    if (!isRecord(m) || typeof m.id !== 'string') return [];
    const speech = (Array.isArray(m.output_modalities) ? m.output_modalities : []).find((o) => isRecord(o) && o.type === 'speech');
    const params = isRecord(speech) && isRecord(speech.supported_parameters) ? speech.supported_parameters : {};
    const format = isRecord(params.response_format) ? strings(params.response_format.values) : [];
    if (format.length > 0 && !format.includes('mp3')) return [];
    const voice = isRecord(params.voice) ? strings(params.voice.values) : [];
    const languages = isRecord(speech) ? strings(speech.languages) : [];
    return [
      {
        id: m.id,
        name: typeof m.name === 'string' ? m.name : m.id,
        voices: voice,
        languages,
        portuguese: languages.length === 0 ? null : languages.some((l) => /^pt(-BR)?$/i.test(l) || /^pt-br$/i.test(l)),
        instructions: 'instructions' in params,
      },
    ];
  });
  const rank = (m: SpeechModel) => (m.portuguese === true ? 0 : m.portuguese === null ? 1 : 2);
  return models.sort((a, b) => rank(a) - rank(b) || a.name.localeCompare(b.name));
}

export type SpeechDeps = {
  fetch: typeof globalThis.fetch;
  /** OpenRouter key; null when OpenRouter isn't connected. */
  key: string | null;
  /** Saves the audio and returns its `file://` URI. */
  save(audio: ArrayBuffer): Promise<string>;
  timeoutMs?: number;
};

export type SpeechResult = { ok: true; uri: string } | { ok: false; reason: string };

/** Asks OpenRouter for [text] spoken by [model] with [voice], as mp3, and saves it. Never throws. */
export async function synthesize(deps: SpeechDeps, model: string, voice: string, text: string, instructions = true): Promise<SpeechResult> {
  if (!deps.key) return { ok: false, reason: 'OpenRouter não está conectado' };
  if (!model) return { ok: false, reason: 'Falta escolher o modelo de voz' };
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), deps.timeoutMs ?? SPEECH_TIMEOUT_MS);
  try {
    const body: Json = { model, input: text, response_format: 'mp3' };
    if (voice) body.voice = voice;
    if (instructions) body.instructions = SPEECH_INSTRUCTIONS;
    const res = await deps.fetch(OPENROUTER_SPEECH_URL, {
      method: 'POST',
      headers: { Authorization: `Bearer ${deps.key}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      signal: controller.signal,
    });
    if (!res.ok) return { ok: false, reason: `A voz da nuvem respondeu ${res.status}` };
    const audio = await res.arrayBuffer();
    if (audio.byteLength === 0) return { ok: false, reason: 'A voz da nuvem veio vazia' };
    return { ok: true, uri: await deps.save(audio) };
  } catch (e) {
    return { ok: false, reason: controller.signal.aborted ? 'A voz da nuvem demorou' : 'Sem rede para a voz da nuvem' };
  } finally {
    clearTimeout(timer);
  }
}

/** The native calls a cloud notice needs. */
export type SpeechNative = {
  getSpeechConfig(): SpeechConfig;
  playSpeech(speechId: string, uri: string, route: string): Promise<string>;
  speakFallback(speechId: string, text: string, route: string): Promise<string>;
};

/** What the run log keeps: never the text that was spoken. */
export type SpeechReport = { outcome: 'done'; detail: string };

/**
 * A queued cloud notice: fetch, then play; on any failure the device speaks.
 * Always `done`: a notice is never retried later, when it would be stale.
 */
export async function runRoutineSpeech(run: Pick<RoutineSpeechRun, 'speechId' | 'text' | 'route'>, native: SpeechNative, deps: SpeechDeps, models?: SpeechModel[]): Promise<SpeechReport> {
  const config = native.getSpeechConfig();
  const model = models?.find((m) => m.id === config.cloudModel);
  const result = await synthesize(deps, config.cloudModel, config.cloudVoice, run.text, model ? model.instructions : true);
  if (result.ok) {
    const played = await native.playSpeech(run.speechId, result.uri, run.route);
    if (played === 'played') return { outcome: 'done', detail: 'Falou com a voz da nuvem' };
    if (played === 'late') return { outcome: 'done', detail: 'A nuvem demorou; falou no aparelho' };
    if (played !== 'failed') return { outcome: 'done', detail: played };
  }
  const fallback = await native.speakFallback(run.speechId, run.text, run.route);
  const why = result.ok ? 'O áudio da nuvem não tocou' : result.reason;
  return { outcome: 'done', detail: fallback === 'late' ? 'A nuvem demorou; falou no aparelho' : `${why}; ${fallback.toLowerCase()} no aparelho` };
}

/** The native calls a spoken reply needs. */
export type ReplyNative = {
  getSpeechConfig(): SpeechConfig;
  getReplySpeech(): { enabled: boolean };
  replySpeechQuiet(): string | null;
  replySpeechText(reply: string): string;
  playReplySpeech(path: string): Promise<string>;
  speakReplyFallback(reply: string): Promise<string>;
};

/**
 * The quick access's reply with the cloud voice. The native side speaks it
 * itself with a device voice; only when the cloud voice is chosen does it wait
 * for this. If the route is closed, nothing is sent out; if the cloud fails or
 * can't play, the device voice reads it. Never throws.
 */
export async function speakReplyInCloud(reply: string, native: ReplyNative, deps: SpeechDeps, models?: SpeechModel[]): Promise<void> {
  try {
    const config = native.getSpeechConfig();
    if (!native.getReplySpeech().enabled || config.engine !== CLOUD_ENGINE || !config.cloudModel) return;
    if (native.replySpeechQuiet()) return;
    const text = native.replySpeechText(reply);
    if (!text) return;
    const model = models?.find((m) => m.id === config.cloudModel);
    const result = await synthesize({ timeoutMs: REPLY_CLOUD_TIMEOUT_MS, ...deps }, config.cloudModel, config.cloudVoice, text, model ? model.instructions : true);
    if (result.ok && (await native.playReplySpeech(result.uri)) !== 'failed') return;
    await native.speakReplyFallback(reply);
  } catch {
    // The reply is already on screen; speech is a bonus.
  }
}

/** A reply is read as soon as it lands, so the cloud gets less time than a notice. */
const REPLY_CLOUD_TIMEOUT_MS = 8_000;
