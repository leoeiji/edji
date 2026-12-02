import { View } from 'react-native';
import { buttonLabel } from '@/core/a2ui/text';
import type { ButtonComponent, Component, PluginNode, Surface as SurfaceData } from '@/core/a2ui/types';
import type { PluginComponent } from '@/core/plugin';
import { PLUGINS } from '@/plugins';
import { useTheme } from '@/theme';
import { Button, Card, Row, Stack, Text, type ButtonRole } from '@/ui';

type Props = {
  surface: SurfaceData;
  /** Set when the buttons answer: only on the newest finished reply, and never while a turn runs. */
  onAction?(button: ButtonComponent, label: string): void;
};

const ROLE: Record<NonNullable<ButtonComponent['variant']>, ButtonRole> = { primary: 'primary', default: 'secondary', borderless: 'text' };
const ALIGN = { start: 'flex-start', center: 'center', end: 'flex-end', stretch: 'stretch' } as const;

/** Every plugin's components, by type. Drawn even with the plugin off: an old screen holds only literals, no data of the plugin. */
const PLUGIN_COMPONENTS = new Map<string, PluginComponent>(PLUGINS.flatMap((p) => (p.components ?? []).map((c) => [c.type, c] as const)));

/**
 * A screen a tool drew in the chat (ADR 0016), from the Edji catalog only:
 * each A2UI component becomes one of the app's, so colors, type and the
 * speaker's corner stay the brand's. Props are literals already checked by
 * `validateSurface`; an unknown id simply draws nothing. A plugin's component
 * is drawn by that plugin, after its spec checks the stored props again.
 */
export function Surface({ surface, onAction }: Props) {
  const byId = new Map(surface.components.map((c) => [c.id, c]));
  return <Node id="root" byId={byId} surface={surface} onAction={onAction} />;
}

type NodeProps = Props & { id: string; byId: Map<string, Component>; inCard?: boolean };

function Node({ id, byId, surface, onAction, inCard = false }: NodeProps) {
  const t = useTheme();
  const c = byId.get(id);
  if (!c) return null;
  const kids = (ids: string[], card = inCard) =>
    ids.map((child) => <Node key={child} id={child} byId={byId} surface={surface} onAction={onAction} inCard={card} />);
  switch (c.component) {
    case 'Text':
      if (c.variant === 'caption') {
        return (
          <Text variant="caption" color="muted" selectable>
            {c.text}
          </Text>
        );
      }
      return (
        <Text variant={c.variant === 'title' ? 'label' : 'body'} selectable>
          {c.text}
        </Text>
      );
    case 'Column':
      return <Stack gap="md" style={c.align ? { alignItems: ALIGN[c.align] } : undefined}>{kids(c.children)}</Stack>;
    case 'Row':
      return (
        <Row gap="md" wrap align={c.align === 'start' ? 'flex-start' : c.align === 'end' ? 'flex-end' : 'center'}>
          {kids(c.children)}
        </Row>
      );
    case 'List':
      return <Stack gap="sm">{kids(c.children)}</Stack>;
    case 'Card':
      return <Card gap="sm">{kids([c.child], true)}</Card>;
    case 'Divider':
      return <View accessibilityElementsHidden style={{ height: 1, backgroundColor: t.bg }} />;
    case 'KeyValue':
      return (
        <Row gap="lg" align="baseline">
          <Text variant={c.emphasis ? 'label' : 'body'} grow selectable>
            {c.label}
          </Text>
          <Text variant="label" align="right" tabular selectable>
            {c.value}
          </Text>
        </Row>
      );
    case 'Button': {
      const label = buttonLabel(surface, c);
      return (
        <Button
          full
          label={label}
          role={ROLE[c.variant ?? 'default']}
          onCard={inCard}
          disabled={!onAction}
          onPress={() => onAction?.(c, label)}
        />
      );
    }
    default:
      return <PluginPart node={c} />;
  }
}

function PluginPart({ node }: { node: PluginNode }) {
  const spec = PLUGIN_COMPONENTS.get(node.component);
  const props = spec?.validate(node.props);
  if (!spec || typeof props !== 'object') {
    return (
      <Text variant="caption" color="muted">
        Esta parte da tela não pode mais ser mostrada.
      </Text>
    );
  }
  return <spec.Component {...props} />;
}
