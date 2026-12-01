import type { ReactNode } from 'react';
import { Modal, Pressable, ScrollView, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useKeyboardInset } from './useKeyboardInset';
import { radius, space, useTheme } from '@/theme';
import { Text } from './Text';

type Props = { onClose(): void; title?: string; children: ReactNode; /** Stays below what scrolls, like the buttons. */ footer?: ReactNode };

/** A bottom sheet over the dimmed screen. Tapping outside or going back closes it. */
export function Sheet({ onClose, title, children, footer }: Props) {
  const t = useTheme();
  const { bottom } = useSafeAreaInsets();
  const keyboard = useKeyboardInset();
  return (
    <Modal transparent animationType="slide" onRequestClose={onClose} statusBarTranslucent navigationBarTranslucent>
      <Pressable style={{ flex: 1, backgroundColor: t.scrim }} onPress={onClose} accessibilityRole="button" accessibilityLabel="Fechar" />
      <View style={{ backgroundColor: t.scrim }}>
        <View
          style={{
            maxHeight: '100%',
            backgroundColor: t.bg,
            borderTopLeftRadius: radius.sheet,
            borderTopRightRadius: radius.sheet,
            paddingTop: space.md,
            paddingBottom: space.lg + bottom + keyboard,
            gap: space.md,
          }}
        >
          <View style={{ alignSelf: 'center', width: 44, height: 4, borderRadius: 2, backgroundColor: t.muted, opacity: 0.4 }} />
          <ScrollView style={{ flexGrow: 0, maxHeight: 520 }} contentContainerStyle={{ paddingHorizontal: space.xl, paddingVertical: space.sm, gap: space.md }} keyboardShouldPersistTaps="handled">
            {title && <Text variant="title">{title}</Text>}
            {children}
          </ScrollView>
          {footer && <View style={{ paddingHorizontal: space.xl }}>{footer}</View>}
        </View>
      </View>
    </Modal>
  );
}

/** A picture (or anything) over the whole dimmed screen; a tap closes it. */
export function Lightbox({ onClose, label, children }: { onClose(): void; label: string; children: ReactNode }) {
  const t = useTheme();
  return (
    <Modal transparent animationType="fade" onRequestClose={onClose} statusBarTranslucent navigationBarTranslucent>
      <Pressable style={{ flex: 1, padding: space.md, backgroundColor: t.scrim }} onPress={onClose} accessibilityRole="button" accessibilityLabel={label}>
        {children}
      </Pressable>
    </Modal>
  );
}
