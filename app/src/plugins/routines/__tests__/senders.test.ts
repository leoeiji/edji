import { describeRoutine } from '../describe';
import { actionPermissions } from '../requirements';
import { DRAFT_ERRORS, parseRoutineDraft } from '../schema';
import { describeTestCase } from '../tools';

/** Issue #25 / ADR 0021: notifications filtered by sender and spoken aloud. Names are made up. */
const ctx = { placeIds: [], tools: [] };
const chat = { kind: 'notification', packageName: 'com.example.chat', appLabel: 'Chat' };
const car = { kind: 'when', id: 'in_car', all: [{ is: 'bluetooth', address: '4C:11:22:33:44:9A', name: 'Carro' }] };
const speak = { kind: 'speak', text: '{input.notification_sender} disse: {input.notification_message}' };

const reason = (input: unknown) => {
  const r = parseRoutineDraft(input, ctx);
  return r.ok ? null : r.reason;
};

describe('senders and speak', () => {
  it('accepts "no carro, me fala as mensagens da Ana" with the headset route by default', () => {
    const r = parseRoutineDraft(
      { name: 'Ana no carro', trigger: { ...chat, senders: [' Ana ', 'Ana'] }, steps: [car], actions: [speak] },
      ctx,
    );
    expect(r.ok && r.draft.trigger).toEqual({ ...chat, senders: ['Ana'] });
    expect(r.ok && r.draft.actions).toEqual([{ ...speak, route: 'headset' }]);
  });

  it('keeps no senders when none are given, so every notification of the app fires', () => {
    const r = parseRoutineDraft({ name: 'x', trigger: { ...chat, senders: [] }, actions: [speak] }, ctx);
    expect(r.ok && r.draft.trigger).toEqual(chat);
  });

  it('rejects bad senders, routes and speech', () => {
    expect(reason({ name: 'x', trigger: { ...chat, senders: Array.from({ length: 11 }, (_, i) => `P${i}`) }, actions: [speak] })).toBe(
      DRAFT_ERRORS.badSenders,
    );
    expect(reason({ name: 'x', trigger: { ...chat, senders: [' '] }, actions: [speak] })).toBe(DRAFT_ERRORS.badSenders);
    expect(reason({ name: 'x', trigger: { ...chat, senders: 'Ana' }, actions: [speak] })).toBe(DRAFT_ERRORS.badSenders);
    expect(reason({ name: 'x', trigger: chat, actions: [{ ...speak, route: 'speaker' }] })).toBe(DRAFT_ERRORS.badRoute);
    expect(reason({ name: 'x', trigger: chat, actions: [{ kind: 'speak', text: ' ' }] })).toBe(DRAFT_ERRORS.noSpeech);
    expect(reason({ name: 'x', trigger: chat, actions: [{ kind: 'speak', text: 'a'.repeat(301) }] })).toBe(DRAFT_ERRORS.longSpeech);
    expect(reason({ name: 'x', trigger: chat, actions: [{ kind: 'speak', text: '{input.nope}' }] })).toMatch('não existe');
  });

  it('describes the routine in Portuguese', () => {
    expect(
      describeRoutine(
        {
          trigger: { kind: 'notification', packageName: 'com.example.chat', appLabel: 'Chat', senders: ['Ana', 'Bruno'] },
          actions: [{ kind: 'speak', text: 'Ana disse oi', route: 'headset' }],
        },
        { placeName: () => undefined },
      ),
    ).toBe('Ao chegar notificação do Chat de Ana e Bruno, falar “Ana disse oi” no fone ou no carro.');
  });

  it('needs no permission to speak', () => {
    expect(actionPermissions({ kind: 'speak', text: 'x', route: 'any' })).toEqual([]);
  });

  it('shows what a dry run would say', () => {
    expect(
      describeTestCase({ label: 'amostra 1', outcome: 'run', values: {}, actions: [{ kind: 'speak', text: 'Ana disse: oi' }] }),
    ).toBe('amostra 1: passou · falar "Ana disse: oi"');
    expect(describeTestCase({ label: 'amostra 2', outcome: 'skip', step: 'remetente' })).toBe('amostra 2: ignorado na etapa remetente');
  });
});
