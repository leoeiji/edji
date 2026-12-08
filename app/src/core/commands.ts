import type { ThemeChoice } from './appearance';

/**
 * Slash commands typed in the chat composer (ADR 0036), of two kinds: the
 * app's actions, which run on the phone and never reach the model, and
 * requests to the agent, from plugins or written by the person.
 */
export type CommandAction = 'new' | 'model' | 'usage' | 'theme' | 'delete' | 'help';

type Base = {
  /** Without the slash, lowercase. */
  name: string;
  description: string;
  /** The argument it takes, shown after the name; `undefined` when it takes none. */
  arg?: string;
};

/** Runs on the phone, at once: never reaches the model and leaves no message. */
export type ActionCommand = Base & { kind: 'action'; action: CommandAction };

/**
 * Becomes a message from the person that the agent carries out: the bubble
 * shows what was typed, and the model reads [prompt] with `$ARGUMENTS`
 * replaced by what came after the name. From a plugin or the person's own.
 */
export type PromptCommand = Base & { kind: 'prompt'; prompt: string; origin: { kind: 'plugin'; pluginName: string } | { kind: 'user' } };

export type Command = ActionCommand | PromptCommand;

/** What a plugin declares in `Plugin.commands` (ADR 0036). */
export type PluginCommand = { name: string; description: string; prompt: string; arg?: string };

/** `surfaceId` of the `action` part that stands for a command in the conversation: it shows what was typed and the model reads the expanded text. */
export const COMMAND_SURFACE = 'command';

export const MAX_COMMAND_DESCRIPTION = 100;
export const MAX_COMMAND_PROMPT = 2000;
export const MAX_USER_COMMANDS = 50;
/** Lowercase letters, digits and `_`, starting with a letter: typed on a phone keyboard without a second thought. */
export const COMMAND_NAME = /^[a-z][a-z0-9_]{0,23}$/;

export const COMMANDS: readonly ActionCommand[] = [
  { name: 'novo', description: 'Começa uma conversa nova', kind: 'action', action: 'new' },
  { name: 'modelo', description: 'Escolhe o modelo desta conversa', kind: 'action', action: 'model' },
  { name: 'uso', description: 'Tokens e custo desta conversa', kind: 'action', action: 'usage' },
  { name: 'tema', description: 'Claro, escuro ou do sistema', kind: 'action', action: 'theme', arg: 'claro | escuro | sistema' },
  { name: 'apagar', description: 'Apaga esta conversa', kind: 'action', action: 'delete' },
  { name: 'ajuda', description: 'Mostra todos os comandos', kind: 'action', action: 'help' },
];

/** The tag of a row: "Ação", the plugin's name, or "Seu". */
export function originLabel(c: Command): string {
  if (c.kind === 'action') return 'Ação';
  return c.origin.kind === 'plugin' ? c.origin.pluginName : 'Seu';
}

/** The hint after the name of a command the person wrote: it takes an argument only if its prompt has `$ARGUMENTS`. */
export function userArg(prompt: string): string | undefined {
  return prompt.includes('$ARGUMENTS') ? 'texto' : undefined;
}

/** The text the model reads for `/name args`: `$ARGUMENTS` replaced, or the arguments added at the end when the prompt has none. */
export function expandPrompt(prompt: string, args: string): string {
  const a = args.trim();
  if (prompt.includes('$ARGUMENTS')) return prompt.split('$ARGUMENTS').join(a || '(a pessoa não disse; pergunte o que falta)');
  return a ? `${prompt}\n\n${a}` : prompt;
}

/** A short reason [name] cannot be a command, or null. [taken] are the names already used. */
export function validateCommandName(name: string, taken: readonly string[]): string | null {
  if (!COMMAND_NAME.test(name)) return 'O nome usa letras minúsculas, números e _, começa por letra e tem até 24 caracteres.';
  if (taken.includes(name)) return `Já existe um comando /${name}.`;
  return null;
}

/** Actions first, then plugins', then the person's; a repeated name keeps the first, so an action is never shadowed. */
export function mergeCommands(...lists: (readonly Command[])[]): Command[] {
  const seen = new Set<string>();
  return lists.flat().filter((c) => !seen.has(c.name) && !!seen.add(c.name));
}

/** What is being typed after a lone slash: `''` for "/", `'mo'` for "/mo"; `null` once there is a space or any other text. */
export function commandQuery(text: string): string | null {
  const m = text.match(/^\/([^\s/]*)$/);
  return m ? m[1].toLowerCase() : null;
}

/** Commands whose name starts with the [query] first, then the ones that contain it. */
export function matchCommands(query: string, list: readonly Command[] = COMMANDS): Command[] {
  const q = query.toLowerCase();
  return [...list.filter((c) => c.name.startsWith(q)), ...list.filter((c) => !c.name.startsWith(q) && c.name.includes(q))];
}

export type ParsedCommand = { command: Command; args: string };

/** `/name rest` with a name that exists; any other text, even one that starts with a slash, is a normal message. */
export function parseCommand(text: string, list: readonly Command[] = COMMANDS): ParsedCommand | null {
  const m = text.trim().match(/^\/([^\s/]+)(?:\s+([\s\S]*))?$/);
  if (!m) return null;
  const command = list.find((c) => c.name === m[1].toLowerCase());
  return command ? { command, args: (m[2] ?? '').trim() } : null;
}

/**
 * What Send does with the box: the exact command typed, else the first
 * suggestion when the text is only a name being typed ("/mo" runs /modelo).
 */
export function resolveCommand(text: string, list: readonly Command[] = COMMANDS): ParsedCommand | null {
  const exact = parseCommand(text, list);
  if (exact) return exact;
  const query = commandQuery(text.trim());
  // A lone slash is not a choice: Send leaves it alone instead of running the first command.
  const first = query ? matchCommands(query, list)[0] : undefined;
  return first ? { command: first, args: '' } : null;
}

const THEME_WORDS: Record<string, ThemeChoice> = { claro: 'light', light: 'light', escuro: 'dark', dark: 'dark', sistema: 'system', system: 'system', auto: 'system' };

/** The theme named in `/tema escuro`; `null` when the word is not one of them (no word means cycling, decided by the caller). */
export function themeArgument(args: string): ThemeChoice | null {
  return THEME_WORDS[args.trim().toLowerCase()] ?? null;
}

const CYCLE: readonly ThemeChoice[] = ['system', 'light', 'dark'];

/** `/tema` alone: the next one after [current]. */
export function nextTheme(current: ThemeChoice): ThemeChoice {
  return CYCLE[(CYCLE.indexOf(current) + 1) % CYCLE.length];
}

export const COMMAND_TOOL_LABELS: Record<string, string> = {
  'commands.list': 'Ver comandos',
  'commands.create': 'Criar comando',
  'commands.update': 'Alterar comando',
  'commands.delete': 'Apagar comando',
};

/** Name shown for a command tool call; `null` for any other tool. */
export function commandToolLabel(toolName: string): string | null {
  const label = COMMAND_TOOL_LABELS[toolName];
  return label ? `Comandos · ${label}` : null;
}
