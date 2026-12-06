import type { EngineTrace, TraceBranch } from '../../../../modules/edji-assistant';
import {
  cameToNothing,
  gateRows,
  outcomeText,
  ringOf,
  signalText,
  stateRows,
  stopCounts,
  stopsOf,
  timerRows,
  todayTraces,
  untilText,
  upsertTrace,
} from '../live';

const at = (h: number, m = 0, d = 4) => new Date(2026, 11, d, h, m).getTime();
const branch = (who: string, path: TraceBranch['path'], outcome: TraceBranch['outcome'], reason = ''): TraceBranch => ({
  who,
  consumer: 'rotinas',
  path,
  outcome,
  reason,
});
const trace = (id: number, kind: string, label: string, time: number, branches: TraceBranch[] = [], recorded = false): EngineTrace => ({
  id,
  at: time,
  kind,
  label,
  recorded,
  branches,
});

const car = trace(1, 'bluetooth.connected', 'Carro', at(7, 35), [branch('Carro → Spotify', ['fontes', 'despachante', 'rotinas', 'acoes'], 'done')], true);
const brief = trace(2, 'time.due', 'Bom dia', at(7), [
  branch('Bom dia', ['despertador', 'despachante', 'momentos', 'porteiro', 'tarefa', 'agente', 'rede', 'entrega'], 'done'),
]);
const night = trace(3, 'notification.posted', 'E-mail', at(22, 30), [
  branch('E-mail importante', ['fontes', 'despachante', 'momentos', 'porteiro'], 'denied', 'Silêncio das 22h às 8h'),
]);

describe('Ao vivo (ADR 0019)', () => {
  it('names a signal without any notification text', () => {
    expect(signalText(car)).toBe('Carro conectou');
    expect(signalText(night)).toBe('Notificação do E-mail');
    expect(signalText(trace(4, 'place.exit', 'Trabalho', 0))).toBe('Saiu de Trabalho');
    expect(signalText(brief)).toBe('Bom dia (horário)');
  });

  it('says what came of a signal, and which came to nothing', () => {
    expect(outcomeText(car)).toBe('Carro → Spotify: feito');
    expect(outcomeText(night)).toBe('E-mail importante: barrado, silêncio das 22h às 8h');
    expect(outcomeText(trace(5, 'wifi.connected', 'Casa', 0, [], true))).toBe('só o Registro');
    expect(cameToNothing(night)).toBe(true);
    expect(cameToNothing(car)).toBe(false);
  });

  it('lists the stops of a path once, with the log, and counts them over the day', () => {
    expect(stopsOf(car)).toEqual(['fontes', 'despachante', 'registro', 'rotinas', 'acoes']);
    const counts = stopCounts([car, brief, night]);
    expect(counts.despachante).toBe(3);
    expect(counts.porteiro).toBe(2);
    expect(counts.rede).toBe(1);
    expect(counts.registro).toBe(1);
  });

  it('puts timers on the outer ring and the rest inside', () => {
    expect(ringOf('time.due')).toBe(0);
    expect(ringOf('agent.wake')).toBe(0);
    expect(ringOf('place.enter')).toBe(1);
    expect(ringOf('notification.posted')).toBe(4);
  });

  it('keeps today only, newest first, and replaces a trace that grew', () => {
    const yesterday = trace(9, 'wifi.connected', 'Casa', at(23, 0, 3));
    expect(todayTraces([car, yesterday, night], at(23)).map((t) => t.id)).toEqual([3, 1]);
    const grown = { ...brief, branches: [{ ...brief.branches[0], outcome: 'queued' as const }] };
    expect(upsertTrace([brief, car], grown)[1]).toBe(grown);
  });

  it('shows the gate decisions with the reason of each no', () => {
    expect(gateRows([night, car, brief])).toEqual([
      { time: '22:30', text: 'E-mail importante', detail: 'barrou: Silêncio das 22h às 8h' },
      { time: '07:00', text: 'Bom dia', detail: 'passou' },
    ]);
  });

  it('counts down to the next timers and keeps the state rows fixed', () => {
    expect(untilText(25 * 60_000)).toBe('em 25 min');
    expect(untilText(65 * 60_000)).toBe('em 1h 5min');
    expect(timerRows([{ id: 1, kind: 'wake', label: 'ver a entrega', at: at(9) }], at(7, 30))).toEqual([
      { time: '09:00', text: 'ver a entrega · lembrete', detail: 'em 1h 30min' },
    ]);
    expect(stateRows({ facts: [], wifi: null, charging: null }).map((r) => r.value)).toEqual(['—', '—', '—', '—']);
    const rows = stateRows({ facts: [{ key: 'place:p1', label: 'Casa', since: at(18, 40) }], wifi: 'Casa', charging: true });
    expect(rows).toEqual([
      { label: 'Lugar', value: 'Casa, desde 18:40' },
      { label: 'Wi-Fi', value: 'Casa' },
      { label: 'Bluetooth', value: '—' },
      { label: 'Bateria', value: 'carregando' },
    ]);
  });
});
