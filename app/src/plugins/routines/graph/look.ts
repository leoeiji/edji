import type { IconName } from '@/ui';
import type { Family } from './family';
import type { GraphNode } from '../types';

const FAMILY_ICON: Record<Family, IconName> = { gatilho: 'zap', dados: 'db', condição: 'branch', modelo: 'sparkle', ação: 'play', saída: 'feed' };

const KIND_ICON: Partial<Record<GraphNode['kind'], IconName>> = {
  wait: 'clock',
  notify: 'bell',
  speak: 'mic',
  open_app: 'grid',
  ask_user: 'chat',
  http: 'plug',
};

export function nodeIcon(node: GraphNode, family: Family): IconName {
  return KIND_ICON[node.kind] ?? FAMILY_ICON[family];
}

export { FAMILY_ICON };
