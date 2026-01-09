import { STORAGE_KEYS, DEFAULT_BREAK_RATIO } from './constants';
import type { ActiveSession, CompletedSession, Tag, UserSettings } from '@/types';

/**
 * Type-safe localStorage helpers for session persistence
 */

export function getActiveSession(): ActiveSession | null {
  if (typeof window === 'undefined') return null;

  try {
    const data = localStorage.getItem(STORAGE_KEYS.ACTIVE_SESSION);
    if (!data) return null;
    return JSON.parse(data) as ActiveSession;
  } catch {
    return null;
  }
}

export function setActiveSession(session: ActiveSession): void {
  if (typeof window === 'undefined') return;

  try {
    localStorage.setItem(STORAGE_KEYS.ACTIVE_SESSION, JSON.stringify(session));
  } catch (error) {
    console.error('Failed to save active session:', error);
  }
}

export function clearActiveSession(): void {
  if (typeof window === 'undefined') return;

  try {
    localStorage.removeItem(STORAGE_KEYS.ACTIVE_SESSION);
  } catch (error) {
    console.error('Failed to clear active session:', error);
  }
}

export function updateActiveSessionTaskName(taskName: string): void {
  const session = getActiveSession();
  if (session) {
    setActiveSession({ ...session, taskName });
  }
}

export function getSessionHistory(): CompletedSession[] {
  if (typeof window === 'undefined') return [];

  try {
    const data = localStorage.getItem(STORAGE_KEYS.HISTORY);
    if (!data) return [];
    return JSON.parse(data) as CompletedSession[];
  } catch {
    return [];
  }
}

export function addToSessionHistory(session: CompletedSession): void {
  if (typeof window === 'undefined') return;

  try {
    const history = getSessionHistory();
    // Add new session at the beginning
    history.unshift(session);
    // Keep only the most recent MAX_HISTORY_SESSIONS
    const trimmed = history.slice(0, 1000);
    localStorage.setItem(STORAGE_KEYS.HISTORY, JSON.stringify(trimmed));
  } catch (error) {
    console.error('Failed to save session to history:', error);
  }
}

/**
 * Generate a UUID for session identification
 */
export function generateSessionId(): string {
  // Use crypto.randomUUID if available, fallback to timestamp-based ID
  if (typeof crypto !== 'undefined' && crypto.randomUUID) {
    return crypto.randomUUID();
  }
  return `${Date.now()}-${Math.random().toString(36).substring(2, 11)}`;
}

/**
 * Update tags on the active session
 */
export function updateActiveSessionTags(tagIds: string[]): void {
  const session = getActiveSession();
  if (session) {
    setActiveSession({ ...session, tagIds });
  }
}

// ============================================================
// Tag Storage Functions
// ============================================================

/**
 * Get all tags from localStorage
 */
export function getTags(): Tag[] {
  if (typeof window === 'undefined') return [];

  try {
    const data = localStorage.getItem(STORAGE_KEYS.TAGS);
    if (!data) return [];
    return JSON.parse(data) as Tag[];
  } catch {
    return [];
  }
}

/**
 * Save all tags to localStorage (internal helper)
 */
function saveTags(tags: Tag[]): void {
  if (typeof window === 'undefined') return;

  try {
    localStorage.setItem(STORAGE_KEYS.TAGS, JSON.stringify(tags));
  } catch (error) {
    console.error('Failed to save tags:', error);
  }
}

/**
 * Add a new tag
 */
export function addTag(tag: Tag): void {
  const tags = getTags();
  tags.push(tag);
  saveTags(tags);
}

/**
 * Update an existing tag by ID
 */
export function updateTag(updatedTag: Tag): void {
  const tags = getTags();
  const index = tags.findIndex((t) => t.id === updatedTag.id);
  if (index !== -1) {
    tags[index] = updatedTag;
    saveTags(tags);
  }
}

/**
 * Delete a tag by ID
 */
export function deleteTag(id: string): void {
  const tags = getTags();
  const filtered = tags.filter((t) => t.id !== id);
  saveTags(filtered);
}

/**
 * Get a single tag by ID
 */
export function getTagById(id: string): Tag | undefined {
  const tags = getTags();
  return tags.find((t) => t.id === id);
}

// ============================================================
// Settings Storage Functions
// ============================================================

/**
 * Get user settings from localStorage
 * Returns default values if no settings are stored
 */
export function getSettings(): UserSettings {
  if (typeof window === 'undefined') {
    return { breakRatio: DEFAULT_BREAK_RATIO };
  }

  try {
    const data = localStorage.getItem(STORAGE_KEYS.SETTINGS);
    if (!data) {
      return { breakRatio: DEFAULT_BREAK_RATIO };
    }
    const settings = JSON.parse(data) as Partial<UserSettings>;
    // Merge with defaults to handle missing fields
    return {
      breakRatio: settings.breakRatio ?? DEFAULT_BREAK_RATIO,
    };
  } catch {
    return { breakRatio: DEFAULT_BREAK_RATIO };
  }
}

/**
 * Save user settings to localStorage (internal helper)
 */
function saveSettings(settings: UserSettings): void {
  if (typeof window === 'undefined') return;

  try {
    localStorage.setItem(STORAGE_KEYS.SETTINGS, JSON.stringify(settings));
  } catch (error) {
    console.error('Failed to save settings:', error);
  }
}

/**
 * Update the break ratio setting
 */
export function setBreakRatio(ratio: number): void {
  const settings = getSettings();
  settings.breakRatio = ratio;
  saveSettings(settings);
}

/**
 * Get just the break ratio (convenience function)
 */
export function getBreakRatio(): number {
  return getSettings().breakRatio;
}
