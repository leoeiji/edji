import type { SQLiteDatabase } from 'expo-sqlite';
import type { TurnStartEvent } from '@/agent/hooks';
import { applyMigrations } from '@/core/db';
import type { PluginContext } from '@/core/plugin';
import { openTestDb } from '@/testing/nodeSqlite';
import { contextLine, recentText, RECENT_LIMIT, signalPhrase, whenText } from '../context';
import { contextHooks } from '../hooks';
import { CONTEXT_MIGRATIONS, isSharing, setSharing } from '../store';
import { contextTools } from '../tools';
import type { DeviceContext, DeviceSignal, SignalSource } from '../types';

jest.mock('expo-sqlite', () => ({ openDatabaseAsync: jest.fn() }));

const NOW = new Date(2026, 11, 2, 18, 45).getTime();
const at = (h: number, m: number, day = 2) => new Date(2026, 11, day, h, m).getTime();

const CAR: DeviceContext = {
  wifi: null,
  bluetooth: [{ subject: 'AA', label: 'Carro', since: at(18, 40) }],
  place: null,
  lastApp: { subject: 'com.spotify.music', label: 'Spotify', since: at(18, 41) },
  battery: { level: 54.4, charging: true },
};

let nextId = 0;
const signal = (kind: DeviceSignal['kind'], label: string, when: number): DeviceSignal => ({ id: ++nextId, at: when, kind, subject: label, label });

describe('the Contexto line', () => {
  it('says what the phone knows now, in observations', () => {
    expect(contextLine(CAR, NOW)).toBe(
      'Contexto do aparelho: Bluetooth conectado a Carro (desde 18:40); bateria 54%, carregando; último app aberto: Spotify às 18:41. ' +
        'Use só se ajudar a responder; não comente sem motivo.',
    );
  });

  it('names the day of what began before today', () => {
    const home: DeviceContext = { ...CAR, bluetooth: [], lastApp: null, battery: null, wifi: 'Casa', place: { subject: 'p1', label: 'Casa', since: at(19, 5, 1) } };
    expect(contextLine(home, NOW)).toContain('no lugar Casa desde Terça, 1 de dez, 19:05; no Wi-Fi Casa.');
  });

  it('sends nothing when there is nothing to say', () => {
    expect(contextLine(null, NOW)).toBeNull();
    expect(contextLine({ wifi: null, bluetooth: [], place: null, lastApp: null, battery: null }, NOW)).toBeNull();
  });
});

describe('signals as text', () => {
  it('words each kind in Portuguese, never with notification text', () => {
    expect(signalPhrase({ kind: 'bluetooth.connected', label: 'Carro' })).toBe('Conectou em Carro (Bluetooth)');
    expect(signalPhrase({ kind: 'place.exit', label: 'Casa' })).toBe('Saiu de Casa');
    expect(signalPhrase({ kind: 'notification.posted', label: 'Banco' })).toBe('Notificação de Banco');
    expect(whenText(at(9, 5), NOW)).toBe('09:05');
  });

  it('tells the story oldest first and says when older ones were left out', () => {
    const newestFirst = [signal('app.opened', 'Spotify', at(18, 41)), signal('bluetooth.connected', 'Carro', at(18, 40))];
    expect(recentText(newestFirst, 24, NOW)).toBe('Sinais das últimas 24 h:\n18:40 · Conectou em Carro (Bluetooth)\n18:41 · Abriu Spotify');
    expect(recentText([], 3, NOW)).toBe('Nenhum sinal nas últimas 3 h.');
    const many = Array.from({ length: RECENT_LIMIT + 1 }, (_, i) => signal('app.opened', `App ${i}`, NOW - i * 60_000));
    const text = recentText(many, 24, NOW);
    expect(text).toContain('há sinais mais antigos');
    expect(text).not.toContain(`App ${RECENT_LIMIT}`);
  });
});

describe('hook, tool and settings', () => {
  let db: SQLiteDatabase;
  let ctx: PluginContext;
  const source: SignalSource & { recentSignals: jest.Mock } = {
    currentContext: async () => CAR,
    recentSignals: jest.fn(async () => [signal('wifi.connected', 'Casa', at(19, 0, 1))]),
  };
  const start = (o: TurnStartEvent['origin']): TurnStartEvent => ({ origin: o, model: 'a/b', instructions: 'Base', messages: [], tools: [] });
  const turnStart = contextHooks(source, () => NOW)['turn.start']!;
  const [recent] = contextTools(source, () => NOW);

  beforeEach(async () => {
    db = openTestDb();
    await db.execAsync('CREATE TABLE plugin_schema (id TEXT PRIMARY KEY, version INTEGER NOT NULL)');
    await applyMigrations(db, 'context', CONTEXT_MIGRATIONS);
    ctx = { db, notifyChanged: jest.fn(), enabledTools: async () => [] };
    source.recentSignals.mockClear();
  });

  it('adds the line as context, not instructions, only to chat and voice', async () => {
    const result = await turnStart(start({ source: 'voice', voiceSessionId: 's1' }), ctx);
    expect(result).toEqual({ addContext: expect.stringContaining('Bluetooth conectado a Carro') });
    for (const s of ['routine', 'title', 'memory'] as const) expect(await turnStart(start({ source: s }), ctx)).toBeUndefined();
  });

  it('adds the line to a turn where the Edji speaks on its own too (ADR 0019)', async () => {
    expect(await turnStart(start({ source: 'proactive', routineRunId: 1 }), ctx)).toEqual({ addContext: expect.any(String) });
  });

  it('sends nothing once the person turns sharing off', async () => {
    expect(await isSharing(db)).toBe(true);
    await setSharing(db, false);
    expect(await isSharing(db)).toBe(false);
    expect(await turnStart(start({ source: 'chat', conversationId: 1 }), ctx)).toBeUndefined();
  });

  it('reads the hours asked for, clamped, and filters by a kind family', async () => {
    const reply = await recent.run({ hours: 500, kind: 'wifi' }, ctx);
    expect(reply).toEqual({ ok: true, reply: expect.stringContaining('Entrou no Wi-Fi Casa') });
    expect(source.recentSignals).toHaveBeenCalledWith(NOW - 168 * 3_600_000, RECENT_LIMIT + 1, ['wifi.connected', 'wifi.disconnected']);
    await recent.run({}, ctx);
    expect(source.recentSignals).toHaveBeenLastCalledWith(NOW - 24 * 3_600_000, RECENT_LIMIT + 1, []);
    expect(await recent.run({ kind: 'sms' }, ctx)).toEqual({ ok: false, reply: 'Não conheço esse tipo de sinal.' });
  });
});
