import { FILE_PART_CHARS, measureStep, splitInput, type Composition } from '@/agent/composition';
import { failedStepMetrics } from '@/agent/metrics';
import type { UsageStep } from '../usage';
import { contextNow, contextWindow, conversationUsage, lastChatStep } from '../usageView';

let id = 0;
function step(over: Partial<UsageStep> = {}): UsageStep {
  id++;
  return {
    ...failedStepMetrics({ callId: `c${id}`, stepNumber: 0, provider: 'openrouter.chat', modelId: 'anthropic/claude-sonnet-5' }, '', 1000),
    error: null,
    finishReason: 'stop',
    inputTokens: 1000,
    outputTokens: 100,
    totalTokens: 1100,
    id,
    createdAt: 1_000 + id,
    source: 'chat',
    conversationId: 1,
    messageId: 10,
    ...over,
  };
}

const composition: Composition = { systemChars: 1000, toolsChars: 6000, toolsActive: 40, toolsTotal: 60, historyChars: 3000, fileParts: 0 };

describe('composition', () => {
  it('measures what a step sends, files apart', () => {
    const c = measureStep('Você é o Edji.', [{ name: 'a__b', description: 'Faz.', parameters: { type: 'object' } }], 3, [
      { role: 'user', content: 'oi' },
      { role: 'user', content: [{ type: 'text', text: 'olha' }, { type: 'file', data: 'xx', mediaType: 'image/png' }] },
    ]);
    expect(c).toEqual({ systemChars: 14, toolsChars: 4 + 4 + 17, toolsActive: 1, toolsTotal: 3, historyChars: 6, fileParts: 1 });
  });

  it('shares the input out by size, adding up to the total', () => {
    expect(splitInput(composition, 1000)).toEqual({ system: 100, tools: 600, history: 300, files: 0 });
    const odd = splitInput({ ...composition, fileParts: 1 }, 997);
    expect(odd.system + odd.tools + odd.history + odd.files).toBe(997);
    expect(odd.files).toBe(Math.round((FILE_PART_CHARS / 13_000) * 997));
    expect(splitInput(composition, 0)).toEqual({ system: 0, tools: 0, history: 0, files: 0 });
  });
});

describe('the context ring', () => {
  it('measures the last chat step, not the background ones after it', () => {
    const steps = [step({ inputTokens: 5000, outputTokens: 200, composition }), step({ source: 'title', inputTokens: 300 }), step({ source: 'memory', messageId: null })];
    expect(lastChatStep(steps)?.inputTokens).toBe(5000);
    const c = contextNow(steps, 20_000)!;
    expect(c).toMatchObject({ used: 5200, window: 20_000, share: 0.26, toolsActive: 40, toolsTotal: 60, turns: 1 });
    expect(c.split).toEqual({ system: 500, tools: 3000, history: 1500, files: 0 });
  });

  it('has no share without a window, and nothing before a reply', () => {
    expect(contextNow([step()], null)).toMatchObject({ used: 1100, share: null, split: null });
    expect(contextNow([step({ source: 'title' })], 1000)).toBeNull();
    expect(contextNow([step({ error: 'falhou', inputTokens: null })], 1000)).toBeNull();
  });

  it('reads the window from OpenRouter only', async () => {
    const list = async () => ({ data: [{ id: 'anthropic/claude-sonnet-5', context_length: 200_000 }] });
    expect(await contextWindow(step(), list)).toBe(200_000);
    expect(await contextWindow(step({ model: 'outro' }), list)).toBeNull();
    expect(await contextWindow(step({ provider: 'chatgpt.responses' }), list)).toBeNull();
    expect(await contextWindow(step(), async () => Promise.reject(new Error('offline')))).toBeNull();
  });
});

describe('the conversation sheet', () => {
  it('keeps the background out of the totals and lists it apart', () => {
    const steps = [
      step({ messageId: 10, inputTokens: 1000, cacheReadTokens: 600, cost: 0.01, firstOutputMs: 900, stepMs: 2000 }),
      step({ messageId: 10, inputTokens: 1200, cacheReadTokens: 1000, cost: 0.01, stepMs: 1000 }),
      step({ messageId: 12, provider: 'chatgpt.responses', model: 'gpt-5.5', inputTokens: 800, cost: null, firstOutputMs: 500, stepMs: 900 }),
      step({ source: 'title', messageId: null, inputTokens: 300, outputTokens: 5, totalTokens: 305, cost: 0.0001 }),
      step({ source: 'attachment', messageId: 9, inputTokens: 900, outputTokens: 20, totalTokens: 920 }),
    ];
    const u = conversationUsage(steps);
    expect(u.usage).toMatchObject({ steps: 3, inputTokens: 3000, cacheReadTokens: 1600 });
    expect(u.cacheShare).toBeCloseTo(1600 / 3000);
    expect(u.replies.map((r) => [r.messageId, r.steps.length])).toEqual([
      [10, 2],
      [12, 1],
    ]);
    expect(u.providers.map((p) => [p.provider, p.steps, p.cost])).toEqual([
      ['openrouter.chat', 2, 0.02],
      ['chatgpt.responses', 1, null],
    ]);
    expect(u.background.map((b) => [b.source, b.tokens])).toEqual([
      ['title', 305],
      ['attachment', 920],
    ]);
    expect(u.firstOutputMedianMs).toBe(500);
    expect(u.longest?.messageId).toBe(10);
  });
});
