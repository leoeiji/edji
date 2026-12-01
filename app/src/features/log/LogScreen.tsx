import { useEffect, useState } from 'react';
import { FlatList } from 'react-native';
import { EdjiAssistant } from '../../../modules/edji-assistant';
import { space } from '@/theme';
import { Text } from '@/ui';

/** Diagnostic log of the voice path (latencies, recognizer, inbox), newest first. */
export function LogScreen() {
  const [lines, setLines] = useState<string[]>(() => EdjiAssistant?.logLines().slice().reverse() ?? []);

  useEffect(() => {
    if (!EdjiAssistant) return;
    const sub = EdjiAssistant.addListener('onLog', ({ line }) => setLines((prev) => [line, ...prev].slice(0, 150)));
    return () => sub.remove();
  }, []);

  return (
    <FlatList
      data={lines}
      keyExtractor={(l, i) => `${i}-${l}`}
      contentContainerStyle={{ paddingHorizontal: space.xl, paddingTop: space.sm, paddingBottom: space.xxl, gap: space.sm }}
      ListEmptyComponent={<Text color="muted">Nada registrado ainda. Segure o botão lateral.</Text>}
      renderItem={({ item }) => <Text variant="mono">{item}</Text>}
    />
  );
}
