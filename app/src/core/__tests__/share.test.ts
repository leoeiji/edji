import { MAX_SHARED_TEXT, mergeDraftText, shareDraft, sharedText } from '../share';

const MB = 1024 * 1024;
const file = (name: string, mime: string | null, size = 1000, uri: string | null = `file:///cache/shared/${name}`) => ({ uri, name, mime, size });

describe('sharedText', () => {
  it('puts a page title above its link', () => {
    expect(sharedText('Receita de bolo de cenoura', 'https://exemplo.com/bolo')).toBe('Receita de bolo de cenoura\nhttps://exemplo.com/bolo');
  });

  it('does not repeat a subject the text already holds', () => {
    expect(sharedText('Bolo', 'Bolo de cenoura: https://exemplo.com/bolo')).toBe('Bolo de cenoura: https://exemplo.com/bolo');
    expect(sharedText('Veja este vídeo https://exemplo.com/v', 'https://exemplo.com/v')).toBe('Veja este vídeo https://exemplo.com/v');
  });

  it('takes whichever is there and trims it', () => {
    expect(sharedText(null, '  anota isso  ')).toBe('anota isso');
    expect(sharedText('Só o assunto', null)).toBe('Só o assunto');
    expect(sharedText(null, null)).toBe('');
  });

  it('caps a huge text', () => {
    const out = sharedText(null, 'a'.repeat(MAX_SHARED_TEXT + 50));
    expect(out).toHaveLength(MAX_SHARED_TEXT + 1);
    expect(out.endsWith('…')).toBe(true);
  });
});

describe('shareDraft', () => {
  it('accepts images, PDFs and text files with the chat rules', () => {
    const draft = shareDraft({
      text: null,
      subject: null,
      items: [file('IMG_2041.jpg', 'image/jpeg'), file('extrato.pdf', 'application/pdf'), file('lista.txt', null)],
    });
    expect(draft.error).toBeNull();
    expect(draft.files.map((f) => [f.kind, f.name, f.mime])).toEqual([
      ['image', 'IMG_2041.jpg', 'image/jpeg'],
      ['file', 'extrato.pdf', 'application/pdf'],
      ['file', 'lista.txt', 'text/plain'],
    ]);
  });

  it('leaves out what the chat cannot read and says why', () => {
    const draft = shareDraft({ text: 'olha isso', subject: null, items: [file('musica.mp3', 'audio/mpeg'), file('foto.png', 'image/png')] });
    expect(draft.text).toBe('olha isso');
    expect(draft.files.map((f) => f.name)).toEqual(['foto.png']);
    expect(draft.error).toContain('"musica.mp3" não dá');
  });

  it('explains a file the phone did not copy', () => {
    expect(shareDraft({ text: null, subject: null, items: [file('video.pdf', 'application/pdf', 30 * MB, null)] }).error).toBe('"video.pdf" passa de 10 MB.');
    expect(shareDraft({ text: null, subject: null, items: [file('x.pdf', 'application/pdf', 0, null)] }).error).toBe('Não consegui abrir "x.pdf".');
  });

  it('counts the attachments already waiting in the composer', () => {
    const draft = shareDraft({ text: null, subject: null, items: [file('a.jpg', 'image/jpeg'), file('b.jpg', 'image/jpeg')] }, 3);
    expect(draft.files.map((f) => f.name)).toEqual(['a.jpg']);
    expect(draft.error).toBe('No máximo 4 anexos por mensagem.');
  });
});

describe('mergeDraftText', () => {
  it('fills an empty composer and keeps what was typed', () => {
    expect(mergeDraftText('', 'https://exemplo.com')).toBe('https://exemplo.com');
    expect(mergeDraftText('resume: ', 'https://exemplo.com')).toBe('resume:\n\nhttps://exemplo.com');
    expect(mergeDraftText('já escrevi', '')).toBe('já escrevi');
  });
});
