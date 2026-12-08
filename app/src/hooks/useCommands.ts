import { useEffect, useState } from 'react';
import { COMMANDS, type Command } from '@/core/commands';
import { getDb } from '@/core/db';
import { onChanged } from '@/core/events';
import type { PluginStates } from '@/core/registry';
import { ensureReady } from '@/core/runtime';
import { COMMANDS_TOPIC, listCommands, listUserCommands, type UserCommand } from '@/core/userCommands';
import { PLUGINS } from '@/plugins';

/**
 * Every command `/` offers (ADR 0037): the app's actions, the enabled
 * plugins' and the person's own, reloaded when [states] (which plugins are
 * on) or the person's commands change. [user] has the editable ones.
 */
export function useCommands(states?: PluginStates | null): { commands: readonly Command[]; user: UserCommand[] | null } {
  const [commands, setCommands] = useState<readonly Command[]>(COMMANDS);
  const [user, setUser] = useState<UserCommand[] | null>(null);
  useEffect(() => {
    if (states === null) return;
    let alive = true;
    const load = async () => {
      await ensureReady();
      const db = await getDb();
      const [all, mine] = await Promise.all([listCommands(db, PLUGINS), listUserCommands(db)]).catch(() => [null, null] as const);
      if (!alive || !all || !mine) return;
      setCommands(all);
      setUser(mine);
    };
    load();
    const off = onChanged(COMMANDS_TOPIC, load);
    return () => {
      alive = false;
      off();
    };
  }, [states]);
  return { commands, user };
}
