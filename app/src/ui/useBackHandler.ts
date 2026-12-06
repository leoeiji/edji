import { useEffect, useRef } from 'react';
import { BackHandler } from 'react-native';

/**
 * Android's back (button or gesture) runs [onBack] while the component is
 * mounted and [onBack] is set. The newest listener runs first, so a detail
 * opened over a screen goes back before the shell does; returning `false`
 * passes the back on to the older listeners (and, at the end, closes the app).
 * Sheets are modals and close on back on their own.
 */
export function useBackHandler(onBack: (() => boolean | void) | null | undefined) {
  const ref = useRef(onBack);
  ref.current = onBack;
  const enabled = !!onBack;
  useEffect(() => {
    if (!enabled) return;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => ref.current?.() !== false);
    return () => sub.remove();
  }, [enabled]);
}
