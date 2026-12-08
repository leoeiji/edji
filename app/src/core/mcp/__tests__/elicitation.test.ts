import { onChanged } from '../../events';
import { MCP_ELICIT, answerElicitation, askElicitation, contentFromSchema, currentElicitation } from '../elicitation';

describe('contentFromSchema', () => {
  it('fills defaults, yes/no with true and the first option; leaves text empty and lists every field', () => {
    const r = contentFromSchema({
      type: 'object',
      properties: {
        ok: { type: 'boolean', title: 'Confirmo' },
        mode: { type: 'string', enum: ['a', 'b'] },
        note: { type: 'string' },
        n: { type: 'number', default: 3 },
      },
    });
    expect(r.content).toEqual({ ok: true, mode: 'a', n: 3 });
    expect(r.fields).toEqual(['Confirmo', 'mode', 'note', 'n']);
  });
  it('is empty without a schema', () => {
    expect(contentFromSchema(undefined)).toEqual({ content: {}, fields: [] });
  });
});

describe('askElicitation', () => {
  it('declines at once when no screen listens', async () => {
    expect(await askElicitation('Gmail', 'Posso?', {})).toEqual({ action: 'decline' });
  });

  it('waits for the answer and accepts with the form values', async () => {
    const off = onChanged(MCP_ELICIT, () => {});
    const p = askElicitation('Gmail', 'Ler os e-mails?', { properties: { ok: { type: 'boolean' } } });
    const cur = currentElicitation();
    expect(cur).toMatchObject({ server: 'Gmail', message: 'Ler os e-mails?', fields: ['ok'] });
    answerElicitation(cur!.id, 'accept');
    expect(await p).toEqual({ action: 'accept', content: { ok: true } });
    expect(currentElicitation()).toBeNull();
    off();
  });

  it('a decline carries no content, and a timeout counts as decline', async () => {
    const off = onChanged(MCP_ELICIT, () => {});
    const a = askElicitation('Gmail', 'x', {});
    answerElicitation(currentElicitation()!.id, 'decline');
    expect(await a).toEqual({ action: 'decline' });
    expect(await askElicitation('Gmail', 'y', {}, 5)).toEqual({ action: 'decline' });
    off();
  });
});
