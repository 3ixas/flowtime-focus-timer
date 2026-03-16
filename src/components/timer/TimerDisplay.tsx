'use client';

import { useMemo } from 'react';

interface TimerDisplayProps {
  seconds: number;
  isRunning?: boolean;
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

export function TimerDisplay({ seconds }: TimerDisplayProps) {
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
      {/* Timer as typographic sculpture — serif italic numerals */}
      <div className="flex items-baseline justify-center font-display italic tracking-tight">
        <span className="text-7xl sm:text-8xl md:text-9xl text-foreground tabular-nums">
          {hours}
        </span>
        <span className="text-5xl sm:text-6xl md:text-7xl text-foreground-muted mx-1 sm:mx-2">
          :
        </span>

        <span className="text-7xl sm:text-8xl md:text-9xl text-foreground tabular-nums">
          {minutes}
        </span>
        <span className="text-5xl sm:text-6xl md:text-7xl text-foreground-muted mx-1 sm:mx-2">
          :
        </span>

        <span className="text-7xl sm:text-8xl md:text-9xl text-foreground tabular-nums">
          {secs}
        </span>
      </div>
    </div>
  );
}
