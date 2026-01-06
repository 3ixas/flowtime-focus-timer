import { describe, it, expect } from 'vitest';

/**
 * Break calculation formula: Math.ceil(focusSeconds / 5 / 60) * 60
 * This gives us break time in seconds, rounded up to the nearest minute
 */
function calculateBreakDuration(focusSeconds: number): number {
  const breakMinutes = Math.ceil(focusSeconds / 5 / 60);
  return breakMinutes * 60; // Return as seconds
}

describe('Break Calculation', () => {
  describe('calculateBreakDuration', () => {
    it('should calculate 1 minute break for 1-5 minutes of focus', () => {
      // 1 minute (60 seconds) of focus
      expect(calculateBreakDuration(60)).toBe(60); // 1 min break

      // 5 minutes (300 seconds) of focus
      expect(calculateBreakDuration(300)).toBe(60); // 1 min break
    });

    it('should calculate 2 minute break for 6-10 minutes of focus', () => {
      // 6 minutes (360 seconds) of focus
      expect(calculateBreakDuration(360)).toBe(120); // 2 min break

      // 10 minutes (600 seconds) of focus
      expect(calculateBreakDuration(600)).toBe(120); // 2 min break
    });

    it('should calculate correct break for 25 minutes of focus (Pomodoro equivalent)', () => {
      // 25 minutes (1500 seconds) = 5 minute break
      expect(calculateBreakDuration(1500)).toBe(300); // 5 min break
    });

    it('should calculate correct break for 1 hour of focus', () => {
      // 60 minutes (3600 seconds) = 12 minute break
      expect(calculateBreakDuration(3600)).toBe(720); // 12 min break
    });

    it('should calculate correct break for 2 hours of focus', () => {
      // 120 minutes (7200 seconds) = 24 minute break
      expect(calculateBreakDuration(7200)).toBe(1440); // 24 min break
    });

    it('should round up to nearest minute', () => {
      // 301 seconds (5 min 1 sec) should round up to 2 min break
      expect(calculateBreakDuration(301)).toBe(120); // 2 min break

      // 61 seconds (1 min 1 sec) should round up to 1 min break
      expect(calculateBreakDuration(61)).toBe(60); // 1 min break
    });

    it('should handle very short focus times', () => {
      // 30 seconds of focus
      expect(calculateBreakDuration(30)).toBe(60); // 1 min break (minimum)

      // 1 second of focus
      expect(calculateBreakDuration(1)).toBe(60); // 1 min break (minimum)
    });

    it('should handle edge case of 0 seconds', () => {
      // 0 seconds should give 0 break (or handle gracefully)
      expect(calculateBreakDuration(0)).toBe(0);
    });
  });

  describe('Flowtime formula verification', () => {
    it('should follow the workTime ÷ 5 rule', () => {
      const testCases = [
        { focus: 5 * 60, expectedBreak: 1 * 60 },   // 5 min focus = 1 min break
        { focus: 10 * 60, expectedBreak: 2 * 60 },  // 10 min focus = 2 min break
        { focus: 15 * 60, expectedBreak: 3 * 60 },  // 15 min focus = 3 min break
        { focus: 20 * 60, expectedBreak: 4 * 60 },  // 20 min focus = 4 min break
        { focus: 25 * 60, expectedBreak: 5 * 60 },  // 25 min focus = 5 min break
        { focus: 30 * 60, expectedBreak: 6 * 60 },  // 30 min focus = 6 min break
        { focus: 45 * 60, expectedBreak: 9 * 60 },  // 45 min focus = 9 min break
        { focus: 60 * 60, expectedBreak: 12 * 60 }, // 60 min focus = 12 min break
      ];

      testCases.forEach(({ focus, expectedBreak }) => {
        expect(calculateBreakDuration(focus)).toBe(expectedBreak);
      });
    });
  });
});
