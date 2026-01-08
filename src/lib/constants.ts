/**
 * localStorage keys for session persistence
 */
export const STORAGE_KEYS = {
  ACTIVE_SESSION: 'flowtime_active_session',
  HISTORY: 'flowtime_history',
  TAGS: 'flowtime_tags',
} as const;

/**
 * Pre-defined color palette for tags
 * Users pick from these when creating/editing tags
 */
export const TAG_COLORS = [
  '#EF4444', // Red
  '#F97316', // Orange
  '#EAB308', // Yellow
  '#22C55E', // Green
  '#06B6D4', // Cyan
  '#3B82F6', // Blue
  '#8B5CF6', // Purple
  '#EC4899', // Pink
] as const;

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
