import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { renderHook, act } from '@testing-library/react';
import { useTimer } from './useTimer';

describe('useTimer - Session Recovery', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.mocked(localStorage.getItem).mockReturnValue(null);
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  describe('recovery detection', () => {
    it('should detect existing session and set needsRecovery to true', () => {
      // Simulate a session that was started 2 minutes ago
      const twoMinutesAgo = new Date(Date.now() - 2 * 60 * 1000).toISOString();
      const existingSession = {
        id: 'test-session-id',
        startTime: twoMinutesAgo,
        taskName: 'Test Task',
        isBreak: false,
      };

      vi.mocked(localStorage.getItem).mockReturnValue(JSON.stringify(existingSession));

      const { result } = renderHook(() => useTimer());

      expect(result.current.needsRecovery).toBe(true);
      expect(result.current.recoveryInfo).not.toBeNull();
      expect(result.current.recoveryInfo?.session.taskName).toBe('Test Task');
      expect(result.current.timerState).toBe('stopped'); // Should NOT auto-resume
    });

    it('should mark session as fresh if < 5 minutes elapsed', () => {
      // Session started 2 minutes ago
      const twoMinutesAgo = new Date(Date.now() - 2 * 60 * 1000).toISOString();
      const existingSession = {
        id: 'test-session-id',
        startTime: twoMinutesAgo,
        taskName: '',
        isBreak: false,
      };

      vi.mocked(localStorage.getItem).mockReturnValue(JSON.stringify(existingSession));

      const { result } = renderHook(() => useTimer());

      expect(result.current.recoveryInfo?.isStale).toBe(false);
      expect(result.current.recoveryInfo?.elapsedMinutes).toBe(2);
    });

    it('should mark session as stale if >= 5 minutes elapsed', () => {
      // Session started 10 minutes ago
      const tenMinutesAgo = new Date(Date.now() - 10 * 60 * 1000).toISOString();
      const existingSession = {
        id: 'test-session-id',
        startTime: tenMinutesAgo,
        taskName: '',
        isBreak: false,
      };

      vi.mocked(localStorage.getItem).mockReturnValue(JSON.stringify(existingSession));

      const { result } = renderHook(() => useTimer());

      expect(result.current.recoveryInfo?.isStale).toBe(true);
      expect(result.current.recoveryInfo?.elapsedMinutes).toBe(10);
    });

    it('should not detect break sessions for recovery', () => {
      const existingSession = {
        id: 'test-session-id',
        startTime: new Date().toISOString(),
        taskName: '',
        isBreak: true, // This is a break, not a focus session
      };

      vi.mocked(localStorage.getItem).mockReturnValue(JSON.stringify(existingSession));

      const { result } = renderHook(() => useTimer());

      expect(result.current.needsRecovery).toBe(false);
      expect(result.current.recoveryInfo).toBeNull();
    });
  });

  describe('resumeSession', () => {
    it('should resume session and start timer running', () => {
      const twoMinutesAgo = new Date(Date.now() - 2 * 60 * 1000).toISOString();
      const existingSession = {
        id: 'test-session-id',
        startTime: twoMinutesAgo,
        taskName: 'Resumed Task',
        isBreak: false,
      };

      vi.mocked(localStorage.getItem).mockReturnValue(JSON.stringify(existingSession));

      const { result } = renderHook(() => useTimer());

      expect(result.current.needsRecovery).toBe(true);

      act(() => {
        result.current.resumeSession();
      });

      expect(result.current.needsRecovery).toBe(false);
      expect(result.current.recoveryInfo).toBeNull();
      expect(result.current.timerState).toBe('running');
      expect(result.current.taskName).toBe('Resumed Task');
      expect(result.current.elapsedSeconds).toBeGreaterThanOrEqual(120); // ~2 minutes
    });
  });

  describe('endRecoveredSession', () => {
    it('should end recovered session and show results', () => {
      const fiveMinutesAgo = new Date(Date.now() - 5 * 60 * 1000).toISOString();
      const existingSession = {
        id: 'test-session-id',
        startTime: fiveMinutesAgo,
        taskName: 'Ended Task',
        isBreak: false,
      };

      vi.mocked(localStorage.getItem).mockReturnValue(JSON.stringify(existingSession));

      const { result } = renderHook(() => useTimer());

      expect(result.current.needsRecovery).toBe(true);

      act(() => {
        result.current.endRecoveredSession();
      });

      expect(result.current.needsRecovery).toBe(false);
      expect(result.current.recoveryInfo).toBeNull();
      expect(result.current.timerState).toBe('results');
      expect(result.current.taskName).toBe('Ended Task');
      expect(result.current.breakCalculation).not.toBeNull();
      // 5 minutes should give 1 minute break (5/5 = 1)
      expect(result.current.breakCalculation?.calculatedBreak).toBe(60);
    });
  });

  describe('discardSession', () => {
    it('should discard session and reset to stopped', () => {
      const tenMinutesAgo = new Date(Date.now() - 10 * 60 * 1000).toISOString();
      const existingSession = {
        id: 'test-session-id',
        startTime: tenMinutesAgo,
        taskName: 'Discarded Task',
        isBreak: false,
      };

      vi.mocked(localStorage.getItem).mockReturnValue(JSON.stringify(existingSession));

      const { result } = renderHook(() => useTimer());

      expect(result.current.needsRecovery).toBe(true);

      act(() => {
        result.current.discardSession();
      });

      expect(result.current.needsRecovery).toBe(false);
      expect(result.current.recoveryInfo).toBeNull();
      expect(result.current.timerState).toBe('stopped');
      expect(localStorage.removeItem).toHaveBeenCalled();
    });
  });

  describe('no recovery needed', () => {
    it('should not need recovery when no session exists', () => {
      vi.mocked(localStorage.getItem).mockReturnValue(null);

      const { result } = renderHook(() => useTimer());

      expect(result.current.needsRecovery).toBe(false);
      expect(result.current.recoveryInfo).toBeNull();
      expect(result.current.timerState).toBe('stopped');
    });
  });
});
