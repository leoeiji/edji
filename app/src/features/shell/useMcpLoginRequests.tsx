import { useEffect } from 'react';
import { MCP_LOGIN, mcpLoggedIn, onChanged, takeLoginRequest } from '@/core/events';
import { useMcpLogin } from '@/features/mcp/useMcpLogin';
import { useMcpElicitation } from './useMcpElicitation';

/**
 * Opens the MCP login sheet when the chat's login card asks (ADR 0038): the
 * chat can't import the MCP feature, so it asks through an event and the
 * shell answers. Also holds the confirmation sheet MCP servers ask for
 * mid-call (ADR 0039). Returns the sheets to put in the screen.
 */
export function useMcpLoginRequests(): React.ReactNode {
  const login = useMcpLogin();
  const elicit = useMcpElicitation();
  useEffect(
    () =>
      onChanged(MCP_LOGIN, () => {
        const id = takeLoginRequest();
        if (id) void login.start(id, { onDone: () => mcpLoggedIn(id) });
      }),
    [login.start],
  );
  return (
    <>
      {login.element}
      {elicit}
    </>
  );
}
