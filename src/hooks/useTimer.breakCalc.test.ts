import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { renderHook, act } from '@testing-library/react';
import { useTimer } from './useTimer';

describe('useTimer - Break Calculation', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.mocked(localStorage.getItem).mockReturnValue(null);
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  describe('breakCalculation state', () => {
    it('should have null breakCalculation initially', () => {
      const { result } = renderHook(() => useTimer());
      expect(result.current.breakCalculation).toBeNull();
    });

    it('should populate breakCalculation after endSession', () => {
      const { result } = renderHook(() => useTimer());

      act(() => {
        result.current.start();
      });

      act(() => {
        result.current.endSession();
      });

      expect(result.current.breakCalculation).not.toBeNull();
      expect(result.current.breakCalculation).toMatchObject({
        focusDuration: expect.any(Number),
        calculatedBreak: expect.any(Number),
        editedFocusDuration: null,
      });
    });
  });

  describe('updateFocusDuration', () => {
    it('should update editedFocusDuration when called', () => {
      const { result } = renderHook(() => useTimer());

      act(() => {
        result.current.start();
      });

      act(() => {
        result.current.endSession();
      });

      act(() => {
        result.current.updateFocusDuration(30); // 30 minutes
      });

      expect(result.current.breakCalculation?.editedFocusDuration).toBe(30 * 60); // 1800 seconds
    });

    it('should recalculate break time when duration is updated', () => {
      const { result } = renderHook(() => useTimer());

      act(() => {
        result.current.start();
      });

      act(() => {
        result.current.endSession();
      });

      // Update to 25 minutes (should give 5 minute break)
      act(() => {
        result.current.updateFocusDuration(25);
      });

      expect(result.current.breakCalculation?.calculatedBreak).toBe(5 * 60); // 300 seconds
    });

    it('should handle various duration updates correctly', () => {
      const { result } = renderHook(() => useTimer());

      act(() => {
        result.current.start();
      });

      act(() => {
        result.current.endSession();
      });

      // Test 10 minutes -> 2 minute break
      act(() => {
        result.current.updateFocusDuration(10);
      });
      expect(result.current.breakCalculation?.calculatedBreak).toBe(2 * 60);

      // Test 60 minutes -> 12 minute break
      act(() => {
        result.current.updateFocusDuration(60);
      });
      expect(result.current.breakCalculation?.calculatedBreak).toBe(12 * 60);

      // Test 5 minutes -> 1 minute break
      act(() => {
        result.current.updateFocusDuration(5);
      });
      expect(result.current.breakCalculation?.calculatedBreak).toBe(1 * 60);
    });

    it('should not affect breakCalculation if called in wrong state', () => {
      const { result } = renderHook(() => useTimer());

      // Try to update duration when not in results state
      act(() => {
        result.current.updateFocusDuration(30);
      });

      // breakCalculation should still be null
      expect(result.current.breakCalculation).toBeNull();
    });
  });

  describe('startBreak', () => {
    it('should transition to break state when starting break', () => {
      const { result } = renderHook(() => useTimer());

      act(() => {
        result.current.start();
      });

      // Simulate some focus time (5 minutes = 1 minute break)
      act(() => {
        vi.advanceTimersByTime(5 * 60 * 1000);
      });

      act(() => {
        result.current.endSession();
      });

      act(() => {
        result.current.startBreak();
      });

      // Should be in break countdown state
      expect(result.current.timerState).toBe('break');
      // breakCalculation should still exist during break
      expect(result.current.breakCalculation).not.toBeNull();
      // Should have remaining seconds set (1 minute = 60 seconds)
      expect(result.current.breakRemainingSeconds).toBe(60);
    });

    it('should not start break if breakCalculation is null', () => {
      const { result } = renderHook(() => useTimer());

      // Try to start break without going through the flow
      act(() => {
        result.current.startBreak();
      });

      // Should still be stopped
      expect(result.current.timerState).toBe('stopped');
    });
  });

  describe('skipBreak', () => {
    it('should transition directly to break-complete when skipping', () => {
      const { result } = renderHook(() => useTimer());

      act(() => {
        result.current.start();
      });

      act(() => {
        result.current.endSession();
      });

      act(() => {
        result.current.startBreak();
      });

      act(() => {
        result.current.skipBreak();
      });

      expect(result.current.timerState).toBe('break-complete');
      expect(result.current.breakRemainingSeconds).toBe(0);
    });
  });

  describe('startNewSession', () => {
    it('should start a new focus session from break-complete', () => {
      const { result } = renderHook(() => useTimer());

      act(() => {
        result.current.start();
      });

      act(() => {
        result.current.endSession();
      });

      act(() => {
        result.current.startBreak();
      });

      act(() => {
        result.current.skipBreak();
      });

      act(() => {
        result.current.startNewSession();
      });

      expect(result.current.timerState).toBe('running');
      expect(result.current.breakCalculation).toBeNull();
      expect(result.current.elapsedSeconds).toBe(0);
    });
  });

  describe('state transitions', () => {
    it('should follow complete state flow: stopped -> running -> results -> break -> break-complete', () => {
      const { result } = renderHook(() => useTimer());

      // Initial state
      expect(result.current.timerState).toBe('stopped');

      // Start session
      act(() => {
        result.current.start();
      });
      expect(result.current.timerState).toBe('running');

      // Simulate some focus time to get a non-zero break
      act(() => {
        vi.advanceTimersByTime(5 * 60 * 1000); // 5 minutes
      });

      // End session
      act(() => {
        result.current.endSession();
      });
      expect(result.current.timerState).toBe('results');

      // Start break
      act(() => {
        result.current.startBreak();
      });
      expect(result.current.timerState).toBe('break');

      // Skip break to complete
      act(() => {
        result.current.skipBreak();
      });
      expect(result.current.timerState).toBe('break-complete');
    });

    it('should preserve task name through state transitions', () => {
      const { result } = renderHook(() => useTimer());

      act(() => {
        result.current.start();
      });

      act(() => {
        result.current.setTaskName('Deep work session');
      });

      act(() => {
        result.current.endSession();
      });

      // Task name should be preserved for display on results screen
      expect(result.current.taskName).toBe('Deep work session');
    });
  });
});
