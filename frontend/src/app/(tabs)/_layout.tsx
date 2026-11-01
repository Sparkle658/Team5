import { theme } from '../../theme';
import { Tabs } from 'expo-router';
import { BarChart3, PlusCircle, History } from 'lucide-react-native';
export default function TabsLayout() { return <Tabs screenOptions={{ headerShown: false, tabBarActiveTintColor: theme.action.primary, tabBarStyle: { backgroundColor: theme.surface.card } }}><Tabs.Screen name="index" options={{ title: '대시보드', tabBarIcon: ({ color, size }) => <BarChart3 color={color} size={size} /> }} /><Tabs.Screen name="record" options={{ title: '새 기록', tabBarIcon: ({ color, size }) => <PlusCircle color={color} size={size} /> }} /><Tabs.Screen name="records" options={{ title: '내 기록', tabBarIcon: ({ color, size }) => <History color={color} size={size} /> }} /></Tabs>; }
