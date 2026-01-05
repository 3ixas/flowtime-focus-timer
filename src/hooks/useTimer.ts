'use client';

import { useState, useEffect, useCallback, useRef } from 'react';
import type { ActiveSession, TimerState } from '@/types';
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

  // Actions
  start: () => void;
  stop: () => number; // Returns final duration in seconds
  setTaskName: (name: string) => void;
}

/**
 * Custom hook for managing the focus timer
 *
 * Uses timestamp diffing for accuracy:
 * - Stores startTime in localStorage
 * - Calculates elapsed from (now - startTime)
 * - Updates UI every 1000ms but time is always accurate
 */
export function useTimer(): UseTimerReturn {
  const [timerState, setTimerState] = useState<TimerState>('stopped');
  const [elapsedSeconds, setElapsedSeconds] = useState(0);
  const [taskName, setTaskNameState] = useState('');
  const [activeSession, setActiveSessionState] = useState<ActiveSession | null>(null);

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

  const stop = useCallback((): number => {
    const finalSeconds = elapsedSeconds;

    // Clear interval
    if (intervalRef.current) {
      clearInterval(intervalRef.current);
      intervalRef.current = null;
    }

    // Clear localStorage
    clearActiveSession();

    // Reset state
    setTimerState('stopped');
    setActiveSessionState(null);
    setElapsedSeconds(0);
    setTaskNameState('');

    return finalSeconds;
  }, [elapsedSeconds]);

  const setTaskName = useCallback((name: string) => {
    setTaskNameState(name);
    updateActiveSessionTaskName(name);
  }, []);

  return {
    elapsedSeconds,
    timerState,
    taskName,
    activeSession,
    start,
    stop,
    setTaskName,
  };
}
