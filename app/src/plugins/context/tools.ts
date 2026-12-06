import type { Tool } from '@/core/plugin';
import { RECENT_LIMIT, recentText } from './context';
import { NATIVE_SIGNALS } from './native';
import { SIGNAL_KINDS, type SignalKind, type SignalSource } from './types';

const HOUR_MS = 60 * 60 * 1000;
const MAX_HOURS = 168;

type RecentParams = { hours?: number; kind?: string };

/** Which kinds a `kind` filter means: `bluetooth` covers connected and disconnected. */
function kindsFor(kind: string | undefined): SignalKind[] | null {
  if (!kind) return [];
  const k = kind.trim();
  const matched = SIGNAL_KINDS.filter((s) => s === k || s.startsWith(`${k}.`));
  return matched.length ? matched : null;
}

/** `context.recent`: what the phone noticed lately, read on the device (ADR 0018). Not a routine action. */
export function contextTools(source: SignalSource = NATIVE_SIGNALS, now: () => number = Date.now): Tool<any>[] {
  const recent: Tool<RecentParams> = {
    name: 'context.recent',
    doing: 'Olhando o contexto',
    readOnly: true,
    label: 'Ver sinais do aparelho',
    description:
      'Lista o que o aparelho percebeu nas últimas horas: Bluetooth conectado e desconectado, Wi-Fi, lugares salvos (chegou, saiu), ' +
      'de quais apps chegaram notificações (nunca o texto) e apps abertos (se a pessoa liberou o acesso ao uso). ' +
      'Use para perguntas como "a que horas cheguei em casa?" ou "quando saí do carro?".',
    parameters: {
      type: 'object',
      properties: {
        hours: { type: 'integer', description: `Quantas horas para trás, de 1 a ${MAX_HOURS}. Padrão: 24.` },
        kind: { type: 'string', enum: ['bluetooth', 'wifi', 'place', 'notification', 'app', ...SIGNAL_KINDS], description: 'Só um tipo de sinal.' },
      },
    },
    async run({ hours, kind }) {
      const h = Math.min(MAX_HOURS, Math.max(1, Math.round(typeof hours === 'number' && Number.isFinite(hours) ? hours : 24)));
      const kinds = kindsFor(kind);
      if (!kinds) return { ok: false, reply: 'Não conheço esse tipo de sinal.' };
      const at = now();
      const signals = await source.recentSignals(at - h * HOUR_MS, RECENT_LIMIT + 1, kinds);
      return { ok: true, reply: recentText(signals, h, at) };
    },
  };
  return [recent];
}
