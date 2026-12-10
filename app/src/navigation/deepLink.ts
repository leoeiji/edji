/** Where an `edji://` link leads. */
export type DeepLink =
  | { kind: 'screen'; screen: string }
  | { kind: 'conversation'; id: number }
  | { kind: 'skill'; id: string }
  | { kind: 'voiceConversation'; sessionId: string }
  | { kind: 'post'; id: number }
  | { kind: 'routine'; id: string; test: boolean };

/**
 * Reads an `edji://` link: `edji://<screen>`, `edji://chat/<id>` or
 * `edji://chat/voice/<sessionId>` (the voice session's "Abrir no Edji") or
 * `edji://skills/<skillId>` (the chat's "Abrir skill") or `edji://feed/<id>`
 * (a post of the Feed, from its notification; ADR 0030) or `edji://routines/<id>` and
 * `edji://routines/<id>/test` (a routine's graph, from the chat card; ADR 0044).
 * Anything else is null.
 */
export function parseDeepLink(url: string | null | undefined): DeepLink | null {
  const path = url?.match(/^edji:\/\/([^?#]*)/)?.[1]?.replace(/\/+$/, '');
  if (!path) return null;
  const voice = path.match(/^chat\/voice\/([\w-]+)$/);
  if (voice) return { kind: 'voiceConversation', sessionId: voice[1] };
  const skill = path.match(/^skills\/([a-z][a-z0-9_]*\.[a-z0-9_]+)$/);
  if (skill) return { kind: 'skill', id: skill[1] };
  const post = path.match(/^feed\/(\d+)$/);
  if (post) return { kind: 'post', id: Number(post[1]) };
  const routine = path.match(/^routines\/([\w-]+)(\/test)?$/);
  if (routine) return { kind: 'routine', id: routine[1], test: Boolean(routine[2]) };
  const chat = path.match(/^chat\/(\d+)$/);
  if (chat) return { kind: 'conversation', id: Number(chat[1]) };
  if (/^[\w-]+$/.test(path)) return { kind: 'screen', screen: path };
  return null;
}
