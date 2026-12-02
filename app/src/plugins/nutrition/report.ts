import { longDay, shortDay } from '@/core/dates';
import { formatAmount } from './components/format';
import { dayRows } from './meals';
import { sum } from './nutrients';
import { weekView } from './stats';
import { NUTRIENT_LABEL, NUTRIENTS, type Entry, type Goals, type PlanMeal } from './types';

export type ReportDay = { day: string; entries: Entry[]; goals: Goals | null; meals: PlanMeal[] };

export type ReportInput = {
  /** Optional, typed by the person; only on the device and in the file. */
  name: string | null;
  from: string;
  to: string;
  today: string;
  /** "1 de dez, 21:14". */
  generatedAt: string;
  /** The plan in use at the end of the period, for the goals block. */
  planLabel: string | null;
  goals: Goals | null;
  days: ReportDay[];
  /** Items of each meal, or only the totals per day. */
  includeMeals: boolean;
};

/** Colors of the printed page: the light theme's roles. */
export type ReportColors = { bg: string; surface: string; text: string; muted: string; accent: string };

export const TACO_CREDIT =
  'Calculado pelo Edji com a Tabela Brasileira de Composição de Alimentos (TACO), 4ª ed., NEPA/Unicamp, e estimativas. Não é avaliação nutricional.';

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const num = (v: number | null) => (v === null ? '—' : formatAmount(v));

/** `edji-nutricao-2026-11-25-a-2026-12-01`: the file name, without extension. */
export function reportFileBase(from: string, to: string): string {
  return `edji-nutricao-${from}-a-${to}`;
}

/** "Domingo, 29" or "Terça, 1 (em aberto)". */
const dayTitle = (d: string, today: string) => `${shortDay(d).replace(/ de [a-z]+$/, '')}${d === today ? ' (em aberto)' : ''}`;

/** "Arroz branco 100 g*": an item for the report; * assumed portion, ~ estimate outside the table. */
function itemText(e: Entry): string {
  const qty = [e.portion, e.grams !== null ? `${formatAmount(e.grams)} g` : null].filter(Boolean).join(', ');
  return `${e.name}${qty ? ` ${qty}` : ''}${e.assumed ? '*' : ''}${e.source === 'estimate' ? '~' : ''}`;
}

/**
 * The report as an A4 page of HTML, printed to PDF on the device: the
 * plan's goals, the average of closed days against them with bars, the
 * week's balance, a table day by day and, when asked, what was eaten in each
 * meal. The TACO credit goes on every report, as its license asks.
 */
export function reportHtml(input: ReportInput, c: ReportColors): string {
  const w = weekView(input.days, input.today);
  const g = input.goals;
  const bar = (value: number | null, goal: number | null) => {
    const share = value === null || !goal ? 0 : Math.min(1, (value / goal) * 0.8);
    return `<div class="track">${share > 0 ? `<div class="fill" style="width:${(share * 100).toFixed(1)}%"></div>` : ''}${goal ? '<div class="tick"></div>' : ''}</div>`;
  };
  const avgRows = NUTRIENTS.map((k) => {
    const label = k === 'fiber' && g?.fiber != null ? 'Fibra, mín.' : NUTRIENT_LABEL[k];
    const unit = k === 'kcal' ? 'kcal' : 'g';
    const goal = g?.[k] ?? null;
    return `<tr><td class="lbl">${label}</td><td class="barcell">${bar(w.average[k], goal)}</td><td class="r">${num(w.average[k])}${goal !== null ? ` de ${num(goal)}` : ''} ${unit}</td></tr>`;
  }).join('');
  const b = w.balance;
  const dayRowsHtml = w.days
    .map((d, i) => {
      const meals = input.days[i];
      const rows = dayRows(meals.meals);
      const named = rows.filter((m) => meals.entries.some((e) => e.meal === m)).length;
      const t = d.total;
      return `<tr class="${d.logged ? '' : 'muted'}"><td>${esc(dayTitle(d.day, input.today))}</td><td class="r">${d.logged ? num(t.kcal) : '—'}</td><td class="r">${d.logged ? num(t.protein) : '—'}</td><td class="r">${d.logged ? num(t.carbs) : '—'}</td><td class="r">${d.logged ? num(t.fat) : '—'}</td><td class="r">${d.logged ? num(t.fiber) : '—'}</td><td class="r">${named} de ${rows.length}</td></tr>`;
    })
    .join('');
  const diary = !input.includeMeals
    ? ''
    : `<h2 class="break">O que comi</h2>${input.days
        .filter((d) => d.entries.length)
        .map((d) => {
          const total = sum(d.entries.map((e) => e.nutrients)).total;
          const rows = dayRows(d.meals);
          const empty = rows.filter((m) => !d.entries.some((e) => e.meal === m));
          const meals = rows
            .filter((m) => d.entries.some((e) => e.meal === m))
            .map((m) => {
              const items = d.entries.filter((e) => e.meal === m);
              const kcal = sum(items.map((e) => e.nutrients)).total.kcal;
              return `<tr><td class="time">${esc(items[0].time)}</td><td class="meal">${esc(m)}</td><td>${items.map((e) => esc(itemText(e))).join(' · ')}</td><td class="r">${num(kcal)}</td></tr>`;
            })
            .join('');
          return `<div class="day"><div class="dayhead"><b>${esc(dayTitle(d.day, input.today))}</b><span>${num(total.kcal)} kcal · P ${num(total.protein)} · C ${num(total.carbs)} · G ${num(total.fat)} · Fibra ${num(total.fiber)}</span></div><table class="items">${meals}</table>${empty.length ? `<p class="muted small">${d.day === input.today ? 'Ainda sem registro' : 'Não anotadas'}: ${esc(empty.join(', ').toLowerCase())}.</p>` : ''}</div>`;
        })
        .join('')}`;
  const goalsBlock = g
    ? `<div class="card"><b>Metas${input.planLabel ? ` do plano (${esc(input.planLabel)})` : ''}</b><div class="goals">${NUTRIENTS.map(
        (k) => `<div><span class="muted">${k === 'fiber' ? 'Fibra, mínimo' : NUTRIENT_LABEL[k]}</span><br/><b>${num(g[k])} ${k === 'kcal' ? 'kcal' : 'g'}</b></div>`,
      ).join('')}</div></div>`
    : '<div class="card">Sem plano no período: só a soma do que foi anotado.</div>';
  return `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"/><style>
@page { size: A4; margin: 16mm 14mm; }
body { font-family: sans-serif; color: ${c.text}; background: ${c.bg}; font-size: 11pt; }
h1 { font-size: 18pt; margin: 4px 0; } h2 { font-size: 13pt; margin: 18px 0 6px; }
.muted { color: ${c.muted}; } .small { font-size: 9.5pt; } .r { text-align: right; white-space: nowrap; }
.top { display: flex; justify-content: space-between; color: ${c.muted}; font-size: 9.5pt; }
.card { background: ${c.surface}; border-radius: 12px 12px 12px 3px; padding: 10px 12px; margin: 12px 0; }
.goals { display: flex; gap: 14px; margin-top: 6px; } .goals div { flex: 1; }
table { width: 100%; border-collapse: collapse; } td, th { padding: 4px 4px; vertical-align: top; }
th { color: ${c.muted}; font-weight: normal; text-align: right; border-bottom: 1px solid ${c.accent}; } th:first-child { text-align: left; }
.days td { border-bottom: 1px solid ${c.surface}; } tr.muted td { color: ${c.muted}; }
.lbl { width: 90px; } .barcell { width: 55%; }
.track { position: relative; height: 7px; background: ${c.surface}; } .fill { height: 7px; background: ${c.accent}; }
.tick { position: absolute; left: 80%; top: -3px; width: 2px; height: 13px; background: ${c.accent}; }
.break { page-break-before: always; } .day { page-break-inside: avoid; margin-bottom: 12px; }
.dayhead { display: flex; justify-content: space-between; border-bottom: 1px solid ${c.accent}; padding: 4px 0; }
.items td { border-bottom: 1px solid ${c.surface}; font-size: 10pt; } .time { color: ${c.muted}; width: 40px; } .meal { width: 110px; }
footer { margin-top: 18px; border-top: 1px solid ${c.surface}; padding-top: 6px; color: ${c.muted}; font-size: 9pt; }
</style></head><body>
<div class="top"><span>${input.name ? `${esc(input.name)} · ` : ''}Edji · Nutrição</span><span>Gerado em ${esc(input.generatedAt)}</span></div>
<h1>Relatório de alimentação</h1>
<div class="muted">${esc(longDay(input.from))} a ${esc(longDay(input.to))}</div>
${goalsBlock}
<h2>Média por dia, nos ${w.closedDays} ${w.closedDays === 1 ? 'dia fechado' : 'dias fechados'} com registro</h2>
<table>${avgRows}</table>
<p><b>Saldo do período:</b> ${b ? `${num(b.value)} kcal <span class="muted">(meta ${num(b.goal)} − anotado ${num(b.logged)}, em ${b.days} ${b.days === 1 ? 'dia' : 'dias'})</span>` : '<span class="muted">sem dias fechados com meta</span>'}</p>
<h2>Dia a dia</h2>
<table class="days"><tr><th>Dia</th><th>kcal</th><th>P</th><th>C</th><th>G</th><th>Fibra</th><th>Refeições</th></tr>${dayRowsHtml}</table>
${diary}
<footer>${TACO_CREDIT} * porção suposta: a quantidade não foi dita. ~ alimento fora da tabela, valor estimado. Dias fechados: dias que já terminaram e têm registro.</footer>
</body></html>`;
}

const CSV_HEADER = ['data', 'hora', 'refeicao', 'alimento', 'porcao', 'gramas', 'kcal', 'proteina_g', 'carboidrato_g', 'gordura_g', 'fibra_g', 'origem', 'porcao_suposta'];

/** A cell for Excel in pt-BR: `;` between cells, decimal comma, quotes doubled. */
function cell(v: string | number | null): string {
  if (v === null) return '';
  const s = typeof v === 'number' ? String(v).replace('.', ',') : v;
  return /[;"\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

/** One line per item, for a spreadsheet: what the PDF shows, without layout. */
export function reportCsv(input: ReportInput): string {
  const lines = [CSV_HEADER.join(';')];
  for (const d of input.days) {
    for (const e of d.entries) {
      const n = e.nutrients;
      const origin = e.source === 'taco' ? 'TACO' : e.source === 'user' ? 'alimento salvo' : 'estimado';
      lines.push(
        [d.day, e.time, e.meal, e.name, e.portion, e.grams, n.kcal, n.protein, n.carbs, n.fat, n.fiber, origin, e.assumed ? 'sim' : 'não'].map(cell).join(';'),
      );
    }
  }
  return `${lines.join('\r\n')}\r\n`;
}
