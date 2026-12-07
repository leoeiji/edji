import * as SecureStore from 'expo-secure-store';

/** The Exa key, only in the secure store (ADR 0031), like the other keys. */
export const EXA_KEY = 'research.exa_key';

export async function loadExaKey(): Promise<string | null> {
  return (await SecureStore.getItemAsync(EXA_KEY))?.trim() || null;
}

/** An empty key removes it. */
export async function saveExaKey(key: string): Promise<void> {
  const v = key.trim();
  if (v) await SecureStore.setItemAsync(EXA_KEY, v);
  else await SecureStore.deleteItemAsync(EXA_KEY);
}
