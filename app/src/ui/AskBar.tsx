import { useState } from 'react';
import { TextInput, View } from 'react-native';
import { radius, space, typography, useTheme } from '@/theme';
import { Icon } from './Icon';
import { Touchable } from './Touchable';

type Props = {
  placeholder: string;
  /** Describes the field for a screen reader. */
  label: string;
  /** What was typed, trimmed; empty when the button is tapped with nothing typed. */
  onSend(text: string): void;
};

/**
 * A command bar pinned at the bottom of a screen (Figma 5h · B1, 5i · A1):
 * one line to say something to the Edji, and the button that sends it.
 */
export function AskBar({ placeholder, label, onSend }: Props) {
  const t = useTheme();
  const [text, setText] = useState('');
  const send = () => {
    const said = text.trim();
    setText('');
    onSend(said);
  };
  return (
    <View
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        gap: space.sm,
        backgroundColor: t.surface,
        borderRadius: radius.corner * 2,
        paddingLeft: space.lg,
        paddingRight: space.sm,
        minHeight: 52,
      }}
    >
      <TextInput
        value={text}
        onChangeText={setText}
        onSubmitEditing={send}
        returnKeyType="send"
        placeholder={placeholder}
        placeholderTextColor={t.muted}
        accessibilityLabel={label}
        style={[typography.body, { flex: 1, color: t.text, paddingVertical: space.md, includeFontPadding: false }]}
      />
      <Touchable
        onPress={send}
        accessibilityLabel={text.trim() ? 'Mandar ao Edji' : 'Abrir conversa com o Edji'}
        style={{ width: 36, height: 36, borderRadius: radius.corner * 1.5, backgroundColor: t.accent, alignItems: 'center', justifyContent: 'center' }}
      >
        <Icon name={text.trim() ? 'send' : 'chat'} size={18} color="bg" />
      </Touchable>
    </View>
  );
}
