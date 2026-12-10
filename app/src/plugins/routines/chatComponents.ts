import type { PluginComponent } from '@/core/plugin';
import { PROPOSAL } from './cards';
import { Proposal } from './components/Proposal';

/** The specs of `cards.ts` with the drawing. */
export const ROUTINES_COMPONENTS: PluginComponent[] = [{ ...PROPOSAL, Component: Proposal }];
