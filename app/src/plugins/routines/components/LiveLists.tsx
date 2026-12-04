import type { EngineSnapshot, EngineTrace } from '../../../../modules/edji-assistant';
import { KeyValue, Row, Section, Stack, Text, Touchable } from '@/ui';
import { clock } from '@/core/dates';
import { gateRows, outcomeText, signalText, stateRows, timerRows, type LiveRow } from '../live';

type Props = {
  snapshot: EngineSnapshot | null;
  /** Today's traces, newest first. */
  traces: EngineTrace[];
  now: number;
  onPick(traceId: number): void;
};

const SIGNAL_ROWS = 6;

/** The lists under the map: the state, the gate, the next timers and today's signals. Fixed rows, "—" when empty. */
export function LiveLists({ snapshot, traces, now, onPick }: Props) {
  const gate = snapshot?.gate;
  return (
    <Stack gap="lg">
      <Section title="Estado agora">
        {stateRows(snapshot ?? { facts: [], wifi: null, charging: null }).map((r) => (
          <KeyValue key={r.label} label={r.label} value={r.value} />
        ))}
      </Section>

      <Section title="Porteiro">
        <KeyValue
          label="Falas do Edji hoje"
          value={gate ? `${gate.spokenToday} de ${gate.limit}${gate.proactiveAllowed ? '' : ' · falar sozinho desligado'}` : '—'}
        />
        <Rows rows={gateRows(traces)} size={3} />
      </Section>

      <Section title="Próximos despertadores">
        <Rows rows={timerRows(snapshot?.timers ?? [], now)} size={3} />
      </Section>

      <Section title="Sinais de hoje">
        {Array.from({ length: SIGNAL_ROWS }, (_, i) => {
          const t = traces[i];
          if (!t) return <Line key={`empty${i}`} row={null} />;
          return (
            <Touchable key={t.id} onPress={() => onPick(t.id)} accessibilityLabel={`Ver o caminho de ${signalText(t)}`}>
              <Line row={{ time: clock(t.at), text: signalText(t), detail: outcomeText(t) }} />
            </Touchable>
          );
        })}
      </Section>
    </Stack>
  );
}

function Rows({ rows, size }: { rows: LiveRow[]; size: number }) {
  return (
    <>
      {Array.from({ length: size }, (_, i) => (
        <Line key={i} row={rows[i] ?? null} />
      ))}
    </>
  );
}

function Line({ row }: { row: LiveRow | null }) {
  return (
    <Row gap="md" align="flex-start">
      <Text variant="caption" color="muted" tabular>
        {row?.time ?? '—'}
      </Text>
      <Stack gap="xs" grow>
        <Text variant="caption" numberOfLines={1}>
          {row?.text ?? '—'}
        </Text>
        {row ? (
          <Text variant="caption" color="muted" numberOfLines={2}>
            {row.detail}
          </Text>
        ) : null}
      </Stack>
    </Row>
  );
}
