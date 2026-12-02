import { useCallback, useEffect, useRef, useState } from 'react';
import { onChanged } from '@/core/events';
import type { PluginContext } from '@/core/plugin';
import { currentTone, saveTone } from './store';
import { presetValues, type PresetKey, type ToneControl, type ToneValues } from './tone';

/**
 * The tone screen's data: the current values, saved on every change, and
 * which control the preview shows (the last one touched).
 */
export function useTone(ctx: PluginContext) {
  const [values, setValues] = useState<ToneValues | null>(null);
  const [focus, setFocus] = useState<ToneControl>('humor');
  // Taps can come faster than the database: each save waits for the one before.
  const queue = useRef<Promise<unknown>>(Promise.resolve());

  const reload = useCallback(async () => setValues(await currentTone(ctx.db)), [ctx.db]);

  useEffect(() => {
    reload();
    return onChanged('tone', () => {
      reload();
    });
  }, [reload]);

  const save = (next: ToneValues) => {
    setValues(next);
    queue.current = queue.current.then(() => saveTone(ctx.db, next, Date.now())).catch(() => reload());
  };

  return {
    values,
    focus,
    change(control: ToneControl, value: number) {
      if (!values) return;
      setFocus(control);
      save({ ...values, [control]: value });
    },
    applyPreset(key: PresetKey) {
      save(presetValues(key));
    },
  };
}
