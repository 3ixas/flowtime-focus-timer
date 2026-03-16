'use client';

import { Button } from '@/components/ui/button';
import type { RecoveryInfo } from '@/hooks/useTimer';

interface SessionRecoveryModalProps {
  recoveryInfo: RecoveryInfo;
  onResume: () => void;
  onEnd: () => void;
  onDiscard: () => void;
}

/**
 * Modal shown when a previous session is detected on page load
 *
 * Two variants based on elapsed time:
 * - Fresh (< 5 min): "Your session is still running" - Resume or End
 * - Stale (≥ 5 min): "Session paused at Xm" - End or Discard
 */
export function SessionRecoveryModal({
  recoveryInfo,
  onResume,
  onEnd,
  onDiscard,
}: SessionRecoveryModalProps) {
  const { elapsedMinutes, isStale, session } = recoveryInfo;

  // Format elapsed time for display
  const formatElapsed = () => {
    if (elapsedMinutes < 1) {
      return 'less than a minute';
    }
    if (elapsedMinutes === 1) {
      return '1 minute';
    }
    if (elapsedMinutes < 60) {
      return `${elapsedMinutes} minutes`;
    }
    const hours = Math.floor(elapsedMinutes / 60);
    const mins = elapsedMinutes % 60;
    if (mins === 0) {
      return hours === 1 ? '1 hour' : `${hours} hours`;
    }
    return `${hours}h ${mins}m`;
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      {/* Backdrop */}
      <div className="absolute inset-0 bg-background/80 backdrop-blur-sm" />

      {/* Modal */}
      <div className="relative w-full max-w-md rounded-2xl bg-background border border-foreground/10 p-6 shadow-xl animate-in fade-in zoom-in-95 duration-300">
        {/* Icon */}
        <div className="mb-4 flex justify-center">
          <div className="rounded-full bg-accent/10 p-3">
            <svg
              className="h-8 w-8 text-accent"
              fill="none"
              viewBox="0 0 24 24"
              stroke="currentColor"
              strokeWidth={2}
            >
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                d="M12 8v4l3 3m6-3a9 9 0 11-18 0 9 9 0 0118 0z"
              />
            </svg>
          </div>
        </div>

        {/* Content - varies based on stale vs fresh */}
        {isStale ? (
          <>
            {/* Stale session (≥ 5 min) */}
            <h2 className="text-xl font-semibold text-foreground text-center mb-2">
              Session Found
            </h2>
            <p className="text-foreground-muted text-center mb-2">
              You have an incomplete session from earlier.
            </p>
            {session.taskName && (
              <p className="text-foreground/80 text-center text-sm mb-2">
                Task: <span className="font-medium">{session.taskName}</span>
              </p>
            )}
            <p className="text-foreground text-center font-medium mb-6">
              Time recorded: {formatElapsed()}
            </p>

            {/* Actions for stale session */}
            <div className="flex flex-col gap-3">
              <Button
                onClick={onEnd}
                className="w-full"
                size="lg"
              >
                End Session ({formatElapsed()})
              </Button>
              <Button
                onClick={onDiscard}
                variant="outline"
                className="w-full"
                size="lg"
              >
                Discard Session
              </Button>
            </div>
          </>
        ) : (
          <>
            {/* Fresh session (< 5 min) */}
            <h2 className="text-xl font-semibold text-foreground text-center mb-2">
              Session Still Running
            </h2>
            <p className="text-foreground-muted text-center mb-2">
              Your focus session is still active.
            </p>
            {session.taskName && (
              <p className="text-foreground/80 text-center text-sm mb-2">
                Task: <span className="font-medium">{session.taskName}</span>
              </p>
            )}
            <p className="text-foreground text-center font-medium mb-6">
              Time elapsed: {formatElapsed()}
            </p>

            {/* Actions for fresh session */}
            <div className="flex flex-col gap-3">
              <Button
                onClick={onResume}
                className="w-full"
                size="lg"
              >
                Resume Session
              </Button>
              <Button
                onClick={onEnd}
                variant="outline"
                className="w-full"
                size="lg"
              >
                End Session
              </Button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
