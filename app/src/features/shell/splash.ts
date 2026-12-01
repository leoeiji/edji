/** The balloon of the system's splash (`app.config.ts`): 128 dp wide, so a 160 dp drawing. The art starts from it. */
export const SPLASH_EDJI = 160;

/** Width of the balloon in the art, as a fraction of the screen's: it bleeds off the sides. */
const ART_WIDTH = 1.6;
/** How much of the balloon shows above the bottom edge. */
const ART_SHOWN = 0.72;

/** Where the balloon ends: [scale] over its size at the start and how far down its center moves from the middle of the screen. */
export function artTarget(width: number, height: number): { scale: number; y: number } {
  const size = width * ART_WIDTH;
  return { scale: size / SPLASH_EDJI, y: height / 2 - size * (ART_SHOWN - 0.5) };
}

/** A link (the voice session, a skill) or reduced motion goes straight to the app; the art only plays on a plain start. */
export function playsArt(initialUrl: string | null | undefined, reducedMotion: boolean): boolean {
  return !initialUrl && !reducedMotion;
}
