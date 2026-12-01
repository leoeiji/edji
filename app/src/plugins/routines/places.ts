import type { RoutinesData } from './useRoutines';

/** The name of a saved place, by id. */
export const placeNameIn = (data: RoutinesData) => (id: string) => data.places.find((p) => p.id === id)?.name;
