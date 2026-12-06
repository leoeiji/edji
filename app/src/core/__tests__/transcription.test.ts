import { base64, transcribe, transcriptionModels, wav, OPENROUTER_TRANSCRIPTION_URL } from '../transcription';

describe('transcriptionModels', () => {
  it('keeps the models that take WAV or say nothing, by name', () => {
    const body = {
      data: [
        { id: 'b/whisper', name: 'Whisper', input_modalities: [{ type: 'audio', formats: ['audio/wav', 'audio/mp3'] }] },
        { id: 'c/only-ogg', name: 'Ogg', input_modalities: [{ type: 'audio', formats: ['audio/ogg'] }] },
        { id: 'a/plain', name: 'Abc' },
        { name: 'sem id' },
      ],
    };
    expect(transcriptionModels(body).map((m) => m.id)).toEqual(['a/plain', 'b/whisper']);
    expect(transcriptionModels(null)).toEqual([]);
    expect(transcriptionModels({ data: 'x' })).toEqual([]);
  });
});

describe('wav', () => {
  it('writes a 16 kHz mono 16-bit header before the PCM', () => {
    const out = wav(new Uint8Array([1, 2, 3, 4]));
    const v = new DataView(out.buffer);
    expect(String.fromCharCode(...out.slice(0, 4))).toBe('RIFF');
    expect(v.getUint32(4, true)).toBe(40);
    expect(String.fromCharCode(...out.slice(8, 16))).toBe('WAVEfmt ');
    expect(v.getUint16(22, true)).toBe(1);
    expect(v.getUint32(24, true)).toBe(16000);
    expect(v.getUint32(28, true)).toBe(32000);
    expect(v.getUint16(34, true)).toBe(16);
    expect(v.getUint32(40, true)).toBe(4);
    expect([...out.slice(44)]).toEqual([1, 2, 3, 4]);
  });
});

describe('base64', () => {
  it('matches Buffer for every padding', () => {
    for (const n of [0, 1, 2, 3, 4, 5, 300]) {
      const bytes = Uint8Array.from({ length: n }, (_, i) => (i * 37) % 256);
      expect(base64(bytes)).toBe(Buffer.from(bytes).toString('base64'));
    }
  });
});

describe('transcribe', () => {
  const read = jest.fn(async () => new Uint8Array([0, 0]));
  const ok = (body: unknown) => jest.fn(async () => ({ ok: true, status: 200, json: async () => body }) as unknown as Response);

  it('posts the WAV as base64 JSON in Portuguese and returns the text', async () => {
    const fetch = ok({ text: ' que horas são ' });
    expect(await transcribe({ fetch, key: 'k', read }, 'openai/whisper-1', '/a.pcm')).toEqual({ ok: true, text: 'que horas são' });
    const [url, init] = fetch.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe(OPENROUTER_TRANSCRIPTION_URL);
    expect((init.headers as Record<string, string>).Authorization).toBe('Bearer k');
    const body = JSON.parse(init.body as string);
    expect(body).toMatchObject({ model: 'openai/whisper-1', language: 'pt', input_audio: { format: 'wav' } });
    expect(body.input_audio.data).toBe(base64(wav(new Uint8Array([0, 0]))));
    expect(read).toHaveBeenCalledWith('/a.pcm');
  });

  it('fails without key, model, text, a good status or network, and never throws', async () => {
    expect(await transcribe({ fetch: ok({}), key: null, read }, 'm', '/a')).toMatchObject({ ok: false });
    expect(await transcribe({ fetch: ok({}), key: 'k', read }, '', '/a')).toMatchObject({ ok: false });
    expect(await transcribe({ fetch: ok({ text: '  ' }), key: 'k', read }, 'm', '/a')).toEqual({ ok: false, reason: 'A transcrição veio vazia' });
    const bad = jest.fn(async () => ({ ok: false, status: 402 }) as unknown as Response);
    expect(await transcribe({ fetch: bad, key: 'k', read }, 'm', '/a')).toEqual({ ok: false, reason: 'A transcrição respondeu 402' });
    const down = jest.fn(async () => {
      throw new Error('offline');
    });
    expect(await transcribe({ fetch: down, key: 'k', read }, 'm', '/a')).toEqual({ ok: false, reason: 'Sem rede para a transcrição' });
  });

  it('gives up after the timeout so the device can take over', async () => {
    const slow = jest.fn(
      (_: unknown, init?: RequestInit) =>
        new Promise<Response>((_, reject) => init?.signal?.addEventListener('abort', () => reject(new Error('aborted')))),
    );
    expect(await transcribe({ fetch: slow as never, key: 'k', read, timeoutMs: 10 }, 'm', '/a')).toEqual({ ok: false, reason: 'A transcrição demorou' });
  });
});
