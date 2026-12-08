import { useEffect } from 'react';
import { MCP_LOGGED_IN, onChanged, takeLoggedIn } from '@/core/events';
import { LOGGED_IN_EVENT } from '@/core/mcp/loginSurface';
import type { ActionPart } from '@/core/a2ui/types';

/**
 * A login asked for on a card in this conversation (ADR 0038) worked: the
 * person's next turn says so and the agent goes on with what it was doing.
 */
export function useLoginResume(tap: (action: Omit<ActionPart, 'type'>) => void): void {
  useEffect(
    () =>
      onChanged(MCP_LOGGED_IN, () => {
        const server = takeLoggedIn();
        if (server) tap({ surfaceId: `login_${server}`, name: LOGGED_IN_EVENT, label: 'Entrei, pode continuar', context: { server } });
      }),
    [tap],
  );
}

