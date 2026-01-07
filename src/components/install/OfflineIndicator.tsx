'use client';

import { WifiOff } from 'lucide-react';

interface OfflineIndicatorProps {
  isOffline: boolean;
}

/**
 * OfflineIndicator component
 * Shows a subtle banner when the user is offline
 */
export function OfflineIndicator({ isOffline }: OfflineIndicatorProps) {
  if (!isOffline) return null;

  return (
    <div className="fixed top-0 left-0 right-0 z-50 bg-yellow-500/10 border-b border-yellow-500/20 backdrop-blur-sm">
      <div className="container max-w-5xl mx-auto px-4 py-2">
        <div className="flex items-center justify-center gap-2 text-sm">
          <WifiOff className="w-4 h-4 text-yellow-500" />
          <span className="text-yellow-500 font-medium">
            You&apos;re offline
          </span>
          <span className="text-yellow-500/70">
            — Changes will sync when you reconnect
          </span>
        </div>
      </div>
    </div>
  );
}
