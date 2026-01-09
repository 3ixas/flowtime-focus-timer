import type { CompletedSession, WeeklyDataPoint, ChartDataPoint } from '@/types';

// ============================================================
// Personal Records Stats
// ============================================================

/**
 * Find the longest single session ever recorded
 * @param sessions - Array of completed sessions
 * @returns Duration in seconds of the longest session (0 if no sessions)
 */
export function calculateLongestSession(sessions: CompletedSession[]): number {
  if (sessions.length === 0) return 0;
  return Math.max(...sessions.map((s) => s.duration));
}

/**
 * Calculate total focus time across all sessions
 * @param sessions - Array of completed sessions
 * @returns Total duration in seconds
 */
export function calculateTotalFocusTime(sessions: CompletedSession[]): number {
  return sessions.reduce((sum, s) => sum + s.duration, 0);
}

/**
 * Calculate the best (highest) daily streak ever achieved
 *
 * This differs from calculateDailyStreak which only returns the CURRENT streak.
 * This function scans all historical data to find the maximum consecutive days.
 *
 * @param sessions - Array of completed sessions
 * @returns Highest streak ever achieved (in days)
 */
export function calculateBestStreak(sessions: CompletedSession[]): number {
  if (sessions.length === 0) return 0;

  // Get unique dates sorted ascending (oldest first)
  const uniqueDates = Array.from(
    new Set(sessions.map((s) => new Date(s.timestamp).toDateString()))
  )
    .map((dateStr) => new Date(dateStr))
    .sort((a, b) => a.getTime() - b.getTime());

  if (uniqueDates.length === 0) return 0;
  if (uniqueDates.length === 1) return 1;

  let maxStreak = 1;
  let currentStreak = 1;

  for (let i = 1; i < uniqueDates.length; i++) {
    const prevDate = uniqueDates[i - 1];
    const currDate = uniqueDates[i];
    const diffMs = currDate.getTime() - prevDate.getTime();
    const diffDays = Math.round(diffMs / (24 * 60 * 60 * 1000));

    if (diffDays === 1) {
      currentStreak++;
      maxStreak = Math.max(maxStreak, currentStreak);
    } else {
      currentStreak = 1;
    }
  }

  return maxStreak;
}

// ============================================================
// Current Stats
// ============================================================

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

// ============================================================
// Time Range Data
// ============================================================

/**
 * Get monthly focus data for the last 30 days
 * @param sessions - Array of completed sessions
 * @returns Array of 30 data points (one per day)
 */
export function getMonthlyData(sessions: CompletedSession[]): ChartDataPoint[] {
  const today = new Date();
  today.setHours(0, 0, 0, 0);

  // Create 30 days of buckets (today at index 29, 29 days ago at index 0)
  const monthData: ChartDataPoint[] = [];
  for (let i = 29; i >= 0; i--) {
    const date = new Date(today);
    date.setDate(date.getDate() - i);
    monthData.push({
      label: date.getDate().toString(), // Just the day number: "1", "15", etc.
      duration: 0,
      date,
    });
  }

  // Sum durations for each day
  sessions.forEach((session) => {
    const sessionDate = new Date(session.timestamp);
    sessionDate.setHours(0, 0, 0, 0);

    const dayIndex = monthData.findIndex(
      (d) => d.date.toDateString() === sessionDate.toDateString()
    );

    if (dayIndex !== -1) {
      monthData[dayIndex].duration += session.duration;
    }
  });

  return monthData;
}

/**
 * Get yearly focus data grouped by month
 * Shows the last 12 months of data
 * @param sessions - Array of completed sessions
 * @returns Array of 12 data points (one per month)
 */
export function getYearlyData(sessions: CompletedSession[]): ChartDataPoint[] {
  const today = new Date();

  // Create 12 months of buckets (current month at index 11, 11 months ago at index 0)
  const monthlyData: ChartDataPoint[] = [];
  for (let i = 11; i >= 0; i--) {
    const monthDate = new Date(today.getFullYear(), today.getMonth() - i, 1);

    // Format label as "Jan", "Feb", etc.
    const label = monthDate.toLocaleDateString('en-US', { month: 'short' });

    monthlyData.push({
      label,
      duration: 0,
      date: monthDate,
    });
  }

  // Sum durations for each month
  sessions.forEach((session) => {
    const sessionDate = new Date(session.timestamp);
    const sessionMonth = sessionDate.getMonth();
    const sessionYear = sessionDate.getFullYear();

    const monthIndex = monthlyData.findIndex((m) => {
      return (
        m.date.getMonth() === sessionMonth && m.date.getFullYear() === sessionYear
      );
    });

    if (monthIndex !== -1) {
      monthlyData[monthIndex].duration += session.duration;
    }
  });

  return monthlyData;
}

// ============================================================
// Heatmap Data
// ============================================================

/**
 * Data point for the focus heatmap calendar
 */
export interface HeatmapDataPoint {
  /** The date for this cell */
  date: Date;
  /** Total focus duration in seconds */
  duration: number;
  /** Intensity level (0-4) for coloring */
  intensity: 0 | 1 | 2 | 3 | 4;
}

/**
 * Get heatmap data for the last 52 weeks (1 year)
 *
 * Returns a 2D structure: array of weeks, each containing 7 days.
 * Intensity is calculated using quartiles of non-zero values.
 *
 * @param sessions - Array of completed sessions
 * @returns Object with weeks array and metadata
 */
export function getHeatmapData(sessions: CompletedSession[]): {
  weeks: HeatmapDataPoint[][];
  maxDuration: number;
} {
  const today = new Date();
  today.setHours(0, 0, 0, 0);

  // Find the Sunday that starts the week containing today
  const dayOfWeek = today.getDay(); // 0 = Sunday
  const endDate = new Date(today);
  endDate.setDate(endDate.getDate() + (6 - dayOfWeek)); // Move to Saturday

  // Go back 52 weeks (364 days) from the end date
  const startDate = new Date(endDate);
  startDate.setDate(startDate.getDate() - 363); // 52 weeks = 364 days

  // Create a map of date -> duration for quick lookup
  const durationByDate = new Map<string, number>();
  sessions.forEach((session) => {
    const sessionDate = new Date(session.timestamp);
    sessionDate.setHours(0, 0, 0, 0);
    // Use local date string to avoid timezone issues (en-CA gives YYYY-MM-DD format)
    const dateKey = sessionDate.toLocaleDateString('en-CA');
    durationByDate.set(
      dateKey,
      (durationByDate.get(dateKey) || 0) + session.duration
    );
  });

  // Collect all non-zero durations to calculate quartiles
  const nonZeroDurations: number[] = [];
  durationByDate.forEach((duration) => {
    if (duration > 0) nonZeroDurations.push(duration);
  });
  nonZeroDurations.sort((a, b) => a - b);

  // Calculate quartile thresholds
  const q1 = nonZeroDurations[Math.floor(nonZeroDurations.length * 0.25)] || 0;
  const q2 = nonZeroDurations[Math.floor(nonZeroDurations.length * 0.5)] || 0;
  const q3 = nonZeroDurations[Math.floor(nonZeroDurations.length * 0.75)] || 0;
  const maxDuration = nonZeroDurations[nonZeroDurations.length - 1] || 0;

  // Helper to calculate intensity level
  function getIntensity(duration: number): 0 | 1 | 2 | 3 | 4 {
    if (duration === 0) return 0;
    if (duration <= q1) return 1;
    if (duration <= q2) return 2;
    if (duration <= q3) return 3;
    return 4;
  }

  // Build weeks array (52 weeks, 7 days each)
  const weeks: HeatmapDataPoint[][] = [];
  const currentDate = new Date(startDate);

  for (let week = 0; week < 52; week++) {
    const weekData: HeatmapDataPoint[] = [];
    for (let day = 0; day < 7; day++) {
      const dateKey = currentDate.toLocaleDateString('en-CA');
      const duration = durationByDate.get(dateKey) || 0;

      weekData.push({
        date: new Date(currentDate),
        duration,
        intensity: getIntensity(duration),
      });

      currentDate.setDate(currentDate.getDate() + 1);
    }
    weeks.push(weekData);
  }

  return { weeks, maxDuration };
}

// ============================================================
// Formatting Helpers
// ============================================================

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
