import { useEffect, useMemo, useState } from 'react';
import { fetchOpenRouterModels } from '@/agent/openrouter';
import type { UsageStep } from '@/core/usage';
import { contextNow, contextWindow, lastChatStep, type ContextNow } from '@/core/usageView';

/** How full the conversation's context is now (ADR 0028), reported to the header's ring through [onContext]; `null` before the first reply. */
export function useConversationContext(steps: UsageStep[], onContext?: (context: ContextNow | null) => void): ContextNow | null {
  const last = useMemo(() => lastChatStep(steps), [steps]);
  const [modelWindow, setModelWindow] = useState<number | null>(null);
  useEffect(() => {
    let alive = true;
    contextWindow(last, fetchOpenRouterModels).then((n) => alive && setModelWindow(n));
    return () => {
      alive = false;
    };
  }, [last?.provider, last?.model]);
  const context = useMemo(() => contextNow(steps, modelWindow), [steps, modelWindow]);
  useEffect(() => onContext?.(context), [context]);
  useEffect(() => () => onContext?.(null), []);
  return context;
}
