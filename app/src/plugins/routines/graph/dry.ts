import type { GraphEnv, StepResult } from './run';

/** A dry run's world (ADR 0044): the native steps answer, nothing else happens and nothing leaves the device. */
export function dryEnv(runStep: (step: object, values: Record<string, unknown>, dry: boolean) => Promise<StepResult | { outcome: 'pass'; outputs: Record<string, string | number>; unchecked: boolean }>): GraphEnv {
  const never = async (): Promise<never> => {
    throw new Error('not in a dry run');
  };
  return {
    now: Date.now,
    dry: true,
    step: async (step, values) => {
      const r = await runStep(step, values, true);
      return r.outcome === 'pass' ? { outcome: 'pass', outputs: r.outputs, ...('unchecked' in r && r.unchecked !== undefined ? { unchecked: r.unchecked } : {}) } : (r as StepResult);
    },
    action: async () => ({ outcome: 'done', detail: 'teste' }),
    tool: never,
    agent: never,
    classify: never,
    http: never,
    getVar: async () => null,
    setVar: async () => undefined,
    seen: async () => false,
    ask: async () => undefined,
  };
}
