import { useCallback, useState } from 'react';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { Shell } from '@/features/shell/Shell';
import { SplashArt } from '@/features/shell/SplashArt';

export default function App() {
  const [ready, setReady] = useState(false);
  const [splash, setSplash] = useState(true);
  const onReady = useCallback(() => setReady(true), []);
  const onDone = useCallback(() => setSplash(false), []);
  return (
    <SafeAreaProvider>
      <Shell onReady={onReady} />
      {splash && <SplashArt ready={ready} onDone={onDone} />}
    </SafeAreaProvider>
  );
}
