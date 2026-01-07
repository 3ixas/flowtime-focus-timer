'use client';

import { useServiceWorker } from '@/hooks/useServiceWorker';
import { InstallPrompt } from './InstallPrompt';
import { OfflineIndicator } from './OfflineIndicator';

interface PWAProviderProps {
  children: React.ReactNode;
}

/**
 * PWAProvider component
 * Wraps the app with PWA functionality:
 * - Service worker registration
 * - Install prompt
 * - Offline indicator
 */
export function PWAProvider({ children }: PWAProviderProps) {
  const { isOffline } = useServiceWorker();

  return (
    <>
      <OfflineIndicator isOffline={isOffline} />
      {children}
      <InstallPrompt />
    </>
  );
}
