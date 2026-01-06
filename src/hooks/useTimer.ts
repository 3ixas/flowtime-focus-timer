'use client';

import { useState, useEffect, useCallback, useRef } from 'react';
import type { ActiveSession, TimerState, BreakCalculation } from '@/types';
import {
  getActiveSession,
  setActiveSession,
  clearActiveSession,
  updateActiveSessionTaskName,
  generateSessionId,
} from '@/lib/storage';

interface UseTimerOptions {
  onBreakComplete?: () => void; // Callback when break timer reaches 0
}

export interface RecoveryInfo {
  session: ActiveSession;
  elapsedSeconds: number;
  elapsedMinutes: number;
  isStale: boolean; // true if >= 5 minutes elapsed
}

interface UseTimerReturn {
  // State
  elapsedSeconds: number;
  timerState: TimerState;
  taskName: string;
  activeSession: ActiveSession | null;
  breakCalculation: BreakCalculation | null;
  breakRemainingSeconds: number; // Countdown for break timer

  // Recovery state
  needsRecovery: boolean;
  recoveryInfo: RecoveryInfo | null;

  // Actions
  start: () => void;
  endSession: () => void; // Transitions to results screen
  setTaskName: (name: string) => void;
  updateFocusDuration: (minutes: number) => void; // Manual edit
  startBreak: () => void; // Transitions from results to break countdown
  skipBreak: () => void; // Skip break and go to break-complete
  startNewSession: () => void; // Start fresh session from break-complete
  reset: () => void; // Go back to stopped state

  // Recovery actions
  resumeSession: () => void; // Continue from where user left off
  endRecoveredSession: () => void; // End the recovered session and show results
  discardSession: () => void; // Discard the recovered session entirely
}

/**
 * Custom hook for managing the focus timer
 *
 * Uses timestamp diffing for accuracy:
 * - Stores startTime in localStorage
 * - Calculates elapsed from (now - startTime)
 * - Updates UI every 1000ms but time is always accurate
 */
/**
 * Calculate break duration from focus time
 * Rule: workTime ÷ 5, rounded up to nearest minute
 */
function calculateBreakDuration(focusSeconds: number): number {
  const breakMinutes = Math.ceil(focusSeconds / 5 / 60);
  return breakMinutes * 60; // Return as seconds
}

// Threshold for "stale" session (5 minutes)
const STALE_SESSION_THRESHOLD = 5 * 60; // seconds

export function useTimer(options: UseTimerOptions = {}): UseTimerReturn {
  const { onBreakComplete } = options;

  const [timerState, setTimerState] = useState<TimerState>('stopped');
  const [elapsedSeconds, setElapsedSeconds] = useState(0);
  const [taskName, setTaskNameState] = useState('');
  const [activeSession, setActiveSessionState] = useState<ActiveSession | null>(null);
  const [breakCalculation, setBreakCalculation] = useState<BreakCalculation | null>(null);

  // Break timer state
  const [breakRemainingSeconds, setBreakRemainingSeconds] = useState(0);
  const [breakEndTime, setBreakEndTime] = useState<number | null>(null);

  // Recovery state
  const [needsRecovery, setNeedsRecovery] = useState(false);
  const [recoveryInfo, setRecoveryInfo] = useState<RecoveryInfo | null>(null);

  const intervalRef = useRef<NodeJS.Timeout | null>(null);
  const breakIntervalRef = useRef<NodeJS.Timeout | null>(null);
  const onBreakCompleteRef = useRef(onBreakComplete);

  // Calculate elapsed time from stored start time
  const calculateElapsed = useCallback((startTime: string): number => {
    const start = new Date(startTime).getTime();
    const now = Date.now();
    return Math.floor((now - start) / 1000);
  }, []);

  // Check for existing session on mount - show recovery modal instead of auto-resuming
  useEffect(() => {
    const existing = getActiveSession();
    if (existing && !existing.isBreak) {
      const elapsed = calculateElapsed(existing.startTime);
      const elapsedMinutes = Math.floor(elapsed / 60);
      const isStale = elapsed >= STALE_SESSION_THRESHOLD;

      // Set recovery state - don't auto-resume
      setRecoveryInfo({
        session: existing,
        elapsedSeconds: elapsed,
        elapsedMinutes,
        isStale,
      });
      setNeedsRecovery(true);
    }
  }, [calculateElapsed]);

  // Keep callback ref updated
  useEffect(() => {
    onBreakCompleteRef.current = onBreakComplete;
  }, [onBreakComplete]);

  // Timer tick effect for focus timer (count up)
  useEffect(() => {
    if (timerState === 'running' && activeSession) {
      // Update immediately
      setElapsedSeconds(calculateElapsed(activeSession.startTime));

      // Then update every second
      intervalRef.current = setInterval(() => {
        setElapsedSeconds(calculateElapsed(activeSession.startTime));
      }, 1000);

      return () => {
        if (intervalRef.current) {
          clearInterval(intervalRef.current);
        }
      };
    }
  }, [timerState, activeSession, calculateElapsed]);

  // Break countdown effect (count down)
  useEffect(() => {
    if (timerState === 'break' && breakEndTime !== null) {
      const updateRemaining = () => {
        const remaining = Math.max(0, Math.ceil((breakEndTime - Date.now()) / 1000));
        setBreakRemainingSeconds(remaining);

        if (remaining <= 0) {
          // Break is complete
          if (breakIntervalRef.current) {
            clearInterval(breakIntervalRef.current);
            breakIntervalRef.current = null;
          }
          setTimerState('break-complete');
          setBreakEndTime(null);
          // Trigger callback for audio chime
          onBreakCompleteRef.current?.();
        }
      };

      // Update immediately
      updateRemaining();

      // Then update every second
      breakIntervalRef.current = setInterval(updateRemaining, 1000);

      return () => {
        if (breakIntervalRef.current) {
          clearInterval(breakIntervalRef.current);
        }
      };
    }
  }, [timerState, breakEndTime]);

  const start = useCallback(() => {
    const newSession: ActiveSession = {
      id: generateSessionId(),
      startTime: new Date().toISOString(),
      taskName: '',
      isBreak: false,
    };

    setActiveSession(newSession);
    setActiveSessionState(newSession);
    setElapsedSeconds(0);
    setTaskNameState('');
    setTimerState('running');
  }, []);

  /**
   * End the focus session and transition to results screen
   * Does NOT reset state - preserves elapsed time and task name for results display
   */
  const endSession = useCallback(() => {
    const finalSeconds = elapsedSeconds;

    // Clear interval
    if (intervalRef.current) {
      clearInterval(intervalRef.current);
      intervalRef.current = null;
    }

    // Clear active session from localStorage (session is now "ended", not "active")
    clearActiveSession();

    // Calculate break time
    const calculation: BreakCalculation = {
      focusDuration: finalSeconds,
      calculatedBreak: calculateBreakDuration(finalSeconds),
      editedFocusDuration: null,
    };
    setBreakCalculation(calculation);

    // Transition to results screen (keep elapsed and taskName for display)
    setTimerState('results');
    setActiveSessionState(null);
  }, [elapsedSeconds]);

  /**
   * Update the focus duration manually (user edited)
   * Recalculates break time automatically
   */
  const updateFocusDuration = useCallback((minutes: number) => {
    const editedSeconds = minutes * 60;
    setBreakCalculation((prev) => {
      if (!prev) return null;
      return {
        ...prev,
        editedFocusDuration: editedSeconds,
        calculatedBreak: calculateBreakDuration(editedSeconds),
      };
    });
  }, []);

  /**
   * Start the break countdown timer
   * Transitions from results to break state
   */
  const startBreak = useCallback(() => {
    if (!breakCalculation) return;

    const breakDuration = breakCalculation.calculatedBreak;
    const endTime = Date.now() + breakDuration * 1000;

    setBreakEndTime(endTime);
    setBreakRemainingSeconds(breakDuration);
    setTimerState('break');
  }, [breakCalculation]);

  /**
   * Skip the break and go directly to break-complete
   */
  const skipBreak = useCallback(() => {
    if (breakIntervalRef.current) {
      clearInterval(breakIntervalRef.current);
      breakIntervalRef.current = null;
    }
    setBreakEndTime(null);
    setBreakRemainingSeconds(0);
    setTimerState('break-complete');
  }, []);

  /**
   * Start a new focus session from break-complete state
   */
  const startNewSession = useCallback(() => {
    // Clear break state
    setBreakCalculation(null);
    setBreakRemainingSeconds(0);
    setBreakEndTime(null);

    // Start new session
    const newSession: ActiveSession = {
      id: generateSessionId(),
      startTime: new Date().toISOString(),
      taskName: '',
      isBreak: false,
    };

    setActiveSession(newSession);
    setActiveSessionState(newSession);
    setElapsedSeconds(0);
    setTaskNameState('');
    setTimerState('running');
  }, []);

  /**
   * Reset everything back to stopped state
   */
  const reset = useCallback(() => {
    // Clear focus timer interval
    if (intervalRef.current) {
      clearInterval(intervalRef.current);
      intervalRef.current = null;
    }
    // Clear break timer interval
    if (breakIntervalRef.current) {
      clearInterval(breakIntervalRef.current);
      breakIntervalRef.current = null;
    }
    clearActiveSession();
    setTimerState('stopped');
    setActiveSessionState(null);
    setElapsedSeconds(0);
    setTaskNameState('');
    setBreakCalculation(null);
    setBreakRemainingSeconds(0);
    setBreakEndTime(null);
  }, []);

  const setTaskName = useCallback((name: string) => {
    setTaskNameState(name);
    updateActiveSessionTaskName(name);
  }, []);

  /**
   * Resume a recovered session - continue from where user left off
   */
  const resumeSession = useCallback(() => {
    if (!recoveryInfo) return;

    const { session } = recoveryInfo;
    const elapsed = calculateElapsed(session.startTime);

    setActiveSessionState(session);
    setTaskNameState(session.taskName);
    setElapsedSeconds(elapsed);
    setTimerState('running');

    // Clear recovery state
    setNeedsRecovery(false);
    setRecoveryInfo(null);
  }, [recoveryInfo, calculateElapsed]);

  /**
   * End the recovered session and show results
   * Uses the elapsed time from when the session was recovered
   */
  const endRecoveredSession = useCallback(() => {
    if (!recoveryInfo) return;

    const { elapsedSeconds: recoveredElapsed, session } = recoveryInfo;

    // Clear active session from localStorage
    clearActiveSession();

    // Set the elapsed time and task name for results display
    setElapsedSeconds(recoveredElapsed);
    setTaskNameState(session.taskName);

    // Calculate break time based on recovered elapsed time
    const calculation: BreakCalculation = {
      focusDuration: recoveredElapsed,
      calculatedBreak: calculateBreakDuration(recoveredElapsed),
      editedFocusDuration: null,
    };
    setBreakCalculation(calculation);

    // Go to results screen
    setTimerState('results');

    // Clear recovery state
    setNeedsRecovery(false);
    setRecoveryInfo(null);
  }, [recoveryInfo]);

  /**
   * Discard the recovered session entirely
   */
  const discardSession = useCallback(() => {
    clearActiveSession();
    setNeedsRecovery(false);
    setRecoveryInfo(null);
    setTimerState('stopped');
  }, []);

  return {
    elapsedSeconds,
    timerState,
    taskName,
    activeSession,
    breakCalculation,
    breakRemainingSeconds,
    needsRecovery,
    recoveryInfo,
    start,
    endSession,
    setTaskName,
    updateFocusDuration,
    startBreak,
    skipBreak,
    startNewSession,
    reset,
    resumeSession,
    endRecoveredSession,
    discardSession,
  };
}
