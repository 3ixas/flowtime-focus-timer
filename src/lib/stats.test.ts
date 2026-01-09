import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import {
  calculateLongestSession,
  calculateTotalFocusTime,
  calculateBestStreak,
  formatDurationShort,
  formatDurationLong,
  formatRelativeDate,
  calculateTodaysFocusTime,
  calculateDailyStreak,
  getWeeklyData,
  getMonthlyData,
  getYearlyData,
  getHeatmapData,
} from './stats';
import type { CompletedSession } from '@/types';

// Helper to create a session with a specific duration and date
function createSession(
  duration: number,
  daysAgo: number = 0,
  id: string = `session-${Math.random()}`
): CompletedSession {
  const date = new Date();
  date.setDate(date.getDate() - daysAgo);
  date.setHours(12, 0, 0, 0); // Normalize to noon to avoid timezone issues

  return {
    id,
    taskName: 'Test Task',
    duration,
    breakDuration: Math.ceil(duration / 5),
    timestamp: date.toISOString(),
    tagIds: [],
  };
}

describe('calculateLongestSession', () => {
  it('should return 0 for empty sessions array', () => {
    expect(calculateLongestSession([])).toBe(0);
  });

  it('should return the duration when there is only one session', () => {
    const sessions = [createSession(1800)]; // 30 minutes
    expect(calculateLongestSession(sessions)).toBe(1800);
  });

  it('should return the longest duration from multiple sessions', () => {
    const sessions = [
      createSession(1800), // 30 min
      createSession(3600), // 60 min
      createSession(900), // 15 min
      createSession(5400), // 90 min (longest)
      createSession(2700), // 45 min
    ];
    expect(calculateLongestSession(sessions)).toBe(5400);
  });

  it('should handle sessions with equal durations', () => {
    const sessions = [
      createSession(1800),
      createSession(1800),
      createSession(1800),
    ];
    expect(calculateLongestSession(sessions)).toBe(1800);
  });

  it('should handle very short sessions', () => {
    const sessions = [
      createSession(60), // 1 min
      createSession(30), // 30 sec
      createSession(120), // 2 min
    ];
    expect(calculateLongestSession(sessions)).toBe(120);
  });

  it('should handle very long sessions', () => {
    const sessions = [
      createSession(7200), // 2 hours
      createSession(14400), // 4 hours
      createSession(28800), // 8 hours (longest)
    ];
    expect(calculateLongestSession(sessions)).toBe(28800);
  });
});

describe('calculateTotalFocusTime', () => {
  it('should return 0 for empty sessions array', () => {
    expect(calculateTotalFocusTime([])).toBe(0);
  });

  it('should return the duration when there is only one session', () => {
    const sessions = [createSession(1800)];
    expect(calculateTotalFocusTime(sessions)).toBe(1800);
  });

  it('should sum all session durations', () => {
    const sessions = [
      createSession(1800), // 30 min
      createSession(3600), // 60 min
      createSession(900), // 15 min
    ];
    // Total: 30 + 60 + 15 = 105 minutes = 6300 seconds
    expect(calculateTotalFocusTime(sessions)).toBe(6300);
  });

  it('should handle many sessions', () => {
    // 10 sessions of 30 minutes each
    const sessions = Array.from({ length: 10 }, () => createSession(1800));
    expect(calculateTotalFocusTime(sessions)).toBe(18000); // 5 hours
  });

  it('should handle mixed short and long sessions', () => {
    const sessions = [
      createSession(60), // 1 min
      createSession(7200), // 2 hours
      createSession(300), // 5 min
    ];
    expect(calculateTotalFocusTime(sessions)).toBe(7560);
  });
});

describe('calculateBestStreak', () => {
  it('should return 0 for empty sessions array', () => {
    expect(calculateBestStreak([])).toBe(0);
  });

  it('should return 1 for a single session', () => {
    const sessions = [createSession(1800, 0)];
    expect(calculateBestStreak(sessions)).toBe(1);
  });

  it('should return 1 for sessions on the same day', () => {
    const sessions = [
      createSession(1800, 0),
      createSession(900, 0),
      createSession(2700, 0),
    ];
    expect(calculateBestStreak(sessions)).toBe(1);
  });

  it('should count consecutive days correctly', () => {
    const sessions = [
      createSession(1800, 0), // today
      createSession(1800, 1), // yesterday
      createSession(1800, 2), // 2 days ago
    ];
    expect(calculateBestStreak(sessions)).toBe(3);
  });

  it('should find the best streak even if current streak is shorter', () => {
    const sessions = [
      // Current streak: 2 days (today, yesterday)
      createSession(1800, 0),
      createSession(1800, 1),
      // Gap (day 2-3 missing)
      // Historical streak: 5 days (days 4-8)
      createSession(1800, 4),
      createSession(1800, 5),
      createSession(1800, 6),
      createSession(1800, 7),
      createSession(1800, 8),
    ];
    expect(calculateBestStreak(sessions)).toBe(5);
  });

  it('should handle gaps between streaks', () => {
    const sessions = [
      createSession(1800, 0), // day 0
      // gap: day 1
      createSession(1800, 2), // day 2
      createSession(1800, 3), // day 3
      // gap: day 4
      createSession(1800, 5), // day 5
    ];
    expect(calculateBestStreak(sessions)).toBe(2); // days 2-3
  });

  it('should handle multiple sessions per day', () => {
    const sessions = [
      createSession(1800, 0),
      createSession(900, 0), // same day
      createSession(2700, 1),
      createSession(1200, 1), // same day
      createSession(1800, 2),
    ];
    expect(calculateBestStreak(sessions)).toBe(3);
  });

  it('should handle non-consecutive dates at the start', () => {
    const sessions = [
      createSession(1800, 10), // 10 days ago (isolated)
      // gap
      createSession(1800, 5), // 5 days ago
      createSession(1800, 4), // 4 days ago
      createSession(1800, 3), // 3 days ago
    ];
    expect(calculateBestStreak(sessions)).toBe(3);
  });

  it('should handle a very long streak', () => {
    // 30-day streak
    const sessions = Array.from({ length: 30 }, (_, i) =>
      createSession(1800, i)
    );
    expect(calculateBestStreak(sessions)).toBe(30);
  });

  it('should return 1 when all sessions are on non-consecutive days', () => {
    const sessions = [
      createSession(1800, 0),
      createSession(1800, 2), // skip day 1
      createSession(1800, 4), // skip day 3
      createSession(1800, 6), // skip day 5
    ];
    expect(calculateBestStreak(sessions)).toBe(1);
  });
});

// ============================================================
// Formatting Functions
// ============================================================

describe('formatDurationShort', () => {
  it('should return "0m" for 0 seconds', () => {
    expect(formatDurationShort(0)).toBe('0m');
  });

  it('should return "0m" for less than 60 seconds', () => {
    expect(formatDurationShort(30)).toBe('0m');
    expect(formatDurationShort(59)).toBe('0m');
  });

  it('should return minutes only when less than an hour', () => {
    expect(formatDurationShort(60)).toBe('1m');
    expect(formatDurationShort(300)).toBe('5m');
    expect(formatDurationShort(2700)).toBe('45m');
  });

  it('should return hours only for exact hours', () => {
    expect(formatDurationShort(3600)).toBe('1h');
    expect(formatDurationShort(7200)).toBe('2h');
    expect(formatDurationShort(14400)).toBe('4h');
  });

  it('should return hours and minutes for mixed durations', () => {
    expect(formatDurationShort(3660)).toBe('1h 1m');
    expect(formatDurationShort(5400)).toBe('1h 30m');
    expect(formatDurationShort(8100)).toBe('2h 15m');
  });

  it('should handle large values (8+ hours)', () => {
    expect(formatDurationShort(28800)).toBe('8h');
    expect(formatDurationShort(36000)).toBe('10h');
    expect(formatDurationShort(43200)).toBe('12h');
  });
});

describe('formatDurationLong', () => {
  it('should return "less than a minute" for 0 seconds', () => {
    expect(formatDurationLong(0)).toBe('less than a minute');
  });

  it('should return "less than a minute" for less than 60 seconds', () => {
    expect(formatDurationLong(30)).toBe('less than a minute');
    expect(formatDurationLong(59)).toBe('less than a minute');
  });

  it('should return singular "minute" for exactly 1 minute', () => {
    expect(formatDurationLong(60)).toBe('1 minute');
  });

  it('should return plural "minutes" for multiple minutes', () => {
    expect(formatDurationLong(120)).toBe('2 minutes');
    expect(formatDurationLong(2700)).toBe('45 minutes');
  });

  it('should return singular "hour" for exactly 1 hour', () => {
    expect(formatDurationLong(3600)).toBe('1 hour');
  });

  it('should return plural "hours" for multiple hours', () => {
    expect(formatDurationLong(7200)).toBe('2 hours');
    expect(formatDurationLong(14400)).toBe('4 hours');
  });

  it('should return combined hours and minutes', () => {
    expect(formatDurationLong(3660)).toBe('1 hour 1 minute');
    expect(formatDurationLong(3720)).toBe('1 hour 2 minutes');
    expect(formatDurationLong(7260)).toBe('2 hours 1 minute');
    expect(formatDurationLong(8100)).toBe('2 hours 15 minutes');
  });
});

// ============================================================
// Date-Relative Functions (require fake timers)
// ============================================================

describe('formatRelativeDate', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    // Set to Wednesday, Jan 15, 2025 at noon
    vi.setSystemTime(new Date('2025-01-15T12:00:00'));
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('should return "Today, X:XX PM" for today\'s date', () => {
    const todayAt2PM = new Date('2025-01-15T14:30:00').toISOString();
    expect(formatRelativeDate(todayAt2PM)).toBe('Today, 2:30 PM');
  });

  it('should return "Today, X:XX AM" for morning times', () => {
    const todayAt9AM = new Date('2025-01-15T09:15:00').toISOString();
    expect(formatRelativeDate(todayAt9AM)).toBe('Today, 9:15 AM');
  });

  it('should return "Yesterday, X:XX PM" for yesterday', () => {
    const yesterdayAt3PM = new Date('2025-01-14T15:45:00').toISOString();
    expect(formatRelativeDate(yesterdayAt3PM)).toBe('Yesterday, 3:45 PM');
  });

  it('should return "Mon D, X:XX PM" for older dates', () => {
    const lastWeek = new Date('2025-01-10T10:30:00').toISOString();
    expect(formatRelativeDate(lastWeek)).toBe('Jan 10, 10:30 AM');
  });

  it('should handle midnight edge case', () => {
    const midnight = new Date('2025-01-15T00:00:00').toISOString();
    expect(formatRelativeDate(midnight)).toBe('Today, 12:00 AM');
  });
});

describe('calculateTodaysFocusTime', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    // Set to Wednesday, Jan 15, 2025 at noon
    vi.setSystemTime(new Date('2025-01-15T12:00:00'));
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('should return 0 for empty array', () => {
    expect(calculateTodaysFocusTime([])).toBe(0);
  });

  it('should return 0 when no sessions are from today', () => {
    const sessions = [
      createSession(1800, 1), // yesterday
      createSession(3600, 2), // 2 days ago
    ];
    expect(calculateTodaysFocusTime(sessions)).toBe(0);
  });

  it('should return duration of single today session', () => {
    const sessions = [createSession(1800, 0)]; // today
    expect(calculateTodaysFocusTime(sessions)).toBe(1800);
  });

  it('should sum multiple sessions from today', () => {
    const sessions = [
      createSession(1800, 0), // 30 min today
      createSession(900, 0), // 15 min today
      createSession(2700, 0), // 45 min today
    ];
    expect(calculateTodaysFocusTime(sessions)).toBe(5400); // 90 min total
  });

  it('should ignore sessions from other days', () => {
    const sessions = [
      createSession(1800, 0), // 30 min today
      createSession(3600, 1), // 60 min yesterday (ignored)
      createSession(900, 0), // 15 min today
      createSession(7200, 5), // 2 hours from 5 days ago (ignored)
    ];
    expect(calculateTodaysFocusTime(sessions)).toBe(2700); // 45 min today
  });
});

describe('calculateDailyStreak', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    // Set to Wednesday, Jan 15, 2025 at noon
    vi.setSystemTime(new Date('2025-01-15T12:00:00'));
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('should return 0 for empty array', () => {
    expect(calculateDailyStreak([])).toBe(0);
  });

  it('should return 0 when most recent session is more than 1 day old', () => {
    const sessions = [
      createSession(1800, 2), // 2 days ago
      createSession(1800, 3), // 3 days ago
    ];
    expect(calculateDailyStreak(sessions)).toBe(0);
  });

  it('should return 1 for session only today', () => {
    const sessions = [createSession(1800, 0)];
    expect(calculateDailyStreak(sessions)).toBe(1);
  });

  it('should return 1 for session only yesterday', () => {
    const sessions = [createSession(1800, 1)];
    expect(calculateDailyStreak(sessions)).toBe(1);
  });

  it('should count consecutive days starting from today', () => {
    const sessions = [
      createSession(1800, 0), // today
      createSession(1800, 1), // yesterday
      createSession(1800, 2), // 2 days ago
      createSession(1800, 3), // 3 days ago
    ];
    expect(calculateDailyStreak(sessions)).toBe(4);
  });

  it('should count consecutive days starting from yesterday', () => {
    // No session today, but yesterday + 2 days before
    const sessions = [
      createSession(1800, 1), // yesterday
      createSession(1800, 2), // 2 days ago
      createSession(1800, 3), // 3 days ago
    ];
    expect(calculateDailyStreak(sessions)).toBe(3);
  });

  it('should break streak on gap day', () => {
    const sessions = [
      createSession(1800, 0), // today
      createSession(1800, 1), // yesterday
      // day 2 is missing (gap)
      createSession(1800, 3), // 3 days ago
      createSession(1800, 4), // 4 days ago
    ];
    expect(calculateDailyStreak(sessions)).toBe(2); // today + yesterday
  });

  it('should handle multiple sessions per day', () => {
    const sessions = [
      createSession(1800, 0), // today session 1
      createSession(900, 0), // today session 2
      createSession(1800, 1), // yesterday session 1
      createSession(600, 1), // yesterday session 2
      createSession(1800, 2), // 2 days ago
    ];
    expect(calculateDailyStreak(sessions)).toBe(3);
  });
});

// ============================================================
// Chart Data Generators
// ============================================================

describe('getWeeklyData', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    // Set to Wednesday, Jan 15, 2025 at noon
    // Week starts Monday Jan 13, ends Sunday Jan 19
    vi.setSystemTime(new Date('2025-01-15T12:00:00'));
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('should return 7 data points for Mon-Sun', () => {
    const result = getWeeklyData([]);
    expect(result).toHaveLength(7);
  });

  it('should have correct day labels', () => {
    const result = getWeeklyData([]);
    const labels = result.map((d) => d.day);
    expect(labels).toEqual(['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']);
  });

  it('should return all zeros when no sessions', () => {
    const result = getWeeklyData([]);
    const durations = result.map((d) => d.duration);
    expect(durations).toEqual([0, 0, 0, 0, 0, 0, 0]);
  });

  it('should place today\'s sessions in correct day bucket', () => {
    // Today is Wednesday = index 2
    const sessions = [createSession(1800, 0)];
    const result = getWeeklyData(sessions);
    expect(result[2].duration).toBe(1800); // Wednesday
    expect(result[0].duration).toBe(0); // Monday
    expect(result[1].duration).toBe(0); // Tuesday
  });

  it('should sum multiple sessions on same day', () => {
    const sessions = [
      createSession(1800, 0), // 30 min today
      createSession(900, 0), // 15 min today
    ];
    const result = getWeeklyData(sessions);
    expect(result[2].duration).toBe(2700); // Wednesday: 45 min total
  });

  it('should ignore sessions from other weeks', () => {
    const sessions = [
      createSession(1800, 0), // today (this week)
      createSession(3600, 10), // 10 days ago (previous week)
    ];
    const result = getWeeklyData(sessions);
    const totalDuration = result.reduce((sum, d) => sum + d.duration, 0);
    expect(totalDuration).toBe(1800); // Only today's session
  });
});

describe('getMonthlyData', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    // Set to Wednesday, Jan 15, 2025 at noon
    vi.setSystemTime(new Date('2025-01-15T12:00:00'));
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('should return 30 data points', () => {
    const result = getMonthlyData([]);
    expect(result).toHaveLength(30);
  });

  it('should have day number labels', () => {
    const result = getMonthlyData([]);
    // Last item should be today (15th)
    expect(result[29].label).toBe('15');
    // First item should be 29 days ago (Dec 17)
    expect(result[0].label).toBe('17');
  });

  it('should place today at last position', () => {
    const sessions = [createSession(1800, 0)]; // today
    const result = getMonthlyData(sessions);
    expect(result[29].duration).toBe(1800);
  });

  it('should place sessions in correct day buckets', () => {
    const sessions = [
      createSession(1800, 0), // today (index 29)
      createSession(900, 1), // yesterday (index 28)
      createSession(600, 5), // 5 days ago (index 24)
    ];
    const result = getMonthlyData(sessions);
    expect(result[29].duration).toBe(1800);
    expect(result[28].duration).toBe(900);
    expect(result[24].duration).toBe(600);
  });

  it('should ignore sessions older than 30 days', () => {
    const sessions = [
      createSession(1800, 0), // today
      createSession(3600, 35), // 35 days ago (ignored)
    ];
    const result = getMonthlyData(sessions);
    const totalDuration = result.reduce((sum, d) => sum + d.duration, 0);
    expect(totalDuration).toBe(1800);
  });
});

describe('getYearlyData', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    // Set to Wednesday, Jan 15, 2025 at noon
    vi.setSystemTime(new Date('2025-01-15T12:00:00'));
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('should return 12 data points (months)', () => {
    const result = getYearlyData([]);
    expect(result).toHaveLength(12);
  });

  it('should have short month name labels', () => {
    const result = getYearlyData([]);
    // All labels should be short month names (e.g., "Jan", "Feb", "Dec")
    result.forEach((d: { label: string }) => {
      expect(d.label).toMatch(/^[A-Z][a-z]{2}$/);
    });
  });

  it('should place current month at last position', () => {
    // Today is Jan 15, 2025, so January should be at index 11
    const sessions = [createSession(1800, 0)]; // today
    const result = getYearlyData(sessions);
    expect(result[11].duration).toBe(1800);
    expect(result[11].label).toBe('Jan');
  });

  it('should aggregate sessions by month', () => {
    // Sessions on different days of current month (January)
    const sessions = [
      createSession(1800, 0), // Jan 15 (today)
      createSession(900, 5), // Jan 10
      createSession(600, 10), // Jan 5
    ];
    const result = getYearlyData(sessions);
    expect(result[11].duration).toBe(3300); // All in January
  });

  it('should ignore sessions older than 12 months', () => {
    const sessions = [
      createSession(1800, 0), // today
      createSession(3600, 400), // 400 days ago (ignored)
    ];
    const result = getYearlyData(sessions);
    const totalDuration = result.reduce(
      (sum: number, d: { duration: number }) => sum + d.duration,
      0
    );
    expect(totalDuration).toBe(1800);
  });
});

describe('getHeatmapData', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    // Set to Wednesday, Jan 15, 2025 at noon
    vi.setSystemTime(new Date('2025-01-15T12:00:00'));
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('should return 52 weeks of 7 days each', () => {
    const result = getHeatmapData([]);
    expect(result.weeks).toHaveLength(52);
    result.weeks.forEach((week) => {
      expect(week).toHaveLength(7);
    });
  });

  it('should return maxDuration of 0 for empty sessions', () => {
    const result = getHeatmapData([]);
    expect(result.maxDuration).toBe(0);
  });

  it('should return correct maxDuration', () => {
    const sessions = [
      createSession(1800, 0),
      createSession(3600, 1),
      createSession(7200, 2), // max
    ];
    const result = getHeatmapData(sessions);
    expect(result.maxDuration).toBe(7200);
  });

  it('should return intensity 0 for days with no sessions', () => {
    const result = getHeatmapData([]);
    // Check all cells have intensity 0
    result.weeks.forEach((week) => {
      week.forEach((day) => {
        expect(day.intensity).toBe(0);
      });
    });
  });

  it('should calculate quartile-based intensity levels', () => {
    // Create sessions with varying durations to test quartiles
    const sessions = [
      createSession(300, 0), // 5 min - should be lowest quartile
      createSession(600, 1), // 10 min
      createSession(900, 2), // 15 min
      createSession(1200, 3), // 20 min
      createSession(3600, 4), // 60 min - should be highest quartile
    ];
    const result = getHeatmapData(sessions);

    // Find the cells with these sessions and verify intensities
    const allIntensities = result.weeks.flat().map((d) => d.intensity);
    const nonZeroIntensities = allIntensities.filter((i) => i > 0);

    expect(nonZeroIntensities).toHaveLength(5);
    expect(nonZeroIntensities).toContain(4); // Max should have intensity 4
  });

  it('should handle single session', () => {
    const sessions = [createSession(1800, 0)];
    const result = getHeatmapData(sessions);

    // With only one session, quartile math makes it intensity 1
    // (all quartile thresholds equal the same value, so duration <= q1)
    const allIntensities = result.weeks.flat().map((d) => d.intensity);
    const nonZeroIntensities = allIntensities.filter((i) => i > 0);

    expect(nonZeroIntensities).toHaveLength(1);
    expect(nonZeroIntensities[0]).toBeGreaterThan(0);
  });

  it('should map sessions to correct date cells', () => {
    // Session on a known date
    const sessions = [createSession(1800, 0)]; // today
    const result = getHeatmapData(sessions);

    // Find the cell with today's date
    const todayCell = result.weeks.flat().find(
      (d) => d.date.toDateString() === new Date('2025-01-15').toDateString()
    );

    expect(todayCell).toBeDefined();
    expect(todayCell?.duration).toBe(1800);
    expect(todayCell?.intensity).toBeGreaterThan(0); // Has some intensity
  });
});
