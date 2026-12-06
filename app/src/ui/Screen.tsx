import { useState, type ReactNode } from 'react';
import { RefreshControl, ScrollView, View } from 'react-native';
import { useBackHandler } from './useBackHandler';
import { useKeyboardInset } from './useKeyboardInset';
import { space, useTheme } from '@/theme';
import { Icon } from './Icon';
import { Row } from './layout';
import { Text } from './Text';
import { Touchable } from './Touchable';

type Props = {
  children: ReactNode;
  /** Pull to refresh. */
  onRefresh?: () => Promise<void>;
  /** Stays pinned below what scrolls, like the screen's one main button. */
  footer?: ReactNode;
};

/** A scrolling screen: the app's margins, room for the keyboard and pull to refresh. */
export function Screen({ children, onRefresh, footer }: Props) {
  const t = useTheme();
  const keyboard = useKeyboardInset();
  const [refreshing, setRefreshing] = useState(false);
  const refresh = async () => {
    setRefreshing(true);
    await onRefresh?.();
    setRefreshing(false);
  };
  const scroll = (
    <ScrollView
      style={footer ? { flex: 1 } : { marginBottom: keyboard }}
      contentContainerStyle={{ paddingHorizontal: space.xl, paddingTop: space.sm, paddingBottom: space.xxl * 2, gap: space.md }}
      keyboardShouldPersistTaps="handled"
      refreshControl={onRefresh && <RefreshControl refreshing={refreshing} onRefresh={refresh} />}
    >
      {children}
    </ScrollView>
  );
  if (!footer) return scroll;
  return (
    <View style={{ flex: 1, marginBottom: keyboard }}>
      {scroll}
      <View style={{ paddingHorizontal: space.xl, paddingVertical: space.md, backgroundColor: t.bg }}>{footer}</View>
    </View>
  );
}

/** Goes back to the list a detail came from; Android's back does the same while it is shown. */
export function BackLink({ label, onPress }: { label: string; onPress(): void }) {
  useBackHandler(onPress);
  return (
    <Touchable onPress={onPress} hitSlop={12} accessibilityLabel={`Voltar para ${label}`} style={{ alignSelf: 'flex-start' }}>
      <Row gap="xs">
        <Icon name="left" size={20} />
        <Text variant="label">{label}</Text>
      </Row>
    </Touchable>
  );
}
