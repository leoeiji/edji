import { tasteText } from '../taste';
import type { Vote } from '../store';

const vote = (title: string, feedback: -1 | 1, topic = 'Mercado'): Vote => ({ topic, title, feedback });

describe('tasteText', () => {
  it('says nothing without votes', () => {
    expect(tasteText([])).toBe('');
  });

  it('names the useful and the not useful posts and asks for more of the first', () => {
    const text = tasteText([vote('IVVB11 caiu 3,2%', 1), vote('Chuva às 17h', -1, 'Seu dia')]);
    expect(text).toBe(
      'O que a pessoa achou dos posts dos últimos 30 dias: foram úteis "IVVB11 caiu 3,2%" (Mercado). ' +
        'Não foram úteis "Chuva às 17h" (Seu dia). ' +
        'Traga mais do assunto, do ângulo e do tamanho dos úteis e menos dos que não foram, sem repetir os mesmos posts.',
    );
  });

  it('leaves out a side nobody voted on and counts what did not fit', () => {
    const text = tasteText(Array.from({ length: 10 }, (_, i) => vote(`Post ${i}`, 1)));
    expect(text).toContain('"Post 7" (Mercado) e mais 2.');
    expect(text).not.toContain('Não foram úteis');
  });
});
