import { useState } from 'react';
import { askEdji } from '@/core/events';
import { missingPermissions } from '@/core/permissions';
import { useTheme } from '@/theme';
import { Chip, Dot, Icon, IconButton, IconTile, ListItem, Row, Section, Speech, Stack, Text, TextField } from '@/ui';
import { GROUP_TITLES, lastRunLabel, newRoutineMessage, routineFlow, routineGroup, routineIcon, type RoutineFilter, type RoutineGroup } from '../panel';
import { placeNameIn } from '../places';
import { READY_ROUTINES } from '../ready';
import { requiredPermissions } from '../requirements';
import type { Routine } from '../types';
import type { RoutinesData } from '../useRoutines';

type Props = { data: RoutinesData; onOpen(id: string): void; onReady(): void };

type Item = { routine: Routine; group: RoutineGroup };

const ORDER: RoutineGroup[] = ['attention', 'on', 'off'];

/**
 * Every routine, grouped by what it needs from the person (ADR 0029, Figma 5h
 * · B1): attention first, then on, then off. Below, the ready routines and a
 * field that sends a new routine to the chat, where the agent builds it.
 */
export function RoutineList({ data, onOpen, onReady }: Props) {
  const [filter, setFilter] = useState<RoutineFilter>('all');
  const items: Item[] = data.routines.map((r) => {
    const missing = missingPermissions(requiredPermissions(r), data.statuses);
    const failures = data.failures.filter((f) => f.routineId === r.id).length;
    return { routine: r, group: routineGroup(r, missing, failures) };
  });
  const attention = items.filter((i) => i.group === 'attention').length;
  const edji = items.filter((i) => i.routine.createdBy === 'edji').length;
  const shown = items.filter((i) => filter === 'all' || (filter === 'attention' ? i.group === 'attention' : i.routine.createdBy === 'edji'));
  const ctx = { placeName: placeNameIn(data) };

  return (
    <>
      {items.length === 0 ? (
        <Speech>
          <Text variant="speech" color="onSpeech">
            Nenhuma rotina ainda.
          </Text>
          <Text color="onSpeech">Comece de uma pronta, ou descreva a sua aqui embaixo. Ex.: “quando eu entrar no carro, abre o Spotify”.</Text>
        </Speech>
      ) : (
        <Row wrap>
          <Chip label={`Todas ${items.length}`} selected={filter === 'all'} onPress={() => setFilter('all')} />
          {attention > 0 && <Chip label={`Atenção ${attention}`} selected={filter === 'attention'} onPress={() => setFilter('attention')} />}
          {edji > 0 && <Chip label={`Do Edji ${edji}`} selected={filter === 'edji'} onPress={() => setFilter('edji')} />}
        </Row>
      )}
      {ORDER.map((group) => {
        const rows = shown.filter((i) => i.group === group);
        if (rows.length === 0) return null;
        return (
          <Section key={group} title={GROUP_TITLES[group]} note={String(rows.length)}>
            {rows.map(({ routine: r }) => (
              <ListItem
                key={r.id}
                title={r.name}
                detail={`${routineFlow(r, ctx)}${r.createdBy === 'edji' ? ' · do Edji' : ''}`}
                detailLines={1}
                leading={<IconTile name={routineIcon(r)} />}
                trailing={<LastRun at={r.lastRunAt} group={group} />}
                onPress={() => onOpen(r.id)}
                accessibilityHint="Abre a rotina"
              />
            ))}
          </Section>
        );
      })}
      <ListItem
        title="Ver rotinas prontas"
        trailing={
          <Row gap="xs">
            <Text variant="caption" color="muted">
              {READY_ROUTINES.length} modelos
            </Text>
            <Icon name="right" size={18} color="muted" />
          </Row>
        }
        onPress={onReady}
        accessibilityHint="Abre a aba Prontas"
      />
      <NewRoutine />
    </>
  );
}

/** The time of the last run and a dot: red when the routine needs attention, hollow when it is off. */
function LastRun({ at, group }: { at: number | null; group: RoutineGroup }) {
  const t = useTheme();
  return (
    <Row gap="sm">
      <Text variant="caption" color={group === 'attention' ? 'danger' : 'muted'} tabular>
        {lastRunLabel(at)}
      </Text>
      <Dot color={group === 'attention' ? t.danger : group === 'on' ? t.accent : t.muted} size={8} hollow={group === 'off'} />
    </Row>
  );
}

/** "Nova rotina, ou descreva…": what the person types goes to the chat as a request (ADR 0029). */
function NewRoutine() {
  const [text, setText] = useState('');
  const send = () => {
    if (!text.trim()) return;
    askEdji(newRoutineMessage(text));
    setText('');
  };
  return (
    <Stack gap="xs">
      <Row gap="sm">
        <TextField
          value={text}
          onChangeText={setText}
          placeholder="Nova rotina, ou descreva…"
          accessibilityLabel="Nova rotina"
          returnKeyType="send"
          onSubmitEditing={send}
          grow
        />
        <IconButton icon="send" label="Pedir ao Edji" role="primary" onPress={send} disabled={!text.trim()} />
      </Row>
      <Text variant="caption" color="muted">
        Vai para o chat. O Edji monta a rotina e pergunta o que faltar.
      </Text>
    </Stack>
  );
}
