import { describeCronText } from './cron';
import type { Action, Condition, Graph, GraphNode, RoutineDraft, Step, Trigger, Weekday } from './types';

/** Resolves names the routine only references by id. */
export type DescribeContext = { placeName(placeId: string): string | undefined };

const NO_NAMES: DescribeContext = { placeName: () => undefined };

const WEEKDAYS: Record<Weekday, string> = { 1: 'seg', 2: 'ter', 3: 'qua', 4: 'qui', 5: 'sex', 6: 'sáb', 7: 'dom' };

/**
 * One Portuguese sentence for a routine, shown in the list and read back in
 * the voice session: "Ao conectar em Carro, abrir Spotify."
 */
export function describeRoutine(draft: Pick<RoutineDraft, 'trigger' | 'actions'> & { steps?: Step[]; graph?: Graph | null }, ctx: DescribeContext): string {
  if (draft.graph) return `${describeTrigger(draft.trigger, ctx)}, ${joinPt(describeGraph(draft.graph, ctx))}.`;
  const conditions = (draft.steps ?? []).flatMap((s) => describeGuard(s, ctx));
  const when = conditions.length ? `, ${joinPt(conditions)}` : '';
  return `${describeTrigger(draft.trigger, ctx)}${when}, ${joinPt(draft.actions.map(describeAction))}.`;
}

/** What a `when` or `after` step adds to the sentence (ADR 0019): "em dia útil", "se saiu de Trabalho há menos de 15 min". */
function describeGuard(step: Step, ctx: DescribeContext): string[] {
  if (step.kind === 'when') return step.all.map((c) => describeCondition(c, ctx));
  if (step.kind === 'after') return [`se ${AFTER_VERBS[step.signal]} ${step.label} há menos de ${step.withinMin} min`];
  return [];
}

const AFTER_VERBS: Record<Extract<Step, { kind: 'after' }>['signal'], string> = {
  'bluetooth.connected': 'conectou em',
  'bluetooth.disconnected': 'desconectou de',
  'wifi.connected': 'conectou no Wi-Fi',
  'wifi.disconnected': 'saiu do Wi-Fi',
  'place.enter': 'chegou em',
  'place.exit': 'saiu de',
  'app.opened': 'abriu',
};

/** One condition in Portuguese: "em dia útil", "depois das 18:00", "se não estiver em Casa". */
export function describeCondition(c: Condition, ctx: DescribeContext): string {
  const no = c.not ? 'não ' : '';
  switch (c.is) {
    case 'weekday':
      return c.not ? 'fora de dia útil' : 'em dia útil';
    case 'weekend':
      return c.not ? 'fora do fim de semana' : 'no fim de semana';
    case 'after':
      return c.not ? `antes das ${c.time}` : `depois das ${c.time}`;
    case 'before':
      return c.not ? `depois das ${c.time}` : `antes das ${c.time}`;
    case 'at_place':
      return `se ${no}estiver em ${ctx.placeName(c.placeId) ?? 'um lugar apagado'}`;
    case 'bluetooth':
      return `se ${no}estiver conectado em ${c.name}`;
    case 'wifi':
      return `se ${no}estiver no Wi-Fi ${c.ssid}`;
    case 'charging':
      return `se ${no}estiver carregando`;
  }
}

export function describeTrigger(trigger: Trigger, ctx: DescribeContext): string {
  switch (trigger.kind) {
    case 'bluetooth':
      return trigger.event === 'connected' ? `Ao conectar em ${trigger.device.name}` : `Ao desconectar de ${trigger.device.name}`;
    case 'wifi':
      return trigger.event === 'connected' ? `Ao conectar no Wi-Fi ${trigger.ssid}` : `Ao sair do Wi-Fi ${trigger.ssid}`;
    case 'place': {
      const place = ctx.placeName(trigger.placeId) ?? 'um lugar apagado';
      return trigger.event === 'enter' ? `Ao chegar em ${place}` : `Ao sair de ${place}`;
    }
    case 'time':
      return trigger.cron ? capitalize(describeCronText(trigger.cron)) : `${describeDays(trigger.days)} às ${trigger.at}`;
    case 'notification':
      return trigger.senders?.length
        ? `Ao chegar notificação do ${trigger.appLabel} de ${joinPt(trigger.senders)}`
        : `Ao chegar notificação do ${trigger.appLabel}`;
    case 'calendar':
      return `${trigger.minutesBefore} min antes de cada evento da agenda`;
  }
}

/** One step in Portuguese, for the routine's detail screen: "extrair value e merchant (extract_from_message)". */
export function describeStep(step: Step, ctx: DescribeContext = NO_NAMES): string {
  switch (step.kind) {
    case 'match':
      return `seguir só se tiver “${step.contains}”${step.onNoMatch === 'fail' ? ', senão falhar' : ''}`;
    case 'extract': {
      const groups = [...step.pattern.matchAll(/\(\?P?<([a-z][a-z0-9_]*)>/g)].map((m) => m[1]);
      const what = groups.length ? `extrair ${joinPt(groups)}` : 'conferir o texto com a regex';
      return `${what}${step.onNoMatch === 'skip' ? ', senão ignorar' : ''} (${step.id})`;
    }
    case 'number':
      return `converter em número (${step.id})`;
    case 'when':
      return `seguir só ${joinPt(step.all.map((c) => describeCondition(c, ctx)))} (${step.id})`;
    case 'after':
      return `seguir só ${describeGuard(step, ctx)[0]} (${step.id})`;
  }
}

export function describeAction(action: Action): string {
  switch (action.kind) {
    case 'open_app':
      return `abrir ${action.label}`;
    case 'notify':
      return `avisar “${action.text}”`;
    case 'open_url':
      return `abrir o link ${linkTarget(action.url)}`;
    case 'speak':
      return action.route === 'any' ? `falar “${action.text}”` : `falar “${action.text}” no fone ou no carro`;
    case 'sound_mode':
      return {
        normal: 'mudar o som para normal',
        vibrate: 'pôr no vibrar',
        silent: 'pôr no silencioso',
        dnd: 'ligar o Não perturbe',
      }[action.mode];
    case 'ask_agent':
      if (action.reply === 'feed') return 'pedir ao agente um post no Feed';
      if (action.reply === 'conversation') return 'perguntar ao agente e mandar a resposta na conversa Edji';
      return action.reply === 'notify' ? 'perguntar ao agente e avisar a resposta' : 'perguntar ao agente';
    case 'run_tool':
      return `executar ${action.tool}`;
  }
}

function capitalize(text: string): string {
  return text.charAt(0).toUpperCase() + text.slice(1);
}

function describeDays(days: Weekday[]): string {
  const key = days.join(',');
  if (days.length === 0 || key === '1,2,3,4,5,6,7') return 'Todo dia';
  if (key === '1,2,3,4,5') return 'Em dias úteis';
  if (key === '6,7') return 'Nos fins de semana';
  return `Em ${joinPt(days.map((d) => WEEKDAYS[d]))}`;
}

/** Host for web links, the scheme for app links: "spotify.com", "do app spotify". */
function linkTarget(url: string): string {
  const https = url.match(/^https:\/\/(?:www\.)?([^/?#]+)/i);
  if (https) return https[1].toLowerCase();
  return `do app ${url.split(':')[0].toLowerCase()}`;
}

/** "a", "a e b", "a, b e c". */
function joinPt(items: string[]): string {
  if (items.length <= 1) return items.join('');
  return `${items.slice(0, -1).join(', ')} e ${items[items.length - 1]}`;
}

/** The nodes of a graph in the order they appear, one short phrase each (ADR 0044). */
export function describeGraph(graph: Graph, ctx: DescribeContext = NO_NAMES): string[] {
  return graph.nodes.map((n) => describeNode(n, ctx));
}

/** One node in Portuguese: "se a condição valer", "esperar 5 min", "chamar api.exemplo.com". */
export function describeNode(node: GraphNode, ctx: DescribeContext = NO_NAMES): string {
  switch (node.kind) {
    case 'match':
    case 'extract':
    case 'number':
    case 'when':
    case 'after':
      return describeStep(node, ctx);
    case 'open_app':
    case 'open_url':
    case 'notify':
    case 'speak':
    case 'sound_mode':
    case 'ask_agent':
    case 'run_tool':
      return describeAction(node);
    case 'condition':
      return `decidir por ${node.rows.length === 1 ? 'uma condição' : `${node.rows.length} condições`}`;
    case 'switch':
      return `escolher entre ${node.cases.length} casos`;
    case 'foreach':
      return 'repetir para cada item';
    case 'limit':
      return `ficar com os ${node.count} primeiros`;
    case 'split':
      return 'dividir o texto em itens';
    case 'json':
      return 'ler um campo do JSON';
    case 'format':
      return 'montar um texto';
    case 'count':
      return 'contar os itens';
    case 'join':
      return 'juntar os itens num texto';
    case 'replace':
      return `trocar “${node.find}” por “${node.with}”`;
    case 'math':
      return `fazer uma conta (${{ add: 'somar', sub: 'subtrair', mul: 'multiplicar', div: 'dividir' }[node.op]})`;
    case 'set_var':
      return `guardar ${node.name}`;
    case 'get_var':
      return `ler ${node.name}`;
    case 'wait':
      return node.until ? `esperar até ${node.until}` : `esperar ${describeSeconds(node.seconds ?? 0)}`;
    case 'ask_user':
      return `perguntar “${node.question}”`;
    case 'http':
      return `chamar ${linkTarget(node.url)}`;
    case 'classify':
      return `classificar o texto em ${joinPt(node.labels)}`;
    case 'once':
      return 'só uma vez por chave';
    case 'stop':
      return 'parar aqui';
  }
}

function describeSeconds(seconds: number): string {
  if (seconds % 3600 === 0 && seconds >= 3600) return `${seconds / 3600} h`;
  if (seconds % 60 === 0 && seconds >= 60) return `${seconds / 60} min`;
  return `${seconds} s`;
}
