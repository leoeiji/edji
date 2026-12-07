import { useState, type ReactNode } from 'react';
import { Modal, ScrollView, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { space, useTheme } from '@/theme';
import { IconButton } from './IconButton';
import { Row } from './layout';
import { Text } from './Text';

type Props = {
  title?: string;
  onClose(): void;
  /** Draws the content at a width; the view scrolls both ways when it gets bigger than the screen. */
  children(width: number): ReactNode;
};

const STEPS = [1, 1.5, 2, 3] as const;

/**
 * Something drawn (a diagram) over the whole screen, with buttons to zoom in
 * and out and scrolling both ways to look around. Buttons rather than a pinch:
 * the app has no gesture library, and a button is reachable with TalkBack.
 */
export function ZoomView({ title, onClose, children }: Props) {
  const t = useTheme();
  const { width } = useWindowDimensions();
  const { top, bottom } = useSafeAreaInsets();
  const [step, setStep] = useState(0);
  const contentWidth = (width - space.md * 2) * STEPS[step];
  return (
    <Modal animationType="fade" onRequestClose={onClose} statusBarTranslucent navigationBarTranslucent>
      <View style={{ flex: 1, backgroundColor: t.bg, paddingTop: top, paddingBottom: bottom }}>
        <Row gap="sm" align="center" style={{ paddingHorizontal: space.md, paddingVertical: space.sm }}>
          <View style={{ flex: 1 }}>{title ? <Text variant="label" numberOfLines={2}>{title}</Text> : null}</View>
          <IconButton icon="minus" label="Diminuir" onPress={() => setStep((s) => Math.max(0, s - 1))} disabled={step === 0} />
          <IconButton icon="plus" label="Ampliar" onPress={() => setStep((s) => Math.min(STEPS.length - 1, s + 1))} disabled={step === STEPS.length - 1} />
          <IconButton icon="close" label="Fechar" onPress={onClose} role="bare" />
        </Row>
        <ScrollView contentContainerStyle={{ padding: space.md }}>
          <ScrollView horizontal contentContainerStyle={{ width: contentWidth }} showsHorizontalScrollIndicator={step > 0}>
            {children(contentWidth)}
          </ScrollView>
        </ScrollView>
      </View>
    </Modal>
  );
}
