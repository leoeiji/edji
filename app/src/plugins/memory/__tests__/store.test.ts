import type { SQLiteDatabase } from 'expo-sqlite';
import { applyMigrations } from '@/core/db';
import { openTestDb } from '@/testing/nodeSqlite';
import {
  MEMORY_MIGRATIONS,
  addMemory,
  countMemories,
  deleteMemory,
  eventsBetween,
  factsBefore,
  fromBlob,
  ftsQuery,
  getEmbedding,
  isLearning,
  listMemories,
  saveEmbedding,
  searchText,
  setLearning,
  toBlob,
  updateMemoryText,
} from '../store';
import type { MemoryInput } from '../types';

jest.mock('expo-sqlite', () => ({ openDatabaseAsync: jest.fn() }));

let db: SQLiteDatabase;

beforeEach(async () => {
  db = openTestDb();
  await db.execAsync('CREATE TABLE plugin_schema (id TEXT PRIMARY KEY, version INTEGER NOT NULL)');
  await applyMigrations(db, 'memory', MEMORY_MIGRATIONS);
});

const fact = (text: string): MemoryInput => ({ kind: 'fact', text, occurredOn: null, people: [], place: null });
const event = (text: string, occurredOn: string, people: string[] = []): MemoryInput => ({ kind: 'event', text, occurredOn, people, place: null });
const meta = (now: number) => ({ source: 'auto' as const, now });

describe('memory store', () => {
  it('keeps facts and events apart, newest first', async () => {
    await addMemory(db, fact('Mora em São Paulo'), meta(1000));
    await addMemory(db, fact('Mudou para Curitiba'), meta(2000));
    await addMemory(db, event('Jantou com a Marina', '2026-11-22', ['Marina']), meta(3000));
    await addMemory(db, event('Churrasco do irmão', '2026-10-18'), meta(4000));

    expect((await listMemories(db, 'fact')).map((m) => m.text)).toEqual(['Mudou para Curitiba', 'Mora em São Paulo']);
    expect((await listMemories(db, 'event')).map((m) => m.text)).toEqual(['Jantou com a Marina', 'Churrasco do irmão']);
    expect(await countMemories(db)).toEqual({ fact: 2, event: 2 });
  });

  it('only ever adds: a newer fact does not replace the older one', async () => {
    await addMemory(db, fact('Mora em São Paulo'), meta(1000));
    await addMemory(db, fact('Mudou para Curitiba'), meta(2000));
    expect((await countMemories(db)).fact).toBe(2);
  });

  it('finds text ignoring accents and case', async () => {
    const sp = await addMemory(db, fact('Mora em São Paulo'), meta(1000));
    await addMemory(db, fact('Tem um cachorro chamado Biscoito'), meta(2000));
    expect((await searchText(db, 'sao paulo')).map((m) => m.id)).toEqual([sp.id]);
    expect((await searchText(db, 'SÃO')).map((m) => m.id)).toEqual([sp.id]);
    expect(await searchText(db, 'de a com')).toEqual([]);
  });

  it('finds an event by the people in it, and filters by kind', async () => {
    const dinner = await addMemory(db, event('Jantar no centro', '2026-11-22', ['Marina']), meta(1000));
    await addMemory(db, fact('Marina é amiga de infância'), meta(2000));
    expect((await searchText(db, 'marina', 'event')).map((m) => m.id)).toEqual([dinner.id]);
  });

  it('builds prefix queries without stopwords or quotes from the input', () => {
    expect(ftsQuery('O "restaurante" de sushi')).toBe('"restaurante"* OR "sushi"*');
    expect(ftsQuery('de a')).toBeNull();
  });

  it('reindexes the text on edit and drops the old vector', async () => {
    const m = await addMemory(db, fact('Mora em São Paulo'), meta(1000));
    await saveEmbedding(db, m.id, 'modelo/x', new Float32Array([1, 0]));
    await updateMemoryText(db, m.id, 'Mora em Curitiba', 2000);
    expect(await searchText(db, 'paulo')).toEqual([]);
    expect((await searchText(db, 'curitiba')).map((x) => x.id)).toEqual([m.id]);
    expect(await getEmbedding(db, m.id)).toBeNull();
  });

  it('forgets a memory with its vector and its index entry', async () => {
    const m = await addMemory(db, fact('Gosta de café sem açúcar'), meta(1000));
    await saveEmbedding(db, m.id, 'modelo/x', new Float32Array([1, 0]));
    expect((await deleteMemory(db, m.id))?.text).toBe('Gosta de café sem açúcar');
    expect(await searchText(db, 'cafe')).toEqual([]);
    expect(await db.getFirstAsync('SELECT COUNT(*) AS n FROM memory_embeddings')).toEqual({ n: 0 });
    expect(await deleteMemory(db, m.id)).toBeNull();
  });

  it('lists events of a period, inclusive, by person ignoring accents', async () => {
    await addMemory(db, event('Almoço com a Inês', '2026-11-01', ['Inês']), meta(1));
    await addMemory(db, event('Cinema', '2026-11-08'), meta(2));
    await addMemory(db, event('Viagem', '2026-12-01'), meta(3));
    expect((await eventsBetween(db, '2026-11-01', '2026-11-08')).map((m) => m.text)).toEqual(['Almoço com a Inês', 'Cinema']);
    expect((await eventsBetween(db, '2026-11-01', '2026-11-30', 'ines')).map((m) => m.text)).toEqual(['Almoço com a Inês']);
  });

  it('gives the facts noted before a moment, newest first, with the total', async () => {
    await addMemory(db, fact('Um'), meta(1000));
    await addMemory(db, fact('Dois'), meta(2000));
    await addMemory(db, fact('Três'), meta(3000));
    const { facts, total } = await factsBefore(db, 3000, 1);
    expect(facts.map((f) => f.text)).toEqual(['Dois']);
    expect(total).toBe(2);
  });

  it('learns from conversations unless turned off', async () => {
    expect(await isLearning(db)).toBe(true);
    await setLearning(db, false);
    expect(await isLearning(db)).toBe(false);
    await setLearning(db, true);
    expect(await isLearning(db)).toBe(true);
  });

  it('stores vectors as BLOBs and reads them back', async () => {
    const m = await addMemory(db, fact('Prefere respostas curtas'), meta(1000));
    await saveEmbedding(db, m.id, 'modelo/x', new Float32Array([0.5, -1, 2]));
    expect(Array.from((await getEmbedding(db, m.id))!.vec)).toEqual([0.5, -1, 2]);
    expect(Array.from(fromBlob(toBlob(new Float32Array([3, 4]))))).toEqual([3, 4]);
  });
});
