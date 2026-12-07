import type { SQLiteDatabase } from 'expo-sqlite';
import { runLight } from '@/agent/light';
import { createModel } from '@/agent/models';
import type { CreateModel } from '@/agent/providers';
import { loadModelSettings, type ModelSettings } from '@/agent/settings';
import { usageRecorder, type UsageOrigin } from '@/core/usage';
import { exaProvider } from './exa';
import { loadExaKey } from './keys';
import type { Light } from './pipeline';
import type { Fetch, SearchProvider } from './types';

/** What the research needs from outside: injected in tests. */
export type ResearchDeps = {
  /** Null without a key: nothing leaves the device. */
  provider(): Promise<SearchProvider | null>;
  /** Null without a light model whose provider is connected. */
  light(origin: UsageOrigin, db: SQLiteDatabase): Promise<{ light: Light; flush(): Promise<void> } | null>;
  now(): number;
};

/** The light model for one search, each call recorded in `usage_steps` with origin `research`. */
export function lightFor(settings: Pick<ModelSettings, 'connections' | 'lightModel'>, create: CreateModel, record: ReturnType<typeof usageRecorder>, origin: UsageOrigin): Light | null {
  if (!settings.lightModel) return null;
  return (instructions, prompt, signal) =>
    runLight(
      { settings, createModel: create, onStep: record.onStep, origin: { ...origin, source: 'research' }, ...(signal ? { signal } : {}) },
      instructions,
      prompt,
    );
}

export const DEFAULT_DEPS: ResearchDeps = {
  provider: async () => {
    const key = await loadExaKey();
    return key ? exaProvider(globalThis.fetch as unknown as Fetch, key) : null;
  },
  light: async (origin, db) => {
    const settings = await loadModelSettings();
    const record = usageRecorder(db, { ...origin, source: 'research' });
    const light = lightFor(settings, createModel, record, origin);
    return light ? { light, flush: record.flush } : null;
  },
  now: Date.now,
};
