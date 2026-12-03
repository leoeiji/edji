import { useCallback, useEffect, useState } from 'react';
import { AppState } from 'react-native';
import { EdjiAssistant } from '../../../modules/edji-assistant';
import { addDays, dayKey, dayRange } from '@/core/dates';
import { requestPermission } from '@/core/devicePermissions';
import { onChanged } from '@/core/events';
import type { PluginContext } from '@/core/plugin';
import { NATIVE_SIGNALS } from './native';
import { isSharing, setSharing } from './store';
import type { DeviceContext, DeviceSignal } from './types';

/** Today's and yesterday's signals, at most this many: the screen is a look, the agent reads the rest. */
const LIST_LIMIT = 300;

type Data = { now: number; context: DeviceContext | null; signals: DeviceSignal[]; sharing: boolean; appUsage: boolean };

/**
 * The Contexto screen's data (ADR 0018): now, today's and yesterday's
 * signals, the switch for sending the line to the agent and whether "Acesso
 * ao uso" is granted. Reloads when the person comes back from the settings.
 */
export function useContextData(ctx: PluginContext) {
  const [data, setData] = useState<Data | null>(null);

  const reload = useCallback(async () => {
    const now = Date.now();
    const [since] = dayRange(addDays(dayKey(now), -1)) ?? [now];
    const [context, signals, sharing] = await Promise.all([
      NATIVE_SIGNALS.currentContext(),
      NATIVE_SIGNALS.recentSignals(since, LIST_LIMIT, []),
      isSharing(ctx.db),
    ]);
    const appUsage = EdjiAssistant?.permissionStatus?.(['usage_access'])?.usage_access === 'granted';
    setData({ now, context, signals, sharing, appUsage });
  }, [ctx.db]);

  useEffect(() => {
    reload();
    const off = onChanged('context', () => {
      reload();
    });
    const sub = AppState.addEventListener('change', (s) => s === 'active' && reload());
    return () => {
      off();
      sub.remove();
    };
  }, [reload]);

  return {
    data,
    async setSharing(on: boolean) {
      await setSharing(ctx.db, on);
      ctx.notifyChanged();
    },
    grantAppUsage: () => requestPermission('usage_access'),
    async clear() {
      await EdjiAssistant?.clearSignals?.();
      ctx.notifyChanged();
    },
  };
}
