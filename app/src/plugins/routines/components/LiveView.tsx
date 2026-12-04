import { useState } from 'react';
import { useWindowDimensions } from 'react-native';
import { space } from '@/theme';
import { Card, Dial, FlowMap, Section, Stack, Text } from '@/ui';
import { clock } from '@/core/dates';
import { DIAL_RINGS, FLOW_ROWS, NETWORK_ROW, QUIET, cameToNothing, minuteOfDay, outcomeText, ringOf, signalText, stopCounts, stopsOf, todayTraces } from '../live';
import { useLive } from '../useLive';
import { usePlayback } from '../usePlayback';
import { LiveLists } from './LiveLists';

const STRONG = new Set(['porteiro']);
const BOUNDARIES = { [NETWORK_ROW]: 'sai do aparelho' };

/**
 * "Ao vivo" (ADR 0019): the engine at work, read only. The dial holds the
 * day's signals and timers; the map lights the path of the newest signal, or
 * of the one tapped. Every block stays in place, with "—" when empty.
 */
export function LiveView() {
  const { snapshot, latest, now } = useLive();
  const { width } = useWindowDimensions();
  const [picked, setPicked] = useState<number | null>(null);
  const traces = snapshot ? todayTraces(snapshot.traces, now) : [];
  const shown = traces.find((t) => t.id === (picked ?? latest)) ?? traces[0] ?? null;
  const lit = usePlayback(shown ? stopsOf(shown) : [], `${shown?.id ?? 'none'}:${shown?.branches.map((b) => b.path.length).join(',') ?? ''}`);
  const counts = stopCounts(traces);

  const marks = [
    ...traces.map((t) => ({
      key: `t${t.id}`,
      minute: minuteOfDay(t.at),
      ring: ringOf(t.kind),
      hollow: cameToNothing(t),
      label: `${clock(t.at)}, ${signalText(t)}: ${outcomeText(t)}`,
    })),
    ...(snapshot?.timers ?? [])
      .filter((x) => x.at - now < 24 * 60 * 60 * 1000)
      .map((x) => ({ key: `x${x.id}`, minute: minuteOfDay(x.at), ring: 0, hollow: true, label: `${clock(x.at)}, ${x.label}` })),
  ];

  const pick = (id: number) => setPicked(id);

  return (
    <Stack gap="lg">
      <Card>
        <Stack gap="sm">
          <Text variant="label">Relógio do dia</Text>
          <Dial
            size={Math.min(width - space.xxl * 3, 320)}
            rings={DIAL_RINGS}
            marks={marks}
            now={minuteOfDay(now)}
            quiet={QUIET}
            title={clock(now)}
            subtitle={`${traces.length} ${traces.length === 1 ? 'sinal' : 'sinais'} hoje`}
            onMark={(key) => key.startsWith('t') && pick(Number(key.slice(1)))}
          />
          <Text variant="caption" color="muted">
            Fora: despertadores. Para dentro: lugar, Wi-Fi, Bluetooth, notificação, apps. Vazado: não deu em nada. Pontilhado: silêncio das 22h às 8h.
          </Text>
        </Stack>
      </Card>

      <Section title="Caminho">
        <FlowMap
          rows={FLOW_ROWS.map((row) => row.map((s) => ({ ...s, count: counts[s.key] })))}
          lit={lit}
          strong={STRONG}
          boundaries={BOUNDARIES}
        />
        <Text variant="caption" color={shown ? 'text' : 'muted'}>
          {shown ? `${clock(shown.at)} · ${signalText(shown)} → ${outcomeText(shown)}` : 'Esperando o primeiro sinal de hoje.'}
        </Text>
      </Section>

      <LiveLists snapshot={snapshot} traces={traces} now={now} onPick={pick} />
    </Stack>
  );
}
