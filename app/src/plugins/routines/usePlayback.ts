import { useEffect, useState } from 'react';
import { AccessibilityInfo } from 'react-native';

/** How long each stop stays the newest lit one. */
const STEP_MS = 280;

/**
 * Lights [stops] one after another whenever [key] changes, so the map shows
 * the path a signal took. With reduced motion, everything lights at once.
 */
export function usePlayback<T>(stops: T[], key: string | number | null): ReadonlySet<T> {
  const [count, setCount] = useState(stops.length);

  useEffect(() => {
    let timer: ReturnType<typeof setInterval> | null = null;
    let cancelled = false;
    AccessibilityInfo.isReduceMotionEnabled()
      .catch(() => false)
      .then((reduce) => {
        if (cancelled) return;
        if (reduce) return setCount(stops.length);
        setCount(1);
        timer = setInterval(() => setCount((n) => (n >= stops.length ? n : n + 1)), STEP_MS);
      });
    return () => {
      cancelled = true;
      if (timer) clearInterval(timer);
    };
    // Replays only for a new signal, not when the same path re-renders.
  }, [key]);

  return new Set(stops.slice(0, count));
}
