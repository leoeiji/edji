import { useState, type ReactNode } from 'react';
import { RefreshControl, ScrollView } from 'react-native';
import { useKeyboardInset } from './useKeyboardInset';
import { space } from '@/theme';
import { Icon } from './Icon';
import { Row } from './layout';
import { Text } from './Text';
import { Touchable } from './Touchable';

type Props = { children: ReactNode; /** Pull to refresh. */ onRefresh?: () => Promise<void> };

/** A scrolling screen: the app's margins, room for the keyboard and pull to refresh. */
export function Screen({ children, onRefresh }: Props) {
  const keyboard = useKeyboardInset();
  const [refreshing, setRefreshing] = useState(false);
  const refresh = async () => {
    setRefreshing(true);
    await onRefresh?.();
    setRefreshing(false);
  };
  return (
    <ScrollView
      style={{ marginBottom: keyboard }}
      contentContainerStyle={{ paddingHorizontal: space.xl, paddingTop: space.sm, paddingBottom: space.xxl * 2, gap: space.md }}
      keyboardShouldPersistTaps="handled"
      refreshControl={onRefresh && <RefreshControl refreshing={refreshing} onRefresh={refresh} />}
    >
      {children}
    </ScrollView>
  );
}

/** Goes back to the list a detail came from. */
export function BackLink({ label, onPress }: { label: string; onPress(): void }) {
  return (
    <Touchable onPress={onPress} hitSlop={12} accessibilityLabel={`Voltar para ${label}`} style={{ alignSelf: 'flex-start' }}>
      <Row gap="xs">
        <Icon name="left" size={20} />
        <Text variant="label">{label}</Text>
      </Row>
    </Touchable>
  );
}
