import * as FileSystem from 'expo-file-system/legacy';
import * as Print from 'expo-print';
import * as Sharing from 'expo-sharing';
import type { SQLiteDatabase } from 'expo-sqlite';
import { addDays, clock, dayKey, MONTHS } from '@/core/dates';
import { PRINT_THEME } from '@/theme';
import { reportCsv, reportFileBase, reportHtml, type ReportInput } from './report';
import { daysFrom, entriesBetween, getSetting, planOn, setSetting } from './store';
import { DEFAULT_MEALS } from './types';

/** What the sheet offers: this week, since the current plan started, the last 30 days. */
export type ReportPeriod = 'week' | 'plan' | 'month';

/** Longest period a report covers, so a forgotten plan start doesn't make a book. */
const MAX_DAYS = 92;
const NAME_KEY = 'report_name';

/** First and last day of [period], ending today. */
export async function periodRange(db: SQLiteDatabase, period: ReportPeriod, now: number): Promise<[string, string]> {
  const today = dayKey(now);
  if (period === 'week') return [addDays(today, -6), today];
  if (period === 'month') return [addDays(today, -29), today];
  const start = (await planOn(db, today))?.startsOn ?? addDays(today, -6);
  return [start < addDays(today, -(MAX_DAYS - 1)) ? addDays(today, -(MAX_DAYS - 1)) : start, today];
}

export const loadReportName = (db: SQLiteDatabase) => getSetting(db, NAME_KEY);

/** Reads the period from the database, each day with the goals and meals it had. */
export async function reportInput(db: SQLiteDatabase, opts: { from: string; to: string; name: string | null; includeMeals: boolean }, now: number): Promise<ReportInput> {
  const days = daysFrom(opts.from, opts.to);
  const entries = await entriesBetween(db, opts.from, opts.to);
  const plans = await Promise.all(days.map((d) => planOn(db, d)));
  const last = plans[plans.length - 1];
  const d = new Date(now);
  return {
    name: opts.name,
    from: opts.from,
    to: opts.to,
    today: dayKey(now),
    generatedAt: `${d.getDate()} de ${MONTHS[d.getMonth()].slice(0, 3)}, ${clock(now)}`,
    planLabel: last?.label ?? null,
    goals: last?.goals ?? null,
    days: days.map((day, i) => ({
      day,
      entries: entries.filter((e) => e.day === day),
      goals: plans[i]?.goals ?? null,
      meals: plans[i]?.meals.length ? plans[i]!.meals : DEFAULT_MEALS,
    })),
    includeMeals: opts.includeMeals,
  };
}

export type ReportResult = { uri: string; fileName: string; days: number };

/**
 * Writes the report on the device (PDF printed from HTML, or CSV) under a
 * readable name in the app's cache, and remembers the name typed for the
 * next time. Nothing goes to the network: sharing is the person's choice.
 */
export async function writeReport(
  db: SQLiteDatabase,
  opts: { period: ReportPeriod; format: 'pdf' | 'csv'; name: string; includeMeals: boolean },
  now: number,
): Promise<ReportResult> {
  const name = opts.name.trim().slice(0, 60) || null;
  await setSetting(db, NAME_KEY, name);
  const [from, to] = await periodRange(db, opts.period, now);
  const input = await reportInput(db, { from, to, name, includeMeals: opts.includeMeals }, now);
  const fileName = `${reportFileBase(from, to)}.${opts.format}`;
  const dir = `${FileSystem.cacheDirectory}reports/`;
  await FileSystem.makeDirectoryAsync(dir, { intermediates: true }).catch(() => {});
  const uri = `${dir}${fileName}`;
  await FileSystem.deleteAsync(uri, { idempotent: true });
  if (opts.format === 'csv') {
    // A byte order mark so Excel reads the accents as UTF-8.
    await FileSystem.writeAsStringAsync(uri, `﻿${reportCsv(input)}`, { encoding: FileSystem.EncodingType.UTF8 });
  } else {
    const printed = await Print.printToFileAsync({ html: reportHtml(input, PRINT_THEME) });
    await FileSystem.moveAsync({ from: printed.uri, to: uri });
  }
  return { uri, fileName, days: input.days.length };
}

/** Opens Android's share sheet for the file. */
export async function shareReport(r: ReportResult): Promise<boolean> {
  if (!(await Sharing.isAvailableAsync())) return false;
  await Sharing.shareAsync(r.uri, {
    mimeType: r.fileName.endsWith('.csv') ? 'text/csv' : 'application/pdf',
    dialogTitle: 'Relatório para a nutri',
  });
  return true;
}
