/**
 * Pesquisa (ADR 0031): web search and reading behind one interface, so the
 * provider (Exa today) can change without touching the pipeline or the tools.
 */

export type Fetch = (
  url: string,
  init?: { method?: string; signal?: AbortSignal; headers?: Record<string, string>; body?: string },
) => Promise<{ ok: boolean; status: number; text(): Promise<string> }>;

/** One search result: what the provider found, with the passages that matter for the query. */
export type Hit = {
  url: string;
  title: string;
  /** Epoch ms, when the page has a date. */
  publishedAt?: number;
  author?: string;
  /** https only. */
  image?: string;
  /** Short passages picked for the query, best first. */
  highlights: string[];
};

/** One page read in full (cut to a limit). */
export type Page = { url: string; title: string; publishedAt?: number; image?: string; text: string };

export type SearchOptions = {
  max: number;
  /** Only pages published from this time on (epoch ms). */
  since?: number;
  /** Prefer news sites. */
  news?: boolean;
  /** Guides which passages come back; defaults to the query. */
  highlightsFor?: string;
  signal?: AbortSignal;
};

export type ReadOptions = { maxChars: number; signal?: AbortSignal };

/** Never throws: a failure is `null` (search) or a missing page (read), with the reason in `error`. */
export type SearchProvider = {
  id: string;
  search(query: string, opts: SearchOptions): Promise<{ hits: Hit[] } | { error: string }>;
  read(urls: string[], opts: ReadOptions): Promise<{ pages: Page[] } | { error: string }>;
};

export type Depth = 'quick' | 'standard' | 'deep';

/** A source of the dossier, numbered in the order it was read ([S1], [S2]...). */
export type DossierSource = { n: number; url: string; title: string; site: string; publishedAt?: number; image?: string };

export type Dossier = {
  question: string;
  depth: Depth;
  queries: string[];
  found: number;
  sources: DossierSource[];
  /** Notes per source number: short claims, each a line. */
  notes: Record<number, string[]>;
  /** What was cut short: the light model was missing, or time ran out. */
  shortcuts: string[];
};
