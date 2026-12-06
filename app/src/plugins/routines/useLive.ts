import { useCallback, useEffect, useState } from 'react';
import { AppState } from 'react-native';
import { EdjiAssistant, type EngineSnapshot } from '../../../modules/edji-assistant';
import { upsertTrace } from './live';

const EMPTY: EngineSnapshot = {
  facts: [],
  wifi: null,
  charging: null,
  timers: [],
  traces: [],
  gate: { spokenToday: 0, limit: 5, proactiveAllowed: false, agentAllowed: false },
  recording: false,
};

/** The clock and the timers move even when no signal arrives. */
const TICK_MS = 30_000;

/**
 * The engine as "Ao vivo" sees it (ADR 0019): a snapshot, then every trace as
 * it arrives or grows. Traces reach JS only while this screen listens.
 * [latest]: the id of the newest trace that arrived, to play its path.
 */
export function useLive() {
  const [snapshot, setSnapshot] = useState<EngineSnapshot | null>(null);
  const [latest, setLatest] = useState<number | null>(null);
  const [now, setNow] = useState(Date.now());

  const reload = useCallback(async () => {
    setNow(Date.now());
    if (!EdjiAssistant) return setSnapshot(EMPTY);
    try {
      setSnapshot(await EdjiAssistant.engineSnapshot());
    } catch {
      setSnapshot(EMPTY);
    }
  }, []);

  useEffect(() => {
    reload();
    const app = AppState.addEventListener('change', (s) => s === 'active' && reload());
    const tick = setInterval(reload, TICK_MS);
    const traces = EdjiAssistant?.addListener('onTrace', (trace) => {
      setSnapshot((s) => (s ? { ...s, traces: upsertTrace(s.traces, trace) } : s));
      setLatest(trace.id);
      setNow(Date.now());
    });
    return () => {
      app.remove();
      clearInterval(tick);
      traces?.remove();
    };
  }, [reload]);

  return { snapshot, latest, now, reload };
}
