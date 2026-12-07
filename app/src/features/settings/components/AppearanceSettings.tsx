import { useEffect, useState } from 'react';
import { applyLauncherIcon, loadIconChoice, loadThemeChoice, loadThemeName, saveIconChoice, saveThemeChoice, saveThemeName, type ThemeChoice } from '@/core/appearance';
import { getDb } from '@/core/db';
import { ensureReady } from '@/core/runtime';
import { setThemeName, themeSwatches, type ThemeName } from '@/theme';
import { Dropdown, Section, Segmented, SwitchItem, Text } from '@/ui';

const MODES = [
  { key: 'system', label: 'Sistema' },
  { key: 'light', label: 'Claro' },
  { key: 'dark', label: 'Escuro' },
] as const;

const THEMES = [
  { key: 'edji', label: 'Padrão', detail: 'O Edji de sempre', swatch: themeSwatches.edji },
  { key: 'christmas', label: 'Natal · Embrulho', detail: 'Fita dourada e laço, com o ícone de presente', swatch: themeSwatches.christmas },
] as const;

/** The theme (Padrão or a seasonal one, ADR 0033) and its mode: light, dark or the phone's (issue #23). */
export function AppearanceSettings() {
  const [mode, setMode] = useState<ThemeChoice | null>(null);
  const [theme, setTheme] = useState<ThemeName>('edji');
  const [icon, setIcon] = useState(true);

  useEffect(() => {
    (async () => {
      await ensureReady();
      const db = await getDb();
      setMode(await loadThemeChoice(db));
      setTheme(await loadThemeName(db));
      setIcon(await loadIconChoice(db));
    })();
  }, []);

  const changeMode = async (next: ThemeChoice) => {
    setMode(next);
    await saveThemeChoice(await getDb(), next);
  };

  const changeTheme = async (next: ThemeName) => {
    setTheme(next);
    setThemeName(next);
    applyLauncherIcon(next, icon);
    await saveThemeName(await getDb(), next);
  };

  const changeIcon = async (next: boolean) => {
    setIcon(next);
    applyLauncherIcon(theme, next);
    await saveIconChoice(await getDb(), next);
  };

  return (
    <Section title="Aparência">
      <Text variant="label">Tema</Text>
      <Dropdown label="Tema" options={THEMES} value={theme} onChange={changeTheme} onCard />
      <Text variant="label">Modo</Text>
      <Segmented kind="choice" options={MODES} value={mode ?? 'system'} onChange={changeMode} onCard />
      <Text variant="caption" color="muted">
        Em Sistema, o Edji acompanha o modo claro ou escuro do celular. Cada tema tem claro e escuro.
      </Text>
      {theme === 'christmas' && (
        <SwitchItem title="Trocar o ícone junto" detail="O ícone do app vira o presente. O Android pode reiniciar a tela inicial uma vez." value={icon} onChange={changeIcon} />
      )}
    </Section>
  );
}
