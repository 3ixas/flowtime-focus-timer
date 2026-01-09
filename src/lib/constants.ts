/**
 * localStorage keys for session persistence
 */
export const STORAGE_KEYS = {
  ACTIVE_SESSION: 'flowtime_active_session',
  HISTORY: 'flowtime_history',
  TAGS: 'flowtime_tags',
  SETTINGS: 'flowtime_settings',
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
 * Default break calculation ratio (work time ÷ ratio = break time)
 */
export const DEFAULT_BREAK_RATIO = 5;

/**
 * Available break ratio options for the settings UI
 * Lower = longer breaks, Higher = shorter breaks
 */
export const BREAK_RATIO_OPTIONS = [3, 4, 5, 6, 7, 8] as const;

/**
 * @deprecated Use DEFAULT_BREAK_RATIO instead
 */
export const BREAK_RATIO = DEFAULT_BREAK_RATIO;

/**
 * Default audio volume for break chime (0-100)
 */
export const DEFAULT_AUDIO_VOLUME = 70;

/**
 * Default notifications enabled state
 */
export const DEFAULT_NOTIFICATIONS_ENABLED = true;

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
