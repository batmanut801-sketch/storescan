import { Ionicons } from '@expo/vector-icons';
import { Tabs } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Colors } from '@/constants/theme';
import { Fonts } from '@/constants/Typography';

export default function TabsLayout() {
  const insets = useSafeAreaInsets();
  return (
    <Tabs
      screenOptions={{
        headerShown: false,
        tabBarActiveTintColor: Colors.accent,
        tabBarInactiveTintColor: Colors.muted,
        tabBarLabelStyle: { fontFamily: Fonts.semiBold, fontSize: 12 },
        tabBarStyle: { backgroundColor: Colors.surface, borderTopColor: Colors.border, paddingBottom: insets.bottom, height: 64 + insets.bottom },
      }}
    >
      <Tabs.Screen name="index" options={{ title: 'Search', tabBarIcon: ({ color, size }) => <Ionicons name="search" size={size} color={color} /> }} />
      <Tabs.Screen name="safari" options={{ title: 'Safari Add-ons', tabBarIcon: ({ color, size }) => <Ionicons name="extension-puzzle" size={size} color={color} /> }} />
      <Tabs.Screen name="bookmarks" options={{ title: 'Bookmarks', tabBarIcon: ({ color, size }) => <Ionicons name="bookmark" size={size} color={color} /> }} />
      <Tabs.Screen name="app/[id]" options={{ href: null }} />
    </Tabs>
  );
}
