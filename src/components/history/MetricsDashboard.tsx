'use client';

import { Clock, Flame } from 'lucide-react';
import { MetricCard } from './MetricCard';
import { WeeklyChart } from './WeeklyChart';
import { formatDurationShort } from '@/lib/stats';
import type { WeeklyDataPoint } from '@/types';

interface MetricsDashboardProps {
  /** Total focus time for today in seconds */
  todaysFocusTime: number;
  /** Current daily streak (consecutive days) */
  dailyStreak: number;
  /** Weekly focus data (Mon-Sun) */
  weeklyData: WeeklyDataPoint[];
}

/**
 * Dashboard section displaying key metrics and weekly chart
 */
export function MetricsDashboard({
  todaysFocusTime,
  dailyStreak,
  weeklyData,
}: MetricsDashboardProps) {
  const todayDisplay = formatDurationShort(todaysFocusTime) || '0m';
  const streakDisplay = dailyStreak.toString();

  return (
    <div className="space-y-4 animate-in fade-in slide-in-from-bottom-4 duration-500 motion-reduce:animate-none">
      {/* Metric cards row */}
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

      {/* Weekly chart */}
      <WeeklyChart data={weeklyData} />
    </div>
  );
}
