import { useState } from 'react';
import { Image, StyleSheet } from 'react-native';
import { badgeOf, formatSize, type Attachment } from '@/agent/attachments';
import { radius, speakerCorners, useTheme } from '@/theme';
import { Icon, Lightbox, ListItem, Stack, Touchable } from '@/ui';

/** The files of a sent message: images as pictures (tap to see one whole), the rest as lines. */
export function AttachmentList({ items }: { items: Attachment[] }) {
  const t = useTheme();
  const [open, setOpen] = useState<Attachment | null>(null);
  return (
    <Stack>
      {items.map((a) =>
        a.kind === 'image' ? (
          <Touchable key={a.uri} onPress={() => setOpen(a)} accessibilityRole="imagebutton" accessibilityLabel={`Abrir imagem ${a.name}`}>
            <Image source={{ uri: a.uri }} style={[styles.image, { backgroundColor: t.bg }, speakerCorners('you', radius.control)]} resizeMode="cover" />
          </Touchable>
        ) : (
          <Stack key={a.uri} style={styles.file} accessible accessibilityLabel={`Arquivo ${a.name}, ${formatSize(a.size)}`}>
            <ListItem title={a.name} titleLines={1} detail={`${badgeOf(a.name)} · ${formatSize(a.size)}`} leading={<Icon name="file" />} />
          </Stack>
        ),
      )}
      {open && (
        <Lightbox onClose={() => setOpen(null)} label="Fechar imagem">
          <Image source={{ uri: open.uri }} style={styles.full} resizeMode="contain" accessibilityLabel={open.name} />
        </Lightbox>
      )}
    </Stack>
  );
}

const styles = StyleSheet.create({
  image: { width: 220, height: 150 },
  file: { width: 220 },
  full: { width: '100%', height: '100%' },
});
