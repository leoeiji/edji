import type { ActionPart, ButtonComponent, Component, Surface } from './types';

/** The label of a button: the text of its `Text` child. */
export function buttonLabel(surface: Surface, button: ButtonComponent): string {
  const child = surface.components.find((c) => c.id === button.child);
  return child?.component === 'Text' ? child.text : button.action.event.name;
}

/**
 * The screen as plain lines, in reading order: for the model (what it
 * showed), the voice session (which can't draw it) and screen readers.
 */
export function surfaceText(surface: Surface): string {
  const byId = new Map(surface.components.map((c) => [c.id, c]));
  const lines: string[] = [];
  const walk = (c: Component | undefined) => {
    if (!c) return;
    switch (c.component) {
      case 'Text':
        lines.push(c.text);
        break;
      case 'KeyValue':
        lines.push(`${c.label}: ${c.value}`);
        break;
      case 'Button':
        lines.push(`[botão ${buttonLabel(surface, c)}]`);
        break;
      case 'Card':
        walk(byId.get(c.child));
        break;
      case 'Row':
      case 'Column':
      case 'List':
        c.children.forEach((id) => walk(byId.get(id)));
        break;
      case 'Divider':
        break;
    }
  };
  walk(byId.get('root'));
  return lines.join('\n');
}

/**
 * What the model reads for a tapped button. It is framed as something the
 * person did on a screen, never as their words, and repeats only the label
 * they saw plus the event the screen declared.
 */
export function actionText(a: ActionPart): string {
  const context = a.context && Object.keys(a.context).length ? `, contexto ${JSON.stringify(a.context)}` : '';
  return `[A pessoa tocou no botão "${a.label}" da tela ${a.surfaceId} (evento ${a.name}${context}).]`;
}
