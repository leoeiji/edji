import { useCallback, useEffect, useState } from 'react';
import { onChanged, takeTarget, targetTopic } from '@/core/events';
import { Screen, Segmented } from '@/ui';
import { LiveView } from './components/LiveView';
import { ReadyDetail } from './components/ReadyDetail';
import { ReadyList } from './components/ReadyList';
import { RoutineScreen } from './components/RoutineScreen';
import { RoutineList } from './components/RoutineList';
import { READY_ROUTINES } from './ready';
import { useRoutines } from './useRoutines';

type Tab = 'routines' | 'ready' | 'live';

const TABS: { key: Tab; label: string }[] = [
  { key: 'routines', label: 'Rotinas' },
  { key: 'ready', label: 'Prontas' },
  { key: 'live', label: 'Ao vivo' },
];

/**
 * The person's routines, each opened as a graph (ADR 0044) with its runs and open failures, the ready
 * routines that "Adicionar" sends to the chat (ADR 0029), and the engine at
 * work ("Ao vivo", ADR 0019). Only the agent creates or changes routines
 * (ADR 0005), so there are no edit controls here.
 */
export function RoutinesView() {
  const { data, reload } = useRoutines();
  const [selected, setSelected] = useState<string | null>(null);
  const [ready, setReady] = useState<string | null>(null);
  const [tab, setTab] = useState<Tab>('routines');
  const [test, setTest] = useState(false);

  // A card of the chat or a deep link leaves "<id>" or "<id>/test" for this screen to open.
  const openPending = useCallback(() => {
    const target = takeTarget('routines');
    if (!target) return;
    const [id, mode] = target.split('/');
    setSelected(id);
    setTest(mode === 'test');
    setReady(null);
    setTab('routines');
  }, []);
  useEffect(() => {
    openPending();
    return onChanged(targetTopic('routines'), openPending);
  }, [openPending]);
  if (!data) return null;

  const routine = data.routines.find((r) => r.id === selected);
  const readyRoutine = READY_ROUTINES.find((r) => r.id === ready);
  return (
    <Screen onRefresh={reload}>
      {routine ? (
        <RoutineScreen key={`${routine.id}${test}`} routine={routine} data={data} initialTest={test} onBack={() => { setSelected(null); setTest(false); }} onChanged={reload} />
      ) : readyRoutine ? (
        <ReadyDetail routine={readyRoutine} statuses={data.statuses} onBack={() => setReady(null)} />
      ) : (
        <>
          <Segmented options={TABS} value={tab} onChange={setTab} />
          {tab === 'routines' ? (
            <RoutineList data={data} onOpen={setSelected} onReady={() => setTab('ready')} />
          ) : tab === 'ready' ? (
            <ReadyList onOpen={setReady} />
          ) : (
            <LiveView />
          )}
        </>
      )}
    </Screen>
  );
}
