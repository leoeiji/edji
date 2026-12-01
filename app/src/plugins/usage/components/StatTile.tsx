import { StyleSheet } from 'react-native';
import { radius, space, speakerCorners, useTheme } from '@/theme';
import { Stack, Text } from '@/ui';

type Props = { label: string; value: string; note: string };

/** One number of the speed section. */
export function StatTile({ label, value, note }: Props) {
  const t = useTheme();
  return (
    <Stack gap="xs" style={[styles.tile, { backgroundColor: t.bg }, speakerCorners('edji', radius.control)]}>
      <Text variant="caption" color="muted">
        {label}
      </Text>
      <Text variant="speech" tabular numberOfLines={1} adjustsFontSizeToFit>
        {value}
      </Text>
      <Text variant="caption" color="muted" tabular>
        {note}
      </Text>
    </Stack>
  );
}

const styles = StyleSheet.create({
  tile: { flexBasis: '45%', flexGrow: 1, padding: space.md },
});
