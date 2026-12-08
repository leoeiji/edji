import type { SQLiteDatabase } from 'expo-sqlite';
import { COMMANDS, MAX_COMMAND_DESCRIPTION, MAX_COMMAND_PROMPT, MAX_USER_COMMANDS, mergeCommands, userArg, validateCommandName, type PluginCommand, type PromptCommand } from './commands';
import { loadPluginStates } from './db';
import { emitChanged } from './events';
import type { Migration, Plugin } from './plugin';
import { isEnabled } from './registry';

/** Schema id of the commands table in `plugin_schema`; the `_` keeps it apart from plugin ids. */
export const COMMANDS_SCHEMA_ID = '_commands';

/** Topic of `onChanged` when a command of the person's is created, changed or deleted. */
export const COMMANDS_TOPIC = '_commands';

/** The person's own commands (ADR 0037): prompts with `$ARGUMENTS`, on the phone only. */
export const COMMANDS_MIGRATIONS: Migration[] = [
  {
    version: 1,
    sql: `
      CREATE TABLE user_commands (
        name TEXT PRIMARY KEY,
        description TEXT NOT NULL,
        prompt TEXT NOT NULL,
        created_by TEXT NOT NULL,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL
      );
    `,
  },
];

export type UserCommand = { name: string; description: string; prompt: string; createdBy: 'user' | 'agent'; createdAt: number; updatedAt: number };

type Row = { name: string; description: string; prompt: string; created_by: string; created_at: number; updated_at: number };

const toCommand = (r: Row): UserCommand => ({
  name: r.name,
  description: r.description,
  prompt: r.prompt,
  createdBy: r.created_by === 'agent' ? 'agent' : 'user',
  createdAt: r.created_at,
  updatedAt: r.updated_at,
});

/** `/Resumo` or ` resumo ` → `resumo`. */
export const cleanName = (v: unknown): string => (typeof v === 'string' ? v.trim().replace(/^\/+/, '').toLowerCase() : '');

const oneLine = (v: unknown) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim() : '');

/** Trims the fields; the prompt keeps its line breaks. */
export function cleanCommand(raw: { name?: unknown; description?: unknown; prompt?: unknown }) {
  return { name: cleanName(raw.name), description: oneLine(raw.description), prompt: typeof raw.prompt === 'string' ? raw.prompt.trim() : '' };
}

/** A short Portuguese reason the text is not acceptable, or null. [taken] are the other names already in use. */
export function validateCommand(input: { name: string; description: string; prompt: string }, taken: readonly string[]): string | null {
  const name = validateCommandName(input.name, taken);
  if (name) return name;
  if (!input.description) return 'Diga em uma frase o que o comando faz.';
  if (input.description.length > MAX_COMMAND_DESCRIPTION) return `A descrição passa de ${MAX_COMMAND_DESCRIPTION} letras.`;
  if (!input.prompt) return 'O comando precisa de um texto.';
  if (input.prompt.length > MAX_COMMAND_PROMPT) return `O texto passa de ${MAX_COMMAND_PROMPT} letras. Deixe só o essencial.`;
  return null;
}

export async function listUserCommands(db: SQLiteDatabase): Promise<UserCommand[]> {
  return (await db.getAllAsync<Row>('SELECT * FROM user_commands ORDER BY created_at, name')).map(toCommand);
}

export async function getUserCommand(db: SQLiteDatabase, name: string): Promise<UserCommand | null> {
  const row = await db.getFirstAsync<Row>('SELECT * FROM user_commands WHERE name = ?', name);
  return row ? toCommand(row) : null;
}

export type SaveResult = { ok: true; command: UserCommand } | { ok: false; reason: string };

/** Names that cannot be taken: the app's actions and the enabled plugins' commands. */
export function reservedNames(plugins: Plugin[], states: Parameters<typeof isEnabled>[1]): string[] {
  return [...COMMANDS.map((c) => c.name), ...plugins.filter((p) => isEnabled(p, states)).flatMap((p) => (p.commands ?? []).map((c) => c.name))];
}

export async function createUserCommand(
  db: SQLiteDatabase,
  plugins: Plugin[],
  raw: { name?: unknown; description?: unknown; prompt?: unknown },
  createdBy: 'user' | 'agent',
  now = Date.now(),
): Promise<SaveResult> {
  const input = cleanCommand(raw);
  const taken = [...reservedNames(plugins, await loadPluginStates(db)), ...(await listUserCommands(db)).map((c) => c.name)];
  const invalid = validateCommand(input, taken);
  if (invalid) return { ok: false, reason: invalid };
  const count = (await db.getFirstAsync<{ n: number }>('SELECT COUNT(*) AS n FROM user_commands'))?.n ?? 0;
  if (count >= MAX_USER_COMMANDS) return { ok: false, reason: `Já são ${MAX_USER_COMMANDS} comandos. Apague algum antes de criar outro.` };
  await db.runAsync('INSERT INTO user_commands (name, description, prompt, created_by, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)', input.name, input.description, input.prompt, createdBy, now, now);
  emitChanged(COMMANDS_TOPIC);
  return { ok: true, command: (await getUserCommand(db, input.name))! };
}

/** Changes the description and the text of a command; its name never changes (delete and create to rename). */
export async function updateUserCommand(db: SQLiteDatabase, name: string, patch: { description?: unknown; prompt?: unknown }, now = Date.now()): Promise<SaveResult> {
  const current = await getUserCommand(db, cleanName(name));
  if (!current) return { ok: false, reason: `Não achei o comando /${cleanName(name)}.` };
  const input = cleanCommand({ name: current.name, description: patch.description ?? current.description, prompt: patch.prompt ?? current.prompt });
  const invalid = validateCommand(input, []);
  if (invalid) return { ok: false, reason: invalid };
  await db.runAsync('UPDATE user_commands SET description = ?, prompt = ?, updated_at = ? WHERE name = ?', input.description, input.prompt, now, current.name);
  emitChanged(COMMANDS_TOPIC);
  return { ok: true, command: (await getUserCommand(db, current.name))! };
}

export async function deleteUserCommand(db: SQLiteDatabase, name: string): Promise<boolean> {
  const r = await db.runAsync('DELETE FROM user_commands WHERE name = ?', cleanName(name));
  if (r.changes > 0) emitChanged(COMMANDS_TOPIC);
  return r.changes > 0;
}

const fromPlugin = (c: PluginCommand, pluginName: string): PromptCommand => ({
  kind: 'prompt',
  name: c.name,
  description: c.description,
  prompt: c.prompt,
  ...(c.arg ? { arg: c.arg } : {}),
  origin: { kind: 'plugin', pluginName },
});

const fromUser = (c: UserCommand): PromptCommand => ({
  kind: 'prompt',
  name: c.name,
  description: c.description,
  prompt: c.prompt,
  ...(userArg(c.prompt) ? { arg: userArg(c.prompt) } : {}),
  origin: { kind: 'user' },
});

/** Everything the composer can run: the app's actions, the enabled plugins' commands and the person's, in that order. */
export async function listCommands(db: SQLiteDatabase, plugins: Plugin[]) {
  const [states, user] = await Promise.all([loadPluginStates(db), listUserCommands(db)]);
  const fromPlugins = plugins.filter((p) => isEnabled(p, states)).flatMap((p) => (p.commands ?? []).map((c) => fromPlugin(c, p.name)));
  return mergeCommands(COMMANDS, fromPlugins, user.map(fromUser));
}
