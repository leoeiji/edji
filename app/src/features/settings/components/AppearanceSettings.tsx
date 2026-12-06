import { useEffect, useState } from 'react';
import { loadThemeChoice, saveThemeChoice, type ThemeChoice } from '@/core/appearance';
import { getDb } from '@/core/db';
import { ensureReady } from '@/core/runtime';
import { Section, Segmented, Text } from '@/ui';

const OPTIONS = [
  { key: 'system', label: 'Sistema' },
  { key: 'light', label: 'Claro' },
  { key: 'dark', label: 'Escuro' },
] as const;

/** Light, dark or the phone's mode (issue #23). */
export function AppearanceSettings() {
  const [choice, setChoice] = useState<ThemeChoice | null>(null);

  useEffect(() => {
    (async () => {
      await ensureReady();
      setChoice(await loadThemeChoice(await getDb()));
    })();
  }, []);

  const change = async (next: ThemeChoice) => {
    setChoice(next);
    await saveThemeChoice(await getDb(), next);
  };

  return (
    <Section title="Aparência">
      <Segmented kind="choice" options={OPTIONS} value={choice ?? 'system'} onChange={change} />
      <Text variant="caption" color="muted">
        Em Sistema, o Edji acompanha o modo claro ou escuro do celular.
      </Text>
    </Section>
  );
}
