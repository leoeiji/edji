import type { SQLiteDatabase } from 'expo-sqlite';
import type { TurnStartEvent } from '@/agent/hooks';
import { CHAT_MIGRATIONS, CHAT_SCHEMA_ID, createConversation } from '@/core/chatStore';
import { applyMigrations } from '@/core/db';
import type { PluginContext } from '@/core/plugin';
import { openTestDb } from '@/testing/nodeSqlite';
import { toneHooks } from '../hooks';
import { TONE_MIGRATIONS, currentTone, saveTone, toneAt } from '../store';
import {
  CONTROLS,
  DEFAULT_TONE,
  LIMITS,
  NOT_FORCED,
  PRESETS,
  SPECS,
  bandOf,
  normalizeTone,
  normalizeValue,
  presetOf,
  toneText,
  type ToneValues,
} from '../tone';
import { toneTools } from '../tools';

jest.mock('expo-sqlite', () => ({ openDatabaseAsync: jest.fn() }));
jest.mock('@/core/attachmentFiles', () => ({ removeFiles: async () => {} }));

const NOW = new Date(2026, 11, 2, 10, 0).getTime();
const tone = (over: Partial<ToneValues>): ToneValues => ({ ...DEFAULT_TONE, ...over });
const ALL_MAX = Object.fromEntries(CONTROLS.map((c) => [c, 100])) as ToneValues;

describe('bands', () => {
  it('puts 40 to 60 in the default band and splits the rest in pairs', () => {
    expect([0, 10, 20, 30, 40, 50, 60, 70, 80, 90, 100].map(bandOf)).toEqual([0, 0, 1, 1, 2, 2, 2, 3, 3, 4, 4]);
  });

  it('clamps and rounds what comes from the model or the database', () => {
    expect(normalizeValue(75)).toBe(80);
    expect(normalizeValue(-20)).toBe(0);
    expect(normalizeValue(250)).toBe(100);
    expect(normalizeValue('90')).toBe(50);
    expect(normalizeTone({ humor: 90, joke: 10 })).toEqual(tone({ humor: 90 }));
  });

  it('has one example reply per band and a sentence for every band but the default', () => {
    for (const c of CONTROLS) {
      expect(SPECS[c].example.replies).toHaveLength(5);
      expect(SPECS[c].phrases.map((p) => p === null)).toEqual([false, false, true, false, false]);
    }
  });
});

describe('toneText', () => {
  it('sends nothing when every control is in the default band', () => {
    expect(toneText(DEFAULT_TONE, 'chat')).toBe('');
    expect(toneText(tone({ humor: 40, irony: 60 }), 'voice')).toBe('');
  });

  it('lists only the changed controls, with their values and the limits', () => {
    const text = toneText(tone({ candor: 100 }), 'chat');
    expect(text).toContain('Franqueza 100%');
    expect(text).not.toContain('Humor');
    expect(text).toContain(SPECS.candor.phrases[4]!);
    expect(text).toContain(LIMITS);
  });

  it('adds the not-forced rule only when humor or irony is above the default', () => {
    expect(toneText(tone({ humor: 0 }), 'chat')).not.toContain(NOT_FORCED);
    expect(toneText(tone({ formality: 0 }), 'chat')).not.toContain(NOT_FORCED);
    expect(toneText(tone({ humor: 70 }), 'chat')).toContain(NOT_FORCED);
    expect(toneText(tone({ irony: 100 }), 'chat')).toContain(NOT_FORCED);
  });

  it('drops the higher detail bands in voice, which keeps replies to three sentences', () => {
    expect(toneText(tone({ detail: 100 }), 'voice')).toBe('');
    expect(toneText(tone({ detail: 100 }), 'chat')).toContain('Detalhe 100%');
    expect(toneText(tone({ detail: 0 }), 'voice')).toContain('Detalhe 0%');
  });

  it('stays short with every control at an extreme', () => {
    for (const values of [ALL_MAX, normalizeTone(Object.fromEntries(CONTROLS.map((c) => [c, 0])))]) {
      expect(toneText(values, 'chat').split(/\s+/).length).toBeLessThan(150);
    }
  });

  it('recognises the presets and mixed values', () => {
    for (const p of PRESETS) expect(presetOf(p.values)).toBe(p.key);
    expect(presetOf(tone({ humor: 90 }))).toBeNull();
  });
});

describe('store, hook and tools', () => {
  let db: SQLiteDatabase;
  let ctx: PluginContext;
  const start = (origin: TurnStartEvent['origin']): TurnStartEvent => ({ origin, model: 'a/b', instructions: 'Base', messages: [], tools: [] });
  const turnStart = toneHooks(() => NOW)['turn.start']!;
  const [set, get] = toneTools(() => NOW);

  beforeEach(async () => {
    db = openTestDb();
    await db.execAsync('CREATE TABLE plugin_schema (id TEXT PRIMARY KEY, version INTEGER NOT NULL)');
    await applyMigrations(db, CHAT_SCHEMA_ID, CHAT_MIGRATIONS);
    await applyMigrations(db, 'tone', TONE_MIGRATIONS);
    ctx = { db, notifyChanged: jest.fn(), enabledTools: async () => [] };
  });

  it('starts at the default and keeps every change', async () => {
    expect(await currentTone(db)).toEqual(DEFAULT_TONE);
    await saveTone(db, tone({ humor: 90 }), 1000);
    await saveTone(db, tone({ humor: 20 }), 2000);
    expect((await currentTone(db)).humor).toBe(20);
    expect((await toneAt(db, 1500)).humor).toBe(90);
    expect((await toneAt(db, 500)).humor).toBe(50);
  });

  it('keeps the tone a conversation began with, so its instructions never change', async () => {
    await saveTone(db, tone({ humor: 90 }), 1000);
    const c = await createConversation(db, { title: 'C', origin: 'app', now: 2000 });
    await saveTone(db, tone({ humor: 0 }), 3000);

    const added = (await turnStart(start({ source: 'chat', conversationId: c.id }), ctx)) as { addInstructions: string };
    expect(added.addInstructions).toContain('Humor 90%');
  });

  it('reads the tone now in an unsaved voice session', async () => {
    await saveTone(db, tone({ irony: 100 }), NOW - 1);
    const added = (await turnStart(start({ source: 'voice', voiceSessionId: 's1' }), ctx)) as { addInstructions: string };
    expect(added.addInstructions).toContain('Ironia 100%');
  });

  it('gives nothing to routines, titles or the memory, nor with the default tone', async () => {
    expect(await turnStart(start({ source: 'chat' }), ctx)).toBeUndefined();
    await saveTone(db, ALL_MAX, 1000);
    for (const source of ['routine', 'title', 'memory'] as const) {
      expect(await turnStart(start({ source }), ctx)).toBeUndefined();
    }
  });

  it('sets a level ("humor 90%") and replies with the new sentence', async () => {
    const r = await set.run({ control: 'humor', value: 90 }, ctx);
    expect(r.ok).toBe(true);
    expect(r.reply).toMatch(/^Humor de 50% para 90%\. Isso vale daqui em diante, no lugar do tom das instruções: /);
    expect(r.reply).toContain(SPECS.humor.phrases[4]!);
    expect(r.reply).toContain(NOT_FORCED);
    expect(r.reply).toContain(LIMITS);
    expect((await currentTone(db)).humor).toBe(90);
    expect(ctx.notifyChanged).toHaveBeenCalled();
  });

  it('moves by a delta ("menos sarcasmo") and clamps at the ends', async () => {
    await saveTone(db, tone({ irony: 80 }), 1000);
    expect((await set.run({ control: 'irony', delta: -20 }, ctx)).reply).toBe('Ironia de 80% para 60%. Daqui em diante, tom padrão, no lugar do tom das instruções.');
    await set.run({ control: 'irony', delta: -200 }, ctx);
    expect((await currentTone(db)).irony).toBe(0);
  });

  it('applies a preset ("fica sério")', async () => {
    const r = await set.run({ preset: 'serious' }, ctx);
    expect(r.reply).toMatch(/^Predefinição Sério\. Isso vale daqui em diante, no lugar do tom das instruções: /);
    expect(await currentTone(db)).toEqual(PRESETS[0].values);
    expect((await set.run({ preset: 'default' }, ctx)).reply).toBe('Predefinição Padrão. Daqui em diante, tom padrão, no lugar do tom das instruções.');
  });

  it('never hands the voice the higher detail sentence', async () => {
    const r = await set.run({ control: 'detail', value: 100 }, ctx, { callId: 'c1', origin: { source: 'voice' } });
    expect(r.reply).not.toContain(SPECS.detail.phrases[4]!);
  });

  it('refuses a bad control or both value and delta', async () => {
    expect((await set.run({ control: 'sarcasmo', value: 10 }, ctx)).ok).toBe(false);
    expect((await set.run({ control: 'humor', value: 10, delta: 10 }, ctx)).ok).toBe(false);
    expect((await set.run({ control: 'humor' }, ctx)).ok).toBe(false);
    expect(await currentTone(db)).toEqual(DEFAULT_TONE);
  });

  it('keeps tone changes out of memory and out of routines', () => {
    for (const t of [set, get]) {
      expect(t.keepOutOfMemory).toBe(true);
      expect(t.routineAction).toBeFalsy();
    }
  });

  it('reads every level back', async () => {
    await saveTone(db, tone({ humor: 90 }), 1000);
    expect((await get.run({}, ctx)).reply).toBe('Humor 90%, Ironia 50%, Franqueza 50%, Formalidade 50%, Detalhe 50%, Iniciativa 50%.');
  });
});
