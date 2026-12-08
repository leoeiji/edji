import { buildSurface } from '../a2ui/validate';
import type { Surface } from '../a2ui/types';
import type { McpServer } from './store';

/** The button event the chat intercepts to open the login sheet instead of sending a turn (ADR 0038). */
export const LOGIN_EVENT = 'mcp_login';
/** What the chat sends as the person's turn once the login worked, so the agent goes on. */
export const LOGGED_IN_EVENT = 'mcp_logged_in';

/**
 * The card a tool call returns when its server wants a login: shown in the
 * conversation with the button that opens the same sheet as the MCP screen
 * (Figma 10 · C). The model only reads the reply, never this screen.
 */
export function loginSurface(server: Pick<McpServer, 'id' | 'name'>, expired: boolean): Surface {
  return buildSurface(`login_${server.id}`, [
    { id: 'root', component: 'Card', child: 'body' },
    { id: 'body', component: 'Column', children: ['title', 'text', 'go'] },
    { id: 'title', component: 'Text', text: expired ? `O login do ${server.name} expirou` : `O ${server.name} pede login`, variant: 'title' },
    { id: 'text', component: 'Text', text: 'O login abre no navegador e o Edji nunca vê a sua senha.', variant: 'caption' },
    { id: 'go', component: 'Button', child: 'go_label', variant: 'primary', action: { event: { name: LOGIN_EVENT, context: { server: server.id } } } },
    { id: 'go_label', component: 'Text', text: `Entrar no ${server.name}` },
  ]);
}

/** The reply the model reads: a login is needed and the person was asked, so it stops instead of retrying. */
export function loginNeededReply(server: Pick<McpServer, 'name'>, expired: boolean): string {
  return `${expired ? 'O login' : 'O acesso'} do ${server.name} ${expired ? 'expirou' : 'ainda não foi feito'}. Mostrei um botão para a pessoa entrar; diga que é preciso entrar e espere, sem tentar de novo.`;
}
