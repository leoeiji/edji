/**
 * A post in the feed (ADR 0030): what an agent writes for the person, usually
 * fired by a routine. The list shows every post the same way (subject, title,
 * one line and a thumbnail); the open post is free blocks.
 */

/** How a value reads: neutral, good news, bad news, or the app's accent. */
export type Tone = 'neutral' | 'good' | 'bad' | 'accent';

/** The square at the right of a row: the article's picture, or the post's number. */
export type Thumb =
  | { kind: 'image'; url: string }
  | { kind: 'number'; value: string; label?: string; tone?: Tone }
  /** A short bar chart (0 to 1 each) with the number below; bars from [highlightFrom] on take the tone. */
  | { kind: 'chart'; values: number[]; value: string; tone?: Tone; highlightFrom?: number };

/** One of up to three numbers below the title of an open post. */
export type Fact = { label: string; value: string; tone?: Tone };

/** A box of a diagram (ADR 0031). [parent]: its box above in a `tree`; [column]: 0 to 2 in a `compare`. */
export type DiagramNode = { id: string; label: string; detail?: string; tone?: Tone; parent?: string; column?: number };

export type DiagramEdge = { from: string; to: string; label?: string };

/**
 * How a diagram is laid out, top to bottom on the phone: `flow` (steps or
 * cause and effect, branches side by side), `cycle` (a loop back to the
 * start), `tree` (a structure, by `parent`) and `compare` (columns side by side).
 */
export type DiagramLayout = 'flow' | 'cycle' | 'tree' | 'compare';

/**
 * Numbers of the post's sources (1 is the first) a block's text comes from
 * (ADR 0031), shown after the text and matching the "Fontes" list.
 */
export type Cite = number[];

/** A piece of an open post; the agent picks which and in what order. */
export type Block =
  | { kind: 'text'; text: string; cite?: Cite }
  | { kind: 'heading'; text: string }
  | { kind: 'numbers'; items: Fact[] }
  | { kind: 'table'; rows: { label: string; detail?: string; value: string; tone?: Tone }[] }
  | { kind: 'list'; numbered?: boolean; items: { title: string; detail?: string; url?: string }[] }
  | { kind: 'callout'; title: string; text: string; tone?: Tone; cite?: Cite }
  | { kind: 'quote'; text: string; by?: string }
  | { kind: 'timeline'; items: { when: string; text: string }[] }
  | { kind: 'chart'; values: number[]; caption?: string; tone?: Tone; highlightFrom?: number }
  | { kind: 'image'; url: string; caption?: string }
  | { kind: 'diagram'; layout: DiagramLayout; title?: string; nodes: DiagramNode[]; edges: DiagramEdge[]; caption?: string };

export type BlockKind = Block['kind'];

export type Source = { title: string; url: string };

/** What an agent sends to publish: checked by `parsePostDraft`. */
export type PostDraft = {
  /** Subject shown above the title, in capitals in the list ("MERCADO", "SEU DIA"). */
  topic: string;
  title: string;
  /** The line below the title in the list, and the lead of the open post. */
  summary: string;
  thumb: Thumb | null;
  /** The day's main post: a wide picture on top of the list. Needs an image thumb. */
  featured: boolean;
  facts: Fact[];
  blocks: Block[];
  sources: Source[];
};

export type Post = PostDraft & {
  id: number;
  createdAt: number;
  readAt: number | null;
  saved: boolean;
  /** 1 useful, -1 not useful, 0 no answer. */
  feedback: -1 | 0 | 1;
  /** The routine firing that wrote it, when one did. */
  routineRunId: number | null;
};
