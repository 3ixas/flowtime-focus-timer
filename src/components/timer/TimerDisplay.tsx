'use client';

import { useMemo } from 'react';

interface TimerDisplayProps {
  seconds: number;
  isRunning: boolean;
}

/**
 * Formats seconds into HH:MM:SS string
 */
function formatTime(totalSeconds: number): string {
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;

  return [
    hours.toString().padStart(2, '0'),
    minutes.toString().padStart(2, '0'),
    seconds.toString().padStart(2, '0'),
  ].join(':');
}

export function TimerDisplay({ seconds, isRunning }: TimerDisplayProps) {
  const formattedTime = useMemo(() => formatTime(seconds), [seconds]);
  const [hours, minutes, secs] = formattedTime.split(':');

  return (
    <div
      className="relative"
      role="timer"
      aria-live="polite"
      aria-atomic="true"
      aria-label={`${hours} hours, ${minutes} minutes, ${secs} seconds`}
    >
      {/* Main timer display */}
      <div className="flex items-baseline justify-center font-semibold tracking-tighter">
        {/* Hours */}
        <span className="text-7xl sm:text-8xl md:text-9xl text-gradient tabular-nums">
          {hours}
        </span>
        <span className="text-5xl sm:text-6xl md:text-7xl text-foreground-muted mx-1 sm:mx-2">
          :
        </span>

        {/* Minutes */}
        <span className="text-7xl sm:text-8xl md:text-9xl text-gradient tabular-nums">
          {minutes}
        </span>
        <span className="text-5xl sm:text-6xl md:text-7xl text-foreground-muted mx-1 sm:mx-2">
          :
        </span>

        {/* Seconds */}
        <span className="text-7xl sm:text-8xl md:text-9xl text-gradient tabular-nums">
          {secs}
        </span>
      </div>

      {/* Subtle glow effect under timer when running */}
      {isRunning && (
        <div
          className="absolute inset-0 -z-10 blur-3xl opacity-20 motion-reduce:opacity-10"
          style={{
            background: 'radial-gradient(circle at center, rgba(94, 106, 210, 0.4) 0%, transparent 70%)',
          }}
          aria-hidden="true"
        />
      )}
    </div>
  );
}
