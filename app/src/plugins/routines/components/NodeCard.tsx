import { View } from 'react-native';
import { familyLook, radius, space, speakerCorners, useTheme } from '@/theme';
import { Icon, Text, Touchable, type IconName } from '@/ui';
import type { Family } from '../graph/family';

/** `aceso`: the path a run took; `falha`: where it broke; `pulado`: not reached. */
export type NodeState = 'normal' | 'aceso' | 'falha' | 'pulado';

type Props = {
  family: Family;
  icon: IconName;
  title: string;
  detail?: string;
  state?: NodeState;
  width: number;
  selected?: boolean;
  onPress?(): void;
};

/**
 * A node of the graph (Figma 5m.0 "Grafo/Nó"): the family's tile, the name and one mono line. Straight corner at
 * the bottom left, like everything the Edji says.
 */
export function NodeCard({ family, icon, title, detail, state = 'normal', width, selected, onPress }: Props) {
  const t = useTheme();
  const look = familyLook(t, family);
  const failed = state === 'falha';
  const body = (
    <View
      style={[
        {
          width,
          height: 52,
          flexDirection: 'row',
          alignItems: 'center',
          gap: 10,
          paddingLeft: 10,
          paddingRight: 12,
          borderWidth: 1.5,
          borderColor: failed ? t.danger : t.accent,
          backgroundColor: failed ? t.surface : state === 'aceso' ? t.surface : t.bg,
          opacity: state === 'pulado' ? 0.45 : 1,
        },
        speakerCorners('edji', 14, 3),
        selected && { borderWidth: 4, borderColor: t.onAccent },
      ]}
    >
      <View style={{ width: 38, height: 38, borderRadius: radius.tile, alignItems: 'center', justifyContent: 'center', backgroundColor: look.tile }}>
        <Icon name={icon} size={20} tint={failed ? t.danger : look.ink} />
      </View>
      <View style={{ flex: 1, gap: 1 }}>
        <Text variant="graphName" numberOfLines={1} color={failed ? 'danger' : 'text'}>
          {title}
        </Text>
        {detail ? (
          <Text variant="graphDetail" numberOfLines={1} color="muted">
            {detail}
          </Text>
        ) : null}
      </View>
    </View>
  );
  if (!onPress) return body;
  return (
    <Touchable onPress={onPress} accessibilityLabel={detail ? `${title}, ${detail}` : title} accessibilityHint="Abre os ajustes do passo" hitSlop={space.xs}>
      {body}
    </Touchable>
  );
}
