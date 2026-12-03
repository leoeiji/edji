import { clock, dayKey, shortDay } from '@/core/dates';
import type { DeviceContext, DeviceSignal, SignalKind } from './types';

/** The most a `context.recent` reply lists; older ones are counted, not listed. */
export const RECENT_LIMIT = 60;

/** Short Portuguese verb phrase per kind, for the screen and the agent. */
const PHRASES: Record<SignalKind, (label: string) => string> = {
  'bluetooth.connected': (l) => `Conectou em ${l} (Bluetooth)`,
  'bluetooth.disconnected': (l) => `Desconectou de ${l} (Bluetooth)`,
  'wifi.connected': (l) => `Entrou no Wi-Fi ${l}`,
  'wifi.disconnected': (l) => `Saiu do Wi-Fi ${l}`,
  'place.enter': (l) => `Chegou em ${l}`,
  'place.exit': (l) => `Saiu de ${l}`,
  'notification.posted': (l) => `Notificação de ${l}`,
  'app.opened': (l) => `Abriu ${l}`,
};

/** "Conectou em Carro (Bluetooth)". */
export function signalPhrase(s: Pick<DeviceSignal, 'kind' | 'label'>): string {
  return PHRASES[s.kind](s.label);
}

/** "18:40" today, "Terça, 1 de dez, 18:40" before. */
export function whenText(at: number, now: number): string {
  return dayKey(at) === dayKey(now) ? clock(at) : `${shortDay(dayKey(at))}, ${clock(at)}`;
}

/**
 * The "Contexto" line for the newest message of a chat or voice turn (ADR
 * 0018), or null when there is nothing to say. Only what the phone knows,
 * worded as observations: the model must not read a Wi-Fi name as a place.
 */
export function contextLine(c: DeviceContext | null, now: number): string | null {
  if (!c) return null;
  const parts: string[] = [];
  if (c.place) parts.push(`no lugar ${c.place.label} desde ${whenText(c.place.since, now)}`);
  if (c.wifi) parts.push(`no Wi-Fi ${c.wifi}`);
  if (c.bluetooth.length) {
    const links = c.bluetooth.map((b) => `${b.label} (desde ${whenText(b.since, now)})`).join(', ');
    parts.push(`Bluetooth conectado a ${links}`);
  }
  if (c.battery) parts.push(`bateria ${Math.round(c.battery.level)}%${c.battery.charging ? ', carregando' : ''}`);
  if (c.lastApp) parts.push(`último app aberto: ${c.lastApp.label} às ${whenText(c.lastApp.since, now)}`);
  if (!parts.length) return null;
  return `Contexto do aparelho: ${parts.join('; ')}. Use só se ajudar a responder; não comente sem motivo.`;
}

/** The `context.recent` reply: one line per signal, oldest first, so the story reads in order. */
export function recentText(signals: DeviceSignal[], hours: number, now: number): string {
  if (!signals.length) return `Nenhum sinal nas últimas ${hours} h.`;
  const shown = signals.slice(0, RECENT_LIMIT);
  const lines = [...shown].reverse().map((s) => `${whenText(s.at, now)} · ${signalPhrase(s)}`);
  const more = signals.length > shown.length ? ['(há sinais mais antigos; peça menos horas ou um tipo só)'] : [];
  return [`Sinais das últimas ${hours} h:`, ...lines, ...more].join('\n');
}
