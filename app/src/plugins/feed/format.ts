import type { ColorRole } from '@/theme';
import type { Post, Tone } from './types';

/**
 * Pure helpers of the Feed's screens (ADR 0030): days, times, the order of
 * the list and what "Ouvir" says. No Intl: Hermes lacks pt-BR.
 */

const WEEKDAYS = ['dom', 'seg', 'ter', 'qua', 'qui', 'sex', 'sáb'];
const pad = (n: number) => String(n).padStart(2, '0');

function dayStart(at: number): number {
  const d = new Date(at);
  return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
}

/** "Hoje", "Ontem" or "qua, 12/11". */
export function dayLabel(at: number, now: number): string {
  const days = Math.round((dayStart(now) - dayStart(at)) / 86_400_000);
  if (days <= 0) return 'Hoje';
  if (days === 1) return 'Ontem';
  const d = new Date(at);
  return `${WEEKDAYS[d.getDay()]}, ${pad(d.getDate())}/${pad(d.getMonth() + 1)}`;
}

/** "08:02". */
export function clock(at: number): string {
  const d = new Date(at);
  return `${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

/** The kicker above a title: subject and time, in capitals. */
export function kicker(post: Pick<Post, 'topic' | 'createdAt'>): string {
  return `${post.topic.toUpperCase()} · ${clock(post.createdAt)}`;
}

/** Minutes to read a text, at 200 words a minute; at least 1. */
export function readingMinutes(text: string): number {
  return Math.max(1, Math.round(text.split(/\s+/).filter(Boolean).length / 200));
}

/** A post that warns: its thumbnail or one of its callouts is bad news. Its unread dot is red. */
export function isAlert(post: Pick<Post, 'thumb' | 'blocks'>): boolean {
  if (post.thumb && post.thumb.kind !== 'image' && post.thumb.tone === 'bad') return true;
  return post.blocks.some((b) => b.kind === 'callout' && b.tone === 'bad');
}

export type FeedSection = { label: string; posts: Post[] };

/**
 * The list as the screen draws it: today's newest featured post on top (the
 * wide picture), then the rest by day, newest first. Posts come newest first.
 */
export function feedSections(posts: Post[], now: number): { featured: Post | null; sections: FeedSection[] } {
  const today = dayStart(now);
  const featured = posts.find((p) => p.featured && p.thumb?.kind === 'image' && p.createdAt >= today) ?? null;
  const sections: FeedSection[] = [];
  for (const p of posts) {
    if (p === featured) continue;
    const label = dayLabel(p.createdAt, now);
    const last = sections[sections.length - 1];
    if (last?.label === label) last.posts.push(p);
    else sections.push({ label, posts: [p] });
  }
  return { featured, sections };
}

/** The color role of a value's tone. */
export function toneColor(tone: Tone | undefined): ColorRole {
  if (tone === 'bad') return 'danger';
  if (tone === 'good' || tone === 'accent') return 'accent';
  return 'text';
}

/** Minutes "Ouvir" takes, at about 150 words a minute; at least one. */
export function listenMinutes(text: string): number {
  const words = text.split(/\s+/).filter(Boolean).length;
  return Math.max(1, Math.round(words / 150));
}

/**
 * [text] in pieces of up to [max] characters, cut between sentences when it
 * can: the device's voice says one notice of up to 300 at a time, and queues
 * the next.
 */
export function speechChunks(text: string, max = 300): string[] {
  const sentences = text.replace(/\s+/g, ' ').trim().split(/(?<=[.!?…])\s+/);
  const chunks: string[] = [];
  let current = '';
  const push = (s: string) => {
    if (s) chunks.push(s);
  };
  for (const sentence of sentences) {
    if (sentence.length > max) {
      push(current);
      current = '';
      const words = sentence.split(' ');
      let piece = '';
      for (const w of words) {
        if ((piece ? piece.length + 1 : 0) + w.length > max) {
          push(piece);
          piece = w.slice(0, max);
        } else piece = piece ? `${piece} ${w}` : w;
      }
      push(piece);
      continue;
    }
    if ((current ? current.length + 1 : 0) + sentence.length > max) {
      push(current);
      current = sentence;
    } else current = current ? `${current} ${sentence}` : sentence;
  }
  push(current);
  return chunks;
}
