import { splitInput, type InputSplit } from '@/agent/composition';
import { summarize, type UsageSource, type UsageStep, type UsageSummary } from './usage';

/**
 * What the chat's context ring and the "Esta conversa" sheet show (ADR 0028),
 * from the steps of one conversation. Pure: the screen only draws it.
 */

/** Calls the person did not ask for: naming the chat, the memory and attachment notes. They stay out of the chat's totals. */
export const BACKGROUND_SOURCES: readonly UsageSource[] = ['title', 'memory', 'attachment', 'research'];

export const isBackground = (s: Pick<UsageStep, 'source'>) => BACKGROUND_SOURCES.includes(s.source);

/** Past this share of the window, the ring turns to the warning hue. */
export const CONTEXT_WARN = 0.8;

export type ContextNow = {
  /** Tokens the next step starts from: what the last one read plus what it wrote. */
  used: number;
  /** The model's window, when known. */
  window: number | null;
  /** `used / window`, capped at 1; `null` without a window. */
  share: number | null;
  /** The last step's input by part, when it was measured. */
  split: InputSplit | null;
  toolsActive: number | null;
  toolsTotal: number | null;
  /** User turns in the history the last step sent. */
  turns: number;
};

/** The newest step of the chat itself that counted tokens: the one the ring measures. */
export function lastChatStep(steps: UsageStep[]): UsageStep | null {
  return steps.findLast((s) => !isBackground(s) && !s.error && (s.inputTokens ?? 0) > 0) ?? null;
}

export function contextNow(steps: UsageStep[], window: number | null): ContextNow | null {
  const fg = steps.filter((s) => !isBackground(s) && !s.error && (s.inputTokens ?? 0) > 0);
  const last = fg.at(-1);
  if (!last) return null;
  const used = (last.inputTokens ?? 0) + (last.outputTokens ?? 0);
  const c = last.composition ?? null;
  return {
    used,
    window,
    share: window ? Math.min(1, used / window) : null,
    split: c ? splitInput(c, last.inputTokens ?? 0) : null,
    toolsActive: c?.toolsActive ?? null,
    toolsTotal: c?.toolsTotal ?? null,
    turns: new Set(fg.map((s) => s.messageId).filter((id) => id !== null && id !== undefined)).size,
  };
}

export type ProviderShare = {
  key: string;
  provider: string;
  model: string;
  steps: number;
  tokens: number;
  /** `null` when some step of it reported no price (the ChatGPT plan, a local server). */
  cost: number | null;
};

/** Foreground steps by provider and model, most tokens first. */
export function byProvider(steps: UsageStep[]): ProviderShare[] {
  const out = new Map<string, ProviderShare & { priced: boolean }>();
  for (const s of steps) {
    if (isBackground(s)) continue;
    const model = s.responseModel ?? s.model;
    const key = `${s.provider}:${model}`;
    const p = out.get(key) ?? { key, provider: s.provider, model, steps: 0, tokens: 0, cost: null, priced: true };
    p.steps++;
    p.tokens += s.totalTokens ?? (s.inputTokens ?? 0) + (s.outputTokens ?? 0);
    if (s.cost === null) p.priced = false;
    else p.cost = (p.cost ?? 0) + s.cost;
    out.set(key, p);
  }
  return [...out.values()].map(({ priced, ...p }) => ({ ...p, cost: priced ? p.cost : null })).sort((a, b) => b.tokens - a.tokens);
}

export type Background = { source: UsageSource; steps: number; tokens: number; cost: number | null };

export function background(steps: UsageStep[]): Background[] {
  return BACKGROUND_SOURCES.map((source) => {
    const own = steps.filter((s) => s.source === source);
    const u = summarize(own);
    return { source, steps: own.length, tokens: u.totalTokens, cost: u.cost };
  }).filter((b) => b.steps > 0);
}

export type ReplyUsage = { messageId: number; steps: UsageStep[]; usage: UsageSummary };

/** Each reply's foreground steps, oldest first. */
export function replies(steps: UsageStep[]): ReplyUsage[] {
  const out = new Map<number, UsageStep[]>();
  for (const s of steps) {
    if (isBackground(s) || s.messageId === null || s.messageId === undefined) continue;
    out.set(s.messageId, [...(out.get(s.messageId) ?? []), s]);
  }
  return [...out].map(([messageId, list]) => ({ messageId, steps: list, usage: summarize(list) }));
}

export type ConversationUsage = {
  usage: UsageSummary;
  /** Share of the input read from the provider's cache; `null` with no input. */
  cacheShare: number | null;
  replies: ReplyUsage[];
  providers: ProviderShare[];
  background: Background[];
  /** Median time to the first text over the replies. */
  firstOutputMedianMs: number | null;
  longest: ReplyUsage | null;
  startedAt: number | null;
};

export function conversationUsage(steps: UsageStep[]): ConversationUsage {
  const fg = steps.filter((s) => !isBackground(s));
  const usage = summarize(fg);
  const list = replies(steps);
  const firsts = list.map((r) => r.usage.firstOutputMs).filter((ms): ms is number => ms !== null).sort((a, b) => a - b);
  return {
    usage,
    cacheShare: usage.inputTokens > 0 ? usage.cacheReadTokens / usage.inputTokens : null,
    replies: list,
    providers: byProvider(steps),
    background: background(steps),
    firstOutputMedianMs: firsts.length ? firsts[Math.floor((firsts.length - 1) / 2)] : null,
    longest: list.reduce<ReplyUsage | null>((a, r) => (!a || r.usage.totalMs > a.usage.totalMs ? r : a), null),
    startedAt: fg[0]?.createdAt ?? null,
  };
}

type ModelsResponse = { data?: { id?: string; context_length?: number }[] };

/**
 * The window of the model a step went to, from OpenRouter's public list (no
 * key, nothing of the person's); `null` for the ChatGPT plan and local
 * servers, which do not say, or a model the list lacks.
 */
export async function contextWindow(step: Pick<UsageStep, 'provider' | 'model'> | null, fetchModels: () => Promise<unknown>): Promise<number | null> {
  if (!step?.provider.startsWith('openrouter')) return null;
  try {
    const body = (await fetchModels()) as ModelsResponse;
    const n = body.data?.find((m) => m.id === step.model)?.context_length;
    return typeof n === 'number' && n > 0 ? n : null;
  } catch {
    return null;
  }
}
