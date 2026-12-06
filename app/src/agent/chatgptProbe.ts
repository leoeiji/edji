import { isStepCount, jsonSchema, streamText, tool } from 'ai';
import { chatGptModel, type ChatGptDeps } from './chatgpt';

export type ProbeResult = { ok: boolean; text: string; toolCalled: boolean; ms: number };

/**
 * The spike's test call on the plan: one streamed turn with one tool, to see
 * on the phone that streaming, the plan-usage body and function calling all
 * work. Never throws.
 */
export async function probeChatGpt(deps: Pick<ChatGptDeps, 'fetch' | 'load' | 'save' | 'now'>, model: string): Promise<ProbeResult> {
  const started = deps.now();
  let toolCalled = false;
  try {
    const result = streamText({
      model: chatGptModel(deps, model),
      system: 'Você é o Edji. Responda em português, numa frase curta.',
      prompt: 'Que horas são? Use a ferramenta e responda.',
      tools: {
        clock: tool({
          description: 'Hora local do aparelho, HH:MM.',
          inputSchema: jsonSchema<Record<string, never>>({ type: 'object', properties: {}, additionalProperties: false }),
          execute: async () => {
            toolCalled = true;
            const d = new Date(deps.now());
            return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
          },
        }),
      },
      stopWhen: isStepCount(3),
    });
    let text = '';
    for await (const delta of result.textStream) text += delta;
    return { ok: true, text, toolCalled, ms: deps.now() - started };
  } catch (e) {
    return { ok: false, text: e instanceof Error ? e.message : String(e), toolCalled, ms: deps.now() - started };
  }
}
