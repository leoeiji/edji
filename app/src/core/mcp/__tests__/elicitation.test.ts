import { onChanged } from '../../events';
import { MCP_ELICIT, answerElicitation, askElicitation, choiceFromSchema, contentFromSchema, currentElicitation } from '../elicitation';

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
    expect(r.content).toEqual({ ok: true, n: 3 });
    expect(r.fields).toEqual(['Confirmo', 'mode', 'note', 'n']);
  });
  it("reads Google's approval_choice as options with their labels", () => {
    const schema = { type: 'object', required: ['approval_choice'], properties: { approval_choice: { type: 'string', title: 'Permitir?', enum: ['ALLOW_ONCE', 'ALLOW_TOOL_ALWAYS', 'DENY_ONCE'], enumNames: ['Permitir uma vez', 'Sempre para esta ferramenta', 'Negar'] } } };
    expect(choiceFromSchema(schema)).toEqual({
      key: 'approval_choice',
      title: 'Permitir?',
      options: [
        { value: 'ALLOW_ONCE', label: 'Permitir uma vez' },
        { value: 'ALLOW_TOOL_ALWAYS', label: 'Sempre para esta ferramenta' },
        { value: 'DENY_ONCE', label: 'Negar' },
      ],
    });
    expect(choiceFromSchema({ properties: { ok: { type: 'boolean' } } })).toBeNull();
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

  it('with options, sends the picked value, and never guesses one', async () => {
    const off = onChanged(MCP_ELICIT, () => {});
    const schema = { properties: { approval_choice: { type: 'string', enum: ['ALLOW_ONCE', 'DENY_ONCE'] } } };
    const a = askElicitation('Gmail', 'Enviar?', schema);
    answerElicitation(currentElicitation()!.id, 'accept', 'ALLOW_ONCE');
    expect(await a).toEqual({ action: 'accept', content: { approval_choice: 'ALLOW_ONCE' } });
    const b = askElicitation('Gmail', 'Enviar?', schema);
    answerElicitation(currentElicitation()!.id, 'accept');
    expect(await b).toEqual({ action: 'decline' });
    const c = askElicitation('Gmail', 'Enviar?', schema);
    answerElicitation(currentElicitation()!.id, 'accept', 'NOT_AN_OPTION');
    expect(await c).toEqual({ action: 'decline' });
    off();
  });
});
