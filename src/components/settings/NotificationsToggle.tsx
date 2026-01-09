'use client';

import { Bell, BellOff, AlertCircle } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { useNotifications } from '@/hooks/useNotifications';

/**
 * Toggle component for enabling/disabling browser notifications
 * Shows permission status and allows requesting permission if needed
 */
export function NotificationsToggle() {
  const {
    permission,
    isEnabled,
    isSupported,
    toggleEnabled,
    requestPermission,
  } = useNotifications();

  // Browser doesn't support notifications
  if (!isSupported) {
    return (
      <div className="space-y-2">
        <div className="flex items-center gap-2 text-sm text-foreground-muted">
          <AlertCircle className="w-4 h-4" aria-hidden="true" />
          <span>Browser notifications are not supported</span>
        </div>
      </div>
    );
  }

  // Permission was denied - can't re-request
  if (permission === 'denied') {
    return (
      <div className="space-y-3">
        <div className="flex items-center justify-between">
          <label className="text-sm font-medium text-foreground">
            Break Notifications
          </label>
          <span className="text-xs text-foreground-muted">Blocked</span>
        </div>
        <div className="flex items-start gap-2 p-3 rounded-lg bg-surface border border-border-default">
          <AlertCircle className="w-4 h-4 text-amber-500 mt-0.5 shrink-0" aria-hidden="true" />
          <div className="text-xs text-foreground-muted">
            <p className="font-medium text-foreground mb-1">Notifications are blocked</p>
            <p>
              To receive break notifications, enable them in your browser&apos;s site settings,
              then refresh this page.
            </p>
          </div>
        </div>
      </div>
    );
  }

  // Permission not yet requested
  if (permission === 'default') {
    return (
      <div className="space-y-3">
        <div className="flex items-center justify-between">
          <label className="text-sm font-medium text-foreground">
            Break Notifications
          </label>
          <span className="text-xs text-foreground-muted">Not enabled</span>
        </div>
        <div className="flex items-center justify-between p-3 rounded-lg bg-surface border border-border-default">
          <div className="flex items-center gap-2">
            <Bell className="w-4 h-4 text-foreground-muted" aria-hidden="true" />
            <span className="text-sm text-foreground-muted">
              Get notified when breaks end
            </span>
          </div>
          <Button
            variant="secondary"
            size="sm"
            onClick={requestPermission}
          >
            Enable
          </Button>
        </div>
      </div>
    );
  }

  // Permission granted - show toggle
  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between">
        <label
          htmlFor="notifications-toggle"
          className="text-sm font-medium text-foreground"
        >
          Break Notifications
        </label>
        <span className="text-xs text-foreground-muted">
          {isEnabled ? 'On' : 'Off'}
        </span>
      </div>

      <button
        id="notifications-toggle"
        type="button"
        role="switch"
        aria-checked={isEnabled}
        onClick={toggleEnabled}
        className={`
          relative inline-flex h-6 w-11 items-center rounded-full
          transition-colors duration-200
          focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/50 focus-visible:ring-offset-2 focus-visible:ring-offset-background-base
          ${isEnabled ? 'bg-accent' : 'bg-surface border border-border-default'}
        `}
      >
        <span
          className={`
            inline-block h-4 w-4 rounded-full bg-white shadow-md
            transition-transform duration-200
            ${isEnabled ? 'translate-x-6' : 'translate-x-1'}
          `}
        />
      </button>

      <div className="flex items-center gap-2 text-xs text-foreground-muted">
        {isEnabled ? (
          <>
            <Bell className="w-3.5 h-3.5" aria-hidden="true" />
            <span>You&apos;ll be notified when your break ends</span>
          </>
        ) : (
          <>
            <BellOff className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Notifications are turned off</span>
          </>
        )}
      </div>
    </div>
  );
}
