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

/**
 * What a box is (ADR 0032): `step` (the default), `start` and `store` (a
 * quiet fill: where it begins, a database), `external` (dashed: outside the
 * system), `optional` (dashed and muted) and `hero` (filled with ink: the one
 * thing the diagram is about).
 */
export type DiagramNodeKind = 'step' | 'start' | 'store' | 'external' | 'optional' | 'hero';

/**
 * A box of a diagram (ADR 0031, 0032). [focus]: tinted with the accent, at
 * most two per diagram. [tone] is how diagrams said it before 0032 and is
 * still read from saved posts. Per layout: [parent] in a `tree`, [column] 0
 * to 2 in a `compare`, [zone] and [tag] in an `architecture`, [x] and [y]
 * (0 to 1) in a `quadrant`, [value] and [total] in a `waterfall`.
 */
export type DiagramNode = {
  id: string;
  label: string;
  detail?: string;
  kind?: DiagramNodeKind;
  focus?: boolean;
  tone?: Tone;
  parent?: string;
  column?: number;
  zone?: string;
  tag?: string;
  x?: number;
  y?: number;
  value?: number;
  total?: boolean;
};

/** An arrow. [style]: `async` (dashed), `net` (over the network, in its own color) or `bad` (a failure path, in the danger color). */
export type DiagramEdge = { from: string; to: string; label?: string; style?: DiagramEdgeStyle };

export type DiagramEdgeStyle = 'async' | 'net' | 'bad';

/** A dashed region around boxes of an `architecture`: a tier, a network, a vendor. */
export type DiagramZone = { id: string; label: string };

/** The ends of a `quadrant`'s axes, low to high: x left to right, y bottom to top. */
export type DiagramAxes = { x: [string, string]; y: [string, string] };

/**
 * How a diagram is laid out on the phone (ADR 0031, 0032): `flow` (steps or
 * cause and effect, branches side by side), `cycle` (a loop back to the
 * start), `tree` (a structure, by `parent`), `compare` (columns side by
 * side), `quadrant` (items on two axes), `steps` (a numbered sequence on a
 * rail), `waterfall` (how a number builds up, bar by bar) and `architecture`
 * (a system: boxes with a type tag, grouped in zones, arrows any way).
 */
export type DiagramLayout = 'flow' | 'cycle' | 'tree' | 'compare' | 'quadrant' | 'steps' | 'waterfall' | 'architecture';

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
  | {
      kind: 'diagram';
      layout: DiagramLayout;
      title?: string;
      nodes: DiagramNode[];
      edges: DiagramEdge[];
      zones?: DiagramZone[];
      axes?: DiagramAxes;
      /** One editorial sentence drawn under the diagram, in italics (ADR 0032). */
      note?: string;
      caption?: string;
    };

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
