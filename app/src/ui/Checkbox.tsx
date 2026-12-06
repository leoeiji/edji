import { View } from 'react-native';
import { speakerCorners, useTheme } from '@/theme';
import { Icon } from './Icon';

type Props = { checked: boolean; /** Checked and can't change, like an item that is always there. */ locked?: boolean };

/** The mark of a row picked in a list; the row is what's tapped. The Edji's corner: it is the app saying "picked". */
export function Checkbox({ checked, locked }: Props) {
  const t = useTheme();
  const fill = checked && !locked ? t.accent : locked ? t.surface : 'transparent';
  return (
    <View
      style={[
        { width: 24, height: 24, alignItems: 'center', justifyContent: 'center', backgroundColor: fill, borderWidth: 2, borderColor: checked && !locked ? t.accent : locked ? t.surface : t.muted },
        speakerCorners('edji', 9, 3),
      ]}
    >
      {checked && <Icon name="check" size={18} color={locked ? 'muted' : 'onAccent'} />}
    </View>
  );
}
