/** What the screens and the totals count. Fiber is a minimum goal; the others are targets. */
export const NUTRIENTS = ['kcal', 'protein', 'carbs', 'fat', 'fiber'] as const;
export type Nutrient = (typeof NUTRIENTS)[number];

/** Amounts of one item or a total. null: unknown (the table had no value, or nobody said). Never read null as zero. */
export type Nutrients = Record<Nutrient, number | null>;

export const NUTRIENT_LABEL: Record<Nutrient, string> = { kcal: 'Energia', protein: 'Proteína', carbs: 'Carboidrato', fat: 'Gordura', fiber: 'Fibra' };
export const NUTRIENT_UNIT: Record<Nutrient, string> = { kcal: 'kcal', protein: 'g', carbs: 'g', fat: 'g', fiber: 'g' };

/**
 * Where an item's numbers came from, shown next to it and in reports:
 * `taco` the table, `user` a food the person described (a label), `plan` the
 * nutritionist's plan, `estimate` the model's guess for a food the table lacks.
 */
export type FoodSource = 'taco' | 'user' | 'estimate';

/** How the label or the person names one serving: "scoop" of 30 g, "pote" of 170 g. */
export type Serving = { name: string; grams: number };

/** Where a food of the person came from: a label photo, a homemade recipe, or a guess. */
export type FoodOrigin = 'label' | 'recipe' | 'estimate';

/** A food the tools can log: per 100 g (TACO, labels) or per unit (a food the person defined by unit). */
export type Food = {
  /** `taco:3`, `user:7`. The only thing `nutrition.log` accepts besides an estimate. */
  ref: string;
  name: string;
  source: FoodSource;
  basis: '100g' | 'unit';
  /** Grams of one unit, when known (a slice, a pot). */
  unitGrams: number | null;
  nutrients: Nutrients;
  /** Values the table marks as trace, read as zero but kept apart. */
  trace: Nutrient[];
  /** The person's foods only: their serving ("2 scoops" is 60 g) and where the numbers came from. */
  serving?: Serving | null;
  /** A per-unit food's unit as the label says it ("pote"), when it has no grams. */
  unitName?: string | null;
  origin?: FoodOrigin | null;
};

/** "Fora do plano": always the last row of a day, for what fits no meal of the plan. */
export const OUTSIDE_PLAN = 'Fora do plano';

/** Meals of a day with no plan. */
export const DEFAULT_MEALS: PlanMeal[] = [
  { name: 'Café da manhã', time: '07:00', description: null, kcal: null },
  { name: 'Almoço', time: '12:30', description: null, kcal: null },
  { name: 'Lanche', time: '16:00', description: null, kcal: null },
  { name: 'Jantar', time: '20:00', description: null, kcal: null },
];

/** A meal of the plan, in order. [kcal] is the app's estimate of what the plan describes, never the nutritionist's number. */
export type PlanMeal = { name: string; time: string | null; description: string | null; kcal: number | null };

/** Goals of a day; any of them may be missing. Fiber is a minimum. */
export type Goals = Nutrients;

/**
 * A diet plan. `draft` comes from the agent reading the nutritionist's PDF
 * and waits for the person; only the screen's button makes it `active`
 * (never a tool, never by voice). Each day uses the plan that started on or
 * before it, so past days keep the goals they had.
 */
export type Plan = {
  id: number;
  status: 'draft' | 'active' | 'ended';
  /** "PDF de 10 de nov", "Metas à mão". */
  label: string;
  goals: Goals;
  meals: PlanMeal[];
  /** The nutritionist's notes, copied ("Salada à vontade no almoço"). */
  notes: string[];
  /** First day it counts (YYYY-MM-DD), set when saved. */
  startsOn: string | null;
  /** Day after the last one it counted, when replaced or deleted. */
  endsOn: string | null;
  createdAt: number;
};

/** One logged item. Its numbers are a frozen copy: changing the table never changes the past. */
export type Entry = {
  id: number;
  day: string;
  meal: string;
  /** When it was eaten, HH:MM, when said; else when it was logged. */
  time: string;
  name: string;
  ref: string | null;
  source: FoodSource;
  grams: number | null;
  /** How the person said it: "4 colheres", "1 concha". */
  portion: string | null;
  /** The quantity was not said: the app (or the model) assumed a usual portion. */
  assumed: boolean;
  nutrients: Nutrients;
  /** Per 100 g or per unit, kept so a corrected quantity can be recomputed. */
  basis: { per: '100g' | 'unit'; nutrients: Nutrients } | null;
  createdAt: number;
};
