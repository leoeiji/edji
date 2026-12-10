import { TRIGGER_OUTPUTS, type FieldType, type Graph, type GraphNode, type Trigger } from '../types';
import { exitsOf } from './validate';

/** A node as the graph screen shows it: in order, with the paths that leave it (ADR 0044). */
export type FlowItem = {
  node: GraphNode;
  /** Set when the node was already shown above (two paths meet): it shows as a link back, not again. */
  again?: boolean;
  /** The paths of a node that chooses, each with a label and its own list. */
  paths: { key: string; label: string; items: FlowItem[] }[];
  /** Where the node goes if it fails, when it says so. */
  onError?: GraphNode;
};

/** The label of an exit: "Verdadeiro", "Falso", "Para cada", a case's text or a category. */
export function pathLabel(node: GraphNode, key: string): string {
  if (key === 'true') return 'Verdadeiro';
  if (key === 'false') return 'Falso';
  if (key === 'each') return 'Para cada';
  if (key === 'default') return 'Outros';
  if (node.kind === 'switch' && key.startsWith('case_')) return node.cases[Number(key.slice(5))] ?? key;
  return key;
}

/** The graph as lists in reading order: the main line, with the paths of each choice nested under it. */
export function flowOf(graph: Graph): FlowItem[] {
  const byId = new Map(graph.nodes.map((n) => [n.id, n]));
  const shown = new Set<string>();
  const chain = (from: string | null | undefined): FlowItem[] => {
    const items: FlowItem[] = [];
    let id = from ?? null;
    while (id) {
      const node = byId.get(id);
      if (!node) break;
      if (shown.has(id)) {
        items.push({ node, again: true, paths: [] });
        break;
      }
      shown.add(id);
      const paths = exitsOf(node).map((key) => ({ key, label: pathLabel(node, key), items: chain(node.branches?.[key]) }));
      items.push({ node, paths: paths.filter((p) => p.items.length > 0), ...(node.onError && byId.get(node.onError) ? { onError: byId.get(node.onError) } : {}) });
      id = node.next ?? null;
    }
    return items;
  };
  return chain(graph.start);
}

/** References the nodes of [graph] and its trigger offer, with the type a condition should use. */
export function fieldsOf(graph: Graph, trigger: Trigger): { ref: string; label: string; type: FieldType }[] {
  const out: { ref: string; label: string; type: FieldType }[] = TRIGGER_OUTPUTS[trigger.kind].map((o) => ({
    ref: `input.${o}`,
    label: FIELD_NAMES[o] ?? o,
    type: 'text',
  }));
  const add = (ref: string, label: string, type: FieldType = 'text') => out.push({ ref, label, type });
  for (const n of graph.nodes) {
    switch (n.kind) {
      case 'extract':
        for (const m of n.pattern.matchAll(/\(\?P?<([a-z][a-z0-9_]*)>/g)) add(`${n.id}.output.${m[1]}`, `${n.id} · ${m[1]}`);
        break;
      case 'number':
        add(`${n.id}.output.value`, `${n.id} · valor`, 'number');
        break;
      case 'foreach':
        add(`${n.id}.output.item`, `${n.id} · item`);
        add(`${n.id}.output.index`, `${n.id} · posição`, 'number');
        add(`${n.id}.output.count`, `${n.id} · total`, 'number');
        break;
      case 'ask_agent':
        if (n.reply === 'return') add(`${n.id}.output.text`, `${n.id} · resposta`);
        break;
      case 'run_tool':
        add(`${n.id}.output.text`, `${n.id} · resposta`);
        break;
      case 'json':
      case 'get_var':
        add(`${n.id}.output.value`, `${n.id} · valor`);
        break;
      case 'format':
        add(`${n.id}.output.text`, `${n.id} · texto`);
        break;
      case 'ask_user':
        add(`${n.id}.output.answer`, `${n.id} · resposta da pessoa`);
        break;
      case 'http':
        add(`${n.id}.output.status`, `${n.id} · status`, 'number');
        add(`${n.id}.output.body`, `${n.id} · corpo`);
        break;
      case 'classify':
        add(`${n.id}.output.label`, `${n.id} · categoria`);
        break;
    }
  }
  return out;
}

const FIELD_NAMES: Record<string, string> = {
  device_name: 'nome do aparelho',
  device_address: 'endereço do aparelho',
  ssid: 'nome do Wi-Fi',
  place_name: 'nome do lugar',
  time: 'horário',
  app_name: 'app',
  notification_title: 'título',
  notification_message: 'mensagem',
  notification_sender: 'remetente',
  notification_conversation: 'conversa',
  notification_id: 'id da notificação',
  posted_at: 'hora da notificação',
  event_title: 'título do evento',
  event_start: 'início do evento',
  event_location: 'local do evento',
};

/** [graph] with [node] in place of the one with the same id. */
export function replaceNode(graph: Graph, node: GraphNode): Graph {
  return { ...graph, nodes: graph.nodes.map((n) => (n.id === node.id ? node : n)) };
}
