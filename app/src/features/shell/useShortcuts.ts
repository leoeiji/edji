import { useCallback, useEffect, useState } from 'react';
import { getSetting, setSetting } from '@/core/chatStore';
import { getDb } from '@/core/db';
import { ensureReady } from '@/core/runtime';
import { parseShortcuts, type GroupId, type ShortcutKey } from '@/navigation/shortcuts';

const SHORTCUTS_SETTING = 'shortcuts';
const lastSetting = (group: GroupId) => `shortcuts.last.${group}`;

/**
 * The bar's saved items and the last screen used in each group (ADR 0023), in
 * `app_settings`. The default bar shows until the saved one is read.
 */
export function useShortcuts() {
  const [saved, setSaved] = useState<ShortcutKey[]>(() => parseShortcuts(null));
  const [last, setLast] = useState<Partial<Record<GroupId, string>>>({});

  useEffect(() => {
    (async () => {
      await ensureReady();
      const db = await getDb();
      setSaved(parseShortcuts(await getSetting(db, SHORTCUTS_SETTING)));
      const [agent, health] = await Promise.all([getSetting(db, lastSetting('agent')), getSetting(db, lastSetting('health'))]);
      setLast({ ...(agent ? { agent } : {}), ...(health ? { health } : {}) });
    })().catch(() => {});
  }, []);

  const save = useCallback((keys: ShortcutKey[]) => {
    setSaved(keys);
    getDb()
      .then((db) => setSetting(db, SHORTCUTS_SETTING, JSON.stringify(keys)))
      .catch(() => {});
  }, []);

  const remember = useCallback((group: GroupId, key: string) => {
    setLast((prev) => (prev[group] === key ? prev : { ...prev, [group]: key }));
    getDb()
      .then((db) => setSetting(db, lastSetting(group), key))
      .catch(() => {});
  }, []);

  return { saved, save, last, remember };
}
