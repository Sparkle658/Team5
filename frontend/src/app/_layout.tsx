import { Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { DraftProvider } from '../lib/draft';
export default function RootLayout() { return <SafeAreaProvider><DraftProvider><Stack screenOptions={{ headerShown: false }} /><StatusBar style="dark" /></DraftProvider></SafeAreaProvider>; }
