import { useCallback, useEffect, useState } from 'react';
import { loadExaKey, saveExaKey } from './keys';

/** Whether the Exa key is set, and saving or removing it (ADR 0031). The key itself never reaches the screen. */
export function useExaKey() {
  const [hasKey, setHasKey] = useState<boolean | null>(null);
  useEffect(() => {
    loadExaKey()
      .then((k) => setHasKey(!!k))
      .catch(() => setHasKey(false));
  }, []);
  const save = useCallback(async (key: string) => {
    await saveExaKey(key);
    setHasKey(!!key.trim());
  }, []);
  return { hasKey, save };
}
