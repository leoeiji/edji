import type { SQLiteDatabase } from 'expo-sqlite';
import { applyMigrations } from '@/core/db';
import { openTestDb } from '@/testing/nodeSqlite';
import { cosine, embeddingText, hybridSearch, indexMissing, rrf, similarTo, type Embedder } from '../search';
import { MEMORY_MIGRATIONS, addMemory, getEmbedding, updateMemoryText } from '../store';
import { fold, type MemoryInput } from '../types';

jest.mock('expo-sqlite', () => ({ openDatabaseAsync: jest.fn() }));

/** Meaning, faked: each group of words is one dimension, so "sushi" is close to "restaurante". */
const GROUPS = [
  ['jantou', 'jantar', 'restaurante', 'sushi', 'japones', 'comi'],
  ['medico', 'consulta', 'dentista'],
  ['cachorro', 'biscoito', 'pet'],
  ['mora', 'mudou', 'cidade', 'curitiba'],
];

function fakeEmbedder(model = 'fake/v1') {
  const calls: string[][] = [];
  const embedder: Embedder = {
    model,
    async embed(values) {
      calls.push(values);
      return values.map((v) => {
        const words = fold(v).split(/[^a-z]+/);
        return Float32Array.from([...GROUPS.map((g) => (words.some((w) => g.includes(w)) ? 1 : 0)), 0.01]);
      });
    },
  };
  return { embedder, calls };
}

const failing: Embedder = { model: 'fake/v1', embed: async () => null };

let db: SQLiteDatabase;

beforeEach(async () => {
  db = openTestDb();
  await db.execAsync('CREATE TABLE plugin_schema (id TEXT PRIMARY KEY, version INTEGER NOT NULL)');
  await applyMigrations(db, 'memory', MEMORY_MIGRATIONS);
});

const fact = (text: string): MemoryInput => ({ kind: 'fact', text, occurredOn: null, people: [], place: null });
const add = (input: MemoryInput, now = 1) => addMemory(db, input, { source: 'auto', now });

describe('ranking', () => {
  it('fuses lists by reciprocal rank, so agreement wins', () => {
    expect(rrf([[1, 2, 3], [3, 1]])).toEqual([1, 3, 2]);
    expect(rrf([[], [7]])).toEqual([7]);
  });

  it('measures cosine similarity', () => {
    expect(cosine(new Float32Array([1, 0]), new Float32Array([1, 0]))).toBeCloseTo(1);
    expect(cosine(new Float32Array([1, 0]), new Float32Array([0, 1]))).toBeCloseTo(0);
    expect(cosine(new Float32Array([1]), new Float32Array([1, 0]))).toBe(0);
  });

  it('embeds the people and place with the text', () => {
    expect(embeddingText({ text: 'Jantar', people: ['Marina', 'Caio'], place: 'Centro' })).toBe('Jantar; com Marina, Caio; em Centro');
  });
});

describe('hybridSearch', () => {
  it('uses only the full-text index without an embedder', async () => {
    const m = await add(fact('Jantou num restaurante japonês'));
    expect((await hybridSearch(db, 'restaurante')).map((x) => x.id)).toEqual([m.id]);
    expect(await hybridSearch(db, 'sushi')).toEqual([]);
  });

  it('finds by meaning what no word matches, indexing as it goes', async () => {
    const dinner = await add({ kind: 'event', text: 'Jantou com a Marina', occurredOn: '2026-11-22', people: ['Marina'], place: null });
    await add(fact('Tem um cachorro chamado Biscoito'));
    const { embedder, calls } = fakeEmbedder();
    const found = await hybridSearch(db, 'sushi', { embedder });
    expect(found[0].id).toBe(dinner.id);
    expect(calls[0]).toHaveLength(2); // both memories got vectors first
    expect(calls[1]).toEqual(['sushi']);
  });

  it('falls back to full text when the embedder fails', async () => {
    const m = await add(fact('Consulta no dentista na terça'));
    expect((await hybridSearch(db, 'dentista', { embedder: failing })).map((x) => x.id)).toEqual([m.id]);
  });
});

describe('indexMissing', () => {
  it('embeds new and edited memories, and again for a new model', async () => {
    const a = await add(fact('Mora em São Paulo'));
    const v1 = fakeEmbedder('fake/v1');
    expect(await indexMissing(db, v1.embedder)).toBe(1);
    expect(await indexMissing(db, v1.embedder)).toBe(0);
    await updateMemoryText(db, a.id, 'Mudou para Curitiba', 2);
    expect(await indexMissing(db, v1.embedder)).toBe(1);
    const v2 = fakeEmbedder('fake/v2');
    expect(await indexMissing(db, v2.embedder)).toBe(1);
    expect((await getEmbedding(db, a.id))?.model).toBe('fake/v2');
  });

  it('stores nothing when the embedder fails', async () => {
    await add(fact('Mora em São Paulo'));
    expect(await indexMissing(db, failing)).toBe(0);
  });
});

describe('similarTo', () => {
  it('lists close memories from stored vectors, never itself or far ones', async () => {
    const sp = await add(fact('Mora em São Paulo'));
    const ctba = await add(fact('Mudou para Curitiba'));
    await add(fact('Tem um cachorro chamado Biscoito'));
    expect(await similarTo(db, sp.id)).toEqual([]); // no vector yet: no network here
    await indexMissing(db, fakeEmbedder().embedder);
    expect((await similarTo(db, sp.id)).map((m) => m.id)).toEqual([ctba.id]);
  });
});
