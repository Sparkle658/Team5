import { StatusBar } from 'expo-status-bar';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import MotionMonitor from './src/motion-monitor';
import { DraftProvider } from './src/lib/draft';
import { AuthProvider, useAuth } from './src/lib/auth';
import { AuthRestoreScreen, LoginScreen } from './src/components/AuthScreens';

function AuthGate() {
  const { status, scopeKey } = useAuth();
  if (status === 'loading' || status === 'offline') return <AuthRestoreScreen />;
  if (status !== 'authenticated') return <LoginScreen />;
  return <DraftProvider key={scopeKey}><MotionMonitor /></DraftProvider>;
}

export default function App() {
  return (
    <SafeAreaProvider>
      <AuthProvider><AuthGate /></AuthProvider>
      <StatusBar style="dark" />
    </SafeAreaProvider>
  );
}
