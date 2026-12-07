import type { Vote } from './store';

/** How far back the Feed's firings look at the votes. */
export const TASTE_DAYS = 30;
/** Posts named per side, so a long history doesn't crowd the instructions. */
const PER_SIDE = 8;

/**
 * What the person said of recent posts ("Esse post foi útil?"), for the
 * instructions of a firing that writes a post: favour the topics and angles
 * marked useful, avoid the others. Empty without votes. Pure.
 */
export function tasteText(votes: Vote[]): string {
  if (votes.length === 0) return '';
  const side = (f: -1 | 1) => {
    const own = votes.filter((v) => v.feedback === f);
    const names = own.slice(0, PER_SIDE).map((v) => `"${v.title}" (${v.topic})`);
    const more = own.length - names.length;
    return names.length ? `${names.join('; ')}${more > 0 ? ` e mais ${more}` : ''}` : '';
  };
  const liked = side(1);
  const disliked = side(-1);
  return [
    `O que a pessoa achou dos posts dos últimos ${TASTE_DAYS} dias:`,
    liked && `foram úteis ${liked}.`,
    disliked && `Não foram úteis ${disliked}.`,
    'Traga mais do assunto, do ângulo e do tamanho dos úteis e menos dos que não foram, sem repetir os mesmos posts.',
  ]
    .filter(Boolean)
    .join(' ');
}
