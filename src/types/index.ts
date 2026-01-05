/**
 * Active session stored in localStorage while timer is running
 */
export interface ActiveSession {
  id: string;           // UUID
  startTime: string;    // ISO 8601 timestamp
  taskName: string;     // User-provided task name (can be empty)
  isBreak: boolean;     // true if this is a break session
}

/**
 * Completed session saved to history
 */
export interface CompletedSession {
  id: string;
  taskName: string;
  duration: number;     // seconds
  breakDuration: number; // seconds
  timestamp: string;    // ISO 8601 - when session was completed
}

/**
 * Timer state for UI rendering
 */
export type TimerState = 'stopped' | 'running' | 'paused';
