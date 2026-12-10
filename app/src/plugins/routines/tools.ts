import { EdjiAssistant } from '../../../modules/edji-assistant';
import { describeMissing, missingPermissions, type PermissionId } from '@/core/permissions';
import type { ObjectSchema, Tool, ToolResult, ValueSchema } from '@/core/plugin';
import type { PluginContext } from '@/core/plugin';
import { describeCron, nextRuns, parseCron } from './cron';
import { describeGraph, describeRoutine } from './describe';
import { dryRun, type DryPath, type GraphEnv } from './graph/run';
import { parseOccurredAt } from '@/core/dates';
import { formatWhen } from '@/core/when';
import { requiredPermissions, usesNetwork } from './requirements';
import { parseRoutineDraft, type DraftResult } from './schema';
import { MAX_ACTIONS, MAX_EXAMPLES, MAX_GRAPH_NODES, MAX_STEPS, type Graph, type Place, type RetryResult, type Routine, type TestCaseResult } from './types';

export const TOOL_REPLIES = {
  unavailable: 'Rotinas só funcionam no app Android do Edji.',
  notFound: 'Não achei essa rotina. Liste as rotinas para ver os ids.',
  none: 'Nenhuma rotina criada.',
  noApps: 'Não achei nenhum app com esse nome.',
  noPlaces: 'Nenhum lugar salvo. Peça para salvar o lugar atual, ex.: "salva aqui como casa".',
  noDevices: 'Nenhum aparelho Bluetooth pareado.',
  noWifi: 'O celular não está num Wi-Fi agora, ou falta permissão de localização.',
  optInOff: 'Para perguntar ao agente, ligue "Rotinas podem enviar texto ao agente" nas Configurações.',
  noFailures: 'Nenhuma falha aberta.',
  failureNotFound: 'Não achei essa falha. Liste as falhas para ver os ids.',
  noSamples: 'Nenhuma notificação desse app na tela agora. Peça para deixar a notificação na tela e tente de novo.',
  nothingToTest: 'Nada para testar. Passe amostras, ids de falhas ou exemplos na rotina.',
  system: 'Essa é uma rotina do sistema: dá só para ligar ou desligar (routines.set_enabled).',
} as const;

const s = (description: string, extra: Partial<{ enum: string[] }> = {}): ValueSchema => ({
  type: 'string',
  ...(description ? { description } : {}),
  ...extra,
});
const obj = (properties: Record<string, ValueSchema>, required: string[], description?: string): ObjectSchema => ({
  type: 'object',
  description,
  properties,
  required,
});

const TRIGGER_SCHEMA: ValueSchema = {
  description: 'Quando a rotina dispara. Use ids e endereços vindos de routines.find_target; nunca invente.',
  anyOf: [
    obj(
      {
        kind: s('bluetooth', { enum: ['bluetooth'] }),
        event: s('connected ou disconnected', { enum: ['connected', 'disconnected'] }),
        device: obj({ address: s('Endereço MAC do aparelho pareado'), name: s('Nome do aparelho') }, ['address', 'name']),
      },
      ['kind', 'event', 'device'],
    ),
    obj({ kind: s('wifi', { enum: ['wifi'] }), event: s('', { enum: ['connected', 'disconnected'] }), ssid: s('Nome da rede') }, [
      'kind',
      'event',
      'ssid',
    ]),
    obj(
      { kind: s('place', { enum: ['place'] }), event: s('enter ou exit', { enum: ['enter', 'exit'] }), placeId: s('Id de um lugar salvo') },
      ['kind', 'event', 'placeId'],
    ),
    obj(
      {
        kind: s('time', { enum: ['time'] }),
        at: s('Hora local HH:mm, ex.: 07:30. Para um único horário por dia; não use junto com cron'),
        days: { type: 'array', description: 'Dias ISO (1 = segunda ... 7 = domingo); vazio = todo dia. Só com at', items: { type: 'integer' } },
        cron: s(
          'Alternativa a at/days para vários horários por dia ou agendas mais ricas: cron de 5 campos (minuto hora dia-do-mês mês dia-da-semana), hora local, ' +
            'no máximo 24 disparos por dia. Ex.: "0 8,12,18 * * *" (8h, 12h e 18h), "30 9 * * 1-5" (9h30 em dias úteis). Confira com routines.cron antes de criar',
        ),
      },
      ['kind'],
    ),
    obj(
      {
        kind: s('notification', { enum: ['notification'] }),
        packageName: s('Pacote do app, de routines.find_app'),
        appLabel: s('Nome do app'),
        senders: {
          type: 'array',
          items: { type: 'string' },
          maxItems: 10,
          description:
            'Opcional: só dispara para esses remetentes (nome do contato ou parte dele, palavra inteira, sem diferenciar acento). ' +
            'Copie o nome de notification_sender de routines.sample_notifications',
        },
      },
      ['kind', 'packageName', 'appLabel'],
    ),
    obj(
      {
        kind: s('calendar', { enum: ['calendar'] }),
        minutesBefore: { type: 'integer', description: 'Minutos antes de cada evento da agenda do aparelho (1 a 120)' },
      },
      ['kind', 'minutesBefore'],
    ),
  ],
};

const REF_SCHEMA = obj({ ref: s('input.<saída do gatilho> ou <id da etapa>.output.<nome>') }, ['ref']);
const TEMPLATE_SCHEMA = obj({ template: s('Texto com {input.x} ou {etapa.output.y}') }, ['template']);
const TEXT_IN_SCHEMA: ValueSchema = { anyOf: [REF_SCHEMA, TEMPLATE_SCHEMA], description: 'Texto de entrada da etapa' };
const ON_NO_MATCH = s('skip: para em silêncio (ex.: propaganda); fail: vai para a fila de falhas', { enum: ['skip', 'fail'] });

const STEP_SCHEMA: ValueSchema = {
  anyOf: [
    obj(
      {
        id: s('snake_case, único'),
        kind: s('', { enum: ['match'] }),
        input: obj({ text: TEXT_IN_SCHEMA }, ['text']),
        contains: s('Segue só se o texto tiver isto (sem diferenciar maiúsculas)'),
        onNoMatch: { ...ON_NO_MATCH, description: 'Padrão skip' },
      },
      ['id', 'kind', 'input', 'contains'],
    ),
    obj(
      {
        id: s('snake_case, único'),
        kind: s('', { enum: ['extract'] }),
        input: obj({ text: TEXT_IN_SCHEMA }, ['text']),
        pattern: s('Regex RE2 (sem lookaround nem backreference). Grupos nomeados em snake_case viram <id>.output.<nome>'),
        onNoMatch: { ...ON_NO_MATCH, description: 'Padrão fail' },
      },
      ['id', 'kind', 'input', 'pattern'],
    ),
    obj(
      {
        id: s('snake_case, único'),
        kind: s('', { enum: ['number'] }),
        input: obj({ text: TEXT_IN_SCHEMA }, ['text']),
        format: s('pt-BR: 1.234,56; en-US: 1,234.56', { enum: ['pt-BR', 'en-US'] }),
      },
      ['id', 'kind', 'input', 'format'],
    ),
    obj(
      {
        id: s('snake_case, único'),
        kind: s('', { enum: ['when'] }),
        all: {
          type: 'array',
          maxItems: 5,
          description:
            'Todas precisam valer: {"is":"weekday"|"weekend"|"charging"}, {"is":"after"|"before","time":"HH:mm"}, ' +
            '{"is":"at_place","placeId"}, {"is":"bluetooth","address","name"}, {"is":"wifi","ssid"}; "not": true inverte',
          items: obj({ is: s('', { enum: ['weekday', 'weekend', 'charging', 'after', 'before', 'at_place', 'bluetooth', 'wifi'] }) }, ['is']),
        },
      },
      ['id', 'kind', 'all'],
    ),
    obj(
      {
        id: s('snake_case, único'),
        kind: s('', { enum: ['after'] }),
        signal: s('Sinal que precisa ter acontecido', {
          enum: ['bluetooth.connected', 'bluetooth.disconnected', 'wifi.connected', 'wifi.disconnected', 'place.enter', 'place.exit', 'app.opened'],
        }),
        subject: s('Endereço do aparelho, nome da rede, id do lugar ou pacote do app'),
        label: s('Nome para a frase, ex.: Trabalho'),
        withinMin: { type: 'integer', description: 'Nos últimos N minutos (1 a 240). Precisa do plugin Contexto ligado' },
      },
      ['id', 'kind', 'signal', 'subject', 'label', 'withinMin'],
    ),
  ],
};

const EXAMPLE_SCHEMA = obj(
  {
    input: obj({}, [], 'Saídas do gatilho, ex.: {"notification_title": "...", "notification_message": "..."}, copiadas de um texto real'),
    skip: { type: 'boolean', description: 'true se esse texto deve ser ignorado (ex.: propaganda)' },
    outputs: obj({}, [], 'Valores esperados por referência, ex.: {"amount.output.value": 45.9}'),
  },
  ['input'],
);

const ACTION_SCHEMA: ValueSchema = {
  anyOf: [
    obj({ kind: s('', { enum: ['open_app'] }), packageName: s('Pacote, de routines.find_app'), label: s('Nome do app') }, [
      'kind',
      'packageName',
      'label',
    ]),
    obj({ kind: s('', { enum: ['notify'] }), text: s('Texto do aviso') }, ['kind', 'text']),
    obj({ kind: s('', { enum: ['open_url'] }), url: s('https:// ou deep link de app') }, ['kind', 'url']),
    obj(
      {
        kind: s('', { enum: ['speak'] }),
        text: s('O que falar em voz alta (até 300 caracteres); pode usar referências, como {input.notification_sender}'),
        route: s('headset (padrão): só no fone ou no carro; any: também no alto-falante, nunca no silencioso', {
          enum: ['headset', 'any'],
        }),
      },
      ['kind', 'text'],
    ),
    obj({ kind: s('', { enum: ['sound_mode'] }), mode: s('', { enum: ['normal', 'vibrate', 'silent', 'dnd'] }) }, ['kind', 'mode']),
    obj(
      {
        kind: s('', { enum: ['ask_agent'] }),
        prompt: s('Pedido ao agente; pode usar referências, como {input.notification_message}. Usa a rede'),
        reply: s('silent: só registra; notify: mostra a resposta numa notificação; conversation: manda na conversa Edji e avisa; feed: o agente publica um post no Feed e avisa', {
          enum: ['silent', 'notify', 'conversation', 'feed'],
        }),
      },
      ['kind', 'prompt', 'reply'],
    ),
    obj(
      {
        kind: s('', { enum: ['run_tool'] }),
        tool: s('Nome do tool de plugin, ex.: finance.add. Só tools que aceitam rodar em rotina'),
        input: obj({}, [], 'Cada parâmetro do tool: literal, {"ref": ...} ou {"template": ...}'),
      },
      ['kind', 'tool', 'input'],
    ),
  ],
};

/** A node of a graph (ADR 0044): the step and action fields as before, or one of the logic, data and utility nodes. */
const NODE_KINDS = [
  'match', 'extract', 'number', 'when', 'after',
  'open_app', 'open_url', 'notify', 'speak', 'sound_mode', 'ask_agent', 'run_tool',
  'condition', 'switch', 'foreach', 'limit', 'split', 'json', 'format', 'set_var', 'get_var', 'wait', 'ask_user', 'http', 'classify', 'once', 'stop',
];

const NODE_SCHEMA = obj(
  {
    id: s('snake_case, único no grafo'),
    kind: s('Tipo do nó', { enum: NODE_KINDS }),
    next: s('Id do próximo nó (omita para terminar o caminho)'),
    onError: s('Id do nó para onde ir se este falhar (opcional); sem isso a rotina falha'),
    branches: obj({}, [], 'Saídas de quem escolhe: condition {true,false}; switch {case_0,case_1,...,default}; foreach {each}; classify {<categoria>,default}'),
  },
  ['id', 'kind'],
  'Mais os campos do tipo, como nas etapas e ações (match.input/contains, notify.text, run_tool.tool/input...) e, para os nós novos, os descritos em GRAPH_GUIDE',
);

const GRAPH_SCHEMA = obj(
  {
    start: s('Id do primeiro nó'),
    nodes: { type: 'array', items: NODE_SCHEMA, minItems: 1, maxItems: MAX_GRAPH_NODES, description: 'Os nós depois do gatilho' },
  },
  ['start', 'nodes'],
  'Use no lugar de steps/actions quando a rotina decide, repete, espera ou pergunta; senão, prefira steps e actions',
);

const ROUTINE_SCHEMA = obj(
  {
    name: s('Nome curto em português, ex.: "Spotify no carro"'),
    trigger: TRIGGER_SCHEMA,
    steps: { type: 'array', items: STEP_SCHEMA, maxItems: MAX_STEPS, description: 'Opcional; rodam em ordem antes das ações' },
    actions: { type: 'array', items: ACTION_SCHEMA, minItems: 1, maxItems: MAX_ACTIONS },
    examples: { type: 'array', items: EXAMPLE_SCHEMA, maxItems: MAX_EXAMPLES, description: 'Testes da rotina; todos precisam passar' },
    graph: GRAPH_SCHEMA,
  },
  ['name', 'trigger'],
);

/** Told once in `routines.create`: how a graph routine differs from a chain (ADR 0044). */
const GRAPH_GUIDE =
  'Rotina em grafo (campo graph, em vez de steps/actions): nós ligados por next; condition {mode all|any, rows:[{field:{ref},type text|number|bool|date,op,value}]} ' +
  'sai por branches.true/false; switch {value, cases[]} sai por case_N/default; foreach {items:{ref},max} repete branches.each com <id>.output.item/index; ' +
  'limit, split {input:{text},separator lines|comma|semicolon}, json {input:{text},path,as text|list}, format {template}, set_var/get_var {name}, ' +
  'wait {seconds | until "HH:MM"}, ask_user {question,options[2-4],timeoutMin} (resposta em <id>.output.answer), http {method,url https,body} (status/body), ' +
  'classify {input:{text},labels[2-8]} (sai pela categoria), once {key,withinMin}, stop. ask_agent aceita reply "return" (a resposta vira <id>.output.text); run_tool vira <id>.output.text. ' +
  `Até ${MAX_GRAPH_NODES} nós, sem ciclos. Teste com routines.test: ele mostra os caminhos possíveis.`;

/** How routines with steps work, told once to the model in `routines.create`. */
const STEPS_GUIDE =
  'Etapas transformam o que o gatilho entrega antes das ações. Saídas do gatilho: input.<nome> ' +
  '(notificação: app_name, notification_title, notification_message, notification_sender, notification_conversation, notification_id, posted_at). ' +
  'Cada etapa tem id e saídas <id>.output.<nome>; use {"ref": ...} para passar um valor e {"template": "..."} para montar texto. ' +
  'Condições ("só em dia útil", "se eu estiver em casa") são uma etapa when; "depois de sair do trabalho" é uma etapa after. ' +
  'Nunca invente o formato de uma notificação; teste com routines.test antes de salvar. O passo a passo está na skill routines.create_routine.';

/** Everything the tools need from the device; the native module in the app, a fake in tests. */
export type RoutinesBackend = Pick<
  NonNullable<typeof EdjiAssistant>,
  | 'listRoutines'
  | 'saveRoutine'
  | 'deleteRoutine'
  | 'setRoutineEnabled'
  | 'listPlaces'
  | 'savePlaceHere'
  | 'listBluetoothDevices'
  | 'currentWifi'
  | 'listLaunchableApps'
  | 'permissionStatus'
  | 'isRoutinesAgentAllowed'
  | 'updateRoutine'
  | 'testRoutine'
  | 'activeNotifications'
  | 'listFailures'
  | 'retryFailure'
  | 'discardFailure'
  | 'runGraphStep'
>;

/** A routine the app ships (ADR 0030): it can be turned on or off, never changed or deleted. */
async function isSystemRoutine(b: Pick<RoutinesBackend, 'listRoutines'>, id: string): Promise<boolean> {
  return (await b.listRoutines()).some((r) => r.id === id && r.createdBy === 'edji');
}

/** The routines tools (ADR 0005). Only the agent creates and changes routines. */
export function routineTools(backend: () => RoutinesBackend | null = () => EdjiAssistant): Tool<any>[] {
  const withBackend =
    <P>(run: (b: RoutinesBackend, params: P, ctx: PluginContext) => Promise<ToolResult>) =>
    async (params: P, ctx: PluginContext): Promise<ToolResult> => {
      const b = backend();
      if (!b) return { ok: false, reply: TOOL_REPLIES.unavailable };
      try {
        return await run(b, params, ctx);
      } catch (e) {
        // Native errors carry a short Portuguese reason (e.g. a permission is missing).
        return { ok: false, reply: e instanceof Error && e.message ? e.message : 'Algo falhou com a rotina.' };
      }
    };

  return [
    {
      name: 'routines.create',
      label: 'Criar rotina',
      afterSkills: ['routines.create_routine', 'routines.build_graph', 'routines.fix_failure'],
      description:
        `Cria uma rotina que já nasce ativa: um gatilho, até ${MAX_STEPS} etapas e de 1 a ${MAX_ACTIONS} ações em ordem. ` +
        'Antes, descubra pacotes com routines.find_app e aparelhos, redes ou lugares com routines.find_target. ' +
        GRAPH_GUIDE +
        ' ' +
        STEPS_GUIDE,
      parameters: obj({ routine: ROUTINE_SCHEMA }, ['routine']),
      run: withBackend<{ routine?: unknown }>(async (b, params, ctx) => {
        const { parsed, places } = await parse(b, ctx, params.routine);
        if (!parsed.ok) return { ok: false, reply: parsed.reason };
        const saved = await b.saveRoutine(parsed.draft);
        return { ok: true, reply: savedNotes(b, saved, places, `Rotina "${saved.name}" criada e ativa (id ${saved.id})`) };
      }),
    },
    {
      name: 'routines.update',
      label: 'Alterar rotina',
      afterSkills: ['routines.create_routine', 'routines.fix_failure'],
      description:
        'Troca uma rotina inteira (nome, gatilho, etapas, ações e exemplos) pelo id, mantendo se está ativa. ' +
        'Mande a rotina completa, não só o que mudou. Use para consertar uma rotina que falhou; depois reprocesse com routines.retry_failure.',
      parameters: obj({ id: s('Id da rotina'), routine: ROUTINE_SCHEMA }, ['id', 'routine']),
      run: withBackend<{ id: string; routine?: unknown }>(async (b, params, ctx) => {
        if (await isSystemRoutine(b, String(params.id))) return { ok: false, reply: TOOL_REPLIES.system };
        const { parsed, places } = await parse(b, ctx, params.routine);
        if (!parsed.ok) return { ok: false, reply: parsed.reason };
        const saved = await b.updateRoutine(String(params.id), parsed.draft);
        if (!saved) return { ok: false, reply: TOOL_REPLIES.notFound };
        return { ok: true, reply: savedNotes(b, saved, places, `Rotina "${saved.name}" alterada (id ${saved.id})`) };
      }),
    },
    {
      name: 'routines.test',
      label: 'Testar rotina',
      afterSkills: ['routines.create_routine', 'routines.fix_failure'],
      description:
        'Testa uma rotina sem salvar nem executar nada, no mesmo motor das execuções reais: roda os exemplos dela, ' +
        'as amostras (saídas do gatilho) e as entradas guardadas de falhas. Mostra a saída de cada etapa e o que cada ação receberia.',
      parameters: obj(
        {
          routine: ROUTINE_SCHEMA,
          samples: { type: 'array', items: obj({}, [], 'Saídas do gatilho, ex.: {"notification_message": "..."}'), maxItems: 10 },
          failureIds: { type: 'array', items: { type: 'integer' }, description: 'Ids de routines.list_failures', maxItems: 10 },
        },
        ['routine'],
      ),
      run: withBackend<{ routine?: unknown; samples?: unknown; failureIds?: unknown }>(async (b, params, ctx) => {
        const { parsed } = await parse(b, ctx, params.routine);
        if (!parsed.ok) return { ok: false, reply: parsed.reason };
        const samples = Array.isArray(params.samples) ? params.samples.filter(isRecord).map(stringValues) : [];
        const failureIds = Array.isArray(params.failureIds) ? params.failureIds.map(Number).filter(Number.isInteger) : [];
        if (parsed.draft.graph) {
          // The native side checks the graph again (nothing runs); the paths are walked here, on the same steps.
          await b.testRoutine(parsed.draft, [], []);
          const inputs = [...samples, ...(await failureInputs(b, failureIds))];
          const paths = await Promise.all((inputs.length ? inputs : [{}]).map((input) => dryRun(parsed.draft.graph!, input, dryEnv(b), 8)));
          return { ok: paths.every((list) => list.every((p) => p.status !== 'failed')), reply: paths.map((list, i) => describePaths(`amostra ${i + 1}`, list)).join('\n') };
        }
        const results = await b.testRoutine(parsed.draft, samples, failureIds);
        if (results.length === 0) return { ok: false, reply: TOOL_REPLIES.nothingToTest };
        return { ok: results.every((r) => r.outcome !== 'fail'), reply: results.map(describeTestCase).join('\n') };
      }),
    },
    {
      name: 'routines.sample_notifications',
      label: 'Amostras de notificação',
      description:
        'Lê as notificações de um app que estão na tela agora, como o gatilho as veria, para usar como exemplo real ao escrever etapas. Não guarda nada.',
      parameters: obj({ packageName: s('Pacote do app, de routines.find_app') }, ['packageName']),
      run: withBackend<{ packageName: string }>(async (b, { packageName }) => {
        const samples = await b.activeNotifications(String(packageName ?? ''));
        if (samples.length === 0) return { ok: true, reply: TOOL_REPLIES.noSamples };
        return { ok: true, reply: samples.map((n, i) => `${i + 1}. ${JSON.stringify(n)}`).join('\n') };
      }),
    },
    {
      name: 'routines.list',
      label: 'Listar rotinas',
      description: 'Lista as rotinas com id, nome, se está ativa, o que fazem e quantas falhas abertas têm.',
      parameters: obj({}, []),
      run: withBackend(async (b) => {
        const [routines, places, failures] = await Promise.all([b.listRoutines(), b.listPlaces(), b.listFailures(null)]);
        if (routines.length === 0) return { ok: true, reply: TOOL_REPLIES.none };
        const lines = routines.map((r) => {
          const open = failures.filter((f) => f.routineId === r.id).length;
          const extra = [r.steps.length ? `${r.steps.length} etapa(s)` : '', open ? `${open} falha(s) aberta(s)` : ''].filter(Boolean);
          return [r.id, r.name, r.enabled ? 'ativa' : 'desativada', describe(r, places), ...extra].join(' · ');
        });
        return { ok: true, reply: lines.join('\n') };
      }),
    },
    {
      name: 'routines.list_failures',
      label: 'Ver falhas',
      description:
        'Lista as execuções que falharam e ainda não foram resolvidas, com onde e por que falharam e a entrada guardada (ex.: o texto da notificação).',
      parameters: obj({ routineId: s('Opcional: só as falhas desta rotina') }, []),
      run: withBackend<{ routineId?: string }>(async (b, { routineId }) => {
        const [failures, routines] = await Promise.all([b.listFailures(routineId ? String(routineId) : null), b.listRoutines()]);
        if (failures.length === 0) return { ok: true, reply: TOOL_REPLIES.noFailures };
        const lines = failures.slice(0, 10).map((f) => {
          const name = routines.find((r) => r.id === f.routineId)?.name ?? f.routineId;
          return `falha ${f.id} · ${name} (${f.routineId}) · ${formatWhen(f.failedAt)} · ${f.reason} · entrada: ${JSON.stringify(f.input)}`;
        });
        if (failures.length > 10) lines.push(`E mais ${failures.length - 10}.`);
        return { ok: true, reply: lines.join('\n') };
      }),
    },
    {
      name: 'routines.retry_failure',
      label: 'Reprocessar falha',
      description: 'Roda de novo a entrada guardada de uma falha com a rotina como está agora. Use depois de consertar a rotina.',
      parameters: obj({ id: { type: 'integer', description: 'Id da falha' } }, ['id']),
      run: withBackend<{ id: number }>(async (b, { id }) => {
        const result = await b.retryFailure(Number(id));
        if (!result) return { ok: false, reply: TOOL_REPLIES.failureNotFound };
        return describeRetry(result);
      }),
    },
    {
      name: 'routines.discard_failure',
      label: 'Descartar falha',
      description: 'Tira uma falha da lista sem reprocessar. Só quando o usuário pedir.',
      parameters: obj({ id: { type: 'integer', description: 'Id da falha' } }, ['id']),
      run: withBackend<{ id: number }>(async (b, { id }) => {
        if (!(await b.discardFailure(Number(id)))) return { ok: false, reply: TOOL_REPLIES.failureNotFound };
        return { ok: true, reply: 'Falha descartada.' };
      }),
    },
    {
      name: 'routines.set_enabled',
      label: 'Ligar ou desligar rotina',
      description: 'Ativa ou desativa uma rotina pelo id.',
      parameters: obj({ id: s('Id da rotina'), enabled: { type: 'boolean' } }, ['id', 'enabled']),
      run: withBackend<{ id: string; enabled: boolean }>(async (b, { id, enabled }) => {
        if (!(await b.setRoutineEnabled(String(id), Boolean(enabled)))) return { ok: false, reply: TOOL_REPLIES.notFound };
        return { ok: true, reply: enabled ? 'Rotina ativada.' : 'Rotina desativada.' };
      }),
    },
    {
      name: 'routines.delete',
      label: 'Apagar rotina',
      description: 'Apaga uma rotina pelo id. Só quando o usuário pedir para apagar.',
      parameters: obj({ id: s('Id da rotina') }, ['id']),
      run: withBackend<{ id: string }>(async (b, { id }) => {
        if (await isSystemRoutine(b, String(id))) return { ok: false, reply: TOOL_REPLIES.system };
        if (!(await b.deleteRoutine(String(id)))) return { ok: false, reply: TOOL_REPLIES.notFound };
        return { ok: true, reply: 'Rotina apagada.' };
      }),
    },
    {
      name: 'routines.find_app',
      label: 'Buscar app',
      description: 'Procura apps instalados pelo nome e devolve o pacote de cada um.',
      parameters: obj({ query: s('Nome ou parte do nome, ex.: "spotify"') }, ['query']),
      run: withBackend<{ query: string }>(async (b, { query }) => {
        const apps = matchApps(await b.listLaunchableApps(), String(query ?? ''));
        if (apps.length === 0) return { ok: false, reply: TOOL_REPLIES.noApps };
        return { ok: true, reply: apps.map((a) => `${a.label} — ${a.packageName}`).join('\n') };
      }),
    },
    {
      name: 'routines.find_target',
      label: 'Buscar destino',
      description: 'Lista o que pode disparar uma rotina: aparelhos Bluetooth pareados, a rede Wi-Fi atual ou os lugares salvos.',
      parameters: obj({ kind: s('', { enum: ['bluetooth', 'wifi', 'place'] }) }, ['kind']),
      run: withBackend<{ kind: string }>(async (b, { kind }) => {
        if (kind === 'bluetooth') {
          const missing = missingFor(b, ['nearby_devices']);
          if (missing.length) return { ok: false, reply: describeMissing(missing) };
          const devices = await b.listBluetoothDevices();
          if (devices.length === 0) return { ok: true, reply: TOOL_REPLIES.noDevices };
          return { ok: true, reply: devices.map((d) => `${d.name} — ${d.address}`).join('\n') };
        }
        if (kind === 'wifi') {
          const wifi = await b.currentWifi();
          return wifi ? { ok: true, reply: `Wi-Fi atual: ${wifi.ssid}` } : { ok: false, reply: TOOL_REPLIES.noWifi };
        }
        const places = await b.listPlaces();
        if (places.length === 0) return { ok: true, reply: TOOL_REPLIES.noPlaces };
        return { ok: true, reply: places.map((p) => `${p.name} — ${p.id}`).join('\n') };
      }),
    },
    {
      name: 'routines.save_place',
      label: 'Salvar lugar',
      description: 'Salva o lugar onde o celular está agora com um nome, ex.: "casa". Use quando o usuário disser "salva aqui como ...".',
      parameters: obj({ name: s('Nome do lugar') }, ['name']),
      run: withBackend<{ name: string }>(async (b, { name }) => {
        const missing = missingFor(b, ['fine_location']);
        if (missing.length) return { ok: false, reply: describeMissing(missing) };
        const place = await b.savePlaceHere(String(name ?? '').trim() || 'Lugar');
        return { ok: true, reply: `Lugar "${place.name}" salvo (id ${place.id}).` };
      }),
    },
  ];
}

/** Validates a draft with the saved places and the tools of the enabled plugins. */
async function parse(b: RoutinesBackend, ctx: PluginContext, routine: unknown): Promise<{ parsed: DraftResult; places: Place[] }> {
  const [places, tools] = await Promise.all([b.listPlaces(), ctx.enabledTools()]);
  return { parsed: parseRoutineDraft(routine, { placeIds: places.map((p) => p.id), tools }), places };
}

/** The reply after saving: what the routine does, plus missing permissions and opt-in. */
function savedNotes(b: RoutinesBackend, saved: Routine, places: Place[], headline: string): string {
  const notes = [`${headline}: ${describe(saved, places)}`];
  const missing = missingFor(b, requiredPermissions(saved));
  if (missing.length) notes.push(describeMissing(missing));
  if (usesNetwork(saved) && !b.isRoutinesAgentAllowed()) notes.push(TOOL_REPLIES.optInOff);
  return notes.join(' ');
}

/** One line per dry-run case, for the model to read. */
export function describeTestCase(r: TestCaseResult): string {
  if (r.outcome === 'skip') return `${r.label}: ignorado na etapa ${r.step}`;
  if (r.outcome === 'fail') return `${r.label}: FALHOU — ${r.reason}`;
  const values = Object.entries(r.values).map(([k, v]) => `${k} = ${JSON.stringify(v)}`);
  const actions = r.actions.map((a) => {
    if (a.kind === 'run_tool') return `${a.tool}(${JSON.stringify(a.input)})`;
    if (a.kind === 'notify') return `avisar ${JSON.stringify(a.text)}`;
    if (a.kind === 'speak') return `falar ${JSON.stringify(a.text)}`;
    if (a.kind === 'ask_agent') return `perguntar ${JSON.stringify(a.prompt)}`;
    return a.kind;
  });
  // Conditions depend on the moment, so a test can't tell whether they hold (ADR 0019).
  const unchecked = r.unchecked?.length ? [`condições não avaliadas no teste: ${r.unchecked.join(', ')}`] : [];
  return `${r.label}: passou · ${[...values, ...actions, ...unchecked].join(' · ')}`;
}

export function describeRetry(r: RetryResult): ToolResult {
  switch (r.outcome) {
    case 'done':
      return { ok: true, reply: `Reprocessada: ${r.detail}.` };
    case 'skipped':
      return { ok: true, reply: 'A rotina agora ignora essa entrada de propósito. A falha saiu da lista.' };
    case 'blocked':
      return { ok: false, reply: `Bloqueada: ${r.detail}.` };
    case 'failed':
      return { ok: false, reply: `Ainda falha: ${r.detail} A falha voltou para a lista.` };
  }
}

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

function stringValues(o: Record<string, unknown>): Record<string, string> {
  return Object.fromEntries(Object.entries(o).map(([k, v]) => [k, typeof v === 'string' ? v : String(v ?? '')]));
}

function describe(r: Pick<Routine, 'trigger' | 'actions' | 'graph'>, places: Place[]): string {
  return describeRoutine(r, { placeName: (id) => places.find((p) => p.id === id)?.name });
}

/** A dry run's world (ADR 0044): the native steps answer, nothing else happens and nothing leaves the device. */
function dryEnv(b: Pick<RoutinesBackend, 'runGraphStep'>): GraphEnv {
  const never = async (): Promise<never> => {
    throw new Error('not in a dry run');
  };
  return {
    now: Date.now,
    dry: true,
    step: async (step, values) => {
      const r = await b.runGraphStep(step, values, true);
      return r.outcome === 'pass' ? { outcome: 'pass', outputs: r.outputs, unchecked: r.unchecked } : r;
    },
    action: async () => ({ outcome: 'done', detail: 'teste' }),
    tool: never,
    agent: never,
    classify: never,
    http: never,
    getVar: async () => null,
    setVar: async () => undefined,
    seen: async () => false,
    ask: async () => undefined,
  };
}

async function failureInputs(b: Pick<RoutinesBackend, 'listFailures'>, ids: number[]): Promise<Record<string, string>[]> {
  if (ids.length === 0) return [];
  return (await b.listFailures(null)).filter((f) => ids.includes(f.id)).map((f) => f.input);
}

/** One line per path of a graph's dry run, for the model to read. */
export function describePaths(label: string, paths: DryPath[]): string {
  return paths
    .map((p, i) => {
      const ran = p.trace.map((t) => `${t.id}${t.outcome === 'done' ? '' : ` (${t.outcome}${t.detail ? `: ${t.detail}` : ''})`}`).join(' → ');
      const end = p.status === 'done' ? 'passou' : p.status === 'skipped' ? `ignorado — ${p.detail}` : p.status === 'suspended' ? 'espera' : `${p.status.toUpperCase()} — ${p.detail}`;
      return `${label}, caminho ${i + 1}: ${ran || 'nenhum nó'} · ${end}`;
    })
    .join('\n');
}

/** The graph in one line, for lists. */
export function graphSummary(graph: Graph): string {
  return describeGraph(graph).join(' → ');
}

function missingFor(b: RoutinesBackend, ids: PermissionId[]): PermissionId[] {
  return missingPermissions(ids, b.permissionStatus(ids));
}

/** Apps whose label contains [query], ignoring case and accents; exact matches first, at most 8. */
export function matchApps<T extends { label: string }>(apps: T[], query: string): T[] {
  const q = fold(query);
  if (!q) return [];
  return apps
    .filter((a) => fold(a.label).includes(q))
    .sort((a, b) => Number(fold(b.label) === q) - Number(fold(a.label) === q) || a.label.localeCompare(b.label))
    .slice(0, 8);
}

function fold(text: string): string {
  return text
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .trim();
}

/** What the wake-up tool needs from the device (ADR 0019); the native module in the app, a fake in tests. */
export type WakeBackend = Pick<NonNullable<typeof EdjiAssistant>, 'scheduleWake' | 'isProactiveAllowed'>;

export const WAKE_REPLIES = {
  optInOff: 'Para eu te chamar sozinho, ligue "O Edji pode falar sozinho" em Configurações.',
  badTime: 'Não entendi quando. Use data e hora locais, como 2026-12-05T09:00.',
} as const;

/**
 * `routines.wake_at` (ADR 0019): the agent marks a time to come back on its
 * own, in the conversation where it was asked. Never given to a proactive
 * turn or a routine, so the Edji can't keep waking itself.
 */
export function wakeTool(backend: () => WakeBackend | null = () => EdjiAssistant, now: () => number = Date.now): Tool<{ at?: unknown; request?: unknown }> {
  return {
    name: 'routines.wake_at',
    label: 'Marcar lembrete',
    description:
      'Marca um horário para o Edji voltar sozinho com um lembrete ("me lembra amanhã às 9h de ver a entrega"). ' +
      'Na hora, o agente escreve o lembrete a partir do pedido e manda nesta conversa, com uma notificação. ' +
      'Use data e hora locais (calcule com time.resolve). Precisa de "O Edji pode falar sozinho" ligado.',
    parameters: obj(
      {
        at: s('Data e hora locais, AAAA-MM-DDTHH:mm, no futuro'),
        request: s('O que lembrar, nas palavras da pessoa, curto'),
      },
      ['at', 'request'],
    ),
    async run(params, _ctx, call) {
      const b = backend();
      if (!b) return { ok: false, reply: TOOL_REPLIES.unavailable };
      if (!b.isProactiveAllowed()) return { ok: false, reply: WAKE_REPLIES.optInOff };
      const at = typeof params.at === 'string' ? parseOccurredAt(params.at) : null;
      if (at === null || at <= now()) return { ok: false, reply: WAKE_REPLIES.badTime };
      const request = typeof params.request === 'string' ? params.request.trim().slice(0, 300) : '';
      if (!request) return { ok: false, reply: 'Falta o que lembrar.' };
      const conversationId = call?.origin.conversationId ?? null;
      const problem = await b.scheduleWake(at, request, conversationId);
      if (problem) return { ok: false, reply: problem };
      return { ok: true, reply: `Lembrete marcado para ${formatWhen(at).toLowerCase()}: ${request}` };
    },
  };
}

/**
 * `routines.cron`: turns a cron expression into Portuguese and lists its next runs.
 * The agent uses it to check a schedule before creating the routine, and to answer
 * "o que significa 0 8,12,18 * * *?". Pure: no backend, no device.
 */
export function cronTool(now: () => number = Date.now): Tool<{ cron?: unknown; count?: unknown }> {
  return {
    name: 'routines.cron',
    label: 'Ler agenda cron',
    readOnly: true,
    description:
      'Valida uma expressão cron de 5 campos (minuto hora dia-do-mês mês dia-da-semana, hora local) e a descreve em português, ' +
      'com as próximas execuções. Use antes de criar uma rotina com gatilho time e cron, e para explicar um cron à pessoa. ' +
      'Máximo de 24 disparos por dia.',
    parameters: obj(
      {
        cron: s('Ex.: "0 8,12,18 * * *" ou "30 9 * * 1-5"'),
        count: { type: 'integer', description: 'Quantas próximas execuções mostrar (1 a 10, padrão 5)' },
      },
      ['cron'],
    ),
    async run(params) {
      const parsed = parseCron(params.cron);
      if (!parsed.ok) return { ok: false, reply: parsed.reason };
      const asked = typeof params.count === 'number' && Number.isInteger(params.count) ? params.count : 5;
      const runs = nextRuns(parsed.spec, new Date(now()), Math.min(10, Math.max(1, asked)));
      const text = describeCron(parsed.spec);
      const list = runs.map((d) => formatWhen(d.getTime(), now())).join('; ');
      return { ok: true, reply: `${text.charAt(0).toUpperCase()}${text.slice(1)} (${parsed.expression}). Próximas: ${list}.` };
    },
  };
}
