import { useState } from 'react';
import { Screen, Segmented } from '@/ui';
import { LiveView } from './components/LiveView';
import { ReadyDetail } from './components/ReadyDetail';
import { ReadyList } from './components/ReadyList';
import { RoutineDetail } from './components/RoutineDetail';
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
 * The person's routines and their details (with open failures), the ready
 * routines that "Adicionar" sends to the chat (ADR 0029), and the engine at
 * work ("Ao vivo", ADR 0019). Only the agent creates or changes routines
 * (ADR 0005), so there are no edit controls here.
 */
export function RoutinesView() {
  const { data, reload } = useRoutines();
  const [selected, setSelected] = useState<string | null>(null);
  const [ready, setReady] = useState<string | null>(null);
  const [tab, setTab] = useState<Tab>('routines');
  if (!data) return null;

  const routine = data.routines.find((r) => r.id === selected);
  const readyRoutine = READY_ROUTINES.find((r) => r.id === ready);
  return (
    <Screen onRefresh={reload}>
      {routine ? (
        <RoutineDetail routine={routine} data={data} onBack={() => setSelected(null)} onChanged={reload} />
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
