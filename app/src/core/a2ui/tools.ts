import type { Tool, ToolResult } from '../plugin';
import { buttonLabel } from './text';
import { COMPONENT_TYPES } from './types';
import { validateSurface } from './validate';

/** Label of the core's screen tool, for the voice chip and the usage sheet. */
export const UI_TOOL_LABELS: Record<string, string> = { 'ui.show': 'Mostrar tela' };

/** Name shown for the screen tool; `null` for any other tool. */
export function uiToolLabel(toolName: string): string | null {
  const label = UI_TOOL_LABELS[toolName];
  return label ? `Tela · ${label}` : null;
}

/**
 * `ui.show` (ADR 0016): the model draws a screen in the chat with the Edji
 * catalog. Chat only: the voice session can't draw it and routines have no
 * one to look. The how-to lives in the system skill `system.show_screen`.
 */
export function uiTools(): Tool<any>[] {
  const show: Tool<{ surfaceId?: string; components: unknown[] }> = {
    name: 'ui.show',
    label: UI_TOOL_LABELS['ui.show'],
    description:
      'Desenha uma tela no chat, no formato A2UI v1.0 com o catálogo do Edji: tabelas, comparações e escolhas. ' +
      `Components: ${COMPONENT_TYPES.join(', ')}. Um deles tem id "root"; os outros apontam por id (children, child). ` +
      'Antes, leia a skill system.show_screen.',
    parameters: {
      type: 'object',
      properties: {
        surfaceId: { type: 'string', description: 'Nome curto da tela, em snake_case (ex.: comparar_planos).' },
        components: {
          type: 'array',
          minItems: 1,
          items: {
            type: 'object',
            properties: {
              id: { type: 'string' },
              component: { type: 'string', enum: COMPONENT_TYPES },
              text: { type: 'string', description: 'Text.' },
              variant: { type: 'string', description: 'Text: title, body ou caption. Button: default, primary ou borderless.' },
              children: { type: 'array', items: { type: 'string' }, description: 'Row, Column e List: ids dos filhos, em ordem.' },
              child: { type: 'string', description: 'Card: id do conteúdo. Button: id do Text com o rótulo.' },
              align: { type: 'string', enum: ['start', 'center', 'end', 'stretch'] },
              label: { type: 'string', description: 'KeyValue: o nome da linha.' },
              value: { type: 'string', description: 'KeyValue: o valor, já formatado ("1.860 kcal").' },
              emphasis: { type: 'boolean', description: 'KeyValue: linha de total.' },
              action: {
                type: 'object',
                description: 'Button: o toque vira o próximo turno da pessoa.',
                properties: {
                  event: {
                    type: 'object',
                    // No `context` here: an object with no declared properties is refused by some providers. Plugin buttons still carry one.
                    properties: { name: { type: 'string', description: 'snake_case; diz a ação (guardar, comparar_outro).' } },
                    required: ['name'],
                  },
                },
                required: ['event'],
              },
            },
            required: ['id', 'component'],
          },
        },
      },
      required: ['components'],
    },
    async run(params): Promise<ToolResult> {
      const v = validateSurface(params, `tela_${Date.now().toString(36)}`);
      if (!v.ok) return { ok: false, reply: v.reason };
      const buttons = v.surface.components.flatMap((c) => (c.component === 'Button' ? [`${buttonLabel(v.surface, c)} (${c.action.event.name})`] : []));
      const reply = buttons.length
        ? `Tela ${v.surface.surfaceId} mostrada. Botões: ${buttons.join(', ')}. Um toque chega como o próximo turno da pessoa.`
        : `Tela ${v.surface.surfaceId} mostrada.`;
      return { ok: true, reply, surface: v.surface };
    },
  };
  return [show];
}
