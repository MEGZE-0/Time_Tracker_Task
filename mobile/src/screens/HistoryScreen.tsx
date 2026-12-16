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
import type { TimeEntry, TimeEntryStatus } from '../types/api';

const STATUS_BADGE: Record<TimeEntryStatus, { bg: string; text: string }> = {
  pending: { bg: '#FEF3C7', text: '#92400E' },
  approved: { bg: '#DCFCE7', text: '#166534' },
  corrected: { bg: '#E0F2FE', text: '#075985' },
};

function isoWeekKey(iso: string): string {
  const d = new Date(iso);
  const day = d.getUTCDay();
  const diff = (day + 6) % 7;
  d.setUTCDate(d.getUTCDate() - diff);
  return d.toISOString().slice(0, 10);
}

export function HistoryScreen() {
  const { user, getSyncToken } = useAuth();
  const userId = user?.id;
  const { palette } = useTheme();

  const [viewMode, setViewMode] = useState<'daily' | 'weekly'>('daily');
  const [entries, setEntries] = useState<TimeEntry[]>([]);
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loadPage = useCallback(
    async (targetPage: number, append: boolean) => {
      if (!userId) return;
      try {
        const { data: res, cached } = await readThroughCache(`${userId}:history:${targetPage}`, async () => {
          const token = await getSyncToken();
          if (!token) throw new Error('Sign in to refresh attendance history.');
          return mobileApi.getMyTimeEntries(token, targetPage, 10);
        });
        setEntries((prev) => (append ? [...prev, ...res.data] : res.data));
        setPage(res.pagination.page);
        setTotalPages(Math.max(1, res.pagination.totalPages));
        setError(cached ? 'Showing attendance history saved on this phone.' : null);
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Failed to load history.');
      } finally {
        setLoading(false);
        setLoadingMore(false);
        setRefreshing(false);
      }
    },
    [userId, getSyncToken],
  );

  useEffect(() => {
    void loadPage(1, false);
  }, [loadPage]);

  const weeklyBuckets = Array.from(
    entries.reduce((map, entry) => {
      const wk = isoWeekKey(entry.clock_in);
      const curr = map.get(wk) ?? { weekStart: wk, entries: 0, netMin: 0, breakMin: 0, otMin: 0 };
      curr.entries += 1;
      curr.netMin += entry.metrics.net_minutes;
      curr.breakMin += entry.metrics.break_minutes;
      curr.otMin += entry.metrics.overtime_minutes;
      map.set(wk, curr);
      return map;
    }, new Map<string, { weekStart: string; entries: number; netMin: number; breakMin: number; otMin: number }>()),
  ).map(([, v]) => v);

  return (
    <SafeAreaView style={[styles.safe, { backgroundColor: palette.bg }]} edges={['top']}>
      <View style={styles.header}>
        <Text style={[styles.title, { color: palette.text }]}>Attendance History</Text>
        <View style={styles.toggleRow}>
          {(['daily', 'weekly'] as const).map((mode) => (
            <Pressable
              key={mode}
              onPress={() => setViewMode(mode)}
              style={[
                styles.chip,
                {
                  backgroundColor: viewMode === mode ? palette.primary : palette.card,
                  borderColor: palette.border,
                },
              ]}
            >
              <Text
                style={{
                  color: viewMode === mode ? '#FFFFFF' : palette.text,
                  fontSize: 12,
                  fontWeight: '600',
                  textTransform: 'capitalize',
                }}
              >
                {mode}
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
      ) : viewMode === 'daily' ? (
        <FlatList
          data={entries}
          keyExtractor={(item) => item.id}
          contentContainerStyle={styles.list}
          refreshControl={
            <RefreshControl
              refreshing={refreshing}
              onRefresh={() => {
                setRefreshing(true);
                void loadPage(1, false);
              }}
            />
          }
          ListEmptyComponent={
            <View style={[styles.card, { backgroundColor: palette.card, borderColor: palette.border }]}>
              <Text style={{ color: palette.muted, textAlign: 'center' }}>No time entries recorded yet.</Text>
            </View>
          }
          ListFooterComponent={
            page < totalPages ? (
              <Pressable
                onPress={() => {
                  setLoadingMore(true);
                  void loadPage(page + 1, true);
                }}
                disabled={loadingMore}
                style={[styles.loadMoreBtn, { borderColor: palette.border, backgroundColor: palette.card }]}
              >
                {loadingMore ? (
                  <ActivityIndicator color={palette.primary} />
                ) : (
                  <Text style={{ color: palette.primary, fontWeight: '700' }}>Load More</Text>
                )}
              </Pressable>
            ) : undefined
          }
          renderItem={({ item }) => {
            const badge = STATUS_BADGE[item.status];
            return (
              <View style={[styles.card, { backgroundColor: palette.card, borderColor: palette.border }]}>
                <View style={styles.rowBetween}>
                  <Text style={{ color: palette.text, fontWeight: '700', fontSize: 14 }}>
                    {new Date(item.clock_in).toLocaleDateString(undefined, {
                      weekday: 'short',
                      month: 'short',
                      day: 'numeric',
                    })}
                  </Text>
                  <View style={[styles.badge, { backgroundColor: badge.bg }]}>
                    <Text style={{ color: badge.text, fontSize: 11, fontWeight: '700', textTransform: 'capitalize' }}>
                      {item.status}
                    </Text>
                  </View>
                </View>

                <Text style={{ color: palette.muted, fontSize: 13 }}>
                  {new Date(item.clock_in).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                  {' → '}
                  {item.clock_out
                    ? new Date(item.clock_out).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
                    : 'Active'}
                </Text>

                <View style={styles.metricsRow}>
                  <Text style={{ color: palette.text, fontSize: 12 }}>
                    Work: {(item.metrics.net_minutes / 60).toFixed(2)}h
                  </Text>
                  <Text style={{ color: palette.muted, fontSize: 12 }}>
                    Break: {item.metrics.break_minutes}m
                  </Text>
                  <Text style={{ color: palette.muted, fontSize: 12 }}>
                    OT: {(item.metrics.overtime_minutes / 60).toFixed(2)}h
                  </Text>
                </View>
              </View>
            );
          }}
        />
      ) : (
        <FlatList
          data={weeklyBuckets}
          keyExtractor={(item) => item.weekStart}
          contentContainerStyle={styles.list}
          renderItem={({ item }) => (
            <View style={[styles.card, { backgroundColor: palette.card, borderColor: palette.border }]}>
              <Text style={{ color: palette.text, fontWeight: '700', fontSize: 15 }}>
                Week of {item.weekStart}
              </Text>
              <Text style={{ color: palette.muted, fontSize: 13 }}>{item.entries} shifts logged</Text>
              <View style={styles.metricsRow}>
                <Text style={{ color: palette.text, fontSize: 13 }}>
                  Net: {(item.netMin / 60).toFixed(2)}h
                </Text>
                <Text style={{ color: palette.muted, fontSize: 13 }}>Breaks: {item.breakMin}m</Text>
                <Text style={{ color: palette.muted, fontSize: 13 }}>
                  OT: {(item.otMin / 60).toFixed(2)}h
                </Text>
              </View>
            </View>
          )}
        />
      )}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1 },
  header: { paddingHorizontal: 20, paddingTop: 12, paddingBottom: 8, gap: 10 },
  title: { fontSize: 28, fontWeight: '800', letterSpacing: -0.6 },
  toggleRow: { flexDirection: 'row', gap: 8 },
  chip: { borderWidth: 1, borderRadius: 999, paddingHorizontal: 14, paddingVertical: 6 },
  center: { flex: 1, justifyContent: 'center', alignItems: 'center' },
  list: { padding: 20, gap: 12 },
  card: { borderWidth: 1, borderRadius: 14, padding: 16, gap: 8 },
  rowBetween: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  badge: { borderRadius: 999, paddingHorizontal: 10, paddingVertical: 4 },
  metricsRow: { flexDirection: 'row', justifyContent: 'space-between', marginTop: 2 },
  loadMoreBtn: { borderWidth: 1, borderRadius: 12, paddingVertical: 12, alignItems: 'center' },
  banner: { marginHorizontal: 20, borderWidth: 1, borderRadius: 10, padding: 10 },
});
