'use client';

import { useState, useEffect, useMemo } from 'react';
import { getSessionHistory } from '@/lib/storage';
import {
  calculateTodaysFocusTime,
  calculateDailyStreak,
  getWeeklyData,
  calculateLongestSession,
  calculateTotalFocusTime,
  calculateBestStreak,
  getHeatmapData,
  type HeatmapDataPoint,
} from '@/lib/stats';
import type { CompletedSession, WeeklyDataPoint } from '@/types';

interface UseSessionHistoryReturn {
  /** All completed sessions from history */
  sessions: CompletedSession[];
  /** Whether the hook is still loading data from localStorage */
  isLoading: boolean;
  /** Total focus time for today in seconds */
  todaysFocusTime: number;
  /** Current daily streak (consecutive days with sessions) */
  dailyStreak: number;
  /** Focus time data for each day of the current week (Mon-Sun) */
  weeklyData: WeeklyDataPoint[];
  // Personal Records
  /** Longest single session ever (in seconds) */
  longestSession: number;
  /** Total focus time across all sessions (in seconds) */
  totalFocusTime: number;
  /** Best (highest) daily streak ever achieved */
  bestStreak: number;
  // Heatmap
  /** Heatmap data - 52 weeks of daily focus activity */
  heatmapWeeks: HeatmapDataPoint[][];
}

/**
 * Hook for loading and computing session history statistics
 *
 * Loads session history from localStorage on mount and computes
 * derived statistics like today's focus time, daily streak, and
 * weekly chart data. All calculations are memoized for performance.
 */
export function useSessionHistory(): UseSessionHistoryReturn {
  const [sessions, setSessions] = useState<CompletedSession[]>([]);
  const [isLoading, setIsLoading] = useState(true);

  // Load sessions from localStorage on mount
  useEffect(() => {
    const history = getSessionHistory();
    setSessions(history);
    setIsLoading(false);
  }, []);

  // Memoize calculated stats to avoid recalculating on every render
  const todaysFocusTime = useMemo(
    () => calculateTodaysFocusTime(sessions),
    [sessions]
  );

  const dailyStreak = useMemo(
    () => calculateDailyStreak(sessions),
    [sessions]
  );

  const weeklyData = useMemo(() => getWeeklyData(sessions), [sessions]);

  // Personal Records - memoized
  const longestSession = useMemo(
    () => calculateLongestSession(sessions),
    [sessions]
  );

  const totalFocusTime = useMemo(
    () => calculateTotalFocusTime(sessions),
    [sessions]
  );

  const bestStreak = useMemo(
    () => calculateBestStreak(sessions),
    [sessions]
  );

  // Heatmap data - memoized
  const heatmapWeeks = useMemo(
    () => getHeatmapData(sessions).weeks,
    [sessions]
  );

  return {
    sessions,
    isLoading,
    todaysFocusTime,
    dailyStreak,
    weeklyData,
    // Personal Records
    longestSession,
    totalFocusTime,
    bestStreak,
    // Heatmap
    heatmapWeeks,
  };
}
