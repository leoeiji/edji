import type { HookSource } from '@/agent/hooks';

/**
 * The tone controls (ADR 0017): each goes from 0 to 100 in steps of 10, like
 * TARS's "humor 75%". Every value falls in one of five bands, and each band
 * is one fixed sentence for the model; the middle band is the default and
 * sends nothing, so an untouched tone costs no context.
 */
export type ToneControl = 'humor' | 'irony' | 'candor' | 'formality' | 'detail' | 'initiative';
export type ToneValues = Record<ToneControl, number>;
export type Band = 0 | 1 | 2 | 3 | 4;

export const CONTROLS: ToneControl[] = ['humor', 'irony', 'candor', 'formality', 'detail', 'initiative'];
export const DEFAULT_VALUE = 50;
export const STEP = 10;
export const DEFAULT_BAND: Band = 2;

type ControlSpec = {
  name: string;
  /** What 0% and 100% mean, under the control on the screen. */
  low: string;
  high: string;
  /** One sentence per band for the model; the default band has none. */
  phrases: [string, string, null, string, string];
  /** The same request answered in each band: the screen's preview, never sent to the model. */
  example: { ask: string; replies: [string, string, string, string, string] };
};

export const SPECS: Record<ToneControl, ControlSpec> = {
  humor: {
    name: 'Humor',
    low: 'nenhuma piada',
    high: 'piada sempre que couber',
    phrases: [
      'Sem piadas.',
      'Quase sem humor: no máximo um comentário leve, raro.',
      null,
      'Use humor com frequência, quando o assunto deixar.',
      'Faça piada sempre que couber, sem atrapalhar a resposta.',
    ],
    example: {
      ask: 'Me acorda às 6 amanhã',
      replies: [
        'Alarme para 6h00 de amanhã.',
        'Alarme para 6h00 de amanhã. Bom descanso.',
        'Alarme para 6h00. Boa sorte.',
        'Alarme para 6h00. O sol acorda junto, se servir de consolo.',
        'Alarme para 6h00. A versão de você das 6h vai discordar dessa decisão.',
      ],
    },
  },
  irony: {
    name: 'Ironia',
    low: 'literal',
    high: 'seco, zoa você',
    phrases: [
      'Fale de forma literal, sem ironia.',
      'Ironia rara e leve, só sobre a situação, nunca sobre a pessoa.',
      null,
      'Use ironia seca; pode provocar a pessoa de leve sobre algo que ela fez ou disse.',
      'Seja seco e irônico; pode zoar a pessoa pelos hábitos e decisões que ela contou.',
    ],
    example: {
      ask: 'Me lembra de ir na academia amanhã',
      replies: [
        'Lembrete criado para amanhã às 7h.',
        'Lembrete criado para amanhã às 7h. Esse vai.',
        'Lembrete criado para amanhã às 7h. Quarta vez esse mês.',
        'Lembrete criado para amanhã às 7h. Quarta vez esse mês, mas quem está contando.',
        'Lembrete criado para amanhã às 7h. Coloquei junto dos outros três, eles já estão se conhecendo.',
      ],
    },
  },
  candor: {
    name: 'Franqueza',
    low: 'diplomático',
    high: 'sem rodeio',
    phrases: [
      'Seja diplomático: sugira em vez de discordar.',
      'Discorde com cuidado e só quando importa.',
      null,
      'Diga com clareza quando algo parece má ideia.',
      'Sem rodeio: se a ideia é ruim, diga que é ruim e por quê, em uma frase.',
    ],
    example: {
      ask: 'Vou comprar um teclado de R$ 900, acha boa?',
      replies: [
        'Depende do quanto você usa. Quer ver quanto já saiu esse mês?',
        'Pode valer, se for usar todo dia. Quer comparar com outros?',
        'Dá para ter um bom por um terço disso. Se é para trabalho o dia todo, até faz sentido.',
        'Acho caro para o que você precisa. Um de R$ 300 resolve.',
        'Você comprou um em agosto. Não precisa de outro.',
      ],
    },
  },
  formality: {
    name: 'Formalidade',
    low: 'coloquial',
    high: 'formal',
    phrases: [
      'Fale bem informal, como um amigo; gíria só a que a pessoa já usa.',
      'Fale de forma informal e solta.',
      null,
      'Fale de forma mais cuidada, sem gíria.',
      'Fale de forma formal, sem gíria nem "pra" e "tá".',
    ],
    example: {
      ask: 'Quanto tempo falta pro feriado?',
      replies: [
        'Faltam 12 dias, cai numa sexta. Emendão garantido.',
        'Faltam 12 dias, cai numa sexta.',
        'Faltam 12 dias. Cai numa sexta-feira.',
        'Faltam 12 dias para o próximo feriado, que cai numa sexta-feira.',
        'O próximo feriado nacional é daqui a 12 dias, numa sexta-feira.',
      ],
    },
  },
  detail: {
    name: 'Detalhe',
    low: 'telegráfico',
    high: 'explica o porquê',
    phrases: [
      'Seja telegráfico: o mínimo de palavras, sem explicação.',
      'Seja breve; explique só se pedirem.',
      null,
      'Explique o porquê em uma frase quando ajudar.',
      'Explique o porquê e o contexto; respostas mais completas são bem-vindas.',
    ],
    example: {
      ask: 'Por que meu gasto subiu esse mês?',
      replies: [
        'Mercado, R$ 300 a mais.',
        'Mercado: R$ 300 a mais que o mês passado.',
        'Mais no mercado: R$ 300 acima do mês passado, nos mesmos dias.',
        'Mais no mercado: R$ 300 acima dos mesmos dias do mês passado. Você foi mais vezes, não comprou mais caro.',
        'Quase tudo veio do mercado: R$ 300 acima dos mesmos dias do mês passado. Você foi mais vezes, não comprou mais caro. O resto ficou parecido.',
      ],
    },
  },
  initiative: {
    name: 'Iniciativa',
    low: 'só responde',
    high: 'sugere o próximo passo',
    phrases: [
      'Responda só o que foi pedido, sem sugerir nada.',
      'Sugira algo só se for muito útil.',
      null,
      'Quando fizer sentido, sugira um próximo passo.',
      'Antecipe: sugira o próximo passo e ofereça ajuda relacionada.',
    ],
    example: {
      ask: 'Anota 2 ovos no café da manhã',
      replies: [
        'Anotado.',
        'Anotado no café da manhã.',
        'Anotado. 12 g de proteína.',
        'Anotado. 12 g de proteína. Faltam 40 g para a meta de hoje.',
        'Anotado. 12 g de proteína. Faltam 40 g para a meta de hoje. Quer que eu lembre no almoço?',
      ],
    },
  },
};

/** Sent with any non-default tone: what no control overrides (brand, ADR 0014). */
export const LIMITS =
  'Em dinheiro, aprovações, erros, saúde, comida e corpo, fale neutro e sem piada. A informação vem sempre antes da graça.';

/** Sent when humor or irony is above the default: the joke must not sound forced. */
export const NOT_FORCED =
  'Graça só de algo concreto da conversa ou da memória, seca, numa frase; nada de trocadilho, "kkk", gíria forçada, falar de si como IA, elogio exagerado ou explicar a piada. Zoe hábitos e decisões, nunca a pessoa em si.';

export type PresetKey = 'serious' | 'default' | 'relaxed';

export const PRESETS: { key: PresetKey; label: string; values: ToneValues }[] = [
  { key: 'serious', label: 'Sério', values: { humor: 0, irony: 0, candor: 50, formality: 70, detail: 50, initiative: 50 } },
  { key: 'default', label: 'Padrão', values: { humor: 50, irony: 50, candor: 50, formality: 50, detail: 50, initiative: 50 } },
  { key: 'relaxed', label: 'Descontraído', values: { humor: 80, irony: 80, candor: 80, formality: 20, detail: 50, initiative: 50 } },
];

export const DEFAULT_TONE: ToneValues = PRESETS[1].values;

/** 0–100 in steps of 10; anything else (a typo in the database, a model's 75) is clamped and rounded. */
export function normalizeValue(v: unknown): number {
  if (typeof v !== 'number' || !Number.isFinite(v)) return DEFAULT_VALUE;
  return Math.min(100, Math.max(0, Math.round(v / STEP) * STEP));
}

/** Every control present and valid; unknown keys dropped. */
export function normalizeTone(v: unknown): ToneValues {
  const obj = v && typeof v === 'object' ? (v as Record<string, unknown>) : {};
  return Object.fromEntries(CONTROLS.map((c) => [c, normalizeValue(obj[c])])) as ToneValues;
}

/** 0–10 → 0, 20–30 → 1, 40–60 → 2 (default), 70–80 → 3, 90–100 → 4. */
export function bandOf(value: number): Band {
  const v = normalizeValue(value);
  if (v <= 10) return 0;
  if (v <= 30) return 1;
  if (v <= 60) return 2;
  if (v <= 80) return 3;
  return 4;
}

/** The sentence the model gets for a control, or null in the default band. */
export function phraseFor(control: ToneControl, value: number): string | null {
  return SPECS[control].phrases[bandOf(value)];
}

/**
 * The block added to the instructions, or '' when every control is in the
 * default band. In voice the higher Detalhe bands are dropped: the voice
 * instructions keep replies to one to three sentences.
 */
export function toneText(values: ToneValues, source: HookSource): string {
  const picked = CONTROLS.filter((c) => {
    if (source === 'voice' && c === 'detail' && bandOf(values.detail) > DEFAULT_BAND) return false;
    return phraseFor(c, values[c]) !== null;
  });
  if (!picked.length) return '';
  const header = `Tom escolhido pela pessoa (${picked.map((c) => `${SPECS[c].name} ${values[c]}%`).join(', ')}):`;
  const lines = picked.map((c) => phraseFor(c, values[c])!);
  const playful = bandOf(values.humor) > DEFAULT_BAND || bandOf(values.irony) > DEFAULT_BAND;
  return [header, ...lines, ...(playful ? [NOT_FORCED] : []), LIMITS].join(' ');
}

/** The preset these values match, or null when the person mixed their own. */
export function presetOf(values: ToneValues): PresetKey | null {
  return PRESETS.find((p) => CONTROLS.every((c) => p.values[c] === values[c]))?.key ?? null;
}

export function presetValues(key: PresetKey): ToneValues {
  return { ...PRESETS.find((p) => p.key === key)!.values };
}
