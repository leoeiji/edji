import { EdjiAssistant } from '../../../modules/edji-assistant';
import type { Plugin } from '@/core/plugin';
import { screenHooks } from './hooks';
import { ScreenView } from './ScreenView';
import { screenTools } from './tools';

/**
 * Tela (ADR 0025): "O que tem na tela". With it on, the voice session keeps
 * the text Android hands the assistant when the side button is held, in
 * memory and only while it is open; each voice turn gets a "Tela" line with
 * the app and the page, and `screen.read` gives the model the text when the
 * request is about the screen. Off by default: turning it on is the opt-in.
 */
export const screenPlugin: Plugin = {
  id: 'screen',
  name: 'Tela',
  version: '1',
  enabledByDefault: false,
  tools: screenTools(),
  hooks: screenHooks(),
  view: { title: 'Tela', group: 'agent', Component: ScreenView },
  onEnabledChange: (enabled) => EdjiAssistant?.setScreenReading?.(enabled),
};
