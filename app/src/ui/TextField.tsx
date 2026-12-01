import { useId, useState, type ReactNode } from 'react';
import { TextInput, View, type TextInputProps } from 'react-native';
import { radius, space, speakerCorners, TOUCH, typography, useTheme } from '@/theme';
import { Button } from './Button';
import { Stack } from './layout';
import { Text } from './Text';

type Props = Omit<TextInputProps, 'style' | 'placeholderTextColor'> & {
  /** Shown above. Without one, give an `accessibilityLabel`. */
  label?: string;
  hint?: ReactNode;
  /** Hides the text, with a button to show it. */
  secret?: boolean;
  /** Sits on a card, so it takes the screen's color. */
  onCard?: boolean;
  /** Fixed-width text, for instructions. */
  mono?: boolean;
  /** Height of a multiline field, in dp. */
  minHeight?: number;
  maxHeight?: number;
  /** Takes the free space of a row. */
  grow?: boolean;
};

/** A text box with its label and hint. The person's words, so the straight corner is on the right. */
export function TextField({ label, hint, secret, onCard, mono, minHeight = TOUCH, maxHeight, grow, multiline, ...input }: Props) {
  const t = useTheme();
  const id = useId();
  const [shown, setShown] = useState(false);
  return (
    <Stack gap="sm" grow={grow}>
      {label && (
        <Text variant="label" nativeID={id}>
          {label}
        </Text>
      )}
      <View
        style={[
          { minHeight, flexDirection: 'row', alignItems: multiline ? 'flex-start' : 'center', backgroundColor: onCard ? t.bg : t.surface, paddingLeft: space.lg, paddingRight: secret ? space.xs : space.lg },
          speakerCorners('you', radius.control),
        ]}
      >
        <TextInput
          accessibilityLabelledBy={label ? id : undefined}
          textAlignVertical={multiline && minHeight > TOUCH ? 'top' : 'center'}
          {...input}
          multiline={multiline}
          secureTextEntry={secret && !shown}
          placeholderTextColor={t.muted}
          style={[mono ? typography.mono : typography.body, { flex: 1, minHeight, maxHeight, paddingVertical: space.md, color: t.text, includeFontPadding: false }]}
        />
        {secret && <Button role="text" size="sm" label={shown ? 'Ocultar' : 'Mostrar'} onPress={() => setShown((v) => !v)} />}
      </View>
      {hint && (typeof hint === 'string' ? <Text variant="caption" color="muted">{hint}</Text> : hint)}
    </Stack>
  );
}
