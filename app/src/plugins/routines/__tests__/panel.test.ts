import {
  deleteMessage,
  fixMessage,
  lastRunLabel,
  newRoutineMessage,
  routineFlow,
  routineGroup,
  routineIcon,
  runsThisMonth,
  statusLine,
  toggleMessage,
} from '../panel';
import type { Action, Routine, Trigger } from '../types';

const ctx = { placeName: (id: string) => (id === 'p1' ? 'Casa' : undefined) };

function routine(trigger: Trigger, actions: Action[], extra: Partial<Routine> = {}): Routine {
  return {
    id: 'r1',
    name: 'Teste',
    trigger,
    steps: [],
    actions,
    examples: [],
    enabled: true,
    createdBy: 'agent',
    createdAt: 0,
    updatedAt: 0,
    lastRunAt: null,
    ...extra,
  };
}

const car: Trigger = { kind: 'bluetooth', event: 'connected', device: { address: 'AA', name: 'Carro' } };
const spotify: Action = { kind: 'open_app', packageName: 'com.spotify.music', label: 'Spotify' };
const spend: Action = { kind: 'run_tool', tool: 'finance.add', input: {} };

describe('routines panel', () => {
  it('puts a routine that is on but misses a permission or has a failure under attention', () => {
    expect(routineGroup({ enabled: true }, ['notifications'], 0)).toBe('attention');
    expect(routineGroup({ enabled: true }, [], 2)).toBe('attention');
    expect(routineGroup({ enabled: true }, [], 0)).toBe('on');
    expect(routineGroup({ enabled: false }, ['notifications'], 3)).toBe('off');
  });

  it('picks the icon from the card purchase first, then from the trigger', () => {
    expect(routineIcon(routine({ kind: 'notification', packageName: 'x', appLabel: 'Banco' }, [spend]))).toBe('card');
    expect(routineIcon(routine(car, [spotify]))).toBe('car');
    expect(routineIcon(routine({ ...car, device: { address: 'B', name: 'Fone' } }, [spotify]))).toBe('phone');
    expect(routineIcon(routine({ kind: 'time', at: '07:00', days: [1, 2, 3, 4, 5] }, [spotify], { createdBy: 'edji' }))).toBe('sun');
    expect(routineIcon(routine({ kind: 'place', event: 'enter', placeId: 'p1' }, [spotify]))).toBe('home');
  });

  it('writes the short line with the trigger, the first action and how many more', () => {
    expect(routineFlow(routine(car, [spotify]), ctx)).toBe('Bluetooth Carro → abrir Spotify');
    expect(routineFlow(routine({ kind: 'notification', packageName: 'x', appLabel: 'Banco' }, [spend]), ctx)).toBe('Notificação Banco → registrar gasto');
    expect(routineFlow(routine({ kind: 'time', at: '07:00', days: [1, 2, 3, 4, 5] }, [{ kind: 'ask_agent', prompt: 'p', reply: 'conversation' }]), ctx)).toBe(
      '07:00, dias úteis → Edji fala',
    );
    expect(routineFlow(routine({ kind: 'place', event: 'enter', placeId: 'p1' }, [spotify, { kind: 'sound_mode', mode: 'normal' }]), ctx)).toBe(
      'Chegar em Casa → abrir Spotify +1',
    );
  });

  it('shows the hour today, "ontem" yesterday, the date before and a dash when it never ran', () => {
    const now = new Date(2026, 11, 6, 20, 0).getTime();
    expect(lastRunLabel(new Date(2026, 11, 6, 7, 55).getTime(), now)).toBe('07:55');
    expect(lastRunLabel(new Date(2026, 11, 5, 23, 10).getTime(), now)).toBe('ontem');
    expect(lastRunLabel(new Date(2026, 10, 28, 9, 0).getTime(), now)).toBe('28/11');
    expect(lastRunLabel(null, now)).toBe('—');
  });

  it('counts this month’s runs of one routine for the status line', () => {
    const now = new Date(2026, 11, 6).getTime();
    const runs = [
      { routineId: 'r1', firedAt: new Date(2026, 11, 1, 0, 5).getTime() },
      { routineId: 'r1', firedAt: new Date(2026, 11, 5).getTime() },
      { routineId: 'r1', firedAt: new Date(2026, 10, 30, 23, 59).getTime() },
      { routineId: 'r2', firedAt: new Date(2026, 11, 5).getTime() },
    ];
    expect(runsThisMonth(runs, 'r1', now)).toBe(2);
    expect(statusLine(true, 2)).toBe('Ligada · 2 vezes no mês');
    expect(statusLine(true, 1)).toBe('Ligada · 1 vez no mês');
    expect(statusLine(false, 0)).toBe('Desligada · não rodou este mês');
  });

  it('turns each button into a request to the chat', () => {
    expect(fixMessage('Gastos', { reason: 'Não achou o valor' })).toBe('A rotina “Gastos” falhou: Não achou o valor. Vê o que aconteceu, conserta e reprocessa.');
    expect(toggleMessage('Gastos', true)).toBe('Desativa a rotina “Gastos”.');
    expect(toggleMessage('Gastos', false)).toBe('Ativa a rotina “Gastos”.');
    expect(deleteMessage('Gastos')).toBe('Apaga a rotina “Gastos”.');
    expect(newRoutineMessage('  quando eu sair de casa, avisa  ')).toBe('Quero criar uma rotina: quando eu sair de casa, avisa');
  });
});
