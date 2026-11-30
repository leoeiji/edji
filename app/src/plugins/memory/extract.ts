import type { SQLiteDatabase } from 'expo-sqlite';
import type { TurnEndEvent } from '@/agent/hooks';
import { runLight } from '@/agent/light';
import { loadMessages, messageText } from '@/core/chatStore';
import { usageRecorder } from '@/core/usage';
import type { MemoryDeps } from './deps';
import { todayLine } from './profile';
import { indexMissing } from './search';
import { addMemory, isLearning, listMemories } from './store';
import { dayOf, fold, parseMemoryInput, type Memory, type MemoryInput } from './types';

/** New memories one turn may add, at most. */
export const MAX_PER_TURN = 5;
/** Longest stretch of the request and of the reply sent to the light model. */
const INPUT_CHARS = 1500;
/** Memories shown to the light model so it doesn't note them again. */
const KNOWN_FACTS = 60;
const KNOWN_EVENTS = 20;

export const EXTRACT_INSTRUCTIONS = [
  'Você lê uma troca entre uma pessoa e o assistente dela e anota o que vale lembrar sobre a pessoa em conversas futuras.',
  'Anote só o que a PESSOA disse sobre si, a vida dela, as pessoas próximas e as preferências; nunca o que o assistente sugeriu ou supôs.',
  'Dois tipos: "fact" é algo duradouro (onde mora, trabalho, família, gostos, rotina); "event" é algo que aconteceu ou vai acontecer num dia (com date AAAA-MM-DD, calculada a partir de hoje).',
  'Frases curtas, em terceira pessoa, que se entendam sozinhas ("Mudou para Curitiba"). Nada de pedidos ao assistente, perguntas gerais ou conteúdo de arquivos.',
  'Não repita o que já está em "Já anotado". Uma mudança ("me mudei", "parei de") é um fato novo: anote-o.',
  'Nunca anote senhas, números de cartão, de conta ou de documento. Saúde só se a pessoa pediu para lembrar.',
  `No máximo ${MAX_PER_TURN} itens. Na dúvida, não anote.`,
  'Responda só com JSON, sem texto fora dele: {"memories":[{"kind":"fact","text":"..."},{"kind":"event","text":"...","date":"AAAA-MM-DD","people":["..."],"place":"..."}]}. Nada a anotar: {"memories":[]}.',
].join('\n');

export function extractionPrompt(userText: string, reply: string, known: Memory[], now: number): string {
  const knownLines = known.map((m) => `- ${m.kind === 'event' ? `${m.occurredOn} ` : ''}${m.text}`);
  return [
    `Hoje é ${todayLine(now)}.`,
    'Já anotado:',
    ...(knownLines.length ? knownLines : ['(nada)']),
    '',
    `Pessoa: ${userText.slice(0, INPUT_CHARS)}`,
    `Assistente: ${reply.slice(0, INPUT_CHARS)}`,
  ].join('\n');
}

/**
 * The light model's answer as memories. Models wrap JSON in fences or prose,
 * so the outermost object is read; anything that doesn't pass
 * [parseMemoryInput] is dropped, and at most [MAX_PER_TURN] are kept.
 */
export function parseExtraction(raw: string, today: string): MemoryInput[] {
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
    if (r.ok) out.push(r.value);
    if (out.length === MAX_PER_TURN) break;
  }
  return out;
}

/** Whether a finished turn may become memories: a saved chat or voice conversation, answered. */
export function canLearnFrom(event: Pick<TurnEndEvent, 'origin' | 'status'>): boolean {
  const { origin } = event;
  return (
    event.status === 'done' &&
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
 * text and the reply, never attachments or tool results. Returns what it added.
 */
export async function extractFromTurn(db: SQLiteDatabase, event: TurnEndEvent, deps: MemoryDeps): Promise<Memory[]> {
  if (!canLearnFrom(event) || !(await isLearning(db))) return [];
  const settings = await deps.loadSettings();
  if (!settings.apiKey || !settings.lightModel) return [];
  const conversationId = event.origin.conversationId!;
  const messageId = event.origin.messageId!;
  const messages = await loadMessages(db, conversationId);
  const asked = messages.filter((m) => m.role === 'user' && m.id < messageId).pop();
  const userText = asked ? messageText(asked.parts) : '';
  if (!userText) return [];

  const now = deps.now();
  const known = [...(await listMemories(db, 'fact', KNOWN_FACTS)), ...(await listMemories(db, 'event', KNOWN_EVENTS))];
  // Like titles, the usage row carries only the conversation: with the message id it would add to that reply's token line.
  const origin = { source: 'memory' as const, conversationId };
  const usage = usageRecorder(db, origin);
  const raw = await runLight(
    { settings, createModel: deps.createModel, origin, onStep: usage.onStep },
    EXTRACT_INSTRUCTIONS,
    extractionPrompt(userText, event.reply, known, now),
  );
  await usage.flush();
  if (!raw) return [];

  const seen = new Set(known.map((m) => fold(m.text)));
  const added: Memory[] = [];
  for (const input of parseExtraction(raw, dayOf(now))) {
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
