/**
 * Per-device secrets (tokens, passwords, keys), kept in the Android secure store and used by
 * reference: a call writes `{{secret:name}}` and the app fills it in just before sending.
 * The model sees names, never values; replies and logs get the values blanked out.
 */
export interface Vault {
  names(ref: string): Promise<string[]>;
  get(ref: string, name: string): Promise<string | null>;
  set(ref: string, name: string, value: string): Promise<void>;
  remove(ref: string, name?: string): Promise<number>;
}

export const SECRET_NAME = /^[a-z][a-z0-9_]{0,31}$/;
const PLACEHOLDER = /\{\{secret:([a-z][a-z0-9_]{0,31})\}\}/g;

const key = (ref: string) => `edji.devices.vault.${ref}`;

export function secureVault(): Vault {
  const load = async (ref: string): Promise<Record<string, string>> => {
    const SecureStore = await import('expo-secure-store');
    const raw = await SecureStore.getItemAsync(key(ref));
    try {
      return raw ? (JSON.parse(raw) as Record<string, string>) : {};
    } catch {
      return {};
    }
  };
  const save = async (ref: string, v: Record<string, string>) => {
    const SecureStore = await import('expo-secure-store');
    if (Object.keys(v).length) await SecureStore.setItemAsync(key(ref), JSON.stringify(v));
    else await SecureStore.deleteItemAsync(key(ref));
  };
  return {
    names: async (ref) => Object.keys(await load(ref)),
    get: async (ref, name) => (await load(ref))[name] ?? null,
    set: async (ref, name, value) => save(ref, { ...(await load(ref)), [name]: value }),
    remove: async (ref, name) => {
      const v = await load(ref);
      const names = name ? [name].filter((n) => n in v) : Object.keys(v);
      for (const n of names) delete v[n];
      await save(ref, v);
      return names.length;
    },
  };
}

export function memoryVault(): Vault {
  const m = new Map<string, Record<string, string>>();
  return {
    names: async (ref) => Object.keys(m.get(ref) ?? {}),
    get: async (ref, name) => m.get(ref)?.[name] ?? null,
    set: async (ref, name, value) => void m.set(ref, { ...(m.get(ref) ?? {}), [name]: value }),
    remove: async (ref, name) => {
      const v = { ...(m.get(ref) ?? {}) };
      const names = name ? [name].filter((n) => n in v) : Object.keys(v);
      for (const n of names) delete v[n];
      m.set(ref, v);
      return names.length;
    },
  };
}

/** Fills `{{secret:name}}`; `missing` lists names the device has no value for. */
export async function fill(vault: Vault, ref: string, text: string): Promise<{ text: string; missing: string[] }> {
  const missing: string[] = [];
  const names = [...new Set([...text.matchAll(PLACEHOLDER)].map((m) => m[1]))];
  let out = text;
  for (const n of names) {
    const v = await vault.get(ref, n);
    if (v == null) missing.push(n);
    else out = out.split(`{{secret:${n}}}`).join(v);
  }
  return { text: out, missing };
}

/** Puts the placeholder back wherever a secret value (4+ characters) shows up in [text]. */
export async function redact(vault: Vault, ref: string, text: string): Promise<string> {
  let out = text;
  for (const n of await vault.names(ref)) {
    const v = await vault.get(ref, n);
    if (v && v.length >= 4) out = out.split(v).join(`{{secret:${n}}}`);
  }
  return out;
}
