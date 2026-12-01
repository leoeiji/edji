import { useColorScheme } from 'react-native';
import { dark, light, type Theme } from './colors';

export type { ColorRole, Theme } from './colors';
export { radius, space, speakerCorners, TOUCH, type Space, type Speaker } from './layout';
export { typography, type TextVariant } from './typography';

/** The colors of the system's light or dark mode. */
export function useTheme(): Theme {
  return useColorScheme() === 'dark' ? dark : light;
}
