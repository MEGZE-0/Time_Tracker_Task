import { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useAuth } from '../context/AuthContext';
import { useTheme } from '../context/ThemeContext';
import { mobileApi } from '../lib/api';
import type { BreakRule, Shift, TimeEntry } from '../types/api';

function formatElapsed(ms: number): string {
  const totalSec = Math.max(0, Math.floor(ms / 1000));
  const h = Math.floor(totalSec / 3600);
  const m = Math.floor((totalSec % 3600) / 60);
  const s = totalSec % 60;
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${pad(h)}:${pad(m)}:${pad(s)}`;
}

function formatTime(iso: string): string {
  return new Date(iso).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

export function ClockScreen() {
  const { token } = useAuth();
  const { palette } = useTheme();

  const [nowMs, setNowMs] = useState(() => Date.now());
  const [activeEntry, setActiveEntry] = useState<TimeEntry | null>(null);
  const [todayShift, setTodayShift] = useState<Shift | null>(null);
  const [breakRules, setBreakRules] = useState<BreakRule[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [busyAction, setBusyAction] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loadState = useCallback(async () => {
    if (!token) return;
    try {
      const activeRes = await mobileApi.getActiveEntry(token);
      setActiveEntry(activeRes.activeEntry);
      setTodayShift(activeRes.todayShift);
      setBreakRules(activeRes.breakRules);
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load attendance state.');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [token]);

  useEffect(() => {
    void loadState();
  }, [loadState]);

  useEffect(() => {
    const id = setInterval(() => setNowMs(Date.now()), 1000);
    return () => clearInterval(id);
  }, []);

  const runningBreak = activeEntry?.breaks.find((b) => b.end_at === null) ?? null;

  const handleClockIn = async () => {
    if (!token || busyAction) return;
    setBusyAction(true);
    setError(null);
    try {
      const res = await mobileApi.clockIn(token);
      setActiveEntry(res.data);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Clock-in failed.');
    } finally {
      setBusyAction(false);
    }
  };

  const handleClockOut = async () => {
    if (!token || busyAction) return;
    setBusyAction(true);
    setError(null);
    try {
      await mobileApi.clockOut(token);
      setActiveEntry(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Clock-out failed.');
    } finally {
      setBusyAction(false);
    }
  };

  const handleStartBreak = async () => {
    if (!token || !activeEntry || busyAction) return;
    setBusyAction(true);
    setError(null);
    try {
      await mobileApi.startBreak(token, activeEntry.id);
      await loadState();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to start break.');
    } finally {
      setBusyAction(false);
    }
  };

  const handleEndBreak = async () => {
    if (!token || !runningBreak || busyAction) return;
    setBusyAction(true);
    setError(null);
    try {
      await mobileApi.endBreak(token, runningBreak.id);
      await loadState();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to end break.');
    } finally {
      setBusyAction(false);
    }
  };

  const elapsedMs = activeEntry ? Math.max(0, nowMs - Date.parse(activeEntry.clock_in)) : 0;
  const breakElapsedMs = runningBreak ? Math.max(0, nowMs - Date.parse(runningBreak.start_at)) : 0;
  const completedBreakMin = activeEntry?.metrics.break_minutes ?? 0;

  const plannedMinutes = todayShift
    ? Math.max(0, Math.floor((Date.parse(todayShift.planned_end) - Date.parse(todayShift.planned_start)) / 60_000))
    : 0;
  const actualNetMinutes = activeEntry ? Math.max(0, Math.floor(elapsedMs / 60_000) - completedBreakMin) : 0;

  const primaryRule = breakRules[0];
  const needsBreakWarning =
    activeEntry &&
    primaryRule &&
    Math.floor(elapsedMs / 60_000) >= primaryRule.min_work_minutes &&
    completedBreakMin < primaryRule.required_break_minutes;

  return (
    <SafeAreaView style={[styles.safe, { backgroundColor: palette.bg }]} edges={['top']}>
      <ScrollView
        contentContainerStyle={styles.container}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={() => {
              setRefreshing(true);
              void loadState();
            }}
          />
        }
      >
        <View style={styles.headerRow}>
          <View style={styles.headerText}>
            <Text accessibilityRole="header" style={[styles.title, { color: palette.text }]}>Time clock</Text>
            <Text style={[styles.dateText, { color: palette.muted }]}>
              {new Date(nowMs).toLocaleDateString(undefined, {
                weekday: 'long',
                month: 'short',
                day: 'numeric',
              })}
            </Text>
            <Text style={[styles.clockText, { color: palette.text }]}>
              {new Date(nowMs).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })}
            </Text>
          </View>
          <View
            style={[
              styles.statusPill,
              {
                backgroundColor: activeEntry
                  ? runningBreak
                    ? '#FEF3C7'
                    : '#DCFCE7'
                  : '#E2E8F0',
              },
            ]}
          >
            <Text
              style={{
                fontSize: 12,
                fontWeight: '700',
                color: activeEntry ? (runningBreak ? '#92400E' : '#166534') : '#334155',
              }}
            >
              {activeEntry ? (runningBreak ? 'On Break' : 'Clocked In') : 'Off Duty'}
            </Text>
          </View>
        </View>

        {error && (
          <View style={[styles.banner, { borderColor: palette.danger }]}>
            <Text style={{ color: palette.danger, fontSize: 13 }}>{error}</Text>
          </View>
        )}

        {loading ? (
          <View style={[styles.card, { backgroundColor: palette.card, borderColor: palette.border }]}>
            <ActivityIndicator size="large" color={palette.primary} />
            <Text style={{ color: palette.muted, marginTop: 8 }}>Loading attendance state...</Text>
          </View>
        ) : (
          <>
            <View style={[styles.card, styles.timerCard]}>
              <Text style={styles.cardLabel}>Elapsed Shift Time</Text>
              <Text style={styles.timerDigits} adjustsFontSizeToFit numberOfLines={1}>{formatElapsed(elapsedMs)}</Text>

              <Pressable
                accessibilityRole="button"
                onPress={() => void (activeEntry ? handleClockOut() : handleClockIn())}
                disabled={busyAction || Boolean(runningBreak)}
                style={[
                  styles.mainCta,
                  {
                    backgroundColor: activeEntry ? '#BE123C' : '#4338CA',
                    opacity: busyAction || Boolean(runningBreak) ? 0.55 : 1,
                  },
                ]}
              >
                {busyAction ? (
                  <ActivityIndicator color="#FFFFFF" />
                ) : (
                  <Text style={styles.mainCtaText}>{activeEntry ? 'Clock Out' : 'Clock In'}</Text>
                )}
              </Pressable>

              {runningBreak && (
                <Text style={{ color: '#FCD34D', fontSize: 13, textAlign: 'center' }}>
                  End your active break before clocking out.
                </Text>
              )}
            </View>

            {activeEntry && (
              <View style={[styles.card, { backgroundColor: palette.card, borderColor: palette.border }]}>
                <View style={styles.rowBetween}>
                  <Text style={[styles.sectionTitle, { color: palette.text }]}>Break Management</Text>
                  <Text style={{ color: palette.muted, fontSize: 13 }}>
                    Taken: {completedBreakMin}m
                  </Text>
                </View>

                {runningBreak && (
                  <Text style={[styles.breakTimer, { color: palette.warning }]}>
                    Active Break: {formatElapsed(breakElapsedMs)}
                  </Text>
                )}

                <Pressable
                  accessibilityRole="button"
                  onPress={() => void (runningBreak ? handleEndBreak() : handleStartBreak())}
                  disabled={busyAction}
                  style={[
                    styles.secondaryBtn,
                    {
                      borderColor: runningBreak ? palette.warning : palette.primary,
                      opacity: busyAction ? 0.6 : 1,
                    },
                  ]}
                >
                  <Text
                    style={{
                      color: runningBreak ? palette.warning : palette.primary,
                      fontWeight: '700',
                      fontSize: 15,
                    }}
                  >
                    {runningBreak ? 'End Break' : 'Start Break'}
                  </Text>
                </Pressable>

                {primaryRule && (
                  <Text style={{ color: palette.muted, fontSize: 12 }}>
                    Policy: {primaryRule.required_break_minutes}m break required after{' '}
                    {Math.round(primaryRule.min_work_minutes / 60)}h of work.
                  </Text>
                )}

                {needsBreakWarning && (
                  <View style={[styles.banner, { borderColor: palette.warning }]}>
                    <Text style={{ color: palette.warning, fontSize: 12, fontWeight: '600' }}>
                      Break compliance warning: please take your required {primaryRule.required_break_minutes}m break.
                    </Text>
                  </View>
                )}
              </View>
            )}

            <View style={[styles.card, { backgroundColor: palette.card, borderColor: palette.border }]}>
              <Text style={[styles.sectionTitle, { color: palette.text }]}>Today&apos;s Shift & Comparison</Text>
              {todayShift ? (
                <View style={styles.comparisonRow}>
                  <View style={styles.compBox}>
                    <Text style={{ color: palette.muted, fontSize: 12 }}>Planned</Text>
                    <Text style={{ color: palette.text, fontSize: 16, fontWeight: '700' }}>
                      {formatTime(todayShift.planned_start)} – {formatTime(todayShift.planned_end)}
                    </Text>
                    <Text style={{ color: palette.muted, fontSize: 12 }}>
                      {(plannedMinutes / 60).toFixed(1)}h • {todayShift.location}
                    </Text>
                  </View>
                  <View style={styles.compBox}>
                    <Text style={{ color: palette.muted, fontSize: 12 }}>Actual Net</Text>
                    <Text style={{ color: palette.text, fontSize: 16, fontWeight: '700' }}>
                      {(actualNetMinutes / 60).toFixed(2)}h
                    </Text>
                    <Text style={{ color: palette.muted, fontSize: 12 }}>
                      Breaks: {completedBreakMin}m
                    </Text>
                  </View>
                </View>
              ) : (
                <Text style={{ color: palette.muted, fontSize: 13 }}>
                  No scheduled shift today. Clock-ins are recorded as unscheduled attendance.
                </Text>
              )}
            </View>
          </>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1 },
  container: { padding: 20, gap: 16 },
  headerRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 12, flexWrap: 'wrap' },
  headerText: { gap: 3 },
  title: { fontSize: 30, fontWeight: '800', letterSpacing: -0.8 },
  dateText: { fontSize: 13, fontWeight: '500' },
  clockText: { fontSize: 16, fontWeight: '600', fontVariant: ['tabular-nums'] },
  statusPill: { borderRadius: 999, paddingHorizontal: 12, paddingVertical: 6 },
  card: { borderRadius: 16, borderWidth: 1, padding: 18, gap: 12 },
  timerCard: { backgroundColor: '#151938', borderColor: '#313866', borderRadius: 24, padding: 22 },
  cardLabel: { color: '#CDD2F3', fontSize: 14, fontWeight: '600', textAlign: 'center' },
  timerDigits: { color: '#FFFFFF', fontSize: 52, fontWeight: '800', textAlign: 'center', fontVariant: ['tabular-nums'] },
  mainCta: { borderRadius: 14, paddingVertical: 18, alignItems: 'center' },
  mainCtaText: { color: '#FFFFFF', fontSize: 18, fontWeight: '800' },
  rowBetween: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 },
  sectionTitle: { fontSize: 16, fontWeight: '700' },
  breakTimer: { fontSize: 22, fontWeight: '700', textAlign: 'center' },
  secondaryBtn: { borderRadius: 12, borderWidth: 1.5, paddingVertical: 14, alignItems: 'center' },
  comparisonRow: { flexDirection: 'row', gap: 12 },
  compBox: { flex: 1, gap: 4 },
  banner: { borderWidth: 1, borderRadius: 10, padding: 10 },
});
