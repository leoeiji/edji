import { useState } from 'react';
import { Screen, Segmented } from '@/ui';
import { Catalog, type CatalogKind } from './components/Catalog';
import { LiveView } from './components/LiveView';
import { RoutineDetail } from './components/RoutineDetail';
import { RoutineList } from './components/RoutineList';
import { useRoutines } from './useRoutines';

type Tab = 'routines' | 'live' | CatalogKind;

const TABS: { key: Tab; label: string }[] = [
  { key: 'routines', label: 'Rotinas' },
  { key: 'live', label: 'Ao vivo' },
  { key: 'actions', label: 'Ações' },
  { key: 'steps', label: 'Etapas' },
  { key: 'triggers', label: 'Gatilhos' },
];

/**
 * Read-only list of routines and their details (with open failures), the
 * engine at work ("Ao vivo", ADR 0019), and a catalog of the triggers, steps
 * and actions available. Only the agent creates or
 * changes routines for now (ADR 0005), so there are no edit controls here.
 */
export function RoutinesView() {
  const { data, reload } = useRoutines();
  const [selected, setSelected] = useState<string | null>(null);
  const [tab, setTab] = useState<Tab>('routines');
  if (!data) return null;

  const routine = data.routines.find((r) => r.id === selected);
  return (
    <Screen onRefresh={reload}>
      {routine ? (
        <RoutineDetail routine={routine} data={data} onBack={() => setSelected(null)} />
      ) : (
        <>
          <Segmented options={TABS} value={tab} onChange={setTab} />
          {tab === 'routines' ? (
            <RoutineList data={data} onOpen={setSelected} />
          ) : tab === 'live' ? (
            <LiveView />
          ) : (
            <Catalog kind={tab} statuses={data.statuses} />
          )}
        </>
      )}
    </Screen>
  );
}
