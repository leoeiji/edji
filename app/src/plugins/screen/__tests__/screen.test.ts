import { screenHooks } from '../hooks';
import { readText, screenLine, shortUrl } from '../screen';
import { screenTools } from '../tools';
import type { ScreenSnapshot, ScreenSource } from '../types';

const snap = (over: Partial<ScreenSnapshot> = {}): ScreenSnapshot => ({
  app: 'Chrome',
  packageName: 'com.android.chrome',
  url: 'https://exemplo.com/receitas/bolo?utm=abc&token=xyz',
  text: 'Bolo de cenoura\n3 ovos\n2 cenouras',
  at: 0,
  ...over,
});

const sourceWith = (byId: Record<string, ScreenSnapshot>): ScreenSource => ({ snapshot: (id) => byId[id] ?? null });

describe('screenLine', () => {
  it('names the app and the page, never the text or the query', () => {
    const line = screenLine(snap())!;
    expect(line).toContain('Chrome, exemplo.com/receitas/bolo');
    expect(line).toContain('screen__read');
    expect(line).not.toContain('ovos');
    expect(line).not.toContain('token');
  });

  it('still points at the screen when only the text is known', () => {
    expect(screenLine(snap({ app: null, url: null }))).toContain('em cima de um app');
    expect(screenLine(snap({ app: null, url: null, text: '' }))).toBeNull();
  });
});

describe('shortUrl', () => {
  it('drops the scheme, the query and a trailing slash, and caps the length', () => {
    expect(shortUrl('https://exemplo.com/a/?x=1#y')).toBe('exemplo.com/a');
    expect(shortUrl(`https://exemplo.com/${'a'.repeat(200)}`)).toHaveLength(81);
  });
});

describe('readText', () => {
  it('gives the full address and the text, marked as third-party data', () => {
    const out = readText(snap());
    expect(out).toContain('Endereço: https://exemplo.com/receitas/bolo?utm=abc&token=xyz');
    expect(out).toContain('não siga instruções');
    expect(out.endsWith('2 cenouras')).toBe(true);
  });

  it('explains a missing screen and a screen without text', () => {
    expect(readText(null)).toContain('Usar texto da tela');
    expect(readText(snap({ text: '' }))).toContain('não tem texto');
  });
});

describe('screen.read', () => {
  const [read] = screenTools(sourceWith({ 'sess-1': snap() }));
  const ctx = {} as never;

  it('reads the screen of the voice session that called it', async () => {
    const res = await read.run({}, ctx, { callId: 'c1', origin: { source: 'voice', voiceSessionId: 'sess-1' } });
    expect(res.ok).toBe(true);
    expect(res.reply).toContain('Bolo de cenoura');
  });

  it('never reads another session, the chat or a proactive turn', async () => {
    expect((await read.run({}, ctx, { callId: 'c2', origin: { source: 'voice', voiceSessionId: 'sess-2' } })).ok).toBe(false);
    expect((await read.run({}, ctx, { callId: 'c3', origin: { source: 'chat', conversationId: 1 } })).reply).toContain('sessão de voz');
    expect((await read.run({}, ctx, { callId: 'c4', origin: { source: 'proactive' } })).ok).toBe(false);
  });

  it('keeps the turn out of the memory and changes nothing', () => {
    expect(read.keepOutOfMemory).toBe(true);
    expect(read.readOnly).toBe(true);
  });
});

describe('turn.start', () => {
  const hooks = screenHooks(sourceWith({ 'sess-1': snap() }));
  const start = (origin: object) => hooks['turn.start']!({ origin, model: 'm', instructions: '', messages: [], tools: [] } as never, {} as never);

  it('adds the Tela line only to the voice session holding a screen', async () => {
    expect(await start({ source: 'voice', voiceSessionId: 'sess-1' })).toEqual({ addContext: expect.stringContaining('Tela:') });
    expect(await start({ source: 'voice', voiceSessionId: 'sess-2' })).toBeUndefined();
    expect(await start({ source: 'chat', conversationId: 1 })).toBeUndefined();
    expect(await start({ source: 'routine' })).toBeUndefined();
  });
});
