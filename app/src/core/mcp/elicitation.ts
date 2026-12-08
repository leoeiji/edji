import { emitChanged, hasListeners } from '../events';

/**
 * MCP form elicitation (ADR 0039): a server stops a call to ask the person
 * to confirm (Google's Gmail does, before it shows mail content or sends).
 * The session's handler calls [askElicitation]; the shell shows the question
 * and answers with [answerElicitation]. Features don't import each other, so
 * this is a queue with a topic, like the login request (ADR 0038).
 */
export const MCP_ELICIT = 'shell:mcp-elicit';

/** How long a question waits for the person before it counts as declined. */
export const ELICIT_TIMEOUT_MS = 2 * 60_000;

export type ElicitAction = 'accept' | 'decline' | 'cancel';
export type ElicitResult = { action: ElicitAction; content?: Record<string, unknown> };

export type ElicitRequest = {
  id: number;
  /** Name of the server asking. */
  server: string;
  message: string;
  /** Titles of the fields the form has, shown so nothing is hidden. */
  fields: string[];
  /** A list the person picks from (Google's `approval_choice`: allow once, always for this tool, deny...). Never picked for them. */
  choice: ElicitChoice | null;
};

export type ElicitChoice = { key: string; title: string; options: { value: string; label: string }[] };

type Pending = { request: ElicitRequest; content: Record<string, unknown>; resolve(r: ElicitResult): void; timer: ReturnType<typeof setTimeout> };

const queue: Pending[] = [];
let nextId = 1;

type Prop = { type?: unknown; title?: unknown; default?: unknown; enum?: unknown; enumNames?: unknown };

/** The answer an "accept" carries: each field's default, `true` for a yes/no. Lists are picked by the person ([choiceFromSchema]); text fields stay empty. */
export function contentFromSchema(schema: unknown): { content: Record<string, unknown>; fields: string[] } {
  const props = (schema && typeof schema === 'object' ? (schema as { properties?: Record<string, Prop> }).properties : undefined) ?? {};
  const content: Record<string, unknown> = {};
  const fields: string[] = [];
  for (const [key, p] of Object.entries(props)) {
    fields.push(typeof p?.title === 'string' ? p.title : key);
    if (p?.default !== undefined) content[key] = p.default;
    else if (p?.type === 'boolean') content[key] = true;
  }
  return { content, fields };
}

/** The one list of options a form asks for (string `enum` with optional `enumNames`), or null. */
export function choiceFromSchema(schema: unknown): ElicitChoice | null {
  const props = (schema && typeof schema === 'object' ? (schema as { properties?: Record<string, Prop> }).properties : undefined) ?? {};
  for (const [key, p] of Object.entries(props)) {
    if (!Array.isArray(p?.enum) || p.enum.length === 0) continue;
    const names = Array.isArray(p.enumNames) ? p.enumNames : [];
    return {
      key,
      title: typeof p.title === 'string' ? p.title : key,
      options: p.enum.map((v, i) => ({ value: String(v), label: typeof names[i] === 'string' ? names[i] : String(v) })),
    };
  }
  return null;
}

/** Asks the person. Declines at once when nothing can show the question (no screen listening), and after [ELICIT_TIMEOUT_MS]. */
export function askElicitation(server: string, message: string, schema: unknown, timeoutMs = ELICIT_TIMEOUT_MS): Promise<ElicitResult> {
  if (!hasListeners(MCP_ELICIT)) return Promise.resolve({ action: 'decline' });
  const { content, fields } = contentFromSchema(schema);
  return new Promise((resolve) => {
    const request: ElicitRequest = { id: nextId++, server, message, fields, choice: choiceFromSchema(schema) };
    const entry: Pending = {
      request,
      content,
      resolve,
      timer: setTimeout(() => answerElicitation(request.id, 'decline'), timeoutMs),
    };
    queue.push(entry);
    emitChanged(MCP_ELICIT);
  });
}

/** The question on screen: the oldest one waiting. */
export function currentElicitation(): ElicitRequest | null {
  return queue[0]?.request ?? null;
}

/**
 * Answers a question. With a list of options, "accept" needs the picked
 * [value] (one of the options); without it the answer is a decline, never a guess.
 */
export function answerElicitation(id: number, action: ElicitAction, value?: string): void {
  const i = queue.findIndex((p) => p.request.id === id);
  if (i < 0) return;
  const [entry] = queue.splice(i, 1);
  clearTimeout(entry.timer);
  const choice = entry.request.choice;
  if (action === 'accept' && choice) {
    const ok = value !== undefined && choice.options.some((o) => o.value === value);
    entry.resolve(ok ? { action, content: { ...entry.content, [choice.key]: value } } : { action: 'decline' });
  } else entry.resolve(action === 'accept' ? { action, content: entry.content } : { action });
  emitChanged(MCP_ELICIT);
}
