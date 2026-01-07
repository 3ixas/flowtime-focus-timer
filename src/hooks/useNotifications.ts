'use client';

import { useState, useEffect, useCallback } from 'react';

const STORAGE_KEY = 'flowtime_notifications_preference';

type NotificationPermission = 'default' | 'granted' | 'denied';

interface UseNotificationsReturn {
  /** Current permission status */
  permission: NotificationPermission;
  /** Whether notifications are enabled (granted AND user preference) */
  isEnabled: boolean;
  /** Request notification permission from the browser */
  requestPermission: () => Promise<boolean>;
  /** Show a notification (if enabled) */
  showNotification: (title: string, options?: NotificationOptions) => void;
  /** Toggle user preference for notifications */
  toggleEnabled: () => void;
  /** Whether the browser supports notifications */
  isSupported: boolean;
}

/**
 * Get stored user preference for notifications
 */
function getStoredPreference(): boolean | null {
  if (typeof window === 'undefined') return null;

  try {
    const stored = localStorage.getItem(STORAGE_KEY);
    if (stored === null) return null;
    return JSON.parse(stored) as boolean;
  } catch {
    return null;
  }
}

/**
 * Store user preference for notifications
 */
function setStoredPreference(enabled: boolean): void {
  if (typeof window === 'undefined') return;

  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(enabled));
  } catch (error) {
    console.error('Failed to save notification preference:', error);
  }
}

/**
 * Custom hook for managing browser notifications
 *
 * Features:
 * - Checks browser support
 * - Manages permission state
 * - Stores user preference in localStorage
 * - Gracefully handles denied permissions
 *
 * Usage:
 * ```tsx
 * const { isEnabled, requestPermission, showNotification } = useNotifications();
 *
 * // Request permission at appropriate time (e.g., first break)
 * const granted = await requestPermission();
 *
 * // Show notification when break completes
 * showNotification('Break Complete!', { body: 'Time to focus again.' });
 * ```
 */
export function useNotifications(): UseNotificationsReturn {
  const [permission, setPermission] = useState<NotificationPermission>('default');
  const [userEnabled, setUserEnabled] = useState<boolean>(true);
  const [isSupported, setIsSupported] = useState(false);

  // Initialize state on mount
  useEffect(() => {
    // Check browser support
    const supported = typeof window !== 'undefined' && 'Notification' in window;
    setIsSupported(supported);

    if (supported) {
      // Get current permission
      setPermission(Notification.permission as NotificationPermission);

      // Get stored preference (default to true if never set)
      const storedPref = getStoredPreference();
      if (storedPref !== null) {
        setUserEnabled(storedPref);
      }
    }
  }, []);

  /**
   * Request notification permission
   * Returns true if granted, false otherwise
   */
  const requestPermission = useCallback(async (): Promise<boolean> => {
    if (!isSupported) return false;

    // Already granted
    if (permission === 'granted') return true;

    // Already denied - can't ask again
    if (permission === 'denied') return false;

    try {
      const result = await Notification.requestPermission();
      setPermission(result as NotificationPermission);

      // If granted, also enable user preference
      if (result === 'granted') {
        setUserEnabled(true);
        setStoredPreference(true);
      }

      return result === 'granted';
    } catch (error) {
      console.error('Failed to request notification permission:', error);
      return false;
    }
  }, [isSupported, permission]);

  /**
   * Show a notification if enabled
   */
  const showNotification = useCallback((title: string, options?: NotificationOptions) => {
    if (!isSupported || permission !== 'granted' || !userEnabled) return;

    try {
      // Don't include icon/badge until PWA setup (missing icons cause issues)
      const notification = new Notification(title, {
        ...options,
      });

      // Auto-close after 5 seconds
      setTimeout(() => notification.close(), 5000);

      // Focus window when clicked
      notification.onclick = () => {
        window.focus();
        notification.close();
      };
    } catch (error) {
      console.error('Failed to show notification:', error);
    }
  }, [isSupported, permission, userEnabled]);

  /**
   * Toggle user preference for notifications
   */
  const toggleEnabled = useCallback(() => {
    const newValue = !userEnabled;
    setUserEnabled(newValue);
    setStoredPreference(newValue);
  }, [userEnabled]);

  return {
    permission,
    isEnabled: isSupported && permission === 'granted' && userEnabled,
    requestPermission,
    showNotification,
    toggleEnabled,
    isSupported,
  };
}
