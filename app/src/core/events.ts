type Listener = () => void;

const listeners = new Map<string, Set<Listener>>();

/** Subscribes to data changes of a topic (a plugin id, or "plugins"). Returns the unsubscribe. */
export function onChanged(topic: string, listener: Listener): () => void {
  const set = listeners.get(topic) ?? new Set<Listener>();
  set.add(listener);
  listeners.set(topic, set);
  return () => set.delete(listener);
}

/**
 * Topic a plugin screen emits to ask the shell for a new chat ("Contar o que
 * comi"): plugins can't import features, and only the shell navigates.
 */
export const OPEN_CHAT = 'shell:open-chat';

/** Whether anyone listens to [topic]: a request that needs a person is declined at once when nobody can answer. */
export function hasListeners(topic: string): boolean {
  return (listeners.get(topic)?.size ?? 0) > 0;
}

export function emitChanged(topic: string): void {
  listeners.get(topic)?.forEach((l) => l());
}

/**
 * Topic a plugin screen emits, through [askEdji], to open a new chat and send
 * a ready-made request as the person's message (ADR 0029: "Adicionar" on a
 * ready routine). The text waits in [takeAsk] because topics carry no payload.
 */
export const ASK_EDJI = 'shell:ask-edji';

let pendingAsk: string | null = null;

/** Opens a new chat and sends [text] as if the person typed it. */
export function askEdji(text: string): void {
  const trimmed = text.trim();
  if (!trimmed) return;
  pendingAsk = trimmed;
  emitChanged(ASK_EDJI);
}

/** The request [askEdji] left, once: a second call returns null. */
export function takeAsk(): string | null {
  const text = pendingAsk;
  pendingAsk = null;
  return text;
}

/**
 * The chat's login card asks the shell to open the MCP login sheet (ADR 0038):
 * features can't import each other. The server id waits in [takeLoginRequest].
 */
export const MCP_LOGIN = 'shell:mcp-login';

let pendingLogin: string | null = null;

export function requestMcpLogin(serverId: string): void {
  pendingLogin = serverId;
  emitChanged(MCP_LOGIN);
}

/** The server a login was asked for, once. */
export function takeLoginRequest(): string | null {
  const id = pendingLogin;
  pendingLogin = null;
  return id;
}

/** Emitted once the login worked, so the chat goes on with the turn it was in. */
export const MCP_LOGGED_IN = 'chat:mcp-logged-in';

let loggedIn: string | null = null;

export function mcpLoggedIn(serverId: string): void {
  loggedIn = serverId;
  emitChanged(MCP_LOGGED_IN);
}

export function takeLoggedIn(): string | null {
  const id = loggedIn;
  loggedIn = null;
  return id;
}

/** Topic of a screen's pending target: `shell:target:<screen>`. */
export const targetTopic = (screen: string) => `shell:target:${screen}`;

const pendingTargets = new Map<string, string>();

/**
 * Leaves something for a screen to open (a post of the Feed from its
 * notification, ADR 0030): the Shell calls it before going there, and the
 * screen takes it on mount or on its topic.
 */
export function openTarget(screen: string, target: string): void {
  pendingTargets.set(screen, target);
  emitChanged(targetTopic(screen));
}

/** What [openTarget] left for [screen], once. */
export function takeTarget(screen: string): string | null {
  const target = pendingTargets.get(screen) ?? null;
  pendingTargets.delete(screen);
  return target;
}
