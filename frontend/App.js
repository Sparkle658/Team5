import { StatusBar } from 'expo-status-bar';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import MotionMonitor from './src/motion-monitor';
import { DraftProvider } from './src/lib/draft';

export default function App() {
  return (
    <SafeAreaProvider>
      <DraftProvider><MotionMonitor /></DraftProvider>
      <StatusBar style="dark" />
    </SafeAreaProvider>
  );
}
