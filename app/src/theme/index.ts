import { useColorScheme } from 'react-native';
import { dark, light, type Theme } from './colors';

export type { ColorRole, Theme } from './colors';
export { radius, space, speakerCorners, TOUCH, type Space, type Speaker } from './layout';
export { diagramTextProps, diagramType, typography, type DiagramTextStyle, type TextVariant } from './typography';
export { diagramColors, type DiagramColors } from './diagram';

/** The light colors, whatever the system's mode: for what is printed or shared as a file (the nutrition report). */
export const PRINT_THEME: Theme = light;

/** The colors of the system's light or dark mode. */
export function useTheme(): Theme {
  return useColorScheme() === 'dark' ? dark : light;
}
