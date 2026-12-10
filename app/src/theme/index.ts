import { useColorScheme } from 'react-native';
import { light, themes, type Theme } from './colors';
import { useThemeName } from './variant';

export type { ColorRole, Theme, ThemeName } from './colors';
export { themeSwatches } from './colors';
export { getThemeName, setThemeName, useThemeName } from './variant';
export { radius, space, speakerCorners, TOUCH, type Space, type Speaker } from './layout';
export { diagramTextProps, diagramType, typography, type DiagramTextStyle, type TextVariant } from './typography';
export { diagramColors, type DiagramColors } from './diagram';

/** The light colors, whatever the system's mode: for what is printed or shared as a file (the nutrition report). */
export const PRINT_THEME: Theme = light;

/** The colors of the chosen theme, in the system's light or dark mode. */
export function useTheme(): Theme {
  const name = useThemeName();
  return themes[name][useColorScheme() === 'dark' ? 'dark' : 'light'];
}
export { familyDot, familyLook, wireColors, type GraphFamily } from './graph';
