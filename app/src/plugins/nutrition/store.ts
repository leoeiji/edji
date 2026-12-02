import type { SQLiteDatabase } from 'expo-sqlite';
import { addDays, dayKey } from '@/core/dates';
import { EMPTY } from './nutrients';
import { DEFAULT_MEALS, NUTRIENTS, type Entry, type Food, type FoodOrigin, type Goals, type Nutrients, type Plan, type PlanMeal, type Serving } from './types';

type Db = Pick<SQLiteDatabase, 'runAsync' | 'getAllAsync' | 'getFirstAsync'>;

/**
 * Schema of the `nutrition` plugin, in `edji.db`. TACO is not here: it ships
 * in the app (`data/taco.ts`) and is read from memory. `nutrition_foods` holds
 * the person's own foods (labels, homemade). Plans keep `starts_on` and
 * `ends_on` so each day reads the goals it had. An entry is one item with a
 * frozen copy of its numbers and of the per-100 g (or per-unit) basis, so a
 * corrected quantity is recomputed without the table.
 */
export const NUTRITION_MIGRATIONS = [
  {
    version: 1,
    sql: `
      CREATE TABLE nutrition_foods (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        name TEXT NOT NULL UNIQUE COLLATE NOCASE,
        basis TEXT NOT NULL CHECK (basis IN ('100g', 'unit')),
        unit_grams REAL,
        kcal REAL, protein REAL, carbs REAL, fat REAL, fiber REAL,
        created_at INTEGER NOT NULL
      );
      CREATE TABLE nutrition_plans (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        status TEXT NOT NULL CHECK (status IN ('draft', 'active', 'ended')),
        label TEXT NOT NULL,
        kcal REAL, protein REAL, carbs REAL, fat REAL, fiber REAL,
        meals TEXT NOT NULL,
        notes TEXT NOT NULL,
        starts_on TEXT,
        ends_on TEXT,
        created_at INTEGER NOT NULL
      );
      CREATE TABLE nutrition_entries (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        day TEXT NOT NULL,
        meal TEXT NOT NULL,
        time TEXT NOT NULL,
        name TEXT NOT NULL,
        ref TEXT,
        source TEXT NOT NULL CHECK (source IN ('taco', 'user', 'estimate')),
        grams REAL,
        portion TEXT,
        assumed INTEGER NOT NULL DEFAULT 0,
        kcal REAL, protein REAL, carbs REAL, fat REAL, fiber REAL,
        basis TEXT,
        created_at INTEGER NOT NULL
      );
      CREATE INDEX nutrition_entries_day ON nutrition_entries (day, meal);
    `,
  },
  {
    version: 2,
    sql: `CREATE TABLE nutrition_settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);`,
  },
  {
    // Meus alimentos (ADR 0016): the serving and origin of a food, and the label read but not yet confirmed.
    version: 3,
    sql: `
      ALTER TABLE nutrition_foods ADD COLUMN serving_name TEXT;
      ALTER TABLE nutrition_foods ADD COLUMN serving_grams REAL;
      ALTER TABLE nutrition_foods ADD COLUMN origin TEXT;
      CREATE TABLE nutrition_food_drafts (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        payload TEXT NOT NULL,
        created_at INTEGER NOT NULL
      );
    `,
  },
];

const cols = NUTRIENTS.join(', ');
const nutrientsOfRow = (r: Record<string, unknown>): Nutrients => {
  const n = { ...EMPTY };
  for (const k of NUTRIENTS) n[k] = typeof r[k] === 'number' ? (r[k] as number) : null;
  return n;
};
const values = (n: Nutrients) => NUTRIENTS.map((k) => n[k]);

// ---- own foods

type FoodRow = {
  id: number;
  name: string;
  basis: '100g' | 'unit';
  unit_grams: number | null;
  serving_name: string | null;
  serving_grams: number | null;
  origin: FoodOrigin | null;
} & Record<string, unknown>;

const foodOf = (r: FoodRow): Food => ({
  ref: `user:${r.id}`,
  name: r.name,
  source: 'user',
  basis: r.basis,
  unitGrams: r.unit_grams,
  nutrients: nutrientsOfRow(r),
  trace: [],
  serving: r.serving_name && r.serving_grams ? { name: r.serving_name, grams: r.serving_grams } : null,
  unitName: r.basis === 'unit' ? r.serving_name : null,
  origin: r.origin,
});

/** What makes one of the person's foods, before it gets an id. */
export type OwnFoodInput = {
  name: string;
  basis: '100g' | 'unit';
  unitGrams: number | null;
  nutrients: Nutrients;
  serving?: Serving | null;
  unitName?: string | null;
  origin?: FoodOrigin | null;
};

export async function listOwnFoods(db: Db): Promise<Food[]> {
  return (await db.getAllAsync<FoodRow>(`SELECT * FROM nutrition_foods ORDER BY name`)).map(foodOf);
}

export async function ownFood(db: Db, id: number): Promise<Food | null> {
  const r = await db.getFirstAsync<FoodRow>(`SELECT * FROM nutrition_foods WHERE id = ?`, id);
  return r ? foodOf(r) : null;
}

/** Adds or replaces (same name, ignoring case) one of the person's foods. */
export async function saveOwnFood(db: Db, f: OwnFoodInput, now: number): Promise<Food> {
  await db.runAsync(
    `INSERT INTO nutrition_foods (name, basis, unit_grams, ${cols}, serving_name, serving_grams, origin, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(name) DO UPDATE SET basis = excluded.basis, unit_grams = excluded.unit_grams,
       kcal = excluded.kcal, protein = excluded.protein, carbs = excluded.carbs, fat = excluded.fat, fiber = excluded.fiber,
       serving_name = excluded.serving_name, serving_grams = excluded.serving_grams, origin = excluded.origin`,
    f.name,
    f.basis,
    f.unitGrams,
    ...values(f.nutrients),
    f.serving?.name ?? f.unitName ?? null,
    f.serving?.grams ?? null,
    f.origin ?? null,
    now,
  );
  const r = await db.getFirstAsync<FoodRow>(`SELECT * FROM nutrition_foods WHERE name = ? COLLATE NOCASE`, f.name);
  return foodOf(r!);
}

/**
 * Renames a food or changes its serving; the numbers never change here (a
 * new label does that). Returns why not when the name belongs to another food.
 */
export async function editOwnFood(db: Db, id: number, change: { name?: string; serving?: Serving | null }): Promise<Food | string> {
  const food = await ownFood(db, id);
  if (!food) return 'Esse alimento não existe mais.';
  if (change.name && change.name.toLowerCase() !== food.name.toLowerCase()) {
    const taken = await db.getFirstAsync(`SELECT id FROM nutrition_foods WHERE name = ? COLLATE NOCASE AND id != ?`, change.name, id);
    if (taken) return `Já existe um alimento chamado ${change.name}.`;
  }
  const serving = change.serving === undefined ? food.serving ?? null : change.serving;
  await db.runAsync(
    `UPDATE nutrition_foods SET name = ?, serving_name = ?, serving_grams = ? WHERE id = ?`,
    change.name ?? food.name,
    serving?.name ?? (change.serving === undefined ? food.unitName ?? null : null),
    serving?.grams ?? null,
    id,
  );
  return (await ownFood(db, id))!;
}

/** Deletes one of the person's foods. What was already logged with it keeps its frozen numbers. */
export async function deleteOwnFood(db: Db, id: number): Promise<boolean> {
  return (await db.runAsync(`DELETE FROM nutrition_foods WHERE id = ?`, id)).changes > 0;
}

/** Keeps a label the person still has to confirm; only the newest few stay. */
export async function saveFoodDraft(db: Db, f: OwnFoodInput, now: number): Promise<number> {
  const r = await db.runAsync(`INSERT INTO nutrition_food_drafts (payload, created_at) VALUES (?, ?)`, JSON.stringify(f), now);
  await db.runAsync(`DELETE FROM nutrition_food_drafts WHERE id <= ?`, r.lastInsertRowId - 5);
  return r.lastInsertRowId;
}

export async function foodDraft(db: Db, id: number): Promise<OwnFoodInput | null> {
  const r = await db.getFirstAsync<{ payload: string }>(`SELECT payload FROM nutrition_food_drafts WHERE id = ?`, id);
  return r ? parseJson<OwnFoodInput | null>(r.payload, null) : null;
}

export async function deleteFoodDraft(db: Db, id: number): Promise<void> {
  await db.runAsync(`DELETE FROM nutrition_food_drafts WHERE id = ?`, id);
}

// ---- plans

type PlanRow = { id: number; status: Plan['status']; label: string; meals: string; notes: string; starts_on: string | null; ends_on: string | null; created_at: number } & Record<string, unknown>;

const parseJson = <T>(text: string, fallback: T): T => {
  try {
    return JSON.parse(text) as T;
  } catch {
    return fallback;
  }
};

const planOf = (r: PlanRow): Plan => ({
  id: r.id,
  status: r.status,
  label: r.label,
  goals: nutrientsOfRow(r),
  meals: parseJson<PlanMeal[]>(r.meals, []),
  notes: parseJson<string[]>(r.notes, []),
  startsOn: r.starts_on,
  endsOn: r.ends_on,
  createdAt: r.created_at,
});

export type PlanInput = { label: string; goals: Goals; meals: PlanMeal[]; notes: string[] };

/** Stores the draft read from a PDF, replacing any earlier draft. Never touches the plan in use. */
export async function saveDraft(db: Db, p: PlanInput, now: number): Promise<Plan> {
  await db.runAsync(`DELETE FROM nutrition_plans WHERE status = 'draft'`);
  const r = await db.runAsync(
    `INSERT INTO nutrition_plans (status, label, ${cols}, meals, notes, created_at) VALUES ('draft', ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    p.label,
    ...values(p.goals),
    JSON.stringify(p.meals),
    JSON.stringify(p.notes),
    now,
  );
  return (await planById(db, r.lastInsertRowId))!;
}

export async function planById(db: Db, id: number): Promise<Plan | null> {
  const r = await db.getFirstAsync<PlanRow>(`SELECT * FROM nutrition_plans WHERE id = ?`, id);
  return r ? planOf(r) : null;
}

export async function draftPlan(db: Db): Promise<Plan | null> {
  const r = await db.getFirstAsync<PlanRow>(`SELECT * FROM nutrition_plans WHERE status = 'draft' ORDER BY id DESC LIMIT 1`);
  return r ? planOf(r) : null;
}

export async function discardDraft(db: Db): Promise<void> {
  await db.runAsync(`DELETE FROM nutrition_plans WHERE status = 'draft'`);
}

/** The plan that counted on [day]: started on or before it and not ended by then. */
export async function planOn(db: Db, day: string): Promise<Plan | null> {
  const r = await db.getFirstAsync<PlanRow>(
    `SELECT * FROM nutrition_plans WHERE status IN ('active', 'ended') AND starts_on <= ? AND (ends_on IS NULL OR ends_on > ?)
     ORDER BY starts_on DESC, id DESC LIMIT 1`,
    day,
    day,
  );
  return r ? planOf(r) : null;
}

/**
 * Makes a plan the one in use from [startsOn]: the draft (by the screen's
 * "Salvar plano", never by a tool) or goals typed by hand. The plan in use
 * ends the day before, so earlier days keep their goals. A plan that began
 * on that same day is replaced.
 */
export async function activatePlan(db: Db, source: { draftId: number } | { manual: PlanInput }, startsOn: string, now: number): Promise<Plan> {
  let id: number;
  if ('draftId' in source) {
    id = source.draftId;
  } else {
    const p = source.manual;
    const r = await db.runAsync(
      `INSERT INTO nutrition_plans (status, label, ${cols}, meals, notes, created_at) VALUES ('draft', ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      p.label,
      ...values(p.goals),
      JSON.stringify(p.meals),
      JSON.stringify(p.notes),
      now,
    );
    id = r.lastInsertRowId;
  }
  await db.runAsync(`DELETE FROM nutrition_plans WHERE status IN ('active', 'ended') AND starts_on >= ? AND id <> ?`, startsOn, id);
  await db.runAsync(`UPDATE nutrition_plans SET status = 'ended', ends_on = ? WHERE status = 'active' AND id <> ?`, startsOn, id);
  await db.runAsync(`UPDATE nutrition_plans SET status = 'active', starts_on = ?, ends_on = NULL WHERE id = ?`, startsOn, id);
  return (await planById(db, id))!;
}

/** Ends the plan in use from [day] on: past days keep their goals, from then on there are none. */
export async function endPlan(db: Db, day: string): Promise<void> {
  await db.runAsync(`DELETE FROM nutrition_plans WHERE status = 'active' AND starts_on >= ?`, day);
  await db.runAsync(`UPDATE nutrition_plans SET status = 'ended', ends_on = ? WHERE status = 'active'`, day);
}

/** Meals of [day]: its plan's, or the defaults. */
export async function mealsOn(db: Db, day: string): Promise<PlanMeal[]> {
  const plan = await planOn(db, day);
  return plan?.meals.length ? plan.meals : DEFAULT_MEALS;
}

// ---- entries

type EntryRow = {
  id: number;
  day: string;
  meal: string;
  time: string;
  name: string;
  ref: string | null;
  source: Entry['source'];
  grams: number | null;
  portion: string | null;
  assumed: number;
  basis: string | null;
  created_at: number;
} & Record<string, unknown>;

const entryOf = (r: EntryRow): Entry => ({
  id: r.id,
  day: r.day,
  meal: r.meal,
  time: r.time,
  name: r.name,
  ref: r.ref,
  source: r.source,
  grams: r.grams,
  portion: r.portion,
  assumed: r.assumed === 1,
  nutrients: nutrientsOfRow(r),
  basis: r.basis ? parseJson<Entry['basis']>(r.basis, null) : null,
  createdAt: r.created_at,
});

export type NewEntry = Omit<Entry, 'id' | 'createdAt'>;

export async function insertEntry(db: Db, e: NewEntry, now: number): Promise<Entry> {
  const r = await db.runAsync(
    `INSERT INTO nutrition_entries (day, meal, time, name, ref, source, grams, portion, assumed, ${cols}, basis, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    e.day,
    e.meal,
    e.time,
    e.name,
    e.ref,
    e.source,
    e.grams,
    e.portion,
    e.assumed ? 1 : 0,
    ...values(e.nutrients),
    e.basis ? JSON.stringify(e.basis) : null,
    now,
  );
  return (await entryById(db, r.lastInsertRowId))!;
}

export async function entryById(db: Db, id: number): Promise<Entry | null> {
  const r = await db.getFirstAsync<EntryRow>(`SELECT * FROM nutrition_entries WHERE id = ?`, id);
  return r ? entryOf(r) : null;
}

export async function updateEntry(db: Db, e: Entry): Promise<void> {
  await db.runAsync(
    `UPDATE nutrition_entries SET meal = ?, time = ?, grams = ?, portion = ?, assumed = ?, kcal = ?, protein = ?, carbs = ?, fat = ?, fiber = ? WHERE id = ?`,
    e.meal,
    e.time,
    e.grams,
    e.portion,
    e.assumed ? 1 : 0,
    ...values(e.nutrients),
    e.id,
  );
}

export async function deleteEntry(db: Db, id: number): Promise<boolean> {
  return (await db.runAsync(`DELETE FROM nutrition_entries WHERE id = ?`, id)).changes > 0;
}

/** Entries from [from] to [to] (YYYY-MM-DD, both included), by day, then time. */
export async function entriesBetween(db: Db, from: string, to: string): Promise<Entry[]> {
  const rows = await db.getAllAsync<EntryRow>(`SELECT * FROM nutrition_entries WHERE day >= ? AND day <= ? ORDER BY day, time, id`, from, to);
  return rows.map(entryOf);
}

/**
 * The last days [meal] was logged before [before], newest first, up to
 * [limit] distinct days: what "repetir de outro dia" offers.
 */
export async function recentMeals(db: Db, meal: string, before: string, limit = 3): Promise<{ day: string; entries: Entry[] }[]> {
  const days = await db.getAllAsync<{ day: string }>(
    `SELECT DISTINCT day FROM nutrition_entries WHERE meal = ? AND day < ? ORDER BY day DESC LIMIT ?`,
    meal,
    before,
    limit,
  );
  const out: { day: string; entries: Entry[] }[] = [];
  for (const { day } of days) {
    const rows = await db.getAllAsync<EntryRow>(`SELECT * FROM nutrition_entries WHERE meal = ? AND day = ? ORDER BY time, id`, meal, day);
    out.push({ day, entries: rows.map(entryOf) });
  }
  return out;
}

/** Days from [to] going back [count] days, oldest first. */
export function daysEnding(to: string, count: number): string[] {
  return Array.from({ length: count }, (_, i) => addDays(to, i - count + 1));
}

export const today = (now: number) => dayKey(now);

// ---- settings

/** A setting of the plugin (the name on the report), or null. */
export async function getSetting(db: Db, key: string): Promise<string | null> {
  return (await db.getFirstAsync<{ value: string }>(`SELECT value FROM nutrition_settings WHERE key = ?`, key))?.value ?? null;
}

export async function setSetting(db: Db, key: string, value: string | null): Promise<void> {
  if (value === null) await db.runAsync(`DELETE FROM nutrition_settings WHERE key = ?`, key);
  else await db.runAsync(`INSERT INTO nutrition_settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value`, key, value);
}

/** Every day from [from] to [to], both included. */
export function daysFrom(from: string, to: string): string[] {
  const out: string[] = [];
  for (let d = from; d <= to; d = addDays(d, 1)) out.push(d);
  return out;
}
