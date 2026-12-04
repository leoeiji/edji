import type { EngineNode, EngineSnapshot, EngineTimer, EngineTrace, TraceBranch } from '../../../modules/edji-assistant';
import { clock } from '@/core/dates';

/**
 * Pure helpers of the "Ao vivo" tab (ADR 0019): what the dial, the map and the
 * lists show from the engine's snapshot and traces. No text of a
 * notification ever reaches here: a trace's label is a device, network,
 * place, app or routine.
 */

/** A stop of the map: an engine node, or the Contexto log. */
export type LiveStop = EngineNode | 'registro';

/** The map from top to bottom; the last row is across the network. */
export const FLOW_ROWS: { key: LiveStop; label: string }[][] = [
  [
    { key: 'fontes', label: 'Fontes' },
    { key: 'despertador', label: 'Despertador' },
  ],
  [{ key: 'despachante', label: 'Despachante' }],
  [
    { key: 'registro', label: 'Registro' },
    { key: 'rotinas', label: 'Rotinas' },
    { key: 'momentos', label: 'Momentos' },
  ],
  [
    { key: 'acoes', label: 'Ações' },
    { key: 'porteiro', label: 'Porteiro' },
  ],
  [{ key: 'tarefa', label: 'Tarefa' }],
  [
    { key: 'agente', label: 'Agente ou tool' },
    { key: 'entrega', label: 'Entrega' },
  ],
  [{ key: 'rede', label: 'OpenRouter' }],
];

/** Index of the row across the network, captioned on the map. */
export const NETWORK_ROW = FLOW_ROWS.length - 1;

/** Quiet hours of the gate, in minutes of the day (22h–8h). */
export const QUIET: [number, number] = [22 * 60, 8 * 60];

/** Ring of each signal on the dial: 0 is the outer one, the timers. */
const RINGS: Record<string, number> = {
  'time.due': 0,
  'calendar.upcoming': 0,
  'agent.wake': 0,
  'place.enter': 1,
  'place.exit': 1,
  'wifi.connected': 2,
  'wifi.disconnected': 2,
  'bluetooth.connected': 3,
  'bluetooth.disconnected': 3,
  'notification.posted': 4,
};
export const DIAL_RINGS = 5;

export const ringOf = (kind: string): number => RINGS[kind] ?? 5;

export function minuteOfDay(at: number): number {
  const d = new Date(at);
  return d.getHours() * 60 + d.getMinutes();
}

/** Traces since local midnight of [now], newest first. */
export function todayTraces(traces: EngineTrace[], now: number): EngineTrace[] {
  const midnight = new Date(now);
  midnight.setHours(0, 0, 0, 0);
  return traces.filter((t) => t.at >= midnight.getTime()).sort((a, b) => b.at - a.at || b.id - a.id);
}

/** A trace that arrived or grew replaces the one with its id. */
export function upsertTrace(traces: EngineTrace[], trace: EngineTrace): EngineTrace[] {
  return [trace, ...traces.filter((t) => t.id !== trace.id)].sort((a, b) => b.at - a.at || b.id - a.id);
}

/** "Carro conectou", "Chegou em Casa", "Notificação do Banco". */
export function signalText(t: Pick<EngineTrace, 'kind' | 'label'>): string {
  switch (t.kind) {
    case 'bluetooth.connected':
      return `${t.label} conectou`;
    case 'bluetooth.disconnected':
      return `${t.label} desconectou`;
    case 'wifi.connected':
      return `Wi-Fi ${t.label}`;
    case 'wifi.disconnected':
      return `Saiu do Wi-Fi ${t.label}`;
    case 'place.enter':
      return `Chegou em ${t.label}`;
    case 'place.exit':
      return `Saiu de ${t.label}`;
    case 'notification.posted':
      return `Notificação do ${t.label}`;
    case 'time.due':
      return `${t.label} (horário)`;
    case 'calendar.upcoming':
      return `${t.label} (agenda)`;
    case 'agent.wake':
      return 'Lembrete';
    default:
      return t.label;
  }
}

const OUTCOMES: Record<TraceBranch['outcome'], string> = {
  done: 'feito',
  queued: 'na fila',
  denied: 'barrado',
  skipped: 'ignorada',
  failed: 'falhou',
  blocked: 'bloqueada',
};

/** What came of a signal, short: "Carro → Spotify: feito", "só o Registro", "ninguém ouviu". */
export function outcomeText(t: EngineTrace): string {
  if (t.branches.length === 0) return t.recorded ? 'só o Registro' : 'ninguém ouviu';
  const b = t.branches[0];
  const more = t.branches.length > 1 ? ` (+${t.branches.length - 1})` : '';
  return `${b.who}: ${b.outcome === 'denied' ? `barrado, ${b.reason.toLowerCase()}` : OUTCOMES[b.outcome]}${more}`;
}

/** Whether a signal came to nothing: no one listened, a step stopped it, the gate said no. Hollow on the dial. */
export function cameToNothing(t: EngineTrace): boolean {
  return t.branches.length === 0 || t.branches.every((b) => b.outcome === 'skipped' || b.outcome === 'denied');
}

/** Every stop a signal went through, in order and without repeats, the Contexto log included. */
export function stopsOf(t: EngineTrace): LiveStop[] {
  const out: LiveStop[] = [];
  const add = (s: LiveStop) => !out.includes(s) && out.push(s);
  const start: LiveStop = ringOf(t.kind) === 0 ? 'despertador' : 'fontes';
  add(start);
  add('despachante');
  if (t.recorded) add('registro');
  for (const b of t.branches) b.path.forEach(add);
  return out;
}

/** How many of [traces] went through each stop. */
export function stopCounts(traces: EngineTrace[]): Record<LiveStop, number> {
  const counts = Object.fromEntries(FLOW_ROWS.flat().map((s) => [s.key, 0])) as Record<LiveStop, number>;
  for (const t of traces) for (const s of stopsOf(t)) counts[s]++;
  return counts;
}

export type LiveRow = { time: string; text: string; detail: string };

/** The newest decisions of the gate, with the reason of each "no". */
export function gateRows(traces: EngineTrace[], limit = 3): LiveRow[] {
  return traces
    .flatMap((t) => t.branches.filter((b) => b.path.includes('porteiro')).map((b) => ({ at: t.at, b })))
    .slice(0, limit)
    .map(({ at, b }) => ({ time: clock(at), text: b.who, detail: b.outcome === 'denied' ? `barrou: ${b.reason}` : 'passou' }));
}

/** "em 25 min", "em 1h 5min". */
export function untilText(ms: number): string {
  const min = Math.max(0, Math.round(ms / 60_000));
  const h = Math.floor(min / 60);
  const m = min % 60;
  if (h === 0) return `em ${m} min`;
  return m ? `em ${h}h ${m}min` : `em ${h}h`;
}

const TIMER_KIND: Record<EngineTimer['kind'], string> = { routine: 'horário', calendar: 'agenda', wake: 'lembrete', refresh: 'agenda' };

export function timerRows(timers: EngineTimer[], now: number, limit = 3): LiveRow[] {
  return timers.slice(0, limit).map((x) => ({ time: clock(x.at), text: `${x.label} · ${TIMER_KIND[x.kind]}`, detail: untilText(x.at - now) }));
}

/** Place, Wi-Fi, Bluetooth and battery, always in this order; "—" when nothing is known. */
export function stateRows(s: Pick<EngineSnapshot, 'facts' | 'wifi' | 'charging'>): { label: string; value: string }[] {
  const of = (prefix: string) => s.facts.filter((f) => f.key.startsWith(prefix)).sort((a, b) => b.since - a.since);
  const place = of('place:')[0];
  const links = of('bluetooth:');
  const wifi = s.wifi ?? of('wifi')[0]?.label ?? null;
  return [
    { label: 'Lugar', value: place ? `${place.label}, desde ${clock(place.since)}` : '—' },
    { label: 'Wi-Fi', value: wifi ?? '—' },
    { label: 'Bluetooth', value: links.length ? links.map((l) => `${l.label}, desde ${clock(l.since)}`).join('; ') : '—' },
    { label: 'Bateria', value: s.charging === null ? '—' : s.charging ? 'carregando' : 'na bateria' },
  ];
}
