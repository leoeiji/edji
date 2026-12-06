import { dayLabel, feedSections, isAlert, kicker, listenMinutes, speechChunks } from '../format';
import type { Post } from '../types';

const NOW = new Date(2026, 11, 6, 9, 0).getTime();
const at = (day: number, h: number) => new Date(2026, 11, day, h, 0).getTime();

const post = (id: number, createdAt: number, extra: Partial<Post> = {}): Post => ({
  id,
  createdAt,
  topic: 'Mercado',
  title: `Post ${id}`,
  summary: 's',
  thumb: null,
  featured: false,
  facts: [],
  blocks: [],
  sources: [],
  readAt: null,
  saved: false,
  feedback: 0,
  routineRunId: null,
  ...extra,
});

describe('feed format', () => {
  it('names the days and writes the kicker', () => {
    expect(dayLabel(at(6, 8), NOW)).toBe('Hoje');
    expect(dayLabel(at(5, 23), NOW)).toBe('Ontem');
    expect(dayLabel(at(3, 8), NOW)).toBe('qui, 03/12');
    expect(kicker(post(1, at(6, 8)))).toBe('MERCADO · 08:00');
  });

  it("puts today's featured post on top and groups the rest by day", () => {
    const image = { kind: 'image' as const, url: 'https://x.com/a.jpg' };
    const posts = [post(3, at(6, 8), { featured: true, thumb: image }), post(2, at(6, 7)), post(1, at(5, 21), { featured: true, thumb: image })];
    const { featured, sections } = feedSections(posts, NOW);
    expect(featured?.id).toBe(3);
    expect(sections.map((s) => [s.label, s.posts.map((p) => p.id)])).toEqual([
      ['Hoje', [2]],
      ['Ontem', [1]],
    ]);
  });

  it('marks a post with bad news as an alert', () => {
    expect(isAlert(post(1, NOW, { blocks: [{ kind: 'callout', title: 'Queda', text: 't', tone: 'bad' }] }))).toBe(true);
    expect(isAlert(post(1, NOW, { thumb: { kind: 'number', value: '−4%', tone: 'bad' } }))).toBe(true);
    expect(isAlert(post(1, NOW))).toBe(false);
  });

  it('cuts what to listen to between sentences, under the voice limit', () => {
    const text = Array.from({ length: 20 }, (_, i) => `Frase número ${i} com algumas palavras.`).join(' ');
    const chunks = speechChunks(text, 120);
    expect(chunks.every((c) => c.length <= 120 && c.endsWith('.'))).toBe(true);
    expect(chunks.join(' ')).toBe(text);
    expect(speechChunks('a'.repeat(10) + ' ' + 'b'.repeat(10), 12)).toEqual(['aaaaaaaaaa', 'bbbbbbbbbb']);
    expect(listenMinutes('palavra '.repeat(400))).toBe(3);
  });
});
