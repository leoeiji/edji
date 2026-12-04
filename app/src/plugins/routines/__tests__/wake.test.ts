import { WAKE_REPLIES, wakeTool, type WakeBackend } from '../tools';

jest.mock('../../../../modules/edji-assistant', () => ({ EdjiAssistant: null }));

const NOW = new Date(2026, 11, 4, 15, 0).getTime();

function setup(allowed = true, problem: string | null = null) {
  const backend: WakeBackend = { isProactiveAllowed: jest.fn(() => allowed), scheduleWake: jest.fn(async () => problem) };
  return { tool: wakeTool(() => backend, () => NOW), backend };
}
const call = { callId: 'c1', origin: { source: 'chat' as const, conversationId: 7 } };

describe('routines.wake_at', () => {
  it('marks a local time and answers in the conversation it was asked in', async () => {
    const { tool, backend } = setup();
    const r = await tool.run({ at: '2026-12-05T09:00', request: 'ver se a entrega chegou' }, {} as never, call);
    expect(backend.scheduleWake).toHaveBeenCalledWith(new Date(2026, 11, 5, 9, 0).getTime(), 'ver se a entrega chegou', 7);
    expect(r.ok).toBe(true);
  });

  it('needs the opt-in to speak alone', async () => {
    const { tool, backend } = setup(false);
    expect(await tool.run({ at: '2026-12-05T09:00', request: 'x' }, {} as never, call)).toEqual({ ok: false, reply: WAKE_REPLIES.optInOff });
    expect(backend.scheduleWake).not.toHaveBeenCalled();
  });

  it('refuses a time in the past or malformed, and reports what the device refused', async () => {
    expect(await setup().tool.run({ at: '2026-12-04T09:00', request: 'x' }, {} as never, call)).toEqual({ ok: false, reply: WAKE_REPLIES.badTime });
    expect(await setup().tool.run({ at: 'amanhã', request: 'x' }, {} as never, call)).toEqual({ ok: false, reply: WAKE_REPLIES.badTime });
    expect(await setup(true, 'Já há 20 lembretes marcados.').tool.run({ at: '2026-12-05T09:00', request: 'x' }, {} as never, call)).toEqual({
      ok: false,
      reply: 'Já há 20 lembretes marcados.',
    });
  });
});
