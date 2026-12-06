import type { Plugin } from '@/core/plugin';
import { FeedView } from './FeedView';
import { FEED_MIGRATIONS } from './store';
import { feedTools } from './tools';

/**
 * Feed (ADR 0030): posts the agents write for the person, like short
 * articles. Routines fire an agent with reply `feed` (the system ones, the
 * morning summary and the end of the day, and the monitors the person asks
 * for), and the agent publishes with `feed.publish`. Off by default: turning
 * it on is the opt-in of the public sources (weather, news, RSS, quotes).
 */
export const feedPlugin: Plugin = {
  id: 'feed',
  name: 'Feed',
  version: '1',
  enabledByDefault: false,
  tools: feedTools(),
  view: { title: 'Feed', Component: FeedView },
  migrations: FEED_MIGRATIONS,
};
