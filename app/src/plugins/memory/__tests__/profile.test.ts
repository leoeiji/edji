import { MAX_PROFILE_CHARS, profileText, todayLine } from '../profile';
import type { Memory } from '../types';

const NOW = new Date(2026, 10, 29, 10, 0).getTime(); // domingo, 29/11/2026

function fact(id: number, text: string, createdAt: number): Memory {
  return { id, kind: 'fact', text, occurredOn: null, people: [], place: null, source: 'auto', conversationId: null, messageId: null, createdAt, updatedAt: createdAt };
}

describe('profileText', () => {
  it('is empty without facts: the date comes from the core\'s "agora" line, live every turn', () => {
    expect(todayLine(NOW)).toBe('domingo, 29/11/2026 (2026-11-29)');
    expect(profileText([], 0)).toBe('');
    expect(profileText([fact(1, 'Mora em São Paulo', NOW)], 1)).not.toContain('Hoje é');
  });

  it('lists facts oldest first, so the newer of two that disagree comes last', () => {
    const newestFirst = [fact(2, 'Mudou para Curitiba', new Date(2026, 9, 14).getTime()), fact(1, 'Mora em São Paulo', new Date(2026, 2, 2).getTime())];
    const text = profileText(newestFirst, 2);
    expect(text).toContain('vale o mais novo');
    expect(text.indexOf('2026-03-02 Mora em São Paulo')).toBeLessThan(text.indexOf('2026-10-14 Mudou para Curitiba'));
    expect(text).not.toContain('Há mais');
  });

  it('keeps the newest facts within the size cap and points at search for the rest', () => {
    const long = 'x'.repeat(200);
    const newestFirst = Array.from({ length: 30 }, (_, i) => fact(30 - i, `${30 - i} ${long}`, NOW - i * 1000));
    const text = profileText(newestFirst, 45);
    const lines = text.split('\n').filter((l) => l.startsWith('- '));
    expect(lines.join('\n').length).toBeLessThanOrEqual(MAX_PROFILE_CHARS);
    expect(lines[lines.length - 1]).toContain('30 x'); // the newest made it, last
    expect(text).toContain(`Há mais ${45 - lines.length} fatos antigos: memory__search encontra.`);
  });
});
