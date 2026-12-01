import type { ReactNode } from 'react';
import { StyleSheet } from 'react-native';
import { TOUCH, type ColorRole } from '@/theme';
import { Row, Stack } from './layout';
import { Text } from './Text';
import { Toggle } from './Toggle';
import { Touchable } from './Touchable';

type Props = {
  title: string;
  detail?: ReactNode;
  detailColor?: ColorRole;
  leading?: ReactNode;
  trailing?: ReactNode;
  onPress?: () => void;
  /** Lines before the title or the detail is cut. */
  titleLines?: number;
  detailLines?: number;
  align?: 'center' | 'flex-start';
  accessibilityHint?: string;
  accessibilityLabel?: string;
};

/** A title with a detail below, and something on either side. Rows of settings, servers, entries, memories. */
export function ListItem({ title, detail, detailColor = 'muted', leading, trailing, onPress, titleLines, detailLines, align = 'center', ...a11y }: Props) {
  const body = (
    <Row gap="md" align={align} style={styles.row}>
      {leading}
      <Stack gap="xs" grow>
        <Text variant="label" numberOfLines={titleLines}>
          {title}
        </Text>
        {typeof detail === 'string' ? (
          <Text variant="caption" color={detailColor} numberOfLines={detailLines}>
            {detail}
          </Text>
        ) : (
          detail
        )}
      </Stack>
      {trailing}
    </Row>
  );
  return onPress ? (
    <Touchable onPress={onPress} {...a11y}>
      {body}
    </Touchable>
  ) : (
    body
  );
}

type SwitchProps = { title: string; detail?: string; value: boolean; onChange(value: boolean): void; disabled?: boolean; label?: string };

/** A setting that is on or off. */
export function SwitchItem({ title, detail, value, onChange, disabled, label = title }: SwitchProps) {
  return <ListItem title={title} detail={detail} trailing={<Toggle value={value} onChange={onChange} disabled={disabled} label={label} />} />;
}

/** A name on the left and its value on the right. */
export function KeyValue({ label, value, note, mono }: { label: string; value: string; note?: string; mono?: boolean }) {
  return (
    <Row gap="lg" align="baseline">
      <Text variant="caption" color="muted">
        {label}
      </Text>
      <Text variant={mono ? 'mono' : 'label'} align="right" tabular grow selectable numberOfLines={3}>
        {value}
        {note ? <Text variant="caption" color="muted">{`  ·  ${note}`}</Text> : null}
      </Text>
    </Row>
  );
}

const styles = StyleSheet.create({ row: { minHeight: TOUCH - 4 } });
