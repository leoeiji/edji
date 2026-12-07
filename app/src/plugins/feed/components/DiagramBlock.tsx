import { useMemo, useState } from 'react';
import { View } from 'react-native';
import { Button, Stack, Text, ZoomView } from '@/ui';
import { diagramText, type Diagram } from '../diagram';
import { layoutDiagram } from '../diagramLayout';
import { DiagramSvg } from './DiagramSvg';

/** Taller than this on the phone (in the diagram's units), or with this many boxes, it gets "Ampliar". */
const BIG_HEIGHT = 420;
const BIG_NODES = 6;

/**
 * The `diagram` block (ADR 0031, 0032): the title, the diagram drawn in SVG
 * at the width of the post, the caption, and, for a big one, "Ampliar", which
 * opens it over the whole screen with zoom.
 */
export function DiagramBlock({ block }: { block: Diagram }) {
  const scene = useMemo(() => layoutDiagram(block), [block]);
  const label = useMemo(() => diagramText(block), [block]);
  const [width, setWidth] = useState(0);
  const [open, setOpen] = useState(false);
  const big = scene.height > BIG_HEIGHT || block.nodes.length >= BIG_NODES;
  return (
    <Stack gap="sm">
      {block.title && <Text variant="label">{block.title}</Text>}
      <View onLayout={(e) => setWidth(e.nativeEvent.layout.width)}>{width > 0 && <DiagramSvg scene={scene} width={width} label={label} />}</View>
      {block.caption && (
        <Text variant="caption" color="muted">
          {block.caption}
        </Text>
      )}
      {big && <Button label="Ampliar" role="text" size="sm" onPress={() => setOpen(true)} accessibilityHint="Abre o diagrama na tela toda, com zoom" />}
      {open && (
        <ZoomView title={block.title} onClose={() => setOpen(false)}>
          {(w) => <DiagramSvg scene={scene} width={w} label={label} />}
        </ZoomView>
      )}
    </Stack>
  );
}
