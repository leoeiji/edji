import type { SQLiteDatabase } from 'expo-sqlite';
import type { TurnEndEvent } from '@/agent/hooks';
import { runLight } from '@/agent/light';
import { readiness } from '@/agent/providers';
import { loadMessages, messageText } from '@/core/chatStore';
import { usageRecorder } from '@/core/usage';
import type { MemoryDeps } from './deps';
import { todayLine } from './profile';
import { indexMissing } from './search';
import { addMemory, isLearning, listMemories } from './store';
import { dayOf, fold, parseMemoryInput, type Memory, type MemoryInput } from './types';

/** New memories one turn may add, at most: a turn rarely says more than that about the person. */
export const MAX_PER_TURN = 3;
/** Longest stretch of each message sent to the light model. */
const INPUT_CHARS = 1500;
/** Memories shown to the light model so it doesn't note them again. */
const KNOWN_FACTS = 60;
const KNOWN_EVENTS = 20;

export const EXTRACT_INSTRUCTIONS = [
  'Você lê uma troca entre uma pessoa e o assistente dela e anota o que vale lembrar sobre a pessoa em conversas futuras, sobre outros assuntos.',
  'Anote só o que a PESSOA afirmou sobre si, a vida dela, as pessoas próximas e as preferências. A pergunta anterior e a resposta do assistente servem só para entender a fala da pessoa: nada do que o assistente disse, calculou ou supôs vira memória.',
  'Teste de cada item: daqui a alguns meses, numa conversa sobre outra coisa, isso ainda seria verdade e ajudaria? Se não, não anote.',
  'Não anote: o andamento da tarefa da conversa (contas em curso, dados que faltam, "ainda não informou"); o que você deduziu sem a pessoa dizer; números que a pessoa não disse com essas palavras; o próprio assistente (nome, jeito de responder), a menos que seja uma preferência da pessoa sobre como ser atendida; pedidos, perguntas gerais e conteúdo de arquivos.',
  'Dois tipos: "fact" é algo duradouro (onde mora, trabalho, família, gostos, rotina); "event" é algo que aconteceu ou vai acontecer num dia (com date AAAA-MM-DD, calculada a partir de hoje).',
  'Frases curtas, com a pessoa como sujeito oculto em terceira pessoa ("Mudou para Curitiba", "Chama-se Ana; prefere ser chamada de Aninha"). Nunca "você", "seu" ou "sua". Junte num item só o que é uma coisa só.',
  'Em "quote", copie o trecho exato da fala da pessoa que sustenta o item.',
  'Não repita o que já está em "Já anotado". Uma mudança ("me mudei", "parei de") é um fato novo: anote-o.',
  'Nunca anote senhas, números de cartão, de conta ou de documento. Saúde só se a pessoa pediu para lembrar.',
  'Nunca anote o que a pessoa comeu ou bebeu, refeições, dieta, plano alimentar, metas de calorias ou de macros, nem peso: isso fica só no app de nutrição.',
  `No máximo ${MAX_PER_TURN} itens. Na dúvida, não anote: o normal é não haver nada.`,
  'Responda só com JSON, sem texto fora dele: {"memories":[{"kind":"fact","text":"...","quote":"..."},{"kind":"event","text":"...","quote":"...","date":"AAAA-MM-DD","people":["..."],"place":"..."}]}. Nada a anotar: {"memories":[]}.',
].join('\n');

/** The turn as the light model reads it: the assistant's previous message only frames what the person answered. */
export type ExtractionTurn = { before: string; userText: string; reply: string };

export function extractionPrompt(turn: ExtractionTurn, known: Memory[], now: number): string {
  const knownLines = known.map((m) => `- ${m.kind === 'event' ? `${m.occurredOn} ` : ''}${m.text}`);
  return [
    `Hoje é ${todayLine(now)}.`,
    'Já anotado:',
    ...(knownLines.length ? knownLines : ['(nada)']),
    '',
    // The end of the previous message holds the question being answered.
    ...(turn.before ? [`Assistente, antes (só contexto): ${turn.before.slice(-INPUT_CHARS)}`] : []),
    `Pessoa: ${turn.userText.slice(0, INPUT_CHARS)}`,
    `Assistente (só contexto): ${turn.reply.slice(0, INPUT_CHARS)}`,
  ].join('\n');
}

/** Letters and digits only, folded: a quote survives the model's spacing and punctuation. */
function squash(value: string): string {
  return fold(value).replace(/[^a-z0-9]/g, '');
}

/** Digit runs of [text], ignoring thousands and decimal separators ("18.333,50" → "1833350"). */
function numbersIn(text: string): string[] {
  return text.match(/\d[\d.,]*\d|\d/g)?.map((n) => n.replace(/[.,]/g, '')) ?? [];
}

/**
 * Why an item from the light model doesn't stand on what the person said, or
 * null when it does. Prompts alone didn't hold (ADR 0012): the quote must be
 * in the person's text, every number in the memory must be one the person
 * said (not the assistant's arithmetic), and the memory is about the person,
 * never addressed to someone.
 */
export function ungrounded(item: { text: string; quote: unknown }, userText: string): string | null {
  const said = squash(userText);
  const quote = typeof item.quote === 'string' ? squash(item.quote) : '';
  if (!quote || !said.includes(quote)) return 'quote';
  const saidNumbers = new Set(numbersIn(userText));
  if (numbersIn(item.text).some((n) => !saidNumbers.has(n))) return 'number';
  if (/^(voce|seu|sua|seus|suas)\b/.test(fold(item.text))) return 'person';
  return null;
}

/**
 * The light model's answer as memories. Models wrap JSON in fences or prose,
 * so the outermost object is read; anything that doesn't pass
 * [parseMemoryInput] or isn't grounded in [userText] ([ungrounded]) is
 * dropped, and at most [MAX_PER_TURN] are kept.
 */
export function parseExtraction(raw: string, today: string, userText: string): MemoryInput[] {
  const start = raw.indexOf('{');
  const end = raw.lastIndexOf('}');
  if (start === -1 || end <= start) return [];
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw.slice(start, end + 1));
  } catch {
    return [];
  }
  const items = parsed && typeof parsed === 'object' && Array.isArray((parsed as { memories?: unknown }).memories) ? (parsed as { memories: unknown[] }).memories : [];
  const out: MemoryInput[] = [];
  for (const item of items) {
    if (!item || typeof item !== 'object' || Array.isArray(item)) continue;
    const r = parseMemoryInput(item as Record<string, unknown>, today);
    if (!r.ok || ungrounded({ text: r.value.text, quote: (item as { quote?: unknown }).quote }, userText)) continue;
    out.push(r.value);
    if (out.length === MAX_PER_TURN) break;
  }
  return out;
}

/** Words of small talk: a message made only of them has nothing to remember. */
const SMALL_TALK = new Set(
  (
    'oi ola opa ok okay blz beleza valeu vlw obrigado obrigada obg brigado brigada sim nao s n show top legal entendi certo ' +
    'perfeito boa bom dia tarde noite tchau ate mais logo pode manda isso otimo massa kk kkk kkkk haha rs e ai tudo bem ' +
    'voce vc tb tambem po pois claro fechado combinado demais muito'
  ).split(' '),
);

/**
 * Whether [userText] is only small talk ("valeu!", "ok, beleza"), so the
 * light model is not called for it (ADR 0028): the memory only keeps what the
 * person said, and these say nothing to keep, unless they answer a question.
 */
export function onlySmallTalk(userText: string): boolean {
  return fold(userText)
    .split(/[^a-z0-9]+/)
    .filter(Boolean)
    .every((w) => SMALL_TALK.has(w));
}

/** Whether a finished turn may become memories: a saved chat or voice conversation, answered, with no tool that keeps it out (food). */
export function canLearnFrom(event: Pick<TurnEndEvent, 'origin' | 'status' | 'keepOutOfMemory'>): boolean {
  const { origin } = event;
  return (
    event.status === 'done' &&
    !event.keepOutOfMemory &&
    (origin.source === 'chat' || origin.source === 'voice') &&
    typeof origin.conversationId === 'number' &&
    typeof origin.messageId === 'number'
  );
}

/**
 * Reads a finished turn with the light model and stores what it finds
 * (ADR 0012). Runs on `turn.end`, after the reply: it never delays one. Only
 * saved conversations (an unsaved voice session has no conversation id), only
 * with learning on, a key and a light model. The model gets the person's
 * text, the reply and the assistant message before it, never attachments or
 * tool results. Returns what it added.
 */
export async function extractFromTurn(db: SQLiteDatabase, event: TurnEndEvent, deps: MemoryDeps): Promise<Memory[]> {
  if (!canLearnFrom(event) || !(await isLearning(db))) return [];
  const settings = await deps.loadSettings();
  if (!settings.lightModel || readiness(settings.connections, settings.lightModel) !== 'ok') return [];
  const conversationId = event.origin.conversationId!;
  const messageId = event.origin.messageId!;
  const messages = await loadMessages(db, conversationId);
  let askedAt = -1;
  messages.forEach((m, i) => {
    if (m.role === 'user' && m.id < messageId) askedAt = i;
  });
  const userText = askedAt >= 0 ? messageText(messages[askedAt].parts) : '';
  if (!userText) return [];
  const previous = askedAt > 0 ? messages[askedAt - 1] : undefined;
  const before = previous?.role === 'assistant' ? messageText(previous.parts) : '';
  // "Pode sim" answering a question can be a preference; on its own it is nothing to keep.
  if (onlySmallTalk(userText) && !before.trim().endsWith('?')) return [];

  const now = deps.now();
  const known = [...(await listMemories(db, 'fact', KNOWN_FACTS)), ...(await listMemories(db, 'event', KNOWN_EVENTS))];
  // Like titles, the usage row carries only the conversation: with the message id it would add to that reply's token line.
  const origin = { source: 'memory' as const, conversationId };
  const usage = usageRecorder(db, origin);
  const raw = await runLight(
    { settings, createModel: deps.createModel, origin, onStep: usage.onStep },
    EXTRACT_INSTRUCTIONS,
    extractionPrompt({ before, userText, reply: event.reply }, known, now),
  );
  await usage.flush();
  if (!raw) return [];

  const seen = new Set(known.map((m) => fold(m.text)));
  const added: Memory[] = [];
  for (const input of parseExtraction(raw, dayOf(now), userText)) {
    const key = fold(input.text);
    if (seen.has(key)) continue; // the light model doesn't always obey "não repita"
    seen.add(key);
    added.push(await addMemory(db, input, { source: 'auto', conversationId, messageId, now }));
  }
  if (added.length) {
    const embedder = await deps.embedder();
    if (embedder) await indexMissing(db, embedder).catch(() => 0);
  }
  return added;
}
