import { parseInline, safeUrl } from '../markdown/inline';
import { parseMarkdown, plainSpeech, type Block } from '../markdown/parse';

const blocks = (text: string): Block[] => parseMarkdown(text).map((c) => c.block);
const text = (s: string) => ({ t: 'text', text: s });
const link = (href: string, label = href) => ({ t: 'link', href, children: [text(label)] });

describe('inline', () => {
  it('reads a link and drops the url from the text', () => {
    expect(parseInline('veja [o site](https://a.com/x?q=1%20b) já')).toEqual([text('veja '), link('https://a.com/x?q=1%20b', 'o site'), text(' já')]);
  });

  it('reads the Gmail links that came in as raw text', () => {
    const url = 'https://mail.google.com/mail/u/0/#search/in%3Ainbox%20older_than%3A7d%20%7Bsubject%3A%22c%C3%B3digo%22%7D';
    expect(parseInline(`[17 conversas com códigos](${url}) — arquivar`)).toEqual([link(url, '17 conversas com códigos'), text(' — arquivar')]);
  });

  it('keeps parentheses inside the url', () => {
    expect(parseInline('[x](https://a.com/f_(1))')).toEqual([link('https://a.com/f_(1)', 'x')]);
  });

  it('turns a link with an unsafe scheme into its label', () => {
    for (const bad of ['javascript:alert(1)', 'intent://x#Intent;end', 'file:///etc/passwd', 'data:text/html,x']) {
      expect(parseInline(`[clique](${bad})`)).toEqual([text('clique')]);
    }
    expect(safeUrl('HTTPS://a.com')).toBe('HTTPS://a.com');
    expect(safeUrl('mailto:a@b.com')).toBe('mailto:a@b.com');
    expect(safeUrl('javascript:alert(1)')).toBeNull();
  });

  it('shows only the label while a link streams in', () => {
    expect(parseInline('[17 conversas](https://mail.google.com/mail/u/0/#sea')).toEqual([text('17 conversas')]);
    expect(parseInline('[17 conversas](')).toEqual([text('17 conversas')]);
    expect(parseInline('[17 conversas]')).toEqual([text('[17 conversas]')]);
    expect(parseInline('[a](b c')).toEqual([text('[a](b c')]);
  });

  it('links a bare url without its closing punctuation', () => {
    expect(parseInline('em https://a.com/x.')).toEqual([text('em '), link('https://a.com/x'), text('.')]);
    expect(parseInline('(https://a.com/x)')).toEqual([text('('), link('https://a.com/x'), text(')')]);
  });

  it('reads strong, emphasis, strike and code', () => {
    expect(parseInline('**a** *b* ~~c~~ `d`')).toEqual([
      { t: 'strong', children: [text('a')] },
      text(' '),
      { t: 'em', children: [text('b')] },
      text(' '),
      { t: 'del', children: [text('c')] },
      text(' '),
      { t: 'code', text: 'd' },
    ]);
    expect(parseInline('***a***')).toEqual([{ t: 'strong', children: [{ t: 'em', children: [text('a')] }] }]);
    expect(parseInline('**a *b* c**')).toEqual([{ t: 'strong', children: [text('a '), { t: 'em', children: [text('b')] }, text(' c')] }]);
  });

  it('does not read markup inside code', () => {
    expect(parseInline('`**a** [b](https://c.com)`')).toEqual([{ t: 'code', text: '**a** [b](https://c.com)' }]);
  });

  it('does not take snake_case, a lone asterisk or math for emphasis', () => {
    expect(parseInline('snake_case_name')).toEqual([text('snake_case_name')]);
    expect(parseInline('2 * 3 * 4')).toEqual([text('2 * 3 * 4')]);
    expect(parseInline('a ** b')).toEqual([text('a ** b')]);
  });

  it('keeps what is not closed yet as text', () => {
    expect(parseInline('um **negri')).toEqual([text('um **negri')]);
    expect(parseInline('um `cod')).toEqual([text('um `cod')]);
    expect(parseInline('um *ital')).toEqual([text('um *ital')]);
  });

  it('honors escapes', () => {
    expect(parseInline('\\*a\\* \\[b\\]')).toEqual([text('*a* [b]')]);
  });
});

describe('blocks', () => {
  it('splits paragraphs and keeps single line breaks', () => {
    const b = blocks('um\ndois\n\ntrês');
    expect(b).toHaveLength(2);
    expect(b[0]).toEqual({ t: 'paragraph', inline: [text('um\ndois')] });
  });

  it('reads headings, rules and quotes', () => {
    expect(blocks('# T\n## U\n---\n> a\n> b')).toEqual([
      { t: 'heading', level: 1, inline: [text('T')] },
      { t: 'heading', level: 2, inline: [text('U')] },
      { t: 'rule' },
      { t: 'quote', blocks: [{ t: 'paragraph', inline: [text('a\nb')] }] },
    ]);
  });

  it('reads bullet and numbered lists with nesting', () => {
    expect(blocks('- a\n  - b\n- c')[0]).toMatchObject({
      t: 'list',
      items: [
        { depth: 0, marker: '•' },
        { depth: 1, marker: '–' },
        { depth: 0, marker: '•' },
      ],
    });
    expect(blocks('1. x\n2. y')[0]).toMatchObject({ t: 'list', items: [{ marker: '1.' }, { marker: '2.' }] });
  });

  it('does not take bold at the start of a line for a list', () => {
    expect(blocks('**a** b')[0].t).toBe('paragraph');
  });

  it('reads a code block, open or closed, with its markup untouched', () => {
    expect(blocks('```ts\nconst a = **b**;\n```\nfim')).toEqual([{ t: 'code', text: 'const a = **b**;' }, { t: 'paragraph', inline: [text('fim')] }]);
    expect(blocks('```\nainda\nchegando')).toEqual([{ t: 'code', text: 'ainda\nchegando' }]);
  });

  it('reads a table with alignment and pads short rows', () => {
    const [table] = blocks('| Nome | Valor |\n|:--|--:|\n| a | 1 |\n| b |');
    expect(table).toMatchObject({ t: 'table', align: ['left', 'right'] });
    if (table.t !== 'table') throw new Error('table');
    expect(table.rows).toHaveLength(2);
    expect(table.rows[1]).toHaveLength(2);
  });

  it('keeps a table header as a paragraph until the separator arrives', () => {
    expect(blocks('| Nome | Valor |')[0].t).toBe('paragraph');
    expect(blocks('| Nome | Valor |\n|---|---|')[0].t).toBe('table');
  });

  it('parses a reply that arrives in pieces without throwing, and keeps finished blocks stable', () => {
    const full = '# Gmail\n\nTestei **três** buscas:\n\n- [17 conversas](https://a.com/x) — arquivar\n- [21 recibos](https://a.com/y)\n\n| a | b |\n|---|---|\n| 1 | 2 |\n\n```py\nprint(1)\n```\nfim';
    for (let n = 0; n <= full.length; n++) expect(() => parseMarkdown(full.slice(0, n))).not.toThrow();
    const early = parseMarkdown(full.slice(0, full.indexOf('- [21'))).map((c) => c.raw);
    const late = parseMarkdown(full).map((c) => c.raw);
    expect(late.slice(0, 2)).toEqual(early.slice(0, 2));
  });

  it('knows a one-paragraph reply of plain words', () => {
    expect(plainSpeech(parseMarkdown('Oi, Leo.'))).toBe('Oi, Leo.');
    expect(plainSpeech(parseMarkdown('Oi, **Leo**.'))).toBeNull();
    expect(plainSpeech(parseMarkdown('Oi.\n\nTchau.'))).toBeNull();
  });
});
