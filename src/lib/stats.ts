import type { CompletedSession, WeeklyDataPoint } from '@/types';

/**
 * Calculate total focus time for today
 * @param sessions - Array of completed sessions
 * @returns Total duration in seconds
 */
export function calculateTodaysFocusTime(sessions: CompletedSession[]): number {
  const today = new Date().toDateString();
  return sessions
    .filter((s) => new Date(s.timestamp).toDateString() === today)
    .reduce((sum, s) => sum + s.duration, 0);
}

/**
 * Calculate the current daily streak
 * A streak counts consecutive calendar days with at least one session.
 * The streak resets if there's no session today AND no session yesterday.
 *
 * @param sessions - Array of completed sessions (assumed sorted by timestamp desc)
 * @returns Number of consecutive days
 */
export function calculateDailyStreak(sessions: CompletedSession[]): number {
  if (sessions.length === 0) return 0;

  // Get unique dates as strings, sorted descending (most recent first)
  const uniqueDates = Array.from(
    new Set(sessions.map((s) => new Date(s.timestamp).toDateString()))
  ).sort((a, b) => new Date(b).getTime() - new Date(a).getTime());

  const today = new Date();
  const yesterday = new Date(today.getTime() - 24 * 60 * 60 * 1000);
  const todayStr = today.toDateString();
  const yesterdayStr = yesterday.toDateString();

  // Must have session today or yesterday to have an active streak
  const mostRecentDate = uniqueDates[0];
  if (mostRecentDate !== todayStr && mostRecentDate !== yesterdayStr) {
    return 0;
  }

  // Count consecutive days
  let streak = 1;
  for (let i = 1; i < uniqueDates.length; i++) {
    const prevDate = new Date(uniqueDates[i - 1]);
    const currDate = new Date(uniqueDates[i]);
    const diffMs = prevDate.getTime() - currDate.getTime();
    const diffDays = Math.round(diffMs / (24 * 60 * 60 * 1000));

    if (diffDays === 1) {
      streak++;
    } else {
      break;
    }
  }

  return streak;
}

/**
 * Get the start of the current week (Monday at 00:00:00)
 */
function getStartOfWeek(date: Date): Date {
  const d = new Date(date);
  const day = d.getDay();
  // Adjust so Monday = 0, Sunday = 6
  const diff = day === 0 ? -6 : 1 - day;
  d.setDate(d.getDate() + diff);
  d.setHours(0, 0, 0, 0);
  return d;
}

/**
 * Get weekly focus data for Mon-Sun of the current week
 * @param sessions - Array of completed sessions
 * @returns Array of 7 data points (Mon-Sun)
 */
export function getWeeklyData(sessions: CompletedSession[]): WeeklyDataPoint[] {
  const dayLabels = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
  const startOfWeek = getStartOfWeek(new Date());

  // Initialize buckets for each day
  const weekData: WeeklyDataPoint[] = dayLabels.map((day, index) => {
    const date = new Date(startOfWeek);
    date.setDate(date.getDate() + index);
    return { day, duration: 0, date };
  });

  // Sum durations for sessions in this week
  sessions.forEach((session) => {
    const sessionDate = new Date(session.timestamp);
    const sessionDateStr = sessionDate.toDateString();

    // Find matching day in weekData
    const dayIndex = weekData.findIndex(
      (d) => d.date.toDateString() === sessionDateStr
    );

    if (dayIndex !== -1) {
      weekData[dayIndex].duration += session.duration;
    }
  });

  return weekData;
}

/**
 * Format duration in seconds to a short readable format
 * @param seconds - Duration in seconds
 * @returns Formatted string like "2h 15m", "45m", or "0m"
 */
export function formatDurationShort(seconds: number): string {
  if (seconds < 60) return '0m';

  const hours = Math.floor(seconds / 3600);
  const minutes = Math.floor((seconds % 3600) / 60);

  if (hours > 0 && minutes > 0) {
    return `${hours}h ${minutes}m`;
  } else if (hours > 0) {
    return `${hours}h`;
  } else {
    return `${minutes}m`;
  }
}

/**
 * Format an ISO timestamp to a relative date string
 * @param isoString - ISO 8601 timestamp
 * @returns Formatted string like "Today, 2:30 PM", "Yesterday, 10:15 AM", or "Dec 15, 3:45 PM"
 */
export function formatRelativeDate(isoString: string): string {
  const date = new Date(isoString);
  const today = new Date();
  const yesterday = new Date(today.getTime() - 24 * 60 * 60 * 1000);

  const timeStr = date.toLocaleTimeString('en-US', {
    hour: 'numeric',
    minute: '2-digit',
    hour12: true,
  });

  if (date.toDateString() === today.toDateString()) {
    return `Today, ${timeStr}`;
  } else if (date.toDateString() === yesterday.toDateString()) {
    return `Yesterday, ${timeStr}`;
  } else {
    const dateStr = date.toLocaleDateString('en-US', {
      month: 'short',
      day: 'numeric',
    });
    return `${dateStr}, ${timeStr}`;
  }
}

/**
 * Format duration in seconds to a long readable format
 * @param seconds - Duration in seconds
 * @returns Formatted string like "2 hours 15 minutes", "45 minutes", or "less than a minute"
 */
export function formatDurationLong(seconds: number): string {
  const hours = Math.floor(seconds / 3600);
  const minutes = Math.floor((seconds % 3600) / 60);

  if (hours > 0 && minutes > 0) {
    return `${hours} hour${hours !== 1 ? 's' : ''} ${minutes} minute${minutes !== 1 ? 's' : ''}`;
  } else if (hours > 0) {
    return `${hours} hour${hours !== 1 ? 's' : ''}`;
  } else if (minutes > 0) {
    return `${minutes} minute${minutes !== 1 ? 's' : ''}`;
  } else {
    return 'less than a minute';
  }
}
