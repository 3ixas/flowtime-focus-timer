/**
 * localStorage keys for session persistence
 */
export const STORAGE_KEYS = {
  ACTIVE_SESSION: 'flowtime_active_session',
  HISTORY: 'flowtime_history',
} as const;

/**
 * Break calculation ratio (work time ÷ BREAK_RATIO = break time)
 */
export const BREAK_RATIO = 5;

/**
 * Maximum sessions to store in history (auto-prune older)
 */
export const MAX_HISTORY_SESSIONS = 1000;

/**
 * Session recovery threshold in milliseconds
 * If tab was closed less than this, show "Continue?" modal
 * Otherwise show "Session paused" modal
 */
export const SESSION_RECOVERY_THRESHOLD_MS = 5 * 60 * 1000; // 5 minutes
