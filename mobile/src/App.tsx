import Feather from '@expo/vector-icons/Feather';
import { createBottomTabNavigator } from '@react-navigation/bottom-tabs';
import { NavigationContainer } from '@react-navigation/native';
import { StatusBar } from 'expo-status-bar';
import { useState } from 'react';
import { ActivityIndicator, Platform, StyleSheet, Text, View } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { AuthProvider, useAuth } from './context/AuthContext';
import { ThemeProvider, useTheme } from './context/ThemeContext';
import { ForgotPasswordScreen, LoginScreen, RegisterScreen } from './screens/AuthScreens';
import { ClockScreen } from './screens/ClockScreen';
import { HistoryScreen } from './screens/HistoryScreen';
import { ProfileScreen } from './screens/ProfileScreen';
import { ShiftsScreen } from './screens/ShiftsScreen';

const Tab = createBottomTabNavigator();
const tabIcons = { Clock: 'clock', Shifts: 'calendar', History: 'list', Profile: 'user' } as const;

function RootNavigator() {
  const { user, restoring } = useAuth();
  const { palette } = useTheme();
  const [authRoute, setAuthRoute] = useState<'login' | 'register' | 'forgot'>('login');

  if (restoring) {
    return (
      <View style={{ flex: 1, justifyContent: 'center', alignItems: 'center', backgroundColor: palette.bg }}>
        <ActivityIndicator size="large" color={palette.primary} />
        <Text style={{ color: palette.muted, marginTop: 10 }}>Restoring session...</Text>
      </View>
    );
  }

  if (!user) {
    if (authRoute === 'register') {
      return <RegisterScreen onGoLogin={() => setAuthRoute('login')} />;
    }
    if (authRoute === 'forgot') {
      return <ForgotPasswordScreen onGoLogin={() => setAuthRoute('login')} />;
    }
    return (
      <LoginScreen
        onGoRegister={() => setAuthRoute('register')}
        onGoForgot={() => setAuthRoute('forgot')}
      />
    );
  }

  return (
    <Tab.Navigator
      key={user.id}
      screenOptions={({ route }) => ({
        headerShown: false,
        tabBarHideOnKeyboard: true,
        tabBarActiveTintColor: palette.primary,
        tabBarInactiveTintColor: palette.muted,
        tabBarAccessibilityLabel: route.name,
        tabBarIcon: ({ color, size }) => (
          <Feather aria-hidden name={tabIcons[route.name as keyof typeof tabIcons]} color={color} size={size} />
        ),
        tabBarLabelStyle: styles.tabLabel,
        tabBarItemStyle: styles.tabItem,
        tabBarStyle: {
          backgroundColor: palette.card,
          borderTopColor: palette.border,
        },
      })}
    >
      <Tab.Screen name="Clock" component={ClockScreen} />
      <Tab.Screen name="Shifts" component={ShiftsScreen} />
      <Tab.Screen name="History" component={HistoryScreen} />
      <Tab.Screen name="Profile" component={ProfileScreen} />
    </Tab.Navigator>
  );
}

function AppFrame() {
  const { palette } = useTheme();

  return (
    <View style={[styles.frame, { backgroundColor: palette.bg }]}>
      <View style={[styles.viewport, Platform.OS === 'web' && styles.webViewport]}>
        <NavigationContainer>
          <RootNavigator />
          <StatusBar style={palette.mode === 'dark' ? 'light' : 'dark'} />
        </NavigationContainer>
      </View>
    </View>
  );
}

export default function App() {
  return (
    <SafeAreaProvider>
      <ThemeProvider>
        <AuthProvider>
          <AppFrame />
        </AuthProvider>
      </ThemeProvider>
    </SafeAreaProvider>
  );
}

const styles = StyleSheet.create({
  frame: { flex: 1, alignItems: 'center' },
  viewport: { flex: 1, width: '100%' },
  webViewport: { maxWidth: 640 },
  tabItem: { paddingVertical: 3 },
  tabLabel: { fontSize: 11, fontWeight: '600' },
});
