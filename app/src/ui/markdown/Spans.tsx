import { Fragment } from 'react';
import { Linking, Text as RNText } from 'react-native';
import { typography, useTheme } from '@/theme';
import type { Inline } from './parse';

/** The spans of a block, as nested text: each one changes only what it must (the parent sets the rest). [bold]: the parent is already bold. */
export function Spans({ nodes, bold = false }: { nodes: Inline[]; bold?: boolean }) {
  const t = useTheme();
  return (
    <>
      {nodes.map((n, i) => {
        switch (n.t) {
          case 'text':
            return <Fragment key={i}>{n.text}</Fragment>;
          case 'strong':
            return (
              <RNText key={i} style={bold ? undefined : typography.label}>
                <Spans nodes={n.children} bold />
              </RNText>
            );
          case 'em':
            return (
              <RNText key={i} style={{ fontStyle: 'italic' }}>
                <Spans nodes={n.children} bold={bold} />
              </RNText>
            );
          case 'del':
            return (
              <RNText key={i} style={{ textDecorationLine: 'line-through' }}>
                <Spans nodes={n.children} bold={bold} />
              </RNText>
            );
          case 'code':
            return (
              <RNText key={i} style={[typography.mono, { backgroundColor: t.surface }]}>
                {n.text}
              </RNText>
            );
          case 'link':
            return (
              <RNText
                key={i}
                accessibilityRole="link"
                style={{ color: t.accent, textDecorationLine: 'underline' }}
                onPress={() => Linking.openURL(n.href).catch(() => {})}
              >
                <Spans nodes={n.children} bold={bold} />
              </RNText>
            );
        }
      })}
    </>
  );
}
