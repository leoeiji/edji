import { IconButton } from './IconButton';
import { Row, Stack } from './layout';
import { Speech } from './Card';
import { Text } from './Text';

type Props = {
  month: string;
  headline: string;
  sub?: string | null;
  stats: { label: string; value: string; strong?: boolean }[];
  onPrevious(): void;
  onNext(): void;
  canGoBack?: boolean;
  canGoNext: boolean;
};

/** Keeps "R$" on the line of its value. */
const keepMoney = (s: string) => s.replace(/R\$ /g, 'R$\u00A0');

/** The Edji telling the month: arrows to walk through months, a sentence and the totals. Opens Finanças and Uso. */
export function MonthSpeech({ month, headline, sub, stats, onPrevious, onNext, canGoBack = true, canGoNext }: Props) {
  return (
    <Speech
      top={
        <Row gap="xs">
          <IconButton role="speech" size={32} icon="left" label="Mês anterior" onPress={onPrevious} disabled={!canGoBack} />
          <Text variant="caption" color="onSpeech">
            {month.charAt(0).toUpperCase() + month.slice(1)}
          </Text>
          <IconButton role="speech" size={32} icon="right" label="Próximo mês" onPress={onNext} disabled={!canGoNext} />
        </Row>
      }
    >
      <Text variant="display" color="onSpeech">
        {keepMoney(headline)}
      </Text>
      {sub ? (
        <Text variant="caption" color="onSpeech">
          {sub}
        </Text>
      ) : null}
      <Row gap="md" align="flex-start">
        {stats.map((s) => (
          <Stack key={s.label} gap="xs" grow>
            <Text variant="caption" color="onSpeech">
              {s.label}
            </Text>
            <Text variant="speech" color={s.strong ? 'onSpeechStrong' : 'onSpeech'} tabular numberOfLines={1} adjustsFontSizeToFit>
              {s.value}
            </Text>
          </Stack>
        ))}
      </Row>
    </Speech>
  );
}
