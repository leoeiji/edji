import { Image, ScrollView, StyleSheet } from 'react-native';
import { formatSize, type Attachment } from '@/agent/attachments';
import { radius, space, speakerCorners, useTheme } from '@/theme';
import { Icon, IconButton, Row, Stack, Text } from '@/ui';

type Props = { items: Attachment[]; onRemove(item: Attachment): void };

/** The files waiting to be sent: a thumbnail per image, a name per file, each with a button to take it off. */
export function AttachmentStrip({ items, onRemove }: Props) {
  const t = useTheme();
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.list} keyboardShouldPersistTaps="handled">
      {items.map((a) => (
        <Row key={a.uri} style={[styles.item, { backgroundColor: t.surface }, speakerCorners('you', radius.control)]}>
          {a.kind === 'image' ? (
            <Image source={{ uri: a.uri }} accessibilityLabel={a.name} style={[styles.thumb, speakerCorners('you', radius.control)]} />
          ) : (
            <>
              <Icon name="file" />
              <Stack gap="xs" style={styles.name}>
                <Text variant="label" numberOfLines={1}>
                  {a.name}
                </Text>
                <Text variant="caption" color="muted">
                  {formatSize(a.size)}
                </Text>
              </Stack>
            </>
          )}
          <IconButton role="bare" size={36} icon="close" label={`Remover ${a.name}`} onPress={() => onRemove(a)} />
        </Row>
      ))}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  list: { gap: space.sm },
  item: { minHeight: 72, paddingLeft: space.md, paddingRight: space.xs },
  thumb: { width: 56, height: 56, marginLeft: -space.xs },
  name: { maxWidth: 140 },
});
