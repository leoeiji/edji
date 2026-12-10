import type { IconName } from '@/ui';
import { describeCronText } from './cron';
import type { PermissionId } from '@/core/permissions';
import { describeAction, type DescribeContext } from './describe';
import type { Action, Routine, RoutineFailure, RoutineRun, Trigger, Weekday } from './types';

/**
 * The "Painel" list and detail of the Routines screen (ADR 0029, Figma 5h ·
 * B1 and B2): which group a routine goes in, its icon, the short
 * "gatilho → ação" line and the time on the right. Pure, so it is tested
 * without rendering.
 */

/** Attention: on, but a permission is missing or a firing failed and waits for a fix. */
export type RoutineGroup = 'attention' | 'on' | 'off';

export const GROUP_TITLES: Record<RoutineGroup, string> = { attention: 'Precisa de atenção', on: 'Ligadas', off: 'Desligadas' };

export type RoutineFilter = 'all' | 'attention' | 'edji';

export function routineGroup(r: Pick<Routine, 'enabled'>, missing: PermissionId[], openFailures: number): RoutineGroup {
  if (!r.enabled) return 'off';
  return missing.length > 0 || openFailures > 0 ? 'attention' : 'on';
}

const CAR = /\b(carro|car|auto|carplay|android auto)\b/i;

/** The icon of a routine: what sets it off, or what it does when that says more (a purchase on the card). */
export function routineIcon(r: Pick<Routine, 'trigger' | 'actions' | 'createdBy'>): IconName {
  const t = r.trigger;
  if (r.actions.some((a) => a.kind === 'run_tool' && a.tool === 'finance.add')) return 'card';
  if (r.actions.some((a) => a.kind === 'run_tool' && a.tool.startsWith('nutrition.'))) return 'apple';
  switch (t.kind) {
    case 'bluetooth':
      return CAR.test(t.device.name) ? 'car' : 'phone';
    case 'wifi':
      return 'wave';
    case 'place':
      return 'home';
    case 'time':
      return r.createdBy === 'edji' ? 'sun' : 'clock';
    case 'notification':
      return 'bell';
    case 'calendar':
      return 'calendar';
  }
}

const SHORT_DAYS: Record<Weekday, string> = { 1: 'seg', 2: 'ter', 3: 'qua', 4: 'qui', 5: 'sex', 6: 'sáb', 7: 'dom' };

/** The trigger in a few words: "Bluetooth Carro", "7:00, dias úteis", "Notificação Nubank". */
export function shortTrigger(t: Trigger, ctx: DescribeContext): string {
  switch (t.kind) {
    case 'bluetooth':
      return t.event === 'connected' ? `Bluetooth ${t.device.name}` : `Sair do Bluetooth ${t.device.name}`;
    case 'wifi':
      return t.event === 'connected' ? `Wi-Fi ${t.ssid}` : `Sair do Wi-Fi ${t.ssid}`;
    case 'place': {
      const place = ctx.placeName(t.placeId) ?? 'lugar apagado';
      return t.event === 'enter' ? `Chegar em ${place}` : `Sair de ${place}`;
    }
    case 'time':
      return t.cron ? describeCronText(t.cron) : `${t.at}, ${shortDays(t.days)}`;
    case 'notification':
      return `Notificação ${t.appLabel}`;
    case 'calendar':
      return `${t.minutesBefore} min antes de evento`;
  }
}

function shortDays(days: Weekday[]): string {
  const key = days.join(',');
  if (days.length === 0 || key === '1,2,3,4,5,6,7') return 'todo dia';
  if (key === '1,2,3,4,5') return 'dias úteis';
  if (key === '6,7') return 'fins de semana';
  return days.map((d) => SHORT_DAYS[d]).join(', ');
}

// Plugins don't import each other, so the tools that routines run most get their words here.
const TOOL_WORDS: Record<string, string> = {
  'finance.add': 'registrar gasto',
  'nutrition.remind_if_missing': 'lembrar de anotar a refeição',
};

/** One action in a few words: "abrir Spotify", "registrar gasto", "Edji fala". */
export function shortAction(a: Action): string {
  switch (a.kind) {
    case 'run_tool':
      return TOOL_WORDS[a.tool] ?? describeAction(a);
    case 'notify':
      return 'avisar';
    case 'speak':
      return 'falar';
    case 'ask_agent':
      return a.reply === 'conversation' ? 'Edji fala' : 'perguntar ao Edji';
    default:
      return describeAction(a);
  }
}

/** The line under the name: "Bluetooth Carro → abrir Spotify", with "+1" for each other action. */
export function routineFlow(r: Pick<Routine, 'trigger' | 'actions'>, ctx: DescribeContext): string {
  const [first, ...rest] = r.actions;
  const does = first ? shortAction(first) : 'nada';
  return `${shortTrigger(r.trigger, ctx)} → ${does}${rest.length ? ` +${rest.length}` : ''}`;
}

/** The time on the right of a row: "07:55" today, "ontem", "12/11", or "—" when it never ran. */
export function lastRunLabel(lastRunAt: number | null, now: number = Date.now()): string {
  if (!lastRunAt) return '—';
  const d = new Date(lastRunAt);
  const days = Math.round((startOfDay(now) - startOfDay(lastRunAt)) / 86_400_000);
  if (days === 0) return `${pad(d.getHours())}:${pad(d.getMinutes())}`;
  if (days === 1) return 'ontem';
  return `${pad(d.getDate())}/${pad(d.getMonth() + 1)}`;
}

/** How many times the routine ran this month, among the runs the screen loaded. */
export function runsThisMonth(runs: Pick<RoutineRun, 'routineId' | 'firedAt'>[], routineId: string, now: number = Date.now()): number {
  const n = new Date(now);
  const start = new Date(n.getFullYear(), n.getMonth(), 1).getTime();
  return runs.filter((r) => r.routineId === routineId && r.firedAt >= start).length;
}

/** The status line under the name in the detail: "Ligada · 23 vezes no mês". */
export function statusLine(enabled: boolean, monthRuns: number): string {
  const state = enabled ? 'Ligada' : 'Desligada';
  if (monthRuns === 0) return `${state} · não rodou este mês`;
  return `${state} · ${monthRuns === 1 ? '1 vez' : `${monthRuns} vezes`} no mês`;
}

// The buttons of the detail don't change the routine: only the agent does (ADR 0005). They send these to the chat.

export function fixMessage(name: string, failure: Pick<RoutineFailure, 'reason'>): string {
  return `A rotina “${name}” falhou: ${failure.reason}. Vê o que aconteceu, conserta e reprocessa.`;
}

export function testMessage(name: string): string {
  return `Testa a rotina “${name}” com os exemplos dela e me diz o resultado.`;
}

export function retryMessage(name: string): string {
  return `Reprocessa a última falha da rotina “${name}”.`;
}

export function toggleMessage(name: string, enabled: boolean): string {
  return enabled ? `Desativa a rotina “${name}”.` : `Ativa a rotina “${name}”.`;
}

export function deleteMessage(name: string): string {
  return `Apaga a rotina “${name}”.`;
}

/** What the "Nova rotina" field sends: the person's words as a request to create one. */
export function newRoutineMessage(text: string): string {
  return `Quero criar uma rotina: ${text.trim()}`;
}

function startOfDay(timestamp: number): number {
  const d = new Date(timestamp);
  return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
}

function pad(n: number): string {
  return String(n).padStart(2, '0');
}
