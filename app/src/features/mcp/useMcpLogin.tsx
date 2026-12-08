import { useCallback, useRef, useState } from 'react';
import { getDb } from '@/core/db';
import { DEFAULT_MCP_DEPS } from '@/core/mcp/deps';
import { loginServer, planLogin } from '@/core/mcp/login';
import { getServer } from '@/core/mcp/store';
import { LoginSheet, type LoginPhase } from './components/LoginSheet';

type Hooks = {
  /** The login worked and the tools were read. */
  onDone?(): void;
  /** The server doesn't ask for a login (just added with no OAuth): nothing to show. */
  onOpen?(): void;
};

/**
 * The login flow of an MCP server (ADR 0038): plan with the server, show the
 * consent sheet, go to the browser, come back. `element` is the sheet to put
 * in the screen; `start` is what a button calls. Shared by the MCP screen and
 * the chat's login card.
 */
export function useMcpLogin(): { start(serverId: string, hooks?: Hooks): Promise<void>; element: React.ReactNode } {
  const [state, setState] = useState<LoginPhase | null>(null);
  const hooks = useRef<Hooks>({});
  /** Bumped by every start and close, so a late answer from an abandoned attempt is ignored. */
  const attempt = useRef(0);

  const start = useCallback(async (serverId: string, h: Hooks = {}) => {
    const mine = ++attempt.current;
    hooks.current = h;
    const server = await getServer(await getDb(), serverId);
    if (!server || mine !== attempt.current) return;
    setState({ phase: 'planning', server });
    // "Entrar com login" is the person asking: go on even if the server answered without a 401. Only the add flow (onOpen) stays quiet.
    const plan = await planLogin(server, undefined, { force: !h.onOpen });
    if (mine !== attempt.current) return;
    if (plan.kind === 'oauth') setState({ phase: 'consent', server, metadata: plan.metadata });
    else if (plan.kind === 'open') {
      setState(
        h.onOpen
          ? null
          : { phase: 'error', server, message: `O ${server.name} não pediu login agora. Se ele usa token, coloque-o em Editar.` },
      );
      h.onOpen?.();
    } else setState({ phase: 'error', server, message: plan.reason });
  }, []);

  const confirm = useCallback(async () => {
    const current = state;
    if (!current || current.phase === 'planning' || current.phase === 'waiting' || !current.metadata) return;
    const mine = ++attempt.current;
    const { server, metadata } = current;
    setState({ phase: 'waiting', server, metadata });
    const result = await loginServer(await getDb(), server, metadata);
    if (mine !== attempt.current) return;
    if (result.ok) {
      setState(null);
      hooks.current.onDone?.();
    } else setState({ phase: 'error', server, message: result.message, metadata });
  }, [state]);

  const close = useCallback(() => {
    if (state?.phase === 'waiting') DEFAULT_MCP_DEPS.oauth?.cancel();
    attempt.current++;
    setState(null);
  }, [state]);

  return { start, element: state ? <LoginSheet state={state} onConfirm={confirm} onClose={close} /> : null };
}
