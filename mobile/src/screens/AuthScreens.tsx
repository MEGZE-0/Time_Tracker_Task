import Feather from '@expo/vector-icons/Feather';
import { useState } from 'react';
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useAuth } from '../context/AuthContext';
import { useTheme } from '../context/ThemeContext';
import { mobileApi } from '../lib/api';

export function LoginScreen({
  onGoRegister,
  onGoForgot,
}: {
  onGoRegister: () => void;
  onGoForgot: () => void;
}) {
  const { login } = useAuth();
  const { palette } = useTheme();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const handleLogin = async () => {
    setError(null);
    if (!email.trim() || !password) {
      setError('Please enter your email and password.');
      return;
    }
    setLoading(true);
    try {
      await login(email.trim(), password);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Login failed.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <SafeAreaView style={[styles.safe, { backgroundColor: palette.bg }]}>
      <KeyboardAvoidingView
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        style={styles.flex}
      >
        <ScrollView contentContainerStyle={styles.scrollCenter} keyboardShouldPersistTaps="handled">
          <View style={[styles.card, { backgroundColor: palette.card, borderColor: palette.border }]}>
            <View style={[styles.brandMark, { backgroundColor: palette.primary }]}>
              <Feather aria-hidden name="clock" size={23} color="#FFFFFF" />
            </View>
            <Text style={[styles.title, { color: palette.text }]}>OrderKing Time Tracker</Text>
            <Text style={[styles.subtitle, { color: palette.muted }]}>
              Sign in to clock in, track breaks, and view your shifts
            </Text>

            {error && (
              <View style={[styles.alert, { borderColor: palette.danger }]}>
                <Text style={[styles.alertText, { color: palette.danger }]}>{error}</Text>
              </View>
            )}

            <Text style={[styles.label, { color: palette.text }]}>Email</Text>
            <TextInput
              style={[styles.input, { color: palette.text, borderColor: palette.border }]}
              value={email}
              accessibilityLabel="Email"
              autoComplete="email"
              onChangeText={setEmail}
              autoCapitalize="none"
              keyboardType="email-address"
              placeholder="employee1@orderking.local"
              placeholderTextColor={palette.muted}
            />

            <Text style={[styles.label, { color: palette.text }]}>Password</Text>
            <TextInput
              style={[styles.input, { color: palette.text, borderColor: palette.border }]}
              value={password}
              accessibilityLabel="Password"
              autoComplete="current-password"
              onChangeText={setPassword}
              secureTextEntry
              placeholder="••••••••"
              placeholderTextColor={palette.muted}
            />

            <Pressable
              accessibilityRole="button"
              onPress={() => void handleLogin()}
              disabled={loading}
              style={[styles.primaryBtn, { backgroundColor: palette.primary, opacity: loading ? 0.6 : 1 }]}
            >
              {loading ? <ActivityIndicator color="#FFFFFF" /> : <Text style={styles.primaryBtnText}>Sign In</Text>}
            </Pressable>

            <View style={styles.linkRow}>
              <Pressable accessibilityRole="button" onPress={onGoForgot} style={styles.linkButton}>
                <Text style={[styles.linkText, { color: palette.primary }]}>Forgot password?</Text>
              </Pressable>
              <Pressable accessibilityRole="button" onPress={onGoRegister} style={styles.linkButton}>
                <Text style={[styles.linkText, { color: palette.primary }]}>Create account</Text>
              </Pressable>
            </View>
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

export function RegisterScreen({ onGoLogin }: { onGoLogin: () => void }) {
  const { register } = useAuth();
  const { palette } = useTheme();
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const handleRegister = async () => {
    setError(null);
    setInfo(null);
    if (name.trim().length < 2 || !email.trim() || password.length < 8) {
      setError('Enter your name (2+ chars), valid email, and password (8+ chars with letters & numbers).');
      return;
    }
    setLoading(true);
    try {
      const res = await register(name.trim(), email.trim(), password);
      if (res.needsConfirmation) {
        setInfo('Account created! Please check your email to confirm before signing in.');
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Registration failed.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <SafeAreaView style={[styles.safe, { backgroundColor: palette.bg }]}>
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={styles.flex}>
        <ScrollView contentContainerStyle={styles.scrollCenter} keyboardShouldPersistTaps="handled">
          <View style={[styles.card, { backgroundColor: palette.card, borderColor: palette.border }]}>
            <Text style={[styles.title, { color: palette.text }]}>Employee Registration</Text>
            <Text style={[styles.subtitle, { color: palette.muted }]}>
              Create your employee attendance account
            </Text>

            {error && (
              <View style={[styles.alert, { borderColor: palette.danger }]}>
                <Text style={[styles.alertText, { color: palette.danger }]}>{error}</Text>
              </View>
            )}
            {info && (
              <View style={[styles.alert, { borderColor: palette.success }]}>
                <Text style={[styles.alertText, { color: palette.success }]}>{info}</Text>
              </View>
            )}

            <Text style={[styles.label, { color: palette.text }]}>Full Name</Text>
            <TextInput
              style={[styles.input, { color: palette.text, borderColor: palette.border }]}
              value={name}
              onChangeText={setName}
              placeholder="Omar Farouk"
              placeholderTextColor={palette.muted}
            />

            <Text style={[styles.label, { color: palette.text }]}>Email</Text>
            <TextInput
              style={[styles.input, { color: palette.text, borderColor: palette.border }]}
              value={email}
              onChangeText={setEmail}
              autoCapitalize="none"
              keyboardType="email-address"
              placeholder="you@orderking.local"
              placeholderTextColor={palette.muted}
            />

            <Text style={[styles.label, { color: palette.text }]}>Password</Text>
            <TextInput
              style={[styles.input, { color: palette.text, borderColor: palette.border }]}
              value={password}
              onChangeText={setPassword}
              secureTextEntry
              placeholder="Min 8 chars, letters + numbers"
              placeholderTextColor={palette.muted}
            />

            <Pressable
              accessibilityRole="button"
              onPress={() => void handleRegister()}
              disabled={loading}
              style={[styles.primaryBtn, { backgroundColor: palette.primary, opacity: loading ? 0.6 : 1 }]}
            >
              {loading ? <ActivityIndicator color="#FFFFFF" /> : <Text style={styles.primaryBtnText}>Create Account</Text>}
            </Pressable>

            <Pressable onPress={onGoLogin} style={styles.centerLink}>
              <Text style={[styles.linkText, { color: palette.primary }]}>Back to Sign In</Text>
            </Pressable>
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

export function ForgotPasswordScreen({ onGoLogin }: { onGoLogin: () => void }) {
  const { palette } = useTheme();
  const [email, setEmail] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [sentMessage, setSentMessage] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const handleSubmit = async () => {
    setError(null);
    setSentMessage(null);
    if (!email.trim()) {
      setError('Please enter your email address.');
      return;
    }
    setLoading(true);
    try {
      const res = await mobileApi.forgotPassword(email.trim());
      setSentMessage(res.message);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to send reset email.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <SafeAreaView style={[styles.safe, { backgroundColor: palette.bg }]}>
      <ScrollView contentContainerStyle={styles.scrollCenter} keyboardShouldPersistTaps="handled">
        <View style={[styles.card, { backgroundColor: palette.card, borderColor: palette.border }]}>
          <Text style={[styles.title, { color: palette.text }]}>Reset Password</Text>
          <Text style={[styles.subtitle, { color: palette.muted }]}>
            We will send a password recovery link to your registered email.
          </Text>

          {error && (
            <View style={[styles.alert, { borderColor: palette.danger }]}>
              <Text style={[styles.alertText, { color: palette.danger }]}>{error}</Text>
            </View>
          )}
          {sentMessage && (
            <View style={[styles.alert, { borderColor: palette.success }]}>
              <Text style={[styles.alertText, { color: palette.success }]}>{sentMessage}</Text>
            </View>
          )}

          <Text style={[styles.label, { color: palette.text }]}>Email</Text>
          <TextInput
            style={[styles.input, { color: palette.text, borderColor: palette.border }]}
            value={email}
            onChangeText={setEmail}
            autoCapitalize="none"
            keyboardType="email-address"
            placeholder="you@orderking.local"
            placeholderTextColor={palette.muted}
          />

          <Pressable
            accessibilityRole="button"
            onPress={() => void handleSubmit()}
            disabled={loading}
            style={[styles.primaryBtn, { backgroundColor: palette.primary, opacity: loading ? 0.6 : 1 }]}
          >
            {loading ? <ActivityIndicator color="#FFFFFF" /> : <Text style={styles.primaryBtnText}>Send Reset Link</Text>}
          </Pressable>

          <Pressable onPress={onGoLogin} style={styles.centerLink}>
            <Text style={[styles.linkText, { color: palette.primary }]}>Back to Sign In</Text>
          </Pressable>
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1 },
  flex: { flex: 1 },
  scrollCenter: { flexGrow: 1, justifyContent: 'center', alignItems: 'center', padding: 16 },
  card: {
    width: '100%',
    maxWidth: 440,
    borderRadius: 24,
    borderWidth: 1,
    padding: 22,
    gap: 10,
  },
  brandMark: { width: 48, height: 48, borderRadius: 14, alignItems: 'center', justifyContent: 'center', marginBottom: 6 },
  title: { fontSize: 26, fontWeight: '800', letterSpacing: -0.5 },
  subtitle: { fontSize: 14, marginBottom: 8 },
  label: { fontSize: 13, fontWeight: '600', marginTop: 4 },
  input: {
    borderWidth: 1,
    borderRadius: 12,
    paddingHorizontal: 14,
    paddingVertical: 12,
    fontSize: 16,
    minHeight: 48,
  },
  primaryBtn: {
    marginTop: 12,
    borderRadius: 12,
    paddingVertical: 14,
    alignItems: 'center',
  },
  primaryBtnText: { color: '#FFFFFF', fontSize: 15, fontWeight: '700' },
  linkRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    columnGap: 16,
    justifyContent: 'space-between',
  },
  linkButton: { minHeight: 44, justifyContent: 'center' },
  centerLink: { alignItems: 'center', justifyContent: 'center', minHeight: 44 },
  linkText: { fontSize: 14, fontWeight: '600' },
  alert: {
    borderWidth: 1,
    borderRadius: 10,
    padding: 10,
  },
  alertText: { fontSize: 13 },
});
