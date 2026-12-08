import { useEffect } from 'react';
import { MCP_LOGIN, mcpLoggedIn, onChanged, takeLoginRequest } from '@/core/events';
import { useMcpLogin } from '@/features/mcp/useMcpLogin';

/**
 * Opens the MCP login sheet when the chat's login card asks (ADR 0038): the
 * chat can't import the MCP feature, so it asks through an event and the
 * shell answers. Returns the sheet to put in the screen.
 */
export function useMcpLoginRequests(): React.ReactNode {
  const login = useMcpLogin();
  useEffect(
    () =>
      onChanged(MCP_LOGIN, () => {
        const id = takeLoginRequest();
        if (id) void login.start(id, { onDone: () => mcpLoggedIn(id) });
      }),
    [login.start],
  );
  return login.element;
}
