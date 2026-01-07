'use client';

import { useEffect, useState, useCallback } from 'react';

interface UseServiceWorkerReturn {
  /** Whether the service worker is registered and active */
  isReady: boolean;
  /** Whether an update is available */
  hasUpdate: boolean;
  /** Whether currently offline */
  isOffline: boolean;
  /** Trigger the update (reload) */
  applyUpdate: () => void;
}

/**
 * Custom hook for managing service worker registration and updates
 *
 * Features:
 * - Registers service worker on mount
 * - Detects when updates are available
 * - Tracks online/offline status
 * - Provides update function
 */
export function useServiceWorker(): UseServiceWorkerReturn {
  const [isReady, setIsReady] = useState(false);
  const [hasUpdate, setHasUpdate] = useState(false);
  const [isOffline, setIsOffline] = useState(false);
  const [waitingWorker, setWaitingWorker] = useState<ServiceWorker | null>(null);

  // Handle online/offline status
  useEffect(() => {
    if (typeof window === 'undefined') return;

    setIsOffline(!navigator.onLine);

    const handleOnline = () => setIsOffline(false);
    const handleOffline = () => setIsOffline(true);

    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);

    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, []);

  // Register service worker
  useEffect(() => {
    if (typeof window === 'undefined' || !('serviceWorker' in navigator)) {
      return;
    }

    // Only register in production
    if (process.env.NODE_ENV === 'development') {
      return;
    }

    const registerSW = async () => {
      try {
        const registration = await navigator.serviceWorker.register('/sw.js', {
          scope: '/',
        });

        console.log('[SW] Service worker registered');

        // Check if already active
        if (registration.active) {
          setIsReady(true);
        }

        // Listen for new service worker installing
        registration.addEventListener('updatefound', () => {
          const newWorker = registration.installing;
          if (!newWorker) return;

          newWorker.addEventListener('statechange', () => {
            if (newWorker.state === 'installed' && navigator.serviceWorker.controller) {
              // New service worker is installed but waiting
              console.log('[SW] New version available');
              setHasUpdate(true);
              setWaitingWorker(newWorker);
            } else if (newWorker.state === 'activated') {
              setIsReady(true);
            }
          });
        });

        // Check for updates periodically (every 30 minutes)
        setInterval(() => {
          registration.update();
        }, 30 * 60 * 1000);

      } catch (error) {
        console.error('[SW] Registration failed:', error);
      }
    };

    registerSW();
  }, []);

  // Apply update by messaging the waiting worker
  const applyUpdate = useCallback(() => {
    if (!waitingWorker) return;

    waitingWorker.postMessage({ type: 'SKIP_WAITING' });

    // Reload once the new service worker takes over
    waitingWorker.addEventListener('statechange', () => {
      if (waitingWorker.state === 'activated') {
        window.location.reload();
      }
    });
  }, [waitingWorker]);

  return {
    isReady,
    hasUpdate,
    isOffline,
    applyUpdate,
  };
}
