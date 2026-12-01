import * as SplashScreen from 'expo-splash-screen';
import { useEffect, useRef, useState } from 'react';
import { AccessibilityInfo, Animated, Linking, StyleSheet, useWindowDimensions, View } from 'react-native';
import { space, useTheme } from '@/theme';
import { Edji, Text, type Mood } from '@/ui';
import { artTarget, playsArt, SPLASH_EDJI } from './splash';

// The system's splash stays until this one is drawn. Rejects with no activity, as in the headless voice task.
SplashScreen.preventAutoHideAsync().catch(() => {});

const GROW_MS = 480;
const HOLD_MS = 450;
const FADE_MS = 220;

type Props = { /** The app has something to show. */ ready: boolean; onDone(): void };

/**
 * The opening: the small balloon of the system's splash grows until it fills
 * the bottom of the screen, under the name, and gives way to the app.
 */
export function SplashArt({ ready, onDone }: Props) {
  const t = useTheme();
  const { width, height } = useWindowDimensions();
  const [plays, setPlays] = useState<boolean | null>(null);
  const [mood, setMood] = useState<Mood>('idle');
  const grow = useRef(new Animated.Value(0)).current;
  const fade = useRef(new Animated.Value(1)).current;
  const target = artTarget(width, height);

  useEffect(() => {
    Promise.all([Linking.getInitialURL().catch(() => null), AccessibilityInfo.isReduceMotionEnabled()]).then(([url, reduced]) =>
      setPlays(playsArt(url, reduced)),
    );
  }, []);

  useEffect(() => {
    if (!ready || plays === null) return;
    const out = Animated.timing(fade, { toValue: 0, duration: plays ? FADE_MS : 0, useNativeDriver: true });
    if (plays) setMood('listening');
    const run = plays
      ? Animated.sequence([
          Animated.timing(grow, { toValue: 1, duration: GROW_MS, useNativeDriver: true }),
          Animated.delay(HOLD_MS),
          out,
        ])
      : out;
    run.start(({ finished }) => finished && onDone());
    return () => run.stop();
  }, [ready, plays, grow, fade, onDone]);

  const at = (from: number, to: number) => grow.interpolate({ inputRange: [0, 1], outputRange: [from, to] });
  return (
    <Animated.View
      onLayout={() => SplashScreen.hideAsync().catch(() => {})}
      importantForAccessibility="no-hide-descendants"
      accessibilityElementsHidden
      style={[StyleSheet.absoluteFill, styles.root, { backgroundColor: t.stage, opacity: fade }]}
    >
      <Animated.View style={{ transform: [{ translateY: at(0, target.y) }, { scale: at(1, target.scale) }] }}>
        <Edji mood={mood} size={SPLASH_EDJI} />
      </Animated.View>
      <View style={[styles.name, { top: height * 0.12 }]}>
        <Animated.View style={{ opacity: grow, transform: [{ translateY: at(space.xxl, 0) }, { scale: 2 }] }}>
          <Text variant="display">Edji</Text>
        </Animated.View>
      </View>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  root: { alignItems: 'center', justifyContent: 'center' },
  name: { position: 'absolute', left: 0, right: 0, alignItems: 'center' },
});
