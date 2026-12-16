import { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  FlatList,
  Pressable,
  RefreshControl,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useAuth } from '../context/AuthContext';
import { useTheme } from '../context/ThemeContext';
import { mobileApi } from '../lib/api';
import { readThroughCache } from '../lib/storage';
import type { Shift } from '../types/api';

type RangePreset = '7d' | '14d' | 'all';

export function ShiftsScreen() {
  const { user, getSyncToken } = useAuth();
  const userId = user?.id;
  const { palette } = useTheme();
  const [preset, setPreset] = useState<RangePreset>('14d');
  const [shifts, setShifts] = useState<Shift[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loadShifts = useCallback(async () => {
    if (!userId) return;
    try {
      const now = new Date();
      const from = now.toISOString().slice(0, 10);
      let to: string | undefined;
      if (preset !== 'all') {
        const end = new Date(now);
        end.setDate(end.getDate() + (preset === '7d' ? 7 : 14));
        to = end.toISOString().slice(0, 10);
      }
      const { data: res, cached } = await readThroughCache(`${userId}:shifts:${preset}`, async () => {
        const token = await getSyncToken();
        if (!token) throw new Error('Sign in to refresh shifts.');
        return mobileApi.getMyShifts(token, preset === 'all' ? undefined : from, to);
      });
      setShifts(res.data);
      setError(cached ? 'Showing shifts saved on this phone.' : null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load shifts.');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [userId, getSyncToken, preset]);

  useEffect(() => {
    void loadShifts();
  }, [loadShifts]);

  const todayKey = new Date().toISOString().slice(0, 10);

  return (
    <SafeAreaView style={[styles.safe, { backgroundColor: palette.bg }]} edges={['top']}>
      <View style={styles.header}>
        <Text style={[styles.title, { color: palette.text }]}>Upcoming Shifts</Text>
        <View style={styles.filterRow}>
          {(['7d', '14d', 'all'] as const).map((p) => (
            <Pressable
              key={p}
              onPress={() => {
                setLoading(true);
                setPreset(p);
              }}
              style={[
                styles.chip,
                {
                  backgroundColor: preset === p ? palette.primary : palette.card,
                  borderColor: palette.border,
                },
              ]}
            >
              <Text style={{ color: preset === p ? '#FFFFFF' : palette.text, fontSize: 12, fontWeight: '600' }}>
                {p === '7d' ? 'Next 7 Days' : p === '14d' ? 'Next 14 Days' : 'All'}
              </Text>
            </Pressable>
          ))}
        </View>
      </View>

      {error && (
        <View style={[styles.banner, { borderColor: palette.danger }]}>
          <Text style={{ color: palette.danger, fontSize: 13 }}>{error}</Text>
        </View>
      )}

      {loading ? (
        <View style={styles.center}>
          <ActivityIndicator size="large" color={palette.primary} />
        </View>
      ) : (
        <FlatList
          data={shifts}
          keyExtractor={(item) => item.id}
          contentContainerStyle={styles.list}
          refreshControl={
            <RefreshControl
              refreshing={refreshing}
              onRefresh={() => {
                setRefreshing(true);
                void loadShifts();
              }}
            />
          }
          ListEmptyComponent={
            <View style={[styles.emptyBox, { backgroundColor: palette.card, borderColor: palette.border }]}>
              <Text style={{ color: palette.muted, fontSize: 14 }}>No shifts found for this range.</Text>
            </View>
          }
          renderItem={({ item }) => {
            const isToday = item.planned_start.slice(0, 10) === todayKey;
            const isCancelled = item.status === 'cancelled';
            return (
              <View
                style={[
                  styles.shiftCard,
                  {
                    backgroundColor: palette.card,
                    borderColor: isToday ? palette.primary : palette.border,
                    opacity: isCancelled ? 0.65 : 1,
                  },
                ]}
              >
                <View style={styles.rowBetween}>
                  <Text style={[styles.dateLabel, { color: palette.text }]}>
                    {new Date(item.planned_start).toLocaleDateString(undefined, {
                      weekday: 'short',
                      month: 'short',
                      day: 'numeric',
                    })}
                  </Text>
                  <View
                    style={[
                      styles.badge,
                      {
                        backgroundColor: isCancelled
                          ? '#F1F5F9'
                          : isToday
                            ? '#EEF2FF'
                            : '#ECFDF5',
                      },
                    ]}
                  >
                    <Text
                      style={{
                        fontSize: 11,
                        fontWeight: '700',
                        color: isCancelled ? '#475569' : isToday ? '#4338CA' : '#047857',
                      }}
                    >
                      {isCancelled ? 'Cancelled' : isToday ? 'Today' : 'Upcoming'}
                    </Text>
                  </View>
                </View>

                <Text style={{ color: palette.text, fontSize: 15, fontWeight: '600' }}>
                  {new Date(item.planned_start).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                  {' – '}
                  {new Date(item.planned_end).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                </Text>
                <Text style={{ color: palette.muted, fontSize: 13 }}>{item.location}</Text>
              </View>
            );
          }}
        />
      )}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1 },
  header: { paddingHorizontal: 20, paddingTop: 12, paddingBottom: 8, gap: 10 },
  title: { fontSize: 28, fontWeight: '800', letterSpacing: -0.6 },
  filterRow: { flexDirection: 'row', gap: 8 },
  chip: { borderWidth: 1, borderRadius: 999, paddingHorizontal: 12, paddingVertical: 6 },
  center: { flex: 1, justifyContent: 'center', alignItems: 'center' },
  list: { padding: 20, gap: 12 },
  shiftCard: { borderWidth: 1.5, borderRadius: 14, padding: 16, gap: 6 },
  rowBetween: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  dateLabel: { fontSize: 14, fontWeight: '700' },
  badge: { borderRadius: 999, paddingHorizontal: 10, paddingVertical: 4 },
  emptyBox: { borderWidth: 1, borderRadius: 14, padding: 24, alignItems: 'center' },
  banner: { marginHorizontal: 20, borderWidth: 1, borderRadius: 10, padding: 10 },
});
