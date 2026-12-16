import * as ImagePicker from 'expo-image-picker';
import { useState } from 'react';
import { ActivityIndicator, Image, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useAuth } from '../context/AuthContext';
import { useTheme } from '../context/ThemeContext';
import { mobileApi } from '../lib/api';

export function ProfileScreen() {
  const { token, user, logout, refreshUser } = useAuth();
  const { palette, toggleTheme } = useTheme();
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);

  if (!user) return null;

  const handlePickAvatar = async () => {
    if (!token) return;
    setError(null);
    setStatusMsg(null);
    try {
      const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
      if (!perm.granted) {
        setError('Media library permission is required to upload an avatar.');
        return;
      }

      const result = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ['images'],
        allowsEditing: true,
        aspect: [1, 1],
        quality: 0.8,
      });

      if (result.canceled || !result.assets[0]) return;
      const asset = result.assets[0];
      const mime = asset.mimeType ?? 'image/jpeg';
      const fileName = asset.fileName ?? 'avatar.jpg';

      setUploading(true);
      await mobileApi.uploadAvatar(token, asset.uri, mime, fileName);
      await refreshUser();
      setStatusMsg('Profile avatar updated.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to upload avatar.');
    } finally {
      setUploading(false);
    }
  };

  return (
    <SafeAreaView style={[styles.safe, { backgroundColor: palette.bg }]} edges={['top']}>
      <ScrollView contentContainerStyle={styles.container}>
        <Text style={[styles.title, { color: palette.text }]}>Profile</Text>

        {error && (
          <View style={[styles.banner, { borderColor: palette.danger }]}>
            <Text style={{ color: palette.danger, fontSize: 13 }}>{error}</Text>
          </View>
        )}
        {statusMsg && (
          <View style={[styles.banner, { borderColor: palette.success }]}>
            <Text style={{ color: palette.success, fontSize: 13 }}>{statusMsg}</Text>
          </View>
        )}

        <View style={[styles.card, { backgroundColor: palette.card, borderColor: palette.border }]}>
          <View style={styles.avatarRow}>
            {user.avatar_url ? (
              <Image source={{ uri: user.avatar_url }} style={styles.avatarImg} />
            ) : (
              <View style={[styles.avatarFallback, { backgroundColor: palette.primary }]}>
                <Text style={styles.avatarInitial}>{user.name.slice(0, 1).toUpperCase()}</Text>
              </View>
            )}
            <View style={{ flex: 1 }}>
              <Text style={[styles.nameText, { color: palette.text }]}>{user.name}</Text>
              <Text style={{ color: palette.muted, fontSize: 13 }}>{user.email}</Text>
            </View>
          </View>

          <Pressable
            accessibilityRole="button"
            onPress={() => void handlePickAvatar()}
            disabled={uploading}
            style={[styles.outlineBtn, { borderColor: palette.primary }]}
          >
            {uploading ? (
              <ActivityIndicator color={palette.primary} />
            ) : (
              <Text style={{ color: palette.primary, fontWeight: '700' }}>Upload Avatar</Text>
            )}
          </Pressable>
        </View>

        <View style={[styles.card, { backgroundColor: palette.card, borderColor: palette.border }]}>
          <View style={styles.infoRow}>
            <Text style={{ color: palette.muted, fontSize: 13 }}>Role (read-only)</Text>
            <Text style={{ color: palette.text, fontWeight: '700', textTransform: 'capitalize' }}>
              {user.role}
            </Text>
          </View>
          <View style={styles.infoRow}>
            <Text style={{ color: palette.muted, fontSize: 13 }}>Weekly Target Hours (read-only)</Text>
            <Text style={{ color: palette.text, fontWeight: '700' }}>{user.weekly_target_hours}h</Text>
          </View>
        </View>

        <View style={[styles.card, { backgroundColor: palette.card, borderColor: palette.border }]}>
          <Pressable
            accessibilityRole="button"
            onPress={toggleTheme}
            style={[styles.outlineBtn, { borderColor: palette.border }]}
          >
            <Text style={{ color: palette.text, fontWeight: '600' }}>
              Switch to {palette.mode === 'light' ? 'Dark' : 'Light'} Mode
            </Text>
          </Pressable>

          <Pressable
            accessibilityRole="button"
            onPress={() => void logout()}
            style={[styles.logoutBtn, { backgroundColor: palette.danger }]}
          >
            <Text style={styles.logoutText}>Sign Out</Text>
          </Pressable>
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1 },
  container: { padding: 20, gap: 16 },
  title: { fontSize: 28, fontWeight: '800', letterSpacing: -0.6 },
  card: { borderWidth: 1, borderRadius: 16, padding: 18, gap: 14 },
  avatarRow: { flexDirection: 'row', alignItems: 'center', gap: 14 },
  avatarImg: { width: 58, height: 58, borderRadius: 29 },
  avatarFallback: { width: 58, height: 58, borderRadius: 29, alignItems: 'center', justifyContent: 'center' },
  avatarInitial: { color: '#FFFFFF', fontSize: 22, fontWeight: '800' },
  nameText: { fontSize: 18, fontWeight: '700' },
  infoRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  outlineBtn: { borderWidth: 1.5, borderRadius: 12, paddingVertical: 12, alignItems: 'center' },
  logoutBtn: { borderRadius: 12, paddingVertical: 14, alignItems: 'center' },
  logoutText: { color: '#FFFFFF', fontSize: 15, fontWeight: '700' },
  banner: { borderWidth: 1, borderRadius: 10, padding: 10 },
});
