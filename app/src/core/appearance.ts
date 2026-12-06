import { Appearance } from 'react-native';
import type { SQLiteDatabase } from 'expo-sqlite';
import { getSetting, setSetting } from './chatStore';

/** Light or dark chosen in the settings; `system` follows the phone. */
export type ThemeChoice = 'system' | 'light' | 'dark';

export const THEME_SETTING = 'app.theme';

const CHOICES: readonly ThemeChoice[] = ['system', 'light', 'dark'];

export function parseThemeChoice(value: string | null): ThemeChoice {
  return CHOICES.find((c) => c === value) ?? 'system';
}

/** Overrides the system's mode for the whole app (`useColorScheme`, status bar and native dialogs). */
export function applyThemeChoice(choice: ThemeChoice): void {
  Appearance.setColorScheme(choice === 'system' ? 'unspecified' : choice);
}

export async function loadThemeChoice(db: SQLiteDatabase): Promise<ThemeChoice> {
  return parseThemeChoice(await getSetting(db, THEME_SETTING));
}

/** Reads the saved choice and applies it; called once at startup, before the splash goes. */
export async function restoreThemeChoice(db: SQLiteDatabase): Promise<ThemeChoice> {
  const choice = await loadThemeChoice(db);
  applyThemeChoice(choice);
  return choice;
}

export async function saveThemeChoice(db: SQLiteDatabase, choice: ThemeChoice): Promise<void> {
  applyThemeChoice(choice);
  await setSetting(db, THEME_SETTING, choice);
}
