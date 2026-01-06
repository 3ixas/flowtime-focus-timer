'use client';

import { useMemo } from 'react';
import { Button } from '@/components/ui/button';
import { Coffee } from 'lucide-react';

interface BreakTimerScreenProps {
  remainingSeconds: number;
  onSkipBreak: () => void;
}

/**
 * Format seconds into MM:SS string for break countdown
 */
function formatCountdown(totalSeconds: number): string {
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return `${minutes.toString().padStart(2, '0')}:${seconds.toString().padStart(2, '0')}`;
}

export function BreakTimerScreen({
  remainingSeconds,
  onSkipBreak,
}: BreakTimerScreenProps) {
  const formattedTime = useMemo(() => formatCountdown(remainingSeconds), [remainingSeconds]);
  const [minutes, seconds] = formattedTime.split(':');

  return (
    <div className="flex flex-col items-center gap-8 animate-in fade-in slide-in-from-bottom-4 duration-500">
      {/* Break indicator */}
      <div className="flex items-center gap-2 text-foreground-muted">
        <Coffee className="w-5 h-5" />
        <span className="text-sm uppercase tracking-widest">Break Time</span>
      </div>

      {/* Countdown display */}
      <div
        className="relative"
        role="timer"
        aria-live="polite"
        aria-atomic="true"
        aria-label={`${minutes} minutes, ${seconds} seconds remaining`}
      >
        <div className="flex items-baseline justify-center font-semibold tracking-tighter">
          {/* Minutes */}
          <span className="text-7xl sm:text-8xl md:text-9xl text-gradient tabular-nums">
            {minutes}
          </span>
          <span className="text-5xl sm:text-6xl md:text-7xl text-foreground-muted mx-1 sm:mx-2">
            :
          </span>

          {/* Seconds */}
          <span className="text-7xl sm:text-8xl md:text-9xl text-gradient tabular-nums">
            {seconds}
          </span>
        </div>

        {/* Subtle glow effect */}
        <div
          className="absolute inset-0 -z-10 blur-3xl opacity-15 motion-reduce:opacity-10"
          style={{
            background: 'radial-gradient(circle at center, rgba(94, 106, 210, 0.3) 0%, transparent 60%)',
          }}
          aria-hidden="true"
        />
      </div>

      {/* Encouragement text */}
      <p className="text-lg text-foreground-muted text-center max-w-sm">
        Take a moment to rest. Stretch, hydrate, or just breathe.
      </p>

      {/* Skip break button */}
      <Button
        variant="secondary"
        size="lg"
        onClick={onSkipBreak}
        className="mt-4"
      >
        Skip Break
      </Button>

      {/* Screen reader announcement */}
      <div role="status" aria-live="polite" className="sr-only">
        {remainingSeconds > 0
          ? `Break in progress. ${Math.floor(remainingSeconds / 60)} minutes ${remainingSeconds % 60} seconds remaining.`
          : 'Break complete.'
        }
      </div>
    </div>
  );
}
