import { describe, it, expect } from 'vitest';
import {
  calculateLongestSession,
  calculateTotalFocusTime,
  calculateBestStreak,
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
