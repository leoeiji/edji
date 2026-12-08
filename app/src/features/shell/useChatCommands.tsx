import { useCallback, useState, type ReactNode } from 'react';
import { loadThemeChoice, saveThemeChoice } from '@/core/appearance';
import { deleteConversation } from '@/core/chatStore';
import { nextTheme, themeArgument, type CommandAction } from '@/core/commands';
import type { Command } from '@/core/commands';
import { getDb } from '@/core/db';
import type { PluginStates } from '@/core/registry';
import { useCommands } from '@/hooks/useCommands';
import { ModelPickerSheet } from '@/features/settings/components/ModelPickerSheet';
import { useProviders } from '@/features/settings/useProviders';
import { Confirm, Sheet } from '@/ui';

type Options = {
  /** Which plugins are on: their commands show in the list. */
  states: PluginStates | null;
  conversationId: number | null;
  /** The chat has a reply to measure, so "Esta conversa" has something to show. */
  hasContext: boolean;
  onNew(): void;
  onUsage(): void;
  /** The open conversation was deleted. */
  onDeleted(): void;
};

/**
 * What the chat's app commands do (ADR 0037): `run` for the composer, and the
 * sheets some of them open (`/modelo`, `/apagar`) to render once in the shell.
 */
export function useChatCommands({ states, conversationId, hasContext, onNew, onUsage, onDeleted }: Options): { list: readonly Command[]; run(action: CommandAction, args: string): Promise<void>; sheets: ReactNode } {
  const { commands: list } = useCommands(states);
  const providers = useProviders();
  const [pickingModel, setPickingModel] = useState(false);
  const [deleting, setDeleting] = useState(false);

  const run = useCallback(
    async (action: CommandAction, args: string) => {
      switch (action) {
        case 'new':
          return onNew();
        case 'usage':
          return hasContext ? onUsage() : undefined;
        case 'model':
          return setPickingModel(true);
        case 'delete':
          return conversationId !== null ? setDeleting(true) : undefined;
        case 'theme': {
          const db = await getDb();
          return saveThemeChoice(db, themeArgument(args) ?? nextTheme(await loadThemeChoice(db)));
        }
        case 'help':
          return;
      }
    },
    [conversationId, hasContext, onNew, onUsage],
  );

  const sheets = (
    <>
      {pickingModel && <ModelPickerSheet slot="model" providers={providers} onClose={() => setPickingModel(false)} />}
      {deleting && (
        <Sheet title="Apagar esta conversa?" onClose={() => setDeleting(false)}>
          <Confirm
            label="Apagar conversa"
            question="As mensagens e os anexos somem deste aparelho."
            onConfirm={async () => {
              if (conversationId !== null) await deleteConversation(await getDb(), conversationId);
              onDeleted();
              setDeleting(false);
            }}
          />
        </Sheet>
      )}
    </>
  );
  return { list, run, sheets };
}
