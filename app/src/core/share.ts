import type { SharedContent } from '../../modules/edji-assistant';
import { MAX_ATTACHMENT_BYTES, classify, rejection, resolveMime } from '@/agent/attachments';

/** Longest shared text put in the composer; the person still reads it before sending. */
export const MAX_SHARED_TEXT = 20_000;

/** A shared file the chat accepts, still in the native cache: the composer copies it into the attachments (ADR 0009). */
export type SharedAttachment = { kind: 'image' | 'file'; uri: string; name: string; mime: string; size: number };

/** What a share becomes in the composer: the text to fill in, the files to attach and why one was left out. */
export type ShareDraft = { text: string; files: SharedAttachment[]; error: string | null };

/**
 * Turns what another app shared into a draft for a new conversation (ADR 0025).
 * Pure. Nothing is sent: the person adds what they want done and taps send.
 * The text keeps the subject when it adds something (a page title before its
 * link); files follow the chat's own rules and limits (ADR 0009), counting
 * [alreadyAdded] attachments that wait in the composer.
 */
export function shareDraft(shared: SharedContent, alreadyAdded = 0): ShareDraft {
  const files: SharedAttachment[] = [];
  let error: string | null = null;
  for (const item of shared.items) {
    const mime = resolveMime(item.name, item.mime);
    const why =
      item.uri === null
        ? item.size > MAX_ATTACHMENT_BYTES
          ? `"${item.name}" passa de 10 MB.`
          : `Não consegui abrir "${item.name}".`
        : rejection(item.name, mime, item.size, alreadyAdded + files.length);
    if (why) {
      error ??= why;
      continue;
    }
    files.push({ kind: classify(item.name, mime) === 'image' ? 'image' : 'file', uri: item.uri!, name: item.name, mime, size: item.size });
  }
  return { text: sharedText(shared.subject, shared.text), files, error };
}

/** The subject and the text, without repeating one inside the other, trimmed and capped. */
export function sharedText(subject: string | null, text: string | null): string {
  const s = subject?.trim() ?? '';
  const t = text?.trim() ?? '';
  const joined = !s || t.includes(s) ? t : !t || s.includes(t) ? s : `${s}\n${t}`;
  return joined.length > MAX_SHARED_TEXT ? `${joined.slice(0, MAX_SHARED_TEXT)}…` : joined;
}

/** The composer's text after a share: the shared text, below what was already typed. */
export function mergeDraftText(typed: string, shared: string): string {
  if (!shared) return typed;
  return typed.trim() ? `${typed.trimEnd()}\n\n${shared}` : shared;
}
