import type { Tool } from '@/core/plugin';
import { DEFAULT_DEPS, type MemoryDeps } from './deps';
import { hybridSearch, indexMissing } from './search';
import { addMemory, deleteMemory, eventsBetween } from './store';
import { KIND_LABEL, cleanText, dayOf, parseDay, parseMemoryInput, type Memory } from './types';

/** Results of `memory.search`, at most. */
export const MAX_SEARCH = 8;
/** Events listed by `memory.events`, at most. */
export const MAX_EVENTS = 30;

/** "#12 · fato · 2026-10-14 · Mudou para Curitiba", one line the model can cite by id. */
export function memoryLine(m: Memory): string {
  const day = m.kind === 'event' ? m.occurredOn : dayOf(m.createdAt);
  const extra = [m.people.length ? `com ${m.people.join(', ')}` : '', m.place ?? ''].filter(Boolean).join('; ');
  return `#${m.id} · ${KIND_LABEL[m.kind]} · ${day} · ${m.text}${extra ? ` (${extra})` : ''}`;
}

/**
 * The memory's tools (ADR 0012). None is a routine action: a notification
 * must never write, read or erase what the agent knows about the person.
 */
export function memoryTools(deps: MemoryDeps = DEFAULT_DEPS): Tool<any>[] {
  const remember: Tool<Record<string, unknown>> = {
    name: 'memory.remember',
    doing: 'Guardando na memória',
    label: 'Anotar',
    description:
      'Anota algo para lembrar em conversas futuras, quando a pessoa pede ("anota que", "lembra que"). kind "fact": algo duradouro sobre a pessoa; "event": algo que aconteceu num dia (date AAAA-MM-DD; sem date, hoje). Frase curta, em terceira pessoa. Nunca substitui nada: o mais novo vale. Nunca para comida, refeições, dieta ou plano alimentar: isso fica só no app de nutrição.',
    parameters: {
      type: 'object',
      properties: {
        kind: { type: 'string', enum: ['fact', 'event'] },
        text: { type: 'string', description: 'Ex.: "Mudou para Curitiba".' },
        date: { type: 'string', description: 'Só para event: AAAA-MM-DD.' },
        people: { type: 'array', items: { type: 'string' }, description: 'Só para event: nomes das pessoas envolvidas.' },
        place: { type: 'string', description: 'Só para event: onde foi.' },
      },
      required: ['kind', 'text'],
    },
    async run(params, ctx, call) {
      const now = deps.now();
      const parsed = parseMemoryInput(params ?? {}, dayOf(now));
      if (!parsed.ok) return { ok: false, reply: parsed.reason };
      const memory = await addMemory(ctx.db, parsed.value, {
        source: 'user',
        conversationId: call?.origin.conversationId ?? null,
        messageId: call?.origin.messageId ?? null,
        now,
      });
      ctx.notifyChanged();
      // The vector is made in the background; a search catches up if this one fails or the runtime dies first.
      deps
        .embedder()
        .then((e) => (e ? indexMissing(ctx.db, e) : 0))
        .catch(() => 0);
      return { ok: true, reply: `Anotado (#${memory.id}).` };
    },
  };

  const forget: Tool<{ id?: unknown }> = {
    name: 'memory.forget',
    label: 'Esquecer',
    description: 'Apaga uma memória pelo id (#12), só quando a pessoa pede para esquecer ou diz que estava errada. Ache o id com memory.search.',
    parameters: { type: 'object', properties: { id: { type: 'integer' } }, required: ['id'] },
    async run({ id }, ctx) {
      const n = Number(id);
      if (!Number.isInteger(n)) return { ok: false, reply: 'Faltou o id da memória.' };
      const gone = await deleteMemory(ctx.db, n);
      if (!gone) return { ok: false, reply: `Não achei a memória #${n}.` };
      ctx.notifyChanged();
      return { ok: true, reply: `Esquecido: “${gone.text}”.` };
    },
  };

  const search: Tool<{ query?: unknown; kind?: unknown }> = {
    name: 'memory.search',
    doing: 'Lembrando',
    readOnly: true,
    label: 'Buscar',
    description:
      'Busca nas memórias por palavra e por sentido: fatos antigos que não estão no perfil e acontecimentos. Use poucas palavras do assunto ("restaurante japonês", "médico"). Responde uma linha por memória, com id.',
    parameters: {
      type: 'object',
      properties: {
        query: { type: 'string' },
        kind: { type: 'string', enum: ['fact', 'event'], description: 'Opcional: só fatos ou só acontecimentos.' },
      },
      required: ['query'],
    },
    async run({ query, kind }, ctx, call) {
      const q = cleanText(query);
      if (!q) return { ok: false, reply: 'Faltou o que buscar.' };
      const found = await hybridSearch(ctx.db, q, {
        embedder: await deps.embedder(),
        kind: kind === 'fact' || kind === 'event' ? kind : null,
        limit: MAX_SEARCH,
        signal: call?.signal,
      });
      return { ok: true, reply: found.length ? found.map(memoryLine).join('\n') : 'Nada encontrado na memória.' };
    },
  };

  const events: Tool<{ from?: unknown; to?: unknown; person?: unknown }> = {
    name: 'memory.events',
    doing: 'Lembrando o que aconteceu',
    readOnly: true,
    label: 'Ver acontecimentos',
    description:
      'Lista os acontecimentos de um período, do mais antigo ao mais novo ("semana passada", "em outubro"): from e to em AAAA-MM-DD, calculados a partir de hoje; person filtra por nome. Não usa a rede.',
    parameters: {
      type: 'object',
      properties: {
        from: { type: 'string', description: 'AAAA-MM-DD, inclusive.' },
        to: { type: 'string', description: 'AAAA-MM-DD, inclusive.' },
        person: { type: 'string', description: 'Opcional: nome de alguém envolvido.' },
      },
      required: ['from', 'to'],
    },
    async run({ from, to, person }, ctx) {
      const a = parseDay(from);
      const b = parseDay(to);
      if (!a || !b) return { ok: false, reply: 'Datas inválidas: use AAAA-MM-DD.' };
      const [start, end] = a <= b ? [a, b] : [b, a];
      const list = await eventsBetween(ctx.db, start, end, cleanText(person) || null, MAX_EVENTS);
      return { ok: true, reply: list.length ? list.map(memoryLine).join('\n') : `Nenhum acontecimento entre ${start} e ${end}.` };
    },
  };

  return [remember, forget, search, events];
}
