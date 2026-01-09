'use client';

import { useState, useEffect, useCallback, useRef } from 'react';
import type { ActiveSession, TimerState, BreakCalculation } from '@/types';
import {
  getActiveSession,
  setActiveSession,
  clearActiveSession,
  updateActiveSessionTaskName,
  updateActiveSessionTags,
  generateSessionId,
  addToSessionHistory,
  getBreakRatio,
} from '@/lib/storage';
import { SESSION_RECOVERY_THRESHOLD_MS } from '@/lib/constants';
import type { CompletedSession } from '@/types';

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
  tags: string[]; // Current session's tag IDs
  notes: string; // Session reflection notes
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
  setTags: (tagIds: string[]) => void; // Update session tags
  setNotes: (notes: string) => void; // Update session notes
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
 * Rule: workTime ÷ ratio, rounded up to nearest minute
 * @param focusSeconds - Focus duration in seconds
 * @param ratio - Break ratio (default: 5, meaning workTime ÷ 5 = breakTime)
 */
function calculateBreakDuration(focusSeconds: number, ratio: number): number {
  const breakMinutes = Math.ceil(focusSeconds / ratio / 60);
  return breakMinutes * 60; // Return as seconds
}

// Threshold for "stale" session (5 minutes) - use constant from constants.ts
const STALE_SESSION_THRESHOLD = SESSION_RECOVERY_THRESHOLD_MS / 1000; // Convert ms to seconds

export function useTimer(options: UseTimerOptions = {}): UseTimerReturn {
  const { onBreakComplete } = options;

  const [timerState, setTimerState] = useState<TimerState>('stopped');
  const [elapsedSeconds, setElapsedSeconds] = useState(0);
  const [taskName, setTaskNameState] = useState('');
  const [tags, setTagsState] = useState<string[]>([]);
  const [activeSession, setActiveSessionState] = useState<ActiveSession | null>(null);
  const [breakCalculation, setBreakCalculation] = useState<BreakCalculation | null>(null);

  // Break timer state
  const [breakRemainingSeconds, setBreakRemainingSeconds] = useState(0);
  const [breakEndTime, setBreakEndTime] = useState<number | null>(null);
  const [breakStartTimestamp, setBreakStartTimestamp] = useState<number | null>(null);

  // Pending session data (saved when focus ends, used when saving to history)
  const [pendingSession, setPendingSession] = useState<{
    id: string;
    taskName: string;
    focusDuration: number;
    tagIds: string[];
    notes: string;
  } | null>(null);

  // Session notes (entered on results screen)
  const [notes, setNotesState] = useState('');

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

  /**
   * Save pending session to history with actual break duration taken
   * Called when transitioning out of break/results flow
   */
  const saveToHistory = useCallback((actualBreakDuration: number) => {
    if (!pendingSession) return;

    const completedSession: CompletedSession = {
      id: pendingSession.id,
      taskName: pendingSession.taskName,
      duration: pendingSession.focusDuration,
      breakDuration: actualBreakDuration,
      timestamp: new Date().toISOString(),
      tagIds: pendingSession.tagIds,
      notes: notes.trim() || undefined, // Use current notes state, only include if non-empty
    };

    addToSessionHistory(completedSession);
    setPendingSession(null);
    setNotesState(''); // Clear notes for next session
  }, [pendingSession, notes]);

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
      tagIds: [],
    };

    setActiveSession(newSession);
    setActiveSessionState(newSession);
    setElapsedSeconds(0);
    setTaskNameState('');
    setTagsState([]);
    setNotesState('');
    setTimerState('running');
  }, []);

  /**
   * End the focus session and transition to results screen
   * Does NOT reset state - preserves elapsed time and task name for results display
   * Stores pending session data for later saving to history
   */
  const endSession = useCallback(() => {
    const finalSeconds = elapsedSeconds;

    // Clear interval
    if (intervalRef.current) {
      clearInterval(intervalRef.current);
      intervalRef.current = null;
    }

    // Store pending session data (will be saved to history after break)
    setPendingSession({
      id: activeSession?.id || generateSessionId(),
      taskName: taskName,
      focusDuration: finalSeconds,
      tagIds: activeSession?.tagIds || [],
      notes: '', // Notes will be added on results screen
    });

    // Clear active session from localStorage (session is now "ended", not "active")
    clearActiveSession();

    // Calculate break time using user's configured ratio
    const ratio = getBreakRatio();
    const calculation: BreakCalculation = {
      focusDuration: finalSeconds,
      calculatedBreak: calculateBreakDuration(finalSeconds, ratio),
      editedFocusDuration: null,
    };
    setBreakCalculation(calculation);

    // Transition to results screen (keep elapsed and taskName for display)
    setTimerState('results');
    setActiveSessionState(null);
  }, [elapsedSeconds, activeSession, taskName]);

  /**
   * Update the focus duration manually (user edited)
   * Recalculates break time automatically using user's configured ratio
   */
  const updateFocusDuration = useCallback((minutes: number) => {
    const editedSeconds = minutes * 60;
    const ratio = getBreakRatio();
    setBreakCalculation((prev) => {
      if (!prev) return null;
      return {
        ...prev,
        editedFocusDuration: editedSeconds,
        calculatedBreak: calculateBreakDuration(editedSeconds, ratio),
      };
    });
  }, []);

  /**
   * Start the break countdown timer
   * Transitions from results to break state
   * Records break start time to calculate actual break duration later
   */
  const startBreak = useCallback(() => {
    if (!breakCalculation) return;

    const breakDuration = breakCalculation.calculatedBreak;
    const now = Date.now();
    const endTime = now + breakDuration * 1000;

    setBreakStartTimestamp(now);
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
   * Saves the completed session to history with actual break duration taken
   */
  const startNewSession = useCallback(() => {
    // Calculate actual break duration taken
    if (breakStartTimestamp) {
      const actualBreak = Math.floor((Date.now() - breakStartTimestamp) / 1000);
      saveToHistory(actualBreak);
    }

    // Clear break state
    setBreakCalculation(null);
    setBreakRemainingSeconds(0);
    setBreakEndTime(null);
    setBreakStartTimestamp(null);

    // Start new session
    const newSession: ActiveSession = {
      id: generateSessionId(),
      startTime: new Date().toISOString(),
      taskName: '',
      isBreak: false,
      tagIds: [],
    };

    setActiveSession(newSession);
    setActiveSessionState(newSession);
    setElapsedSeconds(0);
    setTaskNameState('');
    setTagsState([]);
    setNotesState('');
    setTimerState('running');
  }, [breakStartTimestamp, saveToHistory]);

  /**
   * Reset everything back to stopped state
   * Saves pending session to history if one exists (with actual break taken, or 0 if no break)
   */
  const reset = useCallback(() => {
    // Save pending session if one exists
    if (pendingSession) {
      if (breakStartTimestamp) {
        // User took some break time before resetting
        const actualBreak = Math.floor((Date.now() - breakStartTimestamp) / 1000);
        saveToHistory(actualBreak);
      } else {
        // User skipped break entirely (reset from results screen)
        saveToHistory(0);
      }
    }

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
    setTagsState([]);
    setBreakCalculation(null);
    setBreakRemainingSeconds(0);
    setBreakEndTime(null);
    setBreakStartTimestamp(null);
    setPendingSession(null);
  }, [pendingSession, breakStartTimestamp, saveToHistory]);

  const setTaskName = useCallback((name: string) => {
    setTaskNameState(name);
    updateActiveSessionTaskName(name);
  }, []);

  const setTags = useCallback((tagIds: string[]) => {
    setTagsState(tagIds);
    updateActiveSessionTags(tagIds);
    // Also update local activeSession state to keep in sync
    setActiveSessionState((prev) => prev ? { ...prev, tagIds } : null);
  }, []);

  const setNotes = useCallback((newNotes: string) => {
    setNotesState(newNotes);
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
    setTagsState(session.tagIds || []);
    setElapsedSeconds(elapsed);
    setTimerState('running');

    // Clear recovery state
    setNeedsRecovery(false);
    setRecoveryInfo(null);
  }, [recoveryInfo, calculateElapsed]);

  /**
   * End the recovered session and show results
   * Uses the elapsed time from when the session was recovered
   * Stores pending session data for later saving to history
   */
  const endRecoveredSession = useCallback(() => {
    if (!recoveryInfo) return;

    const { elapsedSeconds: recoveredElapsed, session } = recoveryInfo;

    // Store pending session data (will be saved to history after break)
    setPendingSession({
      id: session.id,
      taskName: session.taskName,
      focusDuration: recoveredElapsed,
      tagIds: session.tagIds || [],
      notes: '', // Notes will be added on results screen
    });

    // Clear active session from localStorage
    clearActiveSession();

    // Set the elapsed time and task name for results display
    setElapsedSeconds(recoveredElapsed);
    setTaskNameState(session.taskName);

    // Calculate break time based on recovered elapsed time using user's ratio
    const ratio = getBreakRatio();
    const calculation: BreakCalculation = {
      focusDuration: recoveredElapsed,
      calculatedBreak: calculateBreakDuration(recoveredElapsed, ratio),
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
    tags,
    notes,
    activeSession,
    breakCalculation,
    breakRemainingSeconds,
    needsRecovery,
    recoveryInfo,
    start,
    endSession,
    setTaskName,
    setTags,
    setNotes,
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
