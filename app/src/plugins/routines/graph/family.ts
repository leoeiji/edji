import type { GraphFamily } from '@/theme';
import { describeCondition, describeNode, describeTrigger, type DescribeContext } from '../describe';
import { operatorInfo } from './conditions';
import type { ConditionRow, GraphNode, Trigger } from '../types';

/**
 * What a node is for, as the graph screen colors it (Figma 5m.0): the trigger, data (read or reshape),
 * a condition (choose or repeat), a model, an action on the phone and an output the person sees.
 */
export type Family = GraphFamily;

export function familyOf(node: GraphNode): Family {
  switch (node.kind) {
    case 'match':
    case 'extract':
    case 'number':
    case 'split':
    case 'json':
    case 'format':
    case 'count':
    case 'join':
    case 'replace':
    case 'math':
    case 'set_var':
    case 'get_var':
    case 'limit':
    case 'http':
      return 'dados';
    case 'when':
    case 'after':
    case 'condition':
    case 'switch':
    case 'foreach':
    case 'once':
    case 'wait':
    case 'stop':
      return 'condição';
    case 'classify':
      return 'modelo';
    case 'ask_agent':
      // The agent writing the Feed or the chat is an output; anywhere else it is the model working.
      return node.reply === 'feed' || node.reply === 'conversation' ? 'saída' : 'modelo';
    case 'notify':
    case 'speak':
    case 'ask_user':
      return 'saída';
    default:
      return 'ação';
  }
}

export const FAMILY_NAMES: Record<Family, string> = {
  gatilho: 'Gatilho',
  dados: 'Dados',
  condição: 'Condição',
  modelo: 'Modelo',
  ação: 'Ação',
  saída: 'Saída',
};

/** The short line under a node's name on the graph. */
function rowSummary(row: ConditionRow): string {
  const op = operatorInfo(row.type, row.op)?.label ?? row.op;
  const value = row.value === undefined ? '' : typeof row.value === 'object' ? '…' : ` ${row.value}`;
  const field = row.field.ref.split('.').pop() ?? row.field.ref;
  return `${field} ${op}${value}`;
}

const TITLES: Partial<Record<GraphNode['kind'], string>> = {
  match: 'Filtrar',
  extract: 'Extrair',
  number: 'Converter em número',
  split: 'Dividir em itens',
  json: 'Ler JSON',
  format: 'Montar texto',
  set_var: 'Guardar valor',
  get_var: 'Ler valor',
  limit: 'Limitar lista',
  count: 'Contar itens',
  join: 'Juntar itens',
  replace: 'Trocar trecho',
  math: 'Fazer conta',
  http: 'Chamar a web',
  when: 'Só se',
  after: 'Só depois de',
  condition: 'Condição',
  switch: 'Escolher',
  foreach: 'Para cada',
  once: 'Só uma vez',
  wait: 'Esperar',
  stop: 'Parar',
  classify: 'Classificar',
  ask_agent: 'Perguntar ao agente',
  notify: 'Avisar',
  speak: 'Falar',
  ask_user: 'Perguntar a você',
  open_app: 'Abrir app',
  open_url: 'Abrir link',
  sound_mode: 'Modo de som',
  run_tool: 'Executar ferramenta',
};

/** What the node is called on the graph: the name it was given, else its kind in plain words. */
export function nodeTitle(node: GraphNode): string {
  return node.title || TITLES[node.kind] || node.kind;
}

/** One short line about what the node does (mono, under the name). */
export function nodeDetail(node: GraphNode, ctx: DescribeContext): string {
  switch (node.kind) {
    case 'condition':
      return node.rows.length ? rowSummary(node.rows[0]) + (node.rows.length > 1 ? ` +${node.rows.length - 1}` : '') : '';
    case 'when':
      return node.all.map((c) => describeCondition(c, ctx)).join(' · ');
    case 'wait':
      return node.until ? `até ${node.until}` : `${node.seconds ?? 0} s`;
    case 'classify':
      return node.labels.join(' · ');
    case 'notify':
    case 'speak':
      return node.text;
    case 'ask_user':
      return node.question;
    case 'http':
      return node.url.replace(/^https:\/\//, '');
    case 'run_tool':
      return node.tool;
    case 'open_app':
      return node.label;
    case 'ask_agent':
      return node.reply === 'feed' ? 'post no Feed' : node.reply === 'conversation' ? 'resposta na conversa' : node.reply === 'return' ? 'usa a resposta' : node.prompt;
    case 'foreach':
      return 'cada item da lista';
    case 'switch':
      return node.cases.join(' · ');
    default:
      return describeNode(node, ctx);
  }
}

/** The trigger as the first card: its name and a detail line. */
export function triggerLine(trigger: Trigger, ctx: DescribeContext): { title: string; detail: string } {
  const text = describeTrigger(trigger, ctx);
  const [title, ...rest] = text.split(', ');
  return { title, detail: rest.join(', ') };
}
