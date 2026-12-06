import { useCallback, useRef, useState } from 'react';
import { HOME, type Destination } from '@/navigation/destinations';
import { popHistory, pushHistory, type History } from '@/navigation/history';
import {
  activeShortcut,
  barShortcuts,
  groupOf,
  groupScreens,
  groupTarget,
  shortcutOptions,
  type GroupId,
} from '@/navigation/shortcuts';
import type { TabItem } from '@/ui';
import { shortcutIcon } from './shortcutIcons';
import { useShortcuts } from './useShortcuts';

type Args = {
  destinations: Destination[];
  /** The current screen's key. */
  current: string;
  /** Shows a screen; the bar's own taps go through here too. */
  show(key: string): void;
};

/**
 * The bottom bar's behaviour (ADR 0023): Conversa first, the picked items,
 * which one is lit, groups opening their last screen, and a tap on the lit
 * item going back to the screen's root (a remount) or, already there, opening
 * the group's screens. "Already at the root" means nothing was touched since
 * the screen was shown: screens don't tell the shell when they open a detail.
 * It also keeps the screens to go back to: Android's back walks them back to
 * Conversa (a detail with a `BackLink` closes first, on its own).
 */
export function useShortcutBar({ destinations, current, show }: Args) {
  const { saved, save, last, remember } = useShortcuts();
  const options = shortcutOptions(destinations);
  const bar = barShortcuts(saved, options);
  const activeKey = activeShortcut(bar, current, destinations);
  const items: TabItem[] = [HOME, ...bar].map((s) => ({ key: s.key, label: s.title, icon: shortcutIcon(s.key) }));

  const [editing, setEditing] = useState(false);
  const [groupSheet, setGroupSheet] = useState<GroupId | null>(null);
  /** Bumped to remount the current screen at its root. */
  const [epoch, setEpoch] = useState(0);
  /** Bumped to scroll the chat to its newest message. */
  const [chatScroll, setChatScroll] = useState(0);
  const touched = useRef(false);
  const history = useRef<History>([]);
  const shown = useRef(current);
  shown.current = current;

  const showScreen = useCallback(
    (key: string) => {
      const group = destinations.find((d) => d.key === key)?.group;
      if (group) remember(group, key);
      touched.current = false;
      setGroupSheet(null);
      shown.current = key;
      show(key);
    },
    [destinations, remember, show],
  );

  /** Shows [key] from anywhere (bar, panel, link, sheet) and remembers it as its group's last screen. */
  const go = useCallback(
    (key: string) => {
      history.current = pushHistory(history.current, shown.current, key);
      showScreen(key);
    },
    [showScreen],
  );

  /** Android's back: the previous screen, else Conversa; false on Conversa, which lets the app close. */
  const back = useCallback((): boolean => {
    const prev = popHistory(history.current, shown.current, (key) => destinations.some((d) => d.key === key));
    if (!prev) return false;
    history.current = prev.history;
    showScreen(prev.to);
    return true;
  }, [destinations, showScreen]);

  const currentGroup = destinations.find((d) => d.key === current)?.group;
  const multiGroup = (g: GroupId | null | undefined): g is GroupId => !!g && groupScreens(destinations, g).length > 1;

  const press = (key: string) => {
    if (key === HOME.key) {
      if (current === HOME.key) setChatScroll((n) => n + 1);
      else go(HOME.key);
      return;
    }
    if (key !== activeKey) {
      const group = groupOf(key);
      const target = group ? groupTarget(destinations, group, last[group] ?? null) : key;
      if (target) go(target);
      return;
    }
    const group = groupOf(key);
    if (touched.current || !multiGroup(group)) {
      touched.current = false;
      setEpoch((n) => n + 1);
    } else {
      setGroupSheet(group);
    }
  };

  return {
    items,
    activeKey,
    onBar: bar.map((s) => s.key),
    press,
    go,
    back,
    epoch,
    chatScroll,
    /** For the content's `onTouchStart`. */
    markTouched: () => {
      touched.current = true;
    },
    /** The title's ▾ on a screen of a group with more than one. */
    openGroup: multiGroup(currentGroup) ? () => setGroupSheet(currentGroup) : undefined,
    groupSheet,
    closeGroup: () => setGroupSheet(null),
    editing,
    edit: () => setEditing(true),
    closeEdit: () => setEditing(false),
    saved,
    save,
    options,
  };
}
