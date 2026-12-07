import { useCallback, useEffect, useMemo, useState } from 'react';
import { applyLauncherIcon, loadIconChoice, loadThemeName, restoreThemeChoice } from '@/core/appearance';
import { setThemeName } from '@/theme';
import { getDb, loadPluginStates } from '@/core/db';
import type { Plugin, PluginContext } from '@/core/plugin';
import { applyEnabledStates, enabledPlugins, type PluginStates } from '@/core/registry';
import { contextFor, ensureReady, processPendingRoutineRuns } from '@/core/runtime';
import { PLUGINS } from '@/plugins';

/**
 * Boots the runtime and loads the plugin states. `states` is null until the
 * database is ready; `views` are the enabled plugins that have a screen.
 */
export function usePlugins() {
  const [states, setStates] = useState<PluginStates | null>(null);
  const [contexts, setContexts] = useState<Record<string, PluginContext>>({});

  const reload = useCallback(async () => {
    const loaded = await loadPluginStates(await getDb());
    setStates(loaded);
    await applyEnabledStates(PLUGINS, loaded);
  }, []);

  useEffect(() => {
    (async () => {
      await ensureReady();
      // Before the plugin states: the splash stays until they load, so the first frame has the chosen theme.
      const db = await getDb();
      await restoreThemeChoice(db).catch(() => {});
      const name = await loadThemeName(db).catch(() => 'edji' as const);
      setThemeName(name);
      applyLauncherIcon(name, await loadIconChoice(db).catch(() => true));
      const entries = await Promise.all(PLUGINS.map(async (p) => [p.id, await contextFor(p.id)] as const));
      setContexts(Object.fromEntries(entries));
      await reload();
      // Firings the background task couldn't run (Android refused to start it) run now.
      // The app is open, so a Feed firing here has the time a deep search takes.
      processPendingRoutineRuns({ long: true }).catch(() => {});
    })();
  }, [reload]);

  const views = useMemo<Plugin[]>(() => (states ? enabledPlugins(PLUGINS, states).filter((p) => p.view) : []), [states]);

  return { plugins: PLUGINS, states, contexts, views, reload };
}
