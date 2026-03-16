'use client';

import { useState, useMemo } from 'react';
import {
  formatDurationShort,
  getMonthlyData,
  getYearlyData,
} from '@/lib/stats';
import { TimeRangeToggle, type TimeRange } from '../analytics/TimeRangeToggle';
import { FocusChart } from '../analytics/FocusChart';
import type { CompletedSession, WeeklyDataPoint, ChartDataPoint } from '@/types';

interface MetricsDashboardProps {
  sessions: CompletedSession[];
  todaysFocusTime: number;
  dailyStreak: number;
  weeklyData: WeeklyDataPoint[];
  longestSession: number;
  totalFocusTime: number;
  bestStreak: number;
}

function formatTotalHours(seconds: number): string {
  const hours = seconds / 3600;
  if (hours < 0.1) return '0h';
  if (hours < 10) return `${hours.toFixed(1)}h`;
  return `${Math.round(hours)}h`;
}

function weeklyToChartData(weeklyData: WeeklyDataPoint[]): ChartDataPoint[] {
  return weeklyData.map((point) => ({
    label: point.day,
    duration: point.duration,
    date: point.date,
  }));
}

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
  const longestDisplay = formatDurationShort(longestSession) || '0m';
  const totalDisplay = formatTotalHours(totalFocusTime);
  const bestStreakDisplay = bestStreak.toString();

  const chartData = useMemo((): ChartDataPoint[] => {
    switch (timeRange) {
      case 'week':
        return weeklyToChartData(weeklyData);
      case 'month':
        return getMonthlyData(sessions);
      case 'year':
        return getYearlyData(sessions);
      default:
        return weeklyToChartData(weeklyData);
    }
  }, [timeRange, weeklyData, sessions]);

  return (
    <div className="space-y-4 animate-in fade-in slide-in-from-bottom-4 duration-500 motion-reduce:animate-none">

      {/* Tier 1: Two spotlight stats */}
      <div className="bg-gradient-to-b from-[rgba(240,228,208,0.08)] to-[rgba(240,228,208,0.02)] border border-foreground/[0.06] rounded-2xl shadow-card overflow-hidden">
        <div className="grid grid-cols-2">
          <div className="p-6 sm:p-8">
            <p className="text-xs text-foreground-muted uppercase tracking-wider mb-3">Today&apos;s Focus</p>
            <p className="text-4xl sm:text-5xl font-semibold tabular-nums text-foreground">{todayDisplay}</p>
            <p className="text-sm text-foreground-muted mt-2">
              {todaysFocusTime > 0 ? 'Keep it up!' : 'Start a session to begin'}
            </p>
          </div>
          <div className="p-6 sm:p-8 border-l border-foreground/[0.06]">
            <p className="text-xs text-foreground-muted uppercase tracking-wider mb-3">Daily Streak</p>
            <p className="text-4xl sm:text-5xl font-semibold tabular-nums text-foreground">{streakDisplay}</p>
            <p className="text-sm text-foreground-muted mt-2">
              {dailyStreak === 1 ? 'day' : 'days'}
            </p>
          </div>
        </div>
      </div>

      {/* Tier 2: Three compact supporting stats */}
      <div className="bg-gradient-to-b from-[rgba(240,228,208,0.08)] to-[rgba(240,228,208,0.02)] border border-foreground/[0.06] rounded-2xl shadow-card overflow-hidden">
        <div className="grid grid-cols-3">
          <div className="p-4 sm:p-5">
            <p className="text-xs text-foreground-muted uppercase tracking-wider mb-2">Longest</p>
            <p className="text-xl font-medium tabular-nums text-foreground">{longestDisplay}</p>
          </div>
          <div className="p-4 sm:p-5 border-l border-foreground/[0.06]">
            <p className="text-xs text-foreground-muted uppercase tracking-wider mb-2">Total Focus</p>
            <p className="text-xl font-medium tabular-nums text-foreground">{totalDisplay}</p>
          </div>
          <div className="p-4 sm:p-5 border-l border-foreground/[0.06]">
            <p className="text-xs text-foreground-muted uppercase tracking-wider mb-2">Best Streak</p>
            <p className="text-xl font-medium tabular-nums text-foreground">{bestStreakDisplay}</p>
          </div>
        </div>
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
