import { StyleSheet, View } from 'react-native';
import type { PluginContext } from '@/core/plugin';
import { radius, space, speakerCorners, typography, useTheme } from '@/theme';
import { Card, Level, Screen, Segmented, Speech, Text } from '@/ui';
import { bandOf, CONTROLS, PRESETS, presetOf, SPECS, type PresetKey } from './tone';
import { useTone } from './useTone';

/** The longest example (Detalhe 100%) fits in five lines of body text. */
const PREVIEW_LINES = 5;
const PRESET_OPTIONS = PRESETS.map((p) => ({ key: p.key, label: p.label }));

/**
 * The tone of voice (ADR 0017): a preview on top that answers the same
 * request at the level of the last control touched, the presets, and one
 * level per control. Fixed layout: the preview keeps its height whatever
 * the reply, and nothing moves as the values change.
 */
export function ToneView({ ctx }: { ctx: PluginContext }) {
  const t = useTheme();
  const tone = useTone(ctx);
  const { values, focus } = tone;
  if (!values) return null;

  const spec = SPECS[focus];
  const preset = presetOf(values);

  return (
    <Screen>
      <View style={[styles.ask, { backgroundColor: t.surface }, speakerCorners('you', radius.control)]}>
        <Text numberOfLines={2}>{spec.example.ask}</Text>
      </View>
      <Speech
        top={
          <Text variant="caption" color="onSpeech">
            {`${spec.name} ${values[focus]}%`}
          </Text>
        }
      >
        <Text color="onSpeech" numberOfLines={PREVIEW_LINES} style={styles.reply}>
          {spec.example.replies[bandOf(values[focus])]}
        </Text>
      </Speech>
      <Text variant="caption" color="muted">
        Vale a partir da próxima conversa. Por voz: "Edji, humor 90%".
      </Text>

      <Segmented<PresetKey | 'custom'> kind="choice" options={PRESET_OPTIONS} value={preset ?? 'custom'} onChange={(k) => k !== 'custom' && tone.applyPreset(k)} />

      <Card gap="xl">
        {CONTROLS.map((c) => (
          <Level key={c} label={SPECS[c].name} value={values[c]} low={SPECS[c].low} high={SPECS[c].high} onChange={(v) => tone.change(c, v)} />
        ))}
      </Card>

      <Text variant="caption" color="muted">
        Em dinheiro, aprovações, erros, saúde e comida, o Edji fica neutro, seja qual for o tom.
      </Text>
    </Screen>
  );
}

const styles = StyleSheet.create({
  ask: { alignSelf: 'flex-end', maxWidth: '85%', paddingHorizontal: space.lg, paddingVertical: space.md },
  reply: { minHeight: typography.body.lineHeight * PREVIEW_LINES },
});
