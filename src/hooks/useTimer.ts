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

interface UseTimerReturn {
  // State
  elapsedSeconds: number;
  timerState: TimerState;
  taskName: string;
  activeSession: ActiveSession | null;
  breakCalculation: BreakCalculation | null;

  // Actions
  start: () => void;
  endSession: () => void; // Transitions to results screen
  setTaskName: (name: string) => void;
  updateFocusDuration: (minutes: number) => void; // Manual edit
  startBreak: () => void; // Transitions from results to break
  reset: () => void; // Go back to stopped state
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

export function useTimer(): UseTimerReturn {
  const [timerState, setTimerState] = useState<TimerState>('stopped');
  const [elapsedSeconds, setElapsedSeconds] = useState(0);
  const [taskName, setTaskNameState] = useState('');
  const [activeSession, setActiveSessionState] = useState<ActiveSession | null>(null);
  const [breakCalculation, setBreakCalculation] = useState<BreakCalculation | null>(null);

  const intervalRef = useRef<NodeJS.Timeout | null>(null);

  // Calculate elapsed time from stored start time
  const calculateElapsed = useCallback((startTime: string): number => {
    const start = new Date(startTime).getTime();
    const now = Date.now();
    return Math.floor((now - start) / 1000);
  }, []);

  // Check for existing session on mount
  useEffect(() => {
    const existing = getActiveSession();
    if (existing && !existing.isBreak) {
      setActiveSessionState(existing);
      setTaskNameState(existing.taskName);
      const elapsed = calculateElapsed(existing.startTime);
      setElapsedSeconds(elapsed);
      setTimerState('running');
    }
  }, [calculateElapsed]);

  // Timer tick effect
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
   * Start the break timer (will be implemented in Feature 3)
   * For now, transitions to stopped state
   */
  const startBreak = useCallback(() => {
    // TODO: Feature 3 will implement actual break countdown
    // For now, just reset to stopped
    setTimerState('stopped');
    setElapsedSeconds(0);
    setTaskNameState('');
    setBreakCalculation(null);
  }, []);

  /**
   * Reset everything back to stopped state
   */
  const reset = useCallback(() => {
    if (intervalRef.current) {
      clearInterval(intervalRef.current);
      intervalRef.current = null;
    }
    clearActiveSession();
    setTimerState('stopped');
    setActiveSessionState(null);
    setElapsedSeconds(0);
    setTaskNameState('');
    setBreakCalculation(null);
  }, []);

  const setTaskName = useCallback((name: string) => {
    setTaskNameState(name);
    updateActiveSessionTaskName(name);
  }, []);

  return {
    elapsedSeconds,
    timerState,
    taskName,
    activeSession,
    breakCalculation,
    start,
    endSession,
    setTaskName,
    updateFocusDuration,
    startBreak,
    reset,
  };
}
