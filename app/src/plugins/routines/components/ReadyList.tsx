import { useState } from 'react';
import { askEdji } from '@/core/events';
import { Button, Chip, Icon, IconTile, ListItem, Row, Section, Stack, Text } from '@/ui';
import { READY_CATEGORIES, READY_ROUTINES, readyMessage, type ReadyCategory, type ReadyRoutine } from '../ready';

type Props = { onOpen(id: string): void };

const BANK_NAMES = [...new Set(READY_ROUTINES.flatMap((r) => (r.group ? [r.group] : [])))];

/**
 * Ready routines (ADR 0029, Figma 5h · B4). "Todas" lists the banks as one
 * row each, so the bank routines don't bury the rest; a bank or the "Bancos"
 * chip opens its routines. "Adicionar" opens the chat and sends the request.
 */
export function ReadyList({ onOpen }: Props) {
  const [category, setCategory] = useState<ReadyCategory | null>(null);
  const [bank, setBank] = useState<string | null>(null);
  const pick = (c: ReadyCategory | null) => {
    setCategory(c);
    setBank(null);
  };
  const row = (r: ReadyRoutine) => <ReadyRow key={r.id} routine={r} onOpen={onOpen} />;
  return (
    <>
      <Text color="muted">Adicione e ajuste depois. O Edji pergunta o que faltar.</Text>
      <Row wrap>
        <Chip label="Todas" selected={category === null} onPress={() => pick(null)} />
        {READY_CATEGORIES.map((c) => (
          <Chip key={c.id} label={c.title} selected={category === c.id} onPress={() => pick(c.id)} />
        ))}
      </Row>
      {category === null && (
        <Section title="Bancos">
          {BANK_NAMES.map((name) => (
            <ListItem
              key={name}
              title={name}
              detail="Compras no cartão, Pix recebido e Pix enviado"
              leading={<IconTile name="card" />}
              trailing={<Icon name="right" size={18} color="muted" />}
              onPress={() => {
                setCategory('banks');
                setBank(name);
              }}
              accessibilityHint={`Mostra as rotinas prontas do ${name}`}
            />
          ))}
        </Section>
      )}
      {category === 'banks' &&
        (bank ? [bank] : BANK_NAMES).map((name) => (
          <Section key={name} title={name}>
            {READY_ROUTINES.filter((r) => r.group === name).map(row)}
          </Section>
        ))}
      {READY_CATEGORIES.filter((c) => c.id !== 'banks' && (category === null || c.id === category)).map((c) => (
        <Section key={c.id} title={c.title}>
          {READY_ROUTINES.filter((r) => r.category === c.id).map(row)}
        </Section>
      ))}
    </>
  );
}

function ReadyRow({ routine: r, onOpen }: { routine: ReadyRoutine; onOpen(id: string): void }) {
  // Inside a bank's section the bank's name is already the heading.
  const title = r.group ? r.title.replace(` · ${r.group}`, '') : r.title;
  return (
    <ListItem
      title={title}
      leading={<IconTile name={r.icon} />}
      detail={
        <Stack gap="xs">
          <Text variant="caption" color="muted">
            {r.summary}
          </Text>
          <Text variant="caption" color="muted">
            {r.flow}
          </Text>
        </Stack>
      }
      onPress={() => onOpen(r.id)}
      accessibilityHint="Mostra o que a rotina faz antes de adicionar"
      trailing={
        <Button
          label="Adicionar"
          role="secondary"
          size="sm"
          onPress={() => askEdji(readyMessage(r))}
          accessibilityLabel={`Adicionar ${r.title}`}
          accessibilityHint="Abre o chat e pede ao Edji para montar a rotina"
        />
      }
    />
  );
}
