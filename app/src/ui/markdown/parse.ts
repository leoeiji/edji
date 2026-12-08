import { inlineText, parseInline, type Inline } from './inline';

export { inlineText, safeUrl, type Inline } from './inline';

/** The chat's markdown (ADR 0040), block by block. Pure; no dependency; made to be read again on every streamed token. */

export type Align = 'left' | 'center' | 'right';
export type ListEntry = { depth: number; marker: string; inline: Inline[] };

export type Block =
  | { t: 'paragraph'; inline: Inline[] }
  | { t: 'heading'; level: number; inline: Inline[] }
  | { t: 'list'; items: ListEntry[] }
  | { t: 'code'; text: string }
  | { t: 'quote'; blocks: Block[] }
  | { t: 'table'; align: Align[]; head: Inline[][]; rows: Inline[][][] }
  | { t: 'rule' };

/** A top-level block with the source it came from: the same source is the same block, so a streamed reply redraws only its tail. */
export type Chunk = { raw: string; block: Block };

const FENCE = /^ {0,3}(`{3,}|~{3,})/;
const HEADING = /^ {0,3}(#{1,6})\s+(.+?)(?:\s+#+)?\s*$/;
const RULE = /^ {0,3}([-*_])(?:\s*\1){2,}\s*$/;
const LIST = /^(\s*)([-*+]|\d{1,9}[.)])\s+(\S.*)$/;
const QUOTE = /^ {0,3}>\s?(.*)$/;
const SEPARATOR = /^\s*\|?\s*:?-+:?\s*(\|\s*:?-+:?\s*)*\|?\s*$/;

/** The cells of a table row, without the outer bars; `\|` stays inside its cell. */
function cells(line: string): string[] {
  const body = line.trim().replace(/^\|/, '').replace(/(?<!\\)\|$/, '');
  return body.split(/(?<!\\)\|/).map((c) => c.trim().replace(/\\\|/g, '|'));
}

const isTableStart = (lines: string[], i: number) =>
  lines[i].includes('|') && i + 1 < lines.length && SEPARATOR.test(lines[i + 1]) && cells(lines[i + 1]).length === cells(lines[i]).length;

const startsBlock = (lines: string[], i: number) =>
  FENCE.test(lines[i]) || HEADING.test(lines[i]) || RULE.test(lines[i]) || QUOTE.test(lines[i]) || LIST.test(lines[i]) || isTableStart(lines, i);

/** The block starting at line [i] and the line after it. */
function readBlock(lines: string[], i: number): [Block, number] {
  const line = lines[i];
  const fence = FENCE.exec(line);
  if (fence) {
    const mark = fence[1];
    const closing = new RegExp(`^ {0,3}${mark[0]}{${mark.length},}\\s*$`);
    const body: string[] = [];
    let j = i + 1;
    while (j < lines.length && !closing.test(lines[j])) body.push(lines[j++]);
    return [{ t: 'code', text: body.join('\n') }, j + 1];
  }
  const heading = HEADING.exec(line);
  if (heading) return [{ t: 'heading', level: heading[1].length, inline: parseInline(heading[2]) }, i + 1];
  if (RULE.test(line)) return [{ t: 'rule' }, i + 1];
  if (QUOTE.test(line)) {
    const inner: string[] = [];
    let j = i;
    while (j < lines.length && QUOTE.test(lines[j])) inner.push(QUOTE.exec(lines[j++])![1]);
    return [{ t: 'quote', blocks: parseBlocks(inner).map((c) => c.block) }, j];
  }
  if (LIST.test(line)) return readList(lines, i);
  if (isTableStart(lines, i)) return readTable(lines, i);
  let j = i + 1;
  while (j < lines.length && lines[j].trim() !== '' && !startsBlock(lines, j)) j++;
  return [{ t: 'paragraph', inline: parseInline(lines.slice(i, j).map((l) => l.trim()).join('\n')) }, j];
}

function readList(lines: string[], i: number): [Block, number] {
  const items: { indent: number; marker: string; text: string }[] = [];
  let j = i;
  while (j < lines.length) {
    const m = LIST.exec(lines[j]);
    if (m) {
      items.push({ indent: m[1].replace(/\t/g, '    ').length, marker: /\d/.test(m[2]) ? m[2].replace(')', '.') : '', text: m[3] });
      j++;
    } else if (lines[j].trim() === '') {
      let k = j;
      while (k < lines.length && lines[k].trim() === '') k++;
      if (k < lines.length && LIST.test(lines[k])) j = k;
      else break;
    } else if (/^\s{2,}\S/.test(lines[j]) && !startsBlock(lines, j)) {
      items[items.length - 1].text += `\n${lines[j].trim()}`;
      j++;
    } else break;
  }
  const stack: number[] = [];
  const entries = items.map((it) => {
    while (stack.length > 0 && stack[stack.length - 1] > it.indent) stack.pop();
    if (stack.length === 0 || stack[stack.length - 1] < it.indent) stack.push(it.indent);
    const depth = stack.length - 1;
    return { depth, marker: it.marker || (depth === 0 ? '•' : '–'), inline: parseInline(it.text) };
  });
  return [{ t: 'list', items: entries }, j];
}

function readTable(lines: string[], i: number): [Block, number] {
  const head = cells(lines[i]);
  const align = cells(lines[i + 1]).map((c): Align => (c.startsWith(':') && c.endsWith(':') ? 'center' : c.endsWith(':') ? 'right' : 'left'));
  const rows: Inline[][][] = [];
  let j = i + 2;
  while (j < lines.length && lines[j].trim() !== '' && lines[j].includes('|')) {
    const row = cells(lines[j++]);
    rows.push(head.map((_, c) => parseInline(row[c] ?? '')));
  }
  return [{ t: 'table', align, head: head.map((c) => parseInline(c)), rows }, j];
}

function parseBlocks(lines: string[]): Chunk[] {
  const chunks: Chunk[] = [];
  for (let i = 0; i < lines.length; ) {
    if (lines[i].trim() === '') {
      i++;
      continue;
    }
    const [block, next] = readBlock(lines, i);
    chunks.push({ raw: lines.slice(i, next).join('\n'), block });
    i = next;
  }
  return chunks;
}

/** The text as blocks. A reply that is still arriving parses too: what is not closed yet (a fence, `**`, `[a](`) is shown as it stands. */
export function parseMarkdown(text: string): Chunk[] {
  return parseBlocks(text.replace(/\r\n?/g, '\n').split('\n'));
}

/** The words of a reply that is one paragraph with no markup: such a reply keeps the Edji's larger speech type. */
export function plainSpeech(chunks: Chunk[]): string | null {
  if (chunks.length !== 1 || chunks[0].block.t !== 'paragraph') return null;
  const { inline } = chunks[0].block;
  return inline.every((n) => n.t === 'text') ? inlineText(inline) : null;
}
