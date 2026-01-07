'use client';

import { useSessionHistory } from '@/hooks/useSessionHistory';
import { MetricsDashboard } from './MetricsDashboard';
import { SessionList } from './SessionList';
import { EmptyState } from './EmptyState';

/**
 * Main content component for the history page
 * Client component that uses the useSessionHistory hook
 */
export function HistoryPageContent() {
  const { sessions, isLoading, todaysFocusTime, dailyStreak, weeklyData } =
    useSessionHistory();

  // Loading state
  if (isLoading) {
    return (
      <div className="flex items-center justify-center py-20">
        <div className="text-foreground-muted">Loading...</div>
      </div>
    );
  }

  // Empty state
  if (sessions.length === 0) {
    return <EmptyState />;
  }

  // Main content
  return (
    <div className="space-y-8">
      <MetricsDashboard
        todaysFocusTime={todaysFocusTime}
        dailyStreak={dailyStreak}
        weeklyData={weeklyData}
      />
      <SessionList sessions={sessions} />
    </div>
  );
}
