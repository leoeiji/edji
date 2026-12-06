/**
 * One tone in steps (Figma 5f): the accent at decreasing opacity, one step per
 * category by size. Past the last step every category shares it; "Sem
 * categoria" is never a step, it is outlined and dashed.
 */
const SHADES = [1, 0.78, 0.58, 0.42, 0.28, 0.2] as const;

export function shadeOf(index: number): number {
  return SHADES[Math.min(index, SHADES.length - 1)];
}
