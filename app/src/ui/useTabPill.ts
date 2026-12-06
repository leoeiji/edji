import { useEffect, useRef, useState } from 'react';
import { AccessibilityInfo, Animated, type LayoutChangeEvent } from 'react-native';

/** How close the sliding pill must be to its item for the icon to light up. */
const ARRIVED_DP = 6;

/** Where an item's pill slot sits in the bar: the item's place in the bar plus the slot's place in the item. */
type Slot = { x: number; y: number };

export type PillMove = 'hide' | 'jump' | 'appear' | 'slide';

/**
 * How the pill gets to the lit item. It slides only from another item; the
 * first time, or after no item was lit, it appears in place, and with reduced
 * motion it jumps.
 */
export function pillMove(placed: boolean, reduced: boolean, lit: boolean): PillMove {
  if (!lit) return 'hide';
  if (reduced) return 'jump';
  return placed ? 'slide' : 'appear';
}

/** Whether the person asked the system for less motion; follows the setting while mounted. */
export function useReducedMotion() {
  const [reduced, setReduced] = useState(false);
  useEffect(() => {
    let live = true;
    AccessibilityInfo.isReduceMotionEnabled().then((r) => live && setReduced(r));
    const sub = AccessibilityInfo.addEventListener('reduceMotionChanged', setReduced);
    return () => {
      live = false;
      sub.remove();
    };
  }, []);
  return reduced;
}

/**
 * The tab bar's sliding pill (ADR 0023): where each item's pill slot is, the
 * animated values that move the pill there, and which item it has landed on.
 */
export function useTabPill(activeKey: string | null, reduced: boolean) {
  const itemAt = useRef<Record<string, Slot>>({}).current;
  const slotAt = useRef<Record<string, Slot>>({}).current;
  const [slots, setSlots] = useState<Record<string, Slot>>({});

  const x = useRef(new Animated.Value(0)).current;
  const y = useRef(new Animated.Value(0)).current;
  const stretch = useRef(new Animated.Value(1)).current;
  const shown = useRef(new Animated.Value(0)).current;
  const pop = useRef(new Animated.Value(1)).current;
  const placed = useRef(false);
  /** The item the pill is on: its icon turns `onAccent` only then, so it never shows mint on the bar's background. */
  const [landed, setLanded] = useState<string | null>(activeKey);

  const measure = (key: string, part: 'item' | 'slot') => (e: LayoutChangeEvent) => {
    const { x: lx, y: ly } = e.nativeEvent.layout;
    (part === 'item' ? itemAt : slotAt)[key] = { x: lx, y: ly };
    const item = itemAt[key];
    const slot = slotAt[key];
    if (!item || !slot) return;
    const next = { x: item.x + slot.x, y: item.y + slot.y };
    setSlots((s) => (s[key]?.x === next.x && s[key]?.y === next.y ? s : { ...s, [key]: next }));
  };

  const target = activeKey ? slots[activeKey] : undefined;

  useEffect(() => {
    const move = pillMove(placed.current, reduced, target !== undefined);
    placed.current = move !== 'hide';
    if (move === 'hide') {
      setLanded(null);
      if (reduced) shown.setValue(0);
      else Animated.timing(shown, { toValue: 0, duration: 120, useNativeDriver: true }).start();
      return;
    }
    const to = target!;
    if (move !== 'slide') {
      x.setValue(to.x);
      y.setValue(to.y);
      stretch.setValue(1);
      pop.setValue(1);
      setLanded(activeKey);
      if (move === 'jump') return shown.setValue(1);
      shown.setValue(0);
      Animated.spring(shown, { toValue: 1, useNativeDriver: true, speed: 20, bounciness: 6 }).start();
      return;
    }
    setLanded(null);
    let arrived = false;
    const land = () => {
      if (arrived) return;
      arrived = true;
      x.removeListener(watch);
      setLanded(activeKey);
      pop.setValue(0.8);
      Animated.spring(pop, { toValue: 1, useNativeDriver: true, speed: 18, bounciness: 14 }).start();
    };
    const watch = x.addListener(({ value }) => Math.abs(value - to.x) < ARRIVED_DP && land());
    const slide = Animated.parallel([
      Animated.spring(x, { toValue: to.x, useNativeDriver: true, speed: 16, bounciness: 7 }),
      Animated.spring(y, { toValue: to.y, useNativeDriver: true, speed: 16, bounciness: 7 }),
      Animated.sequence([
        Animated.timing(stretch, { toValue: 1.3, duration: 90, useNativeDriver: true }),
        Animated.spring(stretch, { toValue: 1, useNativeDriver: true, speed: 14, bounciness: 10 }),
      ]),
    ]);
    slide.start(land);
    return () => {
      x.removeListener(watch);
      slide.stop();
    };
  }, [target?.x, target?.y, reduced]); // the slot moves, not the object

  return { measure, landed, x, y, stretch, shown, pop };
}
