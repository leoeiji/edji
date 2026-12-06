import type { PermissionId } from '@/core/permissions';
import type { IconName } from '@/ui';
import { requiredPermissions, usesNetwork } from './requirements';
import type { Action, Trigger } from './types';

export type ReadyCategory = 'banks' | 'money' | 'commute' | 'day' | 'health';

export const READY_CATEGORIES: { id: ReadyCategory; title: string }[] = [
  { id: 'banks', title: 'Bancos' },
  { id: 'money', title: 'Dinheiro' },
  { id: 'commute', title: 'Deslocamento' },
  { id: 'day', title: 'Dia a dia' },
  { id: 'health', title: 'Saúde' },
];

/** One part of a ready routine as the preview shows it; [ask] is what the Edji will ask in the chat. */
export type ReadyPart = { text: string; ask?: string };

/**
 * A routine the person adds from a list instead of describing it (ADR 0028).
 * Adding never saves anything here: it sends [request] to the chat, and the
 * agent builds the routine with the `create_routine` skill, asking for what
 * only the person knows (the place, the car, the bank app).
 */
export type ReadyRoutine = {
  id: string;
  title: string;
  category: ReadyCategory;
  /** A sub-list inside the category: the bank's name in "Bancos". */
  group?: string;
  icon: IconName;
  /** What it does, in one short sentence. */
  summary: string;
  /** Trigger and actions in a few words, for the list: "Bluetooth → abrir app". */
  flow: string;
  when: ReadyPart;
  if?: ReadyPart;
  does: ReadyPart[];
  /** Something to know before adding: where the bank sends its alerts. */
  note?: string;
  /** What the person asks the Edji, after "Quero adicionar a rotina pronta “título”:". */
  request: string;
  /**
   * The routine's shape with placeholder targets, only to list its
   * permissions and whether it uses the network; never saved.
   */
  shape: { trigger: Trigger; actions: Action[] };
};

const DEVICE = { address: '00:00:00:00:00:00', name: 'Carro' };
const NOTIFICATION: Trigger = { kind: 'notification', packageName: 'x', appLabel: 'x' };
const LOG_MONEY: Action = { kind: 'run_tool', tool: 'finance.add', input: {} };

/**
 * Banks and wallets with a ready routine for each kind of alert. Where the
 * alert comes from is what each bank documents; no notification format is
 * built in (AGENTS.md): the Edji reads a real one on the device and writes
 * the steps from it.
 */
const BANKS: { name: string; note?: string; sms?: boolean }[] = [
  { name: 'Nubank', note: 'O app avisa cada compra no cartão e cada Pix. Dá para escolher os avisos no próprio app.' },
  { name: 'Itaú', note: 'Os avisos de compra e de Pix vêm do app do Itaú. Confira se as notificações dele estão ligadas.' },
  { name: 'Bradesco', note: 'As compras no crédito também chegam por SMS; a rotina pode escutar o app de mensagens.', sms: true },
  { name: 'Banco do Brasil', note: 'O App BB e o SMS avisam cada transação.', sms: true },
  { name: 'Caixa', note: 'A Caixa avisa por SMS, a partir de valores que você define no Internet Banking.', sms: true },
  { name: 'Santander', note: 'O app Santander avisa as compras no cartão; libere as notificações dele no celular.' },
  { name: 'BTG Pactual', note: 'Os avisos vêm do app BTG Pactual Banking.' },
  { name: 'Inter', note: 'Os avisos vêm do app do Inter.' },
  { name: 'C6 Bank', note: 'O C6 avisa pelo app sem precisar ligar nada.' },
  { name: 'Mercado Pago', note: 'O app permite escolher os avisos de pagamentos e transferências.' },
  { name: 'PicPay', note: 'Os avisos vêm do app do PicPay.' },
];

function slug(name: string): string {
  return name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_|_$/g, '');
}

function bankRoutines(bank: (typeof BANKS)[number]): ReadyRoutine[] {
  const from = bank.sms ? `o ${bank.name} avisar (pelo app ou por SMS)` : `o app do ${bank.name} avisar`;
  const when = (what: string): ReadyPart => ({ text: `O ${bank.name} avisar ${what}`, ask: 'O Edji lê um aviso de exemplo no seu celular' });
  const base = { category: 'banks' as const, group: bank.name, ...(bank.note ? { note: bank.note } : {}) };
  return [
    {
      ...base,
      id: `${slug(bank.name)}_card`,
      title: `Compras no cartão · ${bank.name}`,
      icon: 'card',
      summary: 'Cada compra no crédito ou no débito vira um gasto em Finanças.',
      flow: 'Notificação → registrar gasto',
      when: when('uma compra no cartão'),
      does: [{ text: 'Registrar o gasto com valor, loja e horário' }],
      request: `quando ${from} uma compra no cartão, registra o gasto com o valor e a loja, na conta ${bank.name}.`,
      shape: { trigger: NOTIFICATION, actions: [LOG_MONEY] },
    },
    {
      ...base,
      id: `${slug(bank.name)}_pix_in`,
      title: `Pix recebido · ${bank.name}`,
      icon: 'income',
      summary: 'Anota a entrada com quem mandou e o valor.',
      flow: 'Notificação → registrar entrada',
      when: when('um Pix recebido'),
      does: [{ text: 'Registrar a entrada com valor e quem mandou' }],
      request: `quando ${from} que recebi um Pix, registra a entrada com o valor e quem mandou, na conta ${bank.name}.`,
      shape: { trigger: NOTIFICATION, actions: [LOG_MONEY] },
    },
    {
      ...base,
      id: `${slug(bank.name)}_pix_out`,
      title: `Pix enviado · ${bank.name}`,
      icon: 'wallet',
      summary: 'Cada Pix que você manda vira um gasto, com para quem foi.',
      flow: 'Notificação → registrar gasto',
      when: when('um Pix enviado'),
      does: [{ text: 'Registrar o gasto com valor e para quem foi' }],
      request: `quando ${from} que mandei um Pix, registra o gasto com o valor e para quem foi, na conta ${bank.name}.`,
      shape: { trigger: NOTIFICATION, actions: [LOG_MONEY] },
    },
  ];
}

export const READY_ROUTINES: ReadyRoutine[] = [
  ...BANKS.flatMap(bankRoutines),
  {
    id: 'other_bank_card',
    title: 'Compras de outro banco',
    category: 'money',
    icon: 'card',
    summary: 'Para um banco ou cartão que não está na lista: cada compra avisada vira um gasto.',
    flow: 'Notificação → registrar gasto',
    when: { text: 'O banco avisar uma compra', ask: 'O Edji pergunta qual app e lê um aviso de exemplo' },
    does: [{ text: 'Registrar o gasto com valor, loja e horário' }],
    request: 'quando o app do meu banco avisar uma compra, registra o gasto com o valor e a loja.',
    shape: { trigger: NOTIFICATION, actions: [LOG_MONEY] },
  },
  {
    id: 'salary',
    title: 'Salário caiu',
    category: 'money',
    icon: 'income',
    summary: 'Quando o salário entra, registra a entrada e te avisa.',
    flow: 'Notificação, se for o salário → registrar, avisar',
    when: { text: 'O banco avisar um depósito', ask: 'O Edji pergunta qual banco e como o salário aparece' },
    if: { text: 'For o salário' },
    does: [{ text: 'Registrar a entrada' }, { text: 'Mostrar “Salário caiu”' }],
    request: 'quando o meu banco avisar que o salário caiu, registra a entrada e me mostra um aviso “Salário caiu”.',
    shape: { trigger: NOTIFICATION, actions: [LOG_MONEY, { kind: 'notify', text: 'x' }] },
  },
  {
    id: 'big_purchase_voice',
    title: 'Compras faladas no fone',
    category: 'money',
    icon: 'wave',
    summary: 'Com fone ou no carro, fala cada compra que o banco avisar.',
    flow: 'Notificação → falar',
    when: { text: 'O banco avisar uma compra', ask: 'O Edji pergunta qual banco' },
    does: [{ text: 'Falar a compra em voz alta, só no fone ou no carro' }],
    request: 'quando o meu banco avisar uma compra, fala em voz alta o valor e a loja, só no fone ou no carro.',
    shape: { trigger: NOTIFICATION, actions: [{ kind: 'speak', text: 'x', route: 'headset' }] },
  },
  {
    id: 'car_music',
    title: 'Música no carro',
    category: 'commute',
    icon: 'car',
    summary: 'Abre o app de música assim que o celular conecta no carro.',
    flow: 'Bluetooth → abrir app',
    when: { text: 'Conectar no Bluetooth do carro', ask: 'O Edji pergunta qual é o carro' },
    does: [{ text: 'Abrir o app de música', ask: 'O Edji pergunta qual app' }],
    request: 'quando eu conectar no Bluetooth do carro, abre o meu app de música.',
    shape: { trigger: { kind: 'bluetooth', event: 'connected', device: DEVICE }, actions: [{ kind: 'open_app', packageName: 'x', label: 'x' }] },
  },
  {
    id: 'car_messages',
    title: 'Mensagens no carro',
    category: 'commute',
    icon: 'wave',
    summary: 'No carro, lê em voz alta as mensagens de quem você escolher.',
    flow: 'Notificação, se no carro → falar',
    when: { text: 'Chegar uma mensagem', ask: 'O Edji pergunta de qual app e de quem' },
    if: { text: 'Conectado no carro', ask: 'O Edji pergunta qual é o carro' },
    does: [{ text: 'Ler a mensagem em voz alta, só no fone ou no carro' }],
    request: 'quando eu estiver conectado no carro e chegar mensagem de alguém que eu escolher, lê a mensagem em voz alta.',
    shape: {
      trigger: { kind: 'notification', packageName: 'x', appLabel: 'x', senders: ['x'] },
      actions: [{ kind: 'speak', text: 'x', route: 'headset' }],
    },
  },
  {
    id: 'headphones_podcast',
    title: 'Fone conectado',
    category: 'commute',
    icon: 'wave',
    summary: 'Ao conectar o fone Bluetooth, abre o app de podcast ou de música.',
    flow: 'Bluetooth → abrir app',
    when: { text: 'Conectar no fone', ask: 'O Edji pergunta qual é o fone' },
    does: [{ text: 'Abrir o app', ask: 'O Edji pergunta qual app' }],
    request: 'quando eu conectar o meu fone Bluetooth, abre o meu app de podcast.',
    shape: { trigger: { kind: 'bluetooth', event: 'connected', device: DEVICE }, actions: [{ kind: 'open_app', packageName: 'x', label: 'x' }] },
  },
  {
    id: 'home_arrival',
    title: 'Cheguei em casa',
    category: 'commute',
    icon: 'home',
    summary: 'Ao chegar em casa, volta o som pro normal e te dá as boas-vindas.',
    flow: 'Lugar → modo de som, aviso',
    when: { text: 'Chegar em casa', ask: 'O Edji pergunta onde fica' },
    does: [{ text: 'Som normal' }, { text: 'Mostrar “Bem-vindo de volta”' }],
    request: 'quando eu chegar em casa, volta o celular pro som normal e me mostra “Bem-vindo de volta”.',
    shape: {
      trigger: { kind: 'place', event: 'enter', placeId: 'x' },
      actions: [
        { kind: 'sound_mode', mode: 'normal' },
        { kind: 'notify', text: 'x' },
      ],
    },
  },
  {
    id: 'home_leaving',
    title: 'Saí de casa',
    category: 'commute',
    icon: 'home',
    summary: 'Ao sair de casa, lembra de conferir chave, carteira e celular.',
    flow: 'Lugar → aviso',
    when: { text: 'Sair de casa', ask: 'O Edji pergunta onde fica' },
    does: [{ text: 'Mostrar “Chave, carteira, celular?”' }],
    request: 'quando eu sair de casa, me mostra um aviso “Chave, carteira, celular?”.',
    shape: { trigger: { kind: 'place', event: 'exit', placeId: 'x' }, actions: [{ kind: 'notify', text: 'x' }] },
  },
  {
    id: 'work_vibrate',
    title: 'Modo trabalho',
    category: 'commute',
    icon: 'phone',
    summary: 'No Wi-Fi do trabalho, o celular só vibra.',
    flow: 'Wi-Fi → vibrar',
    when: { text: 'Conectar no Wi-Fi do trabalho', ask: 'O Edji pergunta qual rede' },
    does: [{ text: 'Deixar no vibrar' }],
    request: 'quando eu conectar no Wi-Fi do trabalho, deixa o celular no vibrar.',
    shape: { trigger: { kind: 'wifi', event: 'connected', ssid: 'x' }, actions: [{ kind: 'sound_mode', mode: 'vibrate' }] },
  },
  {
    id: 'before_meeting',
    title: 'Antes de reunião',
    category: 'day',
    icon: 'calendar',
    summary: '15 minutos antes de cada evento, avisa com o título e o local.',
    flow: 'Agenda → aviso',
    when: { text: '15 min antes de um evento da agenda' },
    does: [{ text: 'Mostrar o título, a hora e o local' }],
    request: '15 minutos antes de cada evento da minha agenda, me mostra um aviso com o título, a hora e o local.',
    shape: { trigger: { kind: 'calendar', minutesBefore: 15 }, actions: [{ kind: 'notify', text: 'x' }] },
  },
  {
    id: 'meeting_silence',
    title: 'Silêncio em reunião',
    category: 'day',
    icon: 'bell',
    summary: 'Na hora de cada evento da agenda, deixa o celular no vibrar.',
    flow: 'Agenda → vibrar',
    when: { text: '1 min antes de um evento da agenda' },
    does: [{ text: 'Deixar no vibrar' }],
    request: '1 minuto antes de cada evento da minha agenda, deixa o celular no vibrar.',
    shape: { trigger: { kind: 'calendar', minutesBefore: 1 }, actions: [{ kind: 'sound_mode', mode: 'vibrate' }] },
  },
  {
    id: 'night_silence',
    title: 'Silêncio à noite',
    category: 'day',
    icon: 'bell',
    summary: 'Às 23h liga o Não perturbe; às 7h volta o som.',
    flow: 'Horário → Não perturbe',
    when: { text: 'Às 23h, todo dia', ask: 'O Edji confirma o horário' },
    does: [{ text: 'Ligar o Não perturbe' }],
    request: 'todo dia às 23h liga o Não perturbe, e às 7h volta o som pro normal (pode ser em duas rotinas).',
    shape: { trigger: { kind: 'time', at: '23:00', days: [] }, actions: [{ kind: 'sound_mode', mode: 'dnd' }] },
  },
  {
    id: 'good_morning',
    title: 'Bom dia',
    category: 'day',
    icon: 'sun',
    summary: 'Às 7h nos dias úteis, o Edji manda agenda, gastos e lembretes do dia.',
    flow: 'Horário → Edji escreve',
    when: { text: 'Às 7h, nos dias úteis', ask: 'O Edji confirma o horário' },
    does: [{ text: 'O Edji escreve o resumo do dia na conversa Edji' }],
    request: 'nos dias úteis às 7h, me manda na conversa Edji um resumo do dia com a agenda, os gastos e os lembretes.',
    shape: { trigger: { kind: 'time', at: '07:00', days: [1, 2, 3, 4, 5] }, actions: [{ kind: 'ask_agent', prompt: 'x', reply: 'conversation' }] },
  },
  {
    id: 'day_close',
    title: 'Fim do expediente',
    category: 'day',
    icon: 'clock',
    summary: 'Às 18h nos dias úteis, o Edji resume o que gastou e o que tem amanhã.',
    flow: 'Horário → Edji escreve',
    when: { text: 'Às 18h, nos dias úteis', ask: 'O Edji confirma o horário' },
    does: [{ text: 'O Edji escreve os gastos do dia e a agenda de amanhã na conversa Edji' }],
    request: 'nos dias úteis às 18h, me manda na conversa Edji o que gastei hoje e o que tenho na agenda amanhã.',
    shape: { trigger: { kind: 'time', at: '18:00', days: [1, 2, 3, 4, 5] }, actions: [{ kind: 'ask_agent', prompt: 'x', reply: 'conversation' }] },
  },
  {
    id: 'medicine',
    title: 'Hora do remédio',
    category: 'health',
    icon: 'bell',
    summary: 'Todo dia no horário escolhido, um aviso para tomar o remédio.',
    flow: 'Horário → aviso',
    when: { text: 'Todo dia, num horário', ask: 'O Edji pergunta o horário e o nome do remédio' },
    does: [{ text: 'Mostrar o aviso do remédio' }],
    request: 'todo dia num horário que eu escolher, me mostra um aviso para tomar o meu remédio.',
    shape: { trigger: { kind: 'time', at: '08:00', days: [] }, actions: [{ kind: 'notify', text: 'x' }] },
  },
  {
    id: 'meal_reminder',
    title: 'Lembrete de anotar o almoço',
    category: 'health',
    icon: 'apple',
    summary: 'Às 14h, avisa só se o almoço ainda não foi anotado na Nutrição.',
    flow: 'Horário → conferir a refeição',
    when: { text: 'Às 14h, todo dia', ask: 'O Edji confirma o horário e a refeição' },
    does: [{ text: 'Avisar se o almoço estiver vazio' }],
    request: 'todo dia às 14h, me avisa se eu ainda não anotei o almoço.',
    shape: { trigger: { kind: 'time', at: '14:00', days: [] }, actions: [{ kind: 'run_tool', tool: 'nutrition.remind_if_missing', input: {} }] },
  },
];

/** The message "Adicionar" sends to the chat (ADR 0028). */
export function readyMessage(r: Pick<ReadyRoutine, 'title' | 'request'>): string {
  return `Quero adicionar a rotina pronta “${r.title}”: ${r.request} Me pergunta o que faltar.`;
}

/** Permissions the routine will need once the Edji builds it. */
export function readyPermissions(r: ReadyRoutine): PermissionId[] {
  return requiredPermissions(r.shape);
}

/** Whether it sends text to the model with nobody present, which needs the routines opt-in. */
export function readyUsesNetwork(r: ReadyRoutine): boolean {
  return usesNetwork(r.shape);
}
