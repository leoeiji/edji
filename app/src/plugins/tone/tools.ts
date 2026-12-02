import type { Tool, ToolResult } from '@/core/plugin';
import { currentTone, saveTone } from './store';
import {
  CONTROLS,
  PRESETS,
  SPECS,
  normalizeValue,
  presetValues,
  toneText,
  type PresetKey,
  type ToneControl,
  type ToneValues,
} from './tone';

const fail = (reply: string): ToolResult => ({ ok: false, reply });
const PRESET_KEYS = PRESETS.map((p) => p.key);
const isControl = (v: unknown): v is ToneControl => typeof v === 'string' && (CONTROLS as string[]).includes(v);
const isPreset = (v: unknown): v is PresetKey => typeof v === 'string' && (PRESET_KEYS as string[]).includes(v);

/**
 * The whole new tone, rules and limits included, stated as replacing the
 * one in the instructions: a saved conversation keeps the tone it began
 * with, and a bare "humor 90%" would lose to it.
 */
function fromNow(text: string): string {
  return text ? `Isso vale daqui em diante, no lugar do tom das instruções: ${text}` : 'Daqui em diante, tom padrão, no lugar do tom das instruções.';
}

/** "Humor 90%, Ironia 50%, ...": every control, for the model to read back. */
export function toneLine(values: ToneValues): string {
  return CONTROLS.map((c) => `${SPECS[c].name} ${values[c]}%`).join(', ');
}

/**
 * The tone's tools (ADR 0017). The model only maps the request ("menos
 * sarcasmo" → irony, delta -20); the app clamps and rounds. The reply carries
 * the new band's sentence, because a conversation's instructions keep the
 * tone it began with. Neither is a routine action, and a change never
 * becomes a memory.
 */
export function toneTools(now: () => number = Date.now): Tool<any>[] {
  const set: Tool<{ control?: unknown; value?: unknown; delta?: unknown; preset?: unknown }> = {
    name: 'tone.set',
    label: 'Mudar o tom',
    description:
      'Muda o seu tom quando a pessoa pede ("humor 90%", "menos sarcasmo", "fica sério"). control: humor, irony (ironia/sarcasmo), candor (franqueza), formality, detail, initiative; com value (0 a 100) ou delta (ex.: "menos" é -20). Ou preset: serious, default, relaxed.',
    parameters: {
      type: 'object',
      properties: {
        control: { type: 'string', enum: CONTROLS },
        value: { type: 'integer' },
        delta: { type: 'integer' },
        preset: { type: 'string', enum: PRESET_KEYS },
      },
    },
    keepOutOfMemory: true,
    async run(params, ctx, call) {
      const before = await currentTone(ctx.db);
      const source = call?.origin.source ?? 'chat';
      if (params.preset !== undefined) {
        if (!isPreset(params.preset)) return fail(`preset inválido. Use ${PRESET_KEYS.join(', ')}.`);
        const saved = await saveTone(ctx.db, presetValues(params.preset), now());
        ctx.notifyChanged();
        const label = PRESETS.find((p) => p.key === params.preset)!.label;
        return { ok: true, reply: `Predefinição ${label}. ${fromNow(toneText(saved, source))}` };
      }
      if (!isControl(params.control)) return fail(`control inválido. Use ${CONTROLS.join(', ')}.`);
      const control = params.control;
      const hasValue = typeof params.value === 'number' && Number.isFinite(params.value);
      const hasDelta = typeof params.delta === 'number' && Number.isFinite(params.delta);
      if (hasValue === hasDelta) return fail('Mande value ou delta, um dos dois.');
      const target = normalizeValue(hasValue ? (params.value as number) : before[control] + (params.delta as number));
      const saved = await saveTone(ctx.db, { ...before, [control]: target }, now());
      ctx.notifyChanged();
      const name = SPECS[control].name;
      const change = before[control] === target ? `${name} já estava em ${target}%.` : `${name} de ${before[control]}% para ${target}%.`;
      return { ok: true, reply: `${change} ${fromNow(toneText(saved, source))}` };
    },
  };

  const get: Tool<Record<string, never>> = {
    name: 'tone.get',
    label: 'Ver o tom',
    description: 'Diz em quanto está cada ajuste do seu tom, quando a pessoa pergunta.',
    parameters: { type: 'object', properties: {} },
    keepOutOfMemory: true,
    async run(_params, ctx) {
      return { ok: true, reply: `${toneLine(await currentTone(ctx.db))}.` };
    },
  };

  return [set, get];
}
