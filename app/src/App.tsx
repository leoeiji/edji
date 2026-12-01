import { SafeAreaProvider } from 'react-native-safe-area-context';
import { Shell } from '@/features/shell/Shell';

export default function App() {
  return (
    <SafeAreaProvider>
      <Shell />
    </SafeAreaProvider>
  );
}
