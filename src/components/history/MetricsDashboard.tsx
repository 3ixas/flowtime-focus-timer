'use client';

import { useState, useMemo } from 'react';
import { Clock, Flame, Trophy, Hourglass, Award } from 'lucide-react';
import { MetricCard } from './MetricCard';
import {
  formatDurationShort,
  getMonthlyData,
  getAllTimeData,
} from '@/lib/stats';
import { TimeRangeToggle, type TimeRange } from '../analytics/TimeRangeToggle';
import { FocusChart } from '../analytics/FocusChart';
import type { CompletedSession, WeeklyDataPoint, ChartDataPoint } from '@/types';

interface MetricsDashboardProps {
  /** All completed sessions (needed for time range calculations) */
  sessions: CompletedSession[];
  /** Total focus time for today in seconds */
  todaysFocusTime: number;
  /** Current daily streak (consecutive days) */
  dailyStreak: number;
  /** Weekly focus data (Mon-Sun) - used when time range is 'week' */
  weeklyData: WeeklyDataPoint[];
  // Personal Records
  /** Longest single session ever (in seconds) */
  longestSession: number;
  /** Total focus time across all sessions (in seconds) */
  totalFocusTime: number;
  /** Best (highest) daily streak ever achieved */
  bestStreak: number;
}

/**
 * Format total hours with one decimal place
 * @param seconds - Duration in seconds
 * @returns Formatted string like "12.5h" or "0h"
 */
function formatTotalHours(seconds: number): string {
  const hours = seconds / 3600;
  if (hours < 0.1) return '0h';
  if (hours < 10) return `${hours.toFixed(1)}h`;
  return `${Math.round(hours)}h`;
}

/**
 * Convert WeeklyDataPoint to ChartDataPoint
 */
function weeklyToChartData(weeklyData: WeeklyDataPoint[]): ChartDataPoint[] {
  return weeklyData.map((point) => ({
    label: point.day,
    duration: point.duration,
    date: point.date,
  }));
}

/**
 * Dashboard section displaying key metrics and focus chart
 */
export function MetricsDashboard({
  sessions,
  todaysFocusTime,
  dailyStreak,
  weeklyData,
  longestSession,
  totalFocusTime,
  bestStreak,
}: MetricsDashboardProps) {
  const [timeRange, setTimeRange] = useState<TimeRange>('week');

  const todayDisplay = formatDurationShort(todaysFocusTime) || '0m';
  const streakDisplay = dailyStreak.toString();

  // Personal Records formatting
  const longestDisplay = formatDurationShort(longestSession) || '0m';
  const totalDisplay = formatTotalHours(totalFocusTime);
  const bestStreakDisplay = bestStreak.toString();

  // Compute chart data based on selected time range
  const chartData = useMemo((): ChartDataPoint[] => {
    switch (timeRange) {
      case 'week':
        return weeklyToChartData(weeklyData);
      case 'month':
        return getMonthlyData(sessions);
      case 'all':
        return getAllTimeData(sessions);
      default:
        return weeklyToChartData(weeklyData);
    }
  }, [timeRange, weeklyData, sessions]);

  return (
    <div className="space-y-4 animate-in fade-in slide-in-from-bottom-4 duration-500 motion-reduce:animate-none">
      {/* Current stats row */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <MetricCard
          icon={Clock}
          label="Today's Focus"
          value={todayDisplay}
          subtitle={todaysFocusTime > 0 ? 'Keep it up!' : 'Start a session to begin'}
        />
        <MetricCard
          icon={Flame}
          label="Daily Streak"
          value={streakDisplay}
          subtitle={dailyStreak === 1 ? 'day' : 'days'}
        />
      </div>

      {/* Personal Records row */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <MetricCard
          icon={Trophy}
          label="Longest Session"
          value={longestDisplay}
          subtitle="personal best"
        />
        <MetricCard
          icon={Hourglass}
          label="Total Focus"
          value={totalDisplay}
          subtitle="all time"
        />
        <MetricCard
          icon={Award}
          label="Best Streak"
          value={bestStreakDisplay}
          subtitle={bestStreak === 1 ? 'day' : 'days'}
        />
      </div>

      {/* Time range toggle + chart */}
      <div className="space-y-3">
        <div className="flex justify-end">
          <TimeRangeToggle value={timeRange} onChange={setTimeRange} />
        </div>
        <FocusChart data={chartData} timeRange={timeRange} />
      </div>
    </div>
  );
}
