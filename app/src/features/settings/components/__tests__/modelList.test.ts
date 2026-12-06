import type { ModelOption, ProviderModels } from '@/agent/providers';
import { filterModels, priceLabel } from '../modelList';

const m = (provider: ModelOption['provider'], id: string, name = id): ModelOption => ({ ref: `${provider}:${id}`, provider, id, name, input: null, output: null, image: null });

const lists: ProviderModels[] = [
  { provider: 'chatgpt', status: 'ok', models: [m('chatgpt', 'gpt-a', 'GPT A'), m('chatgpt', 'gpt-a-mini', 'GPT A mini')] },
  { provider: 'openrouter', status: 'ok', models: [m('openrouter', 'anthropic/claude-sonnet', 'Claude Sonnet'), m('openrouter', 'google/gemini-flash', 'Gemini Flash'), m('openrouter', 'x/y')] },
  { provider: 'local', status: 'failed', message: 'models 500' },
];

describe('filterModels', () => {
  it('searches every provider at once by any words of the name or id', () => {
    const groups = filterModels(lists, 'mini gpt', null, null, 10);
    expect(groups.map((g) => [g.provider, g.models.map((x) => x.id)])).toEqual([
      ['chatgpt', ['gpt-a-mini']],
      ['openrouter', []],
      ['local', []],
    ]);
    expect(filterModels(lists, 'anthropic', null, null, 10)[1].models.map((x) => x.id)).toEqual(['anthropic/claude-sonnet']);
  });

  it('keeps a failed provider visible with its reason', () => {
    expect(filterModels(lists, '', null, null, 10)[2]).toMatchObject({ status: 'failed', message: 'models 500' });
  });

  it('shows one provider when asked', () => {
    expect(filterModels(lists, '', 'openrouter', null, 10).map((g) => g.provider)).toEqual(['openrouter']);
  });

  it('cuts long lists, counts the rest and always keeps the current model', () => {
    const [, or] = filterModels(lists, '', null, 'openrouter:x/y', 1);
    expect(or.models.map((x) => x.id)).toEqual(['x/y', 'anthropic/claude-sonnet']);
    expect(or.hidden).toBe(1);
  });
});

describe('priceLabel', () => {
  it('shows dollars per million in Brazilian decimals', () => {
    expect(priceLabel({ input: 3, output: 15 })).toBe('US$ 3 / 15');
    expect(priceLabel({ input: 0.3, output: 2.5 })).toBe('US$ 0,30 / 2,5');
    expect(priceLabel({ input: null, output: null })).toBeNull();
  });
});
