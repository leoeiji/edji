import type { ModelMessage } from 'ai';

/**
 * What one model step sent, in characters (ADR 0028): the system prompt, the
 * schemas of the tools on offer, and the messages. A file part (image, PDF)
 * has no useful length in characters, so it is counted apart. The provider
 * only reports one input total; [splitInput] shares it out by these sizes,
 * which is an estimate, said as such on screen.
 */
export type Composition = {
  systemChars: number;
  toolsChars: number;
  /** Tools on offer in the step, and how many the agent has. */
  toolsActive: number;
  toolsTotal: number;
  historyChars: number;
  fileParts: number;
};

/** Roughly what a file part costs, in characters' worth of tokens: about one image tile. */
export const FILE_PART_CHARS = 3000;

type ToolShape = { name: string; description: string; parameters: unknown };

export function measureStep(system: string, tools: ToolShape[], toolsTotal: number, messages: ModelMessage[]): Composition {
  let historyChars = 0;
  let fileParts = 0;
  for (const m of messages) {
    if (typeof m.content === 'string') {
      historyChars += m.content.length;
      continue;
    }
    for (const p of m.content) {
      if (p.type === 'file' || p.type === 'image') fileParts++;
      else if (p.type === 'text' || p.type === 'reasoning') historyChars += p.text.length;
      else historyChars += JSON.stringify(p).length;
    }
  }
  const toolsChars = tools.reduce((n, t) => n + t.name.length + t.description.length + JSON.stringify(t.parameters ?? {}).length, 0);
  return { systemChars: system.length, toolsChars, toolsActive: tools.length, toolsTotal, historyChars, fileParts };
}

export type InputSplit = { system: number; tools: number; history: number; files: number };

/** [inputTokens] shared out by the sizes in [c]; whole tokens that add up to the total. */
export function splitInput(c: Composition, inputTokens: number): InputSplit {
  const sizes = [c.systemChars, c.toolsChars, c.historyChars, c.fileParts * FILE_PART_CHARS];
  const sum = sizes.reduce((a, b) => a + b, 0);
  if (sum === 0 || inputTokens <= 0) return { system: 0, tools: 0, history: 0, files: 0 };
  const raw = sizes.map((s) => (s / sum) * inputTokens);
  const out = raw.map(Math.floor);
  // Largest remainders get the leftover tokens, so the parts add up.
  let left = inputTokens - out.reduce((a, b) => a + b, 0);
  for (const i of raw.map((r, i) => [r - Math.floor(r), i] as const).sort((a, b) => b[0] - a[0]).map(([, i]) => i)) {
    if (left-- <= 0) break;
    out[i]++;
  }
  return { system: out[0], tools: out[1], history: out[2], files: out[3] };
}
