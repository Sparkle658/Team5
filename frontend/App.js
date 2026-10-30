import { StatusBar } from 'expo-status-bar';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import MotionMonitor from './src/motion-monitor';

export default function App() {
  return (
    <SafeAreaProvider>
      <MotionMonitor />
      <StatusBar style="dark" />
    </SafeAreaProvider>
  );
}
