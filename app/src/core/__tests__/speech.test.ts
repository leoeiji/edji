import { OPENROUTER_SPEECH_URL, runRoutineSpeech, speakReplyInCloud, speechModels, synthesize, type ReplyNative, type SpeechDeps } from '../speech';

/** ADR 0024: cloud voices through OpenRouter, with the device as fallback. Texts are made up. */
const list = {
  data: [
    {
      id: 'acme/tts-en',
      name: 'Acme TTS',
      output_modalities: [{ type: 'speech', languages: ['en-US'], supported_parameters: { response_format: { values: ['mp3', 'pcm'] }, voice: { values: ['amy'] } } }],
    },
    {
      id: 'openai/gpt-4o-mini-tts',
      name: 'OpenAI: GPT-4o mini TTS',
      output_modalities: [
        { type: 'speech', supported_parameters: { response_format: { values: ['mp3', 'pcm'] }, voice: { values: ['alloy', 'coral'] }, instructions: {}, speed: { min: 0.25, max: 4 } } },
      ],
    },
    {
      id: 'pcm/only',
      name: 'Só PCM',
      output_modalities: [{ type: 'speech', supported_parameters: { response_format: { values: ['pcm'] } } }],
    },
    { id: 'br/voz', name: 'Voz BR', output_modalities: [{ type: 'speech', languages: ['pt-BR', 'en'], supported_parameters: { voice: { type: 'unknown' } } }] },
    { name: 'sem id' },
  ],
};

const okFetch = (bytes = 3) =>
  jest.fn(async () => ({ ok: true, status: 200, arrayBuffer: async () => new ArrayBuffer(bytes) }) as unknown as Response);

const deps = (over: Partial<SpeechDeps> = {}): SpeechDeps => ({ fetch: okFetch(), key: 'k', save: jest.fn(async () => 'file:///cache/a.mp3'), ...over });

describe('speechModels', () => {
  it('keeps mp3 models, Portuguese first, then unknown, then other languages', () => {
    const models = speechModels(list);
    expect(models.map((m) => m.id)).toEqual(['br/voz', 'openai/gpt-4o-mini-tts', 'acme/tts-en']);
    expect(models[1]).toMatchObject({ voices: ['alloy', 'coral'], portuguese: null, instructions: true });
    expect(models[0]).toMatchObject({ voices: [], portuguese: true, instructions: false });
    expect(models[2].portuguese).toBe(false);
  });

  it('survives an unexpected body', () => {
    expect(speechModels(null)).toEqual([]);
    expect(speechModels({ data: 'x' })).toEqual([]);
  });
});

describe('synthesize', () => {
  it('asks OpenRouter for mp3 with the voice and the Portuguese guidance, and saves the audio', async () => {
    const d = deps();
    expect(await synthesize(d, 'openai/gpt-4o-mini-tts', 'coral', 'Ana disse: oi')).toEqual({ ok: true, uri: 'file:///cache/a.mp3' });
    const [url, init] = (d.fetch as jest.Mock).mock.calls[0];
    expect(url).toBe(OPENROUTER_SPEECH_URL);
    expect(init.headers.Authorization).toBe('Bearer k');
    expect(JSON.parse(init.body)).toMatchObject({ model: 'openai/gpt-4o-mini-tts', input: 'Ana disse: oi', voice: 'coral', response_format: 'mp3' });
    expect(JSON.parse(init.body).instructions).toMatch('português do Brasil');
  });

  it('leaves the voice out when none was chosen', async () => {
    const d = deps();
    await synthesize(d, 'br/voz', '', 'oi', false);
    const body = JSON.parse((d.fetch as jest.Mock).mock.calls[0][1].body);
    expect(body.voice).toBeUndefined();
    expect(body.instructions).toBeUndefined();
  });

  it('says why it failed, without throwing', async () => {
    expect(await synthesize(deps({ key: null }), 'm', 'v', 'oi')).toEqual({ ok: false, reason: 'OpenRouter não está conectado' });
    const notOk = jest.fn(async () => ({ ok: false, status: 402 }) as Response);
    expect(await synthesize(deps({ fetch: notOk }), 'm', 'v', 'oi')).toEqual({ ok: false, reason: 'A voz da nuvem respondeu 402' });
    const offline = jest.fn(async () => {
      throw new TypeError('Network request failed');
    });
    expect(await synthesize(deps({ fetch: offline }), 'm', 'v', 'oi')).toEqual({ ok: false, reason: 'Sem rede para a voz da nuvem' });
    expect(await synthesize(deps({ fetch: okFetch(0) }), 'm', 'v', 'oi')).toEqual({ ok: false, reason: 'A voz da nuvem veio vazia' });
  });

  it('gives up after the timeout', async () => {
    const slow = jest.fn(
      (_: unknown, init: { signal: AbortSignal }) =>
        new Promise<Response>((_, reject) => init.signal.addEventListener('abort', () => reject(new Error('aborted')))),
    ) as unknown as typeof fetch;
    expect(await synthesize(deps({ fetch: slow, timeoutMs: 10 }), 'm', 'v', 'oi')).toEqual({ ok: false, reason: 'A voz da nuvem demorou' });
  });
});

describe('runRoutineSpeech', () => {
  const run = { speechId: 's1', text: 'Ana disse: oi', route: 'headset' };
  const native = (played: string, fallback = 'Falou') => ({
    getSpeechConfig: () => ({ engine: 'cloud', fallback: '', cloudModel: 'openai/gpt-4o-mini-tts', cloudVoice: 'coral' }),
    playSpeech: jest.fn(async () => played),
    speakFallback: jest.fn(async () => fallback),
  });

  it('plays the cloud audio and never keeps the text in the log', async () => {
    const n = native('played');
    const r = await runRoutineSpeech(run, n, deps());
    expect(r).toEqual({ outcome: 'done', detail: 'Falou com a voz da nuvem' });
    expect(n.playSpeech).toHaveBeenCalledWith('s1', 'file:///cache/a.mp3', 'headset');
    expect(n.speakFallback).not.toHaveBeenCalled();
  });

  it('falls back to the device when the cloud fails', async () => {
    const n = native('played');
    const r = await runRoutineSpeech(run, n, deps({ key: null }));
    expect(n.speakFallback).toHaveBeenCalledWith('s1', 'Ana disse: oi', 'headset');
    expect(r.detail).toBe('OpenRouter não está conectado; falou no aparelho');
    expect(r.detail).not.toContain('Ana');
  });

  it('says so when the device already spoke because the cloud was late', async () => {
    expect((await runRoutineSpeech(run, native('late'), deps())).detail).toBe('A nuvem demorou; falou no aparelho');
    expect((await runRoutineSpeech(run, native('failed', 'late'), deps())).detail).toBe('A nuvem demorou; falou no aparelho');
  });

  it('keeps the reason when the notice stays quiet', async () => {
    expect((await runRoutineSpeech(run, native('Sem fone ou carro conectado: não falou'), deps())).detail).toBe('Sem fone ou carro conectado: não falou');
  });
});

describe('speakReplyInCloud', () => {
  const native = (over: Partial<ReplyNative> = {}): ReplyNative => ({
    getSpeechConfig: () => ({ engine: 'cloud', fallback: '', cloudModel: 'm', cloudVoice: 'v' }),
    getReplySpeech: () => ({ enabled: true }),
    replySpeechQuiet: () => null,
    replySpeechText: (r) => r.toUpperCase(),
    playReplySpeech: jest.fn(async () => 'played'),
    speakReplyFallback: jest.fn(async () => 'Falou'),
    ...over,
  });

  it('plays the cloud audio of the cleaned text', async () => {
    const n = native();
    const f = okFetch();
    await speakReplyInCloud('oi', n, deps({ fetch: f }));
    expect(JSON.parse((f.mock.calls[0] as unknown as [string, { body: string }])[1].body).input).toBe('OI');
    expect(n.playReplySpeech).toHaveBeenCalledWith('file:///cache/a.mp3');
    expect(n.speakReplyFallback).not.toHaveBeenCalled();
  });

  it('sends nothing out when off, on a device voice, or when the route is closed', async () => {
    for (const n of [
      native({ getReplySpeech: () => ({ enabled: false }) }),
      native({ getSpeechConfig: () => ({ engine: '', fallback: '', cloudModel: '', cloudVoice: '' }) }),
      native({ replySpeechQuiet: () => 'No alto-falante: não falou' }),
    ]) {
      const f = okFetch();
      await speakReplyInCloud('oi', n, deps({ fetch: f }));
      expect(f).not.toHaveBeenCalled();
      expect(n.speakReplyFallback).not.toHaveBeenCalled();
    }
  });

  it('falls back to the device when the cloud fails or does not play', async () => {
    const a = native();
    await speakReplyInCloud('oi', a, deps({ key: null }));
    expect(a.speakReplyFallback).toHaveBeenCalledWith('oi');
    const b = native({ playReplySpeech: jest.fn(async () => 'failed') });
    await speakReplyInCloud('oi', b, deps());
    expect(b.speakReplyFallback).toHaveBeenCalledWith('oi');
  });
});
