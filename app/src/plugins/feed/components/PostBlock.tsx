import { Linking, View } from 'react-native';
import { radius, space, speakerCorners, useTheme } from '@/theme';
import { Bars, Icon, Picture, Row, Stack, Text, Touchable } from '@/ui';
import { toneColor } from '../format';
import type { Block, Cite } from '../types';
import { DiagramBlock } from './DiagramBlock';
import { FactsStrip } from './FactsStrip';

const open = (url?: string) => url && Linking.openURL(url).catch(() => {});

/** The source numbers after a text, matching the "Fontes" list (ADR 0031). */
function Cites({ cite }: { cite?: Cite }) {
  if (!cite?.length) return null;
  return (
    <Text variant="caption" color="muted">
      {` [${cite.join(', ')}]`}
    </Text>
  );
}

/** One block of an open post, drawn with the design system's pieces. */
export function PostBlock({ block: b }: { block: Block }) {
  const t = useTheme();
  switch (b.kind) {
    case 'text':
      return (
        <Text selectable>
          {b.text}
          <Cites cite={b.cite} />
        </Text>
      );
    case 'heading':
      return (
        <Text variant="speech" style={{ marginTop: space.sm }}>
          {b.text}
        </Text>
      );
    case 'numbers':
      return <FactsStrip facts={b.items} />;
    case 'table':
      return (
        <Stack gap="sm">
          {b.rows.map((r, i) => (
            <Row key={i} gap="md" style={i > 0 ? { borderTopWidth: 1, borderTopColor: t.surface, paddingTop: space.sm } : undefined}>
              <Stack gap="xs" grow>
                <Text variant="label">{r.label}</Text>
                {r.detail && (
                  <Text variant="caption" color="muted">
                    {r.detail}
                  </Text>
                )}
              </Stack>
              <Text variant="label" color={toneColor(r.tone)} tabular>
                {r.value}
              </Text>
            </Row>
          ))}
        </Stack>
      );
    case 'list':
      return (
        <Stack gap="md">
          {b.items.map((it, i) => (
            <Touchable key={i} onPress={() => open(it.url)} disabled={!it.url} accessibilityRole={it.url ? 'link' : 'text'}>
              <Row gap="md" align="flex-start">
                <Text variant="label" color="muted" tabular>
                  {b.numbered ? `${i + 1}.` : '•'}
                </Text>
                <Stack gap="xs" grow>
                  <Text variant="label">{it.title}</Text>
                  {it.detail && (
                    <Text variant="caption" color="muted">
                      {it.detail}
                    </Text>
                  )}
                </Stack>
                {it.url && <Icon name="right" size={16} color="muted" />}
              </Row>
            </Touchable>
          ))}
        </Stack>
      );
    case 'callout':
      return (
        <View style={[{ backgroundColor: t.surface, padding: space.lg, gap: space.xs, borderLeftWidth: 4, borderLeftColor: t[toneColor(b.tone)] }, speakerCorners('edji', radius.corner * 3)]}>
          <Text variant="label" color={b.tone === 'bad' ? 'danger' : 'text'}>
            {b.title}
          </Text>
          <Text variant="caption">
            {b.text}
            <Cites cite={b.cite} />
          </Text>
        </View>
      );
    case 'quote':
      return (
        <Stack gap="xs" style={{ borderLeftWidth: 3, borderLeftColor: t.accent, paddingLeft: space.lg }}>
          <Text variant="speech">“{b.text}”</Text>
          {b.by && (
            <Text variant="caption" color="muted">
              {b.by}
            </Text>
          )}
        </Stack>
      );
    case 'timeline':
      return (
        <Stack gap="sm">
          {b.items.map((it, i) => (
            <Row key={i} gap="md" align="flex-start">
              <Text variant="label" tabular style={{ minWidth: 56 }}>
                {it.when}
              </Text>
              <Text grow>{it.text}</Text>
            </Row>
          ))}
        </Stack>
      );
    case 'chart':
      return (
        <Stack gap="xs">
          <Bars values={b.values} height={96} highlightFrom={b.highlightFrom} color={b.tone === 'bad' ? 'danger' : 'accent'} />
          {b.caption && (
            <Text variant="caption" color="muted">
              {b.caption}
            </Text>
          )}
        </Stack>
      );
    case 'diagram':
      return <DiagramBlock block={b} />;
    case 'image':
      return (
        <Stack gap="xs">
          <Picture uri={b.url} height={180} label={b.caption} />
          {b.caption && (
            <Text variant="caption" color="muted">
              {b.caption}
            </Text>
          )}
        </Stack>
      );
  }
}
