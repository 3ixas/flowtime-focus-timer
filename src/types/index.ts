/**
 * Tag for categorizing focus sessions
 */
export interface Tag {
  id: string;        // UUID
  name: string;      // e.g., "Work", "Learning", "Deep Focus"
  color: string;     // Hex color for visual distinction
}

/**
 * Active session stored in localStorage while timer is running
 */
export interface ActiveSession {
  id: string;           // UUID
  startTime: string;    // ISO 8601 timestamp
  taskName: string;     // User-provided task name (can be empty)
  isBreak: boolean;     // true if this is a break session
  tagIds: string[];     // Tag IDs assigned to this session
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
  tagIds: string[];     // Tag IDs assigned to this session
  notes?: string;       // Optional reflection notes about the session
}

/**
 * Timer state for UI rendering
 *
 * Flow: stopped → running → results → break → break-complete → stopped
 */
export type TimerState = 'stopped' | 'running' | 'paused' | 'results' | 'break' | 'break-complete';

/**
 * Break calculation result shown after focus session ends
 */
export interface BreakCalculation {
  focusDuration: number;      // seconds - actual time focused
  calculatedBreak: number;    // seconds - focusDuration / 5, rounded up to nearest minute
  editedFocusDuration: number | null; // seconds - if user manually adjusted
}

/**
 * Data point for weekly focus chart
 * @deprecated Use ChartDataPoint instead for new code
 */
export interface WeeklyDataPoint {
  day: string;      // "Mon", "Tue", etc.
  duration: number; // total focus time in seconds
  date: Date;       // actual date for this data point
}

/**
 * Generic data point for focus charts (works with any time range)
 */
export interface ChartDataPoint {
  /** Display label for this data point */
  label: string;
  /** Total duration in seconds */
  duration: number;
  /** The date this data point represents */
  date: Date;
}

/**
 * User preferences stored in localStorage
 */
export interface UserSettings {
  /** Break calculation ratio (work time ÷ ratio = break time). Default: 5 */
  breakRatio: number;
  /** Audio volume for break chime (0-100). Default: 70 */
  audioVolume: number;
  /** Whether browser notifications are enabled. Default: true */
  notificationsEnabled: boolean;
}
