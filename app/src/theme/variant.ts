import { useSyncExternalStore } from 'react';
import type { ThemeName } from './colors';

/** Which theme is on (ADR 0033). Light or dark still comes from the system or the person's choice (issue #23). */
let current: ThemeName = 'edji';
const listeners = new Set<() => void>();

export function getThemeName(): ThemeName {
  return current;
}

export function setThemeName(name: ThemeName): void {
  if (name === current) return;
  current = name;
  listeners.forEach((l) => l());
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function useThemeName(): ThemeName {
  return useSyncExternalStore(subscribe, getThemeName);
}
