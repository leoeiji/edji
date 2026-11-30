import { StyleSheet, Switch, Text, View } from 'react-native';
import { useTheme } from '@/theme';

type Props = { facts: number; events: number; learning: boolean; onLearningChange(on: boolean): void };

/** Pine card on top: what the Edji remembers, and the switch for learning from conversations. */
export function MemoryHero({ facts, events, learning, onLearningChange }: Props) {
  const t = useTheme();
  return (
    <View style={[styles.card, { backgroundColor: t.heroBg }]}>
      <View style={styles.counts}>
        <Text style={[styles.eyebrow, { color: t.heroMuted }]}>O que o Edji lembra</Text>
        <Text style={[styles.total, { color: t.heroText }]}>
          {facts} {facts === 1 ? 'fato' : 'fatos'} · {events} {events === 1 ? 'acontecimento' : 'acontecimentos'}
        </Text>
      </View>
      <View style={[styles.row, { borderTopColor: t.heroMuted }]}>
        <View style={styles.rowText}>
          <Text style={[styles.label, { color: t.heroText }]}>Aprender com as conversas</Text>
          <Text style={[styles.note, { color: t.heroMuted }]}>
            O modelo leve lê cada conversa guardada e anota o que vale lembrar. Sessões de voz não guardadas ficam de fora.
          </Text>
        </View>
        <Switch
          value={learning}
          onValueChange={onLearningChange}
          accessibilityLabel="Aprender com as conversas"
          trackColor={{ true: t.heroHi, false: t.heroMuted }}
          thumbColor={t.heroBg}
        />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  card: { borderRadius: 18, padding: 16, gap: 12 },
  counts: { gap: 2 },
  eyebrow: { fontSize: 13 },
  total: { fontSize: 22, fontWeight: '900' },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, borderTopWidth: StyleSheet.hairlineWidth, paddingTop: 12 },
  rowText: { flex: 1, gap: 2 },
  label: { fontSize: 15, fontWeight: '700' },
  note: { fontSize: 12, lineHeight: 17 },
});
