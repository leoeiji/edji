import { Appearance } from 'react-native';
import type { SQLiteDatabase } from 'expo-sqlite';
import { EdjiAssistant } from '../../modules/edji-assistant';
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

/** Reads the saved light/dark choice and applies it; called once at startup, before the splash goes. */
export async function restoreThemeChoice(db: SQLiteDatabase): Promise<ThemeChoice> {
  const choice = await loadThemeChoice(db);
  applyThemeChoice(choice);
  return choice;
}

export async function saveThemeChoice(db: SQLiteDatabase, choice: ThemeChoice): Promise<void> {
  applyThemeChoice(choice);
  await setSetting(db, THEME_SETTING, choice);
}

/** Which theme is on: the Edji's own or a seasonal one (ADR 0033). Same names as `ThemeName` in `theme/`, which core can't import. */
export type ThemeName = 'edji' | 'christmas';

/** Light and dark above apply to every theme. */
export const THEME_NAME_SETTING = 'app.theme.name';
/** Whether the launcher icon follows the theme. Saved as '0' or '1'; on until the person turns it off. */
export const THEME_ICON_SETTING = 'app.theme.icon';

const NAMES: readonly ThemeName[] = ['edji', 'christmas'];

export function parseThemeName(value: string | null): ThemeName {
  return NAMES.find((n) => n === value) ?? 'edji';
}

export function parseIconChoice(value: string | null): boolean {
  return value !== '0';
}

/** The launcher icon to show: the theme's, when the person wants it. */
export type LauncherIcon = 'default' | 'christmas';

export function launcherIconFor(name: ThemeName, iconOn: boolean): LauncherIcon {
  return name === 'christmas' && iconOn ? 'christmas' : 'default';
}

/** Shows the launcher icon of the theme (an activity-alias; the app keeps running). */
export function applyLauncherIcon(name: ThemeName, iconOn: boolean): void {
  try {
    EdjiAssistant?.setLauncherIcon?.(launcherIconFor(name, iconOn));
  } catch {
    // No native module (tests, web) or the alias isn't in this build: the colors still change.
  }
}

export async function loadThemeName(db: SQLiteDatabase): Promise<ThemeName> {
  return parseThemeName(await getSetting(db, THEME_NAME_SETTING));
}

export async function loadIconChoice(db: SQLiteDatabase): Promise<boolean> {
  return parseIconChoice(await getSetting(db, THEME_ICON_SETTING));
}

export async function saveThemeName(db: SQLiteDatabase, name: ThemeName): Promise<void> {
  await setSetting(db, THEME_NAME_SETTING, name);
}

export async function saveIconChoice(db: SQLiteDatabase, iconOn: boolean): Promise<void> {
  await setSetting(db, THEME_ICON_SETTING, iconOn ? '1' : '0');
}
